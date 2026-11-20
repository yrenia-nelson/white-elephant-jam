import type { Gift } from "../shared/protocol";
import { STEALS_PER_GIFT } from "../shared/protocol";
import { displayGiftText } from "../shared/text";

/**
 * How a demo bot plays a turn, like a person at a real party: it has tastes (it likes some gifts more
 * than others), it's more tempted to steal as more gifts are opened (and by gifts others keep
 * fighting over), and it hems and haws first: it looks at a gift or two, mutters about them, then moves.
 */
export type BotThought = { giftId: string | null; line: string };
export type BotDecision =
    | { kind: "steal"; giftId: string; ponder: BotThought[] }
    | { kind: "unwrap"; giftId: string; ponder: BotThought[] }
    | { kind: "keep"; ponder: BotThought[] };

export type BotTurn = {
    botId: string;
    gifts: Gift[];
    /** Gifts this bot may steal now (or, on the final turn, swap for). */
    stealable: Gift[];
    /** Wrapped gifts still on the pile. */
    wrapped: Gift[];
    /** The final turn: swap for an opened gift, or keep your own. */
    final: boolean;
    nameOf: (playerId: string | null) => string;
    random?: () => number;
};

/** How much this bot likes this gift: its own taste (fixed per bot and gift), plus a fought-over bonus. */
export function appeal(botId: string, gift: Gift): number {
    let h = 2166136261;
    for (const c of `${botId}|${gift.id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const taste = (h % 1000) / 1000;
    const foughtOver = (STEALS_PER_GIFT - gift.stealsLeft) * 0.15;
    return taste + foughtOver;
}

const STOP = new Set(["a", "an", "the", "of", "for", "with", "and", "in", "to", "that", "some", "my"]);
/** "A retro vinyl of synthwave holiday covers" -> "retro vinyl". */
export function shortName(description: string): string {
    const words = displayGiftText(description).replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
    while (words.length && STOP.has(words[0].toLowerCase())) words.shift();
    const out: string[] = [];
    for (const w of words) {
        if (out.length >= 3 || out.join(" ").length >= 14) break;
        out.push(w.toLowerCase());
    }
    while (out.length > 1 && STOP.has(out[out.length - 1])) out.pop();
    return out.join(" ") || "that one";
}

const wrappedName = (g: Gift) => {
    const shape = g.wrap?.shape ?? "box";
    const size = g.wrap?.size ?? "shoebox";
    const big = size === "big" || size === "huge" ? "big " : size === "pocket" ? "little " : "";
    return shape === "bag" ? `the ${big}gift bag` : shape === "tube" ? `the ${big}tube` : shape === "flat" ? `the ${big}flat one` : shape === "lumpy" ? `the ${big}lumpy one` : `the ${big}box`;
};

const pick = <T,>(items: T[], random: () => number): T => items[Math.floor(random() * items.length) % items.length];

export function planBotTurn(turn: BotTurn): BotDecision {
    const random = turn.random ?? Math.random;
    const { botId, stealable, wrapped } = turn;
    const liked = [...stealable].sort((a, b) => appeal(botId, b) - appeal(botId, a));
    const best = liked[0];
    const owner = (g: Gift) => turn.nameOf(g.ownerId);

    if (turn.final) {
        const mine = turn.gifts.find(g => g.ownerId === botId);
        const want = best && mine && appeal(botId, best) - appeal(botId, mine) > 0.25;
        if (want) {
            return {
                kind: "steal", giftId: best.id, ponder: [
                    { giftId: mine.id, line: pick(["Hmm. Do I keep this?", "I do like mine…", "Mine's fine. Is it, though?"], random) },
                    { giftId: best.id, line: pick([`But that ${shortName(best.description)}…`, `Ooh, the ${shortName(best.description)}…`], random) },
                    { giftId: best.id, line: pick([`Sorry, ${owner(best)}. Swap!`, `${owner(best)}, let's trade.`], random) },
                ],
            };
        }
        return {
            kind: "keep", ponder: [
                ...(best ? [{ giftId: best.id, line: pick([`The ${shortName(best.description)} is tempting…`, "Hmm, should I swap?"], random) }] : []),
                { giftId: mine?.id ?? null, line: pick(["Nah, I'm keeping mine.", "I'll stick with this one.", "Happy with mine!"], random) },
            ],
        };
    }

    // More tempted as more of the pile is opened, and by gifts it really likes.
    const total = turn.gifts.length || 1;
    const openedFraction = turn.gifts.filter(g => g.isUnwrapped).length / total;
    const steal = !!best && (wrapped.length === 0
        || random() < Math.min(0.85, Math.max(0.1, 0.2 + 0.55 * openedFraction + (appeal(botId, best) - 0.5) * 0.6)));

    if (steal && best) {
        const glance = liked[1] ?? (wrapped.length ? pick(wrapped, random) : undefined);
        return {
            kind: "steal", giftId: best.id, ponder: [
                ...(glance && random() < 0.7 ? [{
                    giftId: glance.id,
                    line: glance.isUnwrapped ? pick([`Hmm, the ${shortName(glance.description)}?`, `${shortName(glance.description)}… maybe?`], random) : pick(["Or a mystery gift?", `What's in ${wrappedName(glance)}…`], random),
                }] : []),
                { giftId: best.id, line: pick([`Ooh, that ${shortName(best.description)}…`, `I really want the ${shortName(best.description)}.`, `That ${shortName(best.description)} though…`, "Should I…?"], random) },
                { giftId: best.id, line: pick([`Sorry, ${owner(best)}!`, `Mine now, ${owner(best)}.`, `Don't hate me, ${owner(best)}…`], random) },
            ],
        };
    }

    const choice = pick(wrapped, random);
    return {
        kind: "unwrap", giftId: choice.id, ponder: [
            ...(best && random() < 0.8 ? [{ giftId: best.id, line: pick([`Hmm, the ${shortName(best.description)}…`, `Tempting, ${owner(best)}…`, "Steal? Hmm…"], random) }] : []),
            ...(!best && wrapped.length > 1 ? [{ giftId: pick(wrapped, random).id, line: pick(["Which one, which one…", "Eeny, meeny…"], random) }] : []),
            { giftId: choice.id, line: pick(["Nah. Mystery gift!", `I'll take ${wrappedName(choice)}.`, `${wrappedName(choice)[0].toUpperCase()}${wrappedName(choice).slice(1)} is calling me.`, "Feeling lucky."], random) },
        ],
    };
}
