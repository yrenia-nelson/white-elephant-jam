import { UNWRAP_REVEAL_MS } from '../../shared/protocol';
import { guessGiftIcon } from '../../shared/giftIcons';
import type { WrapSize } from '../../shared/wrap';

/** How big each wrapping size is drawn, relative to a big box. */
export const SIZE_SCALE: Record<WrapSize, number> = { pocket: 0.55, shoebox: 0.78, big: 1, huge: 1.18 };
import { displayGiftText } from '../../shared/text';

/**
 * The unwrap reveal's stages, in ms from its start: the gift rises into the light, the ribbon comes
 * off, the paper parts, the lid strains, and it opens. The picture and the sound both run off these.
 */
export const REVEAL_STAGES = { untie: 1100, paper: 2000, lid: 3000, open: 4300 } as const;
/** When what's inside shows. */
export const REVEAL_POP_MS = REVEAL_STAGES.open;
/** How long the reveal stays up before getting out of the way. */
export const REVEAL_TOTAL_MS = UNWRAP_REVEAL_MS;

/** Wrapping papers: background, pattern and ribbon colors. */
const PAPERS = [
    { bg: '#ef3348', fg: '#ffc9d0', ribbon: '#ffd23f' },
    { bg: '#2fb35a', fg: '#b8f0c8', ribbon: '#ef3348' },
    { bg: '#2f86e0', fg: '#b9dcff', ribbon: '#fff6e8' },
    { bg: '#ffc233', fg: '#fff1c9', ribbon: '#e0263a' },
    { bg: '#9b5de5', fg: '#e4ccff', ribbon: '#ffd23f' },
    { bg: '#16b5b0', fg: '#b8f3ef', ribbon: '#ff7aa2' },
    { bg: '#f4f1ea', fg: '#ef3348', ribbon: '#2fb35a' },
    { bg: '#ff7aa2', fg: '#ffe0ea', ribbon: '#2f86e0' },
    { bg: '#2b2b2b', fg: '#ffc233', ribbon: '#ffc233' },
    { bg: '#ff7a2f', fg: '#ffd7b0', ribbon: '#2fb35a' },
] as const;

export type PatternKind = 'stripes' | 'dots' | 'stars' | 'zigzag' | 'plaid' | 'confetti';
const PATTERNS: PatternKind[] = ['stripes', 'dots', 'stars', 'zigzag', 'plaid', 'confetti'];

export const PAPER_COUNT = PAPERS.length;
/** Small per-gift variations (box proportions, how lumpy a lumpy one is), so two "shoebox" gifts differ. */
const VARIANTS = 4;

/** Mixes two #rrggbb colors (t = 0: a, 1: b). */
const mix = (a: string, b: string, t: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const KRAFT = '#b98a5a', WHITE_SACK = '#efe9dc';
/**
 * Paper sacks come in bright colors (each paper's color, just a touch toward kraft so it still reads
 * as a paper bag), with plain brown kraft and white now and then. The accent is the sticker, stamp
 * or doodle on the front, in the paper's ribbon color so it stands out.
 */
const colored = (i: number) => ({ bg: mix(PAPERS[i].bg, KRAFT, 0.12), accent: PAPERS[i].ribbon });
export const SACKS: ReadonlyArray<{ bg: string; accent: string }> = [
    colored(0), colored(1), { bg: KRAFT, accent: '#d42426' }, colored(2), colored(3), colored(5),
    { bg: WHITE_SACK, accent: '#165b33' }, colored(4), colored(7), colored(9), { bg: KRAFT, accent: '#1d4e89' }, colored(6),
];
export const SACK_CLOSURES = ['staple', 'tape', 'clip'] as const;
export const SACK_MARKS = ['sticker', 'stamp', 'doodle'] as const;

export type GiftLook = {
    paper: (typeof PAPERS)[number];
    pattern: PatternKind;
    variant: number;
    /** If it's wrapped in a paper sack: its color, how it's closed and what's drawn on it. */
    sack: { bg: string; accent: string; closure: (typeof SACK_CLOSURES)[number]; mark: (typeof SACK_MARKS)[number] };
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
        variant: (i * 3 + Math.floor(i / PAPERS.length)) % VARIANTS,
        sack: {
            ...SACKS[(i * 7) % SACKS.length],
            closure: SACK_CLOSURES[i % SACK_CLOSURES.length],
            mark: SACK_MARKS[(i + Math.floor(i / SACK_CLOSURES.length)) % SACK_MARKS.length],
        },
    };
}

/**
 * Each gift's position for `giftLookAt`, so the look says nothing about who brought it and stays put.
 * In the lobby, from its random ID (sorted): gifts come and go in the order people join. Once play
 * starts, its place in the pile: the server shuffles the pile then, and a late arrival's gift only
 * ever goes on the end, so nobody else's gift changes its paper (sorted IDs would shift every gift
 * after the newcomer's) and every gift still gets a different paper up to 10.
 */
export function giftLookIndex(giftIds: string[], inPlay = false): Map<string, number> {
    return new Map((inPlay ? giftIds : [...giftIds].sort()).map((id, i) => [id, i]));
}

/** The icon to show for an opened gift: the giver's pick, or our guess from the description. */
export function giftEmoji(gift: { description: string; icon?: string }): string {
    return gift.icon || guessGiftIcon(displayGiftText(gift.description));
}
