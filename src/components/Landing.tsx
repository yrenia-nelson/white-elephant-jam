import { useState, useEffect, useRef } from 'react';
import { askConfirm } from './confirm';
import { GameModeNote, GameModeSwitch } from './GameModeSwitch';
import { useGame, type DemoKind } from '../context/GameContext';
import { AnimatePresence, motion } from 'framer-motion';
import { PatternBackdrop } from './fx';
import { INFO_PATHS, REPO_URL } from './infoPaths';
import { adoptLinkToken, getSeatToken } from '../context/seatToken';
import { Plus, ChevronRight, Play, Mail, Eye, Clapperboard, Crown } from 'lucide-react';
import { WatchFilmButton } from './FilmDialog';
import { ThemeToggle } from './ThemeToggle';
import { sanitizePlayerName } from '../../shared/text';
import { ElephantMascot } from './ElephantMascot';
import { describeBackup, readBackupFile } from './backupFile';
import { LastGameCard } from './LastGameCard';
import type { LastGame } from '../context/lastGame';
import { DEFAULT_DEMO_SEATS, DEMO_SEAT_OPTIONS } from '../../shared/protocol';
import { LiveTable } from './LiveTable';
import { LandingAbout } from './LandingAbout';
import { HEADLINE_PARTS, TAGLINE, WIKIPEDIA_URL } from './landingCopy';

