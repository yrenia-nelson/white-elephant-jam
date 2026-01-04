import React, { useState } from 'react';
import { useGame } from '../context/GameContext';

export const Landing = () => {
    const { connect, createGame } = useGame();
    const [name, setName] = useState("");
    const [joinId, setJoinId] = useState("");

    const handleCreate = async () => {
        if (!name) return alert("Enter name");
        const gameId = await createGame();
        // Update URL or state to switch to game view
        // For now, assume sharing ID via URL query param or just manual entry
        // Let's simple connect:
        connect(gameId, name);
        window.history.pushState({}, "", `?game=${gameId}`);
    };

    const handleJoin = () => {
        if (!name || !joinId) return alert("Enter name and game ID");
        connect(joinId, name);
        window.history.pushState({}, "", `?game=${joinId}`);
    };

    // Check URL for game ID
    React.useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const g = params.get("game");
        if (g) setJoinId(g);
    }, []);

    return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-gray-100 p-4">
            <div className="bg-white p-8 rounded-xl shadow-lg w-full max-w-md">
                <h1 className="text-3xl font-bold mb-6 text-center text-red-600">White Elephant 🐘</h1>

                <div className="mb-4">
                    <label className="block text-sm font-medium mb-1">Your Name</label>
                    <input
                        className="w-full border rounded p-2"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        placeholder="Alice"
                    />
                </div>

                <div className="flex flex-col gap-4">
                    <button
                        onClick={handleCreate}
                        className="bg-green-600 text-white py-2 rounded hover:bg-green-700 transition"
                    >
                        Create New Game
                    </button>

                    <div className="flex gap-2">
                        <input
                            className="flex-1 border rounded p-2"
                            value={joinId}
                            onChange={e => setJoinId(e.target.value)}
                            placeholder="Game ID"
                        />
                        <button
                            onClick={handleJoin}
                            className="bg-blue-600 text-white px-4 rounded hover:bg-blue-700 transition"
                        >
                            Join
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
