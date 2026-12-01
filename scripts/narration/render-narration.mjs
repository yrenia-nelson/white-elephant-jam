#!/usr/bin/env node
/**
 * Renders the orientation film's narrator: one small MP3 per caption in src/components/film/script.ts,
 * into public/film/voice, and their lengths into src/components/film/narration.json (the film and the
 * tests read it). Re-run it after changing a caption; unchanged lines are kept.
 *
 *   node scripts/narration/render-narration.mjs [--all] [--engine gemini|kokoro] [--voice Kore]
 *        [--fx clean|robot] [--out-dir dir --manifest file]
 *
 * gemini (default): Google's Gemini 3.8 Flash TTS on Vertex AI, which takes a director's note per line
 * (HOST below plus the caption's `note`) and voice tags in the text (`say`). Needs `gcloud` signed in
 * and a project with Vertex AI ($GOOGLE_CLOUD_PROJECT, or --project). Needs ffmpeg/ffprobe.
 *
 * kokoro: Kokoro-82M (Apache-2.0) run locally; needs uv and the model files in $KOKORO_DIR (default
 * ~/.cache/kokoro) from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
 *
 * Not macOS `say`: Apple licenses its System Voices for personal, non-commercial use only.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : fallback;
};
const ALL = process.argv.includes('--all');
const ENGINE = arg('engine', 'gemini');
const VOICE = arg('voice', ENGINE === 'gemini' ? 'Kore' : 'af_heart');
const PROJECT = arg('project', process.env.GOOGLE_CLOUD_PROJECT);
const FX_KIND = arg('fx', ENGINE === 'gemini' ? 'clean' : 'robot');

/** Who the narrator is, for every line (Gemini only); each caption's `note` adds how to say it. */
const HOST = 'A friendly, plain-spoken host showing friends how a party game works. Warm, clear and conversational, at a relaxed but brisk pace. '
    + 'Jokes are dry and understated: said straight, with a tiny pause before the punchline, never hammed up. Never sinister, never mean.';
const SPEED = Number(arg('speed', '0.92'));
const LANG = VOICE.startsWith('b') ? 'en-gb' : 'en-us';
const OUT = resolve(root, arg('out-dir', 'public/film/voice'));
const MANIFEST = resolve(root, arg('manifest', 'src/components/film/narration.json'));
const MODEL_DIR = process.env.KOKORO_DIR ?? join(homedir(), '.cache/kokoro');

/**
 * The machine-host sheen, kept light so every word stays clear: two short combs (a faint metallic
 * ring), a slow shimmer, a touch of amplitude ring-mod, then band-limit, level and fades.
 */
const ROBOT = [
    'highpass=f=90',
    'aecho=0.85:0.6:6|11:0.22|0.14',
    'chorus=0.7:0.9:30:0.25:0.3:1.5',
    "aeval='val(0)*(0.86+0.14*sin(2*PI*48*t))'",
    'lowpass=f=9500',
    'acompressor=threshold=-20dB:ratio=3:attack=5:release=80',
    'loudnorm=I=-16:TP=-1.5:LRA=7',
    'aresample=24000',
    'silenceremove=start_periods=1:start_threshold=-45dB',
    'areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse',
    'afade=t=in:d=0.01',
].join(',');
/** Just level and trim: the voice as the model made it. */
const CLEAN = [
    'highpass=f=70',
    'atempo=1.08',
    'acompressor=threshold=-20dB:ratio=2:attack=10:release=120',
    'loudnorm=I=-16:TP=-1.5:LRA=9',
    'aresample=24000',
    'silenceremove=start_periods=1:start_threshold=-45dB',
    'areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse',
    'afade=t=in:d=0.01',
].join(',');
const FX = FX_KIND === 'robot' ? ROBOT : CLEAN;
const RECIPE = JSON.stringify(ENGINE === 'gemini'
    ? { engine: 'gemini-3.8-flash-tts', voice: VOICE, host: HOST, fx: FX }
    : { engine: 'kokoro-82m-v1.0-int8', voice: VOICE, speed: SPEED, fx: FX });

