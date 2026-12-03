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
/** The shapes a giver picks from (a paper sack only for pocket and shoebox sizes: see SACK_SIZES). */
export const PICK_SHAPES = ["box", "flat", "tube", "bag", "lumpy", "sack"] as const;
/**
 * Shapes only our guess makes (from a shop's measurements or the AI): a long box (a kayak, a rug),
 * a tall box (a stand mixer, a lamp), a round one (a hatbox, a drum). They double as the rough
 * proportions a box comes in (square, flat, long, tall): never the numbers, which could give the gift away.
 */
export const AUTO_SHAPES = ["longbox", "tallbox", "round", "card"] as const;
export const WRAP_SHAPES = [...PICK_SHAPES, ...AUTO_SHAPES] as const;
export const WRAP_WEIGHTS = ["light", "medium", "heavy"] as const;
export const WRAP_SOUNDS = ["rattle", "slosh", "thud", "rustle"] as const;
/** A paper lunch sack holds small things only. */
export const SACK_SIZES = ["pocket", "shoebox"] as const;

export type WrapSize = (typeof WRAP_SIZES)[number];
export type WrapShape = (typeof WRAP_SHAPES)[number];
export type WrapWeight = (typeof WRAP_WEIGHTS)[number];
export type WrapSound = (typeof WRAP_SOUNDS)[number];
/**
 * What's under the wrapping, seen only once it's opened: the product's own box (from a shop link),
 * a little box in a gift bag, or (with `nested`) a small box inside the big one. Missing: the inside
 * follows the outside, as gifts always did.
 */
export type WrapInside = { size: WrapSize; shape: WrapShape };
/** `sound` is missing on gifts wrapped before it existed: see soundOf. */
export type Wrap = { size: WrapSize; shape: WrapShape; weight: WrapWeight; sound?: WrapSound; inside?: WrapInside; nested?: true };
/** What other players see on the pile: no weight or sound, and nothing of what's inside. */
export type VisibleWrap = { size: WrapSize; shape: WrapShape; weight?: WrapWeight; sound?: WrapSound; inside?: WrapInside; nested?: true };

export const SIZE_LABELS: Record<WrapSize, string> = { pocket: "Pocket-sized", shoebox: "Shoebox", big: "Big box", huge: "Huge" };
export const SHAPE_LABELS: Record<WrapShape, string> = {
    box: "Box", flat: "Flat", tube: "Tube or bottle", bag: "Gift bag", lumpy: "Lumpy", sack: "Paper sack",
    longbox: "Long box", tallbox: "Tall box", round: "Round box", card: "IOU card",
};
export const WEIGHT_LABELS: Record<WrapWeight, string> = { light: "Light", medium: "Some heft", heavy: "Heavy" };
export const SOUND_LABELS: Record<WrapSound, string> = { rattle: "Rattles", slosh: "Sloshes", thud: "Thuds", rustle: "Hardly a sound" };

const isOneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/**
 * A shape word from anywhere (a stored game, a newer server): one we don't know is drawn as a plain
 * box, so a page never trips over a shape added after it was loaded.
 */
export const knownShape = (shape: unknown): WrapShape => (isOneOf(WRAP_SHAPES, shape) ? shape : "box");
/** The label for any shape word (an unknown one reads as a box). */
export const shapeLabel = (shape: unknown) => SHAPE_LABELS[knownShape(shape)];
/** A shape's label inside a sentence: lowercase, but IOU stays IOU. */
export const shapeWord = (shape: unknown) => shapeLabel(shape).toLowerCase().replace(/\biou\b/, "IOU");
export const sizeLabel = (size: unknown) => SIZE_LABELS[isOneOf(WRAP_SIZES, size) ? size : "shoebox"];
/** Shapes that hold their form (a box of some kind, a can): the rest are soft, or are the thing itself. */
export const SOLID_SHAPES: readonly WrapShape[] = ["box", "flat", "tube", "longbox", "tallbox", "round"];
const smaller = (size: WrapSize, steps: number): WrapSize => WRAP_SIZES[Math.max(0, WRAP_SIZES.indexOf(size) - steps)];

/**
 * What an opened gift turns out to be inside:
 * - `nested`: box-in-a-box, a small box (two sizes down) in the big one;
 * - `product`: its own box (from the shop's measurements) or a little box in a bag or sack;
 * - `item`: no box at all, the thing itself (a lumpy one, or soft things in a bag or sack);
 * - `iou`: an IOU card for something far too big to bring (its inside is the real thing);
 * - `same`: the box it was wrapped as, as before.
 */
