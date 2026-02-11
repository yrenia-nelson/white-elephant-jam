import { createContext, useContext, useState, useRef } from 'react';
import { GameState } from '../types';

interface GameContextType {
    gameState: GameState | null;
    playerId: string | null; // My ID (derived or stored)
    connect: (gameId: string, name: string) => void;
    joinGame: (name: string) => void;
    createGame: () => Promise<string>;
    sendAction: (action: any) => void;
    isConnected: boolean;
    connectionError: string | null;
    clearConnectionError: () => void;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [connectionError, setConnectionError] = useState<string | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    // Simple local storage for "who am I" roughly, or just memory
    // For this jam, let's just use memory. Reconnect logic might need ID.

    const [localName, setLocalName] = useState<string>(() => {
        return localStorage.getItem('white_elephant_name') || "";
    });

    const connect = (gameId: string, name: string) => {
        if (wsRef.current) return;
        const normalizedName = name.trim();
        if (!normalizedName) {
            setConnectionError("Enter a name to join.");
            return;
        }

        setConnectionError(null);

        // In dev, backend is localhost:8787. In prod, need real URL.
        // Assuming backend is on port 8787.
        const wsUrl = `ws://localhost:8787/ws/game/${gameId}`;
        const ws = new WebSocket(wsUrl);

        ws.onopen = () => {
            console.log('Connected');
            setIsConnected(true);
            // Construct JOIN message
            ws.send(JSON.stringify({ type: "JOIN", name: normalizedName }));
            setLocalName(normalizedName);
            localStorage.setItem('white_elephant_name', normalizedName);
        };

        ws.onmessage = (event) => {
            console.log("WS Message:", event.data);
            try {
                const data = JSON.parse(event.data);
                if (data.type === "STATE_UPDATE") {
                    setGameState(data.state);
                } else if (data.type === "ERROR") {
                    setConnectionError(data.message || "Unable to join this game.");
                    setGameState(null);
                    setIsConnected(false);
                    wsRef.current = null;
                    ws.close();
                }
            } catch (e) {
                console.error("Error parsing message", e);
            }
        };

        ws.onclose = () => {
            console.log('Disconnected');
            setIsConnected(false);
            wsRef.current = null;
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

    const clearConnectionError = () => {
        setConnectionError(null);
    };

    const sendAction = (action: any) => {
        console.log("Sending action:", action, "IsConnected:", isConnected);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify(action));
        } else {
            console.warn("WS not connected, cannot send");
        }
    };

    // Identify "Me" in the player list by name (simple unique name assumption for jam)
    // Real app needs a session token or ID returned from server.
    const myPlayer = gameState?.players.find(p => p.name === localName);
    const playerId = myPlayer ? myPlayer.id : null;

    return (
        <GameContext.Provider value={{ gameState, playerId, connect, joinGame, createGame, sendAction, isConnected, connectionError, clearConnectionError }}>
            {children}
        </GameContext.Provider>
    );
};

export const useGame = () => {
    const context = useContext(GameContext);
    if (!context) throw new Error("useGame must be used within a GameProvider");
    return context;
};
