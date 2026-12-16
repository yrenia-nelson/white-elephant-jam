import { useEffect, useRef } from 'react';
import type { GameState } from '../../shared/protocol';
import type { GiftMomentInfo } from '../components/useGiftMoments';
import * as sfx from './sfx';
import { REVEAL_POP_MS } from '../components/giftLook';
import { STEAL_SETTLED_MS } from '../components/stealBeats';

/** Plays sound effects for what just happened on the game board. */
export function useGameSounds(
    gameState: GameState | null,
    playerId: string | null,
    moments: Map<string, GiftMomentInfo>,
    /** The end screen is up (it waits for the last move's reveal, which plays its own sound). */
    endShown: boolean,
) {
    // The game board just opened: if a lobby countdown led here, this is its "go".
    useEffect(() => { sfx.fireCountdownGo(); }, []);

    // Unwrap / steal: each moment is noted once, even though the map is re-created as it changes.
    // Both reveals play their own sound, beat by beat (so Skip can stop it); this only notes when one
    // started, so "your turn" waits for it.
    const played = useRef(new Set<number>());
    const lastUnwrapAt = useRef(0);
    const lastStealAt = useRef(0);
    useEffect(() => {
        for (const m of moments.values()) {
            if (played.current.has(m.key)) continue;
            played.current.add(m.key);
            if (m.kind === 'stolen') lastStealAt.current = Date.now();
            else lastUnwrapAt.current = Date.now();
        }
    }, [moments]);

    // Your turn starts.
    const isMyTurn = !!gameState && !!playerId && gameState.activePlayerId === playerId && gameState.status !== 'ENDED';
    const wasMyTurn = useRef(isMyTurn);
    // Read when the turn starts, not a reason to ring again: a rename mid-turn shouldn't re-announce it.
    const myName = useRef<string | undefined>(undefined);
    const nameNow = gameState?.players.find(p => p.id === playerId)?.name;
    useEffect(() => { myName.current = nameNow; }, [nameNow]);
    useEffect(() => {
        // A short delay lets the unwrap/steal sound that caused the turn change land first.
        let t: number | undefined;
        // After an unwrap, let its reveal open and ring out first.
        // After a steal (the one robbed usually goes next), let the snatch and the ring's count land.
        const afterReveal = Date.now() - lastUnwrapAt.current < 1000 ? REVEAL_POP_MS + 2600
            : Date.now() - lastStealAt.current < 1000 ? STEAL_SETTLED_MS
            : 450;
        if (isMyTurn && !wasMyTurn.current) {
            t = window.setTimeout(() => { sfx.yourTurn(); if (myName.current) sfx.sayYourTurn(myName.current); }, afterReveal);
            // A phone buzzes too (where it can: not iPhones), for a phone in a pocket or on silent.
            try { navigator.vibrate?.([120, 80, 120]); } catch { /* not allowed */ }
        }
        wasMyTurn.current = isMyTurn;
        return () => window.clearTimeout(t);
    }, [isMyTurn]);

    // In another tab: the tab's title blinks "Your turn!" until they come back (or it stops being their turn).
    useEffect(() => {
        if (!isMyTurn || typeof document === 'undefined') return;
        const title = document.title;
        let on = false;
        const blink = window.setInterval(() => {
            if (!document.hidden) { document.title = title; on = false; return; }
            on = !on;
            document.title = on ? '🎁 Your turn!' : title;
        }, 1000);
        return () => { window.clearInterval(blink); document.title = title; };
    }, [isMyTurn]);

    // Game over (only when it ends while we watch, not when reopening a finished game). The move that
    // ended it (the last word's swap, say) has played its own reveal and sound by now.
    const status = gameState?.status ?? null;
    const sawPlay = useRef(false);
    useEffect(() => { if (status && status !== 'ENDED') sawPlay.current = true; }, [status]);
    const wasShown = useRef(endShown);
    useEffect(() => {
        if (endShown && !wasShown.current && sawPlay.current) sfx.fanfare();
        wasShown.current = endShown;
    }, [endShown]);
}

/** Lobby sounds: a pop when someone joins or adds a gift. */
export function useLobbySounds(playerCount: number, giftCount: number) {
    const prev = useRef({ playerCount, giftCount });
    useEffect(() => {
        if (playerCount > prev.current.playerCount || giftCount > prev.current.giftCount) sfx.pop();
        prev.current = { playerCount, giftCount };
    }, [playerCount, giftCount]);
}
