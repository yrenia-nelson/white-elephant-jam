/**
 * The real game this browser most recently joined, so the front page can offer "Back to your game".
 *
 * Kept in localStorage under one key. Demo and practice games are never recorded (the caller checks
 * isDemoGame), nor a seat this tab plays from someone else's personal link. Every access is wrapped:
 * private modes and full storage throw, and then there is simply no card.
 *
 * There is no cheap way to ask the server about a seat without joining, so this record is the
 * browser's own best guess: the game marks it ended when it sees the game end, and it is forgotten
 * when you leave, are removed, the game is gone, or the seat's secret is gone.
 */

export type LastGame = {
    gameId: string;
    /** Your name in that game, as the server last told you. */
    name: string;
    /** When you last joined it (ms). */
    joinedAt: number;
    /** The host's topic line, if the game has one. */
    topic?: string;
    /** The game has ended (its results are still there for a while). */
    ended?: boolean;
};

const KEY = "white_elephant_last_game";
const GAME_ID_RE = /^[a-z0-9]{7}$/;

/** Past this, the game has most likely closed (an idle real game closes after 28 days). */
export const LAST_GAME_MAX_AGE_MS = 28 * 24 * 60 * 60 * 1000;

/** The bits of localStorage this uses (the tests pass an in-memory one). */
type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

function store(): Store | null {
    try {
        return (globalThis as { localStorage?: Store }).localStorage ?? null;
    } catch {
        return null;
    }
}

function parse(raw: string | null): LastGame | null {
    if (!raw) return null;
    try {
        const v = JSON.parse(raw) as Partial<LastGame> | null;
        if (!v || typeof v !== "object") return null;
        if (typeof v.gameId !== "string" || !GAME_ID_RE.test(v.gameId)) return null;
        if (typeof v.name !== "string" || typeof v.joinedAt !== "number" || !Number.isFinite(v.joinedAt)) return null;
        return {
            gameId: v.gameId,
            name: v.name.slice(0, 40),
            joinedAt: v.joinedAt,
            ...(typeof v.topic === "string" && v.topic ? { topic: v.topic.slice(0, 200) } : {}),
            ...(v.ended === true ? { ended: true } : {}),
        };
    } catch {
        return null;
    }
}

export function readLastGame(s: Store | null = store()): LastGame | null {
    if (!s) return null;
    try {
        return parse(s.getItem(KEY));
    } catch {
        return null;
    }
}

function write(s: Store | null, game: LastGame) {
    if (!s) return;
    try {
        s.setItem(KEY, JSON.stringify(game));
    } catch {
        // storage full or blocked: no card, nothing else breaks
    }
}

/** You joined this game: it becomes the one the front page offers. */
export function rememberLastGame(gameId: string, name: string, now = Date.now(), s: Store | null = store()) {
    if (!GAME_ID_RE.test(gameId) || !name) return;
    const prev = readLastGame(s);
    const same = prev?.gameId === gameId;
    write(s, {
        gameId, name, joinedAt: now,
        ...(same && prev?.topic ? { topic: prev.topic } : {}),
        ...(same && prev?.ended ? { ended: true } : {}),
    });
}

/** What the game itself says now (topic, renamed, ended). Only touches the record for that game. */
export function updateLastGame(gameId: string, patch: { name?: string; topic?: string; ended?: boolean }, s: Store | null = store()) {
    const prev = readLastGame(s);
    if (!prev || prev.gameId !== gameId) return;
    const next: LastGame = { ...prev };
    if (patch.name) next.name = patch.name;
    if (patch.topic !== undefined) {
        if (patch.topic) next.topic = patch.topic;
        else delete next.topic;
    }
    if (patch.ended !== undefined) {
        if (patch.ended) next.ended = true;
        else delete next.ended;
    }
    if (next.name === prev.name && next.topic === prev.topic && next.ended === prev.ended) return;
    write(s, next);
}

/** Forget it: you left, dismissed the card, or the seat or game is gone. With a gameId, only if it's that game. */
export function forgetLastGame(gameId?: string, s: Store | null = store()) {
    if (!s) return;
    try {
        if (gameId !== undefined && readLastGame(s)?.gameId !== gameId) return;
        s.removeItem(KEY);
    } catch {
        // ignore
    }
}

export type LastGameCard =
    | { kind: "rejoin"; game: LastGame }
    /** `canOpen`: this browser still holds the seat, so it can open the results again. */
    | { kind: "ended"; game: LastGame; canOpen: boolean }
    | null;

/**
 * What the front page shows: a Rejoin card, a quiet "has ended" line, or nothing. Nothing when
 * there's no record, it's too old, or this browser no longer holds the seat's secret.
 */
export function lastGameCard(game: LastGame | null, hasSeatToken: boolean, now = Date.now()): LastGameCard {
    if (!game) return null;
    if (now - game.joinedAt > LAST_GAME_MAX_AGE_MS) return null;
    if (game.ended) return { kind: "ended", game, canOpen: hasSeatToken };
    if (!hasSeatToken) return null;
    return { kind: "rejoin", game };
}

/** The topic, shortened for one line, or the game's code when it has none. */
export function lastGameLabel(game: LastGame): string {
    const topic = (game.topic ?? "").replace(/\s+/g, " ").trim();
    if (!topic) return game.gameId;
    return topic.length > 48 ? `${topic.slice(0, 47).trimEnd()}…` : topic;
}

/** This site's address as people type it ("white-elephant-jam.cc.workers.dev"; staging and dev say their own). */
export function siteAddress(): string {
    try {
        return (globalThis as { location?: { host?: string } }).location?.host?.replace(/^www\./, "") || "white-elephant-jam.cc.workers.dev";
    } catch {
        return "white-elephant-jam.cc.workers.dev";
    }
}
