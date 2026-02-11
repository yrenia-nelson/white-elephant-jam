
export type Player = {
    id: string;
    name: string;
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

export class GameLogic {
    players: Map<string, Player> = new Map();
    gifts: Gift[] = [];
    status: GameStatus = "LOBBY";
    adminId: string | null = null;
    coAdminIds: Set<string> = new Set();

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
        if (!this.adminId) {
            this.adminId = id;
        }
    }

    addGift(description: string, submittedById?: string): Gift {
        if (this.status !== "LOBBY") throw new Error("Cannot add gift after game started");
        if (submittedById && this.gifts.some(g => g.submittedById === submittedById)) {
            throw new Error("You already added a gift.");
        }
        if (!description?.trim()) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift: Gift = {
            id: this.generateId(),
            description: description.trim(),
            submittedById: submittedById ?? null,
            ownerId: null,
            isUnwrapped: false,
            stealsLeft: 3
        };
        this.gifts.push(gift);
        return gift;
    }

    updateGift(giftId: string, description: string, submittedById: string) {
        if (this.status !== "LOBBY") throw new Error("Cannot edit gift after game started");
        if (!description?.trim()) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift) throw new Error("Gift not found");
        if (gift.submittedById !== submittedById) {
            throw new Error("You can only edit your own gift.");
        }

        gift.description = description.trim();
    }

    removeGift(giftId: string, submittedById: string) {
        if (this.status !== "LOBBY") throw new Error("Cannot retract gift after game started");

        const giftIndex = this.gifts.findIndex(g => g.id === giftId);
        if (giftIndex < 0) throw new Error("Gift not found");
        if (this.gifts[giftIndex].submittedById !== submittedById) {
            throw new Error("You can only retract your own gift.");
        }

        this.gifts.splice(giftIndex, 1);
    }

    private isAdminLike(playerId: string): boolean {
        return this.adminId === playerId || this.coAdminIds.has(playerId);
    }

    canManage(playerId: string): boolean {
        return this.isAdminLike(playerId);
    }

    setCoAdmin(requesterId: string, targetId: string, enabled: boolean) {
        if (this.adminId !== requesterId) throw new Error("Only the admin can manage co-admins");
        if (!this.players.has(targetId)) throw new Error("Player not found");
        if (targetId === this.adminId) throw new Error("Admin is already the primary admin");
        if (enabled) {
            this.coAdminIds.add(targetId);
        } else {
            this.coAdminIds.delete(targetId);
        }
    }

    startGame(customOrder?: string[], requesterId?: string, force = false) {
        if (this.status !== "LOBBY") return;
        if (requesterId && !this.isAdminLike(requesterId)) {
            throw new Error("Only admin or co-admin can start the game");
        }
        if (!force) {
            if (this.players.size < 2) throw new Error("Need at least 2 players to start");
            if (this.gifts.length < this.players.size) throw new Error("Need at least one gift per player");
        }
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

    forceAdvanceTurn(requesterId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only admin or co-admin can advance turns");
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") return;
        if (this.status === "PLAYING") {
            const activeIndex = this.activePlayerId ? this.turnOrder.indexOf(this.activePlayerId) : -1;
            if (activeIndex >= 0) {
                this.currentPlayerIndex = activeIndex + 1;
            } else {
                this.currentPlayerIndex += 1;
            }
        }
        this.advanceTurn();
    }

    forceEndGame(requesterId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only admin or co-admin can end the game");
        this.status = "ENDED";
        this.activePlayerId = null;
    }

    unwrapGift(playerId: string, giftId: string) {
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") return;
        if (playerId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.ownerId || gift.isUnwrapped) return;

        gift.ownerId = playerId;
        gift.isUnwrapped = true;

        if (this.status === "FINAL_STEAL") {
            // If someone was forced to unwrap during final steal (unlikely but possible if gifts left)
            this.status = "ENDED";
            this.activePlayerId = null;
        } else {
            this.advanceTurn();
        }
    }

    stealGift(thiefId: string, giftId: string) {
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") return;
        if (thiefId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || !gift.isUnwrapped || !gift.ownerId || gift.ownerId === thiefId || gift.stealsLeft <= 0) {
            return;
        }

        const victimId = gift.ownerId;

        // Transfer
        gift.ownerId = thiefId;
        gift.stealsLeft--;

        if (this.status === "FINAL_STEAL") {
            // In final steal, the victim gets the next turn to steal back or unwrap
            this.activePlayerId = victimId;
        } else {
            // Victim goes next
            this.activePlayerId = victimId;
        }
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
        if (this.status === "PLAYING" && nextIndex >= this.turnOrder.length) {
            this.status = "FINAL_STEAL";
            this.activePlayerId = this.turnOrder[0];
            return;
        }

        this.status = "ENDED";
        this.activePlayerId = null;
    }

    passFinalSteal(playerId: string) {
        if (this.status !== "FINAL_STEAL") return;
        if (this.activePlayerId !== playerId) return;

        // First player (or whoever is active in the final steal chain) chooses to keep their gift
        this.status = "ENDED";
        this.activePlayerId = null;
    }

    getState() {
        return {
            players: Array.from(this.players.values()).map(p => ({
                ...p,
                hasGift: this.gifts.some(g => g.ownerId === p.id || g.submittedById === p.id),
                isAdmin: p.id === this.adminId,
                isCoAdmin: this.coAdminIds.has(p.id)
            })),
            gifts: this.gifts,
            status: this.status,
            turnOrder: this.turnOrder,
            activePlayerId: this.activePlayerId,
            currentPlayerIndex: this.currentPlayerIndex,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds)
        };
    }

    // Persistable state for storage
    toState() {
        return {
            players: Array.from(this.players.entries()),
            gifts: this.gifts,
            status: this.status,
            turnOrder: this.turnOrder,
            currentPlayerIndex: this.currentPlayerIndex,
            activePlayerId: this.activePlayerId,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds),
        };
    }

    fromState(state: any) {
        this.players = new Map(state.players);
        this.gifts = (state.gifts ?? []).map((gift: any) => ({
            ...gift,
            submittedById: gift.submittedById ?? null
        }));
        this.status = state.status;
        this.turnOrder = state.turnOrder;
        this.currentPlayerIndex = state.currentPlayerIndex;
        this.activePlayerId = state.activePlayerId;
        this.adminId = state.adminId ?? (this.players.size > 0 ? Array.from(this.players.keys())[0] : null);
        this.coAdminIds = new Set(state.coAdminIds ?? []);
    }
}
