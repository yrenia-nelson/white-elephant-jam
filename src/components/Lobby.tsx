import { useEffect, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';
import { nameInitial } from '../../shared/text';
import { motion, AnimatePresence } from 'framer-motion';
import { Users, Gift, Play, Plus, Copy, CheckCircle2, LogOut, KeyRound } from 'lucide-react';
import { ActivityLog } from './ActivityLog';
import { FloatingDecor } from './fx';
import { SoundToggle } from '../audio/SoundToggle';
import { HowItWorksButton } from './HowItWorks';
import { TurnTimerSelect } from './TurnTimer';
import { AddSeatForm, GiftDetailsCard } from './LobbyExtras';
import { IconPicker } from './IconPicker';
import { WrapPicker } from './WrapPicker';
import { sameWrap, sanitizeWrap, type Wrap } from '../../shared/wrap';
import { useLobbySounds } from '../audio/useGameSounds';
import { displayGiftText, giftNameFromLink, sanitizeGiftDescription } from '../../shared/text';

export const Lobby = () => {
    const { gameState, sendAction, stopDemoGame, leaveGame, playerId, isAdmin, isCoAdmin, isConnected, connectionError, actionError, clearActionError, requestSeatLink } = useGame();
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState<string | null>(null);
    const [hostToolsOpen, setHostToolsOpen] = useState(false);
    const copiedTimeoutRef = useRef<number | null>(null);
    const inviteInputRef = useRef<HTMLInputElement | null>(null);

    const mySubmittedGift = playerId ? gameState?.gifts.find(g => g.submittedById === playerId) : undefined;
    const myGiftId = mySubmittedGift?.id;
    const myGiftDescription = mySubmittedGift?.description;
    const myGiftIcon = mySubmittedGift?.icon ?? "";
    const myGiftWrap = sanitizeWrap(mySubmittedGift?.wrap) ?? null;
    const myGiftWrapKey = myGiftWrap ? `${myGiftWrap.size}/${myGiftWrap.shape}/${myGiftWrap.weight}` : "";

    // Keep the input in sync with the saved gift: start from it, and reset whenever the saved
    // gift changes (saved, retracted, or restored after a reconnect).
    const savedGiftKey = myGiftId ? `${myGiftId}:${myGiftDescription ?? ""}:${myGiftIcon}:${myGiftWrapKey}` : "";
    const [giftDesc, setGiftDesc] = useState(myGiftDescription ?? "");
    const [giftIcon, setGiftIcon] = useState(myGiftIcon);
    const [giftWrap, setGiftWrap] = useState<Wrap | null>(myGiftWrap);
    const [syncedGiftKey, setSyncedGiftKey] = useState(savedGiftKey);
    if (syncedGiftKey !== savedGiftKey) {
        setSyncedGiftKey(savedGiftKey);
        setGiftDesc(myGiftDescription ?? "");
        setGiftIcon(myGiftIcon);
        setGiftWrap(myGiftWrap);
    }

    useEffect(() => {
        return () => {
            if (copiedTimeoutRef.current !== null) {
                window.clearTimeout(copiedTimeoutRef.current);
                copiedTimeoutRef.current = null;
            }
        };
    }, []);

    useLobbySounds(gameState?.players.length ?? 0, gameState?.gifts.length ?? 0);

    if (!gameState) return <div>Loading...</div>;
    const gameIdRaw = new URLSearchParams(window.location.search).get("game") || "";
    const gameId = gameIdRaw.trim().toLowerCase();
    const inviteUrl = gameId ? `${window.location.origin}/?game=${encodeURIComponent(gameId)}` : "";
    const myHasSubmittedGift = !!mySubmittedGift;
    const safeGiftDesc = sanitizeGiftDescription(giftDesc);
    const savedGiftDesc = sanitizeGiftDescription(mySubmittedGift?.description || "");
    const hasGiftChanges = !myHasSubmittedGift || safeGiftDesc !== savedGiftDesc || giftIcon !== (mySubmittedGift?.icon ?? "")
        || (!!giftWrap && !sameWrap(giftWrap, myGiftWrap ?? undefined));

    const handleSaveGift = () => {
        if (!safeGiftDesc || !hasGiftChanges) return;
        clearActionError();
        if (!mySubmittedGift) {
            sendAction({ type: "ADD_GIFT", description: safeGiftDesc, icon: giftIcon, wrap: giftWrap });
            return;
        }
        sendAction({ type: "UPDATE_GIFT", giftId: mySubmittedGift.id, description: safeGiftDesc, icon: giftIcon, wrap: giftWrap });
    };

    const handleRetractGift = () => {
        if (!mySubmittedGift) return;
        clearActionError();
        sendAction({ type: "REMOVE_GIFT", giftId: mySubmittedGift.id });
    };

    const handleStart = () => {
        sendAction({ type: "START_GAME" });
    };

    const handleForceStart = () => {
        const ok = window.confirm("Force start the game now? This should only be used for recovery.");
        if (!ok) return;
        sendAction({ type: "FORCE_START" });
    };

    const handleToggleCoAdmin = (targetPlayerId: string, enabled: boolean) => {
        sendAction({ type: "SET_CO_ADMIN", targetPlayerId, enabled });
    };
    const handleRemovePlayer = (targetPlayerId: string, name: string) => {
        if (!window.confirm(`Remove ${name} and their gift from the game?`)) return;
        sendAction({ type: "REMOVE_PLAYER", targetPlayerId });
    };
        const handleLeaveLobby = () => {
        // Leaving the lobby is usually safe, but don't let a fat-finger wipe unsaved gift text.
        const current = sanitizeGiftDescription(giftDesc);
        const saved = sanitizeGiftDescription(mySubmittedGift?.description || "");
        const hasUnsavedGiftText = !!current && current !== saved;
        if (hasUnsavedGiftText) {
            const ok = window.confirm("Leave this game? Your gift text isn't saved yet.");
            if (!ok) return;
        } else if (mySubmittedGift && !isAdmin) {
            const ok = window.confirm("Leave this game? Your gift comes out of the pile too (you can rejoin with the invite link).");
            if (!ok) return;
        }
        // Leaving the lobby frees your seat, so a wrong name or a change of plans doesn't leave a
        // ghost player holding up the start. (The host keeps theirs: it's their game.)
        if (!isAdmin) sendAction({ type: "LEAVE_LOBBY" });
        leaveGame();
    };

    const copyInviteLink = async () => {
        if (!inviteUrl) {
            setCopied(false);
            setCopyError("Game link missing from the URL. Rejoin from the invite link and try again.");
            return;
        }
        try {
            await navigator.clipboard.writeText(inviteUrl);
            setCopied(true);
            if (copiedTimeoutRef.current !== null) {
                window.clearTimeout(copiedTimeoutRef.current);
            }
            copiedTimeoutRef.current = window.setTimeout(() => {
                copiedTimeoutRef.current = null;
                setCopied(false);
            }, 2000);
            setCopyError(null);
        } catch {
            if (copiedTimeoutRef.current !== null) {
                window.clearTimeout(copiedTimeoutRef.current);
                copiedTimeoutRef.current = null;
            }
            setCopied(false);
            setCopyError("Could not copy automatically. Select the link and copy it manually.");
            // Fast fallback for real-world clipboard failures: put the link on-screen, focused, and selected.
            inviteInputRef.current?.focus();
            inviteInputRef.current?.select();
        }
    };

    const canStart = gameState.players.length >= 2 && gameState.gifts.length >= gameState.players.length;
    const canManage = isAdmin || isCoAdmin;
    const canLink = isAdmin || (isCoAdmin && !gameState.players.find(p => p.id === playerId)?.isStandIn);
    const actionsDisabled = !isConnected;
    const connectedPlayers = new Set(gameState.connectedPlayerIds ?? []);
    // Force start still needs at least one gift to play with.
    const canForceStart = canManage && gameState.players.length >= 2 && gameState.gifts.length >= 1 && !canStart;
    // Hosts always get the tools now: the turn timer setting lives there.
    const hasHostTools = canManage;
    // The server doesn't say who brought which gift; it only flags who has one (`hasGift`).
    const missingGiftPlayers = (gameState.players ?? []).filter(p => !p.hasGift);
    const missingMe = !!playerId && missingGiftPlayers.some(p => p.id === playerId);
    const missingOtherNames = missingGiftPlayers.filter(p => p.id !== playerId).map(p => p.name);
    const missingOtherLabel = missingOtherNames.length <= 3
        ? missingOtherNames.join(", ")
        : `${missingOtherNames.slice(0, 3).join(", ")} +${missingOtherNames.length - 3}`;

    let lobbyStatus: string | null = null;
    if (gameState.players.length < 2) {
        lobbyStatus = "Waiting for more players. Share the invite link above.";
    } else if (missingGiftPlayers.length > 0) {
        if (missingMe && missingOtherNames.length > 0) {
            lobbyStatus = `Add your gift. Waiting on: ${missingOtherLabel}.`;
        } else if (missingMe) {
            lobbyStatus = "Add your gift to start.";
        } else {
            lobbyStatus = `Waiting on gifts from: ${missingOtherLabel}.`;
        }
        // Someone who's offline may never come back: tell the host how to move on.
        const offlineMissing = missingGiftPlayers.filter(p => p.id !== playerId && !connectedPlayers.has(p.id) && !p.invited);
        if (canManage && offlineMissing.length > 0) {
            lobbyStatus += ` ${offlineMissing.length === 1 ? `${offlineMissing[0].name} is offline` : "Some of them are offline"}: not coming? Remove them from the player list, or use Force Start in Host tools.`;
        }
    } else if (!canManage) {
        lobbyStatus = "Ready. Waiting for the host to start...";
    }

    const startButtonText = actionsDisabled
        ? "Reconnecting..."
        : !canManage
            ? "Waiting for host"
            : canStart
                ? "Start Game"
                : gameState.players.length < 2
                    ? "Need 2+ players"
                    : missingGiftPlayers.length > 0
                        ? "Waiting on gifts"
                        : "Start Game";

    return (
        <div className="relative min-h-screen p-4 md:p-8 flex flex-col items-center">
            <FloatingDecor count={10} />
            <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 200, damping: 24 }}
                className="relative z-10 w-full max-w-5xl grid md:grid-cols-5 gap-6 items-start"
            >
                {/* Left Column: Info & Start */}
                <div className="md:col-span-2 space-y-6 order-1 min-w-0">
                    {!isConnected && (
                        <p role="status" aria-live="polite" className="text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            {connectionError || "Disconnected from server. Rejoin this game from the link or refresh to reconnect."}
                        </p>
                    )}
                    <div className="card-festive">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-2xl font-bold text-festive-red">Game Lobby</h2>
                            <div className="bg-festive-red/10 text-festive-red px-3 py-1 rounded-full text-sm font-bold flex items-center gap-1">
                                <Users className="w-4 h-4" />
                                {gameState.players.length}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2 mb-4">
                            <HowItWorksButton details={gameState.details} turnLimitMs={gameState.turnTimer?.limitMs} />
                            <SoundToggle />
                            <button
                                type="button"
                                onClick={handleLeaveLobby}
                                className="inline-flex items-center gap-2 text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 bg-white hover:bg-gray-50"
                                aria-label="Leave game"
                            >
                                <LogOut className="w-4 h-4" />
                                Leave
                            </button>
                        </div>

                        <div className="space-y-4">
                            <div className="p-4 bg-gray-50 rounded-xl relative group">
                                <p className="text-xs font-bold text-gray-400 uppercase mb-1">Invite Link</p>
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex-1 min-w-0">
                                        <input
                                            data-testid="invite-link-value"
                                            ref={inviteInputRef}
                                            className="w-full bg-transparent font-mono text-xs text-gray-700 truncate outline-none"
                                            value={inviteUrl || "(missing)"}
                                            readOnly
                                            aria-label="Invite link"
                                            onFocus={(e) => e.currentTarget.select()}
                                            onClick={(e) => e.currentTarget.select()}
                                        />
                                        <p className="text-[10px] font-bold text-gray-400 uppercase mt-1">
                                            Game ID: <span data-testid="game-id-value" className="font-mono normal-case">{gameId || "(missing)"}</span>
                                        </p>
                                    </div>
                                    <button
                                        onClick={copyInviteLink}
                                        disabled={!inviteUrl}
                                        aria-label="Copy invite link"
                                        title="Copy invite link"
                                        data-testid="copy-invite-link"
                                        className={`shrink-0 flex items-center gap-1.5 rounded-lg px-2 py-1 transition ${inviteUrl
                                            ? "text-festive-gold hover:bg-white hover:shadow-sm"
                                            : "text-gray-400 cursor-not-allowed"
                                            }`}
                                    >
                                        {copied ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
                                        <span className={`text-xs font-bold ${copied ? "text-green-600" : (inviteUrl ? "text-festive-gold" : "text-gray-400")}`}>
                                            {copied ? "Copied" : "Copy"}
                                        </span>
                                    </button>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => playerId && requestSeatLink(playerId)}
                                disabled={!playerId || actionsDisabled}
                                data-testid="my-seat-link"
                                className="w-full text-xs font-bold text-gray-600 hover:text-festive-red flex items-center justify-center gap-1.5 py-1"
                            >
                                <KeyRound className="w-3.5 h-3.5" />
                                Your personal link (play from another device)
                            </button>
                            {copyError && (
                                <p role="status" aria-live="polite" className="text-xs text-center text-festive-red font-semibold">
                                    {copyError}
                                </p>
                            )}
                            {actionError && (
                                <div className="flex items-start justify-between gap-3 text-xs font-semibold text-festive-red bg-festive-red/10 border border-festive-red/30 rounded-xl px-3 py-2">
                                    <p role="status" aria-live="polite">{actionError}</p>
                                    <button
                                        type="button"
                                        onClick={clearActionError}
                                        className="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg border border-festive-red/30 hover:bg-white/60"
                                        aria-label="Dismiss error"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            )}

                            <button
                                type="button"
                                onClick={handleStart}
                                data-testid="start-game"
                                disabled={actionsDisabled || !canStart || !canManage}
                                className={`w-full py-4 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all ${(canStart && canManage && !actionsDisabled)
                                    ? "bg-festive-green text-white shadow-xl hover:bg-festive-green-dark hover:-translate-y-1"
                                    : "bg-gray-200 text-gray-400 cursor-not-allowed"
                                    }`}
                            >
                                <Play className="w-6 h-6" />
                                {startButtonText}
                            </button>

                            {lobbyStatus && (
                                <p className="text-sm text-center text-festive-red font-medium">
                                    {lobbyStatus}
                                </p>
                            )}

                            {hasHostTools && (
                                <div className="pt-2">
                                    <button
                                        type="button"
                                        onClick={() => setHostToolsOpen(v => !v)}
                                        disabled={actionsDisabled}
                                        aria-expanded={hostToolsOpen}
                                        className={`w-full py-2 rounded-xl font-bold text-sm border transition-colors ${actionsDisabled
                                            ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                                            : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                                            }`}
                                    >
                                        Host tools
                                    </button>
                                    {hostToolsOpen && (
                                        <div className="mt-2 space-y-2">
                                            <div className="flex justify-center py-1">
                                                <TurnTimerSelect gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                            </div>
                                            {canForceStart && (
                                                <button
                                                    onClick={handleForceStart}
                                                    disabled={actionsDisabled}
                                                    className={`w-full py-2 rounded-xl font-bold text-sm border transition-colors ${actionsDisabled
                                                        ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                                                        : "bg-festive-red/10 text-festive-red border-festive-red/30 hover:bg-festive-red/20"
                                                        }`}
                                                >
                                                    Force Start (Admin Override)
                                                </button>
                                            )}
                                            {canManage && gameState.demoMode && (
                                                <button
                                                    onClick={stopDemoGame}
                                                    disabled={actionsDisabled}
                                                    className={`w-full py-2 rounded-xl font-bold text-sm border transition-colors ${actionsDisabled
                                                        ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                                                        : "bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200"
                                                        }`}
                                                >
                                                    Stop Demo Autoplay
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                            {gameState.demoMode && (
                                <p className="text-xs text-center text-amber-900 font-semibold bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                                    Demo mode is active. Bots will take turns automatically.
                                </p>
                            )}
                            {!gameState.demoMode && gameState.demoStopReason && (
                                <p className="text-xs text-center text-amber-900 font-semibold bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                                    {gameState.demoStopReason}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="card-festive border-t-4 border-festive-gold">
                        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                            <Gift className="w-5 h-5 text-festive-gold" />
                            Add Your Gift
                        </h3>
                        {gameState.details?.budget && (
                            <p className="text-xs text-gray-600 -mt-2 mb-3" data-testid="budget-hint">Budget: <span className="font-bold">{gameState.details.budget}</span></p>
                        )}
                        <div className="space-y-3">
                            <label htmlFor="gift-description" className="sr-only">Gift description</label>
                            <IconPicker description={displayGiftText(giftDesc)} value={giftIcon} onChange={setGiftIcon} disabled={actionsDisabled}>
                            <input
                                    id="gift-description"
                                    className="input-field h-full disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                                    value={giftDesc}
                                    onChange={e => setGiftDesc(e.target.value)}
                                    maxLength={120}
                                    disabled={actionsDisabled}
                                    placeholder="e.g. A mystery cactus"
                                    onKeyDown={(e) => {
                                        if (e.key !== 'Enter') return;
                                        e.preventDefault();
                                        if (actionsDisabled) return;
                                        handleSaveGift();
                                    }}
                                />
                            </IconPicker>
                            <WrapPicker description={displayGiftText(giftDesc)} value={giftWrap} onChange={setGiftWrap} disabled={actionsDisabled} />
                            {actionsDisabled && (
                                <p role="status" aria-live="polite" className="text-xs text-center text-gray-500 font-semibold">
                                    Reconnecting... actions are temporarily disabled.
                                </p>
                            )}
                            {giftNameFromLink(giftDesc) && (
                                <div data-testid="link-hint" className="rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-900 space-y-1.5">
                                    <p>That's a link. Everyone will see it as <span className="font-bold">“{giftNameFromLink(giftDesc)}”</span>. Want to describe it yourself instead?</p>
                                    <button
                                        type="button"
                                        data-testid="link-hint-use"
                                        className="font-bold underline underline-offset-2"
                                        onClick={() => setGiftDesc(giftNameFromLink(giftDesc) ?? giftDesc)}
                                    >
                                        Use “{giftNameFromLink(giftDesc)}”
                                    </button>
                                </div>
                            )}
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    onClick={handleSaveGift}
                                    disabled={actionsDisabled || !safeGiftDesc || !hasGiftChanges}
                                    className="btn-secondary w-full col-span-2 md:col-span-1"
                                >
                                    <Plus className="w-5 h-5" />
                                    {myHasSubmittedGift ? "Save Changes" : "Add to Pile"}
                                </button>
                                <button
                                    onClick={handleRetractGift}
                                    disabled={actionsDisabled || !myHasSubmittedGift}
                                    className={`w-full rounded-xl px-4 py-3 font-semibold transition-colors col-span-2 md:col-span-1 ${myHasSubmittedGift
                                        ? "bg-festive-red/10 text-festive-red border border-festive-red/30 hover:bg-festive-red/20"
                                        : "bg-gray-200 text-gray-400 cursor-not-allowed border border-gray-200"
                                        }`}
                                >
                                    Retract Gift
                                </button>
                            </div>
                            {myHasSubmittedGift && (
                                <p className="text-xs text-center text-festive-green font-semibold">
                                    Gift submitted. You can edit or retract it until the game starts.
                                </p>
                            )}
                            <div className="space-y-1.5">
                                <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden>
                                    <motion.div
                                        className={`h-full rounded-full ${canStart ? "bg-festive-green" : "bg-festive-gold"}`}
                                        initial={false}
                                        animate={{ width: `${Math.min(100, (gameState.gifts.length / Math.max(1, gameState.players.length)) * 100)}%` }}
                                        transition={{ type: "spring", stiffness: 140, damping: 20 }}
                                    />
                                </div>
                                <motion.p
                                    key={`${gameState.gifts.length}/${gameState.players.length}`}
                                    initial={{ scale: 1.15, opacity: 0.6 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    className="text-xs text-center text-gray-400"
                                >
                                    {gameState.gifts.length} / {gameState.players.length} gifts ready
                                </motion.p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Column: Player List */}
                <div className="md:col-span-3 self-start card-festive overflow-hidden order-2 min-w-0">
                    <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
                        <Users className="w-6 h-6 text-festive-green" />
                        Players
                    </h3>

                    <div className="space-y-2 overflow-y-auto max-h-[400px] pr-2">
                        <AnimatePresence initial={false} mode="popLayout">
                            {gameState.players.map((p, idx) => (
                                <motion.div
                                    key={p.id}
                                    layout
                                    initial={{ opacity: 0, x: -30, scale: 0.9 }}
                                    animate={{ opacity: 1, x: 0, scale: 1 }}
                                    exit={{ opacity: 0, x: 30, scale: 0.9 }}
                                    transition={{ type: "spring", stiffness: 320, damping: 24 }}
                                    data-testid="player-row"
                                    data-player-name={p.name}
                                    className={`flex items-center justify-between p-4 rounded-xl border transition-colors ${p.id === playerId
                                        ? "bg-festive-gold/10 border-festive-gold shadow-sm"
                                        : "bg-white border-gray-100"
                                        }`}
                                >
                                    <div className="flex items-center gap-4">
                                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-white shadow-md ${idx % 3 === 0 ? "bg-festive-red" : idx % 3 === 1 ? "bg-festive-green" : "bg-festive-gold"
                                            }`}>
                                            {nameInitial(p.name)}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                                            <span className={`font-semibold min-w-0 truncate ${p.id === playerId ? "text-festive-red-dark" : "text-gray-700"}`}>
                                                {p.name} {p.id === playerId && "(You)"}
                                            </span>
                                            {p.isBot && (
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold uppercase">Bot</span>
                                            )}
                                            {!p.isBot && (
                                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${connectedPlayers.has(p.id)
                                                    ? "bg-festive-green/10 text-festive-green"
                                                    : "bg-gray-200 text-gray-500"
                                                    }`}>
                                                    {connectedPlayers.has(p.id) ? "Online" : p.invited ? "Invited" : "Offline"}
                                                </span>
                                            )}
                                            {p.isAdmin && (
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-festive-red/15 text-festive-red font-bold uppercase">Admin</span>
                                            )}
                                            {p.isCoAdmin && (
                                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-festive-green/15 text-festive-green font-bold uppercase">Co-Admin</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {isAdmin && p.id !== playerId && !p.isAdmin && (
                                            <button
                                                onClick={() => handleToggleCoAdmin(p.id, !p.isCoAdmin)}
                                                disabled={actionsDisabled}
                                                data-testid="toggle-coadmin"
                                                className={`text-[10px] px-2 py-1 rounded-lg border font-bold ${actionsDisabled
                                                    ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                                    : "border-festive-gold/40 text-festive-gold hover:bg-festive-gold/10"
                                                    }`}
                                            >
                                                {p.isCoAdmin ? "Remove Co-Admin" : "Make Co-Admin"}
                                            </button>
                                        )}
                                        {canLink && p.id !== playerId && !p.isAdmin && !p.isBot && (
                                            <button
                                                onClick={() => requestSeatLink(p.id)}
                                                disabled={actionsDisabled}
                                                data-testid="seat-link"
                                                title={`A link that signs in as ${p.name} on any device`}
                                                className={`text-[10px] px-2 py-1 rounded-lg border font-bold ${actionsDisabled
                                                    ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                                    : "border-festive-red/30 text-festive-red hover:bg-festive-red/10"
                                                    }`}
                                            >
                                                Link
                                            </button>
                                        )}
                                        {canManage && p.id !== playerId && !p.isAdmin && !p.isBot && (
                                            <button
                                                onClick={() => handleRemovePlayer(p.id, p.name)}
                                                disabled={actionsDisabled}
                                                data-testid="remove-player"
                                                className={`text-[10px] px-2 py-1 rounded-lg border font-bold ${actionsDisabled
                                                    ? "border-gray-200 text-gray-400 bg-gray-100 cursor-not-allowed"
                                                    : "border-gray-300 text-gray-600 hover:bg-gray-100"
                                                    }`}
                                            >
                                                Remove
                                            </button>
                                        )}
                                        <AnimatePresence>
                                            {p.hasGift && (
                                                <motion.div
                                                    key="has-gift"
                                                    className="text-festive-green"
                                                    initial={{ scale: 0, rotate: -45, y: -10 }}
                                                    animate={{ scale: 1, rotate: 0, y: 0 }}
                                                    exit={{ scale: 0, opacity: 0 }}
                                                    transition={{ type: "spring", stiffness: 500, damping: 14 }}
                                                >
                                                    <Gift className="w-5 h-5 fill-current" />
                                                </motion.div>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>
                    {canManage && !gameState.demoMode && <AddSeatForm disabled={actionsDisabled} sendAction={sendAction} />}
                </div>

                <div className="md:col-span-2 order-3 space-y-6 min-w-0">
                    <GiftDetailsCard
                        gameState={gameState}
                        playerId={playerId}
                        canManage={canManage}
                        disabled={actionsDisabled}
                        sendAction={sendAction}
                    />
                    <ActivityLog events={gameState.events ?? []} title="Lobby Activity" compact />
                </div>
            </motion.div>
        </div>
    );
};
