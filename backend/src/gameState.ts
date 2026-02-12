import { DurableObject } from "cloudflare:workers";
import { GameLogic, GameStatus } from "./gameLogic";

interface Env {
    GAME_STATE: DurableObjectNamespace<GameState>;
}

// Keep sessions recoverable through typical mobile/background timer throttling.
// Short values cause false "already connected" conflicts during normal idle banter.
const STALE_SESSION_MS = 7 * 60 * 1000;

type SessionInfo = {
    ws: WebSocket;
    lastSeen: number;
};

export class GameState extends DurableObject {
    game: GameLogic;
    sessions: Map<string, SessionInfo> = new Map();
    playerTokens: Map<string, string> = new Map();
    lastStatus: GameStatus = "LOBBY";
    lastActivePlayerId: string | null = null;
    initialized: boolean = false;

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.game = new GameLogic();
        this.ctx.blockConcurrencyWhile(async () => {
            let stored = await this.ctx.storage.get<any>("game_state");
            if (stored) {
                if (stored.game) {
                    this.game.fromState(stored.game);
                    this.playerTokens = new Map(stored.playerTokens ?? []);
                } else {
                    // Backward compatibility for old state shape
                    this.game.fromState(stored);
                }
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

    private findPlayerIdByToken(token: string): string | undefined {
        for (const [playerId, storedToken] of this.playerTokens.entries()) {
            if (storedToken === token) return playerId;
        }
        return undefined;
    }

    private generatePlayerToken(): string {
        return crypto.randomUUID();
    }

    async handleAction(ws: WebSocket, action: any) {
        let playerId: string | undefined = this.findPlayerIdBySocket(ws);
        if (playerId) {
            this.touchSession(playerId);
        }

        try {
            const requiresBoundSession = new Set([
                "START_GAME",
                "FORCE_START",
                "SET_CO_ADMIN",
                "RELEASE_SEAT",
                "FORCE_NEXT_TURN",
                "FORCE_END_GAME",
                "ADD_GIFT",
                "UPDATE_GIFT",
                "REMOVE_GIFT",
                "UNWRAP",
                "STEAL",
                "PASS"
            ]);
            if (requiresBoundSession.has(action?.type) && !playerId) {
                throw new Error("Session is no longer active. Please rejoin the game.");
            }

            switch (action.type) {
                case "JOIN":
                    const requestedName = typeof action.name === "string" ? action.name.trim() : "";
                    if (!requestedName) {
                        throw new Error("Name is required to join");
                    }

                    const requestedToken = typeof action.playerToken === "string" ? action.playerToken.trim() : "";
                    const tokenPlayerId = requestedToken ? this.findPlayerIdByToken(requestedToken) : undefined;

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

                    const tokenOwner = tokenPlayerId ? this.game.players.get(tokenPlayerId) : undefined;
                    const tokenNameMatches = !!tokenOwner && tokenOwner.name.toLowerCase() === normalizedName;

                    if (tokenPlayerId && tokenOwner && tokenNameMatches) {
                        playerId = tokenPlayerId;
                        const existingSession = this.sessions.get(playerId);
                        if (existingSession && existingSession.ws !== ws) {
                            try {
                                existingSession.ws.close(4001, "Replaced by token-authenticated reconnect");
                            } catch {
                                // Ignore close errors.
                            }
                        }
                        console.log(`Player token re-joined: ${requestedName} (${playerId})`);
                        this.game.recordEvent("REJOINED", `${requestedName} rejoined the game.`, playerId);
                    } else if (existingPlayerId) {
                        const existingSession = this.sessions.get(existingPlayerId);
                        if (existingSession && existingSession.ws !== ws) {
                            if (this.game.status !== "LOBBY") {
                                throw new Error("That name is currently connected. Rejoin from your original device or ask an admin to release your seat.");
                            }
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
                        this.game.recordEvent("REJOINED", `${requestedName} rejoined the game.`, playerId);
                    } else {
                        playerId = crypto.randomUUID();
                        this.game.addPlayer(playerId, requestedName);
                        console.log(`Player joined: ${requestedName} (${playerId})`);
                        this.game.recordEvent("JOINED", `${requestedName} joined the game.`, playerId);
                    }

                    if (!this.playerTokens.has(playerId)) {
                        this.playerTokens.set(playerId, this.generatePlayerToken());
                    }
                    const playerToken = this.playerTokens.get(playerId)!;

                    // Update sessions Map
                    for (const [id, socket] of this.sessions) {
                        if (socket.ws === ws && id !== playerId) {
                            this.sessions.delete(id);
                        }
                    }
                    this.sessions.set(playerId, { ws, lastSeen: this.now() });
                    ws.send(JSON.stringify({ type: "JOINED", playerId, playerToken }));
                    break;
                case "PING":
                    if (playerId) {
                        this.touchSession(playerId);
                    }
                    // No state changes to broadcast for heartbeat.
                    return;
                case "START_GAME":
                    if (playerId) {
                        this.game.startGame(action.turnOrder, playerId, false);
                        console.log("Game started!");
                    }
                    break;
                case "FORCE_START":
                    if (playerId) {
                        this.game.startGame(action.turnOrder, playerId, true);
                        console.log("Game force-started!");
                    }
                    break;
                case "SET_CO_ADMIN":
                    if (playerId) {
                        this.game.setCoAdmin(playerId, action.targetPlayerId, !!action.enabled);
                    }
                    break;
                case "RELEASE_SEAT":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) {
                            throw new Error("Only admin or co-admin can release seats");
                        }
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : "";
                        if (!targetPlayerId || !this.game.players.has(targetPlayerId)) {
                            throw new Error("Player not found");
                        }
                        if (targetPlayerId === playerId) {
                            throw new Error("You cannot release your own seat");
                        }
                        const targetSession = this.sessions.get(targetPlayerId);
                        if (targetSession) {
                            const actorName = this.game.players.get(playerId)?.name ?? "Admin";
                            const targetName = this.game.players.get(targetPlayerId)?.name ?? "Player";
                            this.game.recordEvent("SEAT_RELEASED", `${actorName} released ${targetName}'s seat.`, playerId);
                            try {
                                targetSession.ws.close(4001, "Seat released by admin");
                            } catch {
                                // Ignore close errors.
                            }
                            this.sessions.delete(targetPlayerId);
                        }
                    }
                    break;
                case "FORCE_NEXT_TURN":
                    if (playerId) {
                        this.game.forceAdvanceTurn(playerId);
                    }
                    break;
                case "FORCE_END_GAME":
                    if (playerId) {
                        this.game.forceEndGame(playerId);
                    }
                    break;
                case "ADD_GIFT":
                    if (playerId) {
                        this.game.addGift(action.description, playerId);
                    }
                    break;
                case "UPDATE_GIFT":
                    if (playerId) {
                        this.game.updateGift(action.giftId, action.description, playerId);
                    }
                    break;
                case "REMOVE_GIFT":
                    if (playerId) {
                        this.game.removeGift(action.giftId, playerId);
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
                default:
                    throw new Error("Unsupported action type");
            }

            // Persist state
            await this.ctx.storage.put("game_state", {
                game: this.game.toState(),
                playerTokens: Array.from(this.playerTokens.entries())
            });
            this.broadcastState();
        } catch (e) {
            const message = (e as Error).message;
            if (
                message.includes("already connected") ||
                message.includes("Name is required") ||
                message.includes("Only admin or co-admin") ||
                message.includes("Session is no longer active")
            ) {
                console.warn("Action rejected:", message);
            } else {
                console.error("Error handling action:", e);
            }
            try {
                ws.send(JSON.stringify({ type: "ERROR", message }));
            } catch {
                // Socket may already be closed (e.g., replaced session); no-op.
            }
        }
    }

    broadcastState() {
        const state = {
            ...this.game.getState(),
            connectedPlayerIds: Array.from(this.sessions.keys())
        };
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