export type InsideKind = "same" | "product" | "nested" | "item" | "iou";
export function insideOf(wrap: Pick<VisibleWrap, "size" | "shape" | "inside" | "nested"> | undefined): WrapInside & { kind: InsideKind } {
    const size = wrap?.size ?? "shoebox", shape = knownShape(wrap?.shape);
    if (shape === "card") return { size: wrap?.inside?.size ?? "huge", shape: wrap?.inside?.shape ?? "box", kind: "iou" };
    if (wrap?.nested && size !== "pocket") return { size: wrap.inside?.size ?? smaller(size, 2), shape: wrap.inside?.shape ?? "box", kind: "nested" };
    if (wrap?.inside) return { ...wrap.inside, kind: "product" };
    if (shape === "lumpy" || shape === "sack" || shape === "bag") return { size, shape, kind: shape === "bag" ? "same" : "item" };
    return { size, shape, kind: "same" };
}

/** What a wrapping sounds like when shaken; older wrappings didn't say, so go by the shape. */
export function soundOf(wrap: Pick<Wrap, "shape"> & { sound?: WrapSound }): WrapSound {
    return wrap.sound ?? (wrap.shape === "bag" || wrap.shape === "lumpy" || wrap.shape === "sack" || wrap.shape === "card" ? "rustle" : "thud");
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

/** A paper sack crinkles, and whatever's in it slides down to the bottom. */
const SACK_LINES: Record<WrapWeight, string[]> = {
    light: ["The paper crinkles. Something light slides to the bottom.", "Crinkle, crinkle. Hardly anything at the bottom.", "Mostly paper bag? Something small shifts down there."],
    medium: ["The sack crinkles, and something slides down and settles.", "Something with a bit of weight sinks to the bottom of the sack.", "Crinkle, then a soft bump at the bottom."],
    heavy: ["The bottom of the sack sags. Something heavy in there.", "Careful: the paper strains. It's heavy.", "Whoa. Something solid drops to the bottom of the sack."],
};

/** An IOU card: an envelope, whatever it stands for (the weight still says how big a thing it is). */
const CARD_LINES: Record<WrapWeight, string[]> = {
    light: ["Just an envelope. A card inside?", "It's an envelope. It flutters.", "Paper. A card, maybe a note."],
    medium: ["An envelope... but it feels like it means something bigger.", "A card in an envelope. Suspicious.", "Just an envelope? There's a story here."],
    heavy: ["An envelope. Somehow it feels heavy with promise.", "A card. For something big, you'd guess.", "Only an envelope, but someone's grinning."],
};

/** And what you hear. "Hardly a sound" says nothing more: the weight line already did. */
const SOUND_LINES: Record<WrapSound, string[]> = {
    rattle: ["Lots of little hard things rattle around.", "It rattles, like a box of building bricks.", "Rattle, rattle: like dice in a cup."],
    slosh: ["Something sloshes, like a bottle.", "It sloshes. Is that liquid?", "A slosh and a glug, like a half-full bottle."],
    thud: ["One solid thing knocks the side.", "Thunk: one solid thing inside.", "Something slides, then thuds."],
    rustle: [],
};

export function shakeLine(weight: WrapWeight, giftId: string, shape?: WrapShape, sound?: WrapSound): string {
    const lines = shape === "bag" ? BAG_LINES[weight] : shape === "sack" ? SACK_LINES[weight] : shape === "card" ? CARD_LINES[weight] : SHAKE_LINES[weight];
    let h = 0;
    for (const c of giftId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const felt = lines[h % lines.length];
    // A box that thuds is what the weight line already says; a bag's tissue already rustles.
    const soft = shape === "bag" || shape === "sack" || shape === "card";
    const heard = !sound || sound === "rustle" || (sound === "thud" && !soft) ? [] : SOUND_LINES[sound];
    return heard.length ? `${felt} ${heard[(h >>> 3) % heard.length]}` : felt;
}

/** Which weight a shake line describes (the line is what the shaker was told, so it's theirs to know). */
export function weightOfShakeLine(line: string): WrapWeight | undefined {
    for (const w of WRAP_WEIGHTS) if ([...SHAKE_LINES[w], ...BAG_LINES[w], ...SACK_LINES[w], ...CARD_LINES[w]].some(l => line === l || line.startsWith(`${l} `))) return w;
    return undefined;
}

/** What a shop's listing says about the product's size (inches) and weight (pounds). */
export type Measurements = { weightLb?: number; dimsIn?: number[] };
/** The parts of the wrapping a shop's listing can tell us. The giver can still change any of it. */
export type WrapHint = Partial<Wrap>;

/** Size from a product's longest side (inches). */
const sizeFromSide = (a: number): WrapSize => (a <= 6 ? "pocket" : a <= 14 ? "shoebox" : a <= 28 ? "big" : "huge");

/**
 * A box's rough proportions, from a shop's numbers (as the shop lists them: length, width, height):
 * flat, long, tall, a tube (two short sides that match), or just a box. Only the word is kept.
 */
export function boxShapeFrom(dimsIn: number[]): "box" | "flat" | "tube" | "longbox" | "tallbox" {
    const listed = dimsIn.filter(d => d > 0);
    const [a, b, c] = [...listed].sort((x, y) => y - x);
    if (b === undefined) return "box";
    if (c !== undefined && c <= 2 && c <= b * 0.2) return "flat";
    // Height is the last number listed: a box taller than it is wide (much taller and thin is a tube).
    if (listed.length === 3 && listed[2] === a && a >= b * 1.6 && a < b * 2.6) return "tallbox";
    // Shops give a round thing two numbers (width and height), or two short sides that match.
    if (a >= b * 1.8 && (c === undefined || b <= c * 1.4)) return "tube";
    if (a >= b * 2) return "longbox";
    return "box";
}

/**
 * The wrapping a product's real size and weight suggest: weight and box size from the numbers, and
 * the shape only when the numbers are clear about it (long and thin is a tube, wide and thin is flat,
 * long or tall boxes). What's inside is the product's own box, at its rough proportions: often a
 * size smaller than the wrapping (a bulky thing needs a bigger box than its longest side says).
 * Only these rough choices go into the game, never the numbers, which could give the gift away.
 */
export function wrapHintFrom(m: Measurements): WrapHint {
    const hint: WrapHint = {};
    const lb = m.weightLb;
    if (lb !== undefined && lb > 0) hint.weight = lb < 0.8 ? "light" : lb < 3 ? "medium" : "heavy";
    const dims = (m.dimsIn ?? []).filter(d => d > 0).sort((a, b) => b - a);
    if (dims.length >= 2) {
        const [a, b, c] = dims;
        const ownSize = sizeFromSide(a);
        hint.size = ownSize;
        // Bulky things need a bigger box than their longest side says (a pressure cooker isn't a shoebox).
        const volume = a * b * (c ?? b);
        if (hint.size === "shoebox" && volume > 700) hint.size = "big";
        else if (hint.size === "big" && volume > 6000) hint.size = "huge";
        const shape = boxShapeFrom(m.dimsIn ?? []);
        // A small thing's own box is just a little box (a tube of lip balm comes on a card in one).
        hint.inside = { size: ownSize, shape: ownSize === "pocket" ? "box" : shape };
        // Small things go in a little box whatever their shape, so leave those to the name.
        if (hint.size === "pocket") return hint;
        if (shape !== "box") hint.shape = shape;
    }
    return hint;
}

const sanitizeInside = (raw: unknown, outer?: WrapSize, iou = false): WrapInside | undefined => {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    if (!isOneOf(WRAP_SIZES, r.size)) return undefined;
    // Never bigger than what it's wrapped in (but an IOU card stands for something bigger).
    const size = !iou && outer && WRAP_SIZES.indexOf(r.size) > WRAP_SIZES.indexOf(outer) ? outer : r.size;
    const shape = knownShape(r.shape);
    return { size, shape: shape === "sack" && !isOneOf(SACK_SIZES, size) ? "bag" : shape };
};

/** A valid hint from untrusted input (only known words survive). */
export function sanitizeWrapHint(raw: unknown): WrapHint | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    const hint: WrapHint = {};
    if (isOneOf(WRAP_SIZES, r.size)) hint.size = r.size;
    if (isOneOf(WRAP_SHAPES, r.shape)) hint.shape = r.shape;
    if (isOneOf(WRAP_WEIGHTS, r.weight)) hint.weight = r.weight;
    const inside = sanitizeInside(r.inside);
    if (inside) hint.inside = inside;
    return Object.keys(hint).length ? hint : undefined;
}

export const DEFAULT_WRAP: Wrap = { size: "shoebox", shape: "box", weight: "medium", sound: "thud" };

/**
 * A valid wrap from untrusted input, or undefined (meaning: use our guess). A shape word we don't
 * know (from a newer page) is a plain box; a paper sack too big to be one is a gift bag.
 */
export function sanitizeWrap(raw: unknown): Wrap | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    if (!isOneOf(WRAP_SIZES, r.size) || typeof r.shape !== "string" || !isOneOf(WRAP_WEIGHTS, r.weight)) return undefined;
    let shape = knownShape(r.shape);
    if (shape === "sack" && !isOneOf(SACK_SIZES, r.size)) shape = "bag";
    // An IOU card is a card: pocket-sized, whatever it's for.
    const size = shape === "card" ? "pocket" : r.size;
    const inside = sanitizeInside(r.inside, size, shape === "card");
    return {
        size, shape, weight: r.weight,
        // Pages from before sounds existed don't send one.
        ...(isOneOf(WRAP_SOUNDS, r.sound) ? { sound: r.sound } : {}),
        ...(inside ? { inside } : {}),
        // A pocket-sized box has no room for another.
        ...(r.nested === true && size !== "pocket" ? { nested: true as const } : {}),
    };
}

