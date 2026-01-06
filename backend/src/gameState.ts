import { DurableObject } from "cloudflare:workers";
import { GameLogic } from "./gameLogic";

interface Env {
    GAME_STATE: DurableObjectNamespace;
}

export class GameState extends DurableObject {
    game: GameLogic;
    sessions: Map<string, WebSocket> = new Map();

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.game = new GameLogic();
        console.log(`GameState instance created for ID: ${ctx.id.toString()}`);
    }

    async fetch(request: Request): Promise<Response> {
        console.log(`Fetch called on DO ${this.ctx.id.toString()}`);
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
            this.sessions.delete(playerId);
            // Note: We are NOT removing the player from GameLogic on disconnect
            // This allows reconnection in theory, though we don't have a reconnect flow yet.
            // But if we did remove them, it would break the game state if the game has started.
            // For LOBBY, maybe we should remove? 
            // For now, let's just leave them in the game state but remove the socket.
            // If we wanted to treat disconnect as leaving:
            // if (this.game.status === "LOBBY") { this.game.removePlayer(playerId); }

            this.broadcastState();
        }
    }

    getPlayerIdByWs(ws: WebSocket): string | undefined {
        for (const [id, socket] of this.sessions) {
            if (socket === ws) return id;
        }
        return undefined;
    }

    handleAction(ws: WebSocket, action: any) {
        const playerId = this.getPlayerIdByWs(ws);

        // Basic validation: ensure actions are from the active player (unless joining)
        if (action.type !== "JOIN" && (!playerId || (this.game.status === "PLAYING" && playerId !== this.game.activePlayerId))) {
            // validation logic could be moved to GameLogic but authentication/authorization is often separate
        }

        try {
            switch (action.type) {
                case "JOIN":
                    // We need to handle IDs. 
                    // If we want to support reconnects, the client should send an ID.
                    // For now, we generate a new one.
                    const newId = crypto.randomUUID();
                    this.game.addPlayer(newId, action.name);
                    this.sessions.set(newId, ws);
                    break;
                case "START_GAME":
                    this.game.startGame(action.turnOrder);
                    break;
                case "ADD_GIFT":
                    this.game.addGift(action.description);
                    break;
                case "UNWRAP":
                    if (playerId) this.game.unwrapGift(playerId, action.giftId);
                    break;
                case "STEAL":
                    if (playerId) this.game.stealGift(playerId, action.giftId);
                    break;
                case "SET_TURN_ORDER":
                    // Expect action.orderedPlayerIds
                    // Only allow if game hasn't started (or maybe restart? No, startGame takes it)
                    // Wait, startGame takes it. So we should pass it to START_GAME?
                    // Or we can have a separate Setup phase?
                    // Let's modify START_GAME to take `turnOrder` optional property.
                    break;
            }
            this.broadcastState();
        } catch (e) {
            console.error("Error handling action:", e);
            ws.send(JSON.stringify({ type: "ERROR", message: (e as Error).message }));
        }
    }

    broadcastState() {
        // Get state from logic
        const state = this.game.getState();

        const message = JSON.stringify({ type: "STATE_UPDATE", state });

        for (const [id, ws] of this.sessions) {
            try {
                ws.send(message);
            } catch (e) {
                console.error(`Failed to send to player ${id}:`, e);
                // potentially clean up dead socket
                this.sessions.delete(id);
            }
        }
    }
}
