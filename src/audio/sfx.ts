/**
 * Tiny synthesized sound effects (Web Audio API). No audio files: every sound is built from
 * oscillators and filtered noise at play time, so there is nothing to download. (The orientation
 * film's narrator is the one exception: small voice clips, played through the same output below.)
 *
 * Browsers only allow audio after the user interacts with the page; until then sounds are
 * silently skipped. Muting is remembered per browser (localStorage).
 */

import type { UnwrapCue } from './unwrapSounds';
import type { WrapShape } from '../../shared/wrap';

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

/**
 * The shared output for longer sounds that manage themselves (the film's music and narrator): the
 * running context and the master gain, so the global sound toggle silences them too. Null while
 * sound is off or not allowed yet.
 */
export function output(): { ac: AudioContext; out: GainNode } | null {
    const ac = audio();
    return ac && master ? { ac, out: master } : null;
}

/** Each sound announces itself as it plays (window "sfx" event): tests listen, and captions could. */
export function played(name: string) {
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
    /** Where it plays: the master volume by default, or a ceremony's own bus (so it can be stopped). */
    out?: AudioNode;
};

function tone(ac: AudioContext, { freq, endFreq, start = 0, duration, type = 'sine', volume = 0.5, out }: ToneOptions) {
    const t0 = ac.currentTime + start;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(out ?? master!);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
}

function noise(ac: AudioContext, { start = 0, duration, from, to, volume = 0.4, q = 1, out }: { start?: number; duration: number; from: number; to: number; volume?: number; q?: number; out?: AudioNode }) {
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
    src.connect(filter).connect(gain).connect(out ?? master!);
    src.start(t0);
    src.stop(t0 + duration + 0.05);
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G4 = 392, B4 = 493.88, D5 = 587.33;

/** The ceremony is built soft (it has room to swell); this brings it level with the other sounds. */
const CEREMONY_GAIN = 2.2;

/**
 * The unwrap reveal's sound, start to finish: `plan` says what plays when (unwrapSounds.ts, one per
 * wrapping). Returns a stop that fades it out, for Skip or a newer reveal. `speed`: a sped-up reveal's.
 */
export function unwrapCeremony(plan: UnwrapCue[], speed = 1): () => void {
    const ac = audio();
    if (!ac || !master) return () => undefined;
    played('unwrap');
    const bus = ac.createGain();
    bus.gain.value = CEREMONY_GAIN;
    bus.connect(master);
    scoreCeremony(ac, bus, ac.currentTime + 0.02, plan, speed);
    return () => {
        bus.gain.setTargetAtTime(0, ac.currentTime, 0.08);
        window.setTimeout(() => bus.disconnect(), 800);
    };
}

/** Dev and tests: render an unwrap's sound offline (to listen to it outside the game, or check it). */
export async function renderCeremony(plan: UnwrapCue[], seconds = 8): Promise<AudioBuffer> {
    const rate = 44100;
    const off = new OfflineAudioContext(2, rate * seconds, rate);
    const g = off.createGain();
    g.gain.value = MASTER_VOLUME * CEREMONY_GAIN;
    g.connect(off.destination);
    scoreCeremony(off, g, 0.02, plan);
    return off.startRendering();
}

/** Dev only: an unwrap's sound as WAV bytes. */
export async function renderCeremonyWav(plan: UnwrapCue[], seconds = 8): Promise<Uint8Array> {
    const buf = await renderCeremony(plan, seconds);
    const rate = buf.sampleRate;
    const n = buf.length, out = new DataView(new ArrayBuffer(44 + n * 4));
    const w = (o: number, str: string) => [...str].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true);
    out.setUint16(20, 1, true); out.setUint16(22, 2, true); out.setUint32(24, rate, true); out.setUint32(28, rate * 4, true);
    out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < n; i++) {
        out.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
        out.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
    }
    return new Uint8Array(out.buffer);
}

/**
 * Tiptoe, tiptoe, a quick snatch, and a cheeky "hee-hee". `at`: seconds from now to the snatch.
 * `yanked`: just the snatch and the hee-hee (the tiptoeing was a while ago: a tug of war came between).
 */
export function steal(at = 0.28, out?: AudioNode, yanked = false) {
    const ac = audio();
    if (!ac) return;
    played('steal');
    const t = yanked ? at - 0.28 : Math.max(0, at - 0.28);
    if (!yanked) [0, 0.13].forEach((start, i) => tone(ac, { freq: i ? 247 : 220, start: t + start, duration: 0.09, type: 'triangle', volume: 0.35, out })); // pizzicato steps
    noise(ac, { start: t + 0.28, duration: 0.2, from: 400, to: 5000, volume: 0.5, q: 1.2, out }); // swipe
    tone(ac, { freq: 900, endFreq: 1500, start: t + 0.3, duration: 0.12, type: 'square', volume: 0.08, out });
    [E5, C5].forEach((f, i) => tone(ac, { freq: f, endFreq: f * 0.97, start: t + 0.52 + i * 0.14, duration: 0.13, type: 'square', volume: 0.13, out })); // hee-hee
}

/** A haul in a steal's tug of war: the rope creaks (`mine`: your own haul, a little louder). */
export function tugHaul(mine = true) {
    const ac = audio();
    if (!ac) return;
    const f = 150 + Math.random() * 60;
    noise(ac, { duration: 0.07, from: 900, to: 400, volume: mine ? 0.22 : 0.1, q: 3 });
    tone(ac, { freq: f, endFreq: f * 0.8, duration: 0.09, type: 'triangle', volume: mine ? 0.12 : 0.05 });
}

/** Your gift was just stolen: a sad little "wah-wah-waaah". */
export function robbed(at = 0.75, out?: AudioNode) {
    const ac = audio();
    if (!ac) return;
    played('robbed');
    [[392, 370], [370, 349], [349, 262]].forEach(([f, to], i) =>
        tone(ac, { freq: f, endFreq: to, start: at + i * 0.32, duration: i === 2 ? 0.7 : 0.3, type: 'sawtooth', volume: 0.12, out }));
}