export const sameWrap = (a?: Wrap, b?: Wrap) => a?.size === b?.size && a?.shape === b?.shape && a?.weight === b?.weight
    && (!a || !b || soundOf(a) === soundOf(b))
    && a?.inside?.size === b?.inside?.size && a?.inside?.shape === b?.inside?.shape && !!a?.nested === !!b?.nested;

/** A wrap as a short string that changes whenever anything about it does (for React keys and effects). */
export const wrapKey = (w?: Wrap | null) => (w ? [w.size, w.shape, w.weight, w.sound ?? "", w.inside?.size ?? "", w.inside?.shape ?? "", w.nested ? "n" : ""].join("/") : "");

/** Rough wrapping by kind of gift (see GIFT_ICONS). Anything else is a medium shoebox. */
const BY_ICON: Record<string, [WrapSize, WrapShape, WrapWeight, WrapSound]> = {
    "💳": ["pocket", "flat", "light", "rustle"], "🎟️": ["pocket", "flat", "light", "rustle"], "🎲": ["shoebox", "box", "medium", "rattle"],
    "🧩": ["shoebox", "box", "medium", "rattle"], "🎮": ["shoebox", "box", "medium", "thud"], "🧱": ["big", "box", "heavy", "rattle"],
    "🧸": ["shoebox", "lumpy", "light", "rustle"], "📚": ["shoebox", "flat", "medium", "thud"], "🎧": ["shoebox", "box", "medium", "thud"],
    "🔌": ["pocket", "box", "light", "thud"], "📷": ["shoebox", "box", "medium", "thud"], "🕯️": ["pocket", "tube", "medium", "thud"],
    "🧴": ["shoebox", "bag", "medium", "slosh"], "💅": ["pocket", "sack", "light", "rattle"], "💎": ["pocket", "box", "light", "rattle"],
    "🧦": ["pocket", "lumpy", "light", "rustle"], "🧣": ["shoebox", "lumpy", "light", "rustle"], "🏠": ["big", "box", "medium", "thud"],
    "💡": ["shoebox", "box", "light", "thud"], "🪴": ["shoebox", "bag", "heavy", "thud"], "☕": ["shoebox", "box", "medium", "thud"],
    "🥤": ["shoebox", "tube", "medium", "thud"], "🍷": ["shoebox", "tube", "heavy", "slosh"], "🍫": ["shoebox", "sack", "light", "thud"],
    "🌶️": ["pocket", "tube", "medium", "slosh"], "🍳": ["big", "box", "heavy", "thud"], "🏀": ["big", "lumpy", "medium", "thud"],
    "🐾": ["shoebox", "bag", "medium", "rustle"], "🎨": ["shoebox", "flat", "light", "rattle"], "🎄": ["shoebox", "box", "light", "rattle"],
};

