/**
 * Search over every emoji (about 1,900), by name and keywords. The data (~90 KB gzipped) is only
 * downloaded the first time someone opens the icon picker.
 */
export type EmojiEntry = { emoji: string; label: string; words: string };

let cache: Promise<EmojiEntry[]> | null = null;

export function loadEmojiIndex(): Promise<EmojiEntry[]> {
    cache ??= import('emojibase-data/en/compact.json').then(mod => {
        const data = (mod.default ?? mod) as Array<{ unicode: string; label: string; tags?: string[]; group?: number }>;
        return data
            // Skip skin-tone swatches (group 2) and lone letters for flags (no group).
            .filter(d => d.group !== undefined && d.group !== 2)
            .map(d => ({ emoji: d.unicode, label: d.label, words: `${d.label} ${(d.tags ?? []).join(' ')}`.toLowerCase() }));
    });
    return cache;
}

/** Emoji whose name or keywords contain every typed word; names that start with the word come first. */
export function searchEmoji(index: EmojiEntry[], query: string, max = 60): EmojiEntry[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const hits = index.filter(e => words.every(w => e.words.includes(w)));
    const score = (e: EmojiEntry) => (e.label.toLowerCase().startsWith(words[0]) ? 0 : e.label.toLowerCase().includes(words[0]) ? 1 : 2);
    return hits.sort((a, b) => score(a) - score(b)).slice(0, max);
}

const STOP = new Set(['with', 'from', 'that', 'this', 'your', 'have', 'some', 'very', 'pack', 'set', 'kit', 'gift', 'gifts', 'thing', 'stuff', 'mini', 'small', 'large', 'big', 'little', 'used', 'once', 'new', 'nice', 'cool', 'cute', 'fancy', 'best', 'love', 'trust', 'will', 'just', 'like', 'make', 'maker', 'tiny', 'surprise', 'mystery']);

/**
 * Emoji named after a word in the gift's description (for suggestions, never auto-picked). An emoji
 * whose *name* has the word beats one that only lists it as a keyword, and later words (usually the
 * thing itself: "guitar strings", "waffle maker") come first.
 */
export function emojiForDescription(index: EmojiEntry[], description: string, max = 4): string[] {
    const words = (description.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter(w => !STOP.has(w));
    const scored = new Map<string, number>();
    words.forEach((w, pos) => {
        const forms = new Set([w, w.endsWith('s') ? w.slice(0, -1) : w]);
        for (const e of index) {
            const nameWords = e.label.toLowerCase().split(/[\s:,-]+/);
            const inName = nameWords.some(t => forms.has(t));
            const inTags = !inName && e.words.split(' ').some(t => forms.has(t));
            if (!inName && !inTags) continue;
            // Name matches score far above keyword-only ones; shorter names are more on the nose.
            const score = (inName ? 100 : 10) + pos * 5 - nameWords.length;
            scored.set(e.emoji, Math.max(scored.get(e.emoji) ?? -Infinity, score));
        }
    });
    const ranked = [...scored.entries()].sort((a, b) => b[1] - a[1]);
    const strong = ranked.filter(([, sc]) => sc >= 90);
    return (strong.length ? strong : ranked).slice(0, max).map(([emoji]) => emoji);
}

/** True when the text is a single emoji (typed or pasted from a phone's emoji keyboard). */
export function isSingleEmoji(text: string): boolean {
    const t = text.trim();
    if (!t || t.length > 16) return false;
    const segments = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)];
    return segments.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(t);
}
