import type { WrapShape } from '../../../shared/wrap';
import { SHAPE_DIMS, dimsOf, isBoxy, type RibbonTie } from '../../../shared/wrapDims';
import {
    PAPER_WINDOW, RIBBON_WINDOW, buildBoxWrap, buildLumpySheets, buildPosterRibbon, buildPosterSheets, buildRibbons, buildTissue, buildTubeRibbon, buildTubeSheets, vary,
    type ClothBox, type ClothWindow, type Sheet,
} from './cloth';

/**
 * What to simulate for a gift's unwrap, as plain data: the worker builds the sheets from it and runs
 * them (so even building the paper happens off the page's thread), and the same gift always gets the
 * same recipe, so its results can be worked out ahead of time and kept.
 */
export type GiftShape = WrapShape;
/** 'low': coarser paper, for slow devices (it runs about three times faster). */
export type ClothQuality = 'high' | 'low';
/** `tie`: how its ribbon is tied (ribbonTie; crossed if missing). */
export type UnwrapSpec = { shape: GiftShape; seed: number; quality: ClothQuality; tie?: RibbonTie };

// The gifts' sizes (as the table draws them), and what's inside each, which the paper can't pass through.
export const TUBE = { r: 0.32, body: 1.0, neck: 0.17, top: 1.32 };
export const LUMP = { rx: 0.605, ry: 0.44, rz: 0.55, cy: 0.45 };
/** Ribbon width and thickness. */
export const RW = 0.15, RT = 0.018;
/** A round box (hatbox): its paper goes round it like a tube's, minus the neck. */
export const ROUND = { r: SHAPE_DIMS.round.w / 2, h: SHAPE_DIMS.round.h };
/**
 * A poster tube, lying along x: its radius, the length of the tube (the rest is the paper twisted shut
 * past each end) and how far each twisted end reaches.
 */
export const POSTER = { r: SHAPE_DIMS.poster.h / 2, len: SHAPE_DIMS.poster.w * 0.8, ends: SHAPE_DIMS.poster.w * 0.1 };
/** The box (or bag) a shape is, or stands in for (see wrapDims). */
export const boxDims = (shape: GiftShape): [number, number, number] => {
    const d = isBoxy(shape) || shape === 'bag' || shape === 'sack' || shape === 'poster' ? dimsOf(shape) : SHAPE_DIMS.box;
    return [d.w, d.h, d.d];
};
/** The plain box (or can, or tissue bundle) inside: its size, for the scene and for the paper to keep out of. */
export const innerBox = (shape: GiftShape) => {
    const [w, h, d] = boxDims(shape);
    const kw = w * 0.84, kh = h * 0.8, kd = d * 0.84, lidH = Math.min(0.12, kh * 0.3);
    return { kw, kh, kd, lidH };
};
/** The round shapes' sizes, as liveCloth.ts wants them (it doesn't import this: it stays plain numbers). */
export const LOOSE_DIMS = {
    tube: TUBE, round: ROUND, lump: LUMP, poster: POSTER,
};
export const TUBE_CAN = { r: TUBE.r * 0.82, h: TUBE.body * 0.86, cap: 0.1 };
export function solidFor(shape: GiftShape): ClothBox {
    const [w, h, d] = boxDims(shape);
    if (shape === 'tube') return { hx: TUBE_CAN.r + 0.02, hz: TUBE_CAN.r + 0.02, top: TUBE_CAN.h + TUBE_CAN.cap, round: true };
    if (shape === 'round') return { hx: ROUND.r * 0.86, hz: ROUND.r * 0.86, top: ROUND.h * 0.9, round: true };
    // The cardboard tube on its side, as a box well inside it (the paper's rolled round it, clear of the box's corners).
    if (shape === 'poster') return { hx: POSTER.len / 2 * 0.95, hz: POSTER.r * 0.55, top: POSTER.r * 1.55, bottom: POSTER.r * 0.45 };
    // The tissue only rests on what's packed in the bag (it's pulled up and out, not through the sides).
    if (shape === 'bag') return { hx: w / 2 - 0.05, hz: d / 2 - 0.05, top: h * 0.55 };
    if (shape === 'lumpy') return { hx: 0.36, hz: 0.36, top: LUMP.cy + 0.25, bottom: LUMP.cy - 0.25, round: true };
    const { kw, kh, kd, lidH } = innerBox(shape);
    return { hx: kw / 2 + 0.03, hz: kd / 2 + 0.03, top: kh + lidH * 0.5 + 0.02 };
}

