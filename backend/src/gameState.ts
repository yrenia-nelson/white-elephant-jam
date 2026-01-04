import { DurableObject } from "cloudflare:workers";

interface Env {
    GAME_STATE: DurableObjectNamespace;
}

type Player = {
    id: string;
    name: string;
    ws: WebSocket;
};

type Gift = {
    id: string;
    description: string;
    ownerId: string | null;
    isUnwrapped: boolean;
    stealsLeft: number; // For limited steals rule
};

type GameStatus = "LOBBY" | "PLAYING" | "ENDED";

export class GameState extends DurableObject {
    players: Map<string, Player> = new Map();
    gifts: Gift[] = [];
    status: GameStatus = "LOBBY";
    currentPlayerIndex: number = 0;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
    }

    async fetch(request: Request): Promise<Response> {
        const webSocketPair = new WebSocketPair();
        const [client, server] = Object.values(webSocketPair);

        this.ctx.acceptWebSocket(server);

        return new Response(null, {
            status: 101,
            webSocket: client,
        });
    }

    async webSocketMessage(ws: WebSocket, message: string) {
        console.log("Received message:", message);
        try {
            const data = JSON.parse(message);
            this.handleAction(ws, data);
        } catch (e) {
            console.error("Failed to parse message", e);
        }
    }

    async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
        // Find player and mark disconnected or remove
        const playerId = this.getPlayerIdByWs(ws);
        if (playerId) {
            this.players.delete(playerId);
            this.broadcastState();
        }
    }

    turnOrder: string[] = []; // List of player IDs
    activePlayerId: string | null = null;
    turnStack: string[] = []; // For nested stealing turns (victim goes next)
    gameEnded: boolean = false;

    getPlayerIdByWs(ws: WebSocket): string | undefined {
        for (const [id, player] of this.players) {
            if (player.ws === ws) return id;
        }
        return undefined;
    }

    handleAction(ws: WebSocket, action: any) {
        const playerId = this.getPlayerIdByWs(ws);
        // Basic validation: ensure actions are from the active player (unless joining)
        if (action.type !== "JOIN" && (!playerId || (this.status === "PLAYING" && playerId !== this.activePlayerId))) {
            // Allow interactions for testing, but in production we should enforce this
            // ws.send(JSON.stringify({ type: "ERROR", message: "Not your turn" }));
            // return; 
        }

        switch (action.type) {
            case "JOIN":
                this.addPlayer(ws, action.name);
                break;
            case "START_GAME":
                this.startGame();
                break;
            case "ADD_GIFT":
                this.addGift(ws, action.description);
                break;
            case "UNWRAP":
                this.unwrapGift(playerId!, action.giftId);
                break;
            case "STEAL":
                this.stealGift(playerId!, action.giftId);
                break;
        }
    }

    addPlayer(ws: WebSocket, name: string) {
        const id = crypto.randomUUID();
        const player: Player = { id, name, ws };
        this.players.set(id, player);
        this.broadcastState();
    }

    addGift(ws: WebSocket, description: string) {
        if (this.status !== "LOBBY") return;
        const playerId = this.getPlayerIdByWs(ws);
        // Logic to ensure 1 gift per player?
        this.gifts.push({
            id: crypto.randomUUID(),
            description,
            ownerId: null,
            isUnwrapped: false,
            stealsLeft: 3
        });
        this.broadcastState();
    }

    startGame() {
        if (this.status !== "LOBBY") return;
        this.status = "PLAYING";

        // Shuffle players for turn order
        this.turnOrder = Array.from(this.players.keys());
        for (let i = this.turnOrder.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.turnOrder[i], this.turnOrder[j]] = [this.turnOrder[j], this.turnOrder[i]];
        }

        this.currentPlayerIndex = 0;
        this.activePlayerId = this.turnOrder[0];
        this.broadcastState();
    }

    unwrapGift(playerId: string, giftId: string) {
        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.ownerId || gift.isUnwrapped) return;

        // Assign gift
        gift.ownerId = playerId;
        gift.isUnwrapped = true;

        this.advanceTurn();
    }

    stealGift(thiefId: string, giftId: string) {
        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || !gift.isUnwrapped || !gift.ownerId || gift.ownerId === thiefId || gift.stealsLeft <= 0) {
            return;
        }

        const victimId = gift.ownerId;

        // Transfer ownership
        gift.ownerId = thiefId;
        gift.stealsLeft--;

        // Victim must go next
        // Push current "next player" logic to stack?
        // Actually, in White Elephant, the turn passes to the victim immediately.
        // If the thief was the "scheduled" player, the schedule pauses.

        // Simplified: If thief was taking their normal turn (empty turnStack), push the REAL next player to stack?
        // No, standard rules:
        // 1. Current player steals.
        // 2. Victim becomes current player.
        // 3. Victim steals or unwraps.
        // 4. If someone unwraps, the turn ends and goes to the next person in `turnOrder` who hasn't had a turn yet.

        // So:
        // If I am stealing and it was my *scheduled* turn (index i), I am done.
        // Now it is victim's turn.
        // They are *reacting*.
        // If they steal -> new victim reacts.
        // If they unwrap -> Chain ends. Resume turnOrder at index i+1.

        // We need to know if the current active turn is a "scheduled" one or a "reaction" one.
        // But actually, we just need to know "who goes next".

        // Logic:
        // If thief == turnOrder[currentPlayerIndex] (it was their scheduled turn):
        //    We don't advance index yet. We give control to victim.
        // If thief != turnOrder[currentPlayerIndex] (they were reacting):
        //    We give control to victim.

        // The only time we advance `currentPlayerIndex` is when someone UNWRAPS.

        this.activePlayerId = victimId;
        this.broadcastState();
    }

    advanceTurn() {
        // When a gift is unwrapped, the current interaction chain ends.
        // We move to the next player in the schedule.

        // Check if we were reacting?
        // Actually, we just look for the first player who hasn't had a turn (has no gift).
        // Or we just strictly follow the index order.

        // In strict White Elephant: P1 goes. Ends. P2 goes. Steals P1. P1 goes (steal P2 impossible, unwrap). P1 ends.
        // Who goes for P2? P2 is done?
        // No, P2 *stole*. P2 has a gift. P2 is happy.
        // P1 was victim. P1 picked new gift. P1 is happy.
        // Order resumes at P3.

        // So yes, strictly: When UNWRAP happens, the specific person is done.
        // We verify if `turnOrder[currentPlayerIndex]` has a gift. If so, increment index.

        // Also, loop until we find someone without a gift?
        // In rare cases (P1 stole from P2, P2 unwrap), P2 is done. P3 goes.
        // Wait, P3 might have been the thief?
        // Let's stick to: "Unwrap ends the chaotic chain".

        let nextIndex = this.currentPlayerIndex;

        // If the scheduled player has a gift, move to next.
        while (nextIndex < this.turnOrder.length) {
            const scheduledPlayerId = this.turnOrder[nextIndex];
            const hasGift = this.gifts.some(g => g.ownerId === scheduledPlayerId);

            if (!hasGift) {
                // This player still needs to go.
                this.currentPlayerIndex = nextIndex;
                this.activePlayerId = scheduledPlayerId;
                this.broadcastState();
                return;
            }
            nextIndex++;
        }

        // If everyone has a gift, game over (or first player gets to go one last time - specialized rule).
        // Let's say Game Over.
        this.status = "ENDED";
        this.activePlayerId = null;
        this.broadcastState();
    }

    broadcastState() {
        const state = {
            players: Array.from(this.players.values()).map(({ id, name }) => ({
                id,
                name,
                // Calculate if they have a gift for UI convenience?
                hasGift: this.gifts.some(g => g.ownerId === id)
            })),
            gifts: this.gifts,
            status: this.status,
            turnOrder: this.turnOrder,
            activePlayerId: this.activePlayerId,
            currentPlayerIndex: this.currentPlayerIndex
        };
        const message = JSON.stringify({ type: "STATE_UPDATE", state });

        for (const player of this.players.values()) {
            try {
                // If WS is open
                player.ws.send(message);
            } catch (e) { /* ignore */ }
        }
    }
}
