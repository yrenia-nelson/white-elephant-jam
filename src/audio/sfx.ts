/**
 * Tiny synthesized sound effects (Web Audio API). No audio files: every sound is built from
 * oscillators and filtered noise at play time, so there is nothing to download.
 *
 * Browsers only allow audio after the user interacts with the page; until then sounds are
 * silently skipped. Muting is remembered per browser (localStorage).
 */

const STORAGE_KEY = 'white_elephant_muted';
const MASTER_VOLUME = 0.35;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = readMuted();
const listeners = new Set<(muted: boolean) => void>();

function readMuted(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
        return false;
    }
}

export function isMuted(): boolean {
    return muted;
}

export function setMuted(next: boolean) {
    muted = next;
    try {
        localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
        // Private mode etc.: keep the in-memory value.
    }
    if (master && ctx) master.gain.setTargetAtTime(next ? 0 : MASTER_VOLUME, ctx.currentTime, 0.02);
    listeners.forEach(l => l(next));
    if (!next) chime(); // a little confirmation that sound is on
}

export function subscribeMuted(listener: (muted: boolean) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Returns a running AudioContext, or null if audio isn't possible right now. */
function audio(): AudioContext | null {
    if (muted || typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) {
        try {
            ctx = new Ctor();
            master = ctx.createGain();
            master.gain.value = MASTER_VOLUME;
            master.connect(ctx.destination);
        } catch {
            return null;
        }
    }
    if (ctx.state === 'suspended') {
        // Allowed once the user has interacted with the page; otherwise this stays suspended.
        void ctx.resume().catch(() => undefined);
    }
    return ctx.state === 'running' ? ctx : null;
}

// Unlock audio on the first interaction so the first game sound isn't lost.
if (typeof window !== 'undefined') {
    const unlock = () => {
        if (!muted) audio();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
}

type ToneOptions = {
    freq: number;
    endFreq?: number;
    start?: number;
    duration: number;
    type?: OscillatorType;
    volume?: number;
};

function tone(ac: AudioContext, { freq, endFreq, start = 0, duration, type = 'sine', volume = 0.5 }: ToneOptions) {
    const t0 = ac.currentTime + start;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(master!);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
}

function noise(ac: AudioContext, { start = 0, duration, from, to, volume = 0.4, q = 1 }: { start?: number; duration: number; from: number; to: number; volume?: number; q?: number }) {
    const t0 = ac.currentTime + start;
    const length = Math.max(1, Math.floor(ac.sampleRate * duration));
    const buffer = ac.createBuffer(1, length, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t0);
    filter.frequency.exponentialRampToValueAtTime(to, t0 + duration);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(gain).connect(master!);
    src.start(t0);
    src.stop(t0 + duration + 0.05);
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G4 = 392, B4 = 493.88, D5 = 587.33;

/** Paper rip + sparkly arpeggio. */
export function unwrap() {
    const ac = audio();
    if (!ac) return;
    noise(ac, { duration: 0.22, from: 2500, to: 900, volume: 0.35, q: 0.7 });
    [C5, E5, G5, C6, E6].forEach((f, i) => tone(ac, { freq: f, start: 0.12 + i * 0.06, duration: 0.35, type: 'triangle', volume: 0.32 }));
}

/** Whoosh, then a cheeky descending "boing". */
export function steal() {
    const ac = audio();
    if (!ac) return;
    noise(ac, { duration: 0.28, from: 300, to: 3000, volume: 0.3, q: 1.5 });
    tone(ac, { freq: 600, endFreq: 140, start: 0.2, duration: 0.35, type: 'square', volume: 0.12 });
    tone(ac, { freq: 300, endFreq: 70, start: 0.2, duration: 0.35, type: 'sine', volume: 0.3 });
}

/** Two quick swoops: gifts trading places. */
export function swap() {
    const ac = audio();
    if (!ac) return;
    tone(ac, { freq: 350, endFreq: 900, duration: 0.18, type: 'triangle', volume: 0.3 });
    tone(ac, { freq: 900, endFreq: 350, start: 0.18, duration: 0.18, type: 'triangle', volume: 0.3 });
    tone(ac, { freq: G5, start: 0.4, duration: 0.4, type: 'sine', volume: 0.25 });
}

/** Bright two-note bell: it's your turn. */
export function yourTurn() {
    const ac = audio();
    if (!ac) return;
    [G5, C6].forEach((f, i) => {
        tone(ac, { freq: f, start: i * 0.13, duration: 0.6, type: 'sine', volume: 0.35 });
        tone(ac, { freq: f * 2.01, start: i * 0.13, duration: 0.3, type: 'sine', volume: 0.08 });
    });
}

/** Soft pop: someone joined or added a gift. */
export function pop() {
    const ac = audio();
    if (!ac) return;
    tone(ac, { freq: 420, endFreq: 900, duration: 0.09, type: 'sine', volume: 0.3 });
}

/** A box being shaken: little rattles while the suspense builds before an unwrap. */
export function rattle() {
    const ac = audio();
    if (!ac) return;
    [0, 0.14, 0.26, 0.42, 0.52, 0.68].forEach((start, i) =>
        noise(ac, { start, duration: 0.07, from: 900 + i * 120, to: 600, volume: 0.22, q: 3 }));
}

/** A soft clock tick: the last few seconds of your turn. */
export function tick() {
    const ac = audio();
    if (!ac) return;
    tone(ac, { freq: 1800, duration: 0.05, type: 'square', volume: 0.06 });
}

/** Little confirmation chime. */
export function chime() {
    const ac = audio();
    if (!ac) return;
    tone(ac, { freq: E5, duration: 0.25, type: 'triangle', volume: 0.25 });
    tone(ac, { freq: G5, start: 0.08, duration: 0.3, type: 'triangle', volume: 0.25 });
}

/** Game over fanfare. */
export function fanfare() {
    const ac = audio();
    if (!ac) return;
    const notes: Array<[number, number, number]> = [
        [G4, 0, 0.18], [B4, 0.16, 0.18], [D5, 0.32, 0.18], [G5, 0.48, 0.7],
        [D5, 0.48, 0.7], [B4, 0.48, 0.7],
    ];
    notes.forEach(([f, start, d]) => tone(ac, { freq: f, start, duration: d, type: 'triangle', volume: 0.28 }));
    noise(ac, { start: 0.48, duration: 0.6, from: 6000, to: 9000, volume: 0.12, q: 0.5 }); // cymbal shimmer
}
