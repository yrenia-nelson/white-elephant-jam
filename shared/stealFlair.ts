import type { WrapSize } from "./wrap";

/**
 * Steals that don't all look the same, like a bowling alley's screen: each steal is dealt a getaway,
 * how the one robbed takes it, what the onlookers do, and a show for the splash, from decks that are
 * shuffled per game and dealt in turn, so a look never comes up twice running and every one comes round.
 * What happened (a revenge steal, a gift stolen over and over, the steal that locks it) adds its own beat.
 *
 * The server stamps the facts of each steal on its event (StealFacts); everything here is a pure
 * function of them, so every screen, a page that catches up later and the film agree on the look.
 */

/** How the thief gets back home with it. */
/** `bowl`: the thief bowls a ball at the one robbed (STRIKE!), then strolls over and takes it. */
export const GETAWAYS = ["tiptoe", "sprint", "skid", "moonwalk", "stagger", "bowl"] as const;
export type Getaway = (typeof GETAWAYS)[number];
/** How the one robbed takes it. */
export const REACTIONS = ["bowled", "faint", "fist", "chase", "knees", "cling"] as const;
export type Reaction = (typeof REACTIONS)[number];
/** What everyone else at the table does. */
export const CROWDS = ["gasp", "popcorn", "photo", "slowclap"] as const;
export type Crowd = (typeof CROWDS)[number];
/** The splash's show: plain, or a gag over it (the banner still says who took what from whom). */
export const SHOWS = ["plain", "strike", "yoink", "heist", "nature", "replay", "news", "wanted"] as const;
export type Show = (typeof SHOWS)[number];
/** Lines for what makes this steal special (the most telling one is shown). */
export type Kicker = "revenge" | "fresh" | "host" | "hot" | "locks";

export type StealFlair = {
    getaway: Getaway;
    reaction: Reaction;
    crowd: Crowd;
    show: Show;
    /** Most telling first. */
    kickers: Kicker[];
    /** How hot the gift is from being stolen so often: 0 (first steal) to 3 (smoking, glowing, sparking). */
    heat: 0 | 1 | 2 | 3;
    /** The steal that locks it: the thief does a little victory dance once home. */
    dance: boolean;
    /** A gag for the gift itself: a tiny one is pocketed, a fragile one juggled on the way home. */
    gag: "pocket" | "juggle" | null;
    /** Boomerang mode's way back: the two gifts swap places in arcs that cross. */
    arcs: boolean;
};

/**
 * What the server knows about a steal as it happens, stamped on its STOLEN / SWAPPED event.
 * `n`: how many steals (and swaps) came before it this game; `seed`: the game's own (its decks' shuffle).
 * `heat`: steals of this gift so far, this one included. `pin`: a look set by hand (the dev room, the film).
 */
export type StealFacts = {
    giftId: string;
    fromId: string;
    n: number;
    seed: number;
    heat: number;
    /** This steal locked the gift. */
    locks?: true;
    /** The one robbed robbed the thief earlier this game. */
    revenge?: true;
    /** Taken straight after it was opened, before its opener had another turn. */
    fresh?: true;
    /** The one robbed is the game's host. */
    host?: true;
    /** Boomerang mode's way back (a swap). */
    wayBack?: true;
    /** A swap (gift for gift), not a steal. */
    swap?: true;
    size?: WrapSize;
    /** The gift sounds breakable (a mug, a lamp, a vase…). */
    fragile?: true;
    pin?: Partial<StealFlair>;
};

/** 32-bit FNV-1a of a string. */
export function hashString(s: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/** A small seeded random number generator (mulberry32): the same seed, the same numbers. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffled<T>(values: readonly T[], seed: number): T[] {
    const out = [...values];
    const rnd = seededRandom(seed);
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** One pass through a deck: shuffled by the game's seed, and never starting on the card the last one ended on. */
function deckRound<T>(values: readonly T[], seed: number, deck: string, round: number): T[] {
    const cards = shuffled(values, hashString(`${seed}:${deck}:${round}`));
    if (round > 0 && cards.length > 1) {
        const before = shuffled(values, hashString(`${seed}:${deck}:${round - 1}`));
        if (cards[0] === before[before.length - 1]) [cards[0], cards[1]] = [cards[1], cards[0]];
    }
    return cards;
}

/** The `n`th card dealt from a deck of `values` (shuffled afresh each time round, by `seed`). */
export function dealt<T>(values: readonly T[], seed: number, deck: string, n: number): T {
    const k = Math.max(0, Math.floor(n));
    return deckRound(values, seed, deck, Math.floor(k / values.length))[k % values.length];
}

/** Gifts that sound breakable (for the juggle). */
const FRAGILE = /\b(glass(es)?|mugs?|vases?|plates?|bowls?|lamps?|ornaments?|eggs?|china|ceramic|porcelain|teapots?|cups?|candles?|snow ?globes?|wine|crystal|figurines?)\b/i;
export const soundsFragile = (description: string) => FRAGILE.test(description);

/** How hot a gift is after `heat` steals: smoke from the second, a glow from the third, sparks from the fourth. */
export const heatLevel = (heat: number): StealFlair["heat"] => (heat >= 4 ? 3 : heat === 3 ? 2 : heat === 2 ? 1 : 0);

/** The look of a steal, from its facts. */
export function stealFlair(f: StealFacts): StealFlair {
    const big = f.size === "big" || f.size === "huge";
    const gag: StealFlair["gag"] = f.size === "pocket" ? "pocket" : f.fragile && !big ? "juggle" : null;
    // Big gifts are heavy: the thief staggers home under it. Otherwise it's the next in the deck.
    const getaway: Getaway = f.pin?.getaway ?? (big ? "stagger" : dealt(GETAWAYS.filter(g => g !== "stagger"), f.seed, "getaway", f.n));
    const kickers: Kicker[] = [];
    if (f.revenge) kickers.push("revenge");
    if (f.fresh) kickers.push("fresh");
    if (f.host) kickers.push("host");
    if (f.heat >= 3) kickers.push("hot");
    if (f.locks) kickers.push("locks");
    // Bowled at: they go down like a pin, and it's a STRIKE!
    const bowl = getaway === "bowl";
    const flair: StealFlair = {
        getaway,
        reaction: bowl ? "bowled" : dealt(REACTIONS, f.seed, "reaction", f.n),
        crowd: dealt(CROWDS, f.seed, "crowd", f.n),
        show: bowl ? "strike" : dealt(SHOWS, f.seed, "show", f.n),
        kickers,
        heat: heatLevel(f.heat),
        dance: !!f.locks && !f.swap,
        gag,
        arcs: !!f.wayBack,
    };
    return { ...flair, ...f.pin };
}

/** Today's look: the one an old game's steal (no facts stamped) plays. */
export const PLAIN_FLAIR: StealFlair = {
    getaway: "tiptoe", reaction: "bowled", crowd: "gasp", show: "plain", kickers: [], heat: 0, dance: false, gag: null, arcs: false,
};

/** The flair of the newest steal in a log, if it has facts and is about this gift. */
export function flairFromEvents(events: { type: string; steal?: StealFacts }[] | undefined, giftId?: string): StealFlair | null {
    if (!events) return null;
    for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        if (e.type !== "STOLEN" && e.type !== "SWAPPED") continue;
        if (!e.steal || (giftId && e.steal.giftId !== giftId)) return null;
        return stealFlair(e.steal);
    }
    return null;
}