/**
 * Something far too big to bring to the party (a kayak, a rowing machine: huge and long or tall) goes
 * on the pile as an IOU card: an envelope, its inside the real thing. Only our guess does this.
 */
export const tooBigToBring = (w: Pick<Wrap, "size" | "shape">) => w.size === "huge" && (w.shape === "longbox" || w.shape === "tallbox");
export function asIouCard(w: Wrap): Wrap {
    // The weight stays the real thing's: shaking the envelope only hints at it (see CARD_LINES).
    return { size: "pocket", shape: "card", weight: w.weight, sound: "rustle", inside: { size: w.size, shape: w.shape } };
}

/** Things whose box has a shape of its own (only our guess makes these shapes: see AUTO_SHAPES). */
const BY_WORD: Array<[RegExp, Wrap]> = [
    [/\b(kayaks?|canoes?|paddleboards?|surfboards?|skis|snowboards?)\b/i, { size: "huge", shape: "longbox", weight: "heavy", sound: "thud" }],
    [/\b(fishing rods?|golf clubs?|pool cues?|umbrellas?|rugs?|telescopes?|keyboards?|swords?|light ?sabers?)\b/i, { size: "big", shape: "longbox", weight: "medium", sound: "thud" }],
    [/\b(stand mixers?|floor lamps?|blenders?|coffee makers?|espresso machines?|air fryers?|humidifiers?|trash cans?)\b/i, { size: "big", shape: "tallbox", weight: "heavy", sound: "thud" }],
    [/\b(lamps?|vases?|thermos(es)?|tumblers?|pepper mills?)\b/i, { size: "shoebox", shape: "tallbox", weight: "medium", sound: "thud" }],
    [/\b(hats?|hatbox(es)?|drums?|cakes?|cookie tins?|wreaths?|frisbees?|cheese wheels?)\b/i, { size: "shoebox", shape: "round", weight: "light", sound: "thud" }],
];

