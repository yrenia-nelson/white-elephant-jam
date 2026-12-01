/**
 * The orientation film's music: a slightly tacky holiday lounge loop (electric piano, walking-ish
 * bass, vibraphone tune, sleigh bells), synthesized with Web Audio at play time. An original tune,
 * eight bars, looped. It ducks while the narrator speaks.
 *
 * The score is plain data, and `scoreBar` writes one bar into any BaseAudioContext: the live player
 * below schedules it a little ahead, and an OfflineAudioContext can render it to a file.
 */

import { BAR, BEAT, SCORE } from './filmScore';

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** Lounge swing: the "and" of each beat lands late. */
const swing = (beats: number) => (beats % 1 === 0.5 ? Math.floor(beats) + 0.64 : beats) * BEAT;

function env(ac: BaseAudioContext, out: AudioNode, t: number, peak: number, decay: number, attack = 0.006) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(out);
    return g;
}

/** A Rhodes-ish electric piano note (two-operator FM, the bell fades first). */
function piano(ac: BaseAudioContext, out: AudioNode, t: number, midi: number, len: number, vol: number) {
    const f = hz(midi);
    const end = t + len + 0.3;
    const g = env(ac, out, t, vol, len + 0.3);
    const car = ac.createOscillator();
    const mod = ac.createOscillator();
    const idx = ac.createGain();
    car.frequency.value = f;
    mod.frequency.value = f;
    idx.gain.setValueAtTime(f * 1.4, t);
    idx.gain.exponentialRampToValueAtTime(f * 0.15, t + 0.35);
    mod.connect(idx).connect(car.frequency);
    car.connect(g);
    car.start(t); mod.start(t);
    car.stop(end); mod.stop(end);
}

/** A vibraphone note: soft sine with a quiet overtone and the motor's wobble. */
function vibes(ac: BaseAudioContext, out: AudioNode, t: number, midi: number, len: number, vol: number) {
    const f = hz(midi);
    const ring = Math.max(0.9, len * BEAT + 0.6);
    const g = env(ac, out, t, vol, ring, 0.004);
    const wob = ac.createGain();
    wob.gain.value = 0.75;
    const lfo = ac.createOscillator();
    const depth = ac.createGain();
    lfo.frequency.value = 5.2;
    depth.gain.value = 0.25;
    lfo.connect(depth).connect(wob.gain);
    wob.connect(g);
    const a = ac.createOscillator();
    const b = ac.createOscillator();
    const bg = ac.createGain();
    a.frequency.value = f;
    b.frequency.value = f * 4;
    bg.gain.value = 0.08;
    a.connect(wob);
    b.connect(bg).connect(wob);
    for (const o of [a, b, lfo]) { o.start(t); o.stop(t + ring + 0.05); }
}

function bass(ac: BaseAudioContext, out: AudioNode, t: number, midi: number, len: number, vol: number) {
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz(midi);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const g = env(ac, out, t, vol, len, 0.01);
    o.connect(lp).connect(g);
    o.start(t);
    o.stop(t + len + 0.05);
}

let noiseBuf: AudioBuffer | null = null;
function bells(ac: BaseAudioContext, out: AudioNode, t: number, vol: number) {
    if (!noiseBuf || noiseBuf.sampleRate !== ac.sampleRate) {
        noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.2), ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ac.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 9000;
    hp.Q.value = 1.5;
    const g = env(ac, out, t, vol, 0.12, 0.003);
    src.connect(hp).connect(g);
    src.start(t);
    src.stop(t + 0.15);
}

/** Write bar `i` of the loop (any i: it wraps) into `out`, starting at time t0. */
export function scoreBar(ac: BaseAudioContext, out: AudioNode, t0: number, i: number) {
    const bar = SCORE[((i % SCORE.length) + SCORE.length) % SCORE.length];
    const next = SCORE[(i + 1) % SCORE.length];
    // Bass: root, fifth, and a half-step slide into the next bar's root.
    bass(ac, out, t0, bar.bass[0], BEAT * 1.6, 0.5);
    bass(ac, out, t0 + 2 * BEAT, bar.bass[1], BEAT * 1.3, 0.42);
    bass(ac, out, t0 + swing(3.5), next.bass[0] - 1, BEAT * 0.45, 0.35);
    // Piano: a lounge comp (on the one, the "and" of two, and four).
    for (const [at, len, vol] of [[0, 1.2, 0.07], [1.5, 0.5, 0.05], [3, 0.8, 0.055]] as const) {
        for (const m of bar.chord) piano(ac, out, t0 + swing(at), m, len * BEAT, vol);
    }
    for (const note of bar.tune) vibes(ac, out, t0 + swing(note.at), note.midi, note.len, 0.16);
    // Sleigh bells on the eighths, leaning on two and four.
    for (let k = 0; k < 8; k++) bells(ac, out, t0 + swing(k / 2), k === 2 || k === 6 ? 0.09 : 0.035);
}

