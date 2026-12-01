import { useEffect, useRef } from 'react';
import type { GameState } from '../../shared/protocol';
import type { GiftMomentInfo } from '../components/useGiftMoments';
import * as sfx from './sfx';
import { REVEAL_POP_MS } from '../components/giftLook';

/** Plays sound effects for what just happened on the game board. */
export function useGameSounds(
    gameState: GameState | null,
    playerId: string | null,
    moments: Map<string, GiftMomentInfo>,
) {
    // The game board just opened: if a lobby countdown led here, this is its "go".
    useEffect(() => { sfx.fireCountdownGo(); }, []);

    // Unwrap / steal: each moment plays once, even though the map is re-created as it changes.
    const played = useRef(new Set<number>());
    const lastUnwrapAt = useRef(0);
    useEffect(() => {
        let stolen: GiftMomentInfo | null = null;
        let unwrapped = false;
        for (const m of moments.values()) {
            if (played.current.has(m.key)) continue;
            played.current.add(m.key);
            if (m.kind === 'stolen') stolen = m;
            else unwrapped = true;
        }
        if (stolen) {
            // A swap at the very end moves two gifts: one sound, and it's the swap's (below).
            if (gameState?.status !== 'ENDED') {
                sfx.steal();
                if (stolen.from === playerId) sfx.robbed();
                else if (stolen.to === playerId) sfx.gotIt();
            }
        } else if (unwrapped) {
            // The reveal plays its own sound, stage by stage (so Skip can stop it).
            lastUnwrapAt.current = Date.now();
        }
        // (Each moment plays once, whatever else re-runs this.)
    }, [moments, playerId, gameState?.status]);

    // Your turn starts.
    const isMyTurn = !!gameState && !!playerId && gameState.activePlayerId === playerId && gameState.status !== 'ENDED';
    const wasMyTurn = useRef(isMyTurn);
    useEffect(() => {
        // A short delay lets the unwrap/steal sound that caused the turn change land first.
        let t: number | undefined;
        // After an unwrap, let its reveal open and ring out first.
        const afterReveal = Date.now() - lastUnwrapAt.current < 1000 ? REVEAL_POP_MS + 2600 : 450;
        if (isMyTurn && !wasMyTurn.current) t = window.setTimeout(sfx.yourTurn, afterReveal);
        wasMyTurn.current = isMyTurn;
        return () => window.clearTimeout(t);
    }, [isMyTurn]);

    // Game over (only when it ends while we watch, not when reopening a finished game).
    const status = gameState?.status ?? null;
    const prevStatus = useRef(status);
    useEffect(() => {
        if (status === 'ENDED' && prevStatus.current && prevStatus.current !== 'ENDED') {
            const lastSwap = gameState?.events.at(-1)?.type === 'SWAPPED';
            if (lastSwap) sfx.swap();
            window.setTimeout(sfx.fanfare, lastSwap ? 600 : 0);
        }
        prevStatus.current = status;
    }, [status, gameState?.events]);
}

/** Lobby sounds: a pop when someone joins or adds a gift. */
export function useLobbySounds(playerCount: number, giftCount: number) {
    const prev = useRef({ playerCount, giftCount });
    useEffect(() => {
        if (playerCount > prev.current.playerCount || giftCount > prev.current.giftCount) sfx.pop();
        prev.current = { playerCount, giftCount };
    }, [playerCount, giftCount]);
}
