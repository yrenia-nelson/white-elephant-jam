/**
 * A model's suggestion for a gift icon, used only when our rules and the emoji-name search found
 * nothing. In production this is Workers AI (the `AI` binding). Answers recorded from Claude for the
 * same prompt are checked first: they cost nothing, and they're what local dev and the tests use,
 * since Workers AI needs a Cloudflare login to run off Cloudflare.
 */
import { aiIconKey, aiIconMessages, parseAiIcons } from "../shared/aiIcon";
import { aiWrapMessages, parseAiWrap, type Wrap } from "../shared/wrap";
import recorded from "./aiIconRecorded.json";

/**
 * Compared on 12 tricky descriptions through the real binding: Llama 3.2 3B got ~5 right and 3.1 8B
 * ~8, both ignoring "nothing named -> 🎁"; 3.3 70B got ~10 and follows it (~0.8 s per answer, which is
 * fine for a suggestion asked after typing stops). A fraction of a cent per lookup.
 */
export const ICON_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const RECORDED = recorded as Record<string, string>;

/** Best first, then alternatives; [] when there's nothing to suggest. */
export async function suggestIconsWithAi(env: { AI?: Ai }, description: string, takeBudget: () => Promise<boolean>): Promise<string[]> {
    const key = aiIconKey(description);
    if (!key) return [];
    if (RECORDED[key]) return [RECORDED[key]];
    if (!env.AI || !(await takeBudget())) return [];
    try {
        const result = await env.AI.run(ICON_MODEL, {
            messages: aiIconMessages(description),
            max_tokens: 32,
            // The same description should always get the same suggestions.
            temperature: 0,
        }) as { response?: string };
        return typeof result?.response === "string" ? parseAiIcons(result.response) : [];
    } catch (e) {
        // Off Cloudflare (no login) or the model is unavailable: no suggestion, the picker still works.
        console.warn("Icon suggestion unavailable:", (e as Error)?.message);
        return [];
    }
}

/** The model's guess at how the gift looks and feels wrapped; null when there's no answer. */
export async function suggestWrapWithAi(env: { AI?: Ai }, description: string, takeBudget: () => Promise<boolean>): Promise<Wrap | null> {
    if (!aiIconKey(description) || !env.AI || !(await takeBudget())) return null;
    try {
        const result = await env.AI.run(ICON_MODEL, {
            messages: aiWrapMessages(description),
            max_tokens: 16,
            temperature: 0,
        }) as { response?: string };
        return typeof result?.response === "string" ? parseAiWrap(result.response) : null;
    } catch (e) {
        console.warn("Wrap suggestion unavailable:", (e as Error)?.message);
        return null;
    }
}
