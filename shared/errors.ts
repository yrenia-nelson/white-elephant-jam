/**
 * Machine-readable reasons, shared by server and client. The client decides what to do from these
 * codes, never from the wording of a message, so the wording can change freely (and be translated).
 */

/** Why the server closed a connection. WebSocket close codes 4000-4999 are reserved for apps. */
export const CloseCode = {
    /** Nobody played for a long time; the game is gone. */
    EXPIRED: 4000,
    /** The same seat connected from another device (or tab). */
    REPLACED: 4001,
    /** A host removed this player from the game. */
    REMOVED: 4002,
    /** A host released this seat (it's free for someone to take again). */
    SEAT_RELEASED: 4003,
    /** A host made this player a new personal link; the old one no longer works. */
    LINK_REPLACED: 4004,
    /** A host restored the game from a backup: every seat starts over (rejoin by name or a new link). */
    RESTORED: 4005,
} as const;
export type CloseCode = (typeof CloseCode)[keyof typeof CloseCode];

/** Errors the client acts on (beyond showing the message). */
export type ErrorCode =
    /** The socket isn't bound to a seat any more: the client quietly rejoins and retries. */
    | "SESSION_ENDED"
    /** This page is too old to play with the server (see shared/version.ts): it reloads. */
    | "UPDATE_REQUIRED"
    // Refusals to join: shown on the landing page.
    | "NO_SUCH_GAME"
    | "LINK_INVALID"
    | "NAME_REQUIRED"
    | "NAME_RESERVED"
    | "NAME_TAKEN"
    | "NAME_PLAYING"
    | "NAME_CONNECTED"
    | "GAME_STARTED"
    | "GAME_FULL";

/** Refusals to join (a page that must update reloads instead; see src/appUpdate.ts). */
export const JOIN_REFUSALS: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
    "NO_SUCH_GAME", "LINK_INVALID", "NAME_REQUIRED", "NAME_RESERVED", "NAME_TAKEN", "NAME_PLAYING",
    "NAME_CONNECTED", "GAME_STARTED", "GAME_FULL",
]);

/** A refusal the client needs to recognize: the message is for people, the code is for code. */
export class GameError extends Error {
    readonly code: ErrorCode;
    constructor(code: ErrorCode, message: string) {
        super(message);
        this.name = "GameError";
        this.code = code;
    }
}
