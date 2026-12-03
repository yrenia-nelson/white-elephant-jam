/**
 * How big each wrapping shape is, at size 1, in the 3D table's units (y up). The one place the table
 * (drawing, physics, layout), the 3D unwrap and the gallery all get their dimensions from, so a new
 * shape or a change of proportions shows the same everywhere. Plain numbers, no three.js.
 */
import { knownShape, type WrapShape } from "./wrap";

export type ShapeDims = {
    /** The wrapped thing's own box (for box-like shapes) or bounding size: width (x), height (y), depth (z). */
    w: number; h: number; d: number;
    /** Its footprint is round (a soft oval shadow), not a rounded rectangle. */
    round: boolean;
    /** The physics collider's half extents (a box: a convex cylinder never settles), and full height. */
    half: [number, number, number]; bodyH: number;
    /** For laying out the pile: footprint radius, and whether something can rest on top of it. */
    r: number; stackable: boolean;
};

const BOXY = (w: number, h: number, d: number, r: number): ShapeDims => ({ w, h, d, round: false, half: [w / 2, h / 2, d / 2], bodyH: h, r, stackable: true });

export const SHAPE_DIMS: Record<WrapShape, ShapeDims> = {
    box: BOXY(0.9, 0.75, 0.9, 0.6),
    flat: BOXY(1.3, 0.3, 0.95, 0.75),
    longbox: BOXY(1.75, 0.45, 0.62, 0.92),
    tallbox: { ...BOXY(0.72, 1.4, 0.72, 0.5), stackable: false },
    // A tube's collider is a box too; it stands taller than its body (the neck).
    tube: { w: 0.64, h: 1.32, d: 0.64, round: true, half: [0.3, 0.66, 0.3], bodyH: 1.32, r: 0.36, stackable: false },
    // A hatbox or drum: wide and squat, with a lid.
    round: { w: 1.1, h: 0.62, d: 1.1, round: true, half: [0.52, 0.31, 0.52], bodyH: 0.62, r: 0.62, stackable: true },
    bag: { w: 0.85, h: 0.95, d: 0.5, round: false, half: [0.425, 0.58, 0.25], bodyH: 1.16, r: 0.5, stackable: false },
    // A paper lunch sack, its top folded over.
    sack: { w: 0.72, h: 1.08, d: 0.46, round: false, half: [0.36, 0.54, 0.23], bodyH: 1.08, r: 0.46, stackable: false },
    // An IOU card: an envelope lying flat.
    card: { w: 0.8, h: 0.08, d: 0.56, round: false, half: [0.4, 0.06, 0.28], bodyH: 0.12, r: 0.5, stackable: true },
    // A poster tube: a long cardboard tube lying on its side (along x), a cap on each end. Firm and low,
    // so a light gift can rest across it, as on a long box.
    poster: { w: 1.8, h: 0.44, d: 0.44, round: false, half: [0.9, 0.22, 0.22], bodyH: 0.44, r: 0.92, stackable: true },
    lumpy: { w: 1.1, h: 0.8, d: 1.0, round: true, half: [0.5, 0.4, 0.48], bodyH: 0.8, r: 0.6, stackable: false },
};

export const dimsOf = (shape: unknown): ShapeDims => SHAPE_DIMS[knownShape(shape)];

/** The box-like shapes (drawn as a box with ribbons, and unwrapped as a box). */
export const BOXY_SHAPES: readonly WrapShape[] = ["box", "flat", "longbox", "tallbox"];
export const isBoxy = (shape: unknown) => BOXY_SHAPES.includes(knownShape(shape));

/**
 * A slight, fixed stretch for each gift (width, height, depth, each within about 7%), from its ID, so
 * a pile of shoeboxes doesn't look cloned. The same on every screen (rest poses are shared).
 */
export function wrapJitter(giftId: string): [number, number, number] {
    let h = 2166136261;
    for (const c of giftId) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const at = (n: number) => 0.93 + (((h >>> (n * 8)) & 0xff) / 255) * 0.14;
    return [at(0), at(1), at(2)];
}

/**
 * How a gift's ribbon is tied: crossed both ways with a bow (most often), once round with a bow, just
 * a stick-on bow, or crossed with curling ribbon trailing from the bow. Only looks, from the gift's ID
 * (the same on every screen, and in a replay), and never a hint at what's inside.
 */
export const RIBBON_TIES = ["cross", "band", "bow", "curl"] as const;
export type RibbonTie = (typeof RIBBON_TIES)[number];
const TIE_MIX: readonly RibbonTie[] = ["cross", "cross", "band", "bow", "curl"];
export function ribbonTie(giftId: string): RibbonTie {
    let h = 5381;
    for (const c of giftId) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
    return TIE_MIX[h % TIE_MIX.length];
}
