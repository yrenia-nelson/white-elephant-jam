/**
 * A model's suggestion for a gift icon, used only when our rules and the emoji-name search found
 * nothing. In production this is Workers AI (the `AI` binding). Answers recorded from Claude for the
 * same prompt are checked first: they cost nothing, and they're what local dev and the tests use,
 * since Workers AI needs a Cloudflare login to run off Cloudflare.
 */
import { aiIconCheckMessages, aiIconKey, aiIconMessages, parseAiIcon } from "../shared/aiIcon";
import { MYSTERY_ICON } from "../shared/giftIcons";
import recorded from "./aiIconRecorded.json";

/**
 * Compared on 12 tricky descriptions through the real binding: Llama 3.2 3B got ~5 right and 3.1 8B
 * ~8, both ignoring "nothing named -> 🎁"; 3.3 70B got ~10 and follows it (~0.8 s per answer, which is
 * fine for a suggestion asked after typing stops). Each lookup is two calls (pick, then check), about
 * 1.2 s, still a fraction of a cent.
 */
export const ICON_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const RECORDED = recorded as Record<string, string>;

export async function suggestIconWithAi(env: { AI?: Ai }, description: string): Promise<string | null> {
    const key = aiIconKey(description);
    if (!key) return null;
    if (RECORDED[key]) return RECORDED[key];
    if (!env.AI) return null;
    try {
        const result = await env.AI.run(ICON_MODEL, {
            messages: aiIconMessages(description),
            max_tokens: 8,
            // The same description should always get the same suggestion.
            temperature: 0,
        }) as { response?: string };
        const icon = typeof result?.response === "string" ? parseAiIcon(result.response) : null;
        if (!icon || icon === MYSTERY_ICON) return icon;
        const check = await env.AI.run(ICON_MODEL, {
            messages: aiIconCheckMessages(description, icon),
            max_tokens: 3,
            temperature: 0,
        }) as { response?: string };
        // Only a clear "no" rejects it: a garbled check shouldn't throw away a good pick.
        return /^\s*no\b/i.test(check?.response ?? "") ? MYSTERY_ICON : icon;
    } catch (e) {
        // Off Cloudflare (no login) or the model is unavailable: no suggestion, the picker still works.
        console.warn("Icon suggestion unavailable:", (e as Error)?.message);
        return null;
    }
}
