import { createContext, useContext, useEffect, useState, useRef } from 'react';
import { GameState } from '../../shared/protocol';
import { sanitizePlayerName } from '../../shared/text';
import { aiIconKey } from '../../shared/aiIcon';
import { WRAP_SOUNDS, WRAP_WEIGHTS, sanitizeWrap, sanitizeWrapHint, type Wrap, type WrapHint, type WrapSound, type WrapWeight } from '../../shared/wrap';

/** What a shop's page said about a gift link (for the giver only). */
/** Bots and you; a bot hosts and you join; or a bot hosts and you bring friends. */
export type DemoKind = "host" | "guest" | "friends" | "hosting";

export type LinkPreviewInfo = { title: string | null; photo: string | null; wrap?: WrapHint };
import { CloseCode, JOIN_REFUSALS, type ErrorCode } from '../../shared/errors';
import { clearSeatToken, getSeatToken, isDemoGame, markDemoGame, setSeatToken, usingTabToken } from './seatToken';
import { PROTOCOL } from '../../shared/version';
import { forgetLastGame, rememberLastGame, updateLastGame } from './lastGame';
import type { BotAct, GiftPose, PresenceOut } from '../../shared/protocol';
const BOT_ACTS: unknown[] = ["unwrap", "steal", "keep"] satisfies BotAct[];
/** A demo bot's thought on its turn (see BOT_THINKING): what it looks at and says, and what comes next. */
export type BotThought = { playerId: string; giftId: string | null; line: string; key: number; nextMs?: number; shake?: true; heavy?: true; act?: BotAct };
import { requestAppUpdate } from '../appUpdate';
import { openTestSocket } from './testNet';
import { backupFileName } from '../../shared/backup';

/** A message sent to the game server, e.g. `{ type: "STEAL", giftId }`. */
export type GameAction = { type: string; [key: string]: unknown };

export interface GameContextType {
    gameState: GameState | null;
    playerId: string | null;
    isAdmin: boolean;
    isCoAdmin: boolean;
    isConnecting: boolean;
    // Returns true if a new connection attempt was started (used to avoid URL/state desync on double-click).
    /** "create" for a brand-new game; "join" (default) refuses game IDs that don't exist. */
    /** `hostPlays: false` (creating only): the host runs the game without bringing a gift or taking turns. */
    connect: (gameId: string, name: string, intent?: "create" | "join", opts?: { hostPlays?: boolean }) => boolean;
    /** Watch a game from outside: see the table and the activity, without a seat. */
    watchGame: (gameId: string) => boolean;
    /** Watching (not playing): playerId stays null and moves are off. */
    watching: boolean;
    /** Stop watching, back to the game's invite page (to join it, say). */
    stopWatching: () => void;
    createGame: () => Promise<string>;
    /** A demo with bots: as the host (straight into play), or as a guest (a bot hosts; add your gift first). */
    /** `seats`: the people at the table, you included (the server clamps it; see demoBotCount). */
    /** `boomerang`: the practice game plays boomerang mode. */
    startDemoGame: (name: string, as?: DemoKind, seats?: number, boomerang?: boolean) => Promise<void>;
    stopDemoGame: () => void;
    /** Back to the front page. `away`: you only stepped away mid-game, so the front page still offers it. */
    leaveGame: (opts?: { away?: boolean }) => void;
    sendAction: (action: GameAction) => void;
    isConnected: boolean;
    connectionError: string | null;
    actionError: string | null;
    clearConnectionError: () => void;
    clearActionError: () => void;
    /** The personal link the server last sent us (for ourselves, or a host asking for someone's). */
    seatLink: { playerId: string; url: string } | null;
    requestSeatLink: (targetPlayerId: string, regenerate?: boolean) => void;
    clearSeatLink: () => void;
    /** AI icon suggestions by description key, best first. */
    aiIcons: Record<string, string[]>;
    requestAiIcon: (description: string) => void;
    /** AI wrapping guesses by description key (null: no answer). */
    aiWraps: Record<string, Wrap | null>;
    requestAiWrap: (description: string) => void;
    /** What a shop's page says about a product link (missing while it's being read). */
    linkPreviews: Record<string, LinkPreviewInfo>;
    requestLinkPreview: (url: string) => void;
    /** Shake a wrapped gift on the pile. */
    shakeGift: (giftId: string) => void;
    /** The latest shake of each gift, by anyone (for the wobble). */
    shakes: Record<string, { at: number; mine: boolean; by?: string; heavy?: boolean }>;
    restPoses: GiftPose[];
    botThought: BotThought | null;
    /** What I felt when I last shook a gift. */
    shakeFeel: { giftId: string; line: string; key: number; weight?: WrapWeight; sound?: WrapSound } | null;
    /** Live presence from other players, plus our own accepted gift pings. Not React state: it's many a second. */
    onPresence: (listener: (msg: PresenceIn) => void) => () => void;
    /** Share where your pointer is / what you're doing (dropped if not connected; never queued or retried). */
    sendPresence: (msg: PresenceOut) => void;
    /** Hosts: ask for a backup of the whole game; it downloads as a .json file when it arrives. */
    requestBackup: () => void;
    /** When the last backup this page asked for was saved (for a "Downloaded" note). */
    backupSavedAt: number | null;
    /** Hosts: replace the current game with a backup (already checked with checkBackupFile, and confirmed). */
    restoreBackup: (backup: unknown) => void;
    /** Start a new game with you as its host, and restore a backup into it. */
    restoreIntoNewGame: (name: string, backup: unknown) => Promise<void>;
}

