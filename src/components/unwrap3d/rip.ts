/**
 * Ripping the paper off yourself: on the opener's own screen the reveal holds at the paper beat, and
 * the paper comes off as fast as you tear at it (drag across the gift, or tap it). It's a scrub of the
 * reveal (the 3D paper is simulated ahead of time and can be drawn at any moment), so it can only go
 * forward. "Open it for me", or a few seconds without a tear, finishes it at the usual pace; then the
 * rest (the lid, what's inside) plays as it always does. Plain numbers, no browser: tested on their own.
 */
import { FLIP, LID, OPEN, PAPER, UNTIE } from './timeline';
import type { RipShare } from '../../../shared/protocol';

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
    idleMs: 8_000,
    /** However it's going, it's finished for you after this long held (ms). */
    maxHoldMs: 30_000,
    /** A tearing sound each time this much more of the paper comes off. */
    soundEvery: 0.18,
    /** Ripping it live: once this much of the paper's off, the rest is pulled off for you. */
    liveEnough: 0.6,
    /** Ripping it live: a tearing sound at most this often (ms). */
    liveSoundMs: 140,
    /** The bow: left alone this long at it, or held there this long at most, and it's pulled off for you (ms). */
    bowIdleMs: 8_000,
    bowMaxMs: 20_000,
    /** Tipping a bag out: it turns as far as you've turned it, at most this fast (of the way to where it spills, a second). */
    dumpRate: 4,
    /** The lid: left alone this long once it's ready to come off, or held this long at most (from its first push), and it's off (ms). */
    lidIdleMs: 8_000,
    lidMaxMs: 20_000,
} as const;

/**
 * Tipping a gift bag or paper sack out yourself (no paper to tear): it holds just as it's about to be
 * lifted and turned over, and turns as far as you turn it (either way, and back), until it's over far
 * enough that what's inside spills out; then the rest plays as usual. The hold's beat, and where it
 * goes on from once it's over: for paper, the paper beat and the lid.
 */
export const holdMs = (s: RipState) => (s.dump ? FLIP.tipFrom : PAPER);
export const goOnMs = (s: RipState) => (s.dump ? FLIP.tossFrom : LID);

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
    /**
     * The bow first: it holds at the untie beat until the bow's pulled off (or it's done for you), then
     * the ribbon slides off at the usual pace and it holds again at the paper. When it got to the bow
     * and when the bow came off (ms); null before.
     */
    bow: boolean;
    bowHeldAt: number | null;
    bowOffAt: number | null;
    /** A bag or sack, tipped out instead (progress: how far over, to where it spills; it can go back). */
    dump: boolean;
    /**
     * The lid last, off by hand: once the paper's off it strains as usual, then holds just as it would
     * fly off, until you pull it off (or tap). When it got to the lid's beat, when it was ready to come
     * off (the hold), when you last pulled at it, and when it came off (ms); null before.
     */
    lid: boolean;
    lidAt: number | null;
    lidReadyAt: number | null;
    lidTouch: number;
    lidOffAt: number | null;
    /** The lid's done for you too ("Open it for me", or you left the bow alone): not just the paper (s.auto can be that alone). */
    lidAuto: boolean;
    /** The lid came off by hand (pulled or tapped off), not by itself. */
    lidHand: boolean;
};

export const ripStart = (live = false, bow = false, dump = false, lid = false): RipState => ({ progress: 0, target: 0, auto: false, heldAt: null, lastTear: 0, doneAt: null, sounded: 0, live, bow, bowHeldAt: null, bowOffAt: null, dump, lid, lidAt: null, lidReadyAt: null, lidTouch: 0, lidOffAt: null, lidAuto: false, lidHand: false });

/**
 * The bow, before the rest (run each frame before the paper's step, on the reveal's own clock): it
 * holds at the untie beat; you pulled it off (ripBowOff), or "Open it for me" (s.auto), and it's off.
 * Left alone a few seconds (or the cap), and it's all done for you: the bow and the paper too (s.auto).
 * Returns true the frame it comes off.
 */
