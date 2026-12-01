/**
 * How a gift looks and feels wrapped, like at a real party: you can see its size and shape on the
 * pile, and when you shake it you feel its weight and hear what's inside (a rattle, a slosh, a thud,
 * or hardly anything). The giver chooses the wrapping (our guess is pre-selected), so a tiny gift in
 * a huge box, or a few coins taped in for a decoy rattle, is allowed. Weight and sound are never in
 * anyone's state but the giver's: the server tells you only when you shake the gift.
 */
import { guessGiftIcon } from "./giftIcons";
import type { AiIconMessage } from "./aiIcon";

export const WRAP_SIZES = ["pocket", "shoebox", "big", "huge"] as const;
export const WRAP_SHAPES = ["box", "flat", "tube", "bag", "lumpy"] as const;
export const WRAP_WEIGHTS = ["light", "medium", "heavy"] as const;
export const WRAP_SOUNDS = ["rattle", "slosh", "thud", "rustle"] as const;

export type WrapSize = (typeof WRAP_SIZES)[number];
export type WrapShape = (typeof WRAP_SHAPES)[number];
export type WrapWeight = (typeof WRAP_WEIGHTS)[number];
export type WrapSound = (typeof WRAP_SOUNDS)[number];
/** `sound` is missing on gifts wrapped before it existed: see soundOf. */
export type Wrap = { size: WrapSize; shape: WrapShape; weight: WrapWeight; sound?: WrapSound };
/** What other players see on the pile: no weight or sound. */
export type VisibleWrap = { size: WrapSize; shape: WrapShape; weight?: WrapWeight; sound?: WrapSound };

export const SIZE_LABELS: Record<WrapSize, string> = { pocket: "Pocket-sized", shoebox: "Shoebox", big: "Big box", huge: "Huge" };
export const SHAPE_LABELS: Record<WrapShape, string> = { box: "Box", flat: "Flat", tube: "Tube or bottle", bag: "Gift bag", lumpy: "Lumpy" };
export const WEIGHT_LABELS: Record<WrapWeight, string> = { light: "Light", medium: "Some heft", heavy: "Heavy" };
export const SOUND_LABELS: Record<WrapSound, string> = { rattle: "Rattles", slosh: "Sloshes", thud: "Thuds", rustle: "Hardly a sound" };

/** What a wrapping sounds like when shaken; older wrappings didn't say, so go by the shape. */
export function soundOf(wrap: Pick<Wrap, "shape"> & { sound?: WrapSound }): WrapSound {
    return wrap.sound ?? (wrap.shape === "bag" || wrap.shape === "lumpy" ? "rustle" : "thud");
}

/** What you feel when you shake it (a few ways to say each, picked by gift so it stays the same). */
const SHAKE_LINES: Record<WrapWeight, string[]> = {
    light: ["Barely weighs a thing.", "Light as a feather. Hmm.", "Hardly anything in there?"],
    medium: ["It has some heft to it.", "A decent weight. Something shifts inside.", "Not light, not heavy."],
    heavy: ["Whoa, that's heavy.", "Oof. Solid.", "Heavier than it looks."],
};

/** A gift bag doesn't thud: tissue paper rustles, a card slides, something soft shifts. */
const BAG_LINES: Record<WrapWeight, string[]> = {
    light: ["Tissue paper rustles. Something soft in there.", "A card slides around. And something squishy.", "Mostly tissue paper? Something light underneath."],
    medium: ["Rustle, rustle. Something with a bit of weight under the tissue.", "A card, and something that shifts when you tip it.", "Soft on top, something firmer at the bottom."],
    heavy: ["Heavy for a gift bag. Careful with the handles.", "The handles strain. Something solid under the tissue.", "Whoa. That's not just tissue paper."],
};

/** And what you hear. "Hardly a sound" says nothing more: the weight line already did. */
const SOUND_LINES: Record<WrapSound, string[]> = {
    rattle: ["Lots of little hard things rattle around.", "It rattles, like a box of building bricks.", "Rattle, rattle: like dice in a cup."],
    slosh: ["Something sloshes, like a bottle.", "It sloshes. Is that liquid?", "A slosh and a glug, like a half-full bottle."],
    thud: ["One solid thing knocks the side.", "Thunk: one solid thing inside.", "Something slides, then thuds."],
    rustle: [],
};

