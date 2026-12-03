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

export const PAPER_COUNT = PAPERS.length;
/** Small per-gift variations (box proportions, how lumpy a lumpy one is), so two "shoebox" gifts differ. */
const VARIANTS = 4;

/** Mixes two #rrggbb colors (t = 0: a, 1: b). */
const mix = (a: string, b: string, t: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const KRAFT = '#b98a5a', WHITE_SACK = '#efe9dc';
/**
 * Paper sacks: mostly brown kraft and white, and every so often colored kraft (a paper's color,
 * toned down toward brown). The accent is the sticker, stamp or doodle on the front.
 */
const colored = (i: number) => ({ bg: mix(PAPERS[i].bg, KRAFT, 0.45), accent: mix(PAPERS[i].ribbon, '#2b2118', 0.15) });
export const SACKS: ReadonlyArray<{ bg: string; accent: string }> = [
    { bg: KRAFT, accent: '#d42426' }, { bg: WHITE_SACK, accent: '#165b33' }, colored(1),
    { bg: KRAFT, accent: '#1d4e89' }, { bg: WHITE_SACK, accent: '#c25e1c' }, colored(0),
    { bg: KRAFT, accent: '#165b33' }, colored(5), { bg: WHITE_SACK, accent: '#d42426' },
    colored(2), { bg: KRAFT, accent: '#6b2d8f' }, colored(3),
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
 * Each gift's position for `giftLookAt`, from its random ID (sorted), so the look stays put all game
 * and says nothing about who brought it.
 */
export function giftLookIndex(giftIds: string[]): Map<string, number> {
    return new Map([...giftIds].sort().map((id, i) => [id, i]));
}

/** The icon to show for an opened gift: the giver's pick, or our guess from the description. */
export function giftEmoji(gift: { description: string; icon?: string }): string {
    return gift.icon || guessGiftIcon(displayGiftText(gift.description));
}
