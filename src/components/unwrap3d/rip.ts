/**
 * Ripping the paper off yourself: on the opener's own screen the reveal holds at the paper beat, and
 * the paper comes off as fast as you tear at it (drag across the gift, or tap it). It's a scrub of the
 * reveal (the 3D paper is simulated ahead of time and can be drawn at any moment), so it can only go
 * forward. "Open it for me", or a few seconds without a tear, finishes it at the usual pace; then the
 * rest (the lid, what's inside) plays as it always does. Plain numbers, no browser: tested on their own.
 */
import { LID, PAPER } from './timeline';

export const RIP = {
    /** One tap tears this much of the paper (0 to 1). */
    tap: 0.12,
    /** Dragging this many pixels tears all of it. */
    dragPx: 2600,
    /** The paper comes off at most this fast (of the whole, a second): a hard yank still looks like tearing. */
    maxRate: 1.6,
    /** Finishing it for you, at the usual pace (the paper beat, PAPER to LID). */
    autoRate: 1000 / (LID - PAPER),
    /** No tear for this long (ms), and it's finished for you (everyone else's reveal has moved on). */
    idleMs: 3_000,
    /** However it's going, it's finished for you after this long held (ms). */
    maxHoldMs: 10_000,
    /** A tearing sound each time this much more of the paper comes off. */
    soundEvery: 0.18,
    /** Ripping it live: once this much of the paper's off, the rest is pulled off for you. */
    liveEnough: 0.6,
    /** Ripping it live: a tearing sound at most this often (ms). */
    liveSoundMs: 140,
} as const;

export type RipState = {
    /** How much of the paper is off (0 to 1), as drawn. */
    progress: number;
    /** How much has been torn at (it catches up with this, no faster than maxRate). */
    target: number;
    /** Finishing it at the usual pace (the button, or idle, or the cap). */
    auto: boolean;
    /** When the hold began and the last tear (ms); null before the hold. */
    heldAt: number | null;
    lastTear: number;
    /** When the paper was all off (ms): the reveal goes on from LID then. */
    doneAt: number | null;
    /** How far along the last tearing sound was (live: when, ms). */
    sounded: number;
    /** Torn live (liveCloth.ts: the paper's simulated as you pull at it), not a scrub of the reveal. */
    live: boolean;
};

export const ripStart = (live = false): RipState => ({ progress: 0, target: 0, auto: false, heldAt: null, lastTear: 0, doneAt: null, sounded: 0, live });

/** You tore at it: `amount` of the whole (a tap: RIP.tap; a drag: its pixels / RIP.dragPx). */
export function ripTear(s: RipState, amount: number, now: number) {
    if (s.heldAt === null || s.doneAt !== null || amount <= 0) return;
    s.target = Math.min(1, s.target + amount);
    s.lastTear = now;
}

/** "Open it for me": it finishes at the usual pace. */
export function ripAuto(s: RipState) {
    s.auto = true;
}

/**
 * Moves it on to `now` (ms; dt since the last step). `revealMs` is where the reveal's own clock is
 * (unheld): the hold starts when it reaches the paper beat. Returns how many tearing sounds are due.
 */
export function ripStep(s: RipState, revealMs: number, now: number, dt: number): number {
    if (s.doneAt !== null) return 0;
    if (s.heldAt === null) {
        if (revealMs < PAPER) return 0;
        s.heldAt = now;
        s.lastTear = now;
    }
    if (!s.auto && (now - s.lastTear > RIP.idleMs || now - s.heldAt > RIP.maxHoldMs)) s.auto = true;
    const step = Math.max(0, dt) / 1000;
    if (s.auto) s.target = Math.min(1, Math.max(s.target, s.progress + RIP.autoRate * step));
    s.progress = Math.min(s.target, s.progress + RIP.maxRate * step);
    if (s.progress >= 1) s.doneAt = now;
    let sounds = 0;
    while (s.progress - s.sounded >= RIP.soundEvery) { s.sounded += RIP.soundEvery; sounds++; }
    return sounds;
}

/**
 * Ripping it live: the paper says how much of it is off (`progress`), how many new tears (`tore`) and
 * whether it's all off and gone (`done`). The hold starts at the paper beat as for a scrub; a few
 * seconds idle, the cap, or enough of it off and it's finished for you (s.auto: tell the paper).
 * Returns whether a tearing sound is due.
 */
export function ripLiveStep(s: RipState, revealMs: number, now: number, progress: number, tore: number, done: boolean): boolean {
    if (s.doneAt !== null) return false;
    if (s.heldAt === null) {
        if (revealMs < PAPER) return false;
        s.heldAt = now;
        s.lastTear = now;
    }
    s.progress = Math.max(s.progress, Math.min(1, progress));
    if (tore > 0) s.lastTear = now;
    if (!s.auto && (now - s.lastTear > RIP.idleMs || now - s.heldAt > RIP.maxHoldMs || s.progress >= RIP.liveEnough)) s.auto = true;
    if (done) { s.doneAt = now; s.progress = 1; }
    if (tore > 0 && now - s.sounded >= RIP.liveSoundMs) { s.sounded = now; return true; }
    return false;
}

/**
 * Where to draw the reveal (its ms at normal speed): as usual up to the paper beat, then the paper as
 * far as it's torn, then on from the lid in real time once it's all off.
 */
export function ripRevealMs(s: RipState, revealMs: number, now: number, speed = 1) {
    if (s.heldAt === null) return Math.min(revealMs, PAPER);
    if (s.doneAt === null) return s.live ? PAPER : PAPER + s.progress * (LID - PAPER);
    return LID + (now - s.doneAt) * speed;
}
