/**
 * Each player's figure has its own look, so a table of 24 isn't 24 copies in different colours: how
 * tall and broad it is, a hat, a scarf, a little accessory, and a detail on its face. Picked from the
 * player's id (never their seat or colour), so everyone's screen draws the same person the same way.
 * Plain data, no three.js: pawn.ts draws it, and the tests check the picks.
 *
 * A player can pick parts of it themselves (shared/look.ts): what they pick goes over the automatic look.
 */
import { HAT_COLORS, SCARF_COLORS, type FigureAccessory, type FigureFace, type FigureHat, type PlayerLook } from '../../../shared/look';

export type { FigureAccessory, FigureFace, FigureHat, PlayerLook };
export { HAT_COLORS, SCARF_COLORS };

export type FigureLook = {
    /** The body's height and girth (1: the usual pawn). The head stays the same size. */
    height: number;
    width: number;
    hat: FigureHat;
    hatColor: string;
    /** A knitted scarf round the neck, in this colour (null: none). */
    scarf: string | null;
    accessory: FigureAccessory;
    face: FigureFace;
};

export const HEIGHT_RANGE = [0.86, 1.14] as const;
export const WIDTH_RANGE = [0.9, 1.12] as const;

/** How often each comes up (a weight each): plenty of variety, with some plain figures to rest the eye. */
const HATS: Array<[FigureHat, number]> = [
    ['none', 5], ['beanie', 3], ['topHat', 2], ['party', 2], ['santa', 2], ['cap', 2], ['antlers', 1], ['ears', 2], ['bow', 2],
];
const ACCESSORIES: Array<[FigureAccessory, number]> = [['none', 9], ['glasses', 4], ['bowtie', 3], ['earmuffs', 2]];
const FACES: Array<[FigureFace, number]> = [['plain', 5], ['blush', 3], ['freckles', 2], ['brows', 3], ['mustache', 1]];

/** A small seeded random generator (mulberry32) from a string. */
export function seeded(id: string): () => number {
    let h = 2166136261;
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    let a = h >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const weighted = <T,>(r: number, list: Array<[T, number]>): T => {
    const total = list.reduce((s, [, w]) => s + w, 0);
    let x = r * total;
    for (const [v, w] of list) {
        if ((x -= w) < 0) return v;
    }
    return list[list.length - 1][0];
};

/** Hats that leave the ears free (earmuffs would clash with the rest). */
export const EARS_FREE: FigureHat[] = ['none', 'bow', 'beanie'];

/**
 * A player's figure. The same id always gives the same figure; `chosen`, what they picked themselves,
 * goes over it (a part they picked wins a clash with one they didn't; of two they picked, the hat wins
 * over earmuffs and the scarf over a bow tie).
 */
export function figureLook(playerId: string, chosen?: PlayerLook | null): FigureLook {
    const auto = autoLook(playerId);
    if (!chosen) return auto;
    const look: FigureLook = {
        ...auto,
        ...(chosen.hat ? { hat: chosen.hat } : {}),
        ...(chosen.hatColor ? { hatColor: chosen.hatColor } : {}),
        ...(chosen.scarf ? { scarf: chosen.scarf === 'none' ? null : chosen.scarf } : {}),
        ...(chosen.accessory ? { accessory: chosen.accessory } : {}),
        ...(chosen.face ? { face: chosen.face } : {}),
    };
    if (look.accessory === 'earmuffs' && !EARS_FREE.includes(look.hat)) {
        if (chosen.accessory === 'earmuffs' && !chosen.hat) look.hat = 'none';
        else look.accessory = 'none';
    }
    if (look.accessory === 'bowtie' && look.scarf) {
        if (chosen.accessory === 'bowtie' && !chosen.scarf) look.scarf = null;
        else look.accessory = 'none';
    }
    return look;
}

/**
 * A pick, with what it clears so the figure ends up as picked: earmuffs don't go under a tall hat, and
 * a bow tie and a scarf don't go together (figureLook would otherwise drop one of them).
 */
export function withPick(id: string, current: PlayerLook | null, pick: PlayerLook): PlayerLook {
    const next: PlayerLook = { ...current, ...pick };
    const shown = figureLook(id, current);
    if (pick.accessory === 'earmuffs' && !EARS_FREE.includes(next.hat ?? shown.hat)) next.hat = 'none';
    if (pick.hat && !EARS_FREE.includes(pick.hat) && (next.accessory ?? shown.accessory) === 'earmuffs') next.accessory = 'none';
    if (pick.accessory === 'bowtie') next.scarf = 'none';
    if (pick.scarf && pick.scarf !== 'none' && (next.accessory ?? shown.accessory) === 'bowtie') next.accessory = 'none';
    return next;
}

/** The look the game picks for a player (from their id alone). */
function autoLook(playerId: string): FigureLook {
    const r = seeded(`figure:${playerId}`);
    const height = HEIGHT_RANGE[0] + r() * (HEIGHT_RANGE[1] - HEIGHT_RANGE[0]);
    // Taller ones a touch slimmer, short ones a touch rounder, with some play either way.
    const width = Math.max(WIDTH_RANGE[0], Math.min(WIDTH_RANGE[1], 1 + (1 - height) * 0.5 + (r() - 0.5) * 0.16));
    const hat = weighted(r(), HATS);
    const hatColor = HAT_COLORS[Math.floor(r() * HAT_COLORS.length)];
    const scarf = r() < 0.38 ? SCARF_COLORS[Math.floor(r() * SCARF_COLORS.length)] : null;
    let accessory = weighted(r(), ACCESSORIES);
    if (accessory === 'earmuffs' && !EARS_FREE.includes(hat)) accessory = 'none';
    // A scarf and a bow tie at once is too much at the neck.
    if (accessory === 'bowtie' && scarf) accessory = 'none';
    const face = weighted(r(), FACES);
    return { height: round(height), width: round(width), hat, hatColor, scarf, accessory, face };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** How far the hat stands above the top of the head, at scale 1 (for what floats over a figure). */
export const HAT_RISE: Record<FigureHat, number> = {
    none: 0, beanie: 0.1, topHat: 0.42, party: 0.42, santa: 0.34, cap: 0.08, antlers: 0.3, ears: 0.2, bow: 0.12, crown: 0.24,
};

/** The pawn's proportions at scale 1: where the neck sits on a body of height 1, and the head above it. */
export const PAWN = { neckY: 1.08, headUp: 0.3, headR: 0.37 } as const;

/** The top of a figure (its head, or its hat), above the floor at scale 1. */
export const figureTop = (look: FigureLook) => PAWN.neckY * look.height + PAWN.headUp + PAWN.headR + HAT_RISE[look.hat];

/** Where a name tag goes over a figure (the plain figure's was 2.15 over the floor), at scale 1. */
export const nameTagY = (look: FigureLook) => figureTop(look) + 0.4;
