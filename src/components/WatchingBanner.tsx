import { Eye } from 'lucide-react';
import { useGame } from '../context/GameContext';

/** Shown while watching a game from outside: what that means, and how to play instead. */
export const WatchingBanner = () => {
    const { watching, gameState, stopWatching, leaveGame } = useGame();
    if (!watching || !gameState) return null;
    const canJoin = gameState.status === "LOBBY";
    return (
        <div
            data-testid="watching-banner"
            role="status"
            // In the game it leaves room for the phone's Activity button (bottom right); the lobby has none,
            // so there it can be wider (on a 375px phone, Join and Stop didn't fit and Stop spilled out).
            className={`fixed z-40 bottom-4 left-4 flex items-center gap-3 whitespace-nowrap rounded-full bg-[#2b2118] text-white shadow-lg pl-4 pr-2 py-2 text-sm ${canJoin ? "max-w-[calc(100vw-2rem)]" : "max-w-[calc(100vw-10rem)]"}`}
        >
            <Eye className="w-4 h-4 shrink-0" aria-hidden />
            <span className="font-semibold">You're watching</span>
            {canJoin
                ? <button type="button" data-testid="watch-join" onClick={stopWatching} aria-label="Join this game" className="rounded-full bg-festive-red px-3 py-1 font-bold hover:bg-festive-red-dark">Join</button>
                : <span className="text-white/90 max-md:sr-only">Ask the host to add you.</span>}
            <button type="button" data-testid="watch-stop" onClick={() => leaveGame()} aria-label="Stop watching" className="rounded-full bg-white/15 px-3 py-1 font-semibold hover:bg-white/25">Stop</button>
        </div>
    );
};
