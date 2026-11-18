import { useCallback, useEffect, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';
import { GiftCard } from './GiftCard';
import { TableView, type StealCheck } from './TableView';
import { PersonAvatar } from './PersonAvatar';
import { playerColor } from './playerColor';
import type { Gift } from '../../shared/protocol';
import { ActivityLog } from './ActivityLog';
import { ActivityDrawer } from './ActivityDrawer';
import { UnwrapReveal } from './UnwrapReveal';
import { giftEmoji, giftLookAt, giftLookIndex } from './giftLook';
import { displayGiftText } from '../../shared/text';
import { AddSeatForm } from './LobbyExtras';
import { ConfettiBurst, ConfettiRain, EventTicker } from './fx';
import { PlayerRow } from './PlayerRow';
import { AutoPlayNotice, AwayVotePanel, StuckTurnBanner } from './StuckTurn';
import { useGiftMoments } from './useGiftMoments';
import { useGameSounds } from '../audio/useGameSounds';
import { SoundToggle } from '../audio/SoundToggle';
import { HowItWorksButton } from './HowItWorks';
import { HostTurnControls, TurnCountdown, TurnTimerSelect } from './TurnTimer';
import { AnimatePresence, motion } from 'framer-motion';
import { Trophy, Clock, Users, ArrowRight, Zap, Info, LogOut } from 'lucide-react';

const NO_GIFTS: never[] = [];

export const GameBoard = () => {
    const { gameState, playerId, sendAction, stopDemoGame, leaveGame, isAdmin, isCoAdmin, isConnected, connectionError, actionError, clearActionError, requestSeatLink, shakeGift, shakes, shakeFeel } = useGame();
    const [hostToolsOpen, setHostToolsOpen] = useState(false);
    // Table (the room, prototype) or List (the grid). Remembered on this device.
    const [view, setView] = useState<"table" | "list">(() => {
        try {
            return localStorage.getItem("board-view") === "table" ? "table" : "list";
        } catch {
            return "list";
        }
    });
    const chooseView = (v: "table" | "list") => {
        setView(v);
        try {
            localStorage.setItem("board-view", v);
        } catch {
            // Private mode: it just isn't remembered.
        }
    };
    const [showAllPlayers, setShowAllPlayers] = useState(false);
    const headerRef = useRef<HTMLElement | null>(null);
    const [headerHeight, setHeaderHeight] = useState(140);
    const wrappedRef = useRef<HTMLElement | null>(null);
    const [wrappedInView, setWrappedInView] = useState(false);
    const giftMoments = useGiftMoments(gameState?.gifts ?? NO_GIFTS);
    // The newest unwrap gets the big reveal (a newer one replaces it).
    let newestUnwrap: { giftId: string; key: number } | null = null;
    for (const [giftId, m] of giftMoments) {
        if (m.kind === 'unwrapped' && (!newestUnwrap || m.key > newestUnwrap.key)) newestUnwrap = { giftId, key: m.key };
    }
    const [reveal, setReveal] = useState<{ giftId: string; key: number } | null>(null);
    const [revealedKey, setRevealedKey] = useState(0);
    if (newestUnwrap && newestUnwrap.key > revealedKey) {
        setRevealedKey(newestUnwrap.key);
        setReveal(newestUnwrap);
    }
    const closeReveal = useCallback(() => setReveal(null), []);
    useGameSounds(gameState, playerId, giftMoments);

    useEffect(() => {
        const el = wrappedRef.current;
        if (!el) return;

        const obs = new IntersectionObserver(
            ([entry]) => {
                setWrappedInView(entry.isIntersecting);
            },
            { threshold: 0.15 }
        );

        obs.observe(el);
        return () => obs.disconnect();
    }, []);

    // The desktop rail sits just under the pinned header, whose height changes with its notices.
    const gameOver = gameState?.status === "ENDED";
    useEffect(() => {
        const el = headerRef.current;
        if (!el) return;
        const obs = new ResizeObserver(() => setHeaderHeight(el.offsetHeight));
        obs.observe(el);
        return () => obs.disconnect();
    }, [gameOver]);

    if (!gameState) return null;

    const isMyTurn = gameState.activePlayerId === playerId;
    const activePlayer = gameState.players.find(p => p.id === gameState.activePlayerId);
    const activePlayerName = activePlayer?.name || "the next player";
    const actionsDisabled = !isConnected;
    const turnLabel = actionsDisabled
        ? "Reconnecting..."
        : !gameState.activePlayerId
            ? "Waiting for turn..."
            : gameState.status === "FINAL_STEAL"
                ? (isMyTurn ? "Final Choice!" : `${activePlayerName}'s Final Choice`)
                : (isMyTurn ? "Your Turn!" : `${activePlayerName}'s Turn`);

    const handleUnwrap = (giftId: string) => {
        sendAction({ type: "UNWRAP", giftId });
    };

    const handleSteal = (giftId: string) => {
        sendAction({ type: "STEAL", giftId });
    };

    const handlePass = () => {
        sendAction({ type: "PASS" });
    };

    const handleDeferTurn = () => {
        sendAction({ type: "DEFER_TURN", targetPlayerId: gameState.activePlayerId });
    };
    const handleSetAutoPlay = (targetPlayerId: string, enabled: boolean) => {
        sendAction({ type: "SET_AUTO_PLAY", targetPlayerId, enabled });
    };

    const handleUndo = () => {
        if (!gameState.undoLabel) return;
        const ok = window.confirm(`Undo the last move for everyone?\n\n${gameState.undoLabel}`);
        if (!ok) return;
        sendAction({ type: "UNDO", expectLabel: gameState.undoLabel });
    };

    const handleForceEndGame = () => {
        const ok = window.confirm("End the game for everyone? This cannot be undone.");
        if (!ok) return;
        sendAction({ type: "FORCE_END_GAME" });
    };
    const handleLeave = () => {
        const me = gameState.players.find(p => p.id === playerId);
        const midGame = gameState.status === "PLAYING" || gameState.status === "FINAL_STEAL";
        if (midGame && me && !me.isBot) {
            // Leaving mid-game would stall your turns, so it steps you away: everyone else votes for you.
            const ok = window.confirm("Leave the game? While you're gone, the other players vote on your moves, so nobody waits on you. To come back, open the invite link on this device (or your personal link on any device).");
            if (!ok) return;
            if (!me.autoPlay) sendAction({ type: "SET_AUTO_PLAY", targetPlayerId: me.id, enabled: true });
            leaveGame();
            return;
        }
        const ok = window.confirm("Leave this game? You can rejoin using the invite link.");
        if (!ok) return;
        leaveGame();
    };

    const unwrappedGifts = gameState.gifts.filter(g => g.isUnwrapped);
    const wrappedGifts = gameState.gifts.filter(g => !g.isUnwrapped);
    const canManage = isAdmin || isCoAdmin;
    const canLink = isAdmin || (isCoAdmin && !gameState.players.find(p => p.id === playerId)?.isStandIn);
    // Whose turn it is, then who's still waiting, in order (the desktop rail's short list).
    const holdsGift = (id: string) => gameState.gifts.some(g => g.ownerId === id);
    const upNext = [
        ...(gameState.activePlayerId ? [gameState.activePlayerId] : []),
        ...gameState.turnOrder.slice(gameState.currentPlayerIndex).filter(id => id !== gameState.activePlayerId && !holdsGift(id)),
    ].slice(0, 4);
    const renderPlayerRow = (pid: string, dense: boolean) => (
        <PlayerRow
            key={pid}
            player={gameState.players.find(pl => pl.id === pid)}
            position={gameState.turnOrder.indexOf(pid) + 1}
            isActive={pid === gameState.activePlayerId}
            isMe={pid === playerId}
            isOnline={connectedPlayers.has(pid)}
            canManage={canManage}
            canLink={canLink}
            actionsDisabled={actionsDisabled}
            dense={dense}
            onSeatLink={requestSeatLink}
            onSetAutoPlay={handleSetAutoPlay}
        />
    );
    const isFinalTurn = gameState.status === "FINAL_STEAL";
    const iHoldAGift = gameState.gifts.some(g => g.ownerId === playerId);
    const connectedPlayers = new Set(gameState.connectedPlayerIds ?? []);
    const unwrappedIsSingle = unwrappedGifts.length === 1;
    const wrappedIsSingle = wrappedGifts.length === 1;
    const unwrappedGridCols = unwrappedGifts.length <= 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
    const wrappedGridCols = wrappedGifts.length <= 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
    const unwrappedGridAlign = unwrappedIsSingle ? "justify-items-center justify-center" : "justify-items-center lg:justify-items-start";
    const wrappedGridAlign = wrappedIsSingle ? "justify-items-center justify-center" : "justify-items-center lg:justify-items-start";

    /** Whether you can steal (or, on the final turn, swap for) this opened gift, and if not, why. */
    const stealCheck = (gift: Gift): StealCheck => {
        const justTakenFromMe = gameState.lastSteal?.giftId === gift.id && gameState.lastSteal?.victimId === playerId;
        const can = isMyTurn && !actionsDisabled && gift.ownerId !== playerId && gift.stealsLeft > 0
            && !justTakenFromMe && (!isFinalTurn || iHoldAGift);
        const why = !isMyTurn ? "Not your turn"
            : actionsDisabled ? "Reconnecting..."
            : gift.ownerId === playerId ? "Yours"
            : gift.stealsLeft <= 0 ? "Locked"
            : justTakenFromMe ? "Just taken from you"
            : "Not available";
        return { can, why };
    };

    const myEndGift = gameState.gifts.find(g => g.ownerId === playerId);
    const revealGift = reveal ? gameState.gifts.find(g => g.id === reveal.giftId && g.isUnwrapped) : undefined;
    const lookIndex = giftLookIndex(gameState.gifts.map(g => g.id));
    const lookOf = (giftId: string) => giftLookAt(lookIndex.get(giftId) ?? 0);
    if (gameState.status === "ENDED") {
        return (
            <div className="relative min-h-screen bg-festive-white flex items-center justify-center p-4">
                <ConfettiRain />
                <motion.div
                    initial={{ opacity: 0, scale: 0.85, y: 30 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 180, damping: 18 }}
                    className="relative z-10 max-w-4xl w-full card-festive p-6 sm:p-10 text-center"
                >
                    <div className="flex justify-end gap-2 -mt-2 -mr-2 mb-2 sm:m-0 sm:absolute sm:top-4 sm:right-4"><HowItWorksButton details={gameState.details} turnLimitMs={gameState.turnTimer?.limitMs} compact /><SoundToggle /></div>
                    <motion.div
                        className="inline-flex mb-6"
                        initial={{ scale: 0, rotate: -30 }}
                        animate={{ scale: 1, rotate: 0, y: [0, -10, 0] }}
                        transition={{
                            scale: { type: "spring", stiffness: 300, damping: 12, delay: 0.2 },
                            rotate: { type: "spring", stiffness: 300, damping: 12, delay: 0.2 },
                            y: { duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: 1 },
                        }}
                    >
                        <Trophy className="w-20 h-20 text-festive-gold drop-shadow-lg" />
                    </motion.div>
                    <h1 className="text-4xl sm:text-5xl font-black mb-4 text-shimmer">The Exchange is Complete!</h1>
                    <p className="text-xl text-festive-green font-medium mb-8">Look at these jolly new owners!</p>

                    {myEndGift && (
                        <motion.div
                            data-testid="my-end-gift"
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: 0.3, type: "spring", stiffness: 260, damping: 18 }}
                            className="mb-6 mx-auto max-w-xl rounded-2xl border-2 border-festive-gold bg-festive-gold/10 px-5 py-4"
                        >
                            <p className="text-xs font-bold uppercase tracking-widest text-festive-red-dark">You're taking home</p>
                            <p className="font-display font-black text-2xl text-gray-900 mt-1 break-words [overflow-wrap:anywhere]">
                                <span aria-hidden className="mr-2">{giftEmoji(myEndGift)}</span>{displayGiftText(myEndGift.description)}
                            </p>
                        </motion.div>
                    )}
                    {gameState.details?.notes && (
                        <div data-testid="end-notes" className="mb-8 mx-auto max-w-xl rounded-xl bg-white border border-gray-200 px-4 py-3 text-left text-sm text-gray-700">
                            <span className="font-bold text-gray-900">What happens next:</span> {gameState.details.notes}
                        </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {gameState.gifts.map((g, idx) => {
                            const owner = gameState.players.find(p => p.id === g.ownerId);
                            return (
                                <motion.div
                                    key={g.id}
                                    initial={{ opacity: 0, y: 24, rotateX: -60 }}
                                    animate={{ opacity: 1, y: 0, rotateX: 0 }}
                                    transition={{ delay: 0.5 + idx * 0.12, type: "spring", stiffness: 260, damping: 20 }}
                                    className="p-4 bg-white border border-gray-100 rounded-2xl shadow-sm flex items-center gap-4 text-left"
                                >
                                    <div className="w-12 h-12 bg-festive-green/10 rounded-full flex items-center justify-center text-2xl shrink-0" aria-hidden>
                                        {giftEmoji(g)}
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-gray-400 uppercase">{owner?.name || "Not taken"}</p>
                                        <p className="font-bold text-gray-800 [overflow-wrap:anywhere]">{displayGiftText(g.description)}</p>
                                    </div>
                                </motion.div>
                            );
                        })}
                    </div>

                    {canManage && gameState.undoLabel && (
                        <p className="mt-10 text-sm text-gray-500">
                            Wrong click at the end?{" "}
                            <button
                                type="button"
                                data-testid="undo-move"
                                onClick={handleUndo}
                                className="font-bold text-sky-700 underline underline-offset-2 hover:text-sky-900"
                            >
                                Undo: {gameState.undoLabel}
                            </button>
                        </p>
                    )}
                    <button
                        onClick={() => window.location.href = '/'}
                        className="btn-primary mt-12 mx-auto"
                    >
                        Play Again
                    </button>
                </motion.div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-festive-white pb-20 lg:pb-0">
            <EventTicker events={gameState.events} />
            {/* Header / Stats Overlay */}
            {/* Pinned on tablets and up; on phones the header plus its notices would cover most of the screen. */}
            <header ref={headerRef} className="relative md:sticky top-0 z-50 glass border-b border-white/20 px-4 py-3 md:px-6 md:py-4 mb-6 md:mb-8">
                {!isConnected && (
                    <div className="max-w-7xl mx-auto mb-3">
                        <p role="status" aria-live="polite" className="text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            {connectionError || "Disconnected from server. Rejoin this game from the link or refresh to reconnect."}
                        </p>
                    </div>
                )}
                {actionError && (
                    <div className="max-w-7xl mx-auto mb-3 flex items-start justify-between gap-3 text-sm font-semibold text-festive-red bg-festive-red/10 border border-festive-red/30 rounded-xl px-3 py-2">
                        <p role="status" aria-live="polite">{actionError}</p>
                        <button
                            type="button"
                            onClick={clearActionError}
                            className="shrink-0 text-xs font-bold px-2 py-1 rounded-lg border border-festive-red/30 hover:bg-white/60"
                            aria-label="Dismiss error"
                        >
                            Dismiss
                        </button>
                    </div>
                )}
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-festive-red rounded-xl flex items-center justify-center text-white shadow-lg rotate-3">
                            <Trophy className="w-6 h-6" />
                        </div>
                        <h2 className="text-2xl font-black text-gray-800 tracking-tight">White Elephant <span className="text-festive-red">Jam</span></h2>
                    </div>

                    {/* No exit animation: the previous player's "Your Turn!" must disappear at once. */}
                        <motion.div
                            key={`${gameState.activePlayerId}-${gameState.status}`}
                            initial={{ opacity: 0, y: -14, scale: isMyTurn ? 0.7 : 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ type: "spring", stiffness: 420, damping: isMyTurn ? 14 : 26 }}
                            className={`flex items-center gap-4 px-6 py-2 rounded-2xl border-2 transition-colors ${isMyTurn
                                ? "bg-festive-gold/10 border-festive-gold animate-glow"
                                : "bg-white border-gray-100"
                                }`}
                        >
                            <div className="flex items-center gap-2">
                                <Clock className={`w-5 h-5 ${isMyTurn ? "text-festive-gold animate-spin-slow" : "text-gray-400"}`} />
                                <span className={`text-lg font-bold ${isMyTurn ? "text-festive-red-dark" : "text-gray-600"}`}>
                                    {turnLabel}
                                </span>
                                <TurnCountdown gameState={gameState} isMine={isMyTurn} />
                            </div>
                            {isMyTurn && !actionsDisabled && <ArrowRight className="w-5 h-5 text-festive-gold animate-bounce-x" />}
                        </motion.div>

                    {isMyTurn && gameState.status === "FINAL_STEAL" && (
                        <motion.button
                            initial={{ scale: 0.8, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            onClick={handlePass}
                            disabled={actionsDisabled}
                            className={`px-6 py-2 rounded-xl font-bold transition-colors shadow-lg flex items-center gap-2 ${actionsDisabled
                                ? "bg-gray-200 text-gray-400 cursor-not-allowed shadow-none"
                                : "bg-festive-green text-white hover:bg-festive-green/90"
                                }`}
                        >
                            {actionsDisabled ? "Reconnecting..." : "Keep My Gift"}
                        </motion.button>
                    )}

                    <div className="hidden lg:flex items-center gap-2 text-sm text-gray-600">
                        <Users className="w-4 h-4" />
                        <span className="font-bold">{gameState.players.length} Players Playing</span>
                    </div>

                    <div className="flex items-center gap-2">
                    <HowItWorksButton details={gameState.details} turnLimitMs={gameState.turnTimer?.limitMs} compact />
                    <SoundToggle />
                    <button
                        type="button"
                        onClick={handleLeave}
                        className="text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 bg-white hover:bg-gray-50"
                        aria-label="Leave game"
                    >
                        <span className="inline-flex items-center gap-2">
                            <LogOut className="w-4 h-4" />
                            <span>Leave</span>
                        </span>
                    </button>
                    </div>
                </div>

                {canManage && (
                    <div className="max-w-7xl mx-auto mt-3 flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={() => setHostToolsOpen(v => !v)}
                            disabled={actionsDisabled}
                            aria-expanded={hostToolsOpen}
                            className={`text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-200 ${actionsDisabled
                                ? "text-gray-400 bg-gray-100 cursor-not-allowed"
                                : "text-gray-600 bg-white hover:bg-gray-50"
                                }`}
                        >
                            Host tools
                        </button>
                        <HostTurnControls gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                        {hostToolsOpen && (
                            <>
                                <TurnTimerSelect gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                {gameState.status === "PLAYING" && !gameState.demoMode && (
                                    <div className="w-full sm:w-80"><AddSeatForm late disabled={actionsDisabled} sendAction={sendAction} /></div>
                                )}
                                <button
                                    onClick={handleDeferTurn}
                                    disabled={actionsDisabled || isFinalTurn}
                                    title="The current player goes to the back of the line and plays later."
                                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${actionsDisabled || isFinalTurn
                                        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                        : "border-festive-gold/40 text-festive-gold hover:bg-festive-gold/10"
                                        }`}
                                >
                                    Let current player go last
                                </button>
                                {gameState.undoLabel && (
                                    <button
                                        onClick={handleUndo}
                                        disabled={actionsDisabled}
                                        data-testid="undo-move"
                                        title={gameState.undoLabel}
                                        className={`text-xs font-bold px-3 py-1.5 rounded-lg border max-w-xs truncate ${actionsDisabled
                                            ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                            : "border-sky-300 text-sky-800 hover:bg-sky-50"
                                            }`}
                                    >
                                        Undo: {gameState.undoLabel}
                                    </button>
                                )}
                                <button
                                    onClick={handleForceEndGame}
                                    disabled={actionsDisabled}
                                    className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${actionsDisabled
                                        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                        : "border-festive-red/40 text-festive-red hover:bg-festive-red/10"
                                        }`}
                                >
                                    End Game
                                </button>
                                {gameState.demoMode && (
                                    <button
                                        onClick={stopDemoGame}
                                        disabled={actionsDisabled}
                                        className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${actionsDisabled
                                            ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                            : "border-amber-300 text-amber-900 bg-amber-100 hover:bg-amber-200"
                                            }`}
                                    >
                                        Stop Demo
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}
                {gameState.demoMode && (
                    <div className="max-w-7xl mx-auto mt-3">
                        <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 inline-block">
                            Demo mode: bots play automatically. When it is your turn, click a wrapped gift to unwrap, or steal an opened gift.
                        </p>
                    </div>
                )}
                <StuckTurnBanner
                    gameState={gameState}
                    playerId={playerId}
                    canManage={canManage}
                    actionsDisabled={actionsDisabled}
                    sendAction={sendAction}
                />
                <AwayVotePanel
                    gameState={gameState}
                    actionsDisabled={actionsDisabled}
                    sendAction={sendAction}
                />
                <AutoPlayNotice
                    gameState={gameState}
                    playerId={playerId}
                    actionsDisabled={actionsDisabled}
                    sendAction={sendAction}
                />
                {isMyTurn && isFinalTurn && (
                    <div className="max-w-7xl mx-auto mt-3">
                        <p className="text-xs font-bold text-festive-red-dark bg-festive-gold/10 border border-festive-gold/30 rounded-xl px-3 py-2">
                            Final turn: swap your gift for any opened gift that isn't locked, or keep yours. Either way, the game ends.
                        </p>
                    </div>
                )}
                {isMyTurn && gameState.status === "PLAYING" && (
                    <div className="max-w-7xl mx-auto mt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-festive-gold/10 border border-festive-gold/30 rounded-xl px-3 py-2">
                            <p className="text-xs font-bold text-festive-red-dark">
                                {gameState.lastSteal?.victimId === playerId
                                    ? "Your gift was stolen! Unwrap a new one or steal a different opened gift (no instant steal-backs)."
                                    : "Your turn. Unwrap a gift or steal an opened one."}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                            {!gameState.players.find(p => p.id === playerId)?.autoPlay && <button
                                type="button"
                                data-testid="turn-step-away"
                                onClick={() => playerId && handleSetAutoPlay(playerId, true)}
                                disabled={actionsDisabled}
                                title="The other players will vote on your moves until you're back."
                                className="text-xs font-bold px-3 py-1.5 rounded-lg border border-festive-gold/40 text-festive-red-dark bg-white hover:bg-festive-gold/10"
                            >
                                Can't play now? Step away
                            </button>}
                            {!wrappedInView && (
                                <button
                                    type="button"
                                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-festive-green text-white hover:bg-festive-green/90"
                                    onClick={() => {
                                        wrappedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                    }}
                                >
                                    Jump to wrapped gifts
                                </button>
                            )}
                            </div>
                        </div>
                    </div>
                )}
            </header>

            <main className="max-w-7xl mx-auto px-4 md:px-6 pb-28 lg:pb-4 grid grid-cols-1 lg:grid-cols-4 gap-6 md:gap-8">
                {/* Main Content Area */}
                <div className="lg:col-span-3 space-y-8 md:space-y-12">
                    <div className="flex items-center justify-end gap-1" role="group" aria-label="Board view">
                        {(["table", "list"] as const).map(v => (
                            <button
                                key={v}
                                type="button"
                                data-testid={`view-${v}`}
                                aria-pressed={view === v}
                                onClick={() => chooseView(v)}
                                className={`text-xs font-bold px-3 py-1.5 rounded-lg border ${view === v ? "bg-gray-800 text-white border-gray-800" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
                            >
                                {v === "table" ? "Table" : "List"}
                            </button>
                        ))}
                    </div>
                    {view === "table" ? (
                        <TableView
                            gameState={gameState}
                            playerId={playerId}
                            lookOf={lookOf}
                            isMyTurn={isMyTurn}
                            actionsDisabled={actionsDisabled}
                            stealCheck={stealCheck}
                            onUnwrap={handleUnwrap}
                            onSteal={handleSteal}
                            onShake={shakeGift}
                            shakes={shakes}
                            shakeFeel={shakeFeel}
                        />
                    ) : (<>
                    {/* Unwrapped Gifts Section */}
                    <section>
                        <div className="flex items-center justify-between mb-6 md:mb-8">
                            <h3 className="text-2xl font-black text-gray-800 flex items-center gap-3">
                                <Zap className="w-7 h-7 text-festive-gold" />
                                Opened Gifts
                            </h3>
                            <div className="flex items-center gap-2 text-xs font-bold text-gray-600 uppercase bg-gray-50 px-3 py-1.5 rounded-full">
                                <Info className="w-4 h-4" />
                                {unwrappedGifts.length} items revealed
                            </div>
                        </div>

                        <div className={`grid ${unwrappedGridCols} ${unwrappedGridAlign} gap-4 md:gap-6`}>
                            {unwrappedGifts.length === 0 ? (
                                <div className="col-span-full w-full py-12 md:py-16 text-center border-4 border-dashed border-gray-100 rounded-3xl">
                                    <p className="text-gray-600 font-bold text-lg">
                                        {isMyTurn
                                            ? "No gifts opened yet. Pick a wrapped gift to unwrap."
                                            : `No gifts opened yet. Waiting for ${activePlayer?.name || "the current player"}...`}
                                    </p>
                                </div>
                            ) : (
                                unwrappedGifts.map(gift => {
                                    const owner = gameState.players.find(p => p.id === gift.ownerId);
                                    const { can: canSteal, why: stealDisabledLabel } = stealCheck(gift);
                                    return (
                                        <div key={gift.id} className="relative group">
                                            <GiftCard
                                                look={lookOf(gift.id)}
                                                gift={gift}
                                                onClick={() => handleSteal(gift.id)}
                                                canInteract={canSteal}
                                                actionLabel={isFinalTurn ? "Swap" : "Steal"}
                                                disabledLabel={stealDisabledLabel}
                                                moment={giftMoments.get(gift.id)}
                                            />
                                            {giftMoments.get(gift.id)?.kind === "unwrapped" && (
                                                <ConfettiBurst burstKey={giftMoments.get(gift.id)!.key} />
                                            )}
                                            <div className="mt-3 flex items-center justify-center gap-2">
                                                <motion.div
                                                    key={owner?.id ?? "none"}
                                                    initial={{ scale: 0, rotate: -90 }}
                                                    animate={{ scale: 1, rotate: 0 }}
                                                    transition={{ type: "spring", stiffness: 400, damping: 15 }}
                                                    className="w-6 h-6"
                                                >
                                                    <PersonAvatar color={playerColor(gameState.players.findIndex(p => p.id === owner?.id))} className="w-6 h-6 rounded-full" />
                                                </motion.div>
                                                <span
                                                    data-testid="opened-owner-name"
                                                    title={owner?.name || ""}
                                                    className="text-xs font-bold text-gray-500 max-w-[9rem] truncate"
                                                >
                                                    {owner?.name}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </section>

                    {/* Wrapped Gifts Section */}
                    <section
                        id="wrapped-gifts"
                        ref={(node) => {
                            wrappedRef.current = node;
                        }}
                        className="pt-6 md:pt-8 border-t border-gray-100 scroll-mt-28 md:scroll-mt-24"
                    >
                        <h3 className="text-2xl font-black text-gray-800 mb-8 flex items-center gap-3">
                            <ArrowRight className="w-7 h-7 text-festive-red" />
                            Wrapped Gifts
                        </h3>
                        <div className={`grid ${wrappedGridCols} ${wrappedGridAlign} gap-4 md:gap-6`}>
                            {wrappedGifts.map((gift, idx) => (
                                <GiftCard
                                    look={lookOf(gift.id)}
                                    key={gift.id}
                                    index={idx}
                                    gift={gift}
                                    onShake={gameState.status === "ENDED" || actionsDisabled ? undefined : () => shakeGift(gift.id)}
                                    shakenAt={shakes[gift.id]}
                                    feel={shakeFeel?.giftId === gift.id ? shakeFeel : null}
                                    onClick={() => handleUnwrap(gift.id)}
                                    canInteract={isMyTurn && !actionsDisabled && !isFinalTurn}
                                    actionLabel="Unwrap"
                                    disabledLabel={actionsDisabled ? "Reconnecting..." : isFinalTurn ? "Final turn" : (isMyTurn ? undefined : "Not your turn")}
                                />
                            ))}
                        </div>
                    </section>
                    </>)}
                </div>

                {/* Desktop: a rail that stays in view, players on top and the running log filling the rest. */}
                <aside
                    data-testid="desktop-rail"
                    className="hidden lg:flex lg:col-span-1 flex-col gap-4 sticky self-start"
                    style={{ top: headerHeight + 16, height: `calc(100vh - ${headerHeight + 32}px)` }}
                >
                    <div className="card-festive !p-4 shrink-0 max-h-[50%] flex flex-col min-h-0" data-testid="rail-players">
                        <div className="flex items-center justify-between gap-2 mb-3 border-b pb-3">
                            <h4 className="font-black text-lg text-festive-green">Players</h4>
                            {gameState.turnOrder.length > upNext.length && (
                                <button
                                    type="button"
                                    data-testid="rail-players-toggle"
                                    onClick={() => setShowAllPlayers(v => !v)}
                                    className="text-xs font-bold text-gray-500 hover:text-gray-800"
                                >
                                    {showAllPlayers ? "Show fewer" : `Show all ${gameState.turnOrder.length}`}
                                </button>
                            )}
                        </div>
                        <div className="overflow-y-auto min-h-0 space-y-2 pr-1">
                            {(showAllPlayers ? gameState.turnOrder : upNext).map(pid => renderPlayerRow(pid, true))}
                        </div>
                    </div>
                    <div className="card-festive !p-4 flex-1 min-h-0 flex flex-col">
                        <ActivityLog events={gameState.events ?? []} variant="bare" showFilter fill />
                    </div>
                </aside>
            </main>
            <AnimatePresence>
                {revealGift && (
                    <UnwrapReveal
                        key={reveal!.key}
                        gift={revealGift}
                        look={lookOf(revealGift.id)}
                        ownerName={gameState.players.find(p => p.id === revealGift.ownerId)?.name ?? "Someone"}
                        isMine={revealGift.ownerId === playerId}
                        onDone={closeReveal}
                    />
                )}
            </AnimatePresence>
            {/* Phones and tablets: players and the log live in a drawer. */}
            <ActivityDrawer
                events={gameState.events ?? []}
                players={gameState.turnOrder.map(pid => renderPlayerRow(pid, false))}
            />
        </div>
    );
};
