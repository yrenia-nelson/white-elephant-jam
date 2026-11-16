import { useState, useEffect, useRef } from 'react';
import { useGame } from '../context/GameContext';
import { motion } from 'framer-motion';
import { Gift, Plus, ChevronRight } from 'lucide-react';
import { sanitizePlayerName } from '../utils/sanitize';

function parseGameId(raw: string): string {
    const v = raw.trim();
    if (!v) return "";

    // Accept pasting the full invite link as well as the raw game id.
    try {
        const url = new URL(v);
        const game = getGameParamFromSearchParams(url.searchParams)?.trim();
        if (game) return game;
    } catch {
        // Not a full URL, continue.
    }

    // Accept just the query string.
    const qs = v.startsWith("?") ? v.slice(1) : v;
    if (qs.includes("=")) {
        const game = getGameParamFromSearchParams(new URLSearchParams(qs))?.trim();
        if (game) return game;
    }

    return v;
}

function getGameParamFromSearchParams(params: URLSearchParams): string | null {
    let latest: string | null = null;
    for (const [key, value] of params.entries()) {
        if (key.toLowerCase() === "game") latest = value;
    }
    return latest;
}

function getGameParamFromSearch(search: string): string {
    return getGameParamFromSearchParams(new URLSearchParams(search))?.trim() || "";
}

function normalizeGameId(raw: string): string {
    return raw.trim().toLowerCase();
}

function isValidGameId(raw: string): boolean {
    return /^[a-z0-9]{7}$/i.test(raw.trim());
}

