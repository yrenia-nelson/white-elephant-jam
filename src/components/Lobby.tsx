import { useEffect, useRef, useState } from 'react';
import { Check, Gift, Shirt, Users } from 'lucide-react';
import { siteAddress } from '../context/lastGame';
import { useGame } from '../context/GameContext';
import { motion, AnimatePresence } from 'framer-motion';
import { ActivityLog } from './ActivityLog';
import { LobbyRules } from './LobbyRules';
import { stealsPerGiftOf } from '../../shared/protocol';
import { PatternBackdrop } from './fx';
import { SoundToggle } from '../audio/SoundToggle';
import { ThemeToggle } from './ThemeToggle';
import * as sfx from '../audio/sfx';
import { HowItWorksButton } from './HowItWorks';
import { BackupTools } from './BackupTools';
import { PracticeControls } from './PracticeControls';
import { RoomPicker } from './RoomPicker';
import { GiversOnOpenToggle, TurnTimerSelect } from './TurnTimer';
import { AddSeatForm, GameRulesSettings, GiftDetailsCard } from './LobbyExtras';
import { askToRename } from './renamePrompt';
import { LookPicker } from './LookPicker';
import { TopicBanner } from './TopicBanner';
import { IconPicker } from './IconPicker';
import { WrapPicker } from './WrapPicker';
import { PersonAvatar } from './PersonAvatar';
import { PlayerMenu } from './PlayerMenu';
import { playerColor } from './playerColor';
import { sameWrap, sanitizeWrap, wrapKey, type Wrap } from '../../shared/wrap';
import { useLobbySounds } from '../audio/useGameSounds';
import { displayGiftText, giftNameFromLink, sanitizeGiftDescription } from '../../shared/text';
import { findLink, productKey, sanitizeProductLink } from '../../shared/product';
import { ProductLinkField } from './ProductLink';
import { askConfirm } from './confirm';

