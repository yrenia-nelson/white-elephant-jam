export type Player = {
    id: string;
    name: string;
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

export type GameState = {
    players: Player[];
    gifts: Gift[];
    status: GameStatus;
    turnOrder: string[];
    activePlayerId: string | null;
    currentPlayerIndex: number;
    adminId?: string | null;
    coAdminIds?: string[];
    connectedPlayerIds?: string[];
};
