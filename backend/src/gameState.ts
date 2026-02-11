import { DurableObject } from "cloudflare:workers";
import { GameLogic, GameStatus } from "./gameLogic";

interface Env {
    GAME_STATE: DurableObjectNamespace<GameState>;
}

const STALE_SESSION_MS = 25000;

type SessionInfo = {
    ws: WebSocket;
    lastSeen: number;
};

export class GameState extends DurableObject {
    game: GameLogic;
    sessions: Map<string, SessionInfo> = new Map();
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
        for (const [id, session] of this.sessions) {
            if (session.ws === ws) {
                this.sessions.delete(id);
                break;
            }
        }
        this.broadcastState();
    }

    private now(): number {
        return Date.now();
    }

    private findPlayerIdBySocket(ws: WebSocket): string | undefined {
        for (const [id, session] of this.sessions) {
            if (session.ws === ws) {
                return id;
            }
        }
        return undefined;
    }

    private touchSession(playerId: string) {
        const existing = this.sessions.get(playerId);
        if (!existing) return;
        existing.lastSeen = this.now();
    }

    async handleAction(ws: WebSocket, action: any) {
        let playerId: string | undefined = this.findPlayerIdBySocket(ws);
        if (playerId) {
            this.touchSession(playerId);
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
                        const existingSession = this.sessions.get(existingPlayerId);
                        if (existingSession && existingSession.ws !== ws) {
                            const isStale = this.now() - existingSession.lastSeen > STALE_SESSION_MS;
                            if (!isStale) {
                                throw new Error("That name is already connected in this game. Pick a different name.");
                            }
                            try {
                                existingSession.ws.close(4001, "Replaced by a newer connection");
                            } catch {
                                // Ignore close errors on stale sockets.
                            }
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
                        if (socket.ws === ws && id !== playerId) {
                            this.sessions.delete(id);
                        }
                    }
                    this.sessions.set(playerId, { ws, lastSeen: this.now() });
                    break;
                case "PING":
                    if (playerId) {
                        this.touchSession(playerId);
                    }
                    // No state changes to broadcast for heartbeat.
                    return;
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
            const message = (e as Error).message;
            if (message.includes("already connected") || message.includes("Name is required")) {
                console.warn("Join validation failed:", message);
            } else {
                console.error("Error handling action:", e);
            }
            ws.send(JSON.stringify({ type: "ERROR", message }));
        }
    }

    broadcastState() {
        const state = this.game.getState();
        const message = JSON.stringify({ type: "STATE_UPDATE", state });
        console.log(`Broadcasting to ${this.sessions.size} connected sockets. Players in game: ${state.players.length}`);

        for (const session of this.sessions.values()) {
            try {
                session.ws.send(message);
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