export function ripBowStep(s: RipState, revealMs: number, now: number): boolean {
    if (!s.bow || s.bowOffAt !== null) return false;
    if (s.bowHeldAt === null) {
        if (revealMs < UNTIE) return false;
        s.bowHeldAt = now;
        s.lastTear = now;
    }
    // Left alone at the bow (or held there too long): not into ripping it, so all of it's done for you.
    if (!s.auto && (now - s.lastTear > RIP.bowIdleMs || now - s.bowHeldAt > RIP.bowMaxMs)) { s.auto = true; s.lidAuto = true; }
    if (s.auto) { s.bowOffAt = now; return true; }
    return false;
}
/** You pulled the bow off. */
export function ripBowOff(s: RipState, now: number) {
    if (s.bow && s.bowHeldAt !== null && s.bowOffAt === null) s.bowOffAt = now;
}
/**
 * The reveal's clock with the bow's hold taken out (ms at normal speed): as usual up to the untie
 * beat, held there while you're at the bow, then on from there (everything after it that much later).
 */
export function ripBowMs(s: RipState, revealMs: number, speed = 1) {
    if (!s.bow || s.bowHeldAt === null) return s.bow ? Math.min(revealMs, UNTIE) : revealMs;
    if (s.bowOffAt === null) return UNTIE;
    return Math.max(UNTIE, revealMs - (s.bowOffAt - s.bowHeldAt) * speed);
}

/** Where the lid holds, ready to fly (the reveal's ms): the very end of its straining. */
export const LID_HOLD = OPEN - 1;

/**
 * The lid (run each frame after the paper's step, on the clock that gives: ripRevealMs). It can be
 * pulled at from its first push; it holds once it's ready to fly; pulled off (ripLidOff) and it's off.
 * "Open it for me" (s.lidAuto) has it fly as it always would; left alone there a few seconds (or the
 * cap), the same. Following someone (`following`): only their word, or a long silence, takes it off.
 * Returns true the frame it comes off.
 */
export function ripLidStep(s: RipState, revealMs: number, now: number, following = false): boolean {
    if (!s.lid || s.lidOffAt !== null) return false;
    if (s.lidAt === null) {
        if (revealMs < LID) return false;
        s.lidAt = now;
        s.lidTouch = now;
    }
    if (s.lidReadyAt === null && revealMs >= LID_HOLD) s.lidReadyAt = now;
    if (s.lidReadyAt === null) return false;
    const idle = now - Math.max(s.lidReadyAt, s.lidTouch) > (following ? RIP.lidIdleMs + 3_000 : RIP.lidIdleMs);
    if ((s.lidAuto && !following) || idle || now - s.lidAt > RIP.lidMaxMs + (following ? 3_000 : 0)) { s.lidOffAt = now; return true; }
    return false;
}
/** You pulled the lid off (or tapped it). */
export function ripLidOff(s: RipState, now: number) {
    if (s.lid && s.lidAt !== null && s.lidOffAt === null) { s.lidOffAt = now; s.lidHand = true; }
}
/** You're pulling at the lid: not idle. */
export const ripLidTouch = (s: RipState, now: number) => { s.lidTouch = now; };
/**
 * The reveal's clock with the lid's hold taken out (ms at normal speed; `revealMs` as ripRevealMs
 * gives it): as usual up to where the lid's ready to fly, held there, then flying from when it came
 * off (even if that was before it was ready: it flies at once).
 */
export function ripLidMs(s: RipState, revealMs: number, now: number, speed = 1) {
    if (!s.lid || s.lidAt === null) return s.lid ? Math.min(revealMs, LID_HOLD) : revealMs;
    if (s.lidOffAt === null) return Math.min(revealMs, LID_HOLD);
    return OPEN + Math.max(0, now - s.lidOffAt) * speed;
}

/** You tore at it: `amount` of the whole (a tap: RIP.tap; a drag: its pixels / RIP.dragPx). */
export function ripTear(s: RipState, amount: number, now: number) {
    if (s.heldAt === null || s.doneAt !== null || amount <= 0) return;
    s.target = Math.min(1, s.target + amount);
    s.lastTear = now;
}

/** Tipping it out: you've turned it this far over (0 to 1: 1 is where it spills), either way. */
export function ripDump(s: RipState, amount: number, now: number) {
    if (!s.dump || s.heldAt === null || s.doneAt !== null || s.auto) return;
    s.target = Math.max(0, Math.min(1, amount));
    s.lastTear = now;
}