export function shakeLine(weight: WrapWeight, giftId: string, shape?: WrapShape, sound?: WrapSound): string {
    const lines = shape === "bag" ? BAG_LINES[weight] : SHAKE_LINES[weight];
    let h = 0;
    for (const c of giftId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const felt = lines[h % lines.length];
    // A box that thuds is what the weight line already says; a bag's tissue already rustles.
    const heard = !sound || sound === "rustle" || (sound === "thud" && shape !== "bag") ? [] : SOUND_LINES[sound];
    return heard.length ? `${felt} ${heard[(h >>> 3) % heard.length]}` : felt;
}

/** Which weight a shake line describes (the line is what the shaker was told, so it's theirs to know). */
export function weightOfShakeLine(line: string): WrapWeight | undefined {
    for (const w of WRAP_WEIGHTS) if ([...SHAKE_LINES[w], ...BAG_LINES[w]].some(l => line === l || line.startsWith(`${l} `))) return w;
    return undefined;
}

/** What a shop's listing says about the product's size (inches) and weight (pounds). */
export type Measurements = { weightLb?: number; dimsIn?: number[] };
/** The parts of the wrapping a shop's listing can tell us. The giver can still change any of it. */
export type WrapHint = Partial<Wrap>;

/**
 * The wrapping a product's real size and weight suggest: weight and box size from the numbers, and
 * the shape only when the numbers are clear about it (long and thin is a tube, wide and thin is flat).
 * Only these rough choices go into the game, never the numbers, which could give the gift away.
 */
export function wrapHintFrom(m: Measurements): WrapHint {
    const hint: WrapHint = {};
    const lb = m.weightLb;
    if (lb !== undefined && lb > 0) hint.weight = lb < 0.8 ? "light" : lb < 3 ? "medium" : "heavy";
    const dims = (m.dimsIn ?? []).filter(d => d > 0).sort((a, b) => b - a);
    if (dims.length >= 2) {
        const [a, b, c] = dims;
        hint.size = a <= 6 ? "pocket" : a <= 14 ? "shoebox" : a <= 28 ? "big" : "huge";
        // Bulky things need a bigger box than their longest side says (a pressure cooker isn't a shoebox).
        const volume = a * b * (c ?? b);
        if (hint.size === "shoebox" && volume > 700) hint.size = "big";
        else if (hint.size === "big" && volume > 6000) hint.size = "huge";
        // Small things go in a little box whatever their shape, so leave those to the name.
        if (hint.size === "pocket") return hint;
        if (c !== undefined && c <= 2 && c <= b * 0.2) hint.shape = "flat";
        // Shops give a round thing two numbers (width and height), or two short sides that match.
        else if (a >= b * 1.8 && (c === undefined || b <= c * 1.4)) hint.shape = "tube";
    }
    return hint;
}

/** A valid hint from untrusted input (only known words survive). */
export function sanitizeWrapHint(raw: unknown): WrapHint | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    const hint: WrapHint = {};
    if (isOneOf(WRAP_SIZES, r.size)) hint.size = r.size;
    if (isOneOf(WRAP_SHAPES, r.shape)) hint.shape = r.shape;
    if (isOneOf(WRAP_WEIGHTS, r.weight)) hint.weight = r.weight;
    return Object.keys(hint).length ? hint : undefined;
}

export const DEFAULT_WRAP: Wrap = { size: "shoebox", shape: "box", weight: "medium", sound: "thud" };

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** A valid wrap from untrusted input, or undefined (meaning: use our guess). */
export function sanitizeWrap(raw: unknown): Wrap | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    if (!isOneOf(WRAP_SIZES, r.size) || !isOneOf(WRAP_SHAPES, r.shape) || !isOneOf(WRAP_WEIGHTS, r.weight)) return undefined;
    // Pages from before sounds existed don't send one.
    return { size: r.size, shape: r.shape, weight: r.weight, ...(isOneOf(WRAP_SOUNDS, r.sound) ? { sound: r.sound } : {}) };
}

export const sameWrap = (a?: Wrap, b?: Wrap) => a?.size === b?.size && a?.shape === b?.shape && a?.weight === b?.weight
    && (!a || !b || soundOf(a) === soundOf(b));

