/**
 * How a gift looks and feels wrapped, like at a real party: you can see its size and shape on the
 * pile, and when you shake it you feel its weight and hear what's inside (a rattle, tiny bits pouring like sand, a
 * clink of glass, a slosh, a thud, or hardly anything). The giver chooses the wrapping (our guess is pre-selected), so a tiny gift in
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
 * a tall box (a stand mixer, a lamp), a round one (a hatbox, a drum), an IOU card, and a poster
 * tube (a long cardboard tube lying on its side, for a rolled poster or map). They double as the rough
 * proportions a box comes in (square, flat, long, tall): never the numbers, which could give the gift away.
 */
export const AUTO_SHAPES = ["longbox", "tallbox", "round", "card", "poster"] as const;
export const WRAP_SHAPES = [...PICK_SHAPES, ...AUTO_SHAPES] as const;
export const WRAP_WEIGHTS = ["light", "medium", "heavy"] as const;
export const WRAP_SOUNDS = ["rattle", "pour", "clink", "slosh", "thud", "rustle"] as const;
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
    longbox: "Long box", tallbox: "Tall box", round: "Round box", card: "IOU card", poster: "Poster tube",
};
export const WEIGHT_LABELS: Record<WrapWeight, string> = { light: "Light", medium: "Some heft", heavy: "Heavy" };
export const SOUND_LABELS: Record<WrapSound, string> = { rattle: "Rattles", pour: "Shifts like sand", clink: "Clinks", slosh: "Sloshes", thud: "Thuds", rustle: "Hardly a sound" };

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
export const SOLID_SHAPES: readonly WrapShape[] = ["box", "flat", "tube", "longbox", "tallbox", "round", "poster"];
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

/**
 * And what you hear, always said in words too (for anyone with the sound off, or who can't hear it).
 * A bag, sack or card is wrapped in paper that rustles anyway, so what's inside is put a little differently.
 */
const SOUND_LINES: Record<WrapSound, string[]> = {
    rattle: ["Lots of little hard things rattle around.", "It rattles: lots of little pieces.", "Rattle, rattle: like dice in a cup."],
    pour: ["Lots of tiny bits pour from end to end.", "Shhhk: it shifts like sand.", "A soft hiss as whatever's inside slides over."],
    clink: ["A muffled clink.", "Clink. Something fragile, packed in tight?", "Something taps against something else: tink."],
    slosh: ["Something sloshes.", "It sloshes. Is that liquid?", "A slosh and a glug."],
    thud: ["One solid thing knocks the side.", "Thunk: one solid thing.", "Something slides, then thuds."],
    rustle: ["It barely makes a sound.", "Not a peep.", "Quiet. Something soft, maybe."],
};
const SOFT_SOUND_LINES: Partial<Record<WrapSound, string[]>> = {
    thud: ["Something solid bumps the bottom.", "A firm little knock from inside.", "Under it all, one solid thing."],
    rustle: ["Nothing inside clinks or knocks.", "Otherwise, hardly a sound.", "Nothing hard in there, by the sound of it."],
};
const CARD_SOUND_LINES: Partial<Record<WrapSound, string[]>> = {
    thud: ["Something stiff slides around in the envelope."],
    rustle: ["No sound but paper."],
};