/**
 * How near it is to being done for you (0 to 1), at whichever hold it's at (the bow, the paper or
 * tipping it, the lid): the nearer of going idle and the cap. 0 when it isn't held, or it's already
 * going on its own. For "Open it for me" to fill up as its time runs out.
 */
export function ripCountdown(s: RipState, now: number): number {
    const of = (a: number, b: number) => Math.min(1, Math.max(0, a, b));
    if (s.bow && s.bowHeldAt !== null && s.bowOffAt === null)
        return s.auto ? 0 : of((now - s.lastTear) / RIP.bowIdleMs, (now - s.bowHeldAt) / RIP.bowMaxMs);
    if (s.heldAt !== null && s.doneAt === null)
        return s.auto ? 0 : of((now - s.lastTear) / RIP.idleMs, (now - s.heldAt) / RIP.maxHoldMs);
    if (s.lid && s.lidAt !== null && s.lidOffAt === null && !s.lidAuto)
        return of(s.lidReadyAt === null ? 0 : (now - Math.max(s.lidReadyAt, s.lidTouch)) / RIP.lidIdleMs, (now - s.lidAt) / RIP.lidMaxMs);
    return 0;
}

/** "Open it for me": it finishes at the usual pace. */
export function ripAuto(s: RipState) {
    s.auto = true;
    s.lidAuto = true;
}

/**
 * Moves it on to `now` (ms; dt since the last step). `revealMs` is where the reveal's own clock is
 * (unheld): the hold starts when it reaches the paper beat. Returns how many tearing sounds are due.
 */
