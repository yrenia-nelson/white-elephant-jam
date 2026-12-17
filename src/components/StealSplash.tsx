import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { Gift, Player } from '../../shared/protocol';
import { StealReveal, type StealPerson, type StealTug } from './StealReveal';
import { playerColor } from './playerColor';
import { STEAL_SPLASH_DELAY_MS, STEAL_SPLASH_FROM_MS, STEAL_STAGES, type StolenMoment } from './stealBeats';
import * as sfx from '../audio/sfx';
import type { StealFlair } from '../../shared/stealFlair';

/** A player as the steal splash shows them: name, colour, and their id (their figure's look). */
function stealPersonOf(players: Pick<Player, 'id' | 'name' | 'look'>[], id: string, playerId: string | null): StealPerson {
    const i = players.findIndex(p => p.id === id);
    return { id, name: players[i]?.name ?? 'Someone', isMe: id === playerId, color: i >= 0 ? playerColor(i) : undefined, look: players[i]?.look };
}

/** Up to three others at the table, the seats after the thief's first: the splash's back row. */
function onlookersOf(players: Pick<Player, 'id' | 'name' | 'look'>[], thief: string, victim: string, playerId: string | null): StealPerson[] {
    const t = Math.max(0, players.findIndex(p => p.id === thief));
    const order = [...players.slice(t + 1), ...players.slice(0, t)];
    return order.filter(p => p.id !== victim && p.id !== thief).slice(0, 3).map(p => stealPersonOf(players, p.id, playerId));
}

/**
 * A steal in a game, as everyone sees it: the splash (StealReveal) and its sound, which the board plays
 * from the moment of the steal. Shared by the game board and the dev room's table, so what's tried in the
 * dev room is what a game does. Put it in an AnimatePresence, keyed by the steal.
 */
export function StealSplash({ show, gift, players, playerId, stealsPerGift, onDone, tug, wayBack = false, flair }: {
    show: StolenMoment;
    gift: Gift;
    players: Pick<Player, 'id' | 'name' | 'look'>[];
    playerId: string | null;
    stealsPerGift: number;
    onDone: () => void;
    /** A tug of war by hand (see StealReveal): then the splash plays its own sound, from the yank. */
    tug?: StealTug;
    /** Boomerang mode's way back: a steal there trades the gifts (the ⇄ badge). */
    wayBack?: boolean;
    /** How this one goes (stealFlair.ts, from the steal's event). */
    flair?: StealFlair | null;
}) {
    const reducedMotion = !!useReducedMotion();
    const [tugOn] = useState(!!tug && !reducedMotion);
    const [on, setOn] = useState(false);
    const locks = gift.stealsLeft <= 0;
    useEffect(() => {
        const t = window.setTimeout(() => setOn(true), reducedMotion ? 0 : STEAL_SPLASH_DELAY_MS);
        // With reduced motion the splash plays its own (short) sound; otherwise the board's runs from the steal.
        const stop = reducedMotion || tugOn ? () => undefined : sfx.stealCeremony({
            role: show.to === playerId ? 'thief' : show.from === playerId ? 'victim' : 'other',
            locks,
            snatchMs: STEAL_STAGES.snatch,
            lockMs: STEAL_SPLASH_DELAY_MS + STEAL_STAGES.lock - STEAL_SPLASH_FROM_MS,
        });
        return () => { window.clearTimeout(t); stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per steal (the caller keys it)
    }, [show.key, reducedMotion]);
    if (!on) return null;
    return (
        <StealReveal
            startAtMs={reducedMotion ? 0 : STEAL_SPLASH_FROM_MS}
            sound={reducedMotion || tugOn}
            tug={tug}
            gift={gift}
            thief={stealPersonOf(players, show.to, playerId)}
            victim={stealPersonOf(players, show.from, playerId)}
            swap={show.swap}
            wayBack={wayBack}
            stealsLeft={gift.stealsLeft}
            stealsPerGift={stealsPerGift}
            onDone={onDone}
            flair={flair ?? undefined}
            onlookers={onlookersOf(players, show.to, show.from, playerId)}
        />
    );
}