/** Did it yourself (pulled the bow off, popped the lid, snatched it): a quick bright "ta-da!". */
export function sting() {
    const ac = audio();
    if (!ac) return;
    played('sting');
    tone(ac, { freq: G5, duration: 0.09, type: 'square', volume: 0.1 });
    tone(ac, { freq: C6, start: 0.08, duration: 0.28, type: 'square', volume: 0.12 });
    tone(ac, { freq: C6 * 2, start: 0.08, duration: 0.2, type: 'sine', volume: 0.06 });
}

/** You stole one: a sly triumphant flourish after the snatch. */
export function gotIt(at = 0.8, out?: AudioNode) {
    const ac = audio();
    if (!ac) return;
    played('gotIt');
    [G4, C5, G5].forEach((f, i) => tone(ac, { freq: f, start: at + i * 0.08, duration: 0.3, type: 'triangle', volume: 0.3, out }));
}

/**
 * A transient: noise that starts at once (no fade in) and dies in a few ms, high-passed so it's
 * a click of metal rather than a hiss. `noise()` fades in over 20 ms, which blurs a click into a whoosh.
 */
function snap(ac: AudioContext, { start, decay, cutoff, volume, out }: { start: number; decay: number; cutoff: number; volume: number; out?: AudioNode }) {
    const t0 = ac.currentTime + start;
    const length = Math.max(1, Math.floor(ac.sampleRate * decay * 4));
    const buffer = ac.createBuffer(1, length, ac.sampleRate);
    const data = buffer.getChannelData(0);
    // The decay is baked into the samples: sharper than a gain ramp can start.
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * decay));
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    const gain = ac.createGain();
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(out ?? master!);
    src.start(t0);
}

/** A small piece of steel ringing: a few partials out of tune with each other, as metal is, gone fast. */
function ring(ac: AudioContext, { start, base, decay, volume, out }: { start: number; base: number; decay: number; volume: number; out?: AudioNode }) {
    [1, 1.58, 2.33, 3.17].forEach((k, i) => {
        const t0 = ac.currentTime + start;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.frequency.value = base * k;
        gain.gain.setValueAtTime(volume / (i + 1), t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + decay / (1 + i * 0.4));
        osc.connect(gain).connect(out ?? master!);
        osc.start(t0);
        osc.stop(t0 + decay + 0.05);
    });
}

/**
 * A steal's last arc gone: a padlock snapping shut. The shackle slides home (a short scrape), then the
 * latch: a light click and, a beat later, the heavier clack of the shackle seating, each with the
 * quick ring of hard steel and a little body from the lock's case.
 */
export function locked(at = 0, out?: AudioNode) {
    const ac = audio();
    if (!ac) return;
    played('locked');
    noise(ac, { start: at, duration: 0.07, from: 2400, to: 4200, volume: 0.12, q: 2, out }); // shackle sliding in
    snap(ac, { start: at + 0.07, decay: 0.004, cutoff: 2500, volume: 0.55, out }); // the latch's click
    ring(ac, { start: at + 0.07, base: 3100, decay: 0.06, volume: 0.05, out });
    snap(ac, { start: at + 0.105, decay: 0.009, cutoff: 900, volume: 0.9, out }); // the shackle seating: clack
    ring(ac, { start: at + 0.105, base: 2150, decay: 0.16, volume: 0.08, out });
    tone(ac, { freq: 210, endFreq: 150, start: at + 0.105, duration: 0.09, type: 'sine', volume: 0.25, out }); // the case's thunk
}

/**
 * The steal reveal's sound, timed to its beats (STEAL_STAGES): the creep and snatch, then a flourish
 * for the thief or a sad horn for the one robbed, and a padlock if it locks. Returns a stop that fades
 * it out, for Skip or a newer reveal. `short`: reduced motion, no creep, just the outcome.
 */
export function stealCeremony({ role, locks, short = false, snatchMs, lockMs, yanked = false }: {
    /** Whose screen: the thief's, the victim's, or anyone else's (a watcher). */
    role: 'thief' | 'victim' | 'other';
    locks: boolean;
    short?: boolean;
    snatchMs: number;
    lockMs: number;
    /** From the yank, after a tug of war (no tiptoeing first). */
    yanked?: boolean;
}): () => void {
    const ac = audio();
    if (!ac || !master) return () => undefined;
    const bus = ac.createGain();
    bus.connect(master);
    const snatch = short ? 0.28 : snatchMs / 1000;
    steal(snatch, bus, yanked);
    if (role === 'victim') robbed(snatch + 0.45, bus);
    else if (role === 'thief') gotIt(snatch + 0.5, bus);
    if (locks) locked(short ? 0.9 : lockMs / 1000, bus);
    return () => {
        bus.gain.setTargetAtTime(0, ac.currentTime, 0.08);
        window.setTimeout(() => bus.disconnect(), 800);
    };
}

/** Bright two-note bell: it's your turn. */
/**
 * Your turn: a pre-recorded game-show host, a chime then "Hey, you! Yes, you! It's your turn!",
 * on the player's own device only. Not by name: people pick gimmick names that read badly aloud.
 * The clip was made once (Workers AI, Deepgram Aura 2 "orion", with a lo-fi pass so it sounds like
 * an old recording) and is fetched ahead of time. Without it, a synthesized chime and the device's
 * own voice say it instead.
 */
const YOUR_TURN_CLIP = '/sounds/your-turn-aa44ab12.mp3';
let yourTurnBytes: Promise<ArrayBuffer> | null = null;
let yourTurnBuffer: AudioBuffer | null = null;

/** Fetches the your-turn clip ahead of time, so it plays on time when the turn comes. */
export function preloadYourTurn() {
    if (yourTurnBytes || typeof fetch === 'undefined') return;
    yourTurnBytes = fetch(YOUR_TURN_CLIP).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))));
    yourTurnBytes.catch(() => { yourTurnBytes = null; });
}

