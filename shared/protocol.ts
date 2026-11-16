/**
 * Wire format between the Worker and the browser. The Worker builds these shapes
 * (worker/gameLogic.ts, worker/gameState.ts) and the React app consumes them.
 */
export type Player = {
    id: string;
    name: string;
    isBot?: boolean;
    hasGift?: boolean;
    isAdmin?: boolean;
    isCoAdmin?: boolean;
};

export type Gift = {
    id: string;
    description: string;
    submittedById: string | null;
    ownerId: string | null;
    isUnwrapped: boolean;
    stealsLeft: number;
};

export type GameStatus = "LOBBY" | "PLAYING" | "FINAL_STEAL" | "ENDED";

export type GameEvent = {
    id: string;
    timestamp: number;
    type: GameEventType;
    actorId: string | null;
    message: string;
};

export type GameEventType =
    | "JOINED"
    | "REJOINED"
    | "STARTED"
    | "FORCE_STARTED"
    | "GIFT_ADDED"
    | "GIFT_UPDATED"
    | "GIFT_REMOVED"
    | "UNWRAPPED"
    | "STOLEN"
    | "SWAPPED"
    | "PASSED_FINAL"
    | "FORCED_NEXT_TURN"
    | "FORCED_END_GAME"
    | "CO_ADMIN_UPDATED"
    | "SEAT_RELEASED"
    | "DEMO_STARTED"
    | "DEMO_STOPPED";

export type LastSteal = {
    giftId: string;
    victimId: string;
};

/** Game state as sent to one player (`STATE_UPDATE`). */
export type GameState = {
    players: Player[];
    gifts: Gift[];
    events: GameEvent[];
    status: GameStatus;
    turnOrder: string[];
    activePlayerId: string | null;
    currentPlayerIndex: number;
    adminId?: string | null;
    coAdminIds?: string[];
    connectedPlayerIds?: string[];
    demoMode?: boolean;
    demoStopReason?: string | null;
    /** The most recent steal; its victim can't take that gift straight back. */
    lastSteal?: LastSteal | null;
};

/** Messages the server sends. */
export type ServerMessage =
    | { type: "STATE_UPDATE"; state: GameState }
    | { type: "JOINED"; playerId: string; playerToken: string }
    | { type: "ERROR"; message: string }
    | { type: "PONG" };
