/**
 * Asking a model for a gift icon when our rules and the emoji-name search found nothing. The answer is
 * a best-effort default the giver can change, and every emoji must pass `sanitizeGiftIcon`.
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

/** v2: tighter rules plus worked examples. Best first, then a few alternatives for the giver. */
export const AI_ICON_SYSTEM_PROMPT_V2 = [
    "You choose emoji to represent a gift in a white elephant gift exchange.",
    "Rules:",
    "1. Show the gift itself: the main object named in the description (usually the last noun: a \"dog bed\" is a bed for a dog).",
    "2. If no emoji exists for that exact object, use the ones people would most readily connect to it, such as what it makes, holds or is used for.",
    "3. Never use an emoji of a different object that merely looks similar.",
    "4. If the description doesn't name an actual thing (a teaser, a joke, \"it's a surprise\"), answer only 🎁.",
    "Reply with up to 4 emoji, best first, separated by spaces, and nothing else.",
].join("\n");

/** Worked examples, as earlier turns of the conversation. */
export const AI_ICON_EXAMPLES: Array<[description: string, icons: string]> = [
    ["ukulele", "🎸 🎶 🌺"],
    ["electric toothbrush", "🪥 🦷"],
    ["sourdough starter kit", "🍞 🥖 🫙"],
    ["hot air balloon ride voucher", "🎈 🎟️ ☁️"],
    ["tarot card deck", "🃏 🔮 ✨"],
    ["you'll love it trust me", "🎁"],
    ["fancy dog bed", "🐕 🛏️ 🐾"],
    ["pasta machine", "🍝 🍜"],
    ["walkie talkies", "📻 📡"],
];

export type AiIconMessage = { role: "system" | "user" | "assistant"; content: string };

/** The full conversation sent to the model for one description. */
export function aiIconMessages(description: string, version: 1 | 2 = 2): AiIconMessage[] {
    if (version === 1) {
        return [
            { role: "system", content: AI_ICON_SYSTEM_PROMPT },
            { role: "user", content: aiIconUserMessage(description) },
        ];
    }
    return [
        { role: "system", content: AI_ICON_SYSTEM_PROMPT_V2 },
        ...AI_ICON_EXAMPLES.flatMap(([d, icon]): AiIconMessage[] => [
            { role: "user", content: aiIconUserMessage(d) },
            { role: "assistant", content: icon },
        ]),
        { role: "user", content: aiIconUserMessage(description) },
    ];
}

/** The emoji in a model's reply, best first: valid single emoji only, no repeats (models sometimes add words). */
export function parseAiIcons(reply: string, max = 4): string[] {
    const out: string[] = [];
    for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(reply.trim())) {
        const icon = sanitizeGiftIcon(segment);
        // "🍞" and "🍞️" (with the emoji-style marker) are the same picture.
        const bare = (e: string) => e.replace(/\uFE0F/g, "");
        if (icon && !out.some(o => bare(o) === bare(icon))) out.push(icon);
        if (out.length >= max) break;
    }
    return out;
}

/** Normalized key for caching and the recorded answers. */
export function aiIconKey(description: string): string {
    return description.trim().toLowerCase().replace(/\s+/g, " ");
}