export function ripStep(s: RipState, revealMs: number, now: number, dt: number): number {
    if (s.doneAt !== null) return 0;
    if (s.heldAt === null) {
        if (revealMs < holdMs(s)) return 0;
        s.heldAt = now;
        s.lastTear = now;
    }
    if (!s.auto && (now - s.lastTear > RIP.idleMs || now - s.heldAt > RIP.maxHoldMs)) s.auto = true;
    const step = Math.max(0, dt) / 1000;
    if (s.auto) s.target = Math.min(1, Math.max(s.target, s.progress + (1000 / (goOnMs(s) - holdMs(s))) * step));
    // Tipping it: it follows your hand, over and back. Tearing: only ever more of it off.
    if (s.dump) s.progress = s.progress < s.target ? Math.min(s.target, s.progress + RIP.dumpRate * step) : Math.max(s.target, s.progress - RIP.dumpRate * step);
    else s.progress = Math.min(s.target, s.progress + RIP.maxRate * step);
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
export function ripLiveStep(s: RipState, revealMs: number, now: number, progress: number, tore: number, done: boolean, following = false): boolean {
    if (s.doneAt !== null) return false;
    if (s.heldAt === null) {
        if (revealMs < PAPER) return false;
        s.heldAt = now;
        s.lastTear = now;
    }
    s.progress = Math.max(s.progress, Math.min(1, progress));
    // (Following someone else's rip: it's their tearing that keeps it going, and their word that finishes it.)
    if (tore > 0 && !following) s.lastTear = now;
    if (!s.auto && (now - s.lastTear > RIP.idleMs || now - s.heldAt > RIP.maxHoldMs || (!following && s.progress >= RIP.liveEnough))) s.auto = true;
    if (done) { s.doneAt = now; s.progress = 1; }
    if (tore > 0 && now - s.sounded >= RIP.liveSoundMs) { s.sounded = now; return true; }
    return false;
}

/**
 * Where to draw the reveal (its ms at normal speed): as usual up to the paper beat, then the paper as
 * far as it's torn, then on from the lid in real time once it's all off.
 */
export function ripRevealMs(s: RipState, revealMs: number, now: number, speed = 1) {
    const hold = holdMs(s), on = goOnMs(s);
    if (s.heldAt === null) return Math.min(revealMs, hold);
    if (s.doneAt === null) return s.live ? hold : hold + s.progress * (on - hold);
    return on + (now - s.doneAt) * speed;
}

/**
 * Watching someone else rip their gift open (they share it: RipShare, over presence). Everyone else's
 * reveal holds at the paper beat too, and follows: their paper comes off as fast as the opener's (a
 * scrub), or on a box torn live, the same bit of paper is pulled the same way (it tears much the same,
 * if not exactly). When they're done, it's finished here too and the lid comes next, as on theirs.
 * Not a word from them soon after getting to the paper (they're not ripping it: no 3D there, say), or
 * none for a few seconds after (gone), and it's finished at the usual pace.
 */
export const RIP_FOLLOW = {
    /** At the paper with nothing from the opener yet: wait this long for them before going on (ms). */
    graceMs: 1_000,
} as const;
export type RipFollow = {
    /** Heard from them about this gift at all; when last. */
    said: boolean;
    heardAt: number;
    /** How much they've got off, and whether it's all off. */
    pr: number;
    done: boolean;
    /** They're at the bow, pulling it this far (the bow's offset, in the gift's own space); it's off. */
    bowTo?: [number, number, number];
    bowOff: boolean;
    /** At the lid: pulling it this far (its offset, in the gift's own space); it's off. */
    lidTo?: [number, number, number];
    lidOff?: boolean;
    /** Tipping a bag out: which way they're turning it. */
    side?: 1 | -1;
    /** On a box torn live: the bit of paper they're holding and where they're pulling it (none: not holding it). */
    at?: [number, number, number];
    to?: [number, number, number];
};
export const ripFollowStart = (): RipFollow => ({ said: false, heardAt: 0, pr: 0, done: false, bowOff: false });

/** Heard from the opener (at `now`, ms). */
export function ripHeard(f: RipFollow, r: RipShare, now: number) {
    f.said = true;
    f.heardAt = now;
    // (As they have it now: a bag being tipped goes over and back. Torn paper only ever comes off: see ripFollowSync.)
    f.pr = r.s === 'done' ? 1 : Math.max(0, Math.min(1, r.pr));
    if (r.s === 'done' || r.s === 'lid' || r.s === 'open') f.done = true;
    if (r.s === 'lid') f.lidTo = r.to;
    if (r.s === 'open') { f.lidOff = true; f.lidTo = undefined; }
    // Anything past the bow means it's off.
    if (r.s !== 'bow') { f.bowOff = true; f.bowTo = undefined; } else f.bowTo = r.to;
    if (r.side === 1 || r.side === -1) f.side = r.side;
    const holding = r.s === 'tear' && r.at && r.to;
    f.at = holding ? r.at : undefined;
    f.to = holding ? r.to : undefined;
}

/**
 * Before each step of a reveal that follows someone's rip: their progress becomes what's been torn at
 * (a scrub), their word keeps it from going idle, and it's finished (s.auto) once they're done, or if
 * they never said a word by a little after it got to the paper.
 */
export function ripFollowSync(s: RipState, f: RipFollow, now: number) {
    // At the bow: off when theirs is (or never a word from them: then everything at the usual pace).
    if (s.bow && s.bowHeldAt !== null && s.bowOffAt === null) {
        if (f.said) s.lastTear = Math.max(s.lastTear, f.heardAt);
        if (f.bowOff) s.bowOffAt = now;
        else if (!f.said && now - s.bowHeldAt > RIP_FOLLOW.graceMs) { s.auto = true; s.bowOffAt = now; }
        return;
    }
    // At the lid: off when theirs is (their pulling at it keeps it from going idle).
    if (s.lid && s.lidAt !== null && s.lidOffAt === null) {
        if (f.said) s.lidTouch = Math.max(s.lidTouch, f.heardAt);
        if (f.lidOff) s.lidOffAt = now;
    }
    if (s.heldAt === null || s.doneAt !== null) return;
    // (Tipping it out: theirs goes over and back, so does this.)
    s.target = s.dump && f.said && !s.auto ? f.pr : Math.max(s.target, f.pr);
    if (f.said) s.lastTear = Math.max(s.lastTear, f.heardAt);
    // A box torn live follows only a held bit of paper (f.at/f.to), not their progress: once theirs is
    // past the point where the opener's own is finished for them (RIP.liveEnough), finish this one too,
    // or it sits fully wrapped until their 'done' and only then starts tearing (a long lag behind them).
    const theirsGoing = s.live && f.said && f.pr >= RIP.liveEnough;
    if (!s.auto && (f.done || theirsGoing || (!f.said && now - s.heldAt > RIP_FOLLOW.graceMs))) s.auto = true;
}