export const Landing = () => {
    const { connect, createGame, startDemoGame, connectionError, clearConnectionError, isConnecting } = useGame();
    const [name, setName] = useState(() => sanitizePlayerName(localStorage.getItem('white_elephant_name') || ""));
    const [joinId, setJoinId] = useState(() => {
        const gRaw = getGameParamFromSearch(window.location.search);
        const g = normalizeGameId(gRaw);
        return isValidGameId(g) ? g : "";
    });
    const [validationError, setValidationError] = useState<string | null>(() => {
        // If someone followed a busted invite link, say so up front instead of leaving a confusing half-state.
        const gRaw = getGameParamFromSearch(window.location.search);
        return gRaw && !isValidGameId(normalizeGameId(gRaw))
            ? "That invite link doesn't look right. Ask the host for a fresh link."
            : null;
    });
    const urlGameIdRaw = getGameParamFromSearch(window.location.search);
    const urlGameId = normalizeGameId(urlGameIdRaw);
    const inviteLooksValid = !!urlGameId && isValidGameId(urlGameId);
    const normalizedJoinId = normalizeGameId(parseGameId(joinId));
    const enteredJoinLooksValid = isValidGameId(normalizedJoinId);
    const resolvedJoinId = enteredJoinLooksValid
        ? normalizedJoinId
        : (inviteLooksValid ? urlGameId : normalizedJoinId);
    const inviteDetected = inviteLooksValid;
    const safeName = sanitizePlayerName(name);
    const hasSafeName = !!safeName;

    const handleCreate = async () => {
        clearConnectionError();
        setValidationError(null);
        const normalizedName = sanitizePlayerName(name);
        if (!normalizedName) {
            setValidationError("Enter your name to create a game.");
            return;
        }
        setName(normalizedName);
        const gameId = await createGame();
        connect(gameId, normalizedName);
    };

    const handleJoin = () => {
        clearConnectionError();
        setValidationError(null);
        const normalizedName = sanitizePlayerName(name);
        const normalizedGameId = resolvedJoinId;
        if (!normalizedName || !normalizedGameId) {
            setValidationError("Enter your name and a game ID (or invite link) to join.");
            return;
        }
        if (!isValidGameId(normalizedGameId)) {
            setValidationError("That game ID doesn't look right. It should look like abc1234.");
            return;
        }
        setName(normalizedName);
        connect(normalizedGameId, normalizedName);
    };

    const handleDemo = async () => {
        clearConnectionError();
        setValidationError(null);
        const normalizedName = sanitizePlayerName(name);
        if (!normalizedName) {
            setValidationError("Enter your name to start demo mode.");
            return;
        }
        setName(normalizedName);
        await startDemoGame(normalizedName);
    };

    const connectRef = useRef(connect);
    useEffect(() => {
        connectRef.current = connect;
    }, [connect]);

    useEffect(() => {
        const gRaw = getGameParamFromSearch(window.location.search);
        const g = normalizeGameId(gRaw);
        if (g && isValidGameId(g)) {
            const canonicalSearch = `?game=${encodeURIComponent(g)}`;
            if (window.location.search !== canonicalSearch) {
                // Canonicalize URL to a single lower-case `game` param for consistent sharing/rejoin.
                window.history.replaceState({}, "", canonicalSearch);
            }
            // Auto-rejoin only if this exact tab was previously in this game (sessionStorage marker).
            const storedName = sanitizePlayerName(localStorage.getItem('white_elephant_name') || "");
            const storedToken = localStorage.getItem(`white_elephant_token_${g}`) || "";
            const activeGame = sessionStorage.getItem("white_elephant_active_game") || "";
            if (activeGame === g && storedName && storedToken) {
                connectRef.current(g, storedName);
            }
        } else if (gRaw) {
            // Busted invite link: drop it from the URL (the message is set in the initial state above).
            window.history.replaceState({}, "", "/");
        }
    }, []);

    return (
        <div className="relative min-h-screen flex items-center justify-center p-4">
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8 }}
                className="relative z-10 w-full max-w-md"
            >
                <div className="text-center mb-10">
                    <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.2 }}
                        className="inline-flex items-center justify-center w-24 h-24 bg-festive-red rounded-3xl shadow-2xl mb-6 transform -rotate-6"
                    >
                        <Gift className="w-12 h-12 text-white" />
                    </motion.div>
                    <h1 className="text-5xl font-extrabold text-festive-red-dark mb-2">
                        White Elephant <span className="text-festive-red">Jam</span>
                    </h1>
                    <p className="text-festive-green font-medium">The ultimate festive gift exchange</p>
                </div>

                <div className="glass p-8 rounded-3xl space-y-6">
                    <div>
                        <label htmlFor="player-name" className="block text-sm font-semibold text-gray-700 mb-2 ml-1">Your Name</label>
                        <input
                            id="player-name"
                            name="player-name"
                            autoComplete="name"
                            autoFocus
                            maxLength={24}
                            className="input-field"
                            value={name}
                            onChange={e => {
                                clearConnectionError();
                                setValidationError(null);
                                setName(e.target.value);
                            }}
                            onKeyDown={(e) => {
                                if (e.key !== 'Enter') return;
                                if (joinId.trim() || inviteLooksValid) {
                                    handleJoin();
                                } else {
                                    handleCreate();
                                }
                            }}
                            placeholder="e.g. Jolly Nick"
                        />
                        {inviteLooksValid && (
                            <p data-testid="invite-detected" className="text-xs text-gray-500 mt-2 px-1">
                                Invite detected. Enter your name and press Enter to join.
                            </p>
                        )}
                    </div>

                    <div className="space-y-4">
                        {inviteDetected ? (
                            <button
                                onClick={handleJoin}
                            disabled={!hasSafeName || isConnecting}
                            className="btn-primary w-full"
                        >
                            <ChevronRight className="w-5 h-5" />
                            {isConnecting ? "Connecting..." : "Join Game"}
                        </button>
                        ) : (
                            <button
                                onClick={handleCreate}
                                disabled={!hasSafeName || isConnecting}
                                className="btn-primary w-full"
                            >
                                <Plus className="w-5 h-5" />
                                {isConnecting ? "Connecting..." : "Create New Game"}
                            </button>
                        )}
                        <p data-testid="primary-help-copy" className="text-xs text-gray-500 leading-relaxed px-1">
                            {inviteDetected
                                ? "Invite ready. Enter your name to join this game."
                                : "Create a game, copy the invite link, and start once everyone has added a gift. Requires 2+ players."}
                        </p>
                        {inviteDetected && (
                            <button
                                onClick={handleCreate}
                                disabled={!hasSafeName || isConnecting}
                                className="btn-secondary w-full"
                            >
                                <Plus className="w-5 h-5" />
                                {isConnecting ? "Connecting..." : "Create New Game Instead"}
                            </button>
                        )}
                        <button
                            onClick={handleDemo}
                            disabled={!hasSafeName || isConnecting}
                            className="btn-secondary w-full"
                        >
                            <Plus className="w-5 h-5" />
                            {isConnecting ? "Connecting..." : "Start Demo Mode"}
                        </button>
                        <p className="text-xs text-gray-500 leading-relaxed px-1">
                            Demo starts instantly with bot players so you can preview a full round.
                        </p>

                        <div className="relative py-4">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t border-gray-200"></div>
                            </div>
                            <div className="relative flex justify-center text-sm uppercase">
                                <span className="bg-white/50 px-3 text-gray-400 font-bold backdrop-blur-sm">Or Join Existing</span>
                            </div>
                        </div>

                        <div className="flex gap-2">
                            <label htmlFor="game-id" className="sr-only">Game ID</label>
                            <input
                                id="game-id"
                                name="game-id"
                                className="input-field flex-1"
                                value={joinId}
                                onChange={e => {
                                    clearConnectionError();
                                    setValidationError(null);
                                    setJoinId(e.target.value);
                                }}
                                placeholder="Game ID or invite link"
                                onKeyDown={(e) => e.key === 'Enter' && handleJoin()}
                            />
                            <button
                                onClick={handleJoin}
                                className="btn-secondary px-6"
                                disabled={!hasSafeName || (!joinId.trim() && !inviteLooksValid) || isConnecting}
                            >
                                <ChevronRight className="w-5 h-5" />
                                {isConnecting ? "..." : "Join"}
                            </button>
                        </div>

                        {validationError && (
                            <p role="alert" aria-live="polite" className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                {validationError}
                            </p>
                        )}
                        {connectionError && (
                            <p role="alert" aria-live="polite" className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                {connectionError}
                            </p>
                        )}
                    </div>
                </div>

                <p className="text-center mt-8 text-gray-400 text-sm">
                    Crafted for the Jam
                </p>
            </motion.div>
        </div>
    );
};
