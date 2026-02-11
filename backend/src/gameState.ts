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
    initialized: boolean = false;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.game = new GameLogic();
        this.ctx.blockConcurrencyWhile(async () => {
            let stored = await this.ctx.storage.get<any>("game_state");
            if (stored) {
                this.game.fromState(stored);
                this.lastStatus = this.game.status;
                this.lastActivePlayerId = this.game.activePlayerId;
            }
            this.initialized = true;
            console.log(`GameState instance loaded for ID: ${ctx.id.toString()}. Players: ${this.game.players.size}`);
        });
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
        try {
            const data = JSON.parse(message);
            await this.handleAction(ws, data);
        } catch (e) {
            console.error("Failed to parse message", e);
        }
    }

    async webSocketClose(ws: WebSocket, code: number, reason: string, wasClean: boolean) {
        console.log(`WebSocket closed: ${code} ${reason}`);
        // Remove from sessions Map
        for (const [id, socket] of this.sessions) {
            if (socket === ws) {
                this.sessions.delete(id);
                break;
            }
        }
        this.broadcastState();
    }

    async handleAction(ws: WebSocket, action: any) {
        let playerId: string | undefined;
        // Find playerId by current websocket
        for (const [id, socket] of this.sessions) {
            if (socket === ws) {
                playerId = id;
                break;
            }
        }

        try {
            switch (action.type) {
                case "JOIN":
                    const requestedName = typeof action.name === "string" ? action.name.trim() : "";
                    if (!requestedName) {
                        throw new Error("Name is required to join");
                    }

                    // Check if player name already exists to allow safe re-joining.
                    // We reject joining as a currently connected player from another tab/device.
                    let existingPlayerId: string | undefined;
                    const normalizedName = requestedName.toLowerCase();
                    for (const [id, p] of this.game.players) {
                        if (p.name.toLowerCase() === normalizedName) {
                            existingPlayerId = id;
                            break;
                        }
                    }

                    if (existingPlayerId) {
                        const existingSocket = this.sessions.get(existingPlayerId);
                        if (existingSocket && existingSocket !== ws) {
                            throw new Error("That name is already connected in this game. Pick a different name.");
                        }
                        playerId = existingPlayerId;
                        console.log(`Player re-joined: ${requestedName} (${playerId})`);
                    } else {
                        playerId = crypto.randomUUID();
                        this.game.addPlayer(playerId, requestedName);
                        console.log(`Player joined: ${requestedName} (${playerId})`);
                    }

                    // Update sessions Map
                    for (const [id, socket] of this.sessions) {
                        if (socket === ws && id !== playerId) {
                            this.sessions.delete(id);
                        }
                    }
                    this.sessions.set(playerId, ws);
                    break;
                case "START_GAME":
                    this.game.startGame(action.turnOrder);
                    console.log("Game started!");
                    break;
                case "ADD_GIFT":
                    if (playerId) {
                        this.game.addGift(action.description);
                    }
                    break;
                case "UNWRAP":
                    if (playerId) {
                        this.game.unwrapGift(playerId, action.giftId);
                    }
                    break;
                case "STEAL":
                    if (playerId) {
                        this.game.stealGift(playerId, action.giftId);
                    }
                    break;
                case "PASS":
                    if (playerId) {
                        this.game.passFinalSteal(playerId);
                    }
                    break;
            }

            // Persist state
            await this.ctx.storage.put("game_state", this.game.toState());
            this.broadcastState();
        } catch (e) {
            console.error("Error handling action:", e);
            ws.send(JSON.stringify({ type: "ERROR", message: (e as Error).message }));
        }
    }

    broadcastState() {
        const state = this.game.getState();
        const message = JSON.stringify({ type: "STATE_UPDATE", state });

        const sockets = this.ctx.getWebSockets();
        console.log(`Broadcasting to ${sockets.length} connected sockets. Players in game: ${state.players.length}`);

        for (const s of sockets) {
            try {
                s.send(message);
            } catch (e) {
                console.error("Failed to send to a socket", e);
            }
        }

        // Handle end transition log
        if (this.lastStatus !== "ENDED" && state.status === "ENDED") {
            console.log("Game Ended!");
        }
        this.lastStatus = state.status;
    }
}
