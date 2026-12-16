import { useEffect, useMemo, useRef, useState } from 'react';
import { siteAddress } from '../context/lastGame';
import { getSeatToken } from '../context/seatToken';
import { useGame } from '../context/GameContext';
import { TableView, type StealCheck } from './TableView';
import { TurnOrder } from './TurnOrder';
import { stealsPerGiftOf, type Gift, type RipShare, type TugShare } from '../../shared/protocol';
import { ActivityLog } from './ActivityLog';
import { ActivityDrawer } from './ActivityDrawer';
import { Unwrap3DReveal } from './Unwrap3DReveal';
import { loadUnwrapScene, prepareWrappedGifts } from './unwrap3d/prepare';
import { StealSplash } from './StealSplash';
import { flairFromEvents } from '../../shared/stealFlair';
import type { StealTug } from './StealReveal';
import { endedOnAMove, newestGameEvent, pickStealReveal, type StolenMoment } from './stealBeats';
import { giftLookAt, giftLookIndex } from './giftLook';
import { displayGiftText } from '../../shared/text';
import { AddSeatForm } from './LobbyExtras';
import { ConfettiRain, EventTicker, PatternBackdrop } from './fx';
import { PlayerRow } from './PlayerRow';
import { askToRename } from './renamePrompt';
import { AutoPlayNotice, AwayVotePanel, StuckTurnBanner } from './StuckTurn';
import { PracticeControls } from './PracticeControls';
import { useGiftMoments } from './useGiftMoments';
import { useGameSounds } from '../audio/useGameSounds';
import { SoundToggle } from '../audio/SoundToggle';
import { ThemeToggle } from './ThemeToggle';
import { HowItWorksButton } from './HowItWorks';
import { EndAwards } from './EndAwards';
import { ResultsExport } from './ResultsExport';
import { TopicBanner, TopicEditor } from './TopicBanner';
import { EndDelivery, GiftThumb, ShopLink } from './EndDelivery';
import { RoomPicker } from './RoomPicker';
import { GiversOnOpenToggle, HostTurnControls, TurnCountdown, TurnTimerSelect } from './TurnTimer';
import { BackupTools } from './BackupTools';
import { askConfirm } from './confirm';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ElephantMascot } from './ElephantMascot';
import { onTheWayBack } from './boomerangMode';

const NO_GIFTS: never[] = [];
/** The longest the board waits for the game's last reveal before showing the end screen anyway. */
const END_HOLD_MAX_MS = 15000;