export function yourTurn() {
    const ac = audio();
    if (!ac || !master) return;
    played('yourTurn');
    const out = master;
    const play = (buf: AudioBuffer) => {
        played('sayYourTurn');
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.connect(out);
        src.start();
    };
    if (yourTurnBuffer) return play(yourTurnBuffer);
    preloadYourTurn();
    if (!yourTurnBytes) return fallbackYourTurn(ac);
    yourTurnBytes
        .then(b => ac.decodeAudioData(b.slice(0)))
        .then(buf => { yourTurnBuffer = buf; play(buf); })
        .catch(() => fallbackYourTurn(ac));
}

/** No clip: a rising three-note chime, then the device's own voice. */
function fallbackYourTurn(ac: AudioContext) {
    [C6, E6, G6].forEach((f, i) => {
        tone(ac, { freq: f, start: i * 0.12, duration: i === 2 ? 0.7 : 0.4, type: 'sine', volume: 0.3 });
        tone(ac, { freq: f * 2.76, start: i * 0.12, duration: 0.18, type: 'sine', volume: 0.06 });
    });
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    played('sayYourTurn');
    window.setTimeout(() => {
        try {
            const u = new SpeechSynthesisUtterance("Hey, you! It's your turn!");
            u.rate = 1.1;
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(u);
        } catch { /* no voice */ }
    }, 700);
}

/** A quiet bell for the people choosing the next gift. */
export function giftPing() {
    const ac = audio();
    if (!ac) return;
    played('giftPing');
    tone(ac, { freq: G5, duration: 0.48, type: 'sine', volume: 0.18 });
    tone(ac, { freq: G5 * 2.01, duration: 0.18, type: 'sine', volume: 0.045 });
}

/** Soft pop: someone joined or added a gift. */
export function pop() {
    const ac = audio();
    if (!ac) return;
    played('pop');
    tone(ac, { freq: 420, endFreq: 900, duration: 0.09, type: 'sine', volume: 0.3 });
}

/** A soft clock tick: the last few seconds of your turn. */
export function tick() {
    const ac = audio();
    if (!ac) return;
    played('tick');
    tone(ac, { freq: 1800, duration: 0.05, type: 'square', volume: 0.06 });
}

/**
 * The countdown to the game starting, one call per second. The early seconds are a soft wood-block
 * tock; the last three are rising beeps; at 0 a bright "go" chord.
 */
export function countdown(secondsLeft: number) {
    const ac = audio();
    if (!ac) return;
    if (secondsLeft <= 0) {
        played('countdownGo');
        [C5, E5, G5, C6].forEach((f, i) => tone(ac, { freq: f, start: i * 0.015, duration: 0.55, type: 'triangle', volume: 0.22 }));
        tone(ac, { freq: C6, endFreq: 2 * C6, start: 0.05, duration: 0.35, type: 'sine', volume: 0.08 });
        noise(ac, { start: 0.02, duration: 0.4, from: 5000, to: 9000, volume: 0.07, q: 0.6 });
        return;
    }
    if (secondsLeft <= 3) {
        played('countdownBeep');
        // 3, 2, 1: each a step higher, like a race start.
        const freq = [0, G5, E5 * 1.335, C6][4 - secondsLeft] || G5;
        tone(ac, { freq, duration: 0.16, type: 'square', volume: 0.09 });
        tone(ac, { freq: freq * 2, duration: 0.12, type: 'sine', volume: 0.05 });
        return;
    }
    played('countdownTick');
    // A wood block: a short knock, alternating tick and tock.
    const high = secondsLeft % 2 === 0;
    tone(ac, { freq: high ? 1100 : 820, endFreq: high ? 900 : 680, duration: 0.07, type: 'sine', volume: 0.18 });
    noise(ac, { duration: 0.03, from: 2500, to: 1800, volume: 0.06, q: 4 });
}

/**
 * The countdown usually ends with the game starting a moment before it shows 0, so the lobby arms
 * "go" as it closes and the game screen plays it as it opens. Leaving the lobby any other way
 * (back to the start page) never opens the game screen, so nothing plays.
 */