/**
 * The ending: a vibraphone run up to a big final chord over the bass, with a sleigh-bell roll, left
 * to ring. Written from t0; about 4 s long.
 */
export function scoreEnding(ac: BaseAudioContext, out: AudioNode, t0: number) {
    [72, 76, 79, 84].forEach((m, i) => vibes(ac, out, t0 + i * BEAT * 0.25, m, 0.5, 0.15));
    const hit = t0 + BEAT;
    bass(ac, out, hit, 36, 3.5, 0.55);
    bass(ac, out, hit, 48, 3.5, 0.3);
    for (const m of [64, 67, 69, 74, 76]) piano(ac, out, hit, m, 3.2, 0.07); // C6/9
    vibes(ac, out, hit, 88, 6, 0.14);
    for (let k = 0; k < 14; k++) bells(ac, out, hit + k * 0.06, 0.05 * (1 - k / 16));
}

/** Music level, and how far it dips under the narrator. */
export const MUSIC_LEVEL = 0.8;
export const DUCKED_LEVEL = 0.28;

/**
 * Plays the loop live into `out` until stopped, scheduling a bar ahead. Starts with a short fade in;
 * `duck` dips it under the voice; `stop` fades it out.
 */
export function startMusic(ac: BaseAudioContext, out: AudioNode): { duck(on: boolean): void; hush(on: boolean): void; stop(): void; finish(): void } {
    const bus = ac.createGain();
    bus.gain.setValueAtTime(0.0001, ac.currentTime);
    bus.gain.setTargetAtTime(MUSIC_LEVEL, ac.currentTime, 0.15);
    bus.connect(out);
    let bar = 0;
    const start = ac.currentTime + 0.05;
    let next = start;
    const pump = () => {
        while (next < ac.currentTime + 0.6) {
            scoreBar(ac, bus, next, bar++);
            next += BAR;
        }
    };
    pump();
    const timer = setInterval(pump, 150);
    let ducked = false;
    let hushed = false;
    const level = (fast: boolean) => {
        bus.gain.cancelScheduledValues(ac.currentTime);
        bus.gain.setTargetAtTime(hushed ? 0.0001 : ducked ? DUCKED_LEVEL : MUSIC_LEVEL, ac.currentTime, fast ? 0.08 : 0.35);
    };
    return {
        duck(on) {
            if (on === ducked) return;
            ducked = on;
            level(on);
        },
        /** Out altogether for a moment (the film's awkward silence), then back. */
        hush(on) {
            if (on === hushed) return;
            hushed = on;
            level(on);
        },
        /** End on the closing chord (at the next beat) instead of cutting off, then let it ring out. */
        finish() {
            clearInterval(timer);
            const now = ac.currentTime;
            // On the next beat; whatever the loop had scheduled past it fades out under the ending.
            const at = start + Math.ceil((now - start + 0.05) / BEAT) * BEAT;
            const end = ac.createGain();
            end.connect(out);
            bus.gain.cancelScheduledValues(now);
            bus.gain.setTargetAtTime(0.0001, at - 0.05, 0.03);
            end.gain.setValueAtTime(MUSIC_LEVEL, now);
            end.gain.setValueAtTime(MUSIC_LEVEL, at + 2.5);
            end.gain.setTargetAtTime(0.0001, at + 2.5, 0.6);
            scoreEnding(ac, end, at);
            setTimeout(() => { bus.disconnect(); end.disconnect(); }, (at - now + 6) * 1000);
        },
        stop() {
            clearInterval(timer);
            bus.gain.cancelScheduledValues(ac.currentTime);
            bus.gain.setTargetAtTime(0.0001, ac.currentTime, 0.12);
            setTimeout(() => bus.disconnect(), 900);
        },
    };
}
