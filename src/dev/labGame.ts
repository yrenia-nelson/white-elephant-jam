/**
 * The dev room's sandbox game: a made-up game in progress at any table size, and the moves the room's
 * buttons make on it (open gifts, steal one), as plain functions over a GameState. The real table
 * (TableView) watches it change as it would a game's, so it acts each move out the same way.
 */
import type { Gift, GameState, Player } from '../../shared/protocol';
import type { WrapShape, WrapSize } from '../../shared/wrap';
import type { StealFacts, StealFlair } from '../../shared/stealFlair';

export const LAB_NAMES = [
    'Ann', 'Bea', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lou',
    'Max', 'Ned', 'Oda', 'Pip', 'Quin', 'Rae', 'Sol', 'Tess', 'Uma', 'Vic', 'Wes', 'Zed',
];
/** A log line for a move (the table's feed shows the newest few). */
const event = (g: GameState, type: 'UNWRAPPED' | 'STOLEN', actorId: string, message: string): GameState['events'][number] =>
    ({ id: `e${g.events.length}`, timestamp: Date.now(), type, actorId, message });
const nameOf = (g: GameState, id: string) => g.players.find(p => p.id === id)?.name ?? id;

const WRAPS: [WrapSize, WrapShape][] = [
    ['shoebox', 'box'], ['big', 'box'], ['pocket', 'bag'], ['shoebox', 'tube'], ['huge', 'lumpy'], ['big', 'flat'],
    ['pocket', 'box'], ['shoebox', 'sack'], ['big', 'longbox'], ['shoebox', 'round'], ['pocket', 'card'], ['big', 'tallbox'],
];
const INSIDE: [string, string][] = [
    ['A yodeling pickle', '🥒'], ['Fuzzy socks', '🧦'], ['A tiny cactus', '🌵'], ['Rubber duck', '🦆'], ['Hot sauce', '🌶️'],
    ['A disco ball', '🪩'], ['Board game', '🎲'], ['Coffee mug', '☕'], ['Scented candle', '🕯️'], ['Puzzle', '🧩'],
    ['A ukulele', '🪕'], ['Bath bombs', '🛁'], ['Garden gnome', '🧙'], ['Fondue set', '🫕'], ['Lava lamp', '💡'],
    ['A cookbook', '📖'], ['Slippers', '🥿'], ['A kazoo', '🎺'], ['Snow globe', '🔮'], ['Sushi kit', '🍣'],
    ['Dinosaur toy', '🦖'], ['A teapot', '🫖'], ['Bubble wrap', '🫧'], ['A trophy', '🏆'],
];

export const LAB_STEALS_PER_GIFT = 3;
export const labPlayerId = (i: number) => `p${i}`;

/**
 * A game of `n` people a while in: `opened` gifts opened (held by the people furthest round from you,
 * so you start empty-handed), the rest still on the pile. You are p0 (unless you're watching).
 */
export function labGame(n: number, opened: number): GameState {
    const players: Player[] = Array.from({ length: n }, (_, i) => ({ id: labPlayerId(i), name: LAB_NAMES[i % LAB_NAMES.length], hasGift: true, ready: true }));
    const gifts: Gift[] = players.map((_, i) => ({
        id: `g${i}`, description: '', submittedById: null, ownerId: null, isUnwrapped: false, stealsLeft: LAB_STEALS_PER_GIFT,
        wrap: { size: WRAPS[i % WRAPS.length][0], shape: WRAPS[i % WRAPS.length][1] },
    }));
    let g: GameState = {
        players, gifts, events: [], status: 'PLAYING', stealsPerGift: LAB_STEALS_PER_GIFT,
        turnOrder: players.map(p => p.id), activePlayerId: players[Math.min(1, n - 1)].id, currentPlayerIndex: 1,
        connectedPlayerIds: players.map(p => p.id),
    } as GameState;
    for (let k = 0; k < Math.min(opened, n); k++) g = openGift(g, labPlayerId(n - 1 - k));
    return g;
}

