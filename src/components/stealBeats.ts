import type { GameEventType, GameStatus } from '../../shared/protocol';

/**
 * The steal reveal's beats, in ms from when it starts: the burglar creeps up to the gift, snatches it,
 * and carries it across to the thief; then the gift's steal ring loses an arc, and if that was its
 * last, it locks. Short on purpose: a steal is a turn's whole move, and the next player is waiting.
 */
export const STEAL_STAGES = { creep: 350, snatch: 1000, land: 1550, count: 1750, lock: 2250 } as const;
/** How long it stays up after the ring counts down (longer when it locks, for the stamp to land). */
export const STEAL_REVEAL_MS = 5000;
export const STEAL_REVEAL_LOCKED_MS = 5500;
/**
 * In a game the theft plays on the table first (the thief bounds over, grabs it and dashes back:
 * table3d/theft.ts), so the splash comes in as they get home, starting as the loot lands: what's left
 * is the banner beat. The whole steal reads in about 3.5 s.
 */
export const STEAL_SPLASH_DELAY_MS = 1600;
export const STEAL_SPLASH_FROM_MS = STEAL_STAGES.land;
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
export type StolenMoment = { giftId: string; key: number; from: string; to: string };

/**
 * Which steal (if any) gets the big reveal: the newest one, and only for a real steal in play. The last
 * word's swap at the end of the game moves two gifts and the ending takes over; and an undone steal moves
 * a gift back to its owner, which is not a steal (the newest event says which it was).
 */
export function pickStealReveal(
    moments: StolenMoment[],
    newestEvent: { type: GameEventType; actorId: string | null } | undefined,
    status: GameStatus,
): StolenMoment | null {
    if (status === 'ENDED' || newestEvent?.type !== 'STOLEN') return null;
    let best: StolenMoment | null = null;
    for (const m of moments) {
        // The thief is the one who made the move.
        if (newestEvent.actorId && m.to !== newestEvent.actorId) continue;
        if (!best || m.key > best.key) best = m;
    }
    return best;
}
