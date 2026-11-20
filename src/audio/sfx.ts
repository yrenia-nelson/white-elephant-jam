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

/** Each sound announces itself as it plays (window "sfx" event): tests listen, and captions could. */
function played(name: string) {
    try { window.dispatchEvent(new CustomEvent('sfx', { detail: name })); } catch { /* no window */ }
}

// Browsers only let sound start from inside a tap, click or key press, and which events count differs:
// on phones (Safari above all) a finger going down doesn't, lifting it does. So try on all of them, and
// keep trying until sound really runs (and again after the phone pauses it: another app, a call).
if (typeof window !== 'undefined') {
    const unlock = () => {
        if (muted || ctx?.state === 'running') return;
        audio();
        // Safari also wants a sound started inside the gesture: a silent blip does it.
        if (ctx && master) {
            const src = ctx.createBufferSource();
            src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
            src.connect(master);
            src.start();
        }
    };
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) {
        window.addEventListener(type, unlock, { capture: true, passive: true });
    }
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

/**
 * Paper tearing: crackly noise that stutters like real paper (bursts and gaps), sweeping as the rip
 * runs across the box.
 */
function tear(ac: AudioContext, { start = 0, duration, from, to, volume }: { start?: number; duration: number; from: number; to: number; volume: number }) {
    const t0 = ac.currentTime + start;
    const length = Math.max(1, Math.floor(ac.sampleRate * duration));
    const buffer = ac.createBuffer(1, length, ac.sampleRate);
    const data = buffer.getChannelData(0);
    let amp = 1, left = 0;
    for (let i = 0; i < length; i++) {
        if (left-- <= 0) {
            // Each grain 4-18 ms: mostly loud, sometimes a near-gap (the paper catching).
            left = Math.floor(ac.sampleRate * (0.004 + Math.random() * 0.014));
            amp = Math.random() < 0.25 ? 0.15 : 0.6 + Math.random() * 0.4;
        }
        data[i] = (Math.random() * 2 - 1) * amp;
    }
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.6;
    bp.frequency.setValueAtTime(from, t0);
    bp.frequency.exponentialRampToValueAtTime(to, t0 + duration);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.015);
    gain.gain.setValueAtTime(volume, t0 + duration * 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(hp).connect(bp).connect(gain).connect(master!);
    src.start(t0);
    src.stop(t0 + duration + 0.05);
}

/** Ripping the paper off (two pulls), the lid popping, then a bright "ta-da". */
export function unwrap() {
    const ac = audio();
    if (!ac) return;
    played('unwrap');
    tear(ac, { duration: 0.18, from: 1800, to: 3600, volume: 0.55 });
    tear(ac, { start: 0.2, duration: 0.32, from: 2600, to: 5200, volume: 0.65 });
    tone(ac, { freq: 220, endFreq: 520, start: 0.5, duration: 0.09, volume: 0.45 }); // pop!
    [C5, E5, G5, C6, E6].forEach((f, i) => {
        tone(ac, { freq: f, start: 0.58 + i * 0.065, duration: 0.45, type: 'triangle', volume: 0.36 });
        tone(ac, { freq: f * 2, start: 0.58 + i * 0.065, duration: 0.2, type: 'sine', volume: 0.08 }); // sparkle
    });
}

/** Tiptoe, tiptoe, a quick snatch, and a cheeky "hee-hee". */
export function steal() {
    const ac = audio();
    if (!ac) return;
    played('steal');
    [0, 0.13].forEach((start, i) => tone(ac, { freq: i ? 247 : 220, start, duration: 0.09, type: 'triangle', volume: 0.35 })); // pizzicato steps
    noise(ac, { start: 0.28, duration: 0.2, from: 400, to: 5000, volume: 0.5, q: 1.2 }); // swipe
    tone(ac, { freq: 900, endFreq: 1500, start: 0.3, duration: 0.12, type: 'square', volume: 0.08 });
    [E5, C5].forEach((f, i) => tone(ac, { freq: f, endFreq: f * 0.97, start: 0.52 + i * 0.14, duration: 0.13, type: 'square', volume: 0.13 })); // hee-hee
}