export type { PresenceOut };
export type PresenceIn = PresenceOut & { playerId: string };

const GameContext = createContext<GameContextType | undefined>(undefined);
/** For the dev room only: a stand-in context, so the table can render without a game connection. */
export const DevGameContext = GameContext;
const HEARTBEAT_INTERVAL_MS = 10000;
const HEARTBEAT_TIMEOUT_MS = 25000;
const RESYNC_REPLAY_WINDOW_MS = 2500;
/** After this many quick tries, keep trying at a steady pace (and say so) instead of giving up. */
const RECONNECT_QUICK_ATTEMPTS = 6;
const RECONNECT_MAX_DELAY_MS = 8000;
const RECONNECT_STEADY_MS = 10_000;
const DEBUG_WS = import.meta.env.DEV;
const GAME_ID_RE = /^[a-z0-9]{7}$/i;

function normalizeGameId(raw: string): string {
    return raw.trim().toLowerCase();
}

function ensureUrlHasGame(gameId: string) {
    const normalized = normalizeGameId(gameId);
    if (!normalized) return;
    const current = normalizeGameId(new URLSearchParams(window.location.search).get("game")?.trim() || "");
    if (current === normalized) return;

    // If we're coming from the landing page, push so Back returns to "/".
    if (!current) {
        window.history.pushState({}, "", `?game=${encodeURIComponent(normalized)}`);
        return;
    }

    // Otherwise, correct the URL without polluting history.
    window.history.replaceState({}, "", `?game=${encodeURIComponent(normalized)}`);
}

