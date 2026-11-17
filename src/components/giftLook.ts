/** When the lid pops in the unwrap reveal (the shake builds suspense before it). */
export const REVEAL_POP_MS = 1000;
/** How long the reveal stays up before getting out of the way. */
export const REVEAL_TOTAL_MS = 3400;

/** Small stable hash, so a gift always gets the same look (from its random ID: no hint who brought it). */
function hash(seed: string): number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** Wrapping papers: background, pattern and ribbon colors. */
const PAPERS = [
    { bg: '#d42426', fg: '#f6c4c5', ribbon: '#f8b229' },
    { bg: '#165b33', fg: '#8fd1a8', ribbon: '#d42426' },
    { bg: '#1d4e89', fg: '#9cc3f5', ribbon: '#f8f1e5' },
    { bg: '#f8b229', fg: '#fff1c9', ribbon: '#b3141b' },
    { bg: '#6b2d8f', fg: '#d8b6f0', ribbon: '#f8b229' },
    { bg: '#0f7c80', fg: '#a6e6e3', ribbon: '#ff7aa2' },
    { bg: '#f4f1ea', fg: '#d42426', ribbon: '#165b33' },
    { bg: '#ff7aa2', fg: '#ffe0ea', ribbon: '#1d4e89' },
    { bg: '#2b2b2b', fg: '#f8b229', ribbon: '#f8b229' },
    { bg: '#c25e1c', fg: '#ffd7b0', ribbon: '#165b33' },
] as const;

export type PatternKind = 'stripes' | 'dots' | 'stars' | 'zigzag' | 'plaid' | 'confetti';
const PATTERNS: PatternKind[] = ['stripes', 'dots', 'stars', 'zigzag', 'plaid', 'confetti'];

/** Box proportions: [x, y, width, height] inside a 100x100 view (lid drawn above). */
const SHAPES = [
    [18, 40, 64, 50],
    [26, 30, 48, 60],
    [10, 50, 80, 40],
    [22, 36, 56, 54],
] as const;

export type GiftLook = {
    paper: (typeof PAPERS)[number];
    pattern: PatternKind;
    shape: (typeof SHAPES)[number];
};

/**
 * The look for the n-th gift in a game. Handing looks out in turn (rather than by chance) means
 * every gift gets a different paper up to 10 gifts, and a different paper + pattern up to 60.
 */
export function giftLookAt(index: number): GiftLook {
    const i = Math.max(0, index);
    return {
        paper: PAPERS[i % PAPERS.length],
        pattern: PATTERNS[(i + Math.floor(i / PAPERS.length)) % PATTERNS.length],
        shape: SHAPES[(i * 3 + Math.floor(i / PAPERS.length)) % SHAPES.length],
    };
}

/**
 * Each gift's position for `giftLookAt`, from its random ID (sorted), so the look stays put all game
 * and says nothing about who brought it.
 */
export function giftLookIndex(giftIds: string[]): Map<string, number> {
    return new Map([...giftIds].sort().map((id, i) => [id, i]));
}

/** Keyword → emoji for opened gifts. First match wins, so more specific words come first. */
const EMOJI_RULES: Array<[RegExp, string]> = [
    [/hot sauce|chili|pepper|salsa|spicy/i, '🌶️'],
    [/candle/i, '🕯️'],
    [/sock/i, '🧦'],
    [/plant|succulent|cactus|seed|flower|garden/i, '🪴'],
    [/mug|cup|coffee|espresso|tea\b|teapot/i, '☕'],
    [/board game|card game|dice|game night/i, '🎲'],
    [/puzzle|jigsaw/i, '🧩'],
    [/video ?game|controller|console/i, '🎮'],
    [/book|novel|journal|notebook/i, '📚'],
    [/blanket|throw|cape|scarf|hoodie|sweater|beanie|hat|glove|mitten/i, '🧣'],
    [/speaker|headphone|earbud|karaoke|microphone|vinyl|record|music/i, '🎧'],
    [/disco|party|fog machine/i, '🪩'],
    [/snow ?globe|snow/i, '❄️'],
    [/wine|champagne|cocktail|shaker|beer|whisk(e)?y/i, '🍷'],
    [/cocoa|chocolate|candy|marshmallow|cookie|snack|treat/i, '🍫'],
    [/cheese/i, '🧀'],
    [/oven|kitchen|cook|bake|spatula|pan\b|knife/i, '🍳'],
    [/toaster|bread/i, '🍞'],
    [/lamp|light|lantern/i, '💡'],
    [/wolf|plush|teddy|stuffed|toy/i, '🧸'],
    [/doorbell|bell/i, '🔔'],
    [/trophy|award/i, '🏆'],
    [/gift card|voucher|cash|money/i, '💳'],
    [/soap|bath|lotion|spa|perfume|cologne/i, '🧴'],
    [/phone|charger|cable|gadget|tech/i, '🔌'],
    [/camera|photo/i, '📷'],
    [/art|paint|sketch|craft/i, '🎨'],
    [/sport|ball|yoga|fitness|gym/i, '🏀'],
    [/pet|dog|cat\b/i, '🐾'],
    [/jar|homemade|jam|honey|pickle/i, '🫙'],
    [/rhinestone|sparkle|glitter|jewel|necklace|ring|bracelet/i, '💎'],
    [/mystery|box|surprise/i, '📦'],
];
const FALLBACK_EMOJI = ['🎁', '✨', '🎉', '🎀', '🌟', '🎊'];

/** A guess at what's inside from the description, or a fun stand-in. */
export function giftEmoji(description: string, seed: string): string {
    for (const [re, emoji] of EMOJI_RULES) if (re.test(description)) return emoji;
    return FALLBACK_EMOJI[hash(seed) % FALLBACK_EMOJI.length];
}