export function shakeLine(weight: WrapWeight, giftId: string, shape?: WrapShape, sound?: WrapSound): string {
    const lines = shape === "bag" ? BAG_LINES[weight] : shape === "sack" ? SACK_LINES[weight] : shape === "card" ? CARD_LINES[weight] : SHAKE_LINES[weight];
    let h = 0;
    for (const c of giftId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const felt = lines[h % lines.length];
    // No sound at all only from an older server that didn't send one.
    if (!sound) return felt;
    const heard = (shape === "card" ? CARD_SOUND_LINES[sound] : shape === "bag" || shape === "sack" ? SOFT_SOUND_LINES[sound] : undefined) ?? SOUND_LINES[sound];
    return `${felt} ${heard[(h >>> 3) % heard.length]}`;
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
const weightFromLb = (lb: number): WrapWeight => (lb < 0.8 ? "light" : lb < 3 ? "medium" : "heavy");
const sizeAt = (i: number) => WRAP_SIZES[Math.max(0, Math.min(WRAP_SIZES.length - 1, i))];
const clampSize = (size: WrapSize, lo: WrapSize, hi: WrapSize): WrapSize =>
    sizeAt(Math.max(WRAP_SIZES.indexOf(lo), Math.min(WRAP_SIZES.indexOf(hi), WRAP_SIZES.indexOf(size))));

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
 * Paper, going by the numbers alone: two sides of a foot or more, not square, next to no thickness
 * (none listed, or a fraction of an inch), and light. A poster or a print, which comes rolled in a tube.
 */
const isSheet = (m: Measurements) => {
    const listed = (m.dimsIn ?? []).filter(d => d > 0);
    const [a, b, c] = [...listed].sort((x, y) => y - x);
    // Square isn't a poster (a vinyl record, a 12 x 12 calendar).
    if (b === undefined || b < 12 || a > 80 || a < b * 1.2 || (m.weightLb !== undefined && m.weightLb >= 2)) return false;
    return listed.length === 2 || (c !== undefined && c <= 0.25);
};

/**
 * Numbers too thick or heavy for paper or a folded flag: the name's word was about something else
 * (a poster's in the title of a heavy framed print, say), so the numbers win.
 */
function tooSolidFor(kind: PackedKind, m: Measurements) {
    const thick = [...(m.dimsIn ?? [])].sort((a, b) => b - a)[2] ?? 0, lb = m.weightLb ?? 0;
    return (kind === "rolled" && (thick > 3 || lb >= 3)) || (kind === "folded" && (thick > 4 || lb >= 5));
}

/**
 * Things that ship rolled, folded or deflated: their listed size is the thing laid out (a 2 x 3 ft
 * flag, a 24 x 36 in poster, a 6 ft inflatable), not how it's wrapped. A rolled poster goes in a tube
 * as long as its short side; a flag or a blanket is folded down to about a shoebox; an inflatable
 * comes in a little box.
 */
function packedHint(packed: Packed, m: Measurements): WrapHint {
    const lb = m.weightLb;
    const weight = lb !== undefined && lb > 0 ? weightFromLb(lb) : packed.wrap.weight;
    let size = packed.wrap.size;
    if (packed.kind === "rolled") {
        const short = (m.dimsIn ?? []).filter(d => d > 0).sort((a, b) => b - a)[1];
        if (short !== undefined) size = clampSize(sizeFromSide(short), "shoebox", "big");
    } else if (weight === "heavy" && size === "shoebox") size = "big";
    return { size, shape: packed.wrap.shape, weight, sound: packed.wrap.sound };
}

/**
 * The wrapping a product's real size and weight suggest: weight and box size from the numbers, and
 * the shape only when the numbers are clear about it (long and thin is a tube, wide and thin is flat,
 * long or tall boxes). What's inside is the product's own box, at its rough proportions: often a
 * size smaller than the wrapping (a bulky thing needs a bigger box than its longest side says).
 * `words` (the shop's own name for it, and its link) say when the numbers aren't how it's wrapped:
 * a poster is rolled, a flag or a blanket folded, an inflatable flat in a little box.
 * Only these rough choices go into the game, never the numbers, which could give the gift away.
 */
export function wrapHintFrom(m: Measurements, words = ""): WrapHint {
    const packed = packedAs(words);
    if (packed && packed.kind !== "framed" && !tooSolidFor(packed.kind, m)) return packedHint(packed, m);
    // Two numbers and no thickness: a sheet of paper, rolled (and never a block as deep as it's wide).
    if (isSheet(m)) return packedHint({ kind: "rolled", wrap: ROLLED_POSTER }, m);
    const hint: WrapHint = {};
    const lb = m.weightLb;
    if (lb !== undefined && lb > 0) hint.weight = weightFromLb(lb);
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
    if (isOneOf(WRAP_SOUNDS, r.sound)) hint.sound = r.sound;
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
    "🧩": ["shoebox", "box", "medium", "pour"], "🎮": ["shoebox", "box", "medium", "thud"], "🧱": ["big", "box", "heavy", "rattle"],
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

const W = (size: WrapSize, shape: WrapShape, weight: WrapWeight, sound: WrapSound): Wrap => ({ size, shape, weight, sound });

/**
 * How a thing is packed when that matters more than its listed size: framed (a flat box, as listed),
 * folded fabric (flat), soft goods (a gift bag), rolled paper (a poster tube) or deflated (a little
 * box). Shared by the name guess and the shop-link hint, so they never disagree. In order: a framed
 * poster isn't rolled, and a flag whose listing also says "poster" is still a flag.
 */
export type PackedKind = "framed" | "folded" | "soft" | "rolled" | "inflatable";
type Packed = { kind: PackedKind; wrap: Wrap };
const ROLLED_POSTER = W("big", "poster", "light", "rustle");
const PACKED: Array<[RegExp, PackedKind, Wrap]> = [
    [/\b(picture|photo|digital (?:picture|photo)) frames?\b/i, "framed", W("shoebox", "flat", "medium", "thud")],
    [/\b(framed|frames?|canvas (?:prints?|art|paintings?)|stretched canvas|wall art|(?:oil|acrylic|original) paintings?|neon signs?|(?:wooden|metal|tin|wall) signs?)\b/i, "framed", W("big", "flat", "medium", "thud")],
    [/\b(flags?|tapestr(?:y|ies)|banners?|pennants?|bunting)\b/i, "folded", W("shoebox", "flat", "light", "rustle")],
    [/\bweighted blankets?\b/i, "soft", W("big", "bag", "heavy", "rustle")],
    [/\b(comforters?|duvets?|quilts?|sleeping bags?)\b/i, "soft", W("big", "bag", "light", "rustle")],
    [/\b(?:heated|electric) (?:blankets?|throws?)\b/i, "soft", W("shoebox", "bag", "medium", "rustle")],
    [/\b(blankets?|throws?(?! pillows?)|afghans?|towels?|bath sheets?|hammocks?|sheet sets?|bed sheets?)\b/i, "soft", W("shoebox", "bag", "light", "rustle")],
    [/\bmini posters?\b/i, "rolled", W("shoebox", "poster", "light", "rustle")],
    [/\b(posters?|(?:art|wall|poster|giclee|fine art) prints?|lithographs?|maps?|blueprints?|scrolls?|wrapping paper|gift ?wrap)\b/i, "rolled", ROLLED_POSTER],
    [/\b(inflatables?|blow[- ]?ups?|pool floats?|pool floaties|air mattress(?:es)?|air beds?)\b/i, "inflatable", W("shoebox", "box", "light", "rustle")],
];
const NOT_PACKED = /\b(puzzles?|jigsaws?|games?|books?|ladders?|warmers?|racks?|holders?|hooks?|stands?|poles?|tumblers?|bottles?|mugs?|cups?|football|cases?|stickers?|magnets?|ornaments?|socks?)\b/i;
/** How the thing named in `text` is packed, if it's one whose packing matters (see PACKED). */
export function packedAs(text: string): Packed | undefined {
    // Things named for a poster, a map or a blanket that aren't one: a "Red Flags" party game, a world
    // map puzzle, a blanket ladder, a towel warmer, flag football.
    if (!text || NOT_PACKED.test(text)) return undefined;
    for (const [re, kind, wrap] of PACKED) if (re.test(text)) return { kind, wrap };
    return undefined;
}

/** Things whose box (or lack of one) has a shape of its own. More specific first. */
const BY_WORD: Array<[RegExp, Wrap]> = [
    // A gag: something small in a moving box.
    [/\b(moving box(?:es)?|giant box|huge box|empty box|box of air|cardboard box)\b/i, W("huge", "box", "light", "rustle")],
    // Yard games.
    [/\bcornhole\b/i, W("huge", "box", "heavy", "thud")],
    [/\b(?:giant|yard|lawn|backyard|outdoor) (?:jenga|tumbling tower|blocks|dice|yahtzee|connect (?:four|4)|pong)\b|\b(tumbling tower|bocce|kubb|spikeball|lawn games?|yard games?)\b/i, W("big", "box", "heavy", "rattle")],
    // A party or card game is a box of cards, whatever it's called ("Red Flags").
    [/\b(?:party|card|board|drinking) games?\b/i, W("shoebox", "box", "medium", "rattle")],
    [/\b(croquet|ladder (?:toss|golf|ball))\b/i, W("big", "longbox", "medium", "rattle")],
    [/\bbean ?bag (?:chairs?|loungers?|sofas?)\b/i, W("huge", "lumpy", "light", "rustle")],
    // Small things that look like the big ones below.
    [/\b(label makers?|(?:white )?noise machines?|sound machines?)\b/i, W("shoebox", "box", "light", "thud")],
    [/\b(sun ?glasses|reading glasses|eye ?glasses)\b/i, W("pocket", "box", "light", "thud")],
    [/\b(bottle openers?|can openers?|corkscrews?|wine openers?|guitar picks?)\b/i, W("pocket", "box", "light", "rattle")],
    [/\bring lights?\b/i, W("shoebox", "box", "light", "thud")],
    [/\b(?:robot vacuums?|roombas?)\b/i, W("big", "box", "heavy", "thud")],
    // Long, tall and round boxes.
    [/\b(kayaks?|canoes?|paddleboards?|surfboards?|skis|snowboards?)\b/i, W("huge", "longbox", "heavy", "thud")],
    [/\b(fishing rods?|golf clubs?|pool cues?|umbrellas?|rugs?|telescopes?|keyboards?|swords?|light ?sabers?|baseball bats?|hockey sticks?|lacrosse sticks?|skateboards?|longboards?|brooms?|rakes?|shovels?|tents?|camp(?:ing)? chairs?|curtain rods?|back scratchers?|walking (?:sticks?|canes?))\b/i, W("big", "longbox", "medium", "thud")],
    // A vacuum cleaner (not a vacuum-insulated tumbler, a vacuum sealer).
    [/\bvacuums?\b(?![- ](?:insulated|sealed|sealers?|flasks?|bottles?|tumblers?))/i, W("big", "longbox", "heavy", "thud")],
    [/\b(?:giant|jumbo|huge|novelty|big) (?:pencils?|candy canes?)\b/i, W("big", "longbox", "light", "thud")],
    [/\bpool noodles?\b/i, W("big", "longbox", "light", "rustle")],
    [/\b(?:nerf|toy) (?:guns?|blasters?|rifles?)\b|\bblasters?\b/i, W("big", "longbox", "light", "rattle")],
    [/\b(tripods?|selfie sticks?)\b/i, W("shoebox", "longbox", "light", "thud")],
    [/\b(stand mixers?|floor lamps?|blenders?|coffee makers?|espresso machines?|air fryers?|humidifiers?|trash cans?)\b/i, W("big", "tallbox", "heavy", "thud")],
    [/\b(tower fans?|(?:tabletop |mini )?christmas trees?|coat racks?)\b/i, W("big", "tallbox", "medium", "thud")],
    [/\b(lamps?|vases?|thermos(?:es)?|tumblers?|pepper mills?)\b/i, W("shoebox", "tallbox", "medium", "thud")],
    [/\b(nutcrackers?|tree toppers?)\b/i, W("shoebox", "tallbox", "light", "thud")],
    [/\bdutch ovens?\b/i, W("big", "round", "heavy", "thud")],
    [/\b(makers?|machines?|kettles?|toasters?|mini fridges?|space heaters?)\b/i, W("big", "box", "heavy", "thud")],
    [/\b(hats?|hatbox(?:es)?|drums?|cakes?|cookie tins?|wreaths?|frisbees?|cheese wheels?|disco balls?)\b/i, W("shoebox", "round", "light", "thud")],
    // Flat things.
    [/\b(cutting boards?|cheese boards?|charcuterie boards?|serving trays?|butcher blocks?)\b/i, W("big", "flat", "medium", "thud")],
    [/\badvent calendars?\b/i, W("big", "flat", "medium", "rattle")],
    [/\bcalendars?\b/i, W("shoebox", "flat", "light", "rustle")],
    [/\b(sleds?|saucer sleds?)\b/i, W("big", "flat", "light", "thud")],
    // Clothes come folded in a shirt box.
    [/\b(sweaters?|sweatshirts?|hoodies?|t-?shirts?|tee shirts?|shirts?|pajamas|pyjamas|pjs|onesies?|(?:bath ?)?robes?|jackets?|vests?|cardigans?|flannels?)\b/i, W("shoebox", "flat", "light", "rustle")],
    // Things wrapped as they are, no box.
    [/\b(cast iron|skillets?|frying pans?|woks?|griddles?)\b/i, W("big", "lumpy", "heavy", "thud")],
    [/\bguitars?\b/i, W("huge", "lumpy", "medium", "thud")],
    [/\bukuleles?\b/i, W("big", "lumpy", "light", "thud")],
    [/\b(toilet paper|paper towels?)\b/i, W("big", "lumpy", "light", "rustle")],
    [/\bkettlebells?\b/i, W("shoebox", "lumpy", "heavy", "thud")],
    [/\b(pillows?|stuffed animals?|teddy bears?|plush(?:ies)?)\b/i, W("shoebox", "lumpy", "light", "rustle")],
    // Store-boxed glass and china sit in dividers: a dull shift, not a clink. Hard pieces loose
    // together clink, little hard things rattle, lots of tiny bits pour.
    [/\b(wine glass(?:es)?|(?<!(?:reading|safety|swim|ski|3d|blue light) )glasses|glassware|champagne flutes?|decanters?)\b/i, W("shoebox", "box", "medium", "thud")],
    [/\b(mugs|teacups|(?:mug|cup|tea|dish|dinnerware|china) sets?|(?:sets?|pairs?) of (?:\w+ ){0,3}(?:cups|bowls|plates))\b/i, W("shoebox", "box", "heavy", "thud")],
    [/\b(jigsaws?|(?:\d+|thousand|hundred)[- ]?(?:piece|pc)s? puzzles?)\b/i, W("shoebox", "box", "medium", "pour")],
    [/\b(jelly ?beans|gumballs?|bath salts?|loose[- ]leaf tea|sprinkles|popcorn kernels|rice|lentils|kinetic sand)\b/i, W("shoebox", "sack", "medium", "pour")],
    [/\b(whiske?y stones|chilling stones|ice cubes? (?:of|in) (?:steel|stainless))\b/i, W("pocket", "box", "medium", "clink")],
    [/\b(coasters?|golf balls?|golf tees)\b/i, W("pocket", "box", "medium", "rattle")],
    [/\bornaments?\b/i, W("pocket", "box", "light", "rattle")],
    [/\b(cocktail (?:kits?|sets?)|bar (?:sets?|tools?|kits?)|cocktail shakers?|mixology)\b/i, W("shoebox", "box", "heavy", "clink")],
    [/\bcocktail smokers?\b/i, W("shoebox", "box", "heavy", "rattle")],
    [/\b(six[- ]?packs?|6[- ]?packs?|12[- ]?packs?|cases? of beer|beer flights?)\b/i, W("shoebox", "box", "heavy", "slosh")],
    // A pickle (in a can, as a gag); a jar of them is a jar (below).
    [/^(?!.*\bjars?\b).*\bpickles?\b/i, W("pocket", "tube", "medium", "slosh")],
    // Boxes of their own.
    [/\b(funko(?: pops?)?|bobble ?heads?|action figures?|figurines?)\b/i, W("shoebox", "box", "light", "thud")],
    [/\b(dumbbells?|weight plates?|massage guns?)\b/i, W("shoebox", "box", "heavy", "thud")],
    [/\b(bath bombs?|shower ?heads?|shower steamers?)\b/i, W("shoebox", "box", "medium", "thud")],
    [/\b(drones?|rc cars?|remote control (?:cars?|trucks?|helicopters?))\b/i, W("shoebox", "box", "medium", "thud")],
    [/\b(globes?|coolers?)\b/i, W("big", "box", "light", "thud")],
    [/\b(coffee beans|ground coffee|bag of coffee|whole bean)\b/i, W("shoebox", "sack", "medium", "pour")],
];

/**
 * "Giant", "jumbo" and the like make a thing a size bigger (a giant plush, unboxed, is huge), but
 * never too big to bring (that's for kayaks), and never a rolled poster past big.
 */
const GIANT = /\b(giant|jumbo|huge|oversized|gigantic|enormous|massive|ginormous|life[- ]?sized?|xxl)\b/i;
function bigger(w: Wrap): Wrap {
    const capped = w.shape === "longbox" || w.shape === "tallbox" || w.shape === "poster";
    const up = sizeAt(WRAP_SIZES.indexOf(w.size) + 1);
    const size = w.shape === "lumpy" ? "huge" : capped ? clampSize(up, "pocket", "big") : up;
    return { ...w, size, shape: w.shape === "sack" && !isOneOf(SACK_SIZES, size) ? "bag" : w.shape };
}

/** Where a guess came from: how it's packed, a word for its shape, the kind of gift, or nothing (the default). */
export type GuessSource = "packed" | "shape" | "kind" | "none";
function ruleFor(description: string): { wrap: Wrap; source: GuessSource } {
    const packed = packedAs(description);
    if (packed) return { wrap: packed.wrap, source: "packed" };
    for (const [re, wrap] of BY_WORD) if (re.test(description)) return { wrap, source: "shape" };
    // Containers say more about the shape than the kind of gift does ("bottle of olive oil" isn't a big kitchen box).
    if (/\b(bottles?|jars?|cans?|flasks?)\b/i.test(description)) return { wrap: CONTAINER, source: "shape" };
    const hit = BY_ICON[guessGiftIcon(description)];
    if (!hit) return { wrap: DEFAULT_WRAP, source: "none" };
    const [size, shape, weight, sound] = hit;
    return { wrap: { size, shape, weight, sound }, source: "kind" };
}
const CONTAINER = W("shoebox", "tube", "heavy", "slosh");

/**
 * Our guess from the description alone (instant, free). `known` is false when it's just the default;
 * `source` says how sure it is about the shape (see autoWrap).
 */
export function guessWrap(description: string): { wrap: Wrap; known: boolean; source: GuessSource } {
    const rule = ruleFor(description);
    let wrap = rule.wrap;
    // "Giant": a size up, unless that word is what picked the rule ("giant jenga", a "huge box" gag),
    // or it's an inflatable (a giant one still comes in a little box).
    if (rule.source !== "none" && GIANT.test(description) && packedAs(description)?.kind !== "inflatable") {
        const plain = ruleFor(description.replace(new RegExp(GIANT.source, "gi"), " "));
        if (plain.source === rule.source && sameWrap(plain.wrap, wrap)) wrap = bigger(wrap);
    }
    return { wrap, known: rule.source !== "none", source: rule.source };
}

/** A paper sack is for small gifts: a bigger one goes in a gift bag. */
export const fitShape = (shape: WrapShape, size: WrapSize): WrapShape => (shape === "sack" && !isOneOf(SACK_SIZES, size) ? "bag" : shape);
const smallest = (a: WrapSize, b: WrapSize) => (WRAP_SIZES.indexOf(a) <= WRAP_SIZES.indexOf(b) ? a : b);

/**
 * Whether to ask the AI: when our rules don't know the gift, or it's big (big things come in boxes of
 * all shapes) and all our rules know is the kind of gift, not its shape.
 */
export function wantsAiWrap(description: string, shopHint?: WrapHint): boolean {
    const rule = guessWrap(description);
    const bigGift = ["big", "huge"].includes(shopHint?.size ?? rule.wrap.size);
    return (!rule.known || (bigGift && rule.source === "kind" && !shopHint?.shape)) && description.trim().length >= 4;
}

/**
 * The Auto wrapping: the shop's listing (size, shape, weight) beats our guess from the name; the AI
 * fills in what our rules don't know (and the shape of a big thing they only know the kind of); then
 * what's inside, and an IOU card for anything far too big to bring.
 */
export function autoWrap(description: string, shopHint?: WrapHint, ai?: Wrap | null): Wrap {
    const rule = guessWrap(description);
    const bigGift = ["big", "huge"].includes(shopHint?.size ?? rule.wrap.size);
    const base = rule.known ? rule.wrap : ai ?? DEFAULT_WRAP;
    const size = shopHint?.size ?? base.size, weight = shopHint?.weight ?? base.weight;
    // A rule that knows the shape (a poster's tube, a flag folded flat) beats the AI's.
    const aiShape = bigGift && ai && rule.source === "kind" ? ai.shape : undefined;
    const shape = fitShape(shopHint?.shape ?? aiShape ?? base.shape, size);
    // Only the name says what it sounds like, unless the shop's name said how it's packed.
    const sound = shopHint?.sound ?? soundOf(base);
    const inside = shopHint?.inside ? { size: smallest(shopHint.inside.size, size), shape: shopHint.inside.shape } : guessInside(description, { size, shape });
    const wrap: Wrap = { size, shape, weight, sound, ...(inside ? { inside } : {}) };
    // Far too big to bring (a kayak): it goes on the pile as an IOU card, the real thing inside.
    return tooBigToBring(wrap) ? asIouCard(wrap) : wrap;
}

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

/** Asking a model how the gift would look and feel wrapped (for anything our rules don't know). */
export const AI_WRAP_SYSTEM_PROMPT = [
    "You estimate how a gift looks and feels once it's wrapped for a white elephant gift exchange.",
    "Reply with exactly four words, nothing else:",
    `size: one of ${WRAP_SIZES.join(", ")} (pocket fits in a hand, shoebox is up to about a shoebox, big is up to a moving box, huge is bigger);`,
    `shape: one of ${WRAP_SHAPES.join(", ")} (box for an ordinary box; flat for books, frames, cards, clothes in a shirt box, and folded flags or tapestries; tube for bottles, cans and other things that stand up round; poster for a long cardboard tube lying on its side, for rolled posters, prints and maps; bag for soft things like blankets, or odd things usually given in a gift bag; lumpy for things wrapped without a box, like a skillet or a giant plush; sack for small things in a paper lunch sack; longbox for a box much longer than it is wide, like a kayak, skis or a rug; tallbox for a box taller than it is wide, like a stand mixer or a lamp; round for a round box, like a hat or a cake; never card: for something far too big to bring, give its real size and box, like huge longbox);`,
    "Size it as it's wrapped, not as it's used: a poster rolls up, a flag or a blanket folds down, an inflatable comes deflated in a small box.",
    `weight: one of ${WRAP_WEIGHTS.join(", ")};`,
    `sound when the box is shaken: one of ${WRAP_SOUNDS.join(", ")} (rattle for many small hard pieces like LEGO or dice; pour for lots of tiny loose bits that shift like sand, like jigsaw pieces, coffee beans or candy; clink for hard glass, stone or metal pieces that knock together, like whiskey stones or a cocktail shaker set (store-boxed mugs and glasses are well cushioned, so thud); slosh for a liquid; thud for one solid thing; rustle for soft things like cloth or plush).`,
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
    ["bag of coffee beans", "shoebox sack medium pour"],
    ["1000 piece jigsaw puzzle", "shoebox box medium pour"],
    ["set of 4 ceramic coffee mugs", "shoebox box heavy thud"],
    ["whiskey stones gift set", "pocket box medium clink"],
    ["box of dominoes", "shoebox box medium rattle"],
    ["24x36 movie poster", "big poster light rustle"],
    ["3x5 ft flag", "shoebox flat light rustle"],
    ["sherpa throw blanket", "shoebox bag light rustle"],
    ["inflatable flamingo pool float", "shoebox box light rustle"],
    ["giant teddy bear", "huge lumpy light rustle"],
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
    // An IOU card is ours to make (with the real thing inside: see asIouCard), never the model's.
    const said = words.find(w => isOneOf(WRAP_SHAPES, w)) as WrapShape | undefined;
    const shape = said === "card" ? "box" : said;
    const weight = words.find(w => isOneOf(WRAP_WEIGHTS, w)) as WrapWeight | undefined;
    const sound = words.find(w => isOneOf(WRAP_SOUNDS, w)) as WrapSound | undefined;
    if (!size || !shape || !weight) return null;
    return sanitizeWrap({ size, shape, weight, sound }) ?? null;
}