/** How to build a set of sheets (cheap to send; the worker builds them). */
export type Recipe =
    | { make: 'boxWrap'; w: number; h: number; d: number; seed: number; spacing: number }
    | { make: 'tube' | 'round' | 'lumpy' | 'tissue' | 'poster' | 'boxRibbons' | 'tubeRibbon' | 'roundRibbon' | 'posterRibbon'; shape: GiftShape; seed: number; /** A box's ribbon once round, not both ways. */ one?: true };
export type ClothPlan = { key: string; part: 'paper' | 'ribbon'; recipe: Recipe; solid: ClothBox; window: ClothWindow };

export function buildFromRecipe(r: Recipe): Sheet[] {
    if (r.make === 'boxWrap') return [buildBoxWrap(r.w, r.h, r.d, r.seed, r.spacing)];
    const [w, h, d] = boxDims(r.shape);
    const sheets = r.make === 'tube' ? buildTubeSheets(TUBE.r, TUBE.body, TUBE.neck, TUBE.top, r.seed)
        : r.make === 'round' ? buildTubeSheets(ROUND.r, ROUND.h, ROUND.r * 0.97, ROUND.h + 0.03, r.seed)
        : r.make === 'roundRibbon' ? [buildTubeRibbon(ROUND.r + RT, ROUND.h * 0.5, RW)]
        : r.make === 'lumpy' ? buildLumpySheets(LUMP.rx, LUMP.ry, LUMP.rz, LUMP.cy, r.seed)
        : r.make === 'poster' ? buildPosterSheets(POSTER.r, POSTER.len, POSTER.ends, r.seed)
        : r.make === 'posterRibbon' ? [buildPosterRibbon(POSTER.r + RT, POSTER.r, RW)]
        : r.make === 'tissue' ? buildTissue(w, d, h * 0.7, 1.2)
        : r.make === 'boxRibbons' ? buildRibbons(w, h, d, RW, RT).slice(0, r.one ? 1 : 2)
        : [buildTubeRibbon(TUBE.r + RT, 0.62, RW)];
    return vary(sheets, r.seed);
}

/** Everything a gift's unwrap simulates, the one needed first (the ribbon) first. */
export function plansFor(spec: UnwrapSpec): ClothPlan[] {
    const { shape, seed, quality, tie = 'cross' } = spec;
    const boxy = isBoxy(shape);
    const [w, h, d] = boxDims(shape);
    const plans: ClothPlan[] = [];
    // A gift bag, paper sack or IOU card's envelope has nothing to tear: a bag or sack is tipped out,
    // an envelope's flap opens (scene.ts).
    if (shape === 'sack' || shape === 'card' || shape === 'bag') return plans;
    const plan = (part: ClothPlan['part'], recipe: Recipe, solid: ClothBox, window: ClothWindow) =>
        plans.push({ key: JSON.stringify([part, recipe]), part, recipe, solid, window });
    // A stick-on bow has no ribbon round it.
    if ((boxy || shape === 'tube' || shape === 'round' || shape === 'poster') && tie !== 'bow') {
        const wrapped: ClothBox = boxy ? { hx: w / 2, hz: d / 2, top: h } : shape === 'round' ? { hx: ROUND.r, hz: ROUND.r, top: ROUND.h, round: true }
            : shape === 'poster' ? { hx: POSTER.len / 2, hz: POSTER.r * 0.6, top: POSTER.r * 1.6, bottom: POSTER.r * 0.4 }
            : { hx: TUBE.r, hz: TUBE.r, top: TUBE.body, round: true };
        const ribbon = boxy ? 'boxRibbons' : shape === 'round' ? 'roundRibbon' : shape === 'poster' ? 'posterRibbon' : 'tubeRibbon';
        plan('ribbon', { make: ribbon, shape, seed, ...(boxy && tie === 'band' ? { one: true as const } : {}) }, wrapped, RIBBON_WINDOW);
    }
    const paper: Recipe = boxy ? { make: 'boxWrap', w, h, d, seed, spacing: quality === 'low' ? 0.13 : 0.09 }
        : { make: shape === 'tube' ? 'tube' : shape === 'round' ? 'round' : shape === 'lumpy' ? 'lumpy' : shape === 'poster' ? 'poster' : 'tissue', shape, seed };
    plan('paper', paper, solidFor(shape), PAPER_WINDOW);
    return plans;
}

/** Whether this device looks slow (few cores, or little memory): then the paper is coarser. */
export function guessQuality(): ClothQuality {
    if (typeof navigator === 'undefined') return 'high';
    const cores = navigator.hardwareConcurrency ?? 8;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    return cores <= 4 || memory <= 4 ? 'low' : 'high';
}
