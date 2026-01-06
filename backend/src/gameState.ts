import { DurableObject } from "cloudflare:workers";
import { GameLogic, GameStatus } from "./gameLogic";

interface Env {
    GAME_STATE: DurableObjectNamespace<GameState>;
}

export class GameState extends DurableObject {
    game: GameLogic;
    sessions: Map<string, WebSocket> = new Map();
    lastStatus: GameStatus = "LOBBY";
    lastActivePlayerId: string | null = null;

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
                    // Check if player name already exists to allow re-joining
                    let existingPlayerId: string | undefined;
                    for (const [id, p] of this.game.players) {
                        if (p.name === action.name) {
                            existingPlayerId = id;
                            break;
                        }
                    }

                    if (existingPlayerId) {
                        console.log(`Player re-joined: ${action.name} (${existingPlayerId})`);
                        this.sessions.set(existingPlayerId, ws);
                    } else {
                        const newId = crypto.randomUUID();
                        this.game.addPlayer(newId, action.name);
                        this.sessions.set(newId, ws);
                        console.log(`Player joined: ${action.name} (${newId})`);
                    }
                    break;
                case "START_GAME":
                    this.game.startGame(action.turnOrder);
                    console.log("Game started!");
                    const orderNames = this.game.turnOrder.map(id => this.game.players.get(id)?.name).join(", ");
                    console.log(`Turn Order: ${orderNames}`);
                    break;
                case "ADD_GIFT":
                    const gift = this.game.addGift(action.description);
                    const giverName = playerId ? this.game.players.get(playerId)?.name : "Unknown";
                    console.log(`Gift added: "${action.description}" by ${giverName}`);
                    break;
                case "UNWRAP":
                    if (playerId) {
                        const playerName = this.game.players.get(playerId)?.name;
                        const targetGift = this.game.gifts.find(g => g.id === action.giftId);
                        this.game.unwrapGift(playerId, action.giftId);
                        console.log(`${playerName} unwrapped "${targetGift?.description}"`);
                    }
                    break;
                case "STEAL":
                    if (playerId) {
                        const thiefName = this.game.players.get(playerId)?.name;
                        const targetGift = this.game.gifts.find(g => g.id === action.giftId);
                        const victimName = targetGift?.ownerId ? this.game.players.get(targetGift.ownerId)?.name : "someone";
                        this.game.stealGift(playerId, action.giftId);
                        const updatedGift = this.game.gifts.find(g => g.id === action.giftId);
                        console.log(`${thiefName} stole "${targetGift?.description}" from ${victimName} (${updatedGift?.stealsLeft} steals left)`);
                    }
                    break;
                case "SET_TURN_ORDER":
                    console.log("Turn order manually set.");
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

        // Check for game end transition
        if (this.lastStatus !== "ENDED" && state.status === "ENDED") {
            console.log("Game Ended! Sending GAME_ENDED message.");
            const endMessage = JSON.stringify({ type: "GAME_ENDED", state });
            this.broadcastToAll(endMessage);
        }
        this.lastStatus = state.status;

        if (state.activePlayerId !== this.lastActivePlayerId && state.status === 'PLAYING') {
            const activePlayerName = state.players.find((p: any) => p.id === state.activePlayerId)?.name || "Unknown";
            console.log(`Turn update: It is now ${activePlayerName}'s turn.`);
            this.lastActivePlayerId = state.activePlayerId;
        }

        const message = JSON.stringify({ type: "STATE_UPDATE", state });
        this.broadcastToAll(message);
    }

    broadcastToAll(message: string) {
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
