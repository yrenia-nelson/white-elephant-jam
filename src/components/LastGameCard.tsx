import { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { forgetLastGame, lastGameCard, lastGameLabel, readLastGame, type LastGame } from '../context/lastGame';
import { getSeatToken } from '../context/seatToken';

/**
 * "Back to your game": the real game this browser last joined, so someone who closed the tab or lost
 * their connection gets back to their seat with one tap. Nothing for first-time visitors.
 */
export const LastGameCard = ({ onRejoin, disabled }: { onRejoin: (game: LastGame) => void; disabled?: boolean }) => {
    const [card, setCard] = useState(() => {
        const game = readLastGame();
        return lastGameCard(game, !!game && !!getSeatToken(game.gameId));
    });
    if (!card) return null;
    const { game } = card;
    const dismiss = () => {
        forgetLastGame(game.gameId);
        setCard(null);
    };

    if (card.kind === "ended") {
        // Over, but the results are still there: what you brought and where it goes, what you got.
        return (
            <div data-testid="last-game-ended" className="flex items-center gap-2 text-sm text-gray-500 border border-gray-200 rounded-xl px-3 py-2">
                <p className="flex-1 min-w-0">Your last game, <span className="font-semibold text-gray-700 break-words">{lastGameLabel(game)}</span>, has ended.</p>
                {card.canOpen && (
                    <button type="button" data-testid="last-game-results" onClick={() => onRejoin(game)} disabled={disabled} className="btn-secondary shrink-0 !py-1.5 !px-3 text-base">
                        See results
                    </button>
                )}
                <button type="button" data-testid="last-game-dismiss" onClick={dismiss} className="shrink-0 -m-2 p-2 rounded-full text-gray-500 hover:text-gray-700" aria-label="Dismiss">
                    <X className="w-4 h-4" aria-hidden />
                </button>
            </div>
        );
    }

    return (
        <article data-testid="last-game-card" aria-labelledby="last-game-title" className="rounded-2xl border-2 border-festive-red/30 bg-festive-red/5 px-4 py-3">
            <h2 id="last-game-title" className="text-sm font-bold text-gray-800">Back to your game</h2>
            <p className="text-sm text-gray-700 mt-0.5 break-words">
                <span data-testid="last-game-label" className="font-semibold">{lastGameLabel(game)}</span>, as <span data-testid="last-game-name" className="font-semibold">{game.name}</span>
            </p>
            <footer className="mt-3 flex items-center gap-3">
                <button type="button" data-testid="last-game-rejoin" onClick={() => onRejoin(game)} disabled={disabled} className="btn-primary flex-1">
                    <RotateCcw className="w-4 h-4" aria-hidden />
                    Rejoin
                </button>
                {/* It's gone for good (the card doesn't come back), so the words say so. */}
                <button type="button" data-testid="last-game-not-now" onClick={dismiss} className="py-2 -my-2 text-base font-semibold text-gray-600 underline underline-offset-2 hover:text-festive-red">
                    Forget this game
                </button>
            </footer>
        </article>
    );
};
