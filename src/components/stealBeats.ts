import type { Kicker } from '../../shared/stealFlair';
import type { GameEventType } from '../../shared/protocol';

/**
 * The steal reveal's beats, in ms from when it starts: the burglar creeps up to the gift, snatches it,
 * and carries it across to the thief; then the gift's steal ring loses an arc, and if that was its
 * last, it locks. The theft itself is quick; the banner then stays up a good while, to take in who
 * took what from whom (Skip clears it sooner).
 */
export const STEAL_STAGES = { creep: 350, snatch: 1000, land: 1550, count: 1750, lock: 2250 } as const;
/** How long it stays up after the ring counts down (longer when it locks, for the stamp to land). */
export const STEAL_REVEAL_MS = 7000;
export const STEAL_REVEAL_LOCKED_MS = 7500;
/**
 * In a game the splash plays whole, from the burglar's creep, as soon as the steal happens (the table acts
 * the theft out underneath it). These stay as names so the film and the sounds can line up with it.
 */
export const STEAL_SPLASH_DELAY_MS = 0;
export const STEAL_SPLASH_FROM_MS = 0;
/** When "your turn" can sound after a steal (the one robbed usually goes next): once the count lands. */
export const STEAL_SETTLED_MS = STEAL_SPLASH_DELAY_MS + (STEAL_STAGES.count - STEAL_SPLASH_FROM_MS) + 400;
/** Reduced motion: no flight, just the outcome, for a moment to read it. */
export const STEAL_REVEAL_REDUCED_MS = 2400;

export type StealStage = 'present' | 'creep' | 'snatch' | 'land' | 'count' | 'lock';
export const STEAL_ORDER: StealStage[] = ['present', 'creep', 'snatch', 'land', 'count', 'lock'];

/** The stages this steal goes through (a steal that doesn't lock the gift has no lock beat). */
export const stealStages = (locks: boolean): StealStage[] => (locks ? STEAL_ORDER : STEAL_ORDER.slice(0, -1));
export const stealStageAt = (s: StealStage) => (s === 'present' ? 0 : STEAL_STAGES[s]);
export const stealRevealMs = (locks: boolean, reduced: boolean) =>
    reduced ? STEAL_REVEAL_REDUCED_MS : locks ? STEAL_REVEAL_LOCKED_MS : STEAL_REVEAL_MS;

/** The stage `ms` into the reveal. */
export function stealStageFor(ms: number, locks: boolean): StealStage {
    let at: StealStage = 'present';
    for (const s of stealStages(locks)) if (ms >= stealStageAt(s)) at = s;
    return at;
}

/** "A yodeling pickle" reads "the thief steals a yodeling pickle": a leading article drops to lower case. */
export function giftPhrase(description: string): string {
    const m = /^(A|An|The|Some|My|Our)\s/.exec(description);
    return m ? m[1].toLowerCase() + description.slice(m[1].length) : description;
}

export type StealWho = { name: string; isMe?: boolean };

/** Ends a line with a full stop, unless the gift's own words already end it ("Surprise!"). */
const stop = (line: string) => (/[.!?…]$/.test(line) ? line : `${line}.`);

/** The banner's first line: "Bea stole a yodeling pickle." (or "You stole…"). */
export function stealHeadline(thief: StealWho, description: string): string {
    return stop(`${thief.isMe ? 'You' : thief.name} stole ${giftPhrase(description)}`);
}

/** The final swap's banner: "Bea swapped for a yodeling pickle." (not a steal: they give theirs for it). */
export function swapHeadline(thief: StealWho, description: string): string {
    return stop(`${thief.isMe ? 'You' : thief.name} swapped for ${giftPhrase(description)}`);
}

/** The final swap's second line, about the other side of it: "Ann gets Bea's gift instead." */
export function swappedLine(victim: StealWho, thief: StealWho): string {
    const theirs = thief.isMe ? 'your' : `${thief.name}'s`;
    return victim.isMe ? `You get ${theirs} gift instead.` : `${victim.name} gets ${theirs} gift instead.`;
}

/** The banner's second line, about the one robbed: "Ann has been robbed." (or "You've been robbed!"). */
export function robbedLine(victim: StealWho): string {
    return victim.isMe ? "You've been robbed!" : `${victim.name} has been robbed.`;
}

/** What the ring says once it has counted down: how many steals are left, or that it's locked. */
export function stealsLeftLine(stealsLeft: number): string {
    if (stealsLeft <= 0) return 'Locked';
    return `${stealsLeft} ${stealsLeft === 1 ? 'steal' : 'steals'} left`;
}

/** A gift that just changed hands, as useGiftMoments reports it. */
export type StolenMoment = { giftId: string; key: number; from: string; to: string; /** The last word's swap, not a steal. */ swap?: boolean };

/**
 * Which steal (if any) gets the big reveal: the newest one, and only for a real steal. The last word's
 * swap at the end of the game counts too (it plays out before the end screen; the thief's side of the
 * swap is the gift they took). An undone steal moves a gift back to its owner, which is not a steal
 * (the newest event says which it was).
 */
export function pickStealReveal(
    moments: StolenMoment[],
    newestEvent: { type: GameEventType; actorId: string | null } | undefined,
): StolenMoment | null {
    if (newestEvent?.type !== 'STOLEN' && newestEvent?.type !== 'SWAPPED') return null;
    let best: StolenMoment | null = null;
    for (const m of moments) {
        // The thief is the one who made the move.
        if (newestEvent.actorId && m.to !== newestEvent.actorId) continue;
        if (!best || m.key > best.key) best = m;
    }
    return best && newestEvent.type === 'SWAPPED' ? { ...best, swap: true } : best;
}

/**
 * An empty reverse pass and automatic practice shutdown can both follow the last unwrap.
 * Skip those announcements, but keep an explicit host stop or a player's Keep.
 */
export const newestGameEvent = <E extends { type: string; actorId: string | null }>(events: E[] | undefined) =>
    [...(events ?? [])].reverse().find(e => e.type !== "BOOMERANG" && !(e.type === "DEMO_STOPPED" && !e.actorId));

/**
 * Whether the game ended on a move that plays out on the board (an unwrap, a steal, the final swap),
 * so the end screen waits for it. A host's End Game, or keeping your gift, has nothing to play: any
 * reveal still open then is from an earlier move and doesn't hold the results back.
 */
export function endedOnAMove(newestEvent: { type: GameEventType } | undefined): boolean {
    return newestEvent?.type === 'UNWRAPPED' || newestEvent?.type === 'STOLEN' || newestEvent?.type === 'SWAPPED';
}

/**
 * The line under the banner for what makes this steal special (stealFlair.ts's kickers, the most telling
 * one): a revenge steal, one straight after it was opened, robbing the host, a gift stolen over and over,
 * the steal that locks it. `steals`: how many times it's been stolen now.
 */
export function kickerLine(kicker: Kicker, thief: StealWho, victim: StealWho, steals: number): string {
    switch (kicker) {
        case 'revenge': return "It's personal.";
        case 'fresh': return victim.isMe ? 'Snatched before you could even hold it!' : `Snatched before ${victim.name} could even hold it!`;
        case 'host': return victim.isMe ? 'Robbing the host!' : `Robbing the host! Bold move, ${thief.isMe ? 'you' : thief.name}.`;
        case 'hot': return `Hot potato! Stolen ${steals} times.`;
        case 'locks': return thief.isMe ? "It's yours for keeps. Victory dance!" : `${thief.name}'s for keeps. Victory dance!`;
    }
}
