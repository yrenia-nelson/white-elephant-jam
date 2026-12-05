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
 * The models we ask, best first; each falls back to the next when it errors (rate-limited, retired,
 * unavailable) or gives an answer we can't read. Compared on 38 gifts with these prompts (2026-12-05):
 * DeepSeek V4.1 Flash got every icon and 30 of 37 wraps fully right (~1 s); Gemma SEA-LION v4 27B every
 * icon and 24 wraps (~0.25 s); Llama 3.3 70B 32 icons and 24 wraps (~0.5 s). All cost about the same,
 * a fraction of a cent per lookup. Llama 3.3 last: it has been on Workers AI longest.
 */
export const AI_MODELS = [
    "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
    "@cf/aisingapore/gemma-sea-lion-v4-27b-it",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
] as const;

/** Models that think before answering unless told not to (the answer is a few words: no room for it). */
const THINKS = ["deepseek"];

const RECORDED = recorded as Record<string, string>;

type Messages = ReturnType<typeof aiIconMessages>;

/** The reply's text, whichever shape the model answers in (Workers AI's, or OpenAI's chat format). */
export function replyText(out: unknown): string {
    const o = out as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> } | null;
    if (typeof o?.response === "string") return o.response;
    const c = o?.choices?.[0]?.message?.content;
    return typeof c === "string" ? c : "";
}

/**
 * Asks each model in turn until one gives an answer `parse` accepts. Each ask takes from the daily AI
 * budget (an answer we couldn't read still cost something); null when none answered or the budget's spent.
 */
export async function askModels<T>(
    ai: Ai,
    messages: Messages,
    maxTokens: number,
    parse: (reply: string) => T | null,
    takeBudget: () => Promise<boolean>,
    models: readonly string[] = AI_MODELS,
): Promise<T | null> {
    for (const model of models) {
        if (!(await takeBudget())) return null;
        try {
            const input: Record<string, unknown> = {
                messages,
                max_tokens: maxTokens,
                // The same description should always get the same answer.
                temperature: 0,
            };
            if (THINKS.some(t => model.includes(t))) input.chat_template_kwargs = { enable_thinking: false };
            const out = await (ai as unknown as { run: (m: string, i: unknown) => Promise<unknown> }).run(model, input);
            const answer = parse(replyText(out));
            if (answer !== null) return answer;
        } catch (e) {
            // Rate-limited, retired or unavailable (or off Cloudflare, with no login): try the next one.
            console.warn(`AI model ${model} unavailable:`, (e as Error)?.message);
        }
    }
    return null;
}

/** Best first, then alternatives; [] when there's nothing to suggest. */
export async function suggestIconsWithAi(env: { AI?: Ai }, description: string, takeBudget: () => Promise<boolean>): Promise<string[]> {
    const key = aiIconKey(description);
    if (!key) return [];
    if (RECORDED[key]) return [RECORDED[key]];
    if (!env.AI) return [];
    const icons = await askModels(env.AI, aiIconMessages(description), 32, reply => {
        const parsed = parseAiIcons(reply);
        return parsed.length ? parsed : null;
    }, takeBudget);
    return icons ?? [];
}

/** The model's guess at how the gift looks and feels wrapped; null when there's no answer. */
export async function suggestWrapWithAi(env: { AI?: Ai }, description: string, takeBudget: () => Promise<boolean>): Promise<Wrap | null> {
    if (!aiIconKey(description) || !env.AI) return null;
    return askModels(env.AI, aiWrapMessages(description), 16, parseAiWrap, takeBudget);
}
