import { createContext, useContext, useState, useRef } from 'react';
import { GameState } from '../types';

interface GameContextType {
    gameState: GameState | null;
    playerId: string | null;
    isAdmin: boolean;
    isCoAdmin: boolean;
    connect: (gameId: string, name: string) => void;
    joinGame: (name: string) => void;
    createGame: () => Promise<string>;
    startDemoGame: (name: string) => Promise<void>;
    stopDemoGame: () => void;
    sendAction: (action: any) => void;
    isConnected: boolean;
    connectionError: string | null;
    actionError: string | null;
    clearConnectionError: () => void;
    clearActionError: () => void;
}

const GameContext = createContext<GameContextType | undefined>(undefined);
const HEARTBEAT_INTERVAL_MS = 10000;

function resolveWsUrl(rawGameId: string): string {
    const gameId = encodeURIComponent(rawGameId.trim());
    const configuredBase = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.trim();
    if (configuredBase) {
        return `${configuredBase.replace(/\/+$/, '')}/ws/game/${gameId}`;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const { hostname, port } = window.location;

    // Local frontend dev servers usually run on 5173/4173 while backend WS is 8787.
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && (port === '5173' || port === '4173')) {
        return `${protocol}//${hostname}:8787/ws/game/${gameId}`;
    }

    return `${protocol}//${window.location.host}/ws/game/${gameId}`;
}

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [connectionError, setConnectionError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const heartbeatRef = useRef<number | null>(null);
    const gameIdRef = useRef<string | null>(null);
    const intentionalCloseRef = useRef(false);
    const pendingStartDemoRef = useRef(false);

    const connect = (gameId: string, name: string) => {
        if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
            return;
        }

        if (heartbeatRef.current !== null) {
            window.clearInterval(heartbeatRef.current);
            heartbeatRef.current = null;
        }
        const normalizedName = name.trim();
        if (!normalizedName) {
            setConnectionError("Enter a name to join.");
            return;
        }

        setConnectionError(null);
        setActionError(null);
        intentionalCloseRef.current = false;

        gameIdRef.current = gameId.trim();
        const wsUrl = resolveWsUrl(gameId);
        const ws = new WebSocket(wsUrl);

        ws.onopen = () => {
            console.log('Connected');
            setIsConnected(true);
            setConnectionError(null);
            intentionalCloseRef.current = false;
            const storedToken = localStorage.getItem(`white_elephant_token_${gameId}`) || "";
            // Construct JOIN message
            ws.send(JSON.stringify({ type: "JOIN", name: normalizedName, playerToken: storedToken }));
            localStorage.setItem('white_elephant_name', normalizedName);
            heartbeatRef.current = window.setInterval(() => {
                if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: "PING" }));
                }
            }, HEARTBEAT_INTERVAL_MS);
        };

        ws.onmessage = (event) => {
            console.log("WS Message:", event.data);
            try {
                const data = JSON.parse(event.data);
                if (data.type === "STATE_UPDATE") {
                    setGameState(data.state);
                    setActionError(null);
                } else if (data.type === "JOINED") {
                    setLocalPlayerId(data.playerId || null);
                    if (data.playerToken && gameIdRef.current) {
                        localStorage.setItem(`white_elephant_token_${gameIdRef.current}`, data.playerToken);
                    }
                    if (pendingStartDemoRef.current) {
                        pendingStartDemoRef.current = false;
                        ws.send(JSON.stringify({ type: "START_DEMO" }));
                    }
                } else if (data.type === "ERROR") {
                    const message = data.message || "Unable to process action.";
                    const isSessionError =
                        message.includes("already connected") ||
                        message.includes("Name is required") ||
                        message.includes("Session is no longer active");
                    if (isSessionError) {
                        setConnectionError(message);
                        setGameState(null);
                        setLocalPlayerId(null);
                        setIsConnected(false);
                        wsRef.current = null;
                        intentionalCloseRef.current = true;
                        if (heartbeatRef.current !== null) {
                            window.clearInterval(heartbeatRef.current);
                            heartbeatRef.current = null;
                        }
                        ws.close();
                    } else {
                        setActionError(message);
                    }
                }
            } catch (e) {
                console.error("Error parsing message", e);
            }
        };

        ws.onerror = () => {
            setConnectionError("Could not reach the server. Check your connection and try again.");
        };

        ws.onclose = () => {
            console.log('Disconnected');
            setIsConnected(false);
            wsRef.current = null;
            if (heartbeatRef.current !== null) {
                window.clearInterval(heartbeatRef.current);
                heartbeatRef.current = null;
            }
            if (intentionalCloseRef.current) {
                intentionalCloseRef.current = false;
                return;
            }
            if (gameIdRef.current) {
                setConnectionError("Connection lost. Rejoin this game from the link or refresh to reconnect.");
            }
        };

        wsRef.current = ws;
    };

    const createGame = async () => {
        // For now, generating a random ID on client is easiest for URL sharing
        // Or we could have an HTTP endpoint.
        // Let's us a random string.
        const gameId = Math.random().toString(36).substring(2, 9);
        return gameId;
    };

    const joinGame = (_name: string) => {
        // This is handled in connect for now
    };

    const startDemoGame = async (name: string) => {
        const gameId = await createGame();
        pendingStartDemoRef.current = true;
        connect(gameId, name);
        window.history.pushState({}, "", `?game=${gameId}`);
    };

    const stopDemoGame = () => {
        sendAction({ type: "STOP_DEMO" });
    };

    const clearConnectionError = () => {
        setConnectionError(null);
    };
    const clearActionError = () => {
        setActionError(null);
    };

    const sendAction = (action: any) => {
        console.log("Sending action:", action, "IsConnected:", isConnected);
        setActionError(null);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify(action));
        } else {
            console.warn("WS not connected, cannot send");
            setActionError("You are disconnected. Rejoin the game before sending actions.");
        }
    };

    const playerId = localPlayerId;
    const myPlayer = gameState?.players.find(p => p.id === playerId);
    const isAdmin = !!myPlayer?.isAdmin;
    const isCoAdmin = !!myPlayer?.isCoAdmin;

    return (
        <GameContext.Provider value={{ gameState, playerId, isAdmin, isCoAdmin, connect, joinGame, createGame, startDemoGame, stopDemoGame, sendAction, isConnected, connectionError, actionError, clearConnectionError, clearActionError }}>
            {children}
        </GameContext.Provider>
    );
};

export const useGame = () => {
    const context = useContext(GameContext);
    if (!context) throw new Error("useGame must be used within a GameProvider");
    return context;
};