/** Your gift was just stolen: a sad little "wah-wah-waaah". */
export function robbed() {
    const ac = audio();
    if (!ac) return;
    played('robbed');
    [[392, 370], [370, 349], [349, 262]].forEach(([f, to], i) =>
        tone(ac, { freq: f, endFreq: to, start: 0.75 + i * 0.32, duration: i === 2 ? 0.7 : 0.3, type: 'sawtooth', volume: 0.12 }));
}

/** You stole one: a sly triumphant flourish after the snatch. */
export function gotIt() {
    const ac = audio();
    if (!ac) return;
    played('gotIt');
    [G4, C5, G5].forEach((f, i) => tone(ac, { freq: f, start: 0.8 + i * 0.08, duration: 0.3, type: 'triangle', volume: 0.3 }));
}

/** Two quick swoops: gifts trading places. */
export function swap() {
    const ac = audio();
    if (!ac) return;
    played('swap');
    tone(ac, { freq: 350, endFreq: 900, duration: 0.18, type: 'triangle', volume: 0.3 });
    tone(ac, { freq: 900, endFreq: 350, start: 0.18, duration: 0.18, type: 'triangle', volume: 0.3 });
    tone(ac, { freq: G5, start: 0.4, duration: 0.4, type: 'sine', volume: 0.25 });
}

/** Bright two-note bell: it's your turn. */
export function yourTurn() {
    const ac = audio();
    if (!ac) return;
    played('yourTurn');
    [G5, C6].forEach((f, i) => {
        tone(ac, { freq: f, start: i * 0.13, duration: 0.6, type: 'sine', volume: 0.35 });
        tone(ac, { freq: f * 2.01, start: i * 0.13, duration: 0.3, type: 'sine', volume: 0.08 });
    });
}

/** Soft pop: someone joined or added a gift. */
export function pop() {
    const ac = audio();
    if (!ac) return;
    played('pop');
    tone(ac, { freq: 420, endFreq: 900, duration: 0.09, type: 'sine', volume: 0.3 });
}

/** A box being shaken: little rattles while the suspense builds before an unwrap. */
export function rattle() {
    const ac = audio();
    if (!ac) return;
    played('rattle');
    [0, 0.14, 0.26, 0.42, 0.52, 0.68].forEach((start, i) =>
        noise(ac, { start, duration: 0.07, from: 900 + i * 120, to: 600, volume: 0.22, q: 3 }));
}

/** A soft clock tick: the last few seconds of your turn. */
export function tick() {
    const ac = audio();
    if (!ac) return;
    played('tick');
    tone(ac, { freq: 1800, duration: 0.05, type: 'square', volume: 0.06 });
}

/** Little confirmation chime. */
export function chime() {
    const ac = audio();
    if (!ac) return;
    played('chime');
    tone(ac, { freq: E5, duration: 0.25, type: 'triangle', volume: 0.25 });
    tone(ac, { freq: G5, start: 0.08, duration: 0.3, type: 'triangle', volume: 0.25 });
}

/** Game over fanfare. */
export function fanfare() {
    const ac = audio();
    if (!ac) return;
    played('fanfare');
    const notes: Array<[number, number, number]> = [
        [G4, 0, 0.18], [B4, 0.16, 0.18], [D5, 0.32, 0.18], [G5, 0.48, 0.7],
        [D5, 0.48, 0.7], [B4, 0.48, 0.7],
    ];
    notes.forEach(([f, start, d]) => tone(ac, { freq: f, start, duration: d, type: 'triangle', volume: 0.28 }));
    noise(ac, { start: 0.48, duration: 0.6, from: 6000, to: 9000, volume: 0.12, q: 0.5 }); // cymbal shimmer
}

// -------------------------------------------------------------------------------------------------
// Things on the table: picking up, setting down, knocking together, and what's inside when you shake.
// Built from the gift's size and shape only (what everyone can see): a gift's weight stays secret, so
// only the person shaking it hears its insides.
// -------------------------------------------------------------------------------------------------
type Shape = 'box' | 'flat' | 'tube' | 'bag' | 'lumpy';
let impactsThisSecond = 0;
let impactWindow = 0;

/** Lifting a gift off the table: a soft whoosh (and the tissue in a bag rustles). */
export function pickUp(shape: Shape) {
    const ac = audio();
    if (!ac) return;
    played('pickUp');
    noise(ac, { duration: 0.14, from: 380, to: 1100, volume: 0.1, q: 0.8 });
    if (shape === 'bag') [0.02, 0.07, 0.11].forEach(start => noise(ac, { start, duration: 0.035, from: 4200, to: 3200, volume: 0.07, q: 2 }));
}

