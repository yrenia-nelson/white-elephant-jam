/**
 * The look a player picks for their figure at the table (in the lobby, or mid-game): a hat and its
 * colour, a scarf, a little extra. Anything they leave unpicked keeps the look the game picked for them
 * (src/components/table3d/figureLook.ts). Ids and fixed palette colours only, so checking a pick is a
 * lookup and a stored look can never grow: the server keeps only what sanitizeLook lets through.
 */

/** `crown` is only ever picked (the automatic looks never give one, so nobody's look changed when it came in). */
export const FIGURE_HATS = ['none', 'beanie', 'topHat', 'party', 'santa', 'cap', 'antlers', 'ears', 'bow', 'crown'] as const;
export type FigureHat = typeof FIGURE_HATS[number];
export const FIGURE_ACCESSORIES = ['none', 'glasses', 'bowtie', 'earmuffs'] as const;
export type FigureAccessory = typeof FIGURE_ACCESSORIES[number];
export const FIGURE_FACES = ['plain', 'blush', 'freckles', 'brows', 'mustache'] as const;
export type FigureFace = typeof FIGURE_FACES[number];

/** Hats and scarves in festive, fixed colours: they read on any player colour, and on the dark rug too. */
export const HAT_COLORS = ['#c0392b', '#1e8449', '#f4c542', '#f2f2f2', '#2c3e8f', '#8e44ad', '#2b2118', '#e67e22'] as const;
export const SCARF_COLORS = ['#d63031', '#00a86b', '#f9ca24', '#fdfdfd', '#3867d6', '#e84393', '#6d4c41'] as const;

/** A player's own picks. Every part is optional: a part left out keeps the automatic look's. */
export type PlayerLook = {
    hat?: FigureHat;
    hatColor?: typeof HAT_COLORS[number];
    /** A scarf colour, or 'none' for no scarf. */
    scarf?: typeof SCARF_COLORS[number] | 'none';
    accessory?: FigureAccessory;
    face?: FigureFace;
};

const pick = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
    typeof v === 'string' && (list as readonly string[]).includes(v) ? v as T : undefined;

/**
 * A look as sent or stored, cleaned: only known parts with known values (anything else is dropped).
 * Null when nothing is left (the automatic look).
 */
export function sanitizeLook(raw: unknown): PlayerLook | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    const look: PlayerLook = {};
    const hat = pick(FIGURE_HATS, r.hat);
    if (hat) look.hat = hat;
    const hatColor = pick(HAT_COLORS, r.hatColor);
    if (hatColor) look.hatColor = hatColor;
    const scarf = pick([...SCARF_COLORS, 'none' as const], r.scarf);
    if (scarf) look.scarf = scarf;
    const accessory = pick(FIGURE_ACCESSORIES, r.accessory);
    if (accessory) look.accessory = accessory;
    const face = pick(FIGURE_FACES, r.face);
    if (face) look.face = face;
    return Object.keys(look).length ? look : null;
}

/** Whether two looks (or no look) are the same picks. */
export const sameLook = (a: PlayerLook | null | undefined, b: PlayerLook | null | undefined) =>
    lookKey(a) === lookKey(b);

/** A short key for a look (the same picks give the same key), e.g. for knowing when to redraw a figure. */
export const lookKey = (look: PlayerLook | null | undefined) =>
    look ? `${look.hat ?? ''}|${look.hatColor ?? ''}|${look.scarf ?? ''}|${look.accessory ?? ''}|${look.face ?? ''}` : '';
