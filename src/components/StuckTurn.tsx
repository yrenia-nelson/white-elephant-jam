import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Hourglass, Vote } from 'lucide-react';
import { ANYONE_CAN_NUDGE_MS, STALL_PROMPT_MS, type GameState, type MoveOption } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';

/** Show the host prompt sooner when the active player has dropped offline. */
const OFFLINE_PROMPT_MS = 15_000;

/** The server's clock (corrected for this device's clock skew), ticking once a second. */
function useServerClock(serverNow: number | undefined): number | null {
    const skewRef = useRef(0);
    useEffect(() => {
        if (serverNow) skewRef.current = serverNow - Date.now();
    }, [serverNow]);
    const [clock, setClock] = useState<number | null>(null);
    useEffect(() => {
        const t = window.setInterval(() => setClock(Date.now() + skewRef.current), 1000);
        return () => window.clearInterval(t);
    }, []);
    return clock;
}

function formatElapsed(ms: number): string {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Props = {
    gameState: GameState;
    playerId: string | null;
    canManage: boolean;
    actionsDisabled: boolean;
    sendAction: (action: GameAction) => void;
};

/**
 * When a turn is stuck (the player is away), offers ways to keep the exchange going: the host
 * sees this after a minute; if the host is away too, every player sees it after a few minutes.
 * Nobody is ever kicked out mid-game: an away player's moves are voted on by everyone else.
 */
export const StuckTurnBanner = ({ gameState, playerId, canManage, actionsDisabled, sendAction }: Props) => {
    const clock = useServerClock(gameState.serverNow);
    const active = gameState.players.find(p => p.id === gameState.activePlayerId);
    const inPlay = gameState.status === "PLAYING" || gameState.status === "FINAL_STEAL";
    const startedAt = gameState.turnStartedAt ?? null;

    let show = false;
    let elapsed = 0;
    const offline = !!active && !(gameState.connectedPlayerIds ?? []).includes(active.id);
    if (inPlay && active && clock !== null && startedAt !== null && active.id !== playerId && !active.isBot && !active.autoPlay) {
        elapsed = clock - startedAt;
        const hostSees = elapsed >= STALL_PROMPT_MS || (offline && elapsed >= OFFLINE_PROMPT_MS);
        show = canManage ? hostSees : elapsed >= ANYONE_CAN_NUDGE_MS;
    }
    const isFinal = gameState.status === "FINAL_STEAL";

    return (
        <AnimatePresence>
            {show && active && (
                <motion.div
                    key={`stuck-${active.id}-${startedAt}`}
                    data-testid="stuck-turn"
                    role="status"
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="max-w-7xl mx-auto mt-3"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
                        <p className="text-xs font-bold text-amber-900 flex items-center gap-2">
                            <Hourglass className="w-4 h-4 shrink-0" />
                            <span>
                                {active.name} has been up for {formatElapsed(elapsed)}{offline ? " and is offline" : ""}.
                                {canManage
                                    ? " Keep things moving?"
                                    : " The host hasn't stepped in, so anyone can keep things moving."}
                            </span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {!isFinal && (
                                <button
                                    type="button"
                                    data-testid="stuck-defer"
                                    disabled={actionsDisabled}
                                    onClick={() => sendAction({ type: "DEFER_TURN", targetPlayerId: active.id })}
                                    className="text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 bg-white hover:bg-amber-100 disabled:opacity-50"
                                >
                                    Let them go last
                                </button>
                            )}
                            <button
                                type="button"
                                data-testid="stuck-autoplay"
                                disabled={actionsDisabled}
                                onClick={() => sendAction({ type: "SET_AUTO_PLAY", targetPlayerId: active.id, enabled: true })}
                                className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50"
                            >
                                Mark {active.name} away
                            </button>
                        </div>
                    </div>
                    <p className="text-[11px] text-amber-800 mt-1 px-1">
                        Away players stay in the game: everyone else votes on their moves until they're back.
                    </p>
                </motion.div>
            )}
        </AnimatePresence>
    );
};

/** Shown to a player who is marked away but has the game open (e.g. the host marked them while they were AFK). */
export const AutoPlayNotice = ({ gameState, playerId, actionsDisabled, sendAction }: Omit<Props, "canManage">) => {
    const me = gameState.players.find(p => p.id === playerId);
    const inPlay = gameState.status === "PLAYING" || gameState.status === "FINAL_STEAL";
    if (!me?.autoPlay || !inPlay) return null;
    return (
        <div className="max-w-7xl mx-auto mt-3" data-testid="autoplay-notice">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">
                <p className="text-xs font-bold text-sky-900">You're marked away: the other players vote on your moves until you're back.</p>
                <button
                    type="button"
                    disabled={actionsDisabled}
                    onClick={() => sendAction({ type: "SET_AUTO_PLAY", targetPlayerId: me.id, enabled: false })}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50"
                >
                    I'm back
                </button>
            </div>
        </div>
    );
};

function optionLabel(option: MoveOption, gameState: GameState, isFinal: boolean): string {
    if (option.kind === "unwrap") return "Open a wrapped gift";
    if (option.kind === "keep") return "Keep their gift";
    const gift = gameState.gifts.find(g => g.id === option.giftId);
    const owner = gameState.players.find(p => p.id === gift?.ownerId)?.name ?? "someone";
    const what = gift?.description ? `"${gift.description}"` : "a gift";
    return isFinal ? `Swap for ${what} (${owner})` : `Steal ${what} from ${owner}`;
}

/** While an away player is up: everyone else votes on the move to make for them. */
export const AwayVotePanel = ({ gameState, actionsDisabled, sendAction }: Omit<Props, "canManage" | "playerId">) => {
    const clock = useServerClock(gameState.serverNow);
    const vote = gameState.vote;
    if (!vote) return null;
    const forName = gameState.players.find(p => p.id === vote.forPlayerId)?.name ?? "The away player";
    const isFinal = gameState.status === "FINAL_STEAL";
    const voted = Object.values(vote.tally).reduce((a, b) => a + b, 0);
    const secondsLeft = clock === null ? null : Math.max(0, Math.ceil((vote.endsAt - clock) / 1000));
    return (
        <motion.div
            data-testid="away-vote"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-7xl mx-auto mt-3"
        >
            <div className="bg-sky-50 border border-sky-200 rounded-xl px-3 py-2 space-y-2">
                <p className="text-xs font-bold text-sky-900 flex items-center gap-2">
                    <Vote className="w-4 h-4 shrink-0" />
                    <span>
                        {forName} is away. {vote.canVote ? "What should they do?" : "The other players are choosing their move."}
                        {" "}({voted}/{vote.voterCount} voted{secondsLeft !== null ? `, ${secondsLeft}s left` : ""})
                    </span>
                </p>
                <div className="flex flex-wrap gap-2">
                    {vote.options.map(option => {
                        const mine = vote.myBallot === option.id;
                        const count = vote.tally[option.id] ?? 0;
                        return (
                            <button
                                key={option.id}
                                type="button"
                                data-testid="vote-option"
                                aria-pressed={mine}
                                disabled={!vote.canVote || actionsDisabled}
                                onClick={() => sendAction({ type: "VOTE", voteId: vote.id, optionId: option.id })}
                                className={`text-xs font-bold px-3 py-1.5 rounded-lg border max-w-full text-left break-words ${mine
                                    ? "bg-sky-600 border-sky-600 text-white"
                                    : "bg-white border-sky-300 text-sky-900 hover:bg-sky-100"
                                    } disabled:cursor-not-allowed ${!vote.canVote ? "opacity-70" : ""}`}
                            >
                                {optionLabel(option, gameState, isFinal)}
                                {count > 0 && <span className="ml-1.5 opacity-80">· {count}</span>}
                            </button>
                        );
                    })}
                </div>
            </div>
        </motion.div>
    );
};
