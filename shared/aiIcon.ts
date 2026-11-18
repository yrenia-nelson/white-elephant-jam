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

/** v2: tighter rules plus worked examples (none of them reused in the scored test set). Unsure means 🎁. */
export const AI_ICON_SYSTEM_PROMPT_V2 = [
    "You choose the single emoji that will represent a gift in a white elephant gift exchange.",
    "Rules:",
    "1. Show the gift itself: the main object named in the description (usually the last noun: a \"dog bed\" is a bed for a dog).",
    "2. If no emoji exists for that exact object, you may use one people would instantly connect to it, such as what it makes or holds.",
    "3. Never use an emoji of a different object that merely looks similar.",
    "4. If you aren't confident, or the description doesn't name an actual thing (a teaser, a joke, \"it's a surprise\"), answer 🎁. A plain gift box is always better than a wrong picture.",
    "Reply with exactly one emoji and nothing else.",
].join("\n");

/** Worked examples, as earlier turns of the conversation. */
export const AI_ICON_EXAMPLES: Array<[description: string, icon: string]> = [
    ["ukulele", "🎸"],
    ["electric toothbrush", "🪥"],
    ["sourdough starter kit", "🍞"],
    ["hot air balloon ride voucher", "🎈"],
    ["tarot card deck", "🃏"],
    ["you'll love it trust me", "🎁"],
    ["fancy dog bed", "🐕"],
    ["pasta machine", "🍝"],
    ["walkie talkies", "📻"],
    ["dehumidifier", "🎁"],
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

/**
 * Second opinion: models rarely admit they're unsure when picking, but are decent at judging a pick.
 * A "no" turns the suggestion into 🎁 (no suggestion), since a gift box beats a wrong picture.
 */
export const AI_ICON_CHECK_PROMPT = [
    "You check emoji chosen to represent gifts.",
    "Answer yes if someone seeing the emoji would connect it to the gift: the object itself, a close relative, or what it makes, holds or is for.",
    "Answer no if the emoji is a different object that only looks or sounds similar, or has nothing to do with the gift.",
    "Reply with only yes or no.",
].join(" ");

/** Worked checks (none of them in the scored test set). */
const CHECK_EXAMPLES: Array<[description: string, icon: string, verdict: "yes" | "no"]> = [
    ["waffle iron", "🧇", "yes"],
    ["ukulele", "🎸", "yes"],
    ["fancy dog bed", "🐕", "yes"],
    ["car vacuum", "🚗", "no"],
    ["hammock", "🌴", "no"],
    ["space heater", "🧯", "no"],
    ["pasta machine", "🍝", "yes"],
];

const checkMessage = (description: string, icon: string) => `Gift: ${description.trim().slice(0, 200)}\nEmoji: ${icon}`;

export function aiIconCheckMessages(description: string, icon: string): AiIconMessage[] {
    return [
        { role: "system", content: AI_ICON_CHECK_PROMPT },
        ...CHECK_EXAMPLES.flatMap(([d, e, v]): AiIconMessage[] => [
            { role: "user", content: checkMessage(d, e) },
            { role: "assistant", content: v },
        ]),
        { role: "user", content: checkMessage(description, icon) },
    ];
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