export const GameBoard = () => {
    const { gameState, playerId, sendAction, leaveGame, isAdmin, isCoAdmin, isConnected, connectionError, actionError, clearActionError, requestSeatLink, shakeGift, shakes, shakeFeel, onPresence, sendPresence } = useGame();
    const [hostToolsOpen, setHostToolsOpen] = useState(false);
    const hostToolsRef = useRef<HTMLDivElement | null>(null);
    const hostToolsButtonRef = useRef<HTMLButtonElement | null>(null);
    // The host tools panel closes on a click elsewhere or Escape (focus goes back to its button). An
    // Escape that something inside already used (cancelling Add a late arrival, say) leaves it open.
    useEffect(() => {
        if (!hostToolsOpen) return;
        const onPointer = (e: PointerEvent) => { if (!hostToolsRef.current?.contains(e.target as Node)) setHostToolsOpen(false); };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            setHostToolsOpen(false);
            if (hostToolsRef.current?.contains(document.activeElement)) hostToolsButtonRef.current?.focus();
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
    }, [hostToolsOpen]);
    const [showAllPlayers, setShowAllPlayers] = useState(false);
    const headerRef = useRef<HTMLElement | null>(null);
    const [headerHeight, setHeaderHeight] = useState(140);
    const giftMoments = useGiftMoments(gameState?.gifts ?? NO_GIFTS);
    // The newest unwrap gets the big reveal (a newer one replaces it).
    let newestUnwrap: { giftId: string; key: number } | null = null;
    for (const [giftId, m] of giftMoments) {
        if (m.kind === 'unwrapped' && (!newestUnwrap || m.key > newestUnwrap.key)) newestUnwrap = { giftId, key: m.key };
    }
    // The newest steal gets one too (only a real steal in play: see pickStealReveal).
    const stolenMoments: StolenMoment[] = [];
    for (const [giftId, m] of giftMoments) if (m.kind === 'stolen' && m.from && m.to) stolenMoments.push({ giftId, key: m.key, from: m.from, to: m.to });
    const lastGameEvent = newestGameEvent(gameState?.events);
    const newestSteal = pickStealReveal(stolenMoments, lastGameEvent);
    // One reveal at a time: whichever happened last replaces the other.
    const [reveal, setReveal] = useState<{ giftId: string; key: number } | null>(null);
    const [stealShow, setStealShow] = useState<StolenMoment | null>(null);
    // The end screen's undo asks on the page (a browser pop-up can be blocked, which cancels it silently).
    const [confirmEndUndo, setConfirmEndUndo] = useState(false);
    // Asked with the safe choice focused. Once it's drawn: focused while the click on Undo is still
    // being handled, Safari can let the focus go again.
    const undoCancelRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!confirmEndUndo) return;
        const f = requestAnimationFrame(() => undoCancelRef.current?.focus());
        return () => cancelAnimationFrame(f);
    }, [confirmEndUndo]);
    const [revealedKey, setRevealedKey] = useState(0);
    const newestMoment = newestSteal && (!newestUnwrap || newestSteal.key > newestUnwrap.key) ? newestSteal : newestUnwrap;
    if (newestMoment && newestMoment.key > revealedKey) {
        setRevealedKey(newestMoment.key);
        setReveal(newestMoment === newestSteal ? null : newestMoment);
        setStealShow(newestMoment === newestSteal ? newestSteal : null);
    }
    // Each closes only its own: one fading out (still mounted for its exit, its timers live) mustn't
    // close a newer one that's just come up. (One per key, so it's the same function while it plays.)
    const revealKey = reveal?.key, stealKey = stealShow?.key;
    const closeReveal = useMemo(() => () => setReveal(r => r?.key === revealKey ? null : r), [revealKey, setReveal]);
    const closeSteal = useMemo(() => () => setStealShow(s => s?.key === stealKey ? null : s), [stealKey, setStealShow]);
    // A steal's splash and its sound: StealSplash (shared with the dev room's table).
    const reducedMotion = !!useReducedMotion();
    // The 3D unwrap: fetch its scene now, and work out each still-wrapped gift's paper ahead of time
    // (in a worker, one gift after another), so whichever is opened is ready to tear.
    const wrappedKey = (gameState?.gifts ?? NO_GIFTS as Gift[]).filter(g => !g.isUnwrapped).map(g => `${g.id}:${g.wrap?.shape ?? 'box'}`).join(',');
    useEffect(() => {
        if (reducedMotion || !wrappedKey) return;
        void loadUnwrapScene();
        void prepareWrappedGifts(wrappedKey.split(',').map(k => {
            const [id, shape] = k.split(':');
            return { id, wrap: { shape: shape as NonNullable<Gift['wrap']>['shape'], size: 'shoebox' as const } };
        }));
    }, [reducedMotion, wrappedKey]);
    // The move that ends the game (the last word's swap, say) plays out on the board before the end
    // screen takes over. Reopening a finished game has no move to play, and a host's End Game (or keeping
    // your gift) isn't one, so those go straight there.
    const ended = gameState?.status === "ENDED";
    const finishingLastMove = ended && endedOnAMove(lastGameEvent) && (!!stealShow || !!reveal);
    const gameOver = ended && !finishingLastMove;
    // Never stuck on the board: if a reveal doesn't report back, the end screen comes anyway.
    useEffect(() => {
        if (!finishingLastMove) return;
        const t = window.setTimeout(() => { setStealShow(null); setReveal(null); }, END_HOLD_MAX_MS);
        return () => window.clearTimeout(t);
    }, [finishingLastMove]);
    useGameSounds(gameState, playerId, giftMoments, gameOver);

    // The desktop rail sits just under the pinned header, whose height changes with its notices.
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
        // The last move's animation still plays over the table after the game ends.
        : gameState.status === "ENDED"
            ? "That's the game!"
        : !gameState.activePlayerId
            ? "Waiting for turn..."
            : onTheWayBack(gameState)
                ? (isMyTurn ? "Your Move: Steal or Keep" : `${activePlayerName}: Steal or Keep`)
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

    const handleUndo = async () => {
        const label = gameState.undoLabel;
        if (!label) return;
        const ok = await askConfirm({ title: "Undo the last move for everyone?", message: label, confirmLabel: "Yes, undo" });
        if (!ok) return;
        sendAction({ type: "UNDO", expectLabel: label });
    };

    const handleForceEndGame = async () => {
        const ok = await askConfirm({ title: "End the game for everyone?", message: "You cannot undo this.", confirmLabel: "End the game", danger: true });
        if (!ok) return;
        sendAction({ type: "FORCE_END_GAME" });
    };
    const handleLeave = async () => {
        const me = gameState.players.find(p => p.id === playerId);
        const midGame = gameState.status === "PLAYING" || gameState.status === "FINAL_STEAL";
        if (midGame && me && !me.isBot && !me.hostOnly) {
            // Leaving mid-game would stall your turns, so it steps you away: everyone else votes for you.
            // The ways back, to copy now: the invite link (on this device), and your personal link (anywhere).
            const gameId = new URLSearchParams(window.location.search).get("game") ?? "";
            const seat = gameId ? getSeatToken(gameId) : "";
            const invite = gameId ? `${window.location.origin}/?game=${encodeURIComponent(gameId)}` : "";
            const links = [
                ...(invite ? [{ label: "Invite link", url: invite, testId: "leave-invite-link", note: "Open it on this device to come back." }] : []),
                ...(invite && seat ? [{ label: "Your personal link", url: `${invite}&seat=${encodeURIComponent(seat)}`, testId: "leave-personal-link", note: "Open it on any device to play as you. Keep it private: anyone with it can play as you." }] : []),
            ];
            const ok = await askConfirm({
                title: "Leave the game?",
                message: links.length
                    ? "While you are away, the other players vote on your moves, so the game does not wait for you. To come back, open one of these links."
                    : gameState.demoMode
                    ? "While you are away, the other players vote on your moves, so the game does not wait for you. To come back, open the invite link on this device. On a different device, open your personal link."
                    : `While you are away, the other players vote on your moves, so the game does not wait for you. To come back, go to ${siteAddress()} again on this device: the front page has a Rejoin button. On a different device, open your personal link.`,
                links,
                confirmLabel: "Leave",
                cancelLabel: "Stay",
            });
            if (!ok) return;
            if (!me.autoPlay) sendAction({ type: "SET_AUTO_PLAY", targetPlayerId: me.id, enabled: true });
            leaveGame({ away: true });
            return;
        }
        const ok = await askConfirm({ title: "Leave this game?", message: "You can rejoin using the invite link.", confirmLabel: "Leave", cancelLabel: "Stay" });
        if (!ok) return;
        leaveGame();
    };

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
            onRename={(player, isMe) => askToRename(sendAction, player, isMe)}
        />
    );
    const isFinalTurn = gameState.status === "FINAL_STEAL";
    // Who just robbed you (the newest steal of your gift), for the "… stole your gift!" line.
    const robbedBy = gameState.lastSteal?.victimId === playerId
        ? gameState.players.find(p => p.id === [...gameState.events].reverse().find(e => e.type === "STOLEN" || e.type === "SWAPPED")?.actorId)?.name
        : undefined;
    const myGift = gameState.gifts.find(g => g.ownerId === playerId);
    const iHoldAGift = !!myGift;
    const connectedPlayers = new Set(gameState.connectedPlayerIds ?? []);

    /** Whether you can steal (or, on the final turn, swap for) this opened gift, and if not, why. */
    const stealCheck = (gift: Gift): StealCheck => {
        const justTakenFromMe = gameState.lastSteal?.giftId === gift.id && gameState.lastSteal?.victimId === playerId;
        // Boomerang mode's way back: a locked gift stays put (yours too).
        const pass = gameState.reversePass && isFinalTurn ? gameState.reversePass : null;
        const mineLocked = !!pass && !!myGift && myGift.stealsLeft <= 0;
        const eligible = !isFinalTurn || gameState.swapTargets?.includes(gift.id) === true;
        const ownBack = !!gameState.noOwnGift && !!playerId && gift.submittedById === playerId;
        const can = isMyTurn && !actionsDisabled && gift.ownerId !== playerId && gift.stealsLeft > 0
            && !justTakenFromMe && !mineLocked && eligible && !ownBack && (!isFinalTurn || iHoldAGift);
        const why = !isMyTurn ? "Not your turn"
            : actionsDisabled ? "Reconnecting..."
            : gift.ownerId === playerId ? "Yours"
            : gift.stealsLeft <= 0 ? "Locked"
            : justTakenFromMe ? "Just taken from you"
            : mineLocked ? "Yours is locked"
            : ownBack ? "You brought it"
            : isFinalTurn && gameState.giversOnOpen && myGift?.submittedById === gift.ownerId ? "They brought yours"
            : "Not available";
        return { can, why };
    };

    const revealGift = reveal ? gameState.gifts.find(g => g.id === reveal.giftId && g.isUnwrapped) : undefined;
    // Ripping it open: the opener shares it, and everyone else's reveal follows theirs.
    const revealId = revealGift?.id, revealOwner = revealGift?.ownerId;
    const shareRip = (rip: RipShare) => {
        if (revealId) sendPresence({ kind: 'rip', pointer: 'mouse', giftId: revealId, rip });
    };
    const ripFeed = (listener: (r: RipShare) => void) => onPresence(msg => {
        if (msg.kind === 'rip' && msg.rip && msg.playerId === revealOwner && msg.giftId === revealId) listener(msg.rip);
    });
    const stealGift = stealShow ? gameState.gifts.find(g => g.id === stealShow.giftId && g.isUnwrapped) : undefined;
    // A steal's snatch by hand: the thief grabs the gift and rips it away (the one robbed just watches: it's
    // gone). Only with the thief here (not a bot or away); not for a swap, or once the game's over.
    const stealTug = ((): StealTug | undefined => {
        if (!stealShow || gameState.status === 'ENDED' || gameState.events.at(-1)?.type !== 'STOLEN') return undefined;
        const thief = gameState.players.find(p => p.id === stealShow.to);
        if (!thief || thief.isBot || thief.autoPlay) return undefined;
        const me = stealShow.to === playerId ? 'thief' : stealShow.from === playerId ? 'victim' : 'other';
        const giftId = stealShow.giftId, thiefId = stealShow.to;
        return {
            me,
            keeper: me === 'thief',
            send: me === 'thief' ? (tug: TugShare) => sendPresence({ kind: 'tug', pointer: 'mouse', giftId, tug }) : undefined,
            feed: listener => onPresence(msg => {
                if (msg.kind === 'tug' && msg.tug && msg.giftId === giftId && msg.playerId === thiefId) listener(msg.tug);
            }),
        };
    })();
    const lookIndex = giftLookIndex(gameState.gifts.map(g => g.id), gameState.status !== "LOBBY");
    const lookOf = (giftId: string) => giftLookAt(lookIndex.get(giftId) ?? 0);
    // Who brought a gift, once the server says (at the end, or on opening when the host turns that on).
    const giverName = (id: string | null) => !id ? null : id === playerId ? "you" : gameState.players.find(p => p.id === id)?.name ?? null;
    const giverLine = (gift: Gift) => {
        const name = giverName(gift.submittedById);
        if (!name) return null;
        // Opening the gift you brought yourself happens; say so instead of "From <the opener>".
        if (gift.submittedById === gift.ownerId) return name === "you" ? "Your own gift!" : `${name}'s own gift!`;
        return name === "you" ? "You brought this one!" : `From ${name}`;
    };
    const lastMove = [...(gameState.events ?? [])].reverse().find(e => ["UNWRAPPED", "STOLEN", "SWAPPED", "PASSED_FINAL"].includes(e.type));
    const lastMoveByBot = !!lastMove?.actorId && !!gameState.players.find(p => p.id === lastMove.actorId)?.isBot;
    if (gameOver) {
        return (
            <div className="relative min-h-screen bg-festive-white flex items-center justify-center p-4">
                <PatternBackdrop />
                <ConfettiRain />
                <motion.div
                    initial={{ opacity: 0, scale: 0.85, y: 30 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: "spring", stiffness: 180, damping: 18 }}
                    className="relative z-10 max-w-3xl w-full panel-solid text-center"
                >
                    <div className="flex justify-end gap-2 -mt-2 -mr-2 mb-2 sm:m-0 sm:absolute sm:top-4 sm:right-4"><ThemeToggle /><SoundToggle /></div>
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
                        {/* The game's own elephant, not a trophy: nobody wins a gift swap. */}
                        <span data-testid="end-mascot" aria-hidden className="inline-flex"><ElephantMascot className="w-28 h-auto drop-shadow-lg" /></span>
                    </motion.div>
                    {/* Room below the line: the shimmer paints the letters with a background clipped to the
                        line box, which cut off the g's tail. */}
                    <h1 className="text-4xl sm:text-5xl font-black leading-[1.2] pb-[0.15em] mb-5 text-shimmer">The Exchange is Complete!</h1>
                    {/* The host's topic, as a plain line under the title: the game is over, so it's no notice. */}
                    <TopicBanner gameState={gameState} quiet className="-mt-3 mb-6 mx-auto max-w-xl" />
                    <EndAwards gameState={gameState} playerId={playerId} />

                    {gameState.players.find(p => p.id === playerId)?.hostOnly && (
                        <p data-testid="end-hosted" className="mb-8 text-sm text-gray-700">You hosted this one, so you brought no gift and take none home. Thanks for running it!</p>
                    )}
                    <EndDelivery gameState={gameState} playerId={playerId} sendAction={sendAction} disabled={actionsDisabled} />
                    {gameState.details?.notes && (
                        <div data-testid="end-notes" className="mb-8 mx-auto max-w-xl text-sm text-gray-700">
                            <span className="font-bold text-gray-900">What happens next:</span> {gameState.details.notes}
                        </div>
                    )}

                    {/* Who took home what: a plain two-column list with rules between the rows, not a box per gift. */}
                    <h2 className="sr-only">Who took what</h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 border-t border-gray-200">
                        {gameState.gifts.map((g, idx) => {
                            const owner = gameState.players.find(p => p.id === g.ownerId);
                            const from = giverName(g.submittedById);
                            return (
                                <motion.div
                                    key={g.id}
                                    initial={{ opacity: 0, y: 24, rotateX: -60 }}
                                    animate={{ opacity: 1, y: 0, rotateX: 0 }}
                                    transition={{ delay: 0.5 + idx * 0.12, type: "spring", stiffness: 260, damping: 20 }}
                                    className="py-3 border-b border-gray-200 flex items-center gap-4 text-left"
                                >
                                    <GiftThumb gift={g} />
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-gray-500 uppercase">{owner?.name || "Not taken"}</p>
                                        <p className="font-bold text-gray-800 [overflow-wrap:anywhere]">{displayGiftText(g.description)}</p>
                                        {from && <p data-testid="end-gift-giver" className="text-sm text-gray-600 [overflow-wrap:anywhere]">from {from}</p>}
                                        <ShopLink gift={g} />
                                    </div>
                                </motion.div>
                            );
                        })}
                    </div>

                    {/* Taking back the move that ended it (a person's: a bot would only make its move again). */}
                    {canManage && gameState.undoLabel && !lastMoveByBot && (
                        <div className="mt-10 text-sm text-gray-500" data-testid="end-undo">
                            {!confirmEndUndo ? (
                                <p>
                                    Wrong click at the end?{" "}
                                    <button
                                        type="button"
                                        data-testid="undo-move"
                                        onClick={() => { clearActionError(); setConfirmEndUndo(true); }}
                                        className="font-bold text-sky-700 underline underline-offset-2 hover:text-sky-900"
                                    >
                                        Undo: {gameState.undoLabel}
                                    </button>
                                </p>
                            ) : (
                                <p
                                    className="flex flex-wrap items-center justify-center gap-2"
                                    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setConfirmEndUndo(false); } }}
                                >
                                    <span>Undo it for everyone? The game goes back to the last turn.</span>
                                    <button
                                        type="button"
                                        data-testid="undo-confirm"
                                        onClick={() => { setConfirmEndUndo(false); sendAction({ type: "UNDO", expectLabel: gameState.undoLabel ?? undefined }); }}
                                        className="font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-full px-3 py-1"
                                    >
                                        Yes, undo
                                    </button>
                                    <button type="button" ref={undoCancelRef} data-testid="undo-cancel" onClick={() => setConfirmEndUndo(false)} className="font-bold text-gray-700 underline underline-offset-2 px-2 py-1">
                                        Cancel
                                    </button>
                                </p>
                            )}
                        </div>
                    )}
                    {/* Why an undo (or anything else) didn't happen: the game screen has this banner; the end needs it too. */}
                    {actionError && (
                        <div className="mt-4 mx-auto max-w-xl flex items-start justify-between gap-3 text-left text-sm font-semibold text-festive-red bg-festive-red/10 border border-festive-red/30 rounded-xl px-3 py-2">
                            <p role="status" aria-live="polite">{actionError}</p>
                            <button type="button" onClick={clearActionError} className="shrink-0 text-sm font-bold px-2.5 py-1.5 rounded-lg border border-festive-red/30 hover:bg-paper/60" aria-label="Dismiss error">
                                Dismiss
                            </button>
                        </div>
                    )}
                    <ResultsExport gameState={gameState} playerId={playerId} />
                    {canLink && !gameState.demoMode && (
                        <div className="mt-10 mx-auto max-w-xl">
                            <BackupTools gameState={gameState} disabled={actionsDisabled} />
                        </div>
                    )}
                    {/* The game is over: a way out, not a nudge to go again. */}
                    <a href="/" className="mt-12 mx-auto w-fit flex items-center px-5 py-2.5 rounded-xl border border-gray-300 font-bold text-gray-700 hover:bg-gray-50" data-testid="back-home">
                        Back to the home page
                    </a>
                </motion.div>
            </div>
        );
    }

    return (
        // --header-h: the pinned header's height. The table is capped so it, the turn order above it and the
        // gift panel under it (about 9rem together) all fit under the header, even with Safari's bars showing.
        <div className="min-h-screen bg-festive-white pb-20 lg:pb-0" style={{ '--header-h': `${headerHeight}px` } as React.CSSProperties}>
            <EventTicker events={gameState.events} />
            {/* Header / Stats Overlay */}
            {/* Pinned on tablets and up; on phones the header plus its notices would cover most of the screen. */}
            <header ref={headerRef} className="relative md:sticky top-0 z-[51] glass border-b border-white/20 px-4 py-2 md:px-6 mb-4">
                {!isConnected && (
                    <div className="max-w-7xl mx-auto mb-3">
                        <p role="status" aria-live="polite" className="text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            {connectionError || (gameState.demoMode ? "You are not connected to the game. Refresh the page, or open the invite link again." : `You are not connected to the game. Refresh the page, or come back later: go to ${siteAddress()} and tap Rejoin.`)}
                        </p>
                    </div>
                )}
                {actionError && (
                    <div className="max-w-7xl mx-auto mb-3 flex items-start justify-between gap-3 text-sm font-semibold text-festive-red bg-festive-red/10 border border-festive-red/30 rounded-xl px-3 py-2">
                        <p role="status" aria-live="polite">{actionError}</p>
                        <button
                            type="button"
                            onClick={clearActionError}
                            className="shrink-0 text-sm font-bold px-2.5 py-1.5 rounded-lg border border-festive-red/30 hover:bg-paper/60"
                            aria-label="Dismiss error"
                        >
                            Dismiss
                        </button>
                    </div>
                )}
                {/* One row: the game, whose turn it is, and a few quiet controls. */}
                <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex items-center gap-2 min-w-0">
                        {/* The mark goes home, the way Leave does (same warning; mid-game it steps you away). A new tab just opens the front page. */}
                        <a
                            href="/"
                            data-testid="home-link"
                            aria-label="White Elephant Jam home"
                            onClick={e => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                                e.preventDefault();
                                void handleLeave();
                            }}
                            className="flex items-center gap-2 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-festive-red"
                        >
                            <ElephantMascot className="w-9 h-auto shrink-0 -rotate-3 drop-shadow-sm" />
                            {/* Phones: just the mark, so the controls fit on the same row. */}
                            <h2 className="text-lg font-black text-gray-800 tracking-tight whitespace-nowrap max-sm:sr-only">White Elephant <span className="text-festive-red">Jam</span></h2>
                        </a>
                        {gameState.demoMode && (
                            <span
                                data-testid="demo-tag"
                                title={playerId && gameState.turnOrder.includes(playerId)
                                    ? "Demo: bots play automatically. On your turn, tap a wrapped gift to unwrap it, or an opened gift to steal it."
                                    : "Demo: bots play automatically."}
                                className="text-xs font-bold uppercase tracking-wide text-amber-800 bg-amber-100 rounded-full px-2 py-0.5"
                            >
                                Demo
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-3 order-last w-full justify-center md:order-none md:w-auto">
                        {/* No exit animation: the previous player's "Your Turn!" must disappear at once. */}
                        <motion.div
                            key={`${gameState.activePlayerId}-${gameState.status}`}
                            initial={{ opacity: 0, y: -10, scale: isMyTurn ? 0.7 : 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ type: "spring", stiffness: 420, damping: isMyTurn ? 14 : 26 }}
                            className={`flex shrink-0 items-center gap-2 px-4 py-1 rounded-full ${isMyTurn ? "bg-festive-gold/15 ring-2 ring-festive-gold animate-glow" : "bg-gray-100"}`}
                        >
                            <span role="status" aria-atomic="true" data-testid="turn-label" className={`whitespace-nowrap text-base font-bold ${isMyTurn ? "text-festive-red-dark" : "text-gray-600"}`}>
                                {turnLabel}
                            </span>
                            <TurnCountdown gameState={gameState} isMine={isMyTurn} />
                        </motion.div>
                        {isMyTurn && gameState.status === "FINAL_STEAL" && (
                            <motion.button
                                initial={{ scale: 0.8, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                onClick={handlePass}
                                disabled={actionsDisabled}
                                className={`px-4 py-1.5 rounded-full text-sm font-bold flex items-center gap-2 ${actionsDisabled
                                    ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                    : "bg-festive-green text-white hover:bg-festive-green/90"
                                    }`}
                            >
                                {actionsDisabled ? "Reconnecting..." : "Keep My Gift"}
                            </motion.button>
                        )}
                        {isMyTurn && gameState.status === "PLAYING" && !gameState.players.find(p => p.id === playerId)?.autoPlay && (
                            <button
                                type="button"
                                data-testid="turn-step-away"
                                onClick={() => playerId && handleSetAutoPlay(playerId, true)}
                                disabled={actionsDisabled}
                                title="The other players will vote on your moves until you're back."
                                className="py-2 -my-2 text-sm sm:text-base font-semibold text-gray-600 underline underline-offset-2 hover:text-gray-800 disabled:opacity-50"
                            >
                                Can't play now? Step away
                            </button>
                        )}
                    </div>

                    {/* The panel hangs from this whole row's right edge, not the button's: on a phone the button
                        sits mid-row, and a panel as wide as the screen would run off its left side. On a phone it spans the
                        whole header instead (the header is what it is placed against there). */}
                    <div className="sm:relative flex items-center gap-0.5">
                        {canManage && (
                            <div ref={hostToolsRef}>
                                <button
                                    ref={hostToolsButtonRef}
                                    type="button"
                                    data-testid="host-tools-toggle"
                                    onClick={() => setHostToolsOpen(v => !v)}
                                    disabled={actionsDisabled}
                                    aria-expanded={hostToolsOpen}
                                    aria-controls="host-tools-panel"
                                    className={`text-base font-bold px-2.5 py-2 rounded-xl ${hostToolsOpen ? "bg-gray-100 text-gray-800" : "text-gray-600 hover:bg-gray-100"} disabled:text-gray-400`}
                                >
                                    Host tools
                                </button>
                                {hostToolsOpen && (
                                    // Floats over the page instead of pushing the table down.
                                    <div
                                        id="host-tools-panel"
                                        data-testid="host-tools-panel"
                                        className="absolute right-0 max-sm:left-2 max-sm:right-2 max-sm:w-auto top-full mt-1 z-[60] w-[min(92vw,26rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain rounded-2xl border border-gray-200 bg-paper shadow-xl p-3 flex flex-wrap items-center gap-2"
                                    >
                                        <TopicEditor gameState={gameState} playerId={playerId} disabled={actionsDisabled} sendAction={sendAction} />
                                        <HostTurnControls gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                <TurnTimerSelect gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                <GiversOnOpenToggle gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                <RoomPicker gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                <BackupTools gameState={gameState} disabled={actionsDisabled} compact />
                                {gameState.status === "PLAYING" && !gameState.demoMode && (
                                    <div className="w-full sm:w-80"><AddSeatForm late disabled={actionsDisabled} sendAction={sendAction} /></div>
                                )}
                                <button
                                    onClick={handleDeferTurn}
                                    disabled={actionsDisabled || isFinalTurn}
                                    title="The current player goes to the back of the line and plays later."
                                    className={`text-base font-bold px-3 py-1.5 rounded-lg border ${actionsDisabled || isFinalTurn
                                        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                        : "border-amber-800 text-amber-900 hover:bg-amber-50"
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
                                        className={`text-base font-bold px-3 py-1.5 rounded-lg border max-w-xs truncate ${actionsDisabled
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
                                    className={`text-base font-bold px-3 py-1.5 rounded-lg border ${actionsDisabled
                                        ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                        : "border-festive-red/40 text-festive-red hover:bg-festive-red/10"
                                        }`}
                                >
                                    End Game
                                </button>
                                    </div>
                                )}
                            </div>
                        )}
                        <HowItWorksButton details={gameState.details} turnLimitMs={gameState.turnTimer?.limitMs} stealsPerGift={stealsPerGiftOf(gameState)} boomerang={!!gameState.boomerang} noOwnGift={!!gameState.noOwnGift} demo={!!gameState.demoMode} quiet />
                        <ThemeToggle quiet />
                        <SoundToggle quiet />
                        <button
                            type="button"
                            onClick={handleLeave}
                            className="text-base font-bold px-2.5 py-2 rounded-xl text-gray-600 hover:bg-gray-100"
                            aria-label="Leave game"
                        >
                            Leave
                        </button>
                    </div>
                </div>

                <TopicBanner gameState={gameState} className="max-w-7xl mx-auto mt-2" />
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
                {/* Only when it says something the turn label doesn't. */}
                {isMyTurn && isFinalTurn && (
                    <p role="status" className="max-w-7xl mx-auto mt-1.5 text-center text-sm font-semibold text-festive-red-dark">
                        {onTheWayBack(gameState) && gameState.lastSteal?.victimId === playerId
                            ? `${robbedBy ?? "Someone"} stole your gift, and you got theirs! ${gameState.reversePass!.order.at(-1) === playerId
                                ? "This counts as your move for now, but you still get the final word at the end."
                                : "This counts as your turn on the way back, so you won't get another."} Steal a different gift that isn't locked (they get yours), or keep this one. You can't steal yours straight back.`
                            : onTheWayBack(gameState) && gameState.reversePass!.index === gameState.reversePass!.order.length - 1
                            ? "The final word is yours: steal any opened gift that isn't locked (they get yours, and the game ends), or keep yours to end it."
                            : onTheWayBack(gameState)
                            ? "Your move on the way back: steal any opened gift that isn't locked (they get yours, then they go next), or keep yours. Then play carries on back round the table."
                            : "Final turn: swap your gift for any opened gift that is not locked, or keep your gift. Then the game ends."}
                    </p>
                )}
                {isMyTurn && gameState.status === "PLAYING" && gameState.lastSteal?.victimId === playerId && (
                    <p role="status" className="max-w-7xl mx-auto mt-1.5 text-center text-sm font-semibold text-festive-red-dark">
                        {robbedBy ?? "Someone"} stole your gift! Unwrap a new gift, or steal a different opened gift. You cannot steal your gift straight back.
                    </p>
                )}
            </header>

            <main className="max-w-7xl mx-auto px-4 md:px-6 pb-28 lg:pb-4 grid grid-cols-1 lg:grid-cols-4 gap-6 md:gap-8">
                {/* Main Content Area */}
                <div className="lg:col-span-3 space-y-8 md:space-y-12">
                    <div className="space-y-2">
                    <TurnOrder gameState={gameState} playerId={playerId} />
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
                            revealing={!!revealGift || !!stealGift}
                        />
                    </div>
                    {/* Out of the way below the table, so the game above looks like the real thing. */}
                    {gameState.practice && <PracticeControls gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />}
                </div>

                {/* Desktop: a rail that stays in view, players on top and the running log filling the rest. */}
                <aside
                    data-testid="desktop-rail"
                    className="hidden lg:flex lg:col-span-1 flex-col gap-4 sticky self-start"
                    style={{ top: headerHeight + 16, height: `calc(100svh - ${headerHeight + 32}px)` }}
                >
                    {/* No cards: quiet headings over the players and the log, straight on the page. */}
                    <div className="shrink-0 max-h-[50%] flex flex-col min-h-0" data-testid="rail-players">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600">Players</h4>
                            {gameState.turnOrder.length > upNext.length && (
                                <button
                                    type="button"
                                    data-testid="rail-players-toggle"
                                    onClick={() => setShowAllPlayers(v => !v)}
                                    className="py-2 -my-2 text-sm font-semibold text-gray-600 hover:text-gray-800"
                                >
                                    {showAllPlayers ? "Show fewer" : `Show all ${gameState.turnOrder.length}`}
                                </button>
                            )}
                        </div>
                        <div className="overflow-y-auto min-h-0 space-y-1 pr-1">
                            {(showAllPlayers ? gameState.turnOrder : upNext).map(pid => renderPlayerRow(pid, true))}
                        </div>
                    </div>
                    <div className="flex-1 min-h-0 flex flex-col pt-3 border-t border-gray-200/70">
                        <ActivityLog events={gameState.events ?? []} variant="bare" title="Activity" showFilter fill />
                    </div>
                </aside>
            </main>
            <AnimatePresence>
                {revealGift && (
                    <Unwrap3DReveal
                        key={reveal!.key}
                        gift={revealGift}
                        look={lookOf(revealGift.id)}
                        ownerName={gameState.players.find(p => p.id === revealGift.ownerId)?.name ?? "Someone"}
                        isMine={revealGift.ownerId === playerId}
                        rip={revealGift.ownerId === playerId}
                        onRipShare={revealGift.ownerId === playerId ? shareRip : undefined}
                        // (Not a bot's: they never rip theirs, so there's nothing to wait for.)
                        ripFeed={revealGift.ownerId !== playerId && !gameState.players.find(p => p.id === revealGift.ownerId)?.isBot ? ripFeed : undefined}
                        giverLine={gameState.giversOnOpen ? giverLine(revealGift) : null}
                        onDone={closeReveal}
                    />
                )}
                {stealGift && stealShow && (
                    <StealSplash
                        key={stealShow.key}
                        show={stealShow}
                        gift={stealGift}
                        players={gameState.players}
                        playerId={playerId}
                        stealsPerGift={stealsPerGiftOf(gameState)}
                        onDone={closeSteal}
                        tug={stealTug}
                        wayBack={!!gameState.reversePass}
                        flair={flairFromEvents(gameState.events, stealShow.giftId)}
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