/** Rough wrapping by kind of gift (see GIFT_ICONS). Anything else is a medium shoebox. */
const BY_ICON: Record<string, [WrapSize, WrapShape, WrapWeight, WrapSound]> = {
    "💳": ["pocket", "flat", "light", "rustle"], "🎟️": ["pocket", "flat", "light", "rustle"], "🎲": ["shoebox", "box", "medium", "rattle"],
    "🧩": ["shoebox", "box", "medium", "rattle"], "🎮": ["shoebox", "box", "medium", "thud"], "🧱": ["big", "box", "heavy", "rattle"],
    "🧸": ["shoebox", "lumpy", "light", "rustle"], "📚": ["shoebox", "flat", "medium", "thud"], "🎧": ["shoebox", "box", "medium", "thud"],
    "🔌": ["pocket", "box", "light", "thud"], "📷": ["shoebox", "box", "medium", "thud"], "🕯️": ["pocket", "tube", "medium", "thud"],
    "🧴": ["shoebox", "bag", "medium", "slosh"], "💅": ["pocket", "bag", "light", "rattle"], "💎": ["pocket", "box", "light", "rattle"],
    "🧦": ["pocket", "lumpy", "light", "rustle"], "🧣": ["shoebox", "lumpy", "light", "rustle"], "🏠": ["big", "box", "medium", "thud"],
    "💡": ["shoebox", "box", "light", "thud"], "🪴": ["shoebox", "bag", "heavy", "thud"], "☕": ["shoebox", "box", "medium", "thud"],
    "🥤": ["shoebox", "tube", "medium", "thud"], "🍷": ["shoebox", "tube", "heavy", "slosh"], "🍫": ["shoebox", "box", "light", "thud"],
    "🌶️": ["pocket", "tube", "medium", "slosh"], "🍳": ["big", "box", "heavy", "thud"], "🏀": ["big", "lumpy", "medium", "thud"],
    "🐾": ["shoebox", "bag", "medium", "rustle"], "🎨": ["shoebox", "flat", "light", "rattle"], "🎄": ["shoebox", "box", "light", "rattle"],
};

/** Our guess from the description alone (instant, free). `known` is false when it's just the default. */
export function guessWrap(description: string): { wrap: Wrap; known: boolean } {
    // Containers say more about the shape than the kind of gift does ("bottle of olive oil" isn't a big kitchen box).
    if (/\b(bottles?|jars?|cans?|flasks?|posters?)\b/i.test(description)) {
        const poster = /\bposters?\b/i.test(description);
        return { wrap: { size: "shoebox", shape: "tube", weight: poster ? "light" : "heavy", sound: poster ? "rustle" : "slosh" }, known: true };
    }
    const hit = BY_ICON[guessGiftIcon(description)];
    if (!hit) return { wrap: DEFAULT_WRAP, known: false };
    const [size, shape, weight, sound] = hit;
    return { wrap: { size, shape, weight, sound }, known: true };
}

/** Asking a model how the gift would look and feel wrapped (for anything our rules don't know). */
export const AI_WRAP_SYSTEM_PROMPT = [
    "You estimate how a gift looks and feels once it's wrapped for a white elephant gift exchange.",
    "Reply with exactly four words, nothing else:",
    `size: one of ${WRAP_SIZES.join(", ")} (pocket fits in a hand, shoebox is up to about a shoebox, big is up to a moving box, huge is bigger);`,
    `shape: one of ${WRAP_SHAPES.join(", ")} (flat for books, frames, cards; tube for bottles, cans, posters; bag for soft or odd things usually given in a gift bag; lumpy for things wrapped without a box);`,
    `weight: one of ${WRAP_WEIGHTS.join(", ")};`,
    `sound when the box is shaken: one of ${WRAP_SOUNDS.join(", ")} (rattle for many small hard pieces, slosh for a liquid, thud for one solid thing, rustle for soft things like cloth or plush).`,
    "Make a best guess even if the description is vague.",
].join("\n");

const WRAP_EXAMPLES: Array<[string, string]> = [
    ["ukulele", "big lumpy light thud"],
    ["bottle of olive oil", "shoebox tube heavy slosh"],
    ["framed print", "big flat medium thud"],
    ["fuzzy slippers", "shoebox bag light rustle"],
    ["cast iron skillet", "big lumpy heavy thud"],
    ["usb charger", "pocket box light thud"],
    ["box of dominoes", "shoebox box medium rattle"],
];

export function aiWrapMessages(description: string): AiIconMessage[] {
    const user = (d: string) => `Gift description: ${d.trim().slice(0, 200)}`;
    return [
        { role: "system", content: AI_WRAP_SYSTEM_PROMPT },
        ...WRAP_EXAMPLES.flatMap(([d, a]): AiIconMessage[] => [{ role: "user", content: user(d) }, { role: "assistant", content: a }]),
        { role: "user", content: user(description) },
    ];
}

/** The size, shape and weight words in a model's reply, wherever they are (models add punctuation). */
export function parseAiWrap(reply: string): Wrap | null {
    const words = reply.toLowerCase().match(/[a-z]+/g) ?? [];
    const size = words.find(w => isOneOf(WRAP_SIZES, w)) as WrapSize | undefined;
    const shape = words.find(w => isOneOf(WRAP_SHAPES, w)) as WrapShape | undefined;
    const weight = words.find(w => isOneOf(WRAP_WEIGHTS, w)) as WrapWeight | undefined;
    const sound = words.find(w => isOneOf(WRAP_SOUNDS, w)) as WrapSound | undefined;
    if (!size || !shape || !weight) return null;
    return { size, shape, weight, ...(sound ? { sound } : {}) };
}