function resolveWsUrl(rawGameId: string): string {
    const gameId = encodeURIComponent(rawGameId.trim());
    const configuredBase = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.trim();
    if (configuredBase) {
        return `${configuredBase.replace(/\/+$/, '')}/ws/game/${gameId}`;
    }

    // Same origin everywhere: in dev/preview Vite proxies /ws to wrangler (see vite.config.js),
    // and in production the Worker serves both the frontend and /ws/*.
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/game/${gameId}`;
}

/** A personal link: opening it signs you in as that player, on any device. */
function personalLinkUrl(gameId: string, token: string): string {
    return `${window.location.origin}/?game=${encodeURIComponent(gameId)}&seat=${encodeURIComponent(token)}`;
}

function generateGameId(): string {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    const out: string[] = [];

    // Prefer cryptographically-strong randomness so we always get a full 7 chars.
    const cryptoObj = window.crypto;
    if (cryptoObj?.getRandomValues) {
        const bytes = new Uint8Array(7);
        cryptoObj.getRandomValues(bytes);
        for (const b of bytes) out.push(alphabet[b % alphabet.length]);
        return out.join("");
    }

    // Fallback for unusual environments.
    while (out.length < 7) {
        const chunk = Math.random().toString(36).slice(2);
        for (const ch of chunk) {
            if (/[a-z0-9]/.test(ch)) out.push(ch);
            if (out.length === 7) break;
        }
    }
    return out.join("");
}

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [watching, setWatching] = useState(false);
    const watchingRef = useRef(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [connectionError, setConnectionError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const heartbeatRef = useRef<number | null>(null);
    const gameIdRef = useRef<string | null>(null);
    const joinNameRef = useRef<string | null>(null);
    const joinedRef = useRef(false);
    const joinIntentRef = useRef<"create" | "join">("join");
    const hostPlaysRef = useRef(true);
    const localPlayerIdRef = useRef<string | null>(null);
    const [seatLink, setSeatLink] = useState<{ playerId: string; url: string } | null>(null);
    const [aiIcons, setAiIcons] = useState<Record<string, string[]>>({});
    const aiIconAskedRef = useRef(new Set<string>());
    const [aiWraps, setAiWraps] = useState<Record<string, Wrap | null>>({});
    const aiWrapAskedRef = useRef(new Set<string>());
    const [linkPreviews, setLinkPreviews] = useState<Record<string, LinkPreviewInfo>>({});
    const linkAskedRef = useRef(new Set<string>());
    // Each gift's latest shake; `mine` when it was this player's (only the shaker's screen moves it).
    const [shakes, setShakes] = useState<Record<string, { at: number; mine: boolean; by?: string; heavy?: boolean }>>({});
    // A demo bot thinking out loud on its turn (shown for a moment).
    const [botThought, setBotThought] = useState<BotThought | null>(null);
    // Where wrapped gifts came to rest on the table (sent when joining).
    const [restPoses, setRestPoses] = useState<GiftPose[]>([]);
    const [shakeFeel, setShakeFeel] = useState<{ giftId: string; line: string; key: number; weight?: WrapWeight; sound?: WrapSound } | null>(null);
    const presenceListeners = useRef(new Set<(msg: PresenceIn) => void>());
    const pendingStartDemoRef = useRef<false | { as: DemoKind; seats?: number; boomerang?: boolean }>(false);
    const [backupSavedAt, setBackupSavedAt] = useState<number | null>(null);
    const reconnectTimerRef = useRef<number | null>(null);
    const reconnectAttemptsRef = useRef(0);
    const reconnectingRef = useRef(false);
    const pendingActionRef = useRef<GameAction | null>(null);
    const lastSentActionRef = useRef<GameAction | null>(null);
    const lastSentAtRef = useRef<number>(0);

    const clearHeartbeat = () => {
        if (heartbeatRef.current !== null) {
            window.clearInterval(heartbeatRef.current);
            heartbeatRef.current = null;
        }
    };

    const clearReconnectTimer = () => {
        if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
        }
    };

    const resetClientState = (connectionMessage?: string) => {
        clearHeartbeat();
        clearReconnectTimer();

        const ws = wsRef.current;
        wsRef.current = null;
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
            try {
                ws.close(4000, "Client navigation");
            } catch {
                // ignore
            }
        }

        joinedRef.current = false;
        watchingRef.current = false;
        setWatching(false);
        pendingStartDemoRef.current = false;
        reconnectAttemptsRef.current = 0;
        reconnectingRef.current = false;
        pendingActionRef.current = null;
        lastSentActionRef.current = null;
        lastSentAtRef.current = 0;

        setIsConnected(false);
        setGameState(null);
        setLocalPlayerId(null);
        localPlayerIdRef.current = null;
        setSeatLink(null);
        setActionError(null);
        setConnectionError(connectionMessage ?? null);

        try {
            sessionStorage.removeItem("white_elephant_active_game");
            sessionStorage.removeItem("white_elephant_active_name");
        } catch {
            // ignore
        }
    };

    useEffect(() => {
        const onPopState = () => {
            const urlGameId = normalizeGameId(new URLSearchParams(window.location.search).get("game")?.trim() || "");
            const currentGameId = normalizeGameId(gameIdRef.current?.trim() || "");
            if (!currentGameId) return;

            // If the URL no longer points at the game we're connected to, reset to landing.
            if (!urlGameId || urlGameId !== currentGameId) {
                resetClientState();
            }
        };

        window.addEventListener("popstate", onPopState);
        return () => window.removeEventListener("popstate", onPopState);
        // resetClientState only touches refs and state setters, so the first render's copy stays valid.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const scheduleReconnect = (reason: string, immediate = false) => {
        if (reconnectingRef.current) return;
        if (!gameIdRef.current || joinNameRef.current === null) return;
        // Never give up: after a few quick tries, keep trying every few seconds (and right away when
        // the network comes back or the tab is shown again; see the effect below).
        reconnectingRef.current = true;
        const attempt = reconnectAttemptsRef.current;
        const steady = attempt >= RECONNECT_QUICK_ATTEMPTS;
        const delay = immediate ? 0 : steady ? RECONNECT_STEADY_MS : Math.min(1000 * Math.pow(2, attempt), RECONNECT_MAX_DELAY_MS);
        reconnectAttemptsRef.current += 1;
        setConnectionError(reason === "session" ? "Resyncing session..." : steady ? "Connection lost. Still trying to reconnect..." : "Connection lost. Reconnecting...");

        clearReconnectTimer();
        reconnectTimerRef.current = window.setTimeout(() => {
            reconnectingRef.current = false;
            // Force reconnect, even if a socket is half-open.
            connectInternal(gameIdRef.current!, joinNameRef.current ?? "", { force: true });
        }, delay);
    };


    const beginResync = (reason: "session" | "close", replayAction?: GameAction | null) => {
        if (replayAction) {
            pendingActionRef.current = replayAction;
        }
        scheduleReconnect(reason, true);
        // Ensure the current socket is torn down so the reconnect path can proceed.
        if (wsRef.current) {
            try {
                wsRef.current.close(4000, "Client resync");
            } catch {
                // ignore
            }
        }
    };

    const connectInternal = (gameId: string, name: string, opts?: { force?: boolean }): boolean => {
        const force = !!opts?.force;
        const existing = wsRef.current;
        if (!force && existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
            return false;
        }

        clearHeartbeat();
        clearReconnectTimer();

        const normalizedName = sanitizePlayerName(name);
        const normalizedGameId = normalizeGameId(gameId);
        // With a personal link (stored token) the server knows who we are, so no name is needed.
        const hasStoredToken = !!getSeatToken(normalizedGameId);
        if (!normalizedName && !hasStoredToken && !watchingRef.current) {
            setConnectionError("Enter a name to join.");
            return false;
        }
        if (!normalizedGameId) {
            setConnectionError("Enter a game ID to join.");
            return false;
        }
        if (!GAME_ID_RE.test(normalizedGameId)) {
            setConnectionError("Invalid game ID. It should look like abc1234.");
            return false;
        }

        // Ensure any existing socket is fully closed before starting a new one.
        if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
            try {
                existing.close(4000, "Reconnecting");
            } catch {
                // ignore
            }
        }

        setConnectionError(null);
        setActionError(null);
        joinedRef.current = false;
        setIsConnecting(true);

        gameIdRef.current = normalizedGameId;
        joinNameRef.current = normalizedName;
        const wsUrl = resolveWsUrl(normalizedGameId);
        let ws: WebSocket;
        try {
            // Dev builds only (e2e/lag.spec.ts): lag and dropped connections, when a test asks for them.
            ws = import.meta.env.DEV && window.__wejNet ? openTestSocket(wsUrl) : new WebSocket(wsUrl);
        } catch {
            setIsConnecting(false);
            setConnectionError("Could not start a connection. Try refreshing the page.");
            return false;
        }

        // A replaced socket can still deliver late events. Ignore them so an old socket's close
        // can't clobber the state of the connection that replaced it.
        const isCurrent = () => wsRef.current === ws;
        let lastHeardAt = 0;
        let oldestUnansweredPingAt = 0;

        ws.onopen = () => {
            if (!isCurrent()) return;
            if (DEBUG_WS) console.log('Connected');
            // "Connected" only once the server has seated us (JOINED), not when the socket merely opens.
            setIsConnecting(false);
            setConnectionError(null);
            if (watchingRef.current) {
                ws.send(JSON.stringify({ type: "WATCH", protocol: PROTOCOL }));
            } else {
                const storedToken = getSeatToken(normalizedGameId);
                // Construct JOIN message
                ws.send(JSON.stringify({ type: "JOIN", name: normalizedName, playerToken: storedToken, intent: joinIntentRef.current, ...(joinIntentRef.current === "create" && !hostPlaysRef.current ? { hostPlays: false } : {}), protocol: PROTOCOL }));
                if (!isDemoGame(normalizedGameId)) localStorage.setItem('white_elephant_name', normalizedName);
            }
            lastHeardAt = Date.now();
            heartbeatRef.current = window.setInterval(() => {
                if (!isCurrent()) return;
                // The server answers every PING with a PONG. A ping that stays unanswered means the
                // connection is dead even though the browser hasn't noticed (sleeping phone, flaky
                // Wi-Fi). Measured from the ping itself so throttled background tabs aren't penalised.
                const now = Date.now();
                const unanswered = oldestUnansweredPingAt > lastHeardAt;
                if (unanswered && now - oldestUnansweredPingAt > HEARTBEAT_TIMEOUT_MS) {
                    beginResync("close");
                    return;
                }
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: "PING" }));
                    if (!unanswered) oldestUnansweredPingAt = now;
                }
            }, HEARTBEAT_INTERVAL_MS);
        };

        ws.onmessage = (event) => {
            if (!isCurrent()) return;
            lastHeardAt = Date.now();
            if (DEBUG_WS) console.log("WS Message:", event.data);
            try {
                const data = JSON.parse(event.data);
                if (data.type === "STATE_UPDATE") {
                    setGameState(data.state);
                    setActionError(null);
                    if (gameIdRef.current) ensureUrlHasGame(gameIdRef.current);
                    // Keep the front page's "Back to your game" card current (only touches that game's record).
                    // A demo joined by its link isn't marked as one in this tab: the state says so, so forget it.
                    if (gameIdRef.current && data.state) {
                        if (data.state.demoMode || data.state.practice) forgetLastGame(gameIdRef.current);
                        else updateLastGame(gameIdRef.current, {
                            topic: typeof data.state.details?.topic === "string" ? data.state.details.topic : "",
                            ended: data.state.status === "ENDED",
                        });
                    }
                    // Renamed (by us, or a host fixed it): rejoin under the new name from now on.
                    const myName = sanitizePlayerName(data.state?.players?.find((p: { id: string }) => p.id === localPlayerIdRef.current)?.name ?? "");
                    if (myName && joinedRef.current && myName !== joinNameRef.current) {
                        joinNameRef.current = myName;
                        try {
                            if (gameIdRef.current && !usingTabToken(gameIdRef.current) && !isDemoGame(gameIdRef.current)) localStorage.setItem('white_elephant_name', myName);
                            if (sessionStorage.getItem("white_elephant_active_game") === gameIdRef.current) sessionStorage.setItem("white_elephant_active_name", myName);
                            if (gameIdRef.current) updateLastGame(gameIdRef.current, { name: myName });
                        } catch {
                            // ignore
                        }
                    }
                } else if (data.type === "BOT_THINKING" && typeof data.playerId === "string") {
                    const key = Date.now();
                    setBotThought({
                        playerId: data.playerId, giftId: typeof data.giftId === "string" ? data.giftId : null, line: String(data.line ?? ""), key,
                        ...(typeof data.nextMs === "number" && Number.isFinite(data.nextMs) ? { nextMs: Math.max(0, Math.min(10_000, data.nextMs)) } : {}),
                        ...(data.shake === true ? { shake: true } : {}),
                        ...(data.heavy === true ? { heavy: true } : {}),
                        ...(BOT_ACTS.includes(data.act) ? { act: data.act as BotAct } : {}),
                    });
                    window.setTimeout(() => setBotThought(t => (t?.key === key ? null : t)), 2600);
                } else if (data.type === "BACKUP" && data.backup && typeof data.backup === "object") {
                    // Save it as a file straight away (it never stays in the page's state).
                    const exportedAt = typeof data.backup.exportedAt === "number" ? data.backup.exportedAt : Date.now();
                    const blob = new Blob([JSON.stringify(data.backup, null, 2)], { type: "application/json" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = backupFileName(gameIdRef.current ?? "game", exportedAt);
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
                    setBackupSavedAt(Date.now());
                } else if (data.type === "POSES" && Array.isArray(data.poses)) {
                    setRestPoses(data.poses as GiftPose[]);
                } else if (data.type === "PRESENCE") {
                    for (const listener of presenceListeners.current) listener(data as PresenceIn);
                } else if (data.type === "PRESENCE_BATCH" && Array.isArray(data.moves)) {
                    // A big table's hovering, gathered by the server: each one as if it had come on its own.
                    for (const m of data.moves) {
                        if (!m || typeof m.playerId !== "string" || m.playerId === localPlayerIdRef.current) continue;
                        const move: PresenceIn = { playerId: m.playerId, kind: "move", pointer: m.pointer === "touch" ? "touch" : "mouse", p: m.p };
                        for (const listener of presenceListeners.current) listener(move);
                    }
                } else if (data.type === "LINK_PREVIEW" && typeof data.url === "string") {
                    setLinkPreviews(prev => ({ ...prev, [data.url]: { title: typeof data.title === "string" ? data.title : null, photo: typeof data.photo === "string" ? data.photo : null, wrap: sanitizeWrapHint(data.wrap) } }));
                } else if (data.type === "WRAP_SUGGESTION") {
                    setAiWraps(prev => ({ ...prev, [aiIconKey(data.description || "")]: sanitizeWrap(data.wrap) ?? null }));
                } else if (data.type === "GIFT_SHAKEN" && typeof data.giftId === "string") {
                    setShakes(prev => ({ ...prev, [data.giftId]: { at: Date.now(), mine: false, ...(typeof data.playerId === "string" ? { by: data.playerId } : {}), heavy: data.heavy === true } }));
                } else if (data.type === "SHAKE_RESULT" && typeof data.giftId === "string") {
                    const key = Date.now();
                    setShakes(prev => ({ ...prev, [data.giftId]: { at: key, mine: true } }));
                    setShakeFeel({
                        giftId: data.giftId, line: String(data.line ?? ""), key,
                        weight: (WRAP_WEIGHTS as readonly string[]).includes(data.weight) ? data.weight as WrapWeight : undefined,
                        sound: (WRAP_SOUNDS as readonly string[]).includes(data.sound as string) ? data.sound as WrapSound : undefined,
                    });
                    window.setTimeout(() => setShakeFeel(f => f?.key === key ? null : f), 5000); // long enough to read
                } else if (data.type === "ICON_SUGGESTION") {
                    setAiIcons(prev => ({ ...prev, [aiIconKey(data.description || "")]: Array.isArray(data.icons) ? data.icons : [] }));
                } else if (data.type === "SEAT_LINK") {
                    if (data.playerId === localPlayerIdRef.current && gameIdRef.current) {
                        // We made ourselves a new link: this device keeps working with the new secret.
                        setSeatToken(gameIdRef.current, data.token);
                    }
                    if (gameIdRef.current) {
                        setSeatLink({ playerId: data.playerId, url: personalLinkUrl(gameIdRef.current, data.token) });
                    }
                } else if (data.type === "WATCHING") {
                    joinedRef.current = true;
                    setIsConnected(true);
                    setWatching(true);
                    reconnectAttemptsRef.current = 0;
                    if (gameIdRef.current) ensureUrlHasGame(gameIdRef.current);
                } else if (data.type === "JOINED") {
                    setLocalPlayerId(data.playerId || null);
                    localPlayerIdRef.current = data.playerId || null;
                    const joinedName = sanitizePlayerName(data.name || "") || normalizedName;
                    joinNameRef.current = joinedName;
                    // Remember the name for next time, unless this tab is playing someone else's seat or a demo.
                    if (gameIdRef.current && !usingTabToken(gameIdRef.current) && !isDemoGame(gameIdRef.current)) localStorage.setItem('white_elephant_name', joinedName);
                    joinedRef.current = true;
                    setIsConnected(true);
                    joinIntentRef.current = "join"; // it exists now: reconnects are plain joins
                    reconnectAttemptsRef.current = 0;
                    if (gameIdRef.current) ensureUrlHasGame(gameIdRef.current);
                    if (data.playerToken && gameIdRef.current) {
                        setSeatToken(gameIdRef.current, data.playerToken);
                    }
                    // The front page offers this game next time (not a demo, nor someone else's seat in this tab).
                    if (gameIdRef.current && !usingTabToken(gameIdRef.current) && !isDemoGame(gameIdRef.current)) {
                        rememberLastGame(gameIdRef.current, joinedName);
                    }
                    if (gameIdRef.current) {
                        try {
                            sessionStorage.setItem("white_elephant_active_game", gameIdRef.current);
                            sessionStorage.setItem("white_elephant_active_name", joinedName);
                        } catch {
                            // ignore
                        }
                    }
                    if (pendingStartDemoRef.current) {
                        const { as, seats, boomerang } = pendingStartDemoRef.current;
                        pendingStartDemoRef.current = false;
                        ws.send(JSON.stringify({ type: "START_DEMO", as, ...(seats ? { seats } : {}), ...(boomerang ? { boomerang: true } : {}) }));
                    }
                    if (pendingActionRef.current) {
                        const action = pendingActionRef.current;
                        pendingActionRef.current = null;
                        ws.send(JSON.stringify(action));
                        lastSentActionRef.current = action;
                        lastSentAtRef.current = Date.now();
                    }
                } else if (data.type === "ERROR") {
                    const message = data.message || "The game could not do that action.";
                    // Decided by the error's code, never its wording (see shared/errors.ts).
                    const code = data.code as ErrorCode | undefined;
                    const isRecoverableSessionError = code === "SESSION_ENDED";
                    if (code === "UPDATE_REQUIRED") {
                        // Too old to play with this server: load the new version (the seat is remembered).
                        requestAppUpdate("required", "protocol");
                        setActionError(message);
                        return;
                    }
                    // Join refusals: show them on the landing page instead of leaving the user half-joined.
                    const isFatalSessionError = !joinedRef.current && !!code && JOIN_REFUSALS.has(code);

                    if (isRecoverableSessionError) {
                        const now = Date.now();
                        const last = lastSentActionRef.current;
                        const withinWindow = now - lastSentAtRef.current <= RESYNC_REPLAY_WINDOW_MS;
                        const replay = withinWindow ? last : undefined;
                        beginResync("session", replay);
                        return;
                    }

                    if (isFatalSessionError) {
                        // The game or this seat is gone: the front page stops offering it.
                        if ((code === "NO_SUCH_GAME" || code === "LINK_INVALID") && gameIdRef.current) forgetLastGame(gameIdRef.current);
                        resetClientState(message);
                    } else {
                        setActionError(message);
                    }
                }
            } catch (e) {
                console.error("Error parsing message", e);
            }
        };

        ws.onerror = () => {
            if (!isCurrent()) return;
            setIsConnecting(false);
            setConnectionError("Could not reach the server. Check your connection and try again.");
        };

        ws.onclose = (event) => {
            if (!isCurrent()) return;
            if (DEBUG_WS) console.log('Disconnected');
            setIsConnected(false);
            setIsConnecting(false);
            wsRef.current = null;
            joinedRef.current = false;
            clearHeartbeat();

            // Intentional client closes (resync/reconnect/fatal) should not trigger reconnect loops.
            if (event?.code === CloseCode.EXPIRED) {
                if (gameIdRef.current) forgetLastGame(gameIdRef.current);
                return;
            }
            // Removed from the lobby by the host: back to the landing page, no reconnect.
            if (event?.code === CloseCode.REMOVED) {
                if (gameIdRef.current) {
                    try {
                        clearSeatToken(gameIdRef.current);
                    } catch {
                        // ignore
                    }
                    forgetLastGame(gameIdRef.current);
                }
                resetClientState("The host removed you from this game.");
                return;
            }
            // The server closed our seat on purpose: say why (by close code), and don't fight for the seat.
            if (event?.code === CloseCode.REPLACED || event?.code === CloseCode.SEAT_RELEASED || event?.code === CloseCode.LINK_REPLACED || event?.code === CloseCode.RESTORED) {
                const msg = event.code === CloseCode.SEAT_RELEASED
                    ? "The host released your seat. Rejoin the game."
                    : event.code === CloseCode.RESTORED
                        ? "The host restored this game from a backup. Join again with your name, or open the new personal link from the host."
                    : event.code === CloseCode.LINK_REPLACED
                        ? "The host made you a new personal link. Open the new one to keep playing."
                        : "Your seat is open on another device now. To play on this device, open your personal link again.";
                if ((event.code === CloseCode.LINK_REPLACED || event.code === CloseCode.RESTORED) && gameIdRef.current) {
                    clearSeatToken(gameIdRef.current);
                }
                // The seat isn't this browser's any more (another device still holding it is fine).
                if (event.code !== CloseCode.REPLACED && gameIdRef.current) forgetLastGame(gameIdRef.current);
                setConnectionError(msg);
                setLocalPlayerId(null);
                localPlayerIdRef.current = null;
                setSeatLink(null);
                setGameState(null);
                try {
                    sessionStorage.removeItem("white_elephant_active_game");
                    sessionStorage.removeItem("white_elephant_active_name");
                } catch {
                    // ignore
                }
                return;
            }
            if (gameIdRef.current && joinNameRef.current !== null) {
                scheduleReconnect("close", false);
                return;
            }
        };

        wsRef.current = ws;
        return true;
    };

    // While reconnecting, try again at once when the network comes back or the tab is shown again
    // (a phone waking up, a laptop rejoining Wi-Fi), instead of waiting out the retry timer.
    const reconnectNowRef = useRef<() => void>(() => {});
    useEffect(() => {
        reconnectNowRef.current = () => {
            if (document.visibilityState === "hidden") return;
            if (reconnectAttemptsRef.current === 0 || !gameIdRef.current || joinNameRef.current === null) return;
            const ws = wsRef.current;
            if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
            clearReconnectTimer();
            reconnectingRef.current = false;
            scheduleReconnect("close", true);
        };
    });
    useEffect(() => {
        const now = () => reconnectNowRef.current();
        window.addEventListener("online", now);
        window.addEventListener("focus", now);
        document.addEventListener("visibilitychange", now);
        return () => {
            window.removeEventListener("online", now);
            window.removeEventListener("focus", now);
            document.removeEventListener("visibilitychange", now);
        };
    }, []);

    const connect = (gameId: string, name: string, intent: "create" | "join" = "join", opts: { hostPlays?: boolean } = {}) => {
        joinIntentRef.current = intent;
        hostPlaysRef.current = opts.hostPlays !== false;
        if (watchingRef.current) {
            // From watching to playing: a fresh connection that takes a seat.
            watchingRef.current = false;
            setWatching(false);
            return connectInternal(gameId, name, { force: true });
        }
        return connectInternal(gameId, name);
    };

    const stopWatching = () => resetClientState();

    const watchGame = (gameId: string) => {
        joinIntentRef.current = "join";
        watchingRef.current = true;
        return connectInternal(gameId, "");
    };

    const createGame = async () => {
        // Keep invite links short/stable; must match GAME_ID_RE.
        return generateGameId();
    };

    const startDemoGame = async (name: string, as: DemoKind = "host", seats?: number, boomerang = false) => {
        const gameId = await createGame();
        pendingStartDemoRef.current = { as, seats, boomerang };
        markDemoGame(gameId);
        connect(gameId, name, "create");
    };

    const restoreIntoNewGame = async (name: string, backup: unknown) => {
        const gameId = await createGame();
        // Sent once the new game has seated us as its host.
        pendingActionRef.current = { type: "IMPORT_BACKUP", confirm: true, backup };
        connect(gameId, name, "create");
    };

    const stopDemoGame = () => {
        sendAction({ type: "STOP_DEMO" });
    };

    const leaveGame = (opts?: { away?: boolean }) => {
        // You left it: the front page stops offering it (unless you only stepped away mid-game).
        // Watching, or playing someone else's seat from their link in this tab, isn't this browser's own seat.
        const leaving = gameIdRef.current ? normalizeGameId(gameIdRef.current) : "";
        if (leaving && !opts?.away && !watchingRef.current && !usingTabToken(leaving)) forgetLastGame(leaving);
        resetClientState();
        window.history.pushState({}, "", "/");
    };

    const clearConnectionError = () => {
        setConnectionError(null);
    };
    const clearActionError = () => {
        setActionError(null);
    };

    const sendAction = (action: GameAction) => {
        if (DEBUG_WS) console.log("Sending action:", action, "IsConnected:", isConnected);
        setActionError(null);
        if (!action || typeof action.type !== "string") {
            setActionError("Invalid action.");
            return;
        }

        // Never send gameplay actions until we've been JOINED (prevents "session not active" rejects).
        if (action.type !== "JOIN" && action.type !== "PING" && !joinedRef.current) {
            pendingActionRef.current = action;
            beginResync("session");
            return;
        }

        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(action));
            if (action.type !== "PING" && action.type !== "JOIN") {
                lastSentActionRef.current = action;
                lastSentAtRef.current = Date.now();
            }
            return;
        }

        console.warn("WS not connected, queuing action");
        pendingActionRef.current = action;
        if (gameIdRef.current && joinNameRef.current !== null) {
            scheduleReconnect("close", true);
            return;
        }

        setActionError("You are not connected. Rejoin the game, then try again.");
    };

    const requestSeatLink = (targetPlayerId: string, regenerate = false) => {
        sendAction({ type: "SEAT_LINK", targetPlayerId, regenerate });
    };
    const clearSeatLink = () => setSeatLink(null);
    const requestAiIcon = (description: string) => {
        const key = aiIconKey(description);
        if (!key || aiIconAskedRef.current.has(key)) return;
        aiIconAskedRef.current.add(key);
        sendAction({ type: "SUGGEST_ICON", description });
    };

    const requestAiWrap = (description: string) => {
        const key = aiIconKey(description);
        if (!key || aiWrapAskedRef.current.has(key)) return;
        aiWrapAskedRef.current.add(key);
        sendAction({ type: "SUGGEST_WRAP", description });
    };
    const requestLinkPreview = (url: string) => {
        if (!url || linkAskedRef.current.has(url)) return;
        linkAskedRef.current.add(url);
        sendAction({ type: "PREVIEW_LINK", url });
    };
    const shakeGift = (giftId: string) => sendAction({ type: "SHAKE", giftId });
    const requestBackup = () => sendAction({ type: "EXPORT_BACKUP" });
    const restoreBackup = (backup: unknown) => sendAction({ type: "IMPORT_BACKUP", confirm: true, backup });
    const onPresence = (listener: (msg: PresenceIn) => void) => {
        presenceListeners.current.add(listener);
        return () => { presenceListeners.current.delete(listener); };
    };
    const sendPresence = (msg: PresenceOut) => {
        const ws = wsRef.current;
        // "type" first: the server spots presence by its opening bytes and skips the action path.
        if (ws && ws.readyState === WebSocket.OPEN && joinedRef.current) ws.send(JSON.stringify({ type: "PRESENCE", ...msg }));
    };

    const playerId = localPlayerId;
    const myPlayer = gameState?.players.find(p => p.id === playerId);
    const isAdmin = !!myPlayer?.isAdmin;
    const isCoAdmin = !!myPlayer?.isCoAdmin;

    // Development only: once everyone's ready, the browser tests start a real game at once instead of
    // waiting out the lobby countdown (e2e/lobby.ts), as the server's own tests do: START_GAME skips
    // it. Only a host or co-host's page sends it; it says whether it did.
    useEffect(() => {
        if (!import.meta.env.DEV) return;
        const w = window as unknown as { __wejStartNow?: () => boolean };
        w.__wejStartNow = () => {
            const ws = wsRef.current;
            if (!(isAdmin || isCoAdmin) || !joinedRef.current || ws?.readyState !== WebSocket.OPEN) return false;
            ws.send(JSON.stringify({ type: "START_GAME" }));
            return true;
        };
        return () => { delete w.__wejStartNow; };
    }, [isAdmin, isCoAdmin]);

    return (
        <GameContext.Provider value={{ gameState, playerId, isAdmin, isCoAdmin, isConnecting, connect, watchGame, watching, stopWatching, createGame, startDemoGame, stopDemoGame, leaveGame, sendAction, isConnected, connectionError, actionError, clearConnectionError, clearActionError, seatLink, requestSeatLink, clearSeatLink, aiIcons, requestAiIcon, aiWraps, requestAiWrap, linkPreviews, requestLinkPreview, shakeGift, shakes, shakeFeel, restPoses, botThought, onPresence, sendPresence, requestBackup, backupSavedAt, restoreBackup, restoreIntoNewGame }}>
            {children}
        </GameContext.Provider>
    );
};

// eslint-disable-next-line react-refresh/only-export-components -- the hook lives next to its provider
export const useGame = () => {
    const context = useContext(GameContext);
    if (!context) throw new Error("useGame must be used within a GameProvider");
    return context;
};