const DEMO_SEATS_KEY = 'white_elephant_demo_seats';
const DEMO_BOOMERANG_KEY = 'white_elephant_demo_boomerang';
/** Whether this browser last asked for its demos in boomerang mode (off unless it did). */
function savedDemoBoomerang(): boolean {
    try { return localStorage.getItem(DEMO_BOOMERANG_KEY) === '1'; } catch { return false; }
}
/** The demo table size this browser picked last (the default if none, or storage is off). */
function savedDemoSeats(): number {
    try {
        const n = Number(localStorage.getItem(DEMO_SEATS_KEY));
        return (DEMO_SEAT_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_DEMO_SEATS;
    } catch {
        return DEFAULT_DEMO_SEATS;
    }
}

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
    const { connect, watchGame, createGame, startDemoGame, connectionError, clearConnectionError, isConnecting, restoreIntoNewGame } = useGame();
    const backupFileRef = useRef<HTMLInputElement>(null);
    const [name, setName] = useState(() => sanitizePlayerName(localStorage.getItem('white_elephant_name') || ""));
    // Starts empty: an invite already has its own "Join Game" button, so this box is only for a
    // different game. (Left empty, Join still goes to the invite's game.)
    const [joinId, setJoinId] = useState("");
    // The demos' table size: everyone at the table, you included (remembered in this browser).
    const [demoSeats, setDemoSeats] = useState(savedDemoSeats);
    const pickDemoSeats = (n: number) => {
        setDemoSeats(n);
        try { localStorage.setItem(DEMO_SEATS_KEY, String(n)); } catch { /* storage off: just for now */ }
    };
    // The demos in boomerang mode or the standard game (remembered too).
    const [demoBoomerang, setDemoBoomerang] = useState(savedDemoBoomerang);
    const pickDemoBoomerang = (on: boolean) => {
        setDemoBoomerang(on);
        try { if (on) localStorage.setItem(DEMO_BOOMERANG_KEY, '1'); else localStorage.removeItem(DEMO_BOOMERANG_KEY); } catch { /* just for now */ }
    };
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
        // The host plays too; in the lobby they can switch to just hosting.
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

    /** "Back to your game": the seat's secret says who you are; the name only matters if it's gone. */
    const handleRejoinLast = (game: LastGame) => {
        clearConnectionError();
        setValidationError(null);
        connect(game.gameId, getSeatToken(game.gameId) ? "" : game.name);
    };

    /** A host's backup file: a new game with them as host, holding everything the backup had. */
    const handleRestoreFile = async (file: File | undefined) => {
        if (backupFileRef.current) backupFileRef.current.value = "";
        if (!file) return;
        clearConnectionError();
        setValidationError(null);
        const checked = await readBackupFile(file);
        if (!checked.ok) {
            setValidationError(checked.error);
            return;
        }
        // Your name, or the backup host's (you take the seat with your name, else the host's seat).
        const normalizedName = sanitizePlayerName(name) || sanitizePlayerName(checked.summary.hostName);
        if (!normalizedName) {
            setValidationError("Enter your name to restore a game.");
            return;
        }
        if (!await askConfirm({ title: "Start a new game from this backup?", message: `${describeBackup(checked.summary)}\n\nYou are its host. The other players join again with their name, or with a new personal link from you.`, confirmLabel: "Start it" })) return;
        await restoreIntoNewGame(normalizedName, checked.backup);
    };

        const handleDemo = async (as: DemoKind = "host") => {
        clearConnectionError();
        setValidationError(null);
        // The demo is for a quick look: no name needed (you play as "Defacto", the default mayor of SimCity fame).
        const normalizedName = sanitizePlayerName(name) || "Defacto";
        await startDemoGame(normalizedName, as, demoSeats, demoBoomerang);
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

    // An invite is for joining: just the form. Otherwise the page says what this is, with a game
    // playing beside the form (above it on a phone or tablet), and how it works below.
    const Wordmark = inviteDetected ? motion.h1 : motion.p;
    // The mascot, wordmark and links. An invite has them big, atop the form; the front page has them
    // small, in a bar across the top, so the headline and the table get the room.
    const brand = (compact: boolean) => (
        <div className={compact ? 'order-0 lg:col-span-2 -mb-2 lg:-mb-4 w-full max-w-md sm:max-w-2xl lg:max-w-none flex flex-wrap items-center justify-between gap-x-6 gap-y-2' : 'text-center mb-10'}>
            <div className={compact ? 'flex items-center gap-2' : undefined}>
                <motion.div
                    initial={{ scale: 0, rotate: -30 }}
                    animate={{ scale: 1, rotate: -4 }}
                    transition={{ type: "spring", stiffness: 260, damping: 14, delay: 0.15 }}
                    whileHover={{ rotate: [-4, 6, -8, 4, -4], transition: { duration: 0.6 } }}
                    className={compact ? 'inline-flex items-center justify-center' : 'inline-flex items-center justify-center mb-4'}
                    data-testid="mascot"
                >
                    <motion.span
                        className="inline-flex"
                        animate={{ y: [0, -5, 0], rotate: [0, -3, 3, 0] }}
                        transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut", delay: 1 }}
                    >
                        <ElephantMascot className={compact ? 'w-12 sm:w-14 h-auto drop-shadow-sm' : 'w-32 h-auto drop-shadow-md'} />
                    </motion.span>
                </motion.div>
                <Wordmark
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.3, duration: 0.5 }}
                    className={compact ? 'text-2xl sm:text-3xl font-extrabold text-festive-red-dark' : 'text-4xl font-extrabold text-festive-red-dark mb-2'}
                >
                    White Elephant <span className="text-shimmer">Jam</span>
                </Wordmark>
            </div>
            <div className={compact ? 'flex items-center' : 'flex items-center justify-center mt-4'}>
                <nav className="flex items-center gap-4 text-base font-semibold" aria-label="Info">
                    <a href={INFO_PATHS.howToPlay} data-testid="link-how-to-play" className="py-2 -my-2 text-gray-700 underline underline-offset-4 decoration-gray-300 hover:text-festive-red hover:decoration-festive-red">How to Play</a>
                    <a href={INFO_PATHS.about} data-testid="link-about" className="py-2 -my-2 text-gray-700 underline underline-offset-4 decoration-gray-300 hover:text-festive-red hover:decoration-festive-red">About</a>
                    <a href={REPO_URL} target="_blank" rel="noopener noreferrer" data-testid="link-github" className="py-2 -my-2 text-gray-700 underline underline-offset-4 decoration-gray-300 hover:text-festive-red hover:decoration-festive-red">GitHub<span className="sr-only"> (opens in a new tab)</span></a>
                </nav>
                <ThemeToggle quiet className="ml-2 -my-2" />
            </div>
        </div>
    );
    // On an invite: join a different game by its code or link instead.
    const joinRow = (
                <div className="flex gap-2">
                    <label htmlFor="game-id" className="sr-only">Game ID</label>
                    <input
                        id="game-id"
                        name="game-id"
                        className="input-field bg-paper flex-1 min-w-0"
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
                        type="button"
                        onClick={handleJoin}
                        className="btn-secondary px-4 sm:px-6 shrink-0"
                        disabled={!hasSafeName || (!joinId.trim() && !inviteLooksValid) || isConnecting}
                        aria-label={isConnecting ? "Connecting" : undefined}
                    >
                        <ChevronRight className="w-5 h-5" aria-hidden />
                        {isConnecting ? "..." : "Join"}
                    </button>
                </div>
    );
    return (
        <div className={`relative min-h-screen p-4 ${inviteDetected ? 'flex items-center justify-center' : 'sm:py-8'}`}>
            <PatternBackdrop />
            <div className={inviteDetected ? 'contents' : 'relative z-10 mx-auto w-full max-w-6xl flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_28rem] gap-8 lg:gap-10 items-center lg:items-start'}>
            {!inviteDetected && brand(true)}
            {!inviteDetected && (
                <section data-testid="landing-hero" aria-labelledby="landing-headline" className="order-1 w-full max-w-md sm:max-w-2xl lg:max-w-none lg:pt-4">
                    <h1 id="landing-headline" className="text-3xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.05] text-gray-900">
                        {HEADLINE_PARTS.before}
                        <a href={WIKIPEDIA_URL} target="_blank" rel="noopener noreferrer" data-testid="headline-wikipedia" className="underline decoration-festive-red/40 decoration-[0.08em] underline-offset-[0.12em] hover:text-festive-red hover:decoration-festive-red">{HEADLINE_PARTS.link}<span className="sr-only"> (Wikipedia, opens in a new tab)</span></a>
                        {HEADLINE_PARTS.after}
                    </h1>
                    <p className="mt-3 sm:mt-4 max-w-2xl text-base sm:text-xl text-gray-700 leading-relaxed">{TAGLINE}</p>
                    <LiveTable className="mt-4 sm:mt-6 w-full" />
                </section>
            )}
            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className={`relative z-10 w-full panel-solid order-2 ${inviteDetected ? "max-w-md" : "max-w-md sm:max-w-2xl lg:max-w-none"}`}
            >
                {inviteDetected && brand(false)}

                <motion.div
                    initial={{ opacity: 0, y: 24, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ delay: 0.35, type: "spring", stiffness: 200, damping: 22 }}
                    className="space-y-6"
                >
                    {/* On the front page: the videos and demos first, to see how it goes, then starting a game. */}
                    {/* Someone who closed the tab or dropped out: one tap back to their seat. (An invite has its own game.) */}
                    {/* Keyed by the error, so a refusal (the game is gone) reads the record again and drops the card. */}
                    {!inviteDetected && <LastGameCard key={connectionError ?? ""} onRejoin={handleRejoinLast} disabled={isConnecting} />}
                    {!inviteDetected && (
                        <div className="space-y-4">
                            <section aria-labelledby="videos">
                                <h3 id="videos" className="text-lg font-bold text-gray-800 mb-1">Videos</h3>
                                <div className="border-y border-gray-200">
                                    {/* The orientation film, in a dialog: it opens on a 30-second look at a whole game. */}
                                    <WatchFilmButton testId="watch-film" className="group w-full text-left flex items-start gap-3 py-3 transition-colors">
                                        <Clapperboard className="w-5 h-5 mt-0.5 text-festive-red shrink-0" aria-hidden />
                                        <span className="flex-1 min-w-0">
                                            <span className="block font-bold text-gray-800 group-hover:text-festive-red">Watch how it works</span>
                                            <span className="block text-sm text-gray-500 leading-snug mt-0.5">A narrated tour of a whole game. The first 30 seconds give you the gist.</span>
                                        </span>
                                        <ChevronRight className="w-4 h-4 mt-1 text-gray-300 group-hover:text-festive-red shrink-0" aria-hidden />
                                    </WatchFilmButton>
                                </div>
                            </section>
                            <section aria-labelledby="try-it" className="pt-4">
                                <h3 id="try-it" className="text-lg font-bold text-gray-800 mb-1">Demos</h3>
                                <div className="border-y border-gray-200">
                                    {/* The demos: how they play on top (table size, standard or boomerang), then the three of them, as one group. */}
                                    <div role="group" aria-label="Practice demos" data-testid="demo-group">
                                    {/* How the demos play: a crowd the size of a real game, and the standard game or boomerang mode. One row, centered (it wraps on a phone). */}
                                    <div className="pt-3 pb-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm text-gray-500">
                                        <label className="inline-flex items-center gap-1.5">
                                            <select
                                                data-testid="demo-seats"
                                                aria-label="How many people in the demos, you included"
                                                className="rounded-lg border border-gray-200 bg-paper pl-2 pr-1 py-1 text-base font-bold text-gray-700"
                                                value={demoSeats}
                                                disabled={isConnecting}
                                                onChange={e => pickDemoSeats(Number(e.target.value))}
                                            >
                                                {DEMO_SEAT_OPTIONS.map(n => (
                                                    <option key={n} value={n}>{n}</option>
                                                ))}
                                            </select>
                                            {/* In quotes: apart from you (and a friend), they're bots. */}
                                            <span>&ldquo;people&rdquo;<span className="hidden sm:inline"> (you included)</span></span>
                                        </label>
                                        {/* The standard game, or boomerang mode (play comes back the other way at the end): two choices, one lit. */}
                                        <GameModeSwitch boomerang={demoBoomerang} onPick={pickDemoBoomerang} disabled={isConnecting} label="Which game the demos play" testIdPrefix="demo" />
                                    </div>
                                    <GameModeNote boomerang={demoBoomerang} testId="demo-mode-note" className="pb-2 px-2 text-center" />
                                    <div className="divide-y divide-gray-200">
                                    {([
                                        { as: "host", testId: "demo-play", icon: Play, title: "Play a round", text: "Try an in-game round with preset gifts." },
                                        // A bot hosts; on your own or with a friend you send the link, it starts once everyone's ready.
                                        { as: "friends", testId: "demo-as-guest", icon: Mail, title: "Join as a guest", text: "Check out the pre-game lobby. Bring a friend along with the link if you like." },
                                        { as: "hosting", testId: "demo-as-host", icon: Crown, title: "Try being a host", text: "Run the lobby while bots arrive, then play the round." },
                                    ] as const).map(d => (
                                        <button
                                            key={d.as}
                                            type="button"
                                            data-testid={d.testId}
                                            onClick={() => handleDemo(d.as)}
                                            disabled={isConnecting}
                                            className="group w-full text-left flex items-start gap-3 py-3 transition-colors disabled:opacity-50"
                                        >
                                            <d.icon className="w-5 h-5 mt-0.5 text-festive-red shrink-0" aria-hidden />
                                            <span className="flex-1 min-w-0">
                                                <span className="block font-bold text-gray-800 group-hover:text-festive-red">{d.title}</span>
                                                <span className="block text-sm text-gray-500 leading-snug mt-0.5">{d.text}</span>
                                            </span>
                                            <ChevronRight className="w-4 h-4 mt-1 text-gray-300 group-hover:text-festive-red shrink-0" aria-hidden />
                                        </button>
                                    ))}
                                    </div>
                                    </div>
                                </div>
                            </section>
                        </div>
                    )}
                    {!inviteDetected && <h3 id="start-game" className="pt-4 !mb-3 text-lg font-bold text-gray-800">Start a game</h3>}
                    <div className="space-y-6">
                    <div>
                        <label htmlFor="player-name" className="block text-base font-semibold text-gray-700 mb-2">Your Name</label>
                        <input
                            id="player-name"
                            name="player-name"
                            aria-describedby={!inviteLooksValid && !hasSafeName ? "name-needed" : undefined}
                            autoComplete="name"
                            autoFocus
                            maxLength={24}
                            className="input-field bg-paper"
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
                            <p data-testid="invite-detected" className="text-sm text-gray-500 mt-2">
                                Invite detected. Enter your name and press Enter to join.
                            </p>
                        )}
                        {/* Why Create and Join are greyed out (they need a name; the demos don't). */}
                        {!inviteLooksValid && !hasSafeName && (
                            <p id="name-needed" data-testid="name-needed" className="text-sm text-gray-500 mt-2">
                                Type your name to create or join a game. The demos above don't need one.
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
                            <ChevronRight className="w-5 h-5" aria-hidden />
                            {isConnecting ? "Connecting..." : "Join Game"}
                        </button>
                        ) : (
                            <>
                                <button
                                    onClick={handleCreate}
                                    disabled={!hasSafeName || isConnecting}
                                    className="btn-primary w-full"
                                >
                                    <Plus className="w-5 h-5" aria-hidden />
                                    {isConnecting ? "Connecting..." : "Create New Game"}
                                </button>
                            </>
                        )}
                        {inviteDetected && (
                            <button
                                type="button"
                                data-testid="watch-game"
                                onClick={() => { clearConnectionError(); setValidationError(null); watchGame(urlGameId); }}
                                disabled={isConnecting}
                                className="btn-secondary w-full"
                            >
                                <Eye className="w-5 h-5" aria-hidden />
                                Just watch
                            </button>
                        )}
                        {inviteDetected ? (
                            <p data-testid="primary-help-copy" className="text-sm text-gray-500 leading-relaxed">
                                Invite ready. Enter your name to join this game, or just watch it: you see the table and every move, without playing.
                            </p>
                        ) : (
                            // How a game gets going, step by step, then the hosting aside.
                            <div data-testid="primary-help-copy" className="text-sm text-gray-500 leading-relaxed">
                                <ol className="list-decimal pl-5 space-y-0.5 marker:font-bold marker:text-gray-400">
                                    <li>Create a game and send the invite link.</li>
                                    <li>Everyone adds a gift and says they're ready.</li>
                                    <li>It starts. You need 2 or more players.</li>
                                </ol>
                                <p className="mt-2">Just running it? You can switch to just hosting in the lobby.</p>
                            </div>
                        )}
                        {inviteDetected && (
                            <>
                                <button
                                    onClick={handleCreate}
                                    disabled={!hasSafeName || isConnecting}
                                    className="btn-secondary w-full"
                                >
                                    <Plus className="w-5 h-5" aria-hidden />
                                    {isConnecting ? "Connecting..." : "Create New Game Instead"}
                                </button>
                            </>
                        )}
                        {inviteDetected && (
                            // Invited: only a practice round, in a new tab, so this invite stays open.
                            <p className="text-sm text-gray-500 text-center px-1">
                                <a
                                    data-testid="practice-round"
                                    href="/?practice=guest"
                                    target="_blank"
                                    rel="noopener"
                                    className="font-bold text-festive-red underline underline-offset-2"
                                >
                                    Try a practice round first.<span className="sr-only"> Opens in a new tab.</span>
                                </a>
                                {" "}It opens in a new tab. Or{" "}
                                <WatchFilmButton testId="watch-film" className="font-bold text-festive-red underline underline-offset-2">
                                    watch how it works
                                </WatchFilmButton>.
                            </p>
                        )}

                        {inviteDetected ? (
                            <>
                                <h3 className="pt-4 text-xs font-bold uppercase tracking-wider text-gray-500">Or join a different game</h3>
                                {joinRow}
                            </>
                        ) : (
                            // Guests join by the host's link, so the front page just says so (no code box).
                            <p data-testid="join-ask-host" className="pt-2 text-sm text-gray-500">
                                <span className="font-bold text-gray-700">Joining someone's game?</span> Ask the host for the invite link and open it.
                            </p>
                        )}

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
                    </div>
                    {!inviteDetected && (
                        <p className="text-sm text-gray-500 text-center px-1 pt-2">
                            <button
                                type="button"
                                data-testid="landing-restore-backup"
                                onClick={() => backupFileRef.current?.click()}
                                disabled={isConnecting}
                                className="py-2 -my-2 font-bold text-gray-700 underline underline-offset-2 hover:text-festive-red disabled:opacity-50"
                            >
                                Restore a game from a backup file
                            </button>
                            <input ref={backupFileRef} type="file" accept="application/json,.json" className="hidden" data-testid="landing-backup-file"
                                onChange={e => void handleRestoreFile(e.target.files?.[0])} />
                        </p>
                    )}
                </motion.div>
            </motion.div>
            </div>
            {!inviteDetected && <LandingAbout />}
        </div>
    );
};
