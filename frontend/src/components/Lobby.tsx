import { useState } from 'react';
import { useGame } from '../context/GameContext';
import { motion, AnimatePresence } from 'framer-motion';
import { Users, Gift, Play, Plus, Copy, CheckCircle2 } from 'lucide-react';

export const Lobby = () => {
    const { gameState, sendAction, playerId } = useGame();
    const [giftDesc, setGiftDesc] = useState("");
    const [copied, setCopied] = useState(false);

    if (!gameState) return <div>Loading...</div>;

    const handleAddGift = () => {
        if (!giftDesc) return;
        sendAction({ type: "ADD_GIFT", description: giftDesc });
        setGiftDesc("");
    };

    const handleStart = () => {
        sendAction({ type: "START_GAME" });
    };

    const copyGameId = () => {
        const gameId = new URLSearchParams(window.location.search).get("game") || "";
        navigator.clipboard.writeText(gameId);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const canStart = gameState.players.length >= 2 && gameState.gifts.length >= gameState.players.length;

    return (
        <div className="min-h-screen p-4 md:p-8 flex flex-col items-center">
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="w-full max-w-4xl grid md:grid-cols-5 gap-6"
            >
                {/* Left Column: Info & Start */}
                <div className="md:col-span-2 space-y-6">
                    <div className="card-festive">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-2xl font-bold text-festive-red">Game Lobby</h2>
                            <div className="bg-festive-red/10 text-festive-red px-3 py-1 rounded-full text-sm font-bold flex items-center gap-1">
                                <Users className="w-4 h-4" />
                                {gameState.players.length}
                            </div>
                        </div>

                        <div className="space-y-4">
                            <div className="p-4 bg-gray-50 rounded-xl relative group">
                                <p className="text-xs font-bold text-gray-400 uppercase mb-1">Game ID</p>
                                <div className="flex items-center justify-between font-mono text-lg text-gray-700">
                                    {new URLSearchParams(window.location.search).get("game")}
                                    <button
                                        onClick={copyGameId}
                                        className="text-festive-gold hover:scale-110 transition-transform"
                                    >
                                        {copied ? <CheckCircle2 className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
                                    </button>
                                </div>
                            </div>

                            <button
                                onClick={handleStart}
                                disabled={!canStart}
                                className={`w-full py-4 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all ${canStart
                                    ? "bg-festive-green text-white shadow-xl hover:bg-festive-green-dark hover:-translate-y-1"
                                    : "bg-gray-200 text-gray-400 cursor-not-allowed"
                                    }`}
                            >
                                <Play className="w-6 h-6" />
                                Start Adventure
                            </button>

                            {!canStart && (
                                <p className="text-sm text-center text-festive-red font-medium animate-pulse">
                                    {gameState.players.length < 2
                                        ? "Waiting for more players..."
                                        : "Gifts needed from everyone!"}
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="card-festive border-t-4 border-festive-gold">
                        <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                            <Gift className="w-5 h-5 text-festive-gold" />
                            Add Your Gift
                        </h3>
                        <div className="space-y-3">
                            <input
                                className="input-field"
                                value={giftDesc}
                                onChange={e => setGiftDesc(e.target.value)}
                                placeholder="e.g. A mystery cactus"
                                onKeyDown={(e) => e.key === 'Enter' && handleAddGift()}
                            />
                            <button
                                onClick={handleAddGift}
                                className="btn-secondary w-full"
                            >
                                <Plus className="w-5 h-5" />
                                Add to Pile
                            </button>
                            <p className="text-xs text-center text-gray-400">
                                {gameState.gifts.length} / {gameState.players.length} gifts ready
                            </p>
                        </div>
                    </div>
                </div>

                {/* Right Column: Player List */}
                <div className="md:col-span-3 card-festive overflow-hidden flex flex-col">
                    <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
                        <Users className="w-6 h-6 text-festive-green" />
                        Jolly Participants
                    </h3>

                    <div className="flex-1 space-y-2 overflow-y-auto max-h-[400px] pr-2">
                        <AnimatePresence initial={false}>
                            {gameState.players.map((p, idx) => (
                                <motion.div
                                    key={p.id}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.1 }}
                                    className={`flex items-center justify-between p-4 rounded-xl border transition-colors ${p.id === playerId
                                        ? "bg-festive-gold/10 border-festive-gold shadow-sm"
                                        : "bg-white border-gray-100"
                                        }`}
                                >
                                    <div className="flex items-center gap-4">
                                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-white shadow-md ${idx % 3 === 0 ? "bg-festive-red" : idx % 3 === 1 ? "bg-festive-green" : "bg-festive-gold"
                                            }`}>
                                            {p.name[0].toUpperCase()}
                                        </div>
                                        <span className={`font-semibold ${p.id === playerId ? "text-festive-red-dark" : "text-gray-700"}`}>
                                            {p.name} {p.id === playerId && "(You)"}
                                        </span>
                                    </div>
                                    {gameState.gifts.some(g => g.ownerId === p.id) && (
                                        <div className="text-festive-green">
                                            <Gift className="w-5 h-5 fill-current" />
                                        </div>
                                    )}
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>
                </div>
            </motion.div>
        </div>
    );
};
