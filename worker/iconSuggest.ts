/**
 * A model's suggestion for a gift icon, used only when our rules and the emoji-name search found
 * nothing. In production this is Workers AI (the `AI` binding). Answers recorded from Claude for the
 * same prompt are checked first: they cost nothing, and they're what local dev and the tests use,
 * since Workers AI needs a Cloudflare login to run off Cloudflare.
 */
import { AI_ICON_SYSTEM_PROMPT, aiIconKey, aiIconUserMessage, parseAiIcon } from "../shared/aiIcon";
import recorded from "./aiIconRecorded.json";

/** Small, fast and cheap: picking one emoji doesn't need more. */
export const ICON_MODEL = "@cf/meta/llama-3.2-3b-instruct";

const RECORDED = recorded as Record<string, string>;

export async function suggestIconWithAi(env: { AI?: Ai }, description: string): Promise<string | null> {
    const key = aiIconKey(description);
    if (!key) return null;
    if (RECORDED[key]) return RECORDED[key];
    if (!env.AI) return null;
    try {
        const result = await env.AI.run(ICON_MODEL, {
            messages: [
                { role: "system", content: AI_ICON_SYSTEM_PROMPT },
                { role: "user", content: aiIconUserMessage(description) },
            ],
            max_tokens: 8,
        }) as { response?: string };
        return typeof result?.response === "string" ? parseAiIcon(result.response) : null;
    } catch (e) {
        // Off Cloudflare (no login) or the model is unavailable: no suggestion, the picker still works.
        console.warn("Icon suggestion unavailable:", (e as Error)?.message);
        return null;
    }
}
