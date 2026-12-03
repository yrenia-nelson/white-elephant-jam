import { REVEAL_STAGES } from '../giftLook';

/**
 * The 3D unwrap's moves, as plain numbers over the reveal's own clock (ms, at normal speed), so it can
 * be drawn at any moment (the dev room's start-at slider, a replay) and tested without a browser. It
 * keeps the 2D reveal's beats (REVEAL_STAGES): the banner, the sound and what's inside run off those.
 *
 *   0 to fly      the gift lifts off the table and flies in, spinning once, to the middle
 *   untie         the bow pops off and the ribbon slides away
 *   paper         the paper tears into polygons, top first, and they fall away
 *   lid           the plain box inside strains at its lid
 *   open          the lid flies off and the box drops away: what's inside takes the stage
 */
export const FLY_MS = 1000;
export const { untie: UNTIE, paper: PAPER, lid: LID, open: OPEN } = REVEAL_STAGES;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInOut = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
/** 0 before `a`, 1 after `b`, in between: how far along. */
export const span = (ms: number, a: number, b: number) => clamp01((ms - a) / (b - a));

/** The flight in: `t` 0 (on the table) to 1 (in the middle), how high it arcs, and its spin (radians). */
export function flyAt(ms: number) {
    const t = easeOutCubic(span(ms, 0, FLY_MS));
    return { t, arc: Math.sin(t * Math.PI) * 0.6, spin: (1 - t) * Math.PI * 2 };
}

/** A gentle bob once it's arrived, until the paper's off. */
export const bobAt = (ms: number) => (ms < FLY_MS || ms > LID ? 0 : Math.sin(((ms - FLY_MS) / 1100) * Math.PI * 2) * 0.03);

/** The bow: it pops up, spinning, and shrinks away. */
export function bowAt(ms: number) {
    const t = span(ms, UNTIE, UNTIE + 700);
    return { lift: easeOutCubic(t) * 0.8, spin: t * Math.PI * 3, scale: 1 - easeInOut(span(ms, UNTIE + 350, UNTIE + 700)) };
}

/** Each ribbon band slides off its own way, after a little tug. */
export function ribbonAt(ms: number) {
    const tug = Math.sin(span(ms, UNTIE, UNTIE + 250) * Math.PI) * 0.04;
    const t = easeInOut(span(ms, UNTIE + 200, PAPER - 100));
    return { slide: t * 1.0 - tug, lift: t * 0.7, scale: 1 - easeInOut(span(ms, UNTIE + 500, PAPER - 100)) };
}

/** A piece of the paper: where it was on the gift (0 bottom to 1 top) and a random number of its own. */
export type Shard = { height: number; seed: number };
/** When a piece comes away: the top first, a little ragged. */
export const shardStart = (s: Shard) => PAPER + (1 - s.height) * 300 + s.seed * 120;

/**
 * A piece of paper `ms` in: how far it has flown (along its outward normal, then up and falling), how
 * far it has turned, and how big it still is (it shrinks to nothing as it falls away).
 */
export function shardAt(ms: number, s: Shard) {
    const dt = Math.max(0, ms - shardStart(s)) / 1000;
    // It peels away (a little outward, a little up), then drops: paper falls, it doesn't fly.
    const out = (0.55 + s.seed * 0.7) * dt;
    const up = 0.9 * dt - 5 * dt * dt;
    return { out, up, turn: dt * (3 + s.seed * 4), scale: 1 - easeInOut((dt - 0.25) / 0.3), loose: dt > 0 };
}

/** The lid: it strains, harder each time, then flies off. `glow` is the light from inside. */
export function lidAt(ms: number) {
    if (ms < LID) return { lift: 0, tilt: 0, glow: 0, off: 0 };
    const strain = span(ms, LID, OPEN);
    // Three pushes, each bigger, as in the 2D reveal.
    const push = Math.max(0, Math.sin(strain * Math.PI * 6)) * (0.03 + strain * 0.09);
    const off = easeOutCubic(span(ms, OPEN, OPEN + 650));
    return { lift: push + off * 2.4, tilt: push * 1.6 + off * 1.1, glow: ms >= OPEN ? 1 : strain, off };
}

/** The whole thing creeps closer while the lid strains, and the box drops away once it opens. */
export const pushInAt = (ms: number) => 1 + easeInOut(span(ms, LID, OPEN)) * 0.07;
export const boxGoneAt = (ms: number) => easeInOut(span(ms, OPEN + 50, OPEN + 450));

/**
 * Peeling (instead of shattering): the paper comes off in a few big flaps, as wrapping paper does. The
 * top rips down the middle first and its two halves peel back; then the sides peel down one by one.
 * Each flap curls back from its torn edge, folds right over, comes free and drops.
 */
export const PEEL_MS = 640;
export const FLAP_STARTS = { top: PAPER, sides: [PAPER + 110, PAPER + 170, PAPER + 230, PAPER + 290] } as const;

/** A flap `ms` in: how much of it has curled (0 to 1), how far it has folded over (radians), how far it has dropped, its size. */
export function flapAt(ms: number, start: number) {
    const p = span(ms, start, start + PEEL_MS);
    const fall = Math.max(0, p - 0.55) / 0.45;
    return {
        curl: easeInOut(p / 0.55),
        fold: easeInOut(p / 0.7) * 2.3,
        drop: fall * fall * 1.6,
        scale: 1 - easeInOut((p - 0.72) / 0.28),
        loose: p > 0,
    };
}

/**
 * A gift bag or paper sack has no lid: once it's open (a sack's top unrolls just after the paper
 * beat), it's lifted up over the middle and turned upside down, and what's inside drops out into the reveal. `tip` is how far it's
 * turned (radians), `lift` how high it's raised, `toss` 0 to 1 over the tumble.
 */
export function flipAt(ms: number) {
    const t = easeInOut(span(ms, FLIP.tipFrom, FLIP.tipTo));
    // Held up over where the gift will appear and turned right over, so what's inside drops into it.
    return { unroll: easeInOut(span(ms, PAPER, PAPER + FLIP.unrollMs)), tip: t * Math.PI, lift: t * 1.05, toss: span(ms, FLIP.tossFrom, FLIP.tossFrom + 1200) };
}

/**
 * A bag's or sack's beats (ms): a sack's top unrolls over `unrollMs` from the paper beat; it's lifted
 * and turned over from `tipFrom` to `tipTo`; things start dropping out at `tossFrom`, each `tossGap`
 * after the last (tissue or crumpled paper), and the little box inside, if any, `boxDelay` in.
 */
export const FLIP = { unrollMs: 700, tipFrom: LID - 250, tipTo: LID + 550, tossFrom: LID + 250, tossGap: 90, boxDelay: 160 } as const;

/** When the lid (or flap, or tissue bundle) is pushed up and falls back, as fractions of the strain (lidAt). */
export const LID_PUSHES = [1 / 12, 5 / 12, 9 / 12] as const;
export const LID_DROPS = [2 / 12, 6 / 12, 10 / 12] as const;
