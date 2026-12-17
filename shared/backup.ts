/**
 * A host's backup of a whole game, as a JSON file: download it from the game screen, restore it into
 * a new game or over the current one. The server builds and reads it (worker/backup.ts); the browser
 * only checks the outside of it before sending it (checkBackupFile) and saves the download.
 *
 * It holds private things: who brought which gift, and what's inside the gifts still wrapped. It never
 * holds personal links or any other seat secret, so it can't sign anyone in.
 */
import type { GameEventType, GameStatus, ReversePass, RoomStyle } from "./protocol";
import type { Wrap } from "./wrap";
import type { PlayerLook } from "./look";
import { sanitizePlayerName } from "./text";

export const BACKUP_FORMAT = "white-elephant-jam-backup";
/** Bump when the shape changes in a way older readers can't follow (and teach the reader the old one). */
export const BACKUP_VERSION = 1;
/**
 * The largest backup file we accept. A full game (60 players with shop links, 250 log lines, every
 * field at its longest) is well under half of this; Durable Objects accept far bigger WebSocket messages.
 */
export const MAX_BACKUP_BYTES = 512 * 1024;
/** Same as the live game: more than this doesn't fit a game. */
export const MAX_BACKUP_PLAYERS = 60;

export type BackupGift = {
    id: string;
    description: string;
    icon?: string;
    wrap?: Wrap;
    link?: string;
    photo?: string;
    submittedById: string | null;
    ownerId: string | null;
    isUnwrapped: boolean;
    stealsLeft: number;
};

export type GameBackup = {
    format: typeof BACKUP_FORMAT;
    version: typeof BACKUP_VERSION;
    exportedAt: number;
    game: {
        status: GameStatus;
        /** `look`: what they picked for their figure (shared/look.ts), if anything. */
        players: { id: string; name: string; look?: PlayerLook }[];
        hostId: string;
        coHostIds: string[];
        gifts: BackupGift[];
        turnOrder: string[];
        currentPlayerIndex: number;
        activePlayerId: string | null;
        firstMoverId: string | null;
        lastSteal: { giftId: string; victimId: string } | null;
        /** Steals made and suffered by each player (for the end-of-game awards). */
        tally: { steals: Record<string, number>; robbed: Record<string, number>; sold?: Record<string, number> };
        startedAt: number | null;
        /** False when the host only ran the game (no gift, no turn). */
        hostPlays: boolean;
        /** How many times each gift can be stolen before it locks. */
        stealsPerGift: number;
        /** Boomerang mode (absent: off), and its way back once it's begun. */
        boomerang?: boolean;
        /** The own-gift rule: nobody opens, steals or swaps for their own gift (absent: off). */
        noOwnGift?: boolean;
        reversePass?: ReversePass;
        events: { timestamp: number; type: GameEventType; actorId: string | null; message: string }[];
    };
    settings: { roomStyle?: RoomStyle; turnTimerMs: number; giversOnOpen: boolean; budget: string; notes: string; topic: string };
    /** Only which gifts their giver has marked as sent. */
    delivery: { sentGiftIds: string[] };
};

/** What the browser can tell about a file before sending it: enough to ask "restore this?". */
export type BackupSummary = { hostName: string; players: number; gifts: number; status: GameStatus; exportedAt: number };

/**
 * A quick look at a chosen file: is it a backup, a version we read, and small enough? The server
 * checks everything again (and more); this only gives a clear answer before anything is sent.
 */
export function checkBackupFile(text: string): { ok: true; backup: unknown; summary: BackupSummary } | { ok: false; error: string } {
    if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
        return { ok: false, error: `That file is too big to be a game backup (the limit is ${MAX_BACKUP_BYTES / 1024} KB).` };
    }
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return { ok: false, error: "That file is not a White Elephant Jam backup. Pick the .json file you downloaded with Download backup." };
    }
    const versionError = backupVersionError(raw);
    if (versionError) return { ok: false, error: versionError };
    const b = raw as GameBackup;
    const players = Array.isArray(b.game?.players) ? b.game.players : [];
    const host = players.find(p => p && p.id === b.game?.hostId);
    return {
        ok: true,
        backup: raw,
        summary: {
            hostName: sanitizePlayerName(host?.name),
            players: players.length,
            gifts: Array.isArray(b.game?.gifts) ? b.game.gifts.length : 0,
            status: b.game?.status,
            exportedAt: typeof b.exportedAt === "number" ? b.exportedAt : 0,
        },
    };
}

/** Why a parsed file isn't a backup we can read, or null when it is. Shared so both sides say the same. */
export function backupVersionError(raw: unknown): string | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw as { format?: unknown }).format !== BACKUP_FORMAT) {
        return "That file is not a White Elephant Jam backup. Pick the .json file you downloaded with Download backup.";
    }
    const version = (raw as { version?: unknown }).version;
    if (version === BACKUP_VERSION) return null;
    if (typeof version === "number" && Number.isInteger(version) && version > BACKUP_VERSION) {
        return `This backup is from a newer version of the game (backup version ${version}). Reload the page to get the newest version, then try again.`;
    }
    return `This backup's version (${typeof version === "number" ? version : "missing"}) can't be read. Only backup version ${BACKUP_VERSION} files can be restored.`;
}

/** e.g. "white-elephant-abc1234-2026-12-18.json" */
export function backupFileName(gameId: string, exportedAt: number): string {
    const day = new Date(exportedAt).toISOString().slice(0, 10);
    return `white-elephant-${gameId.replace(/[^a-z0-9]/gi, "")}-${day}.json`;
}
