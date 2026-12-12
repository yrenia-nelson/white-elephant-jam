import { useEffect, useRef, useState } from 'react';
import { askConfirm } from './confirm';
import { Pause, Timer } from 'lucide-react';
import { TURN_TIMER_OPTIONS_MS, type GameState } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';
import { useServerClock } from './useServerClock';
import { tick } from '../audio/sfx';

const WARN_MS = 15_000;
const TICK_FROM_S = 5;

function format(ms: number): string {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Time left on the current turn (null when the turn isn't timed). */
function useTimeLeft(gameState: GameState): { ms: number; paused: boolean } | null {
    const clock = useServerClock(gameState.serverNow);
    const current = gameState.turnTimer?.current;
    if (!current) return null;
    if (current.pausedRemaining !== null) return { ms: current.pausedRemaining, paused: true };
    if (clock === null) return null;
    return { ms: current.deadline - clock, paused: false };
}

/** The countdown next to "Bob's Turn". On your own turn it ticks in the last few seconds. */
export const TurnCountdown = ({ gameState, isMine }: { gameState: GameState; isMine: boolean }) => {
    const left = useTimeLeft(gameState);
    const seconds = left ? Math.ceil(left.ms / 1000) : null;
    const lastTicked = useRef<number | null>(null);
    const [cue, setCue] = useState("");
    const cueRef = useRef("");
    const pausedRef = useRef(false);
    const warnedRef = useRef(false);
    const lateRef = useRef(false);

    useEffect(() => {
        if (!isMine || !left || left.paused || seconds === null || seconds > TICK_FROM_S || seconds <= 0) return;
        if (lastTicked.current === seconds) return;
        lastTicked.current = seconds;
        tick();
    }, [isMine, left, seconds]);

    // Announce the turn timer only when it pauses, resumes, or crosses a threshold. Not every second.
    useEffect(() => {
        if (!left || seconds === null) {
            pausedRef.current = false;
            return;
        }
        let next = "";
        if (left.paused) next = "Turn timer paused";
        else if (pausedRef.current) next = "Turn timer resumed";
        else if (seconds <= 15 && seconds > 5 && !warnedRef.current) {
            warnedRef.current = true;
            next = `${seconds} seconds left this turn`;
        } else if (seconds <= 5 && seconds > 0 && !lateRef.current) {
            lateRef.current = true;
            next = `${seconds} seconds left this turn`;
        }
        pausedRef.current = left.paused;
        if (seconds > 15) warnedRef.current = false;
        if (seconds > 5) lateRef.current = false;
        if (!next || next === cueRef.current) return;
        cueRef.current = next;
        setCue(next);
    }, [left, seconds]);

    if (!left) return null;
    const urgent = !left.paused && left.ms <= WARN_MS;
    return (
        <>
            <span className="sr-only" role="status">{cue}</span>
            <span
                data-testid="turn-countdown"
                role="timer"
                aria-live="off"
                aria-label={left.paused ? "Turn timer paused" : `${format(left.ms)} left this turn`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-sm font-bold tabular-nums ${left.paused
                    ? "bg-gray-100 text-gray-700"
                    : urgent
                        ? "bg-festive-red text-white animate-pulse"
                        : "bg-gray-100 text-gray-700"
                    }`}
            >
                {left.paused ? <Pause className="w-3.5 h-3.5" aria-hidden /> : <Timer className="w-3.5 h-3.5" aria-hidden />}
                {format(left.ms)}
            </span>
        </>
    );
};

/** Hosts pick the per-turn limit (lobby and game). */
export const TurnTimerSelect = ({ gameState, disabled, sendAction }: { gameState: GameState; disabled: boolean; sendAction: (a: GameAction) => void }) => (
    <label className="flex items-center gap-2 text-sm font-bold text-gray-600">
        <Timer className="w-4 h-4" aria-hidden />
        Turn timer
        <select
            data-testid="turn-timer-select"
            className="rounded-lg border border-gray-200 bg-paper px-2 py-1 text-base font-bold text-gray-700"
            value={gameState.turnTimer?.limitMs ?? 0}
            disabled={disabled}
            onChange={e => sendAction({ type: "SET_TURN_TIMER", limitMs: Number(e.target.value) })}
        >
            {TURN_TIMER_OPTIONS_MS.map(ms => (
                <option key={ms} value={ms}>{ms === 0 ? "Off" : `${ms / 60_000} min`}</option>
            ))}
        </select>
    </label>
);

/** Hosts choose when players learn who brought each gift: when it's opened, or only at the end. */
export const GiversOnOpenToggle = ({ gameState, disabled, sendAction }: { gameState: GameState; disabled: boolean; sendAction: (a: GameAction) => void }) => (
    <label className="flex items-center gap-2 text-sm font-bold text-gray-600">
        <input
            type="checkbox"
            data-testid="givers-on-open"
            className="h-4 w-4 accent-festive-red"
            checked={!!gameState.giversOnOpen}
            disabled={disabled}
            onChange={e => sendAction({ type: "SET_GIVERS_ON_OPEN", on: e.target.checked })}
        />
        Say who brought each gift when it's opened
    </label>
);

const hostButton = (disabled: boolean) =>
    `inline-flex items-center gap-1 text-base font-bold px-3 py-1.5 rounded-lg border ${disabled
        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
        : "border-gray-200 text-gray-700 bg-paper hover:bg-gray-50"
    }`;

/** Host controls for the current turn: more time, pause, or pick for them now. */
export const HostTurnControls = ({ gameState, disabled, sendAction }: { gameState: GameState; disabled: boolean; sendAction: (a: GameAction) => void }) => {
    const current = gameState.turnTimer?.current;
    const active = gameState.players.find(p => p.id === gameState.activePlayerId);
    const inPlay = gameState.status === "PLAYING" || gameState.status === "FINAL_STEAL";
    if (!inPlay || !active) return null;
    const pickNow = async () => {
        if (!await askConfirm({
            title: `Pick for ${active.name} now?`,
            message: `The game opens a random gift for them${gameState.status === "FINAL_STEAL" ? " (on the final turn, they keep their gift)" : ""}.`,
            confirmLabel: "Pick for them",
        })) return;
        sendAction({ type: "PICK_NOW", targetPlayerId: active.id, turnStartedAt: gameState.turnStartedAt });
    };
    return (
        <>
            {current && (
                <>
                    <button type="button" data-testid="timer-add" className={hostButton(disabled)} disabled={disabled}
                        onClick={() => sendAction({ type: "TIMER_ADD", turnKey: current.turnKey })}>
                        +1 min
                    </button>
                    <button type="button" data-testid="timer-pause" className={hostButton(disabled)} disabled={disabled}
                        onClick={() => sendAction({ type: "TIMER_PAUSE", turnKey: current.turnKey, paused: current.pausedRemaining === null })}>
                        {current.pausedRemaining === null ? "Pause" : "Resume"}
                    </button>
                </>
            )}
            {!active.isBot && (
                <button type="button" data-testid="pick-now" className={hostButton(disabled)} disabled={disabled} onClick={pickNow}>
                    Pick for {active.name} now
                </button>
            )}
        </>
    );
};
