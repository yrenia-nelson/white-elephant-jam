import { useState, useEffect, useRef } from 'react';
import { useGame } from '../context/GameContext';
import { AnimatePresence, motion } from 'framer-motion';
import { FloatingDecor } from './fx';
import { HowItWorksButton } from './HowItWorks';
import { adoptLinkToken, getSeatToken } from '../context/seatToken';
import { Gift, Plus, ChevronRight, Play, Mail } from 'lucide-react';
import { sanitizePlayerName } from '../../shared/text';

function parseGameId(raw: string): string {
    const v = raw.trim();
    if (!v) return "";

    // A pasted message ("Hey, join here: https://…/?game=abc1234"): find the link's game code anywhere.
    const inText = v.match(/[?&]game=([a-z0-9]{7})(?![a-z0-9])/i);
    if (inText) return inText[1];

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

function getSeatParamFromSearch(search: string): string {
    for (const [key, value] of new URLSearchParams(search).entries()) {
        if (key.toLowerCase() === "seat" && /^[A-Za-z0-9-]{8,100}$/.test(value.trim())) return value.trim();
    }
    return "";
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
    // Starts empty: an invite already has its own "Join Game" button, so this box is only for a
    // different game. (Left empty, Join still goes to the invite's game.)
    const [joinId, setJoinId] = useState("");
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
        connect(gameId, normalizedName, "create");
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

    const handleDemo = async (as: "host" | "guest" = "host") => {
        clearConnectionError();
        setValidationError(null);
        // The demo is for a quick look: no name needed (you play as "Defacto", the default mayor of SimCity fame).
        const normalizedName = sanitizePlayerName(name) || "Defacto";
        await startDemoGame(normalizedName, as);
    };

    // "Try a practice round first" (from an invite) opens /?practice=guest in a new tab.
    const practiceStarted = useRef(false);
    useEffect(() => {
        const practice = new URLSearchParams(window.location.search).get('practice');
        if (practiceStarted.current || (practice !== 'guest' && practice !== 'play')) return;
        practiceStarted.current = true;
        window.history.replaceState(null, '', window.location.pathname);
        void startDemoGame(sanitizePlayerName(localStorage.getItem('white_elephant_name') || '') || "Defacto", practice === 'guest' ? 'guest' : 'host');
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
    }, []);

    const connectRef = useRef(connect);
    useEffect(() => {
        connectRef.current = connect;
    }, [connect]);

    useEffect(() => {
        const gRaw = getGameParamFromSearch(window.location.search);
        const g = normalizeGameId(gRaw);
        // A personal link (?game=...&seat=<secret>) signs this device in as that player.
        const seat = getSeatParamFromSearch(window.location.search);
        if (g && isValidGameId(g) && seat) {
            adoptLinkToken(g, seat);
            // Don't leave the secret sitting in the address bar (or in a copied URL).
            window.history.replaceState({}, "", `?game=${encodeURIComponent(g)}`);
            connectRef.current(g, "");
            return;
        }
        if (g && isValidGameId(g)) {
            const canonicalSearch = `?game=${encodeURIComponent(g)}`;
            if (window.location.search !== canonicalSearch) {
                // Canonicalize URL to a single lower-case `game` param for consistent sharing/rejoin.
                window.history.replaceState({}, "", canonicalSearch);
            }
            // Auto-rejoin only if this exact tab was previously in this game (sessionStorage marker).
            // The stored secret says which seat; no name needed (the server knows it).
            const storedToken = getSeatToken(g);
            const activeGame = sessionStorage.getItem("white_elephant_active_game") || "";
            if (activeGame === g && storedToken) {
                connectRef.current(g, "");
            }
        } else if (gRaw) {
            // Busted invite link: drop it from the URL (the message is set in the initial state above).
            window.history.replaceState({}, "", "/");
        }
    }, []);

    return (
        <div className="relative min-h-screen flex items-center justify-center p-4">
            <FloatingDecor />
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className="relative z-10 w-full max-w-md"
            >
                <div className="text-center mb-10">
                    <motion.div
                        initial={{ scale: 0, rotate: -40 }}
                        animate={{ scale: 1, rotate: -6 }}
                        transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.15 }}
                        whileHover={{ rotate: [-6, 6, -10, 4, -6], transition: { duration: 0.6 } }}
                        className="inline-flex items-center justify-center w-24 h-24 bg-festive-red rounded-3xl shadow-2xl mb-6"
                    >
                        <motion.span
                            className="inline-flex"
                            animate={{ y: [0, -5, 0], rotate: [0, -4, 4, 0] }}
                            transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut", delay: 1 }}
                        >
                            <Gift className="w-12 h-12 text-white" />
                        </motion.span>
                    </motion.div>
                    <motion.h1
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.3, duration: 0.5 }}
                        className="text-5xl font-extrabold text-festive-red-dark mb-2"
                    >
                        White Elephant <span className="text-shimmer">Jam</span>
                    </motion.h1>
                    <motion.p
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.5, duration: 0.5 }}
                        className="text-festive-green font-medium"
                    >
                        The ultimate festive gift exchange
                    </motion.p>
                    <div className="flex justify-center mt-4">
                        <HowItWorksButton />
                    </div>
                </div>

                <motion.div
                    initial={{ opacity: 0, y: 24, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: 0.35, type: "spring", stiffness: 200, damping: 22 }}
                    className="glass p-8 rounded-3xl space-y-6"
                >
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
                                : "Create a game and send the invite link. Start when every player adds a gift. You need 2 or more players."}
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
                        {inviteDetected ? (
                            // Invited: only a practice round, in a new tab, so this invite stays open.
                            <p className="text-xs text-gray-500 text-center px-1">
                                <a
                                    data-testid="practice-round"
                                    href="/?practice=guest"
                                    target="_blank"
                                    rel="noopener"
                                    className="font-bold text-festive-red underline underline-offset-2"
                                >
                                    Try a practice round first.
                                </a>
                                {" "}It opens in a new tab.
                            </p>
                        ) : (
                            <section aria-labelledby="try-it" className="space-y-2">
                                <h3 id="try-it" className="text-[11px] font-bold uppercase tracking-wider text-gray-400 px-1">Try the game first</h3>
                                <div className="grid grid-cols-2 gap-2">
                                    {([
                                        { as: "host", testId: "demo-play", icon: Play, title: "Play a round", lines: ["Play now with bots.", "Unwrap, steal, and shake gifts."] },
                                        { as: "guest", testId: "demo-as-guest", icon: Mail, title: "Join as a guest", lines: ["A bot is the host. It invites you.", "Add a gift. The game starts 10 seconds after."] },
                                    ] as const).map(d => (
                                        <button
                                            key={d.as}
                                            type="button"
                                            data-testid={d.testId}
                                            onClick={() => handleDemo(d.as)}
                                            disabled={isConnecting}
                                            className="text-left rounded-2xl border border-gray-200 bg-white/70 hover:border-festive-gold hover:bg-white px-3 py-2.5 transition-colors disabled:opacity-50"
                                        >
                                            <span className="flex items-center gap-1.5 font-bold text-gray-800 text-sm">
                                                <d.icon className="w-4 h-4 text-festive-red shrink-0" aria-hidden />
                                                {d.title}
                                            </span>
                                            <ul className="mt-1 space-y-0.5 text-xs text-gray-500 leading-snug list-disc pl-4">
                                                {d.lines.map(l => <li key={l}>{l}</li>)}
                                            </ul>
                                        </button>
                                    ))}
                                </div>
                                <p className="text-xs text-gray-400 px-1">You can start without a name.</p>
                            </section>
                        )}

                        <div className="relative py-4">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t border-gray-200"></div>
                            </div>
                            <div className="relative flex justify-center text-sm uppercase">
                                <span className="bg-white/50 px-3 text-gray-400 font-bold backdrop-blur-sm">{inviteDetected ? "Or join a different game" : "Or Join Existing"}</span>
                            </div>
                        </div>

                        <div className="flex gap-2">
                            <label htmlFor="game-id" className="sr-only">Game ID</label>
                            <input
                                id="game-id"
                                name="game-id"
                                className="input-field flex-1 min-w-0"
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
                                className="btn-secondary px-4 sm:px-6 shrink-0"
                                disabled={!hasSafeName || (!joinId.trim() && !inviteLooksValid) || isConnecting}
                            >
                                <ChevronRight className="w-5 h-5" />
                                {isConnecting ? "..." : "Join"}
                            </button>
                        </div>

                        <AnimatePresence initial={false}>
                            {validationError && (
                                <motion.p
                                    key="validation"
                                    initial={{ opacity: 0, height: 0, x: 0 }}
                                    animate={{ opacity: 1, height: "auto", x: [0, -6, 6, -3, 0] }}
                                    exit={{ opacity: 0, height: 0 }}
                                    role="alert" aria-live="polite" className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 overflow-hidden"
                                >
                                    {validationError}
                                </motion.p>
                            )}
                            {connectionError && (
                                <motion.p
                                    key="connection"
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto", x: [0, -6, 6, -3, 0] }}
                                    exit={{ opacity: 0, height: 0 }}
                                    role="alert" aria-live="polite" className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 overflow-hidden"
                                >
                                    {connectionError}
                                </motion.p>
                            )}
                        </AnimatePresence>
                    </div>
                </motion.div>

                <p className="text-center mt-8 text-gray-400 text-sm">
                    Crafted for the Jam
                </p>
            </motion.div>
        </div>
    );
};