/** `holder` opens the next gift on the pile (nothing happens if the pile is empty). */
export function openGift(g: GameState, holder: string): GameState {
    const i = g.gifts.findIndex(x => !x.isUnwrapped && !x.ownerId);
    if (i < 0) return g;
    const [description, icon] = INSIDE[i % INSIDE.length];
    const gifts = g.gifts.map((x, j) => (j === i ? { ...x, isUnwrapped: true, ownerId: holder, description, icon } : x));
    return { ...g, gifts, activePlayerId: holder, events: [...g.events, event(g, 'UNWRAPPED', holder, `${nameOf(g, holder)} opened ${description}`)] };
}

/** Opens `count` more gifts, for whoever has none yet (furthest round from you first). */
export function openMore(g: GameState, count: number): GameState {
    for (let k = 0; k < count; k++) {
        const holder = [...g.turnOrder].reverse().find(id => !g.gifts.some(x => x.ownerId === id));
        if (!holder) break;
        g = openGift(g, holder);
    }
    return g;
}

export const giftOf = (g: GameState, playerId: string) => g.gifts.find(x => x.ownerId === playerId && x.isUnwrapped);

/** The gift `thief` takes from `victim` (both must be at the table; the victim must hold one). */
export function steal(g: GameState, thief: string, victim: string, pin?: Partial<StealFlair>): { game: GameState; giftId: string } | null {
    const loot = giftOf(g, victim);
    if (!loot || thief === victim || giftOf(g, thief)) return null;
    const left = Math.max(0, loot.stealsLeft - 1);
    const gifts = g.gifts.map(x => (x.id === loot.id ? { ...x, ownerId: thief, stealsLeft: left } : x));
    // Its facts, as the server stamps them (its look is dealt from them, or pinned from the panel).
    const facts: StealFacts = {
        giftId: loot.id, fromId: victim, n: g.events.filter(e => e.type === 'STOLEN').length, seed: 7,
        heat: (g.stealsPerGift ?? LAB_STEALS_PER_GIFT) - left, ...(left <= 0 ? { locks: true as const } : {}),
        ...(loot.wrap?.size ? { size: loot.wrap.size } : {}), ...(pin ? { pin } : {}),
    };
    return {
        game: { ...g, gifts, activePlayerId: victim, lastSteal: undefined, events: [...g.events, { ...event(g, 'STOLEN', thief, `${nameOf(g, thief)} stole ${loot.description} from ${nameOf(g, victim)}`), steal: facts }] },
        giftId: loot.id,
    };
}

/** Puts `playerId`'s opened gift back on the pile, wrapped (so they can steal). */
export function rewrap(g: GameState, playerId: string): GameState {
    return { ...g, gifts: g.gifts.map(x => (x.ownerId === playerId ? { ...x, ownerId: null, isUnwrapped: false, description: '', icon: undefined } : x)) };
}

export type LabSteal = 'fromMe' | 'toMe' | 'others';

/**
 * Who steals from whom for a button: from you, by you, or between two others. A seeded pick (`seed`)
 * so a replay picks the same people. Returns the steps to get there: a gift opened first for a victim
 * with none, and the thief's own gift put back (so they're free to steal).
 */
export function planSteal(g: GameState, kind: LabSteal, me: string | null, seed: number): { thief: string; victim: string } | null {
    const ids = g.turnOrder;
    const others = ids.filter(id => id !== me);
    if (others.length < 2) return null;
    const pick = (list: string[], salt: number) => list[Math.abs(Math.floor(seed * 7919 + salt * 104729)) % list.length];
    if (kind === 'fromMe' && me) {
        const thieves = others.filter(id => !giftOf(g, id));
        return { thief: pick(thieves.length ? thieves : others, 1), victim: me };
    }
    if (kind === 'toMe' && me) {
        const victims = others.filter(id => giftOf(g, id));
        return { thief: me, victim: pick(victims.length ? victims : others, 2) };
    }
    const victims = others.filter(id => giftOf(g, id));
    const victim = pick(victims.length ? victims : others, 3);
    const rest = others.filter(id => id !== victim);
    const free = rest.filter(id => !giftOf(g, id));
    return { thief: pick(free.length ? free : rest, 4), victim };
}
