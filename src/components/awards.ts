import { stealsPerGiftOf, type GameState } from '../../shared/protocol';
import { displayGiftText } from '../../shared/text';
import { giftEmoji } from './giftLook';

export type Award = { key: string; emoji: string; title: string; who: string; detail: string };

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** Everyone tied for the top count (none when the top is 0). */
function leaders(counts: Record<string, number>): { ids: string[]; n: number } {
    let n = 0;
    for (const v of Object.values(counts)) n = Math.max(n, v);
    return { ids: n > 0 ? Object.keys(counts).filter(id => counts[id] === n) : [], n };
}

const joinNames = (names: string[]) =>
    names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** Little prizes for how the game went: the gift everyone fought over, the busiest thief, the most robbed. */
export function endAwards(state: GameState, playerId: string | null): { awards: Award[]; summary: string } {
    const stats = state.endStats;
    const nameOf = (id: string) => (id === playerId ? 'You' : state.players.find(p => p.id === id)?.name ?? 'A player');
    const awards: Award[] = [];

    const limit = stealsPerGiftOf(state);
    const giftSteals = Object.fromEntries(state.gifts.filter(g => g.isUnwrapped).map(g => [g.id, limit - g.stealsLeft]));
    const hot = leaders(giftSteals);
    if (hot.n > 0) {
        const gifts = hot.ids.map(id => state.gifts.find(g => g.id === id)!);
        awards.push({
            key: 'gift',
            emoji: gifts.length === 1 ? giftEmoji(gifts[0]) : '🔥',
            title: 'Most fought over',
            who: joinNames(gifts.map(g => displayGiftText(g.description))),
            detail: `Changed hands ${times(hot.n)}`,
        });
    }
    if (stats) {
        const thief = leaders(stats.steals);
        if (thief.n > 0) awards.push({ key: 'thief', emoji: '🦝', title: 'Sneakiest hands', who: joinNames(thief.ids.map(nameOf)), detail: `Stole ${thief.n === 1 ? 'a gift' : `${thief.n} gifts`}${thief.ids.length > 1 ? ' each' : ''}` });
        const seller = leaders(stats.sold ?? {});
        if (seller.n > 0) awards.push({
            key: 'seller', emoji: '📣', title: 'Best salesperson', who: joinNames(seller.ids.map(nameOf)),
            detail: `Talked ${seller.n === 1 ? 'a gift' : `${seller.n} gifts`} off their hands`,
        });
        const robbed = leaders(stats.robbed);
        if (robbed.n > 0) awards.push({ key: 'robbed', emoji: '🥲', title: 'Most robbed', who: joinNames(robbed.ids.map(nameOf)), detail: `Lost a gift ${times(robbed.n)}` });
    }

    // A host who only hosted brought no gift and took no turn: they aren't counted as a player.
    const playing = state.players.filter(p => !p.hostOnly).length;
    const parts = [`${playing} players`];
    if (stats?.startedAt && stats.endedAt && stats.endedAt >= stats.startedAt) {
        const min = Math.round((stats.endedAt - stats.startedAt) / 60_000);
        parts.push(min < 1 ? 'under a minute' : `${min} min`);
    }
    if (stats) {
        // Every steal robs someone once; `steals` leaves out the ones picked for an away player.
        const total = Object.values(stats.robbed).reduce((a, b) => a + b, 0);
        parts.push(total === 0 ? 'no steals' : `${total} steal${total === 1 ? '' : 's'}`);
    }
    return { awards, summary: parts.join(' · ') };
}
