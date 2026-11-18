/**
 * Asking a model for a gift icon when our rules and the emoji-name search found nothing. The answer is
 * only a suggestion the giver can take or leave, and it must pass `sanitizeGiftIcon` (one emoji).
 */
import { sanitizeGiftIcon } from "./giftIcons";

export const AI_ICON_SYSTEM_PROMPT = [
    "You pick one emoji to stand for a gift in a white elephant gift exchange.",
    "The giver wrote a short, informal description of their gift. Choose the single emoji that best shows what the gift physically is.",
    "Prefer the object itself over a mood or category (a guitar is 🎸, not 🎵).",
    "If the description names no actual thing (\"a surprise\", \"you'll love it\"), answer 🎁.",
    "Reply with exactly one emoji and nothing else: no words, no punctuation, no explanation.",
].join(" ");

export function aiIconUserMessage(description: string): string {
    return `Gift description: ${description.trim().slice(0, 200)}`;
}

/** The first emoji in a model's reply, if it's a valid single emoji (models sometimes add words). */
export function parseAiIcon(reply: string): string | null {
    const first = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(reply.trim())][0]?.segment ?? "";
    const icon = sanitizeGiftIcon(first);
    return icon || null;
}

/** Normalized key for caching and the recorded answers. */
export function aiIconKey(description: string): string {
    return description.trim().toLowerCase().replace(/\s+/g, " ");
}