if (ENGINE === 'gemini' && !PROJECT) {
    console.error('Set GOOGLE_CLOUD_PROJECT (or --project) to a project with Vertex AI.');
    process.exit(1);
}
for (const f of ENGINE === 'kokoro' ? ['kokoro-v1.0.int8.onnx', 'voices-v1.0.bin'] : []) {
    if (!existsSync(join(MODEL_DIR, f))) {
        console.error(`Missing ${join(MODEL_DIR, f)}. Download it from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0 (or set KOKORO_DIR).`);
        process.exit(1);
    }
}

// The lines, straight from the film's script (bundled, since it's TypeScript).
const tmp = mkdtempSync(join(tmpdir(), 'narration-'));
const bundle = join(tmp, 'script.mjs');
await build({ entryPoints: [join(root, 'src/components/film/script.ts')], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const { LINES } = await import(pathToFileURL(bundle).href);

const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : { lines: {} };
mkdirSync(OUT, { recursive: true });
const hash = l => createHash('sha1').update(RECIPE).update(l.say).update(l.note ?? '').digest('hex').slice(0, 8);
const fileOf = l => `${l.key}-${hash(l)}.mp3`;
const todo = LINES.filter(l => {
    const prev = old.lines?.[l.key];
    return ALL || !prev || prev.file !== fileOf(l) || !existsSync(join(OUT, prev.file));
});

/** One line from Gemini TTS (a WAV), with the host's persona and the line's own note as its style. */
async function gemini(l, out, token) {
    const style = l.note ? `${HOST} Here: ${l.note}.` : HOST;
    const body = {
        contents: [{ role: 'user', parts: [{ text: l.say, speechMetadata: { style } }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: VOICE } } },
    };
    const url = `https://aiplatform.googleapis.com/v1/projects/${PROJECT}/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent`;
    for (let attempt = 1; ; attempt++) {
        const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (r.ok) {
            const data = (await r.json()).candidates[0].content.parts.find(p => p.inlineData).inlineData.data;
            return writeFileSync(out, Buffer.from(data, 'base64'));
        }
        if (attempt >= 4 || (r.status !== 429 && r.status < 500)) throw new Error(`${l.key}: ${r.status} ${await r.text()}`);
        await new Promise(res => setTimeout(res, 2000 * attempt));
    }
}

if (todo.length && ENGINE === 'gemini') {
    const token = execFileSync('gcloud', ['auth', 'print-access-token']).toString().trim();
    await Promise.all(todo.map(l => gemini(l, join(tmp, `${l.key}.wav`), token)));
} else if (todo.length) {
    const job = { model_dir: MODEL_DIR, voice: VOICE, speed: SPEED, lang: LANG, lines: todo.map(l => ({ text: l.text, out: join(tmp, `${l.key}.wav`) })) };
    execFileSync('uv', ['run', '-q', '--python', '3.12', '--with', 'kokoro-onnx', 'python', join(root, 'scripts/narration/tts.py')], {
        input: JSON.stringify(job),
        stdio: ['pipe', 'inherit', 'inherit'],
    });
}
if (todo.length) {
    for (const l of todo) {
        const mp3 = join(OUT, fileOf(l));
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', join(tmp, `${l.key}.wav`), '-af', FX, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', mp3]);
    }
}

const lines = {};
for (const l of LINES) {
    const file = fileOf(l);
    const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(OUT, file)]).toString());
    lines[l.key] = { text: l.text, ms: Math.ceil(secs * 1000), file };
}
writeFileSync(MANIFEST, JSON.stringify({ recipe: JSON.parse(RECIPE), lines }, null, 4) + '\n');

// Drop clips no line uses any more.
const keep = new Set(Object.values(lines).map(l => l.file));
for (const f of readdirSync(OUT)) if (f.endsWith('.mp3') && !keep.has(f)) rmSync(join(OUT, f));
rmSync(tmp, { recursive: true, force: true });

for (const l of LINES) {
    const slot = l.until - l.t;
    const ms = lines[l.key].ms;
    console.log(`${l.key.padEnd(5)} ${String(ms).padStart(5)} / ${String(slot).padStart(5)} ms ${ms + 250 > slot ? ' TOO LONG' : ''}  ${l.text}`);
}