/**
 * What's in a gift bag or paper sack, as a guess from the description: something solid goes in a
 * little box of its own (a gift card in a small box, say), a bottle stands in it as is, and soft
 * things (socks, a scarf) or anything we can't tell are just in the tissue (undefined).
 */
export function guessInside(description: string, outer: Pick<Wrap, "size" | "shape">): WrapInside | undefined {
    if (outer.shape !== "bag" && outer.shape !== "sack") return undefined;
    const { wrap, known } = guessWrap(description);
    if (!known || !SOLID_SHAPES.includes(wrap.shape)) return undefined;
    // A card or ticket comes in a little box.
    const shape = wrap.shape === "flat" && wrap.size === "pocket" ? "box" : wrap.shape;
    const size = WRAP_SIZES.indexOf(wrap.size) > WRAP_SIZES.indexOf(outer.size) ? outer.size : wrap.size;
    return { size, shape };
}

/** Our guess from the description alone (instant, free). `known` is false when it's just the default. */
export function guessWrap(description: string): { wrap: Wrap; known: boolean } {
    // Containers say more about the shape than the kind of gift does ("bottle of olive oil" isn't a big kitchen box).
    if (/\b(bottles?|jars?|cans?|flasks?|posters?)\b/i.test(description)) {
        const poster = /\bposters?\b/i.test(description);
        return { wrap: { size: "shoebox", shape: "tube", weight: poster ? "light" : "heavy", sound: poster ? "rustle" : "slosh" }, known: true };
    }
    // Long, tall and round things come in their own kind of box.
    for (const [re, wrap] of BY_WORD) if (re.test(description)) return { wrap, known: true };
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
    `shape: one of ${WRAP_SHAPES.join(", ")} (box for an ordinary box; flat for books, frames, cards; tube for bottles, cans, posters; bag for soft or odd things usually given in a gift bag; lumpy for things wrapped without a box; sack for small things in a paper lunch sack; longbox for a box much longer than it is wide, like a kayak, skis or a rug; tallbox for a box taller than it is wide, like a stand mixer or a lamp; round for a round box, like a hat or a cake);`,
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
    ["kayak", "huge longbox heavy thud"],
    ["stand mixer", "big tallbox heavy thud"],
    ["bag of coffee beans", "shoebox sack medium rustle"],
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
    // "long box" and the like, written as two words, are one shape.
    const words = reply.toLowerCase().replace(/\b(long|tall)[\s-]+box\b/g, "$1box").match(/[a-z]+/g) ?? [];
    const size = words.find(w => isOneOf(WRAP_SIZES, w)) as WrapSize | undefined;
    const shape = words.find(w => isOneOf(WRAP_SHAPES, w)) as WrapShape | undefined;
    const weight = words.find(w => isOneOf(WRAP_WEIGHTS, w)) as WrapWeight | undefined;
    const sound = words.find(w => isOneOf(WRAP_SOUNDS, w)) as WrapSound | undefined;
    if (!size || !shape || !weight) return null;
    return sanitizeWrap({ size, shape, weight, sound }) ?? null;
}
