#!/usr/bin/env node
/**
 * Renders the orientation film's narrator: one small MP3 per caption in src/components/film/script.ts,
 * into public/film/voice, and their lengths into src/components/film/narration.json (the film and the
 * tests read it). Re-run it after changing a caption; unchanged lines are kept.
 *
 *   node scripts/narration/render-narration.mjs [--all] [--voice af_heart] [--out-dir dir --manifest file]
 *
 * Needs: uv (runs the Python TTS), ffmpeg/ffprobe, and the Kokoro-82M model files (Apache-2.0) in
 * $KOKORO_DIR (default ~/.cache/kokoro): kokoro-v1.0.int8.onnx and voices-v1.0.bin, from
 * https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
 *
 * Why Kokoro and not macOS `say`: Apple's licence keeps System Voices to personal, non-commercial
 * use, so their recordings can't ship on a public site. Kokoro's weights are Apache-2.0.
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
const VOICE = arg('voice', 'af_heart');
const SPEED = Number(arg('speed', '0.92'));
const LANG = VOICE.startsWith('b') ? 'en-gb' : 'en-us';
const OUT = resolve(root, arg('out-dir', 'public/film/voice'));
const MANIFEST = resolve(root, arg('manifest', 'src/components/film/narration.json'));
const MODEL_DIR = process.env.KOKORO_DIR ?? join(homedir(), '.cache/kokoro');

/**
 * The machine-host sheen, kept light so every word stays clear: two short combs (a faint metallic
 * ring), a slow shimmer, a touch of amplitude ring-mod, then band-limit, level and fades.
 */
const FX = [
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
const RECIPE = JSON.stringify({ engine: 'kokoro-82m-v1.0-int8', voice: VOICE, speed: SPEED, fx: FX });

for (const f of ['kokoro-v1.0.int8.onnx', 'voices-v1.0.bin']) {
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
const hash = text => createHash('sha1').update(RECIPE).update(text).digest('hex').slice(0, 8);
const todo = LINES.filter(l => {
    const prev = old.lines?.[l.key];
    return ALL || !prev || prev.file !== `${l.key}-${hash(l.text)}.mp3` || !existsSync(join(OUT, prev.file));
});

if (todo.length) {
    const job = { model_dir: MODEL_DIR, voice: VOICE, speed: SPEED, lang: LANG, lines: todo.map(l => ({ text: l.text, out: join(tmp, `${l.key}.wav`) })) };
    execFileSync('uv', ['run', '-q', '--python', '3.12', '--with', 'kokoro-onnx', 'python', join(root, 'scripts/narration/tts.py')], {
        input: JSON.stringify(job),
        stdio: ['pipe', 'inherit', 'inherit'],
    });
    for (const l of todo) {
        const mp3 = join(OUT, `${l.key}-${hash(l.text)}.mp3`);
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', join(tmp, `${l.key}.wav`), '-af', FX, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '40k', mp3]);
    }
}

const lines = {};
for (const l of LINES) {
    const file = `${l.key}-${hash(l.text)}.mp3`;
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