let goArmedAt = 0;
export function armCountdownGo() { goArmedAt = Date.now(); }
export function fireCountdownGo() {
    if (goArmedAt && Date.now() - goArmedAt < 2000) countdown(0);
    goArmedAt = 0;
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
// Built from the gift's size and shape only (what everyone can see): a gift's weight and sound stay
// secret, so only the person shaking it hears its insides.
// -------------------------------------------------------------------------------------------------
type Shape = WrapShape;
let impactsThisSecond = 0;
let impactWindow = 0;

/** Lifting a gift off the table: a soft whoosh (and the tissue in a bag rustles). */
export function pickUp(shape: Shape) {
    const ac = audio();
    if (!ac) return;
    played('pickUp');
    noise(ac, { duration: 0.14, from: 380, to: 1100, volume: 0.1, q: 0.8 });
    if (shape === 'bag') [0.02, 0.07, 0.11].forEach(start => noise(ac, { start, duration: 0.035, from: 4200, to: 3200, volume: 0.07, q: 2 }));
    // A paper sack crinkles, a little lower and drier than tissue.
    if (shape === 'sack') [0.01, 0.05, 0.08, 0.12].forEach(start => noise(ac, { start, duration: 0.03, from: 3200, to: 2200, volume: 0.08, q: 2.5 }));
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
    const v = Math.min(1, Math.max(0, (speed - 0.6) / 6)) ** 1.2 * (soft ? 0.45 : 1) * (now < insideUntil ? 0.3 : 1);
    if (v < 0.02) return;
    const low = 1 / Math.max(0.6, size); // bigger gifts sound lower
    switch (shape) {
        case 'tube':
        case 'poster': // hollow cardboard
            tone(ac, { freq: 520 * low, endFreq: 470 * low, duration: 0.1, type: 'triangle', volume: 0.32 * v });
            noise(ac, { duration: 0.03, from: 2400, to: 1800, volume: 0.12 * v, q: 5 });
            break;
        case 'flat':
        case 'card':
            noise(ac, { duration: 0.05, from: soft ? 600 : 1300, to: 500, volume: 0.32 * v, q: 0.7 });
            tone(ac, { freq: 210 * low, endFreq: 160 * low, duration: 0.05, volume: 0.18 * v });
            break;
        case 'bag':
        case 'sack':
            [0, 0.025, 0.06].forEach((start, i) => noise(ac, { start, duration: 0.03, from: 5200 - i * 600, to: 3000, volume: 0.13 * v, q: 1.6 }));
            tone(ac, { freq: 120 * low, endFreq: 90 * low, duration: 0.08, volume: 0.16 * v });
            break;
        default: // box, lumpy: a cardboard thump (lumpy is softer)
            tone(ac, { freq: (shape === 'lumpy' ? 120 : 150) * low, endFreq: 85 * low, duration: soft ? 0.09 : 0.13, volume: (shape === 'lumpy' ? 0.22 : 0.32) * v });
            noise(ac, { duration: 0.06, from: soft ? 260 : 420, to: 160, volume: 0.2 * v, q: 0.9 });
    }
}

/**
 * What you hear inside a gift you shake (only you: it tells you its weight and what's in there).
 * `sound` comes from the giver's wrapping; without one (an older server) it goes by weight alone.
 */
/** What's inside is the point of shaking: louder than the knocks of the box itself. */
const INSIDE_GAIN = 2;
let insideUntil = 0;

export function shakeInside(weight: 'light' | 'medium' | 'heavy' | undefined, shape: Shape, sound?: 'rattle' | 'pour' | 'clink' | 'slosh' | 'thud' | 'rustle') {
    const ac = audio();
    if (!ac) return;
    played('shakeInside');
    // The gift's own knocks on the table stay quiet meanwhile, so what's inside is what you hear.
    insideUntil = ac.currentTime + 1;
    let at = 0;
    if (shape === 'sack') {
        // The paper crinkles, then whatever's inside slides down to the bottom.
        [0, 0.05, 0.1, 0.16, 0.21].forEach((start, i) => noise(ac, { start, duration: 0.035, from: 3400 - i * 200, to: 2200, volume: INSIDE_GAIN * 0.09, q: 2.4 }));
        noise(ac, { start: 0.24, duration: 0.12, from: 700, to: 300, volume: INSIDE_GAIN * 0.08, q: 0.8 });
        if (!sound || sound === 'thud' || sound === 'rustle') {
            if (weight !== 'light') tone(ac, { start: 0.34, freq: weight === 'heavy' ? 75 : 115, endFreq: 60, duration: 0.14, volume: INSIDE_GAIN * (weight === 'heavy' ? 0.36 : 0.2) });
            return;
        }
        at = 0.32;
    }
    if (shape === 'bag') {
        // Tissue paper, a card sliding, then whatever's underneath.
        [0, 0.08, 0.15, 0.24].forEach((start, i) => noise(ac, { start, duration: 0.05, from: 4800 - i * 300, to: 3000, volume: INSIDE_GAIN * 0.1, q: 1.4 }));
        if (!sound || sound === 'thud') {
            if (weight !== 'light') tone(ac, { start: 0.3, freq: weight === 'heavy' ? 70 : 110, endFreq: 60, duration: 0.16, volume: INSIDE_GAIN * (weight === 'heavy' ? 0.4 : 0.22) });
            return;
        }
        at = 0.3;
    }
    const loud = weight === 'heavy' ? 1.3 : weight === 'light' ? 0.7 : 1;
    const low = weight === 'heavy' ? 0.75 : weight === 'light' ? 1.25 : 1;
    switch (sound) {
        case 'rattle':
            // Two shakes' worth of little hard pieces clattering.
            for (const shake of [0, 0.32]) {
                for (let i = 0; i < 9; i++) {
                    const f = (2400 + Math.random() * 2200) * low;
                    noise(ac, { start: at + shake + i * 0.022 + Math.random() * 0.02, duration: 0.018, from: f, to: f * 0.8, volume: INSIDE_GAIN * 0.09 * loud, q: 6 });
                }
            }
            return;
        case 'pour':
            // Lots of tiny loose bits (puzzle pieces, beans) sliding to one end, then back: a soft
            // hiss with a fine patter in it, like tipping a box of sand.
            for (const [shake, from, to] of [[0, 2600, 1400], [0.34, 2200, 1200]] as const) {
                noise(ac, { start: at + shake, duration: 0.28, from: from * low, to: to * low, volume: INSIDE_GAIN * 0.1 * loud, q: 0.7 });
                for (let i = 0; i < 14; i++) {
                    const f = (3200 + Math.random() * 1800) * low;
                    noise(ac, { start: at + shake + 0.03 + i * 0.016 + Math.random() * 0.012, duration: 0.008, from: f, to: f * 0.9, volume: INSIDE_GAIN * 0.035 * loud, q: 5 });
                }
            }
            return;
        case 'clink':
            // Hard pieces knocking together (stones, steel, glass): a muffled knock, then a few
            // short rings that the box keeps from ringing on.
            for (const [shake, hits] of [[0, [0, 0.05]], [0.32, [0, 0.07, 0.11]]] as const) {
                noise(ac, { start: at + shake, duration: 0.05, from: 900 * low, to: 400 * low, volume: INSIDE_GAIN * 0.09 * loud, q: 1 });
                for (const h of hits) {
                    const f = 2300 + Math.random() * 900;
                    tone(ac, { start: at + shake + h + 0.01, freq: f, endFreq: f * 0.995, duration: 0.11, volume: INSIDE_GAIN * 0.07 * loud });
                    tone(ac, { start: at + shake + h + 0.01, freq: f * 2.7, endFreq: f * 2.69, duration: 0.06, volume: INSIDE_GAIN * 0.025 * loud });
                }
            }
            return;
        case 'slosh':
            // Liquid rushing one way, then back, with a glug.
            noise(ac, { start: at, duration: 0.26, from: 280 * low, to: 900 * low, volume: INSIDE_GAIN * 0.22 * loud, q: 1.2 });
            noise(ac, { start: at + 0.22, duration: 0.3, from: 900 * low, to: 260 * low, volume: INSIDE_GAIN * 0.18 * loud, q: 1.2 });
            tone(ac, { start: at + 0.12, freq: 230 * low, endFreq: 140 * low, duration: 0.09, type: 'triangle', volume: INSIDE_GAIN * 0.1 * loud });
            tone(ac, { start: at + 0.36, freq: 200 * low, endFreq: 120 * low, duration: 0.08, type: 'triangle', volume: INSIDE_GAIN * 0.07 * loud });
            return;
        case 'rustle':
            // Something soft shifts: barely there.
            noise(ac, { start: at, duration: 0.22, from: 1800, to: 900, volume: INSIDE_GAIN * 0.07, q: 0.5 });
            noise(ac, { start: at + 0.26, duration: 0.18, from: 1500, to: 800, volume: INSIDE_GAIN * 0.05, q: 0.5 });
            return;
    }
    // A thud (or no sound given): one solid thing, how heavy it is in how it lands.
    if (weight === 'light') {
        if (sound === 'thud') {
            noise(ac, { start: at, duration: 0.1, from: 1200, to: 600, volume: INSIDE_GAIN * 0.1, q: 1 });
            tone(ac, { start: at + 0.1, freq: 220, endFreq: 160, duration: 0.06, volume: INSIDE_GAIN * 0.16 });
            return;
        }
        // Something small skitters about.
        [0, 0.1, 0.17, 0.29, 0.36].forEach((start, i) => noise(ac, { start, duration: 0.03, from: 2600 + i * 150, to: 1800, volume: INSIDE_GAIN * 0.1, q: 4 }));
    } else if (weight === 'heavy') {
        // One solid shift, then a heavy thud against the side.
        noise(ac, { start: at, duration: 0.18, from: 300, to: 120, volume: INSIDE_GAIN * 0.22, q: 0.8 });
        tone(ac, { start: at + 0.16, freq: 75, endFreq: 48, duration: 0.24, volume: INSIDE_GAIN * 0.5 });
    } else {
        // Something slides and knocks.
        noise(ac, { start: at, duration: 0.16, from: 900, to: 400, volume: INSIDE_GAIN * 0.14, q: 1 });
        tone(ac, { start: at + 0.14, freq: 140, endFreq: 95, duration: 0.11, volume: INSIDE_GAIN * 0.3 });
        tone(ac, { start: at + 0.32, freq: 130, endFreq: 90, duration: 0.09, volume: INSIDE_GAIN * 0.18 });
    }
}

// -------------------------------------------------------------------------------------------------
// The unwrap ceremony: each wrapping's cues (unwrapSounds.ts), timed to the reveal's stages, on its
// own bus so Skip (or a newer reveal) can fade it out mid-way. Soft and warm on purpose, and each
// wrapping sounds like itself: ribbon and paper, a staple or tape, tissue, a can's cap, a card.
// -------------------------------------------------------------------------------------------------

/** A room to play in: a short synthetic reverb (decaying noise), made once per audio context. */
const rooms = new WeakMap<BaseAudioContext, ConvolverNode>();
function room(ac: BaseAudioContext, out: AudioNode): AudioNode {
    let conv = rooms.get(ac);
    if (!conv) {
        conv = ac.createConvolver();
        const len = Math.floor(ac.sampleRate * 2.4);
        const ir = ac.createBuffer(2, len, ac.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
        }
        conv.buffer = ir;
        rooms.set(ac, conv);
    }
    const send = ac.createGain();
    send.gain.value = 0.32;
    send.connect(conv);
    conv.connect(out);
    return send;
}

type Voice = { freq: number; endFreq?: number; at: number; dur: number; vol: number; type?: OscillatorType; attack?: number; wet?: boolean };

function voice(ac: BaseAudioContext, dry: AudioNode, wet: AudioNode, t0: number, v: Voice) {
    const t = t0 + v.at, attack = v.attack ?? 0.01;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = v.type ?? 'sine';
    osc.frequency.setValueAtTime(v.freq, t);
    if (v.endFreq) osc.frequency.exponentialRampToValueAtTime(v.endFreq, t + v.dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v.vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + v.dur);
    osc.connect(g).connect(dry);
    if (v.wet) g.connect(wet);
    osc.start(t);
    osc.stop(t + v.dur + 0.05);
}

/** Filtered noise with a shaped swell (attack, hold, release), optionally sparse (crinkle). */
function hiss(ac: BaseAudioContext, dry: AudioNode, wet: AudioNode | null, t0: number, o: {
    at: number; dur: number; vol: number; from: number; to: number; q?: number; attack?: number; type?: BiquadFilterType; crinkle?: number;
}) {
    const t = t0 + o.at;
    const len = Math.max(1, Math.floor(ac.sampleRate * o.dur));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    if (o.crinkle) {
        // Paper: little crackles at random, each a few ms, louder and quieter.
        let left = 0, amp = 0;
        for (let i = 0; i < len; i++) {
            if (left <= 0 && Math.random() < o.crinkle / ac.sampleRate) {
                left = Math.floor(ac.sampleRate * (0.001 + Math.random() * 0.005));
                amp = 0.25 + Math.random() * 0.75;
            }
            d[i] = left-- > 0 ? (Math.random() * 2 - 1) * amp : (Math.random() * 2 - 1) * 0.03;
        }
    } else for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.from, t);
    f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    const g = ac.createGain();
    const attack = o.attack ?? 0.02;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + attack);
    g.gain.setValueAtTime(o.vol, t + Math.max(attack, o.dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(g).connect(dry);
    if (wet) g.connect(wet);
    src.start(t);
    src.stop(t + o.dur + 0.05);
}

/** A brass-ish note: two slightly detuned saws through a filter that opens on the attack ("bwah"). */
function brass(ac: BaseAudioContext, dry: AudioNode, wet: AudioNode, t0: number, freq: number, at: number, dur: number, vol: number) {
    const t = t0 + at;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.5;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(freq * 7, t + 0.06);
    f.frequency.exponentialRampToValueAtTime(freq * 3, t + Math.min(0.4, dur));
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.025);
    g.gain.setValueAtTime(vol * 0.8, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (const cents of [-7, 7]) {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = freq;
        o.detune.value = cents;
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 0.05);
    }
    f.connect(g).connect(dry);
    g.connect(wet);
}

