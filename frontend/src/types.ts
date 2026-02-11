export type Player = {
    id: string;
    name: string;
    hasGift?: boolean;
};

export type Gift = {
    id: string;
    description: string;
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
};
