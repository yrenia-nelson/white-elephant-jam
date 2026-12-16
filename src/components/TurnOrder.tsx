import { useState } from 'react';
import { Check } from 'lucide-react';
import type { GameState } from '../../shared/protocol';

/** Past this many players, the strip shows who's up and the next few, with the rest folded away. */
const FULL_UP_TO = 8;
const UPCOMING = 3;

/**
 * Who plays when: every player in turn order, with who's up now, who's next, and who has gone.
 * A player who was just robbed plays again out of order; the order picks up after them.
 */
export const TurnOrder = ({ gameState, playerId }: { gameState: GameState; playerId: string | null }) => {
    const [expanded, setExpanded] = useState(false);
    const { activePlayerId, status } = gameState;
    if (status !== "PLAYING" && status !== "FINAL_STEAL") return null;
    // Boomerang mode's way back: its own order (the first pass, backwards, ending on player 1).
    const pass = status === "FINAL_STEAL" ? gameState.reversePass ?? null : null;
    const turnOrder = pass ? pass.order : gameState.turnOrder;
    const currentPlayerIndex = pass ? Math.max(0, pass.index) : gameState.currentPlayerIndex;
    const nameOf = (id: string) => (id === playerId ? "You" : gameState.players.find(p => p.id === id)?.name ?? "Player");
    const holds = (id: string) => gameState.gifts.some(g => g.ownerId === id);
    const final = status === "FINAL_STEAL" && !pass;
    // Next in line: the first scheduled player still waiting for a gift (not whoever is up now).
    // (On the way back, someone who answered a steal has had their move: skipped, but for the last word.)
    const usedUp = (id: string, i: number) => !!pass && pass.answered.includes(id) && i < turnOrder.length - 1;
    const nextId = pass ? turnOrder.find((id, i) => i > currentPlayerIndex && !usedUp(id, i)) ?? null
        : final ? null : turnOrder.slice(currentPlayerIndex).find(id => id !== activePlayerId && !holds(id)) ?? null;
    const activeIndex = activePlayerId ? turnOrder.indexOf(activePlayerId) : -1;
    const playingAgain = !final && !pass && activeIndex >= 0 && activeIndex < currentPlayerIndex;
    // On the way back, a robbed player answers the steal out of turn (the order picks up after the thief).
    const answering = !!pass?.answering;

    const rows = turnOrder.map((id, i) => {
        const now = id === activePlayerId;
        const next = id === nextId;
        const done = !now && (pass ? i < currentPlayerIndex || usedUp(id, i) : final || i < currentPlayerIndex || (i === currentPlayerIndex && holds(id) && !next));
        return { id, i, now, next, done, state: now ? "now" : next ? "next" : done ? "done" : "waiting" };
    });
    // A big game: the players up now and next, then the next few; the rest fold into "done" and "+N more".
    const compact = turnOrder.length > FULL_UP_TO && !expanded;
    const doneCount = rows.filter(r => r.done).length;
    const upcoming = rows.filter(r => r.state === "waiting").slice(0, UPCOMING).map(r => r.id);
    const shown = compact ? rows.filter(r => r.now || r.next || upcoming.includes(r.id)) : rows;
    const hiddenLater = compact ? rows.filter(r => r.state === "waiting").length - upcoming.length : 0;
    const pill = "shrink-0 rounded-full px-2.5 py-0.5 border border-gray-200 bg-paper text-gray-600 hover:bg-gray-50 whitespace-nowrap";

    return (
        <nav aria-label="Turn order" data-testid="turn-order" className="flex items-start gap-2 text-sm">
            <span className="shrink-0 pt-1 text-xs font-bold uppercase tracking-wider text-gray-500">{pass ? <><span aria-hidden>🪃 </span>Way back</> : final ? "Last word" : "Turn order"}</span>
            <ol className="flex flex-wrap items-center gap-1.5 min-w-0">
                {compact && doneCount > 0 && (
                    <li><button type="button" data-testid="turn-order-done" onClick={() => setExpanded(true)} className={pill}><Check className="inline w-3 h-3 -mt-0.5 mr-0.5" aria-hidden />{doneCount} done</button></li>
                )}
                {shown.map(({ id, i, now, next, done, state }) => {
                    const tag = now ? (playingAgain ? "now (robbed, plays again)" : answering ? "now (robbed, steal or keep)" : pass ? "now (steal or keep)" : final ? "now (final choice)" : "now") : next ? "next" : done ? "done" : "";
                    return (
                        <li
                            key={id}
                            data-testid="turn-order-player"
                            data-state={state}
                            aria-current={now ? "step" : undefined}
                            aria-label={`${i + 1}. ${nameOf(id)}${tag ? `, ${tag}` : ""}`}
                            className={`shrink-0 flex items-center gap-1 rounded-full pl-1 pr-2.5 py-0.5 whitespace-nowrap border ${now
                                ? "bg-festive-gold/20 border-festive-gold font-bold text-gray-900"
                                : next ? "bg-paper border-gray-400 text-gray-900" : done ? "bg-gray-50 border-gray-200 text-gray-500" : "bg-paper border-gray-200 text-gray-700"}`}
                        >
                            <span className={`w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center ${now ? "bg-festive-gold text-gray-900" : "bg-gray-100 text-gray-500"}`} aria-hidden>
                                {done ? <Check className="w-3 h-3" /> : i + 1}
                            </span>
                            <span aria-hidden>{nameOf(id)}</span>
                            {now && <span className="text-xs uppercase tracking-wide text-festive-red-dark" aria-hidden>{playingAgain ? "again" : "now"}</span>}
                            {next && <span className="text-xs uppercase tracking-wide text-gray-500" aria-hidden>next</span>}
                        </li>
                    );
                })}
                {compact && hiddenLater > 0 && (
                    <li><button type="button" data-testid="turn-order-more" onClick={() => setExpanded(true)} className={pill}>+{hiddenLater} more</button></li>
                )}
                {expanded && turnOrder.length > FULL_UP_TO && (
                    <li><button type="button" onClick={() => setExpanded(false)} className={pill}>Show less</button></li>
                )}
            </ol>
        </nav>
    );
};
