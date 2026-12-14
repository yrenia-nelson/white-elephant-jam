import type { Gift } from "../shared/protocol";
import { knownShape, type WrapShape } from "../shared/wrap";
import { PITCHES, STEALS_PER_GIFT } from "../shared/protocol";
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
    /**
     * Boomerang mode's way back (with `final`): everyone's last move, Swap ⇄ or Keep. Every gift is open,
     * so it's a market: a bot trades for a gift it likes a little more, not only for one it loves.
     */
    wayBack?: boolean;
    nameOf: (playerId: string | null) => string;
    random?: () => number;
    /** The game's steal limit (gifts taken this many times are locked). */
    stealsPerGift?: number;
};

/** How much this bot likes this gift: its own taste (fixed per bot and gift), plus a fought-over bonus. */
export function appeal(botId: string, gift: Gift, stealsPerGift: number = STEALS_PER_GIFT): number {
    let h = 2166136261;
    for (const c of `${botId}|${gift.id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const taste = (h % 1000) / 1000;
    const foughtOver = (stealsPerGift - gift.stealsLeft) * 0.15;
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
    const shape = knownShape(g.wrap?.shape);
    const size = g.wrap?.size ?? "shoebox";
    const big = size === "big" || size === "huge" ? "big " : size === "pocket" ? "little " : "";
    const name: Record<WrapShape, string> = {
        bag: "gift bag", tube: "tube", flat: "flat one", lumpy: "lumpy one", sack: "paper sack", longbox: "long box", tallbox: "tall box", round: "round one", card: "envelope", poster: "poster tube", box: "box",
    };
    return `the ${big}${name[knownShape(shape)]}`;
};

const pick = <T,>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length) % items.length];

/** Roll once for the whole table, even at a party of sixty. Only offer a low-rated gift. */
export function planBotPing(gifts: Gift[], limit: number, random: () => number) {
    if (random() >= 0.25) return null;
    const offers = gifts.filter(g => g.ownerId && g.isUnwrapped && g.stealsLeft > 0 && appeal(g.ownerId, g, limit) < 0.35);
    if (!offers.length) return null;
    const gift = pick(offers, random);
    return { playerId: gift.ownerId!, giftId: gift.id, pitch: pick(PITCHES, random).id };
}

/** Use the latest pitch at speaking time. The bot has already made its choice. */
export function botThoughtLine(thought: BotThought, seller: string | undefined, last: boolean) {
    return seller && !last ? `${seller} really wants rid of that…` : thought.line;
}

/**
 * What a bot mutters, one list per beat. Short on purpose: they show in a little speech bubble.
 * A gift name is already shortened; who is the other player's name.
 */
export const botLines = {
    finalOwn: [
        "Hmm. Do I keep this?",
        "I do like mine…",
        "Mine's fine. Is it, though?",
        "It's grown on me. Still…",
        "I could be happy. Could.",
        "Should I risk it?",
    ],
    finalEye: (gift: string) => [
        `But that ${gift}…`,
        `Ooh, the ${gift}…`,
        `That ${gift} is better.`,
        `I want the ${gift}.`,
    ],
    finalSwap: (who: string) => [
        `Sorry, ${who}. Swap!`,
        `${who}, let's trade.`,
        `Fair trade, ${who}.`,
        `Swap time, ${who}.`,
    ],
    finalTempt: (gift: string) => [
        `The ${gift} is tempting…`,
        "Hmm, should I swap?",
        `Nice ${gift}. Not enough.`,
        "Close. Not close enough.",
    ],
    /** Boomerang mode's way back: a look round the market first. */
    wayBackOwn: [
        "The way back. Let's shop…",
        "Everything's open now…",
        "Market's open. Hmm.",
        "Now I can see it all…",
    ],
    finalKeep: [
        "Nah, I'm keeping mine.",
        "I'll stick with this one.",
        "Happy with mine!",
        "Nope. This one's mine.",
        "Keeping it. Obviously.",
        "Mine's a keeper.",
    ],
    glanceOpen: (gift: string) => [
        `Hmm, the ${gift}?`,
        `${gift}… maybe?`,
        `The ${gift} is cute.`,
        `Not the ${gift}.`,
    ],
    glanceWrapped: (box: string) => [
        "Or a mystery gift?",
        `What's in ${box}…`,
        "Maybe something wrapped?",
        `Could be anything in ${box}.`,
        "Let me feel this one…",
        `Hmm. ${box.charAt(0).toUpperCase()}${box.slice(1)}…`,
        "What about this one?",
    ],
    eyeSteal: (gift: string) => [
        `Ooh, that ${gift}…`,
        `I really want the ${gift}.`,
        `That ${gift} though…`,
        "Should I…?",
        `The ${gift}. Yes.`,
        `Can't stop looking at the ${gift}.`,
        `That ${gift} is coming with me.`,
        "Okay. I know what I want.",
    ],
    stealSorry: (who: string) => [
        `Sorry, ${who}!`,
        `Mine now, ${who}.`,
        `Don't hate me, ${who}…`,
        `Thanks, ${who}!`,
        `${who}, I'll take that.`,
        `No hard feelings, ${who}.`,
    ],
    consider: (gift: string, who: string) => [
        `Hmm, the ${gift}…`,
        `Tempting, ${who}…`,
        "Steal? Hmm…",
        `The ${gift} can wait.`,
        `Not today, ${who}.`,
        "I'll be good. For now.",
    ],
    whichWrapped: [
        "Which one, which one…",
        "Eeny, meeny…",
        "So many boxes…",
        "Decisions, decisions…",
    ],
    takeWrapped: (box: string) => {
        const Box = `${box.charAt(0).toUpperCase()}${box.slice(1)}`;
        return [
            "Nah. Mystery gift!",
            `I'll take ${box}.`,
            `${Box} is calling me.`,
            "Feeling lucky.",
            "This one. I can feel it.",
            `Let's open ${box}.`,
            "No peeking. Just ripping.",
            "My kind of mystery.",
        ];
    },
};

