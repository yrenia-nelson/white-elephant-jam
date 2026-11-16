
export type Player = {
    id: string;
    name: string;
    isBot?: boolean;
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

// Tracks the most recent steal so the victim can't immediately take the same gift back
// (no "ping-pong" steals). Cleared as soon as any other turn action happens.
export type LastSteal = {
    giftId: string;
    victimId: string;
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

export type GameEvent = {
    id: string;
    timestamp: number;
    type: GameEventType;
    actorId: string | null;
    message: string;
};

const MAX_PLAYER_NAME_LEN = 24;
const MAX_GIFT_DESC_LEN = 120;

// Control characters plus invisible formatting characters (zero-width space, bidi overrides,
// byte-order mark) that could make two different names look identical or reorder text.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

function cleanText(raw: unknown, maxLength: number): string {
    if (typeof raw !== "string") return "";
    const cleaned = raw.normalize("NFC").replace(UNSAFE_CHARS, "").replace(/\s+/g, " ").trim();
    // Cut by whole characters so an emoji is never split in half.
    return Array.from(cleaned).slice(0, maxLength).join("").trim();
}

export function sanitizePlayerName(raw: unknown): string {
    return cleanText(raw, MAX_PLAYER_NAME_LEN);
}

function sanitizeGiftDescription(raw: unknown): string {
    return cleanText(raw, MAX_GIFT_DESC_LEN);
}

function shuffled<T>(items: T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export class GameLogic {
    players: Map<string, Player> = new Map();
    gifts: Gift[] = [];
    events: GameEvent[] = [];
    status: GameStatus = "LOBBY";
    adminId: string | null = null;
    coAdminIds: Set<string> = new Set();

    turnOrder: string[] = [];
    currentPlayerIndex: number = 0;
    activePlayerId: string | null = null;
    lastSteal: LastSteal | null = null;
    private readonly maxEvents = 250;

    // Helper to generate UUIDs, can be overridden for testing if needed
    generateId(): string {
        return crypto.randomUUID();
    }

    addPlayer(id: string, name: string, isBot = false) {
        if (this.players.has(id)) return;
        const safeName = sanitizePlayerName(name) || (isBot ? "Bot" : "Player");
        this.players.set(id, isBot ? { id, name: safeName, isBot: true } : { id, name: safeName });
        if (!this.adminId) {
            this.adminId = id;
        }
    }

    addGift(description: string, submittedById?: string): Gift {
        if (this.status !== "LOBBY") throw new Error("Cannot add gift after game started");
        if (submittedById && this.gifts.some(g => g.submittedById === submittedById)) {
            throw new Error("You already added a gift.");
        }
        const safeDescription = sanitizeGiftDescription(description);
        if (!safeDescription) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift: Gift = {
            id: this.generateId(),
            description: safeDescription,
            submittedById: submittedById ?? null,
            ownerId: null,
            isUnwrapped: false,
            stealsLeft: 3
        };
        this.gifts.push(gift);
        if (submittedById) {
            const playerName = this.players.get(submittedById)?.name ?? "A player";
            this.recordEvent("GIFT_ADDED", `${playerName} added a gift to the pile.`, submittedById);
        }
        return gift;
    }

    updateGift(giftId: string, description: string, submittedById: string) {
        if (this.status !== "LOBBY") throw new Error("Cannot edit gift after game started");
        const safeDescription = sanitizeGiftDescription(description);
        if (!safeDescription) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift) throw new Error("Gift not found");
        if (gift.submittedById !== submittedById) {
            throw new Error("You can only edit your own gift.");
        }
        if (gift.description === safeDescription) {
            return;
        }

        gift.description = safeDescription;
        const playerName = this.players.get(submittedById)?.name ?? "A player";
        this.recordEvent("GIFT_UPDATED", `${playerName} updated their gift.`, submittedById);
    }

    removeGift(giftId: string, submittedById: string) {
        if (this.status !== "LOBBY") throw new Error("Cannot retract gift after game started");

        const giftIndex = this.gifts.findIndex(g => g.id === giftId);
        if (giftIndex < 0) throw new Error("Gift not found");
        if (this.gifts[giftIndex].submittedById !== submittedById) {
            throw new Error("You can only retract your own gift.");
        }

        this.gifts.splice(giftIndex, 1);
        const playerName = this.players.get(submittedById)?.name ?? "A player";
        this.recordEvent("GIFT_REMOVED", `${playerName} retracted their gift.`, submittedById);
    }

    recordEvent(type: GameEventType, message: string, actorId: string | null = null) {
        this.events.push({
            id: this.generateId(),
            timestamp: Date.now(),
            type,
            actorId,
            message
        });
        if (this.events.length > this.maxEvents) {
            this.events = this.events.slice(this.events.length - this.maxEvents);
        }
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
        const alreadyCoAdmin = this.coAdminIds.has(targetId);
        if ((enabled && alreadyCoAdmin) || (!enabled && !alreadyCoAdmin)) {
            return;
        }
        const requesterName = this.players.get(requesterId)?.name ?? "Admin";
        const targetName = this.players.get(targetId)?.name ?? "Player";
        if (enabled) {
            this.coAdminIds.add(targetId);
            this.recordEvent("CO_ADMIN_UPDATED", `${requesterName} made ${targetName} a co-admin.`, requesterId);
        } else {
            this.coAdminIds.delete(targetId);
            this.recordEvent("CO_ADMIN_UPDATED", `${requesterName} removed co-admin from ${targetName}.`, requesterId);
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
        if (this.players.size === 0) throw new Error("Need at least 1 player to start");

        // Work out the turn order first so a bad request can't leave the game half-started.
        let turnOrder: string[];
        if (Array.isArray(customOrder)) {
            // Keep known players once each, in the requested order, then append anyone left out.
            const seen = new Set<string>();
            turnOrder = [];
            for (const id of customOrder) {
                if (typeof id === "string" && this.players.has(id) && !seen.has(id)) {
                    seen.add(id);
                    turnOrder.push(id);
                }
            }
            for (const id of this.players.keys()) {
                if (!seen.has(id)) turnOrder.push(id);
            }
        } else {
            turnOrder = shuffled(Array.from(this.players.keys()));
        }

        this.status = "PLAYING";
        this.turnOrder = turnOrder;
        // Shuffle the pile so a gift's position doesn't reveal who added it.
        this.gifts = shuffled(this.gifts);

        this.currentPlayerIndex = 0;
        this.activePlayerId = this.turnOrder[0];
        this.lastSteal = null;
        if (requesterId) {
            const requesterName = this.players.get(requesterId)?.name ?? "A player";
            this.recordEvent(
                force ? "FORCE_STARTED" : "STARTED",
                force ? `${requesterName} force-started the game.` : `${requesterName} started the game.`,
                requesterId
            );
        }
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
        const requesterName = this.players.get(requesterId)?.name ?? "A player";
        this.recordEvent("FORCED_NEXT_TURN", `${requesterName} forced the game to the next turn.`, requesterId);
        this.lastSteal = null;
        this.advanceTurn();
    }

    forceEndGame(requesterId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only admin or co-admin can end the game");
        if (this.status === "ENDED") return;
        this.status = "ENDED";
        this.activePlayerId = null;
        this.lastSteal = null;
        const requesterName = this.players.get(requesterId)?.name ?? "A player";
        this.recordEvent("FORCED_END_GAME", `${requesterName} force-ended the game.`, requesterId);
    }

    unwrapGift(playerId: string, giftId: string) {
        // During the final turn the first player already holds a gift: they may only swap or keep.
        if (this.status !== "PLAYING") return;
        if (playerId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.ownerId || gift.isUnwrapped) return;

        gift.ownerId = playerId;
        gift.isUnwrapped = true;
        this.lastSteal = null;
        const playerName = this.players.get(playerId)?.name ?? "A player";
        this.recordEvent("UNWRAPPED", `${playerName} unwrapped a gift.`, playerId);

        this.advanceTurn();
    }

    /** True when `playerId` may steal `gift` right now (ignores whose turn it is). */
    isStealable(playerId: string, gift: Gift): boolean {
        if (!gift.isUnwrapped || !gift.ownerId || gift.ownerId === playerId || gift.stealsLeft <= 0) {
            return false;
        }
        if (this.lastSteal && this.lastSteal.giftId === gift.id && this.lastSteal.victimId === playerId) {
            return false;
        }
        if (this.status === "FINAL_STEAL" && !this.gifts.some(g => g.ownerId === playerId)) {
            // A final swap needs a gift to hand over.
            return false;
        }
        return true;
    }

    stealGift(thiefId: string, giftId: string) {
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") return;
        if (thiefId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift) return;
        if (this.lastSteal && this.lastSteal.giftId === gift.id && this.lastSteal.victimId === thiefId) {
            throw new Error("You can't steal back the gift that was just taken from you. Pick another gift or unwrap a new one.");
        }
        if (!this.isStealable(thiefId, gift)) return;

        const victimId = gift.ownerId!;
        const thiefName = this.players.get(thiefId)?.name ?? "A player";
        const victimName = this.players.get(victimId)?.name ?? "another player";

        if (this.status === "FINAL_STEAL") {
            // Final turn: the first player swaps their gift for any eligible opened gift, then the game ends.
            const thiefGift = this.gifts.find(g => g.ownerId === thiefId)!;
            gift.ownerId = thiefId;
            gift.stealsLeft--;
            thiefGift.ownerId = victimId;
            this.lastSteal = null;
            this.status = "ENDED";
            this.activePlayerId = null;
            this.recordEvent("SWAPPED", `${thiefName} swapped gifts with ${victimName} to end the game.`, thiefId);
            return;
        }

        gift.ownerId = thiefId;
        gift.stealsLeft--;
        this.lastSteal = { giftId: gift.id, victimId };
        this.recordEvent("STOLEN", `${thiefName} stole from ${victimName}.`, thiefId);

        // The victim goes next (out of the normal turn order).
        this.activePlayerId = victimId;
        if (!this.hasLegalMove(victimId)) {
            // Nothing else to do (no wrapped gifts, nothing else stealable): waive the steal-back block.
            this.lastSteal = null;
            if (!this.hasLegalMove(victimId)) {
                // Still stuck (everything is locked): move on rather than freezing the game.
                this.advanceTurn();
            }
        }
    }

    /** True when `playerId` could unwrap or steal something right now. */
    hasLegalMove(playerId: string): boolean {
        if (this.gifts.some(g => !g.isUnwrapped && !g.ownerId)) return true;
        return this.gifts.some(g => this.isStealable(playerId, g));
    }

    advanceTurn() {
        // Next scheduled player who still needs a gift and can actually do something.
        // (Players can already hold a gift if they were robbed earlier and picked again. With a
        // force-started game there may be fewer gifts than players, so some players get skipped.)
        for (let i = this.currentPlayerIndex; i < this.turnOrder.length; i++) {
            const scheduledPlayerId = this.turnOrder[i];
            const hasGift = this.gifts.some(g => g.ownerId === scheduledPlayerId);
            if (!hasGift && this.hasLegalMove(scheduledPlayerId)) {
                this.currentPlayerIndex = i;
                this.activePlayerId = scheduledPlayerId;
                return;
            }
        }
        this.currentPlayerIndex = this.turnOrder.length;

        // Everyone has had their turn: the first player gets a final swap-or-keep.
        const firstPlayerId = this.turnOrder[0];
        if (this.status === "PLAYING" && firstPlayerId && this.gifts.some(g => g.ownerId === firstPlayerId)) {
            this.status = "FINAL_STEAL";
            this.activePlayerId = firstPlayerId;
            return;
        }

        this.status = "ENDED";
        this.activePlayerId = null;
    }

    passFinalSteal(playerId: string) {
        if (this.status !== "FINAL_STEAL") return;
        if (this.activePlayerId !== playerId) return;

        // The first player chooses to keep their gift.
        this.status = "ENDED";
        this.lastSteal = null;
        this.activePlayerId = null;
        const playerName = this.players.get(playerId)?.name ?? "A player";
        this.recordEvent("PASSED_FINAL", `${playerName} kept their gift and ended the game.`, playerId);
    }

    /**
     * Public state for one viewer. While the game is in progress, the contents of wrapped
     * gifts are hidden from everyone except the person who brought that gift, and nobody
     * is told who brought anyone else's gift.
     */
    getState(viewerId: string | null = null) {
        const revealAll = this.status === "ENDED";
        const gifts = this.gifts.map(g => {
            const isMine = viewerId !== null && g.submittedById === viewerId;
            return {
                ...g,
                description: revealAll || g.isUnwrapped || isMine ? g.description : "",
                // Who brought which gift stays private; players only see their own.
                submittedById: isMine ? g.submittedById : null,
            };
        });
        return {
            players: Array.from(this.players.values()).map(p => ({
                ...p,
                name: sanitizePlayerName(p.name) || (p.isBot ? "Bot" : "Player"),
                hasGift: this.gifts.some(g => g.ownerId === p.id || g.submittedById === p.id),
                isAdmin: p.id === this.adminId,
                isCoAdmin: this.coAdminIds.has(p.id)
            })),
            gifts,
            events: this.events,
            status: this.status,
            turnOrder: this.turnOrder,
            activePlayerId: this.activePlayerId,
            currentPlayerIndex: this.currentPlayerIndex,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds),
            lastSteal: this.lastSteal
        };
    }

    // Persistable state for storage
    toState() {
        return {
            players: Array.from(this.players.entries()),
            gifts: this.gifts,
            events: this.events,
            status: this.status,
            turnOrder: this.turnOrder,
            currentPlayerIndex: this.currentPlayerIndex,
            activePlayerId: this.activePlayerId,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds),
            lastSteal: this.lastSteal,
        };
    }

    fromState(state: any) {
        const source = (state && typeof state === "object") ? state : {};
        const rawPlayers = Array.isArray(source.players) ? source.players : [];
        this.players = new Map(
            rawPlayers
                .filter((entry: any) => Array.isArray(entry) && typeof entry[0] === "string")
                .map((entry: any) => {
                    const id = entry[0];
                    const rawPlayer = (entry[1] && typeof entry[1] === "object") ? entry[1] : {};
                    const safeName = sanitizePlayerName(rawPlayer.name ?? "") || "Player";
                    return [id, {
                        id,
                        name: safeName,
                        ...(rawPlayer.isBot ? { isBot: true } : {})
                    } satisfies Player] as const;
                })
        );
        this.gifts = (Array.isArray(source.gifts) ? source.gifts : []).map((gift: any) => ({
            ...gift,
            submittedById: gift.submittedById ?? null
        }));
        this.events = Array.isArray(source.events) ? source.events : [];
        this.status = source.status === "LOBBY" || source.status === "PLAYING" || source.status === "FINAL_STEAL" || source.status === "ENDED"
            ? source.status
            : "LOBBY";
        this.turnOrder = Array.isArray(source.turnOrder)
            ? source.turnOrder.filter((id: unknown): id is string => typeof id === "string" && this.players.has(id))
            : [];
        this.currentPlayerIndex = Number.isInteger(source.currentPlayerIndex) && source.currentPlayerIndex >= 0
            ? source.currentPlayerIndex
            : 0;
        this.activePlayerId = typeof source.activePlayerId === "string" && this.players.has(source.activePlayerId)
            ? source.activePlayerId
            : null;
        this.adminId = typeof source.adminId === "string" && this.players.has(source.adminId)
            ? source.adminId
            : (this.players.size > 0 ? Array.from(this.players.keys())[0] : null);
        const rawLastSteal = source.lastSteal;
        this.lastSteal = rawLastSteal && typeof rawLastSteal.giftId === "string" && typeof rawLastSteal.victimId === "string"
            ? { giftId: rawLastSteal.giftId, victimId: rawLastSteal.victimId }
            : null;
        this.coAdminIds = new Set(
            (Array.isArray(source.coAdminIds) ? source.coAdminIds : [])
                .filter((id: unknown): id is string => typeof id === "string" && id !== this.adminId && this.players.has(id))
        );
    }
}
