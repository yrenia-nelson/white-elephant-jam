import { useState, useEffect } from 'react';
import { useGame } from '../context/GameContext';
import { motion } from 'framer-motion';
import { Gift, Plus, ChevronRight } from 'lucide-react';

export const Landing = () => {
    const { connect, createGame, connectionError, clearConnectionError } = useGame();
    const [name, setName] = useState(() => localStorage.getItem('white_elephant_name') || "");
    const [joinId, setJoinId] = useState("");

    const handleCreate = async () => {
        clearConnectionError();
        if (!name) return alert("Enter name");
        const gameId = await createGame();
        connect(gameId, name);
        window.history.pushState({}, "", `?game=${gameId}`);
    };

    const handleJoin = () => {
        clearConnectionError();
        if (!name || !joinId) return alert("Enter name and game ID");
        connect(joinId, name);
        window.history.pushState({}, "", `?game=${joinId}`);
    };

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const g = params.get("game");
        if (g) {
            setJoinId(g);
        }
    }, []);

    return (
        <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
            {/* Animated snowflakes background */}
            {[...Array(20)].map((_, i) => (
                <div
                    key={i}
                    className="snowflake"
                    style={{
                        left: `${Math.random() * 100}%`,
                        animationDuration: `${Math.random() * 10 + 5}s`,
                        animationDelay: `${Math.random() * 5}s`,
                        opacity: Math.random() * 0.5 + 0.3,
                        fontSize: `${Math.random() * 20 + 10}px`
                    }}
                >
                    ❄
                </div>
            ))}

            <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8 }}
                className="relative z-10 w-full max-w-md"
            >
                <div className="text-center mb-10">
                    <motion.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.2 }}
                        className="inline-flex items-center justify-center w-24 h-24 bg-festive-red rounded-3xl shadow-2xl mb-6 transform -rotate-6"
                    >
                        <Gift className="w-12 h-12 text-white" />
                    </motion.div>
                    <h1 className="text-5xl font-extrabold text-festive-red-dark mb-2">
                        White Elephant <span className="text-festive-red">Jam</span>
                    </h1>
                    <p className="text-festive-green font-medium">The ultimate festive gift exchange</p>
                </div>

                <div className="glass p-8 rounded-3xl space-y-6">
                    <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-2 ml-1">Your Name</label>
                        <input
                            className="input-field"
                            value={name}
                            onChange={e => {
                                clearConnectionError();
                                setName(e.target.value);
                            }}
                            placeholder="e.g. Jolly Nick"
                        />
                    </div>

                    <div className="space-y-4">
                        <button
                            onClick={handleCreate}
                            className="btn-primary w-full"
                        >
                            <Plus className="w-5 h-5" />
                            Create New Game
                        </button>

                        <div className="relative py-4">
                            <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t border-gray-200"></div>
                            </div>
                            <div className="relative flex justify-center text-sm uppercase">
                                <span className="bg-white/50 px-3 text-gray-400 font-bold backdrop-blur-sm">Or Join Existing</span>
                            </div>
                        </div>

                        <div className="flex gap-2">
                            <input
                                className="input-field flex-1"
                                value={joinId}
                                onChange={e => {
                                    clearConnectionError();
                                    setJoinId(e.target.value);
                                }}
                                placeholder="Game ID"
                            />
                            <button
                                onClick={handleJoin}
                                className="btn-secondary px-6"
                            >
                                <ChevronRight className="w-5 h-5" />
                                Join
                            </button>
                        </div>

                        {connectionError && (
                            <p className="text-sm font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                                {connectionError}
                            </p>
                        )}
                    </div>
                </div>

                <p className="text-center mt-8 text-gray-400 text-sm">
                    Crafted with 🎄 for the Jam
                </p>
            </motion.div>
        </div>
    );
};
