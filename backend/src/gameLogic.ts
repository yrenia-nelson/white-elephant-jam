
export type Player = {
    id: string;
    name: string;
};

export type Gift = {
    id: string;
    description: string;
    ownerId: string | null;
    isUnwrapped: boolean;
    stealsLeft: number;
};

export type GameStatus = "LOBBY" | "PLAYING" | "ENDED";

export class GameLogic {
    players: Map<string, Player> = new Map();
    gifts: Gift[] = [];
    status: GameStatus = "LOBBY";

    turnOrder: string[] = [];
    currentPlayerIndex: number = 0;
    activePlayerId: string | null = null;

    // Helper to generate UUIDs, can be overridden for testing if needed
    generateId(): string {
        return crypto.randomUUID();
    }

    addPlayer(id: string, name: string) {
        if (this.players.has(id)) return;
        this.players.set(id, { id, name });
    }

    addGift(description: string, ownerId?: string): Gift {
        if (this.status !== "LOBBY") throw new Error("Cannot add gift after game started");

        const gift: Gift = {
            id: this.generateId(),
            description,
            ownerId: ownerId ?? null,
            isUnwrapped: false,
            stealsLeft: 3
        };
        this.gifts.push(gift);
        return gift;
    }

    startGame(customOrder?: string[]) {
        if (this.status !== "LOBBY") return;
        this.status = "PLAYING";

        // Shuffle players or use custom order
        if (customOrder) {
            // Validate custom order contains all players
            // For simplicity, we just use it and assume checking done or just filter valid IDs
            const validIds = new Set(this.players.keys());
            this.turnOrder = customOrder.filter(id => validIds.has(id));
            // Append anyone missing?
            const present = new Set(this.turnOrder);
            for (const id of this.players.keys()) {
                if (!present.has(id)) this.turnOrder.push(id);
            }
        } else {
            this.turnOrder = Array.from(this.players.keys());
            for (let i = this.turnOrder.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [this.turnOrder[i], this.turnOrder[j]] = [this.turnOrder[j], this.turnOrder[i]];
            }
        }

        this.currentPlayerIndex = 0;
        this.activePlayerId = this.turnOrder[0];
    }

    unwrapGift(playerId: string, giftId: string) {
        if (this.status !== "PLAYING") return;
        if (playerId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.ownerId || gift.isUnwrapped) return;

        gift.ownerId = playerId;
        gift.isUnwrapped = true;

        this.advanceTurn();
    }

    stealGift(thiefId: string, giftId: string) {
        if (this.status !== "PLAYING") return;
        if (thiefId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || !gift.isUnwrapped || !gift.ownerId || gift.ownerId === thiefId || gift.stealsLeft <= 0) {
            return;
        }

        const victimId = gift.ownerId;

        // Transfer
        gift.ownerId = thiefId;
        gift.stealsLeft--;

        // Victim goes next
        this.activePlayerId = victimId;
    }

    advanceTurn() {
        let nextIndex = this.currentPlayerIndex;

        // If the scheduled player has a gift, move to next.
        // We loop because the next scheduled player might already have a gift (if they were a victim earlier and picked one).
        // Actually, in standard play, you only skip if they have a gift.

        // But we need to update currentPlayerIndex to the first person who needs a turn.
        // However, we only increment `currentPlayerIndex` if the *current scheduled player* is satisfied (has a gift).

        // Let's check the player at `currentPlayerIndex`.
        while (nextIndex < this.turnOrder.length) {
            const scheduledPlayerId = this.turnOrder[nextIndex];
            const hasGift = this.gifts.some(g => g.ownerId === scheduledPlayerId);

            if (!hasGift) {
                // This player needs to go
                this.currentPlayerIndex = nextIndex;
                this.activePlayerId = scheduledPlayerId;
                return;
            }
            nextIndex++;
        }

        // Check if everyone has a gift?
        // Special rule: First player might get to steal at the end.
        // For simplicity, let's just end the game if we run off the end.
        this.status = "ENDED";
        this.activePlayerId = null;
    }

    getState() {
        return {
            players: Array.from(this.players.values()).map(p => ({
                ...p,
                hasGift: this.gifts.some(g => g.ownerId === p.id)
            })),
            gifts: this.gifts,
            status: this.status,
            turnOrder: this.turnOrder,
            activePlayerId: this.activePlayerId,
            currentPlayerIndex: this.currentPlayerIndex
        };
    }
}
