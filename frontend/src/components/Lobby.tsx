import React, { useState } from 'react';
import { useGame } from '../context/GameContext';

export const Lobby = () => {
    const { gameState, sendAction, playerId } = useGame();
    const [giftDesc, setGiftDesc] = useState("");

    if (!gameState) return <div>Loading...</div>;

    const handleAddGift = () => {
        if (!giftDesc) return;
        sendAction({ type: "ADD_GIFT", description: giftDesc });
        setGiftDesc("");
    };

    const handleStart = () => {
        sendAction({ type: "START_GAME" });
    };

    const myPlayer = gameState.players.find(p => p.id === playerId);
    const hasGift = gameState.gifts.some(g => g.ownerId === null); // Wait, ownerId is null initially? 
    // No, gifts in lobby don't have owners yet, but we need to know if *I* submitted one.
    // The backend doesn't link gifts to submitters explicitly in "gifts" array until assigned? 
    // Actually, backend implementation: `addGift` pushes to `gifts`. `ownerId` is null.
    // We don't strictly track who submitted what in the public state to keep it secret?
    // But usually you want to know "Alice has added a gift".
    // Let's assume for now we just show count.

    return (
        <div className="min-h-screen bg-green-50 p-8">
            <div className="max-w-2xl mx-auto bg-white rounded-xl shadow p-6">
                <h2 className="text-2xl font-bold mb-4">Lobby</h2>

                <div className="mb-6">
                    <h3 className="text-lg font-semibold mb-2">Players ({gameState.players.length})</h3>
                    <ul className="list-disc pl-5">
                        {gameState.players.map(p => (
                            <li key={p.id} className={p.id === playerId ? "font-bold text-blue-600" : ""}>
                                {p.name} {p.id === playerId && "(You)"}
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="mb-6 p-4 border rounded bg-gray-50">
                    <h3 className="font-semibold mb-2">Add a Gift</h3>
                    <div className="flex gap-2">
                        <input
                            className="flex-1 border rounded p-2"
                            value={giftDesc}
                            onChange={e => setGiftDesc(e.target.value)}
                            placeholder="Describe your gift (e.g. 'Mystery Box')"
                        />
                        <button
                            onClick={handleAddGift}
                            className="bg-purple-600 text-white px-4 rounded hover:bg-purple-700"
                        >
                            Add
                        </button>
                    </div>
                    <p className="text-sm text-gray-500 mt-2">
                        Total Gifts: {gameState.gifts.length}
                    </p>
                </div>

                <button
                    onClick={handleStart}
                    className="w-full bg-red-600 text-white py-3 rounded-lg font-bold text-xl hover:bg-red-700 transition"
                    disabled={gameState.players.length < 2 || gameState.gifts.length < gameState.players.length}
                >
                    Start Game
                </button>
                {gameState.gifts.length < gameState.players.length && (
                    <p className="text-red-500 text-center mt-2">Wait for everyone to bring a gift!</p>
                )}
            </div>
        </div>
    );
};
