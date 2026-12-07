import { useEffect, useState } from 'react';
import { askConfirm } from './confirm';
import type { GameState } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';

/**
 * "Try being a host": demo dev tools, for the host of a practice game only. They are not part of a
 * real game, so they look like a developer's debug window (monospace, square, blue title bar) and
 * stay hidden behind a small link at the very bottom of the page (or the backtick key).
 *
 * "End practice game" turns demo mode off (mid-round, the round ends: bots only play in a demo).
 *
 * Send a bot AFK and it stops playing and shows offline, like a person who walked off: practice
 * handling it with the real host tools (wait out the turn clock, mark them away, let them go last;
 * in the lobby, remove them or force start).
 */
const OPEN_KEY = 'white_elephant_demo_devtools_open';
function savedOpen(): boolean {
    try { return sessionStorage.getItem(OPEN_KEY) === '1'; } catch { return false; }
}
function saveOpen(open: boolean) {
    try { sessionStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* fine: it just won't be remembered */ }
}

const MONO = { fontFamily: '"SF Mono", "Cascadia Mono", Menlo, Consolas, ui-monospace, monospace' };

export const PracticeControls = ({ gameState, disabled, sendAction }: {
    gameState: GameState;
    disabled: boolean;
    sendAction: (a: GameAction) => void;
}) => {
    const [open, setOpenState] = useState(savedOpen);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        saveOpen(next);
    };
    const has = !!gameState.practice;

    // Backtick toggles it, like a game's dev console (not while typing somewhere).
    useEffect(() => {
        if (!has) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== '`' || e.metaKey || e.ctrlKey || e.altKey) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
            e.preventDefault();
            setOpenState(v => {
                saveOpen(!v);
                return !v;
            });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [has]);

    const practice = gameState.practice;
    if (!practice) return null;
    const bots = practice.botIds
        .map(id => gameState.players.find(p => p.id === id))
        .filter((p): p is NonNullable<typeof p> => !!p);
    const afk = new Set(practice.afkIds);
    const lobby = gameState.status === "LOBBY";
    // You (the host: only they get these) jumping the line, to play next.
    const me = gameState.adminId ?? null;
    const myIndex = me ? gameState.turnOrder.indexOf(me) : -1;
    const waiting = gameState.status === "PLAYING" && !!me && gameState.activePlayerId !== me
        && myIndex > gameState.currentPlayerIndex && !gameState.gifts.some(g => g.ownerId === me);
    const nextAlready = waiting && myIndex === gameState.currentPlayerIndex + 1;

    if (!open) {
        return (
            <div data-testid="practice-controls" className="w-full flex justify-end" style={MONO}>
                <button
                    type="button"
                    data-testid="practice-toggle"
                    aria-expanded={false}
                    onClick={() => setOpen(true)}
                    title="Demo dev tools (or press `)"
                    className="text-[11px] text-gray-400 hover:text-gray-600 underline-offset-2 hover:underline"
                >
                    [demo dev tools{afk.size > 0 ? `: ${afk.size} AFK` : ""}]
                </button>
            </div>
        );
    }

    return (
        <section
            aria-labelledby="practice-controls-title"
            data-testid="practice-controls"
            className="w-full text-left text-[12px] leading-[1.45] border border-[#3d3d47] bg-[#15151a] text-[#e6e6e6] shadow-lg"
            style={MONO}
        >
            {/* The title bar of a debug window. */}
            <div className="flex items-center gap-2 bg-[#294a7a] px-2 py-0.5">
                <span aria-hidden className="text-[10px]">▼</span>
                <h3 id="practice-controls-title" className="font-normal text-[12px] flex-1" style={MONO}>Demo dev tools</h3>
                <button
                    type="button"
                    data-testid="practice-toggle"
                    aria-expanded
                    aria-controls="practice-controls-body"
                    aria-label="Hide demo dev tools"
                    onClick={() => setOpen(false)}
                    className="px-1 hover:bg-[#4296fa] leading-none"
                >
                    ×
                </button>
            </div>
            <div id="practice-controls-body" className="px-2.5 py-2 space-y-2">
                <p className="text-[#a0a0b0]">
                    Practice game only. Real games don't have these. (Press ` to show or hide.)
                </p>
                <div>
                    <p className="bg-[#26324a] px-1.5 py-0.5 mb-1.5">▼ Bots: AFK</p>
                    {bots.length === 0
                        ? <p className="text-[#a0a0b0] pl-1">No bots here yet.</p>
                        : <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 pl-1">
                            {bots.map(bot => {
                                const away = afk.has(bot.id);
                                return (
                                    <label key={bot.id} className={`flex items-center gap-1.5 cursor-pointer select-none ${disabled ? "opacity-50" : ""}`}>
                                        <input
                                            type="checkbox"
                                            data-testid="practice-afk"
                                            data-player-name={bot.name}
                                            checked={away}
                                            disabled={disabled}
                                            onChange={() => sendAction({ type: "DEMO_BOT_AFK", targetPlayerId: bot.id, afk: !away })}
                                            className="w-3.5 h-3.5 accent-[#4296fa]"
                                        />
                                        {bot.name}
                                    </label>
                                );
                            })}
                        </div>}
                </div>
                <div>
                    <p className="bg-[#26324a] px-1.5 py-0.5 mb-1.5">▼ Practice game</p>
                    <button
                        type="button"
                        data-testid="practice-end"
                        disabled={disabled}
                        onClick={async () => {
                            if (!lobby && !await askConfirm({ title: "End the practice game?", message: "The round stops here and goes to the results.", confirmLabel: "End it" })) return;
                            sendAction({ type: "STOP_DEMO" });
                        }}
                        className="ml-1 px-2 py-0.5 bg-[#294a7a] hover:bg-[#4296fa] active:bg-[#0f87fa] disabled:opacity-50"
                    >
                        End practice game
                    </button>
                    <span className="ml-2 text-[#a0a0b0]">{lobby ? "// the bots stay, but they stop playing" : "// ends this round"}</span>
                </div>
                {gameState.status === "PLAYING" && (
                    <div>
                        <button
                            type="button"
                            data-testid="practice-me-next"
                            disabled={disabled || !waiting || nextAlready}
                            onClick={() => sendAction({ type: "DEMO_ME_NEXT" })}
                            className="ml-1 px-2 py-0.5 bg-[#294a7a] hover:bg-[#4296fa] active:bg-[#0f87fa] disabled:opacity-50"
                        >
                            Me next
                        </button>
                        <span className="ml-2 text-[#a0a0b0]">
                            {myIndex < 0 ? "// you're just hosting" : gameState.activePlayerId === me ? "// it's your turn now" : !waiting ? "// you've had your turn" : nextAlready ? "// you're up next" : "// jump the line: you play after this turn"}
                        </span>
                    </div>
                )}
                <p className="text-[#a0a0b0]" role="status">
                    {afk.size === 0
                        ? "// An AFK bot stops playing and shows offline, like someone who walked away."
                        : lobby
                            ? "// AFK bots aren't ready, so the game won't start: remove them, Force Start, or untick to bring them back."
                            : "// On an AFK bot's turn nothing happens: let the turn clock run out, mark them away (everyone votes), or let them go last."}
                </p>
            </div>
        </section>
    );
};
