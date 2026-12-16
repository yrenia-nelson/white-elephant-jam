import { useEffect, useRef, useState } from 'react';
import { BOOMERANG_MOMENT_MS, type GameState } from '../../shared/protocol';

/**
 * Boomerang mode, in words: the same lines on the host's toggle, in the rules, on the big moment and in
 * the film. (Rules: worker/gameLogic.ts, startReversePass and isStealable.)
 */
export const BOOMERANG = {
    name: "Boomerang mode",
    /** The whole idea in one line. */
    oneLine: "After everyone's turn, play comes back the other way, and everyone gets one more move.",
    market: "The first pass is a mystery; the way back is a market.",
    marketWhy: "Every gift is open, so it's about who has what you want.",
    earlyPickers: "Early pickers finally get a real choice.",
    /** The move on the way back. */
    swap: "Steal",
    oneMove: "On the way back it's one move each: Steal from anyone, or Keep. Whoever you rob gets your gift and goes next, so steals can chain. Answering a steal is your move: your own turn is skipped.",
    freezes: "Freezes carry over: a gift that's been fought over stays close to locked.",
    freezesHow: "A steal uses one of the gift's steals, and a locked gift stays where it is.",
    noTakeBacks: "No steal-backs: whoever you rob can't steal that gift straight back.",
    finalWord: "Player 1 has the final word: their steal ends the game, with no answer.",
} as const;

/** The rules list's items for boomerang mode, in place of the standard "Last word". */
export const boomerangRules = (): Array<[string, string]> => [
    ["Boomerang", `${BOOMERANG.oneLine} ${BOOMERANG.market}`],
    ["Steal or Keep", `One move each, and whoever's robbed goes next (that's their move). ${BOOMERANG.freezes} ${BOOMERANG.finalWord}`],
];

/** Whether it's boomerang mode's way back right now (the reverse pass is on). */
export const onTheWayBack = (s: Pick<GameState, 'status' | 'reversePass'>) => s.status === 'FINAL_STEAL' && !!s.reversePass;

/**
 * The "Boomerang!" moment: once the move that began the way back has played out on this screen (the
 * last gift's unwrap reveal, `revealing`), for BOOMERANG_MOMENT_MS, until the first move on the way back.
 * Returns the event's id while it's on. (The server waits the same moment out before a bot moves.)
 */
export function useBoomerangMoment(gameState: GameState, revealing: boolean): string | null {
    const newest = [...gameState.events].reverse().find(e => MOVE_TYPES.has(e.type));
    // The newest move, on the way back.
    const pending = newest?.type === 'BOOMERANG' && onTheWayBack(gameState) ? newest.id : null;
    // (Read in the effect below through a ref: a new server time comes with every update, and it mustn't restart the moment.)
    const clock = useRef({ startedAt: 0, serverNow: undefined as number | undefined });
    useEffect(() => { clock.current = { startedAt: newest?.timestamp ?? 0, serverNow: gameState.serverNow }; });
    const [live, setLive] = useState<string | null>(null);
    const played = useRef<string | null>(null);
    useEffect(() => {
        if (!pending || revealing || played.current === pending) return;
        played.current = pending;
        // Not one long over (arriving late, there's no fanfare). (Read the clock here, not while rendering.)
        const { startedAt, serverNow } = clock.current;
        const skew = (serverNow ?? Date.now()) - Date.now();
        if (Date.now() + skew - startedAt >= STALE_MS) return;
        setLive(pending);
        const t = window.setTimeout(() => setLive(cur => (cur === pending ? null : cur)), BOOMERANG_MOMENT_MS);
        return () => window.clearTimeout(t);
    }, [pending, revealing]);
    return live && live === pending ? live : null;
}
const MOVE_TYPES = new Set(['UNWRAPPED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL', 'BOOMERANG']);
/** Longer than the longest unwrap (a slow ripper's) plus the moment itself. */
const STALE_MS = 100_000;