/**
 * A gift hitting something: louder the harder it hits, lower the bigger it is, and it sounds like
 * its wrapping (cardboard thump, hollow tube, crinkly bag, flat slap). On the rug it's muffled.
 */
export function impact(shape: Shape, size: number, speed: number, soft = false) {
    const ac = audio();
    if (!ac) return;
    played('impact');
    // A tumbling pile is lots of little hits: a few is texture, dozens is noise.
    const now = ac.currentTime;
    if (now - impactWindow > 1) { impactWindow = now; impactsThisSecond = 0; }
    if (++impactsThisSecond > 14) return;
    const v = Math.min(1, Math.max(0, (speed - 0.6) / 6)) ** 1.2 * (soft ? 0.45 : 1);
    if (v < 0.02) return;
    const low = 1 / Math.max(0.6, size); // bigger gifts sound lower
    switch (shape) {
        case 'tube':
            tone(ac, { freq: 520 * low, endFreq: 470 * low, duration: 0.1, type: 'triangle', volume: 0.32 * v });
            noise(ac, { duration: 0.03, from: 2400, to: 1800, volume: 0.12 * v, q: 5 });
            break;
        case 'flat':
            noise(ac, { duration: 0.05, from: soft ? 600 : 1300, to: 500, volume: 0.32 * v, q: 0.7 });
            tone(ac, { freq: 210 * low, endFreq: 160 * low, duration: 0.05, volume: 0.18 * v });
            break;
        case 'bag':
            [0, 0.025, 0.06].forEach((start, i) => noise(ac, { start, duration: 0.03, from: 5200 - i * 600, to: 3000, volume: 0.13 * v, q: 1.6 }));
            tone(ac, { freq: 120 * low, endFreq: 90 * low, duration: 0.08, volume: 0.16 * v });
            break;
        default: // box, lumpy: a cardboard thump (lumpy is softer)
            tone(ac, { freq: (shape === 'lumpy' ? 120 : 150) * low, endFreq: 85 * low, duration: soft ? 0.09 : 0.13, volume: (shape === 'lumpy' ? 0.22 : 0.32) * v });
            noise(ac, { duration: 0.06, from: soft ? 260 : 420, to: 160, volume: 0.2 * v, q: 0.9 });
    }
}

/** What you hear inside a gift you shake (only you: it tells you what the weight does). */
export function shakeInside(weight: 'light' | 'medium' | 'heavy' | undefined, shape: Shape) {
    const ac = audio();
    if (!ac) return;
    played('shakeInside');
    if (shape === 'bag') {
        // Tissue paper, a card sliding, then whatever's underneath.
        [0, 0.08, 0.15, 0.24].forEach((start, i) => noise(ac, { start, duration: 0.05, from: 4800 - i * 300, to: 3000, volume: 0.1, q: 1.4 }));
        if (weight !== 'light') tone(ac, { start: 0.3, freq: weight === 'heavy' ? 70 : 110, endFreq: 60, duration: 0.16, volume: weight === 'heavy' ? 0.4 : 0.22 });
        return;
    }
    if (weight === 'light') {
        // Something small skitters about.
        [0, 0.1, 0.17, 0.29, 0.36].forEach((start, i) => noise(ac, { start, duration: 0.03, from: 2600 + i * 150, to: 1800, volume: 0.1, q: 4 }));
    } else if (weight === 'heavy') {
        // One solid shift, then a heavy thud against the side.
        noise(ac, { duration: 0.18, from: 300, to: 120, volume: 0.22, q: 0.8 });
        tone(ac, { start: 0.16, freq: 75, endFreq: 48, duration: 0.24, volume: 0.5 });
    } else {
        // Something slides and knocks.
        noise(ac, { duration: 0.16, from: 900, to: 400, volume: 0.14, q: 1 });
        tone(ac, { start: 0.14, freq: 140, endFreq: 95, duration: 0.11, volume: 0.3 });
        tone(ac, { start: 0.32, freq: 130, endFreq: 90, duration: 0.09, volume: 0.18 });
    }
}