/** On boomerang mode's way back, a bot swaps for a gift it likes at least this much more than its own. */
export const WAY_BACK_SWAP_MARGIN = 0.05;

export function planBotTurn(turn: BotTurn): BotDecision {
    const random = turn.random ?? Math.random;
    const { botId, stealable, wrapped } = turn;
    const limit = turn.stealsPerGift ?? STEALS_PER_GIFT;
    const liked = [...stealable].sort((a, b) => appeal(botId, b, limit) - appeal(botId, a, limit));
    const best = liked[0];
    const owner = (g: Gift) => turn.nameOf(g.ownerId);

    if (turn.final) {
        const mine = turn.gifts.find(g => g.ownerId === botId);
        // The last word is a big call (it ends the game); on the way back it's one trade among many.
        const margin = turn.wayBack ? WAY_BACK_SWAP_MARGIN : 0.25;
        const want = best && mine && appeal(botId, best, limit) - appeal(botId, mine, limit) > margin;
        if (want) {
            return {
                kind: "steal", giftId: best.id, ponder: [
                    { giftId: mine.id, line: pick(turn.wayBack ? botLines.wayBackOwn : botLines.finalOwn, random) },
                    { giftId: best.id, line: pick(botLines.finalEye(shortName(best.description)), random) },
                    { giftId: best.id, line: pick(botLines.finalSwap(owner(best)), random) },
                ],
            };
        }
        return {
            kind: "keep", ponder: [
                ...(best ? [{ giftId: best.id, line: pick(botLines.finalTempt(shortName(best.description)), random) }] : []),
                { giftId: mine?.id ?? null, line: pick(botLines.finalKeep, random) },
            ],
        };
    }

    // A bot doesn't open the gift it brought (people may: it's allowed, just odd). If that's the only one
    // left wrapped, it steals instead when it can, and opens its own only when there's nothing else to do.
    const notMine = wrapped.filter(g => g.submittedById !== botId);
    const openable = notMine.length ? notMine : wrapped;

    // More tempted as more of the pile is opened, and by gifts it really likes.
    const total = turn.gifts.length || 1;
    const openedFraction = turn.gifts.filter(g => g.isUnwrapped).length / total;
    const steal = !!best && (notMine.length === 0
        || random() < Math.min(0.85, Math.max(0.1, 0.2 + 0.55 * openedFraction + (appeal(botId, best, limit) - 0.5) * 0.6)));

    // Picky: before deciding, it looks over two or three gifts (wrapped ones it may pick up and shake,
    // opened ones it's tempted by), then makes up its mind.
    const used = new Set<string>();
    const fresh = (lines: string[]) => {
        const left = lines.filter(l => !used.has(l));
        const line = pick(left.length ? left : lines, random);
        used.add(line);
        return line;
    };
    const browse = (skip: string): BotThought[] => {
        const pool = [...openable, ...liked.slice(0, 3)].filter((g, i, all) => g.id !== skip && all.findIndex(x => x.id === g.id) === i);
        const looks: Gift[] = [];
        for (let n = 2 + (random() < 0.5 ? 1 : 0); n > 0 && pool.length; n--) looks.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
        return looks.map(g => ({
            giftId: g.id,
            line: g.isUnwrapped ? fresh(botLines.glanceOpen(shortName(g.description))) : fresh(botLines.glanceWrapped(wrappedName(g))),
        }));
    };

    if (steal && best) {
        return {
            kind: "steal", giftId: best.id, ponder: [
                ...browse(best.id),
                { giftId: best.id, line: pick(botLines.eyeSteal(shortName(best.description)), random) },
                { giftId: best.id, line: pick(botLines.stealSorry(owner(best)), random) },
            ],
        };
    }

    const choice = pick(openable, random);
    return {
        kind: "unwrap", giftId: choice.id, ponder: [
            ...browse(choice.id),
            ...(best && random() < 0.6 ? [{ giftId: best.id, line: pick(botLines.consider(shortName(best.description), owner(best)), random) }] : []),
            ...(!best && openable.length > 1 && random() < 0.5 ? [{ giftId: choice.id, line: pick(botLines.whichWrapped, random) }] : []),
            { giftId: choice.id, line: pick(botLines.takeWrapped(wrappedName(choice)), random) },
        ],
    };
}