export const Lobby = () => {
    const { gameState, sendAction, leaveGame, playerId, isAdmin, isCoAdmin, isConnected, connectionError, actionError, clearActionError, requestSeatLink, botThought, linkPreviews, requestLinkPreview } = useGame();
    const [copied, setCopied] = useState(false);
    /** Picking your figure's look (LookPicker), from your row. */
    const [lookOpen, setLookOpen] = useState(false);
    const [copyError, setCopyError] = useState<string | null>(null);
    const copiedTimeoutRef = useRef<number | null>(null);
    const inviteInputRef = useRef<HTMLInputElement | null>(null);

    const [demoStartsIn, demoSampled] = useCountdown(gameState?.demoLobby?.startsAt ?? null, gameState?.serverNow, 10);
    // A real game: once everyone is ready, a short countdown and the game starts by itself.
    const [lobbyStartsIn, lobbySampled] = useCountdown(gameState?.demoMode && !gameState?.demoHosting ? null : gameState?.lobbyStartsAt ?? null, gameState?.serverNow, 5);
    const startsIn = demoStartsIn ?? lobbyStartsIn;
    const countdownSampled = demoStartsIn !== null ? demoSampled : lobbySampled;
    // For screen readers: a few announcements across the countdown, not one every second.
    const demoCue = demoStartsIn === null || demoStartsIn <= 0
        ? ""
        : demoStartsIn > 5
            ? "The game starts in 10 seconds."
            : demoStartsIn > 1
                ? "The game starts in 5 seconds."
                : "The game starts in 1 second.";
    // Every second of the countdown makes a sound, and "go" when it ends. The game usually starts
    // (and this lobby closes) before the count shows 0, so "go" also plays as the lobby closes.
    const lastCountRef = useRef<number | null>(null);
    useEffect(() => {
        // Only real readings (not the number shown before the first one), so someone arriving at 3 hears 3.
        if (startsIn === null) { lastCountRef.current = null; return; }
        if (!countdownSampled) return;
        if (startsIn !== lastCountRef.current) sfx.countdown(startsIn);
        lastCountRef.current = startsIn;
    }, [startsIn, countdownSampled]);
    useEffect(() => () => {
        const last = lastCountRef.current;
        if (last !== null && last > 0 && last <= 2) sfx.armCountdownGo();
    }, []);
    const mySubmittedGift = playerId ? gameState?.gifts.find(g => g.submittedById === playerId) : undefined;
    const myGiftId = mySubmittedGift?.id;
    const myGiftDescription = mySubmittedGift?.description;
    const myGiftIcon = mySubmittedGift?.icon ?? "";
    const myGiftWrap = sanitizeWrap(mySubmittedGift?.wrap) ?? null;
    const myGiftWrapKey = wrapKey(myGiftWrap);
    const myGiftLink = mySubmittedGift?.link ?? "";
    const myGiftPhoto = mySubmittedGift?.photo ?? "";

    // Keep the input in sync with the saved gift: start from it, and reset whenever the saved
    // gift changes (saved, retracted, or restored after a reconnect).
    const savedGiftKey = myGiftId ? `${myGiftId}:${myGiftDescription ?? ""}:${myGiftIcon}:${myGiftWrapKey}:${myGiftLink}:${myGiftPhoto}` : "";
    const [giftDesc, setGiftDesc] = useState(myGiftDescription ?? "");
    const [giftIcon, setGiftIcon] = useState(myGiftIcon);
    const [giftWrap, setGiftWrap] = useState<Wrap | null>(myGiftWrap);
    const [giftLink, setGiftLink] = useState(myGiftLink);
    const [syncedGiftKey, setSyncedGiftKey] = useState(savedGiftKey);
    if (syncedGiftKey !== savedGiftKey) {
        setSyncedGiftKey(savedGiftKey);
        setGiftDesc(myGiftDescription ?? "");
        setGiftIcon(myGiftIcon);
        setGiftWrap(myGiftWrap);
        setGiftLink(myGiftLink);
    }

    // A shop link: ask the server what the shop's page says (its name and photo for the product).
    const safeLink = sanitizeProductLink(giftLink.trim());
    const preview = safeLink ? linkPreviews[safeLink] : undefined;
    useEffect(() => {
        if (safeLink && safeLink !== myGiftLink) requestLinkPreview(safeLink);
    }, [safeLink, myGiftLink, requestLinkPreview]);
    // The photo goes with the link it came from: the saved one, or the shop's answer for a new link.
    const giftPhoto = !safeLink ? "" : preview ? preview.photo ?? "" : safeLink === myGiftLink ? myGiftPhoto : "";
    const linkStatus: 'none' | 'looking' | 'found' | 'nothing' = !safeLink ? 'none'
        : giftPhoto ? 'found' : (preview || safeLink === myGiftLink) ? 'nothing' : 'looking';
    // A link to a different product starts the gift over: the name and the wrapping were about the
    // old one, so the name comes from the new link (then its shop) and the wrapping goes back to Auto,
    // sized from the new listing. Tidying the same product's link changes neither.
    const linkProduct = safeLink ? productKey(safeLink) : "";
    const [shownProduct, setShownProduct] = useState(() => productKey(sanitizeProductLink(myGiftLink)));
    const [wrapRound, setWrapRound] = useState(0);
    // Undo changes starts the icon picker over too, from the saved icon.
    const [iconRound, setIconRound] = useState(0);
    const [namedFrom, setNamedFrom] = useState("");
    // (A first link keeps a name the giver typed, but its listing still re-sizes the wrapping.)
    let relinked = false;
    if (linkProduct && linkProduct !== shownProduct) {
        relinked = !!shownProduct;
        setShownProduct(linkProduct);
        setGiftWrap(null);
        setWrapRound(r => r + 1);
    }
    if (relinked) {
        setGiftDesc(giftNameFromLink(safeLink) ?? "");
        setNamedFrom("");
    }
    // When the shop names the product, use that name (unless the giver has typed their own).
    if (!relinked && preview?.title && namedFrom !== safeLink) {
        setNamedFrom(safeLink);
        const current = sanitizeGiftDescription(giftDesc);
        if (!current || current === giftNameFromLink(safeLink)) setGiftDesc(preview.title);
    }
    /** Typing or pasting the gift's name; a pasted shop link moves to the link field (replacing one that's there). */
    const changeGiftDesc = (value: string) => {
        const link = findLink(value);
        if (link && (!giftLink.trim() || productKey(link) !== productKey(sanitizeProductLink(giftLink.trim())))) {
            setGiftLink(link);
            const rest = sanitizeGiftDescription(value.replace(/https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|co|net|org|shop|store|ca|co\.uk|io)\/\S*/i, ""));
            setGiftDesc(rest || (giftNameFromLink(link) ?? ""));
            return;
        }
        setGiftDesc(value);
    };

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
        || (!!giftWrap && !sameWrap(giftWrap, myGiftWrap ?? undefined))
        || safeLink !== myGiftLink || giftPhoto !== myGiftPhoto;
    const product = { link: safeLink, photo: giftPhoto };

    const handleSaveGift = () => {
        if (!safeGiftDesc || !hasGiftChanges) return;
        clearActionError();
        if (!mySubmittedGift) {
            sendAction({ type: "ADD_GIFT", description: safeGiftDesc, icon: giftIcon, wrap: giftWrap, product });
            return;
        }
        sendAction({ type: "UPDATE_GIFT", giftId: mySubmittedGift.id, description: safeGiftDesc, icon: giftIcon, wrap: giftWrap, product });
    };

    // Changed your mind about an edit: back to the gift as it was saved (name, icon, wrapping, link).
    // The link's product and name-from-shop markers go back too, so the restored link doesn't rename it.
    const handleDiscardGiftChanges = () => {
        if (!mySubmittedGift) return;
        const savedLink = sanitizeProductLink(myGiftLink);
        setGiftDesc(myGiftDescription ?? "");
        setGiftIcon(myGiftIcon);
        setGiftWrap(myGiftWrap);
        setGiftLink(myGiftLink);
        setShownProduct(productKey(savedLink));
        setNamedFrom(savedLink);
        setWrapRound(r => r + 1);
        setIconRound(r => r + 1);
    };

    const handleRetractGift = () => {
        if (!mySubmittedGift) return;
        clearActionError();
        sendAction({ type: "REMOVE_GIFT", giftId: mySubmittedGift.id });
    };

    const handleStart = () => {
        sendAction({ type: "START_GAME" });
    };

    const handleForceStart = async () => {
        const ok = await askConfirm({ title: "Force start the game now?", message: "Use this only to recover a game that cannot start.", confirmLabel: "Force start" });
        if (!ok) return;
        sendAction({ type: "FORCE_START" });
    };

    const handleSetHostPlays = async (plays: boolean) => {
        if (!plays && mySubmittedGift && !await askConfirm({ title: "Just host this game?", message: "Your gift leaves the pile, and you won't take a turn.", confirmLabel: "Just host" })) return;
        clearActionError();
        sendAction({ type: "SET_HOST_PLAYS", plays });
    };

    const handleToggleCoAdmin = (targetPlayerId: string, enabled: boolean) => {
        sendAction({ type: "SET_CO_ADMIN", targetPlayerId, enabled });
    };
    const handleRemovePlayer = async (targetPlayerId: string, name: string) => {
        if (!await askConfirm({ title: `Remove ${name} and their gift from the game?`, confirmLabel: "Remove", danger: true })) return;
        sendAction({ type: "REMOVE_PLAYER", targetPlayerId });
    };
    const handleLeaveLobby = async () => {
        // Leaving the lobby is usually safe, but don't let a fat-finger wipe unsaved gift text.
        const current = sanitizeGiftDescription(giftDesc);
        const saved = sanitizeGiftDescription(mySubmittedGift?.description || "");
        const hasUnsavedGiftText = !!current && current !== saved;
        if (hasUnsavedGiftText) {
            const ok = await askConfirm({ title: "Leave this game?", message: "You did not save your gift text.", confirmLabel: "Leave", cancelLabel: "Stay" });
            if (!ok) return;
        } else if (mySubmittedGift && !isAdmin) {
            const ok = await askConfirm({ title: "Leave this game?", message: "Your gift leaves the pile too. You can rejoin with the invite link.", confirmLabel: "Leave", cancelLabel: "Stay" });
            if (!ok) return;
        }
        // Leaving the lobby frees your seat, so a wrong name or a change of plans doesn't leave a
        // ghost player holding up the start. (The host keeps theirs: it's their game.)
        if (!isAdmin && playerId) sendAction({ type: "LEAVE_LOBBY" });
        leaveGame();
    };

    const copyInviteLink = async () => {
        if (!inviteUrl) {
            setCopied(false);
            setCopyError("The page address has no game code. Open the invite link, then try again.");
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

    // Everyone brings a gift and takes turns, except a host who is just hosting.
    const gifters = gameState.players.filter(p => !p.hostOnly);
    const iJustHost = !!playerId && !!gameState.players.find(p => p.id === playerId)?.hostOnly;
    const canManage = isAdmin || isCoAdmin;
    // A real game: everyone says "I'm ready", the host too, and the game starts by itself a few
    // seconds after the last one does. The server says who's left (never a bot, nor a saved seat
    // nobody has claimed). A host who is only hosting says it too: the start is still theirs.
    // A host demo's lobby runs the same way (its bots are ready as they walk in).
    const readyUp = (!gameState.demoMode || !!gameState.demoHosting) && Array.isArray(gameState.notReadyIds);
    const notReady = new Set(readyUp ? gameState.notReadyIds : []);
    const waitingOnReady = gameState.players.filter(p => p.id !== playerId && notReady.has(p.id));
    const me = gameState.players.find(p => p.id === playerId);
    const iReadyUp = readyUp && !!me;
    const giftsIn = gifters.length >= 2 && gameState.gifts.length >= gifters.length;
    // Practice games with bots keep the host's Start button; real games start once everyone is ready.
    const canStart = giftsIn && (!readyUp || notReady.size === 0);
    const canLink = isAdmin || (isCoAdmin && !gameState.players.find(p => p.id === playerId)?.isStandIn);
    const actionsDisabled = !isConnected;
    // A guest demo: the countdown once your gift is in. (Bots still to come just walk in: no empty seats.)
    const giftsLocked = demoStartsIn !== null;
    const giftDisabled = actionsDisabled || giftsLocked;
    const connectedPlayers = new Set(gameState.connectedPlayerIds ?? []);
    // Force start still needs at least one gift to play with.
    const canForceStart = canManage && gifters.length >= 2 && gameState.gifts.length >= 1 && !canStart;
    // Hosts always get the tools now: the turn timer setting lives there.
    const hasHostTools = canManage;
    // The server doesn't say who brought which gift; it only flags who has one (`hasGift`).
    const missingGiftPlayers = gifters.filter(p => !p.hasGift);
    const missingMe = !!playerId && missingGiftPlayers.some(p => p.id === playerId);
    const missingOtherNames = missingGiftPlayers.filter(p => p.id !== playerId).map(p => p.name);
    const missingOtherLabel = missingOtherNames.length <= 3
        ? missingOtherNames.join(", ")
        : `${missingOtherNames.slice(0, 3).join(", ")} +${missingOtherNames.length - 3}`;

    let lobbyStatus: string | null = null;
    if (gifters.length < 2 && (gameState.demoHosting?.arriving ?? 0) > 0) {
        lobbyStatus = null; // the practice note says the bots are on their way
    } else if (gifters.length < 2) {
        lobbyStatus = iJustHost
            ? "Waiting for players. You're just hosting, so the game needs 2 or more others. Share the invite link above."
            : "Waiting for more players. Share the invite link above.";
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
    } else if (readyUp && lobbyStartsIn !== null) {
        lobbyStatus = null; // the countdown says it
    } else if (readyUp && me && !me.ready) {
        lobbyStatus = iJustHost
            ? "Press I'm ready when you want the game to start."
            : waitingOnReady.length === 0
                ? "Everyone else is ready. Press I'm ready and the game starts."
                : "Your gift is in. Press I'm ready once it's final.";
    } else if (readyUp && waitingOnReady.length > 0) {
        const names = waitingOnReady.map(p => p.name);
        lobbyStatus = `${me?.ready ? "You're ready. " : ""}Waiting for ${names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} +${names.length - 3}`} to be ready.`;
        const offlineNotReady = waitingOnReady.filter(p => !connectedPlayers.has(p.id));
        if (canManage && offlineNotReady.length > 0) {
            lobbyStatus += ` ${offlineNotReady.length === 1 ? `${offlineNotReady[0].name} is offline` : "Some of them are offline"}: not coming? Remove them from the player list, or use Force Start in Host tools.`;
        }
    } else if (!canManage && !readyUp) {
        lobbyStatus = "Ready. Waiting for the host to start...";
    }
    // "Play with a friend": the bot host waits until every person has a gift and says they're ready.
    const withFriends = !!gameState.demoLobby?.withFriends;
    const readyIds = new Set(withFriends ? gameState.demoLobby?.readyIds ?? [] : gameState.players.filter(p => p.ready).map(p => p.id));
    const amReady = !!playerId && readyIds.has(playerId);
    const canStartNow = !!gameState.demoLobby?.canStartNow;
    if (withFriends && playerId) {
        const people = gameState.players.filter(p => !p.isBot);
        const notReady = people.filter(p => p.id !== playerId && !readyIds.has(p.id)).map(p => p.name);
        lobbyStatus = people.length < 2
            ? "Send the invite link above to a friend. Then add your gift and press I'm ready."
            : missingMe
                ? "Add your gift, then press I'm ready."
                : !amReady
                    ? "Press I'm ready when you are."
                    : notReady.length > 0
                        ? `Waiting for ${notReady.length <= 3 ? notReady.join(", ") : `${notReady.slice(0, 3).join(", ")} +${notReady.length - 3}`} to be ready.`
                        : null;
    }
    // A guest demo's countdown says it all.
    if (demoStartsIn !== null) lobbyStatus = null;
    // For screen readers: the start of a real game's countdown, and the last second.
    const lobbyCue = lobbyStartsIn === null || lobbyStartsIn <= 0 ? "" : lobbyStartsIn > 1 ? "Everyone's ready. The game starts in 5 seconds." : "The game starts in 1 second.";

    const startButtonText = actionsDisabled
        ? "Reconnecting..."
        : !canManage
            ? "Waiting for host"
            : canStart
                ? "Start Game"
                : gifters.length < 2
                    ? "Need 2+ players"
                    : missingGiftPlayers.length > 0
                        ? "Waiting on gifts"
                        : waitingOnReady.length > 0
                            ? "Waiting for everyone to be ready"
                            : "Start Game";
    // The same button says "I'm ready" in a real game and in "Play with a friend".
    const readyButton = (testId: string, onToggle: () => void) => (
        <>
            <button
                type="button"
                onClick={onToggle}
                data-testid={testId}
                aria-pressed={amReady}
                disabled={actionsDisabled || (!amReady && missingMe)}
                className={`w-full py-4 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all ${actionsDisabled || (!amReady && missingMe)
                    ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                    : amReady
                        ? "bg-festive-green/15 text-festive-green ring-2 ring-festive-green"
                        : "bg-festive-green text-white shadow-xl hover:bg-festive-green-dark hover:-translate-y-1"
                    }`}
            >
                {amReady ? <><Check className="w-6 h-6" aria-hidden /> Ready</> : missingMe ? "Add your gift first" : "I'm ready"}
            </button>
            {amReady && lobbyStartsIn === null && <p className="text-sm text-center text-gray-500">Changed your mind? Press it again.</p>}
        </>
    );

    return (
        <div className="relative min-h-screen p-4 md:p-8 flex flex-col items-center">
            <PatternBackdrop />
            {lookOpen && (() => {
                const index = gameState.players.findIndex(p => p.id === playerId);
                return index >= 0 && <LookPicker player={gameState.players[index]} color={playerColor(index)} sendAction={sendAction} onClose={() => setLookOpen(false)} />;
            })()}
            <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 200, damping: 24 }}
                className="relative z-10 w-full max-w-5xl panel-solid grid md:grid-cols-[minmax(0,1fr)_16rem] lg:grid-cols-[minmax(0,1fr)_17rem] gap-y-8 md:gap-y-0 items-start"
            >
                {/* One row on top: the game, how many are in, and a few quiet controls. */}
                <header className="md:col-span-full order-0 md:mb-8 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pb-4 border-b-2 border-festive-red/15">
                    <div className="flex items-baseline gap-3">
                        <h2 className="text-3xl font-extrabold text-festive-red">Game Lobby</h2>
                        <span className="text-sm font-bold text-gray-500">
                            {gifters.length} {gifters.length === 1 ? "player" : "players"}
                            {gifters.length !== gameState.players.length && " + host"}
                        </span>
                    </div>
                    <div className="flex items-center gap-1">
                        <HowItWorksButton details={gameState.details} turnLimitMs={gameState.turnTimer?.limitMs} stealsPerGift={stealsPerGiftOf(gameState)} boomerang={!!gameState.boomerang} noOwnGift={!!gameState.noOwnGift} demo={!!gameState.demoMode} quiet />
                        <ThemeToggle quiet />
                        <SoundToggle quiet />
                        <button
                            type="button"
                            onClick={handleLeaveLobby}
                            className="text-base font-bold px-3 py-2 rounded-xl text-gray-600 hover:bg-gray-100"
                            aria-label="Leave game"
                        >
                            Leave
                        </button>
                    </div>
                </header>
                <TopicBanner gameState={gameState} className="md:col-span-full order-0 -mt-4 md:mb-8" />

                {/* The wide column is what you do here: invite, start, add your gift. On a wide screen the
                    invite and your gift sit side by side, so it's short rather than one long strip. */}
                <div className="md:col-start-1 space-y-8 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start lg:[&>.section-flat]:border-t-0 lg:[&>.section-flat]:pt-0 order-1 min-w-0 md:border-r md:border-gray-200 md:pr-8 md:pb-8">
                    {!isConnected && (
                        <p role="status" aria-live="polite" className="lg:col-span-2 text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            {connectionError || (gameState.demoMode ? "Disconnected from server. Rejoin this game from the link or refresh to reconnect." : `Disconnected from server. Refresh to reconnect, or come back later: go to ${siteAddress()} and tap Rejoin.`)}
                        </p>
                    )}
                    {/* In a practice lobby, say plainly that you can bring someone along to try it with you. */}
                    {gameState.demoLobby && playerId && demoStartsIn === null && gameState.players.filter(p => !p.isBot).length === 1 && (
                        <div data-testid="demo-invite-cta" className="lg:col-span-2 rounded-2xl bg-festive-green/10 ring-1 ring-festive-green/40 p-4 space-y-2">
                            <p className="font-bold text-gray-900 flex items-center gap-2">
                                <Users className="w-5 h-5 text-festive-green" aria-hidden />
                                Try it with someone
                            </p>
                            <p className="text-sm text-gray-700">
                                Send a friend or coworker this game's link. They join as a real player alongside the bots, and the game waits for their gift too.
                            </p>
                            <button
                                type="button"
                                onClick={copyInviteLink}
                                data-testid="demo-invite-copy"
                                disabled={!inviteUrl}
                                className="w-full py-2.5 rounded-xl font-bold text-base bg-festive-green text-white hover:bg-festive-green-dark disabled:opacity-50"
                            >
                                {copied ? "Link copied. Send it over!" : "Copy the invite link"}
                            </button>
                        </div>
                    )}
                    <section>
                        <div className="space-y-4">
                            <div>
                                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">Invite Link</p>
                                <div className="flex items-center justify-between gap-3 border-b border-gray-200 pb-2">
                                    <div className="flex-1 min-w-0">
                                        <input
                                            data-testid="invite-link-value"
                                            ref={inviteInputRef}
                                            className="w-full bg-transparent font-mono text-sm text-gray-800 truncate"
                                            value={inviteUrl || "(missing)"}
                                            readOnly
                                            aria-label="Invite link"
                                            onFocus={(e) => e.currentTarget.select()}
                                            onClick={(e) => e.currentTarget.select()}
                                        />
                                        <p className="text-xs font-bold text-gray-500 uppercase mt-0.5">
                                            Game ID: <span data-testid="game-id-value" className="font-mono normal-case">{gameId || "(missing)"}</span>
                                        </p>
                                    </div>
                                    <button
                                        onClick={copyInviteLink}
                                        disabled={!inviteUrl}
                                        aria-label="Copy invite link"
                                        title="Copy invite link"
                                        data-testid="copy-invite-link"
                                        className={`shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-2 -my-1 transition ${inviteUrl
                                            ? "text-festive-gold hover:bg-festive-gold/10"
                                            : "text-gray-400 cursor-not-allowed"
                                            }`}
                                    >
                                        <span className={`text-sm font-bold ${copied ? "text-green-600" : (inviteUrl ? "text-amber-700" : "text-gray-500")}`}>
                                            {copied ? "Copied" : "Copy"}
                                        </span>
                                    </button>
                                    {copied && <p className="sr-only" role="status">Invite link copied.</p>}
                                </div>
                            </div>
                            {!gameState.demoMode && (
                                // The server keeps an idle game for 28 days; we say 3 weeks so people don't leave it late.
                                <p data-testid="idle-notice" className="text-sm text-gray-500">
                                    If nobody uses this game for 3 weeks, it closes.
                                </p>
                            )}
                            {playerId && <button
                                type="button"
                                onClick={() => playerId && requestSeatLink(playerId)}
                                disabled={!playerId || actionsDisabled}
                                data-testid="my-seat-link"
                                className="py-2 -my-2 text-base font-bold text-gray-600 hover:text-festive-red underline underline-offset-2 decoration-gray-300"
                            >
                                Your personal link (play from another device)
                            </button>}
                            {copyError && (
                                <p role="status" aria-live="polite" className="text-sm text-center text-festive-red font-semibold">
                                    {copyError}
                                </p>
                            )}
                            {actionError && (
                                <div className="flex items-start justify-between gap-3 text-sm font-semibold text-festive-red bg-festive-red/10 border border-festive-red/30 rounded-xl px-3 py-2">
                                    <p role="status" aria-live="polite">{actionError}</p>
                                    <button
                                        type="button"
                                        onClick={clearActionError}
                                        className="shrink-0 text-xs font-bold px-2 py-1 rounded-lg border border-festive-red/30 hover:bg-paper/60"
                                        aria-label="Dismiss error"
                                    >
                                        Dismiss
                                    </button>
                                </div>
                            )}

                            {withFriends && playerId && demoStartsIn === null ? (
                                <div className="space-y-2">
                                    {readyButton("demo-ready", () => sendAction({ type: "DEMO_READY", ready: !amReady }))}
                                    {canStartNow && gameState.players.some(p => !p.isBot && p.id !== playerId) && (
                                        <button
                                            type="button"
                                            onClick={() => sendAction({ type: "DEMO_START_NOW" })}
                                            data-testid="demo-start-now"
                                            disabled={actionsDisabled}
                                            className="w-full py-2 rounded-xl font-bold text-sm border bg-festive-red/10 text-festive-red-dark border-festive-red/30 hover:bg-festive-red/20 disabled:opacity-50"
                                        >
                                            Start without waiting
                                        </button>
                                    )}
                                </div>
                            ) : <>
                            {iReadyUp && (
                                <div className="space-y-2">
                                    {readyButton("ready-up", () => { clearActionError(); sendAction({ type: "SET_READY", ready: !amReady }); })}
                                </div>
                            )}
                            {readyUp && lobbyStartsIn !== null && (
                                <div className="space-y-1">
                                    <p data-testid="lobby-countdown" role="timer" aria-live="off" className="text-center font-bold text-lg text-festive-green">
                                        Everyone's ready! The game starts in {lobbyStartsIn} {lobbyStartsIn === 1 ? "second" : "seconds"}.
                                    </p>
                                    {iReadyUp && <p className="text-sm text-center text-gray-500">Not yet? Press Ready again to stop the countdown.</p>}
                                    {lobbyCue && <p className="sr-only" role="status">{lobbyCue}</p>}
                                </div>
                            )}
                            {!readyUp && <button
                                type="button"
                                onClick={handleStart}
                                data-testid="start-game"
                                disabled={actionsDisabled || !canStart || !canManage}
                                className={`w-full py-4 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all ${(canStart && canManage && !actionsDisabled)
                                    ? "bg-festive-green text-white shadow-xl hover:bg-festive-green-dark hover:-translate-y-1"
                                    : "bg-gray-200 text-gray-400 cursor-not-allowed"
                                    }`}
                            >
                                {startButtonText}
                            </button>}
                            </>}

                            {lobbyStatus && (
                                <p role="status" className="text-sm text-center text-gray-600 font-medium">
                                    {lobbyStatus}
                                </p>
                            )}

                            {gameState.demoMode && (
                                <>
                                    {demoCue && <p className="sr-only" role="status">{demoCue}</p>}
                                    <p data-testid="demo-lobby-note" className="text-sm text-center text-amber-800 font-semibold">
                                        {gameState.demoHosting
                                            ? <span data-testid="demo-hosting-note">{gameState.demoHosting.arriving > 0
                                                ? `Practice game: you're the host. ${gameState.demoHosting.arriving} more ${gameState.demoHosting.arriving === 1 ? "bot is" : "bots are"} on the way. Try the game details, ${iJustHost ? "" : "add your gift, "}then press I'm ready.`
                                                : "Practice game: you're the host, and everyone's here. The bots are ready: once you are too, it starts."}</span>
                                            : canManage
                                            ? "Demo mode is active. Bots will take turns automatically."
                                            : demoStartsIn !== null
                                                ? <span data-testid="demo-countdown" role="timer" aria-live="off">The game starts in {demoStartsIn} {demoStartsIn === 1 ? "second" : "seconds"}.</span>
                                                : withFriends
                                                    ? "Practice game: a bot is the host. Once everyone has pressed I'm ready, it starts 10 seconds later."
                                                    : "Demo: you are a guest, and a bot is the host. Add your gift. Then the game starts in 10 seconds."}
                                    </p>
                                </>
                            )}
                            {/* A practice host tries it either way: playing too, or just running the game. */}
                            {gameState.demoHosting && isAdmin && (
                                <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 px-3 py-2">
                                    <span id="host-plays-label" className="text-sm">
                                        <span className="font-semibold">Play too</span>
                                        <span className="block text-sm text-gray-500">{iJustHost ? "Off: you just run the game (no gift, no turn), and a bot takes your seat." : "On: you bring a gift and take turns."}</span>
                                    </span>
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={!iJustHost}
                                        aria-labelledby="host-plays-label"
                                        data-testid="host-plays-switch"
                                        onClick={() => handleSetHostPlays(iJustHost)}
                                        disabled={actionsDisabled}
                                        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-festive-red disabled:opacity-50 ${iJustHost ? "bg-gray-300 dark:bg-gray-600" : "bg-festive-green"}`}
                                    >
                                        <span aria-hidden className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${iJustHost ? "translate-x-1" : "translate-x-6"}`} />
                                    </button>
                                </div>
                            )}
                            {!gameState.demoMode && gameState.demoStopReason && (
                                <p className="text-sm text-center text-amber-800 font-semibold">
                                    {gameState.demoStopReason}
                                </p>
                            )}
                        </div>
                    </section>

                    {/* A host who is just hosting brings no gift: they can switch to playing until the start. */}
                    {iJustHost && (
                        <section className="section-flat" data-testid="just-hosting">
                            <h3 className="font-bold text-xl mb-2 flex items-center gap-2">
                                <Gift className="w-5 h-5 text-festive-red" aria-hidden />
                                You're just hosting
                            </h3>
                            <p className="text-sm text-gray-700 mb-3">
                                No gift and no turn for you. You say when you're ready to start, keep the game moving, and see everyone's moves.
                            </p>
                            {!gameState.demoHosting && <button
                                type="button"
                                data-testid="host-play-too"
                                onClick={() => handleSetHostPlays(true)}
                                disabled={actionsDisabled}
                                className="btn-secondary w-full"
                            >
                                I'll play too
                            </button>}
                            <p role="status" className="text-sm text-center text-gray-500 mt-3">
                                {gameState.gifts.length} / {gifters.length} gifts ready
                            </p>
                        </section>
                    )}
                    {/* Someone watching from outside has no gift to add. */}
                    {playerId && !iJustHost && <section className="section-flat max-sm:!pt-6 lg:row-span-2">
                        <h3 className="font-bold text-xl mb-3 sm:mb-4 flex items-center gap-2">
                            <Gift className="w-5 h-5 text-festive-red" aria-hidden />
                            Add Your Gift
                        </h3>
                        {gameState.details?.budget && (
                            <p className="text-sm text-gray-600 -mt-2 mb-3" data-testid="budget-hint">Budget: <span className="font-bold">{gameState.details.budget}</span></p>
                        )}
                        <div className="space-y-3">
                            {/* The link first: it fills in the name and photo. Typing is for no link, or to change the name. */}
                            <ProductLinkField link={giftLink} onChange={setGiftLink} photo={giftPhoto} status={linkStatus} disabled={giftDisabled} />
                            <label htmlFor="gift-description" className="block text-sm font-bold text-gray-600">
                                {safeLink ? "Name it (change it if you like)" : "Or just type what it is"}
                            </label>
                            <IconPicker key={`icon-${iconRound}`} description={displayGiftText(giftDesc)} value={giftIcon} onChange={setGiftIcon} disabled={giftDisabled}>
                            <input
                                    id="gift-description"
                                    className="input-field h-full disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                                    value={giftDesc}
                                    // Tells an app update to wait: a reload now would lose this text.
                                    data-unsaved={safeGiftDesc && safeGiftDesc !== sanitizeGiftDescription(mySubmittedGift?.description || "") ? "true" : undefined}
                                    onChange={e => changeGiftDesc(e.target.value)}
                                    maxLength={120}
                                    disabled={giftDisabled}
                                    placeholder="e.g. A mystery cactus"
                                    onKeyDown={(e) => {
                                        if (e.key !== 'Enter') return;
                                        e.preventDefault();
                                        if (giftDisabled) return;
                                        handleSaveGift();
                                    }}
                                />
                            </IconPicker>
                            {giftDesc.trim() && <WrapPicker key={`wrap-${wrapRound}`} description={displayGiftText(giftDesc)} value={giftWrap} onChange={setGiftWrap} disabled={giftDisabled} shopHint={preview?.wrap} />}
                            {actionsDisabled && (
                                <p role="status" aria-live="polite" className="text-sm text-center text-gray-500 font-semibold">
                                    Reconnecting. You can play again when the connection is back.
                                </p>
                            )}
                            <button
                                onClick={handleSaveGift}
                                disabled={giftDisabled || !safeGiftDesc || !hasGiftChanges}
                                className="btn-secondary w-full"
                            >
                                {myHasSubmittedGift ? "Save Changes" : "Add to Pile"}
                            </button>
                            {myHasSubmittedGift && hasGiftChanges && !giftDisabled && (
                                <p className="-mt-1 text-sm text-center text-gray-500">
                                    Not saved yet.{" "}
                                    <button
                                        type="button"
                                        data-testid="discard-gift-changes"
                                        onClick={handleDiscardGiftChanges}
                                        className="py-2 -my-2 font-bold text-gray-700 underline underline-offset-2 hover:text-festive-red"
                                    >
                                        Undo changes
                                    </button>
                                </p>
                            )}
                            {isAdmin && !gameState.demoMode && (
                                <p className="text-sm text-center text-gray-500">
                                    Running the game, not playing?{" "}
                                    <button
                                        type="button"
                                        data-testid="host-just-host"
                                        onClick={() => handleSetHostPlays(false)}
                                        disabled={actionsDisabled}
                                        className="py-2 -my-2 font-bold text-festive-red underline underline-offset-2 disabled:opacity-50"
                                    >
                                        Just host
                                    </button>
                                </p>
                            )}
                            {myHasSubmittedGift && (
                                <p className="text-sm text-center">
                                    <span className="text-festive-green font-semibold">{giftsLocked ? "Gift submitted." : "Gift submitted. You can edit or retract it until the game starts."}</span>{" "}
                                    {!giftsLocked && <button
                                        type="button"
                                        data-testid="retract-gift"
                                        onClick={handleRetractGift}
                                        disabled={actionsDisabled}
                                        className="py-2 -my-2 font-bold text-festive-red underline underline-offset-2 disabled:opacity-50"
                                    >
                                        Retract
                                    </button>}
                                </p>
                            )}
                            <div className="space-y-1.5">
                                <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden>
                                    <motion.div
                                        className={`h-full rounded-full ${canStart ? "bg-festive-green" : "bg-festive-gold"}`}
                                        initial={false}
                                        animate={{ width: `${Math.min(100, (gameState.gifts.length / Math.max(1, gifters.length)) * 100)}%` }}
                                        transition={{ type: "spring", stiffness: 140, damping: 20 }}
                                    />
                                </div>
                                <motion.p
                                    key={`${gameState.gifts.length}/${gifters.length}`}
                                    role="status"
                                    initial={{ scale: 1.15, opacity: 0.6 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                    className="text-sm text-center text-gray-500"
                                >
                                    {gameState.gifts.length} / {gifters.length} gifts ready
                                </motion.p>
                            </div>
                        </div>
                    </section>}
                    {/* After the gift form: on a phone the host shouldn't scroll past all of this to add their gift.
                        (Side by side, it stays in the left column under the invite link: the gift form spans two rows.) */}
                    {hasHostTools && (
                        <section aria-labelledby="lobby-host-tools-title" data-testid="lobby-host-tools" className="lg:col-start-1 text-center rounded-xl border border-gray-200 px-3 py-2">
                            <h3 id="lobby-host-tools-title" className="text-sm font-bold text-gray-600">Host tools</h3>
                            {(
                                <div id="lobby-host-tools" className="mt-2 space-y-2">
                                    <GameRulesSettings gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                    <div className="flex flex-col items-center gap-2 border-t border-gray-100 pt-3 pb-1">
                                        <TurnTimerSelect gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                        <GiversOnOpenToggle gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                        <RoomPicker gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                                    </div>
                                        <BackupTools gameState={gameState} disabled={actionsDisabled} />
                                        {canForceStart && (
                                            <button
                                                onClick={handleForceStart}
                                                disabled={actionsDisabled}
                                                className={`w-full py-2 rounded-xl font-bold text-sm border transition-colors ${actionsDisabled
                                                    ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                                                    : "bg-festive-red/10 text-festive-red-dark border-festive-red/30 hover:bg-festive-red/20"
                                                    }`}
                                            >
                                                Force Start (Admin Override)
                                            </button>
                                        )}
                                    </div>
                                )}
                            </section>
                        )}
                </div>

                {/* A narrow side column: who's here. It's for reading, not doing, so it stays out of the way. */}
                <section className="md:col-start-2 md:row-span-2 self-start md:sticky md:top-4 order-2 min-w-0 max-md:section-flat md:pl-6" data-testid="lobby-players">
                    <h3 className="text-xl font-bold mb-2 flex items-center gap-2">
                        Players
                    </h3>

                    <div className="divide-y divide-gray-100 overflow-y-auto max-h-[480px] pr-2">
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
                                    className={`flex items-center justify-between gap-2 px-3 py-3 transition-colors ${p.id === playerId
                                        ? "bg-festive-gold/10 rounded-lg"
                                        : ""
                                        }`}
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <span className="relative shrink-0">
                                            <PersonAvatar color={playerColor(idx)} className="w-10 h-10 rounded-full" />
                                            {!p.isBot && connectedPlayers.has(p.id) && (
                                                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-green-500 ring-2 ring-white" title="Online" />
                                            )}
                                        </span>
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                                <span className={`font-semibold min-w-0 [overflow-wrap:anywhere] ${p.id === playerId ? "text-festive-red-dark" : "text-gray-700"}`}>
                                                    {p.name} {p.id === playerId && "(You)"}
                                                </span>
                                                {p.isAdmin && <span className="text-xs px-1.5 py-0.5 rounded-full bg-festive-red/10 text-festive-red-dark font-bold uppercase">Host</span>}
                                                {p.isCoAdmin && <span className="text-xs px-1.5 py-0.5 rounded-full bg-festive-green/10 text-festive-green font-bold uppercase">Co-host</span>}
                                                {p.isBot && <span className="text-xs px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold uppercase">Bot</span>}
                                                {(withFriends || readyUp) && readyIds.has(p.id) && <span data-testid="ready-badge" className="text-xs px-1.5 py-0.5 rounded-full bg-festive-green/10 text-festive-green font-bold uppercase">Ready</span>}
                                            </div>
                                            {/* Only what needs attention gets words: being online is the norm (the green dot). */}
                                            {(() => {
                                                const notes = [
                                                    !p.isBot && !connectedPlayers.has(p.id) ? (p.invited ? "Invited" : "Offline") : null,
                                                    p.hostOnly ? "Just hosting (no gift, no turn)" : !p.hasGift ? "No gift yet" : null,
                                                    (withFriends ? !p.isBot && !readyIds.has(p.id) : notReady.has(p.id)) && (p.hasGift || p.hostOnly) ? "Not ready" : null,
                                                ].filter(Boolean);
                                                return (
                                                    <p className="text-sm text-gray-500">
                                                        {!p.isBot && connectedPlayers.has(p.id) && <span className="sr-only">Online. </span>}
                                                        {notes.join(" · ")}
                                                    </p>
                                                );
                                            })()}
                                            {/* Your figure at the table: pick its hat, scarf and the rest (not when you're only hosting). */}
                                            {p.id === playerId && !p.hostOnly && (
                                                <button
                                                    type="button"
                                                    data-testid="my-look"
                                                    disabled={actionsDisabled}
                                                    onClick={() => setLookOpen(true)}
                                                    className="mt-1 inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-gray-200 bg-paper px-2.5 py-0.5 text-sm font-semibold text-gray-700 hover:border-festive-green hover:text-festive-green disabled:opacity-50"
                                                >
                                                    <Shirt className="w-3.5 h-3.5" aria-hidden />
                                                    {p.look ? "Change my look" : "Pick my look"}
                                                </button>
                                            )}
                                            {/* A demo bot's smack talk while everyone arrives */}
                                            <AnimatePresence>
                                                {botThought?.playerId === p.id && botThought.line && (
                                                    <motion.p
                                                        key={botThought.key}
                                                        data-testid="lobby-bot-talk"
                                                        initial={{ opacity: 0, y: -4, scale: 0.95 }}
                                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                                        exit={{ opacity: 0 }}
                                                        className="mt-1 inline-block max-w-full rounded-2xl rounded-tl-sm bg-amber-100 px-2.5 py-1 text-sm font-semibold text-amber-900 break-words"
                                                    >
                                                        “{botThought.line}”
                                                    </motion.p>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    </div>
                                    <PlayerMenu
                                        name={p.name}
                                        disabled={actionsDisabled}
                                        items={p.isBot ? [] : p.id === playerId ? [
                                            { label: "Change my name", testId: "rename", onSelect: () => askToRename(sendAction, p, true) },
                                            ...(p.hostOnly ? [] : [{ label: "Change my look", testId: "change-look", onSelect: () => setLookOpen(true) }]),
                                        ] : p.isAdmin ? [] : [
                                            ...(isAdmin ? [{ label: p.isCoAdmin ? "Remove co-host" : "Make co-host", testId: "toggle-coadmin", onSelect: () => handleToggleCoAdmin(p.id, !p.isCoAdmin) }] : []),
                                            ...(canLink ? [{ label: "Personal link", testId: "seat-link", onSelect: () => requestSeatLink(p.id) }] : []),
                                            ...(canLink ? [{ label: "Change name", testId: "rename", onSelect: () => askToRename(sendAction, p, false) }] : []),
                                            ...(canManage ? [{ label: "Remove from game", testId: "remove-player", danger: true, onSelect: () => handleRemovePlayer(p.id, p.name) }] : []),
                                        ]}
                                    />
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>
                    {canManage && !gameState.demoMode && <AddSeatForm disabled={actionsDisabled} sendAction={sendAction} />}
                </section>

                <div className="md:col-start-1 order-3 space-y-8 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start lg:[&>.section-flat]:border-t-0 lg:[&>.section-flat]:pt-0 lg:border-t lg:border-t-gray-200 lg:pt-8 min-w-0 md:border-r md:border-gray-200 md:pr-8">
                    <LobbyRules stealsPerGift={stealsPerGiftOf(gameState)} boomerang={!!gameState.boomerang} noOwnGift={!!gameState.noOwnGift} />
                    <GiftDetailsCard
                        gameState={gameState}
                        playerId={playerId}
                        canManage={canManage}
                        disabled={actionsDisabled}
                        sendAction={sendAction}
                    />
                </div>
            </motion.div>
            {/* What's been happening: its own full-width box under the lobby, with room for long lines. */}
            <motion.section
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 200, damping: 24, delay: 0.05 }}
                aria-label="Lobby activity"
                data-testid="lobby-activity"
                className="relative z-10 w-full max-w-5xl panel-solid mt-6"
            >
                <ActivityLog events={gameState.events ?? []} title="Lobby Activity" compact variant="bare" />
            </motion.section>
            {/* Out of the way at the bottom, so the lobby above looks like the real thing. */}
            {gameState.practice && (
                <div className="relative z-10 w-full max-w-5xl mt-6">
                    <PracticeControls gameState={gameState} disabled={actionsDisabled} sendAction={sendAction} />
                </div>
            )}
        </div>
    );
};

/** Whole seconds until `startsAt` (server clock), ticking; null when there is no countdown. */
function useCountdown(startsAt: number | null, serverNow: number | undefined, full: number): [number | null, boolean] {
    const [left, setLeft] = useState<{ startsAt: number; seconds: number } | null>(null);
    useEffect(() => {
        if (startsAt === null) return;
        // The server's clock can differ from this device's: count down to the same moment here.
        const localDeadline = startsAt - (serverNow ?? Date.now()) + Date.now();
        const update = () => setLeft({ startsAt, seconds: Math.max(0, Math.ceil((localDeadline - Date.now()) / 1000)) });
        const first = window.setTimeout(update, 0);
        const id = window.setInterval(update, 250);
        return () => { window.clearTimeout(first); window.clearInterval(id); };
    }, [startsAt, serverNow]);
    if (startsAt === null) return [null, false];
    return left?.startsAt === startsAt ? [left.seconds, true] : [full, false]; // the first tick lands in a moment
}