const B4n = 493.88, D5n = 587.33;
const A3 = 220, C4 = 261.63, E4 = 329.63, G4b = 392, C5b = 523.25, E5b = 659.25, G5b = 783.99, C6b = 1046.5, E6b = 1318.5, G6 = 1567.98, C7 = 2093;

/**
 * Schedules an unwrap's cues on `ac` from `t0`, into `out`. Cue times (and the lengths of the ones
 * that follow a move) are at normal speed: `speed` brings them in sooner. Notes keep their length.
 */
export function scoreCeremony(ac: BaseAudioContext, out: AudioNode, t0: number, plan: UnwrapCue[], speed = 1) {
    const wet = room(ac, out);
    for (const c of plan) playCue(ac, out, wet, t0, { ...c, at: c.at / speed, ...(c.dur ? { dur: c.dur / speed } : {}) });
}

/** A crackle of paper: `rate` crackles a second. */
const crinkle = (ac: BaseAudioContext, out: AudioNode, wet: AudioNode | null, t0: number, at: number, dur: number, vol: number, from: number, to: number, rate: number, q = 0.8) =>
    hiss(ac, out, wet, t0, { at, dur, vol, from, to, q, attack: Math.min(0.03, dur / 3), crinkle: rate });

function playCue(ac: BaseAudioContext, out: AudioNode, wet: AudioNode, t0: number, c: UnwrapCue) {
    const at = c.at, p = c.pitch ?? 1, loud = c.loud ?? 1, dur = c.dur ?? 1;
    switch (c.cue) {
        case 'rise':
            // The gift rises into the light: a soft held swell.
            voice(ac, out, wet, t0, { freq: C4 / 2, at: at + 0.05, dur: 1.5, vol: 0.07, type: 'triangle', attack: 0.5 });
            voice(ac, out, wet, t0, { freq: G5b, at: at + 0.15, dur: 1.4, vol: 0.025, attack: 0.6, wet: true });
            voice(ac, out, wet, t0, { freq: C6b * 1.003, at: at + 0.25, dur: 1.3, vol: 0.018, attack: 0.6, wet: true });
            hiss(ac, out, wet, t0, { at, dur: 1.1, vol: 0.04, from: 300, to: 1400, type: 'lowpass', q: 0.5, attack: 0.5 });
            return;
        case 'ribbon':
            // Satin sliding off.
            hiss(ac, out, wet, t0, { at, dur: 0.5, vol: 0.11, from: 1400, to: 3000, q: 0.9, attack: 0.18 });
            hiss(ac, out, wet, t0, { at: at + 0.45, dur: 0.35, vol: 0.07, from: 2600, to: 1800, q: 0.9, attack: 0.08 });
            return;
        case 'bow':
            // The bow lets go with a little pluck.
            voice(ac, out, wet, t0, { freq: E6b, at, dur: 0.6, vol: 0.05, wet: true });
            voice(ac, out, wet, t0, { freq: E6b * 2, at, dur: 0.25, vol: 0.012, wet: true });
            return;
        case 'seal':
            // The envelope's sticker peels off (a short sticky crackle) and comes free with a tick.
            crinkle(ac, out, null, t0, at, 0.14, 0.16, 2400, 5200, 3500, 1);
            hiss(ac, out, wet, t0, { at: at + 0.14, dur: 0.03, vol: 0.08, from: 4200, to: 3600, q: 5, attack: 0.002 });
            return;
        case 'staple':
            // A staple pings off: a tiny bright metal ring, with a tick as it lets go.
            hiss(ac, out, null, t0, { at, dur: 0.025, vol: 0.12, from: 6000, to: 5000, q: 6, attack: 0.002 });
            voice(ac, out, wet, t0, { freq: 3950, endFreq: 3700, at: at + 0.01, dur: 0.32, vol: 0.045, attack: 0.003, wet: true });
            voice(ac, out, wet, t0, { freq: 3950 * 1.48, at: at + 0.01, dur: 0.12, vol: 0.015, attack: 0.003, wet: true });
            // ...and lands, tink.
            voice(ac, out, wet, t0, { freq: 4600, at: at + 0.42, dur: 0.09, vol: 0.02, attack: 0.002, wet: true });
            return;
        case 'tape':
            // Tape peeling off paper: a quick, dense, rising crackle.
            crinkle(ac, out, null, t0, at, 0.3, 0.2, 1600, 4400, 5000, 1.1);
            hiss(ac, out, null, t0, { at, dur: 0.3, vol: 0.05, from: 700, to: 1500, q: 0.8, attack: 0.05 });
            return;
        case 'clip':
            // A wooden clothespin: its spring lets go, clack-clack.
            [0, 0.08].forEach((d, i) => {
                voice(ac, out, wet, t0, { freq: (i ? 1150 : 900), endFreq: (i ? 1000 : 780), at: at + d, dur: 0.05, vol: 0.12, attack: 0.002 });
                hiss(ac, out, null, t0, { at: at + d, dur: 0.025, vol: 0.1, from: 2200, to: 1800, q: 4, attack: 0.002 });
            });
            voice(ac, out, wet, t0, { freq: 1900, endFreq: 1700, at: at + 0.01, dur: 0.12, vol: 0.01, type: 'triangle', attack: 0.003, wet: true }); // the spring
            return;
        case 'tear':
            // The paper tears (a quick, dense crackle that rises as the rip runs), the halves crinkle as
            // they peel away, and land with a soft flop.
            hiss(ac, out, wet, t0, { at, dur: 0.42, vol: 0.5, from: 1500, to: 4200, q: 0.9, attack: 0.03, crinkle: 2400 });
            hiss(ac, out, null, t0, { at: at + 0.02, dur: 0.38, vol: 0.12, from: 500, to: 900, q: 0.8, attack: 0.03 }); // body of the rip
            hiss(ac, out, wet, t0, { at: at + 0.4, dur: 0.6, vol: 0.22, from: 3800, to: 2600, q: 0.7, attack: 0.05, crinkle: 320 });
            hiss(ac, out, null, t0, { at: at + 0.95, dur: 0.28, vol: 0.1, from: 700, to: 220, type: 'lowpass', q: 0.6, attack: 0.03 });
            return;
        case 'unroll':
            // A paper sack's rolled top undone: stiff kraft paper crinkling, drier and slower than a rip.
            crinkle(ac, out, wet, t0, at, dur, 0.24, 2800, 1900, 170, 0.9);
            hiss(ac, out, null, t0, { at, dur, vol: 0.04, from: 600, to: 900, q: 0.7, attack: dur * 0.3 });
            return;
        case 'sackOpen':
            // The mouth pulled open: a papery "fwump" of air.
            hiss(ac, out, null, t0, { at, dur: 0.2, vol: 0.18, from: 1100, to: 260, type: 'lowpass', q: 0.7, attack: 0.01 });
            crinkle(ac, out, null, t0, at, 0.12, 0.12, 3000, 2200, 900);
            voice(ac, out, wet, t0, { freq: 150, endFreq: 95, at, dur: 0.14, vol: 0.07, attack: 0.005 });
            return;
        case 'tension':
            // A rising tone under the strain.
            voice(ac, out, wet, t0, { freq: A3, endFreq: A3 * 2, at, dur: Math.max(0.1, dur - 0.02), vol: 0.035, type: 'triangle', attack: dur * 0.8, wet: true });
            return;
        case 'roll': {
            // The lid strains: a quiet mallet roll, quickening and growing. It stops just short of the
            // open, for a breath of silence. A can's is hollower and higher; a hatbox's lower and rounder.
            const [f, to] = c.lid === 'can' ? [260, 200] : c.lid === 'hatbox' ? [120, 85] : [150, 105];
            for (let x = 0; x < dur;) {
                const k = x / dur;
                voice(ac, out, wet, t0, { freq: f * p, endFreq: to * p, at: at + x, dur: 0.09, vol: 0.03 + 0.17 * k * k, type: c.lid === 'can' ? 'triangle' : 'sine' });
                hiss(ac, out, null, t0, { at: at + x, dur: 0.04, vol: 0.02 + 0.08 * k * k, from: 420 * p, to: 260 * p, q: 1.2, attack: 0.004 });
                x += 0.15 - 0.115 * k;
            }
            return;
        }
        case 'knock':
            // The lid dropping back after a push.
            if (c.lid === 'can') {
                voice(ac, out, wet, t0, { freq: 520 * p, endFreq: 470 * p, at, dur: 0.12, vol: 0.05 + 0.05 * loud, type: 'triangle', attack: 0.003 });
                hiss(ac, out, null, t0, { at, dur: 0.03, vol: 0.05 * loud + 0.03, from: 2400, to: 1800, q: 5, attack: 0.003 });
            } else if (c.lid === 'hatbox') {
                voice(ac, out, wet, t0, { freq: 190 * p, endFreq: 140 * p, at, dur: 0.1, vol: 0.06 + 0.06 * loud, attack: 0.003 });
                hiss(ac, out, null, t0, { at, dur: 0.05, vol: 0.04 + 0.05 * loud, from: 1100 * p, to: 900 * p, q: 3, attack: 0.003 });
            } else hiss(ac, out, null, t0, { at, dur: 0.05, vol: 0.03 + 0.09 * loud, from: 1700 * p, to: 1500 * p, q: 6, attack: 0.003 });
            return;
        case 'wobble':
            // A tissue bundle pushed from inside: a soft rustle.
            crinkle(ac, out, wet, t0, at - 0.06, 0.24, 0.06 + 0.08 * loud, 4600, 3200, 900, 0.7);
            return;
        case 'flutter':
            // An envelope's flap lifting and settling: a light paper flick.
            crinkle(ac, out, null, t0, at, 0.07, 0.04 + 0.05 * loud, 3200, 2200, 1200, 1.4);
            hiss(ac, out, null, t0, { at: at + 0.08, dur: 0.03, vol: 0.02 + 0.03 * loud, from: 2600, to: 2200, q: 4, attack: 0.002 });
            return;
        case 'whoosh':
            // Air swelling into the open.
            hiss(ac, out, null, t0, { at, dur, vol: 0.13, from: 600, to: 7000, type: 'bandpass', q: 0.7, attack: dur * 0.97 });
            return;
        case 'lift':
            // A bag or sack lifted and turned over: a soft swing of air, and its paper (or tissue) rustling.
            hiss(ac, out, null, t0, { at, dur, vol: 0.07, from: 300, to: 1300, type: 'lowpass', q: 0.6, attack: dur * 0.5 });
            if (c.what === 'tissue') crinkle(ac, out, wet, t0, at + 0.1, dur * 0.8, 0.07, 4800, 3400, 500, 0.7);
            else crinkle(ac, out, wet, t0, at + 0.1, dur * 0.8, 0.1, 2700, 2000, 160, 0.9);
            return;
        case 'spill':
            // One thing tumbling out: a tuft of tissue (an airy rustle) or a ball of crumpled paper (a crackle).
            if (c.what === 'tissue') crinkle(ac, out, wet, t0, at, 0.26, 0.06 + 0.06 * loud, 4200, 2600, 800, 0.6);
            else {
                crinkle(ac, out, wet, t0, at, 0.14, 0.1 + 0.08 * loud, 2600, 1700, 1300, 1);
                voice(ac, out, wet, t0, { freq: 320, endFreq: 240, at: at + 0.12, dur: 0.04, vol: 0.03 * loud, attack: 0.002 });
            }
            return;
        case 'lidOff':
            if (c.lid === 'can') {
                // A cardboard tube's cap pulled off: the hollow "pomp" of air rushing in.
                voice(ac, out, wet, t0, { freq: 190 * p, endFreq: 480 * p, at, dur: 0.09, vol: 0.42, attack: 0.004 });
                voice(ac, out, wet, t0, { freq: 380 * p, endFreq: 300 * p, at: at + 0.06, dur: 0.22, vol: 0.06, type: 'triangle', attack: 0.004, wet: true });
                hiss(ac, out, wet, t0, { at, dur: 0.18, vol: 0.16, from: 2200, to: 400, type: 'lowpass', q: 0.7, attack: 0.004 });
            } else if (c.lid === 'hatbox') {
                // A round lid sliding up off its drum: a low whump and a breath of air.
                voice(ac, out, wet, t0, { freq: 120 * p, endFreq: 45 * p, at, dur: 0.34, vol: 0.45, attack: 0.006 });
                hiss(ac, out, wet, t0, { at, dur: 0.35, vol: 0.22, from: 1600, to: 260, type: 'lowpass', q: 0.7, attack: 0.01 });
            } else {
                // A punchy hit: a kick and a burst of air.
                voice(ac, out, wet, t0, { freq: 160 * p, endFreq: 42 * p, at, dur: 0.38, vol: 0.55, attack: 0.004 });
                hiss(ac, out, wet, t0, { at, dur: 0.3, vol: 0.28, from: 3000, to: 300, type: 'lowpass', q: 0.7, attack: 0.004 });
            }
            return;
        case 'burst':
            // The tissue bundle bursts off: a big airy rustle and a soft pop.
            crinkle(ac, out, wet, t0, at, 0.5, 0.24, 5200, 2400, 1400, 0.7);
            hiss(ac, out, wet, t0, { at, dur: 0.3, vol: 0.18, from: 3000, to: 300, type: 'lowpass', q: 0.7, attack: 0.004 });
            voice(ac, out, wet, t0, { freq: 130, endFreq: 55, at, dur: 0.22, vol: 0.25, attack: 0.004 });
            return;
        case 'cardSlide':
            // The flap swings open and the card slides up out of the envelope: paper on paper.
            hiss(ac, out, null, t0, { at, dur: 0.12, vol: 0.07, from: 2400, to: 1500, q: 1.2, attack: 0.01 });
            hiss(ac, out, wet, t0, { at: at + 0.08, dur: 0.4, vol: 0.13, from: 800, to: 2800, q: 0.6, attack: 0.12 });
            hiss(ac, out, null, t0, { at: at + 0.5, dur: 0.03, vol: 0.05, from: 3000, to: 2600, q: 4, attack: 0.002 });
            return;
        case 'packing':
            // The crumpled packing paper in the opened box.
            crinkle(ac, out, wet, t0, at, 0.45, 0.13, 3600, 2400, 700, 0.8);
            return;
        case 'land': {
            // What's inside slides out of the mouth and lands.
            hiss(ac, out, null, t0, { at: Math.max(0, at - 0.22), dur: 0.22, vol: 0.07, from: 1300, to: 500, q: 0.8, attack: 0.05 });
            if (c.land === 'box') {
                // A little cardboard box: a thump.
                voice(ac, out, wet, t0, { freq: 150 * p, endFreq: 80 * p, at, dur: 0.15, vol: 0.4, attack: 0.003 });
                hiss(ac, out, null, t0, { at, dur: 0.06, vol: 0.2, from: 420 * p, to: 160 * p, q: 0.9, attack: 0.003 });
            } else if (c.land === 'thud') {
                // Something solid.
                voice(ac, out, wet, t0, { freq: 110 * p, endFreq: 52 * p, at, dur: 0.22, vol: 0.45, attack: 0.003 });
                hiss(ac, out, null, t0, { at, dur: 0.08, vol: 0.16, from: 320, to: 120, q: 0.8, attack: 0.003 });
            } else if (c.land === 'clink') {
                // Something small and hard: it clinks and skitters.
                [0, 0.07, 0.15].forEach((d, i) => {
                    const f = (2300 + i * 380) * p;
                    voice(ac, out, wet, t0, { freq: f, at: at + d, dur: 0.12 - i * 0.02, vol: 0.05 - i * 0.012, attack: 0.002, wet: true });
                    voice(ac, out, wet, t0, { freq: f * 2.76, at: at + d, dur: 0.05, vol: 0.012, attack: 0.002 });
                    hiss(ac, out, null, t0, { at: at + d, dur: 0.018, vol: 0.06 - i * 0.015, from: 5200, to: 4000, q: 6, attack: 0.002 });
                });
            } else {
                // Something soft: a flop.
                hiss(ac, out, null, t0, { at, dur: 0.18, vol: 0.2, from: 800, to: 200, type: 'lowpass', q: 0.6, attack: 0.004 });
                voice(ac, out, wet, t0, { freq: 95 * p, endFreq: 60 * p, at, dur: 0.12, vol: 0.18, attack: 0.004 });
            }
            return;
        }
        case 'fanfare':
            // It opens: a brassy "ta-daa", a run of bells going up, and a warm chord that rings out.
            [G4b, B4n, D5n].forEach(f => brass(ac, out, wet, t0, f, at + 0.02, 0.13, 0.03)); // ta-
            [C4, E4, G4b, C5b].forEach(f => brass(ac, out, wet, t0, f, at + 0.17, 1.5, 0.032)); // -daa
            [C6b, E6b, G6, C7, E6b * 2].forEach((f, i) => {
                voice(ac, out, wet, t0, { freq: f, at: at + 0.32 + i * 0.075, dur: 1.1, vol: 0.045, wet: true });
                voice(ac, out, wet, t0, { freq: f * 2.76, at: at + 0.32 + i * 0.075, dur: 0.35, vol: 0.007, wet: true }); // the bell's ring
            });
            [C4, E4, G4b, C5b, E5b, G5b].forEach((f, i) => {
                voice(ac, out, wet, t0, { freq: f, at: at + 0.17 + i * 0.012, dur: 3.6, vol: 0.035, type: 'triangle', attack: 0.15, wet: true });
            });
            hiss(ac, out, wet, t0, { at: at + 0.05, dur: 1.8, vol: 0.05, from: 6000, to: 9000, type: 'highpass', q: 0.5, attack: 0.15 });
            return;
    }
}
