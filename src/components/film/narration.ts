import { output, played } from '../../audio/sfx';
import { startMusic } from '../../audio/filmMusic';
import manifest from './narration.json';
import { BEATS, CRICKETS_MS, FILM_MS, LINES, lineAt } from './script';

/** When the music drops out for the crickets. */
const HUSHES = BEATS.filter(b => b.crickets).map(b => b.t);
const hushedAt = (ms: number) => HUSHES.some(t => ms >= t && ms < t + CRICKETS_MS);

/**
 * The film's sound: the narrator (one small pre-rendered clip per caption, under public/film/voice,
 * listed with their lengths in narration.json by scripts/render-narration.mjs) over the lounge music.
 * Both play through the game's sound output, so the sound toggle silences them; nothing loads or
 * plays until the film is started.
 */

export type Clip = { text: string; ms: number; file: string };
export const CLIPS: Record<string, Clip> = manifest.lines;
/** A line's clip length, if it has a clip of these exact words (a reworded line stays silent until it's re-rendered). */
const TEXT = new Map(LINES.map(l => [l.key, l.text]));
export const clipMs = (key: string): number | undefined => (CLIPS[key] && CLIPS[key].text === TEXT.get(key) ? CLIPS[key].ms : undefined);

export type FilmSound = {
    /** Call with the film's clock on every frame (and on pause, seek or end). */
    sync(ms: number, playing: boolean): void;
    /** A jump: whatever is being said stops (sync picks up the line at the new time). */
    cut(): void;
    dispose(): void;
};

export function createFilmSound(): FilmSound {
    const buffers = new Map<string, AudioBuffer>();
    let loading = false;
    let music: ReturnType<typeof startMusic> | null = null;
    let voice: { key: string; src: AudioBufferSourceNode; gain: GainNode } | null = null;
    /** The line last started, so a line that has finished isn't said again. */
    let said: string | null = null;

    const load = (ac: AudioContext) => {
        if (loading) return;
        loading = true;
        // In film order, so the first lines are ready first.
        for (const [key, clip] of Object.entries(CLIPS)) {
            if (clipMs(key) === undefined) continue;
            fetch(`/film/voice/${clip.file}`)
                .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
                .then(b => ac.decodeAudioData(b))
                .then(buf => void buffers.set(key, buf))
                .catch(() => undefined); // that line stays silent; its caption still shows
        }
    };

    const hush = () => {
        if (!voice) return;
        const { src, gain } = voice;
        voice = null;
        try {
            gain.gain.setTargetAtTime(0.0001, gain.context.currentTime, 0.03);
            src.stop(gain.context.currentTime + 0.15);
        } catch { /* already stopped */ }
        music?.duck(false);
    };

    const stopAll = () => {
        hush();
        said = null;
        music?.stop();
        music = null;
    };

    return {
        sync(ms, playing) {
            // The film ran to its end: the music plays its closing chord rather than stopping dead.
            if (!playing && ms >= FILM_MS && music) {
                music.finish();
                music = null;
                said = null;
                played('film-music-end');
                return;
            }
            const o = playing ? output() : null;
            if (!o) return stopAll();
            const { ac, out } = o;
            load(ac);
            if (!music) {
                music = startMusic(ac, out);
                played('film-music');
            }
            music.hush(hushedAt(ms));
            const now = lineAt(ms, clipMs);
            if (!now) {
                said = null;
                if (voice) hush();
                return;
            }
            if (voice?.key === now.line.key || said === now.line.key) return;
            const buf = buffers.get(now.line.key);
            if (!buf) return; // still loading: start it (mid-line) once it's here
            hush();
            const offset = now.offset / 1000;
            if (offset >= buf.duration - 0.1) return;
            const src = ac.createBufferSource();
            src.buffer = buf;
            const gain = ac.createGain();
            gain.gain.value = 1;
            src.connect(gain).connect(out);
            src.start(ac.currentTime, offset);
            const v = { key: now.line.key, src, gain };
            voice = v;
            said = now.line.key;
            music.duck(true);
            src.onended = () => {
                if (voice !== v) return;
                voice = null;
                music?.duck(false);
            };
            played(`film-voice:${now.line.key}`);
        },
        cut() {
            hush();
            said = null;
        },
        dispose() {
            stopAll();
        },
    };
}
