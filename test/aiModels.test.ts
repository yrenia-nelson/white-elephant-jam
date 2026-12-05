import { describe, expect, it } from 'vitest';
import { AI_MODELS, askModels, replyText, suggestIconsWithAi, suggestWrapWithAi } from '../worker/iconSuggest';

/** A stand-in for the Workers AI binding: each model answers (or throws) as told, and every ask is logged. */
function fakeAi(answers: Record<string, string | Error>) {
    const asked: Array<{ model: string; input: Record<string, unknown> }> = [];
    const ai = {
        run: async (model: string, input: Record<string, unknown>) => {
            asked.push({ model, input });
            const a = answers[model];
            if (a instanceof Error) throw a;
            // Some models answer in OpenAI's chat format, the rest in Workers AI's.
            return model.includes('deepseek') ? { choices: [{ message: { content: a ?? '' } }] } : { response: a ?? '' };
        },
    } as unknown as Ai;
    return { ai, asked };
}
const budget = (n = Infinity) => { let left = n; return async () => left-- > 0; };
const [first, second, third] = AI_MODELS;

describe('asking the AI models in turn', () => {
    it('takes the best model\'s answer, with its thinking turned off', async () => {
        const { ai, asked } = fakeAi({ [first]: '🦆 🛁' });
        expect(await suggestIconsWithAi({ AI: ai }, 'a squeaky rubber duck army', budget())).toEqual(['🦆', '🛁']);
        expect(asked.map(a => a.model)).toEqual([first]);
        expect(asked[0].input.chat_template_kwargs).toEqual({ enable_thinking: false });
    });

    it('falls back to the next model when one is rate-limited or retired', async () => {
        const { ai, asked } = fakeAi({ [first]: new Error('3021: rate limiting'), [second]: new Error('5028: deprecated'), [third]: 'shoebox box heavy thud' });
        expect(await suggestWrapWithAi({ AI: ai }, 'a cast iron waffle iron', budget())).toMatchObject({ size: 'shoebox', shape: 'box', weight: 'heavy', sound: 'thud' });
        expect(asked.map(a => a.model)).toEqual([first, second, third]);
        expect(asked[2].input.chat_template_kwargs).toBeUndefined();
    });

    it('falls back when an answer can\'t be read', async () => {
        const { ai, asked } = fakeAi({ [first]: 'I think it is probably a box', [second]: 'pocket flat light rustle' });
        expect(await suggestWrapWithAi({ AI: ai }, 'a sticker sheet', budget())).toMatchObject({ size: 'pocket', shape: 'flat' });
        expect(asked.map(a => a.model)).toEqual([first, second]);
    });

    it('nothing when every model fails', async () => {
        const { ai } = fakeAi({ [first]: new Error('x'), [second]: '', [third]: 'no idea' });
        expect(await suggestIconsWithAi({ AI: ai }, 'a thing nobody can draw', budget())).toEqual([]);
    });

    it('each ask takes from the daily budget, and an empty budget stops the chain', async () => {
        const { ai, asked } = fakeAi({ [first]: new Error('x'), [second]: '🎁' });
        expect(await suggestIconsWithAi({ AI: ai }, 'a gift that tests budgets', budget(1))).toEqual([]);
        expect(asked).toHaveLength(1);
    });

    it('reads both reply shapes', () => {
        expect(replyText({ response: 'a' })).toBe('a');
        expect(replyText({ choices: [{ message: { content: 'b' } }] })).toBe('b');
        expect(replyText(null)).toBe('');
        expect(askModels).toBeTypeOf('function');
    });
});
