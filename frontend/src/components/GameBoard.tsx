import React from 'react';
import { useGame } from '../context/GameContext';
import { GiftCard } from './GiftCard';

export const GameBoard = () => {
    const { gameState, playerId, sendAction } = useGame();

    if (!gameState) return null;

    const isMyTurn = gameState.activePlayerId === playerId;
    const activePlayerName = gameState.players.find(p => p.id === gameState.activePlayerId)?.name || "Unknown";

    const handleUnwrap = (giftId: string) => {
        sendAction({ type: "UNWRAP", giftId });
    };

    const handleSteal = (giftId: string) => {
        sendAction({ type: "STEAL", giftId });
    };

    // Group gifts
    const unwrappedGifts = gameState.gifts.filter(g => g.isUnwrapped);
    const wrappedGifts = gameState.gifts.filter(g => !g.isUnwrapped);

    if (gameState.status === "ENDED") {
        return (
            <div className="min-h-screen bg-blue-50 flex items-center justify-center p-8">
                <div className="bg-white p-10 rounded-2xl shadow-xl text-center">
                    <h1 className="text-4xl font-bold text-green-600 mb-4">Game Over! 🎄</h1>
                    <p className="text-xl mb-6">Here is what everyone got:</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-left">
                        {gameState.gifts.map(g => {
                            const owner = gameState.players.find(p => p.id === g.ownerId);
                            return (
                                <div key={g.id} className="p-3 border rounded">
                                    <span className="font-bold">{owner?.name || "No one"}</span> got <span className="text-blue-600">{g.description}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-100 p-6">
            <header className="mb-8 text-center sticky top-0 bg-gray-100 pb-4 z-10">
                <h2 className="text-3xl font-bold mb-2">White Elephant</h2>
                <div className={`inline-block px-6 py-2 rounded-full text-lg font-semibold ${isMyTurn ? "bg-green-100 text-green-800 ring-4 ring-green-300" : "bg-white text-gray-700"}`}>
                    {isMyTurn ? "It's YOUR Turn!" : `Waiting for ${activePlayerName}...`}
                </div>
            </header>

            <main className="max-w-6xl mx-auto space-y-12">
                {/* Unwrapped Gifts (Stealable) */}
                <section>
                    <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                        🎁 Opened Gifts
                        <span className="text-sm font-normal text-gray-500">(Click to Steal)</span>
                    </h3>
                    {unwrappedGifts.length === 0 ? (
                        <p className="text-gray-400 italic">No gifts opened yet.</p>
                    ) : (
                        <div className="flex flex-wrap gap-6">
                            {unwrappedGifts.map(gift => {
                                const owner = gameState.players.find(p => p.id === gift.ownerId);
                                const canSteal = isMyTurn && gift.ownerId !== playerId && gift.stealsLeft > 0; // Can't steal from self, can't steal frozen
                                // Simple blocking of stealing back immediately rule is not fully enforced in UI here, relied on backend to validate or simple logic
                                return (
                                    <div key={gift.id} className="relative">
                                        <GiftCard
                                            gift={gift}
                                            onClick={() => handleSteal(gift.id)}
                                            canInteract={canSteal}
                                            actionLabel="STEAL!"
                                        />
                                        <div className="absolute -bottom-3 left-1/2 -translate-x-1/2 bg-gray-800 text-white text-xs px-2 py-1 rounded-full whitespace-nowrap">
                                            Owned by {owner?.name}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* Wrapped Gifts (Unwrapable) */}
                <section>
                    <h3 className="text-xl font-bold mb-4 flex items-center gap-2">
                        🎄 Wrapped Gifts
                        <span className="text-sm font-normal text-gray-500">(Click to Unwrap)</span>
                    </h3>
                    <div className="flex flex-wrap gap-6">
                        {wrappedGifts.map(gift => (
                            <GiftCard
                                key={gift.id}
                                gift={gift}
                                onClick={() => handleUnwrap(gift.id)}
                                canInteract={isMyTurn}
                                actionLabel="UNWRAP!"
                            />
                        ))}
                    </div>
                </section>
            </main>

            {/* Players List Sidebar (Optional, maybe fixed bottom or side) */}
            <div className="fixed bottom-4 right-4 bg-white p-4 rounded-xl shadow-lg w-64 hidden md:block opacity-90 hover:opacity-100 transition">
                <h4 className="font-bold border-b pb-2 mb-2">Turn Order</h4>
                <ol className="list-decimal pl-4 max-h-48 overflow-y-auto text-sm">
                    {gameState.players.map((p, i) => ( // Note: players list isn't sorted by turnOrder visually unless we map turnOrder
                        // Actually use gamestate.turnOrder
                        <></>
                    ))}
                    {gameState.turnOrder.map((pid, idx) => {
                        const p = gameState.players.find(pl => pl.id === pid);
                        const isActive = pid === gameState.activePlayerId;
                        return (
                            <li key={pid} className={`${isActive ? "font-bold text-green-600" : ""} ${pid === playerId ? "bg-yellow-50" : ""}`}>
                                {p?.name} {pid === playerId && "(You)"}
                            </li>
                        );
                    })}
                </ol>
            </div>
        </div>
    );
};
