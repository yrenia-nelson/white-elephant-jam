import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BOOMERANG_MOMENT_MS, type GameState } from '../../shared/protocol';

/**
 * Boomerang mode, in words: the same lines on the host's toggle, in the rules, on the big moment and in
 * the film. (Rules: worker/gameLogic.ts, startReversePass and isStealable.)
 */
export const BOOMERANG = {
    name: "Boomerang mode",
    /** The whole idea in one line. */
    oneLine: "After everyone's turn, play comes back the other way, and everyone gets one more move.",
    market: "The first pass is a mystery; the way back is a market.",
    marketWhy: "Every gift is open, so it's about who has what you want.",
    earlyPickers: "Early pickers finally get a real choice.",
    /** The move on the way back (a Steal's name stays for the first pass). */
    swap: "Swap ⇄",
    oneMove: "On the way back it's one move each: Swap ⇄ with anyone, or Keep. Whoever you swap with doesn't go again, so there are no chains.",
    freezes: "Freezes carry over: a gift that's been fought over stays close to locked.",
    freezesHow: "A swap uses one of the gift's steals, and a locked gift stays where it is.",
    noTakeBacks: "No take-backs: a gift swapped away from you on the way back can't be swapped back.",
    finalWord: "Player 1 has the final word.",
} as const;

/** The rules list's items for boomerang mode, in place of the standard "Last word". */
export const boomerangRules = (): Array<[string, string]> => [
    ["Boomerang", `${BOOMERANG.oneLine} ${BOOMERANG.market}`],
    ["Swap ⇄ or Keep", `One move each, no chains. ${BOOMERANG.freezes} ${BOOMERANG.finalWord}`],
];

/** Whether it's boomerang mode's way back right now (the reverse pass is on). */
export const onTheWayBack = (s: Pick<GameState, 'status' | 'reversePass'>) => s.status === 'FINAL_STEAL' && !!s.reversePass;

/**
 * The "Boomerang!" moment: once the move that began the way back has played out on this screen (the
 * last gift's unwrap reveal, `revealing`), for BOOMERANG_MOMENT_MS, until the first move on the way back.
 * Returns the event's id while it's on. (The server waits the same moment out before a bot moves.)
 */
export function useBoomerangMoment(gameState: GameState, revealing: boolean): string | null {
    const newest = [...gameState.events].reverse().find(e => MOVE_TYPES.has(e.type));
    const skew = (gameState.serverNow ?? Date.now()) - Date.now();
    // Fresh: the newest move, on the way back, and not one long over (arriving late, there's no fanfare).
    const pending = newest?.type === 'BOOMERANG' && onTheWayBack(gameState) && Date.now() + skew - newest.timestamp < STALE_MS ? newest.id : null;
    const [live, setLive] = useState<string | null>(null);
    const played = useRef<string | null>(null);
    useEffect(() => {
        if (!pending || revealing || played.current === pending) return;
        played.current = pending;
        setLive(pending);
        const t = window.setTimeout(() => setLive(cur => (cur === pending ? null : cur)), BOOMERANG_MOMENT_MS);
        return () => window.clearTimeout(t);
    }, [pending, revealing]);
    return live && live === pending ? live : null;
}
const MOVE_TYPES = new Set(['UNWRAPPED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL', 'BOOMERANG']);
/** Longer than the longest unwrap (a slow ripper's) plus the moment itself. */
const STALE_MS = 100_000;

/** The big words over the table as play turns round. */
export const BoomerangBanner = ({ show, firstName }: { show: boolean; firstName: string | null }) => (
    <AnimatePresence>
        {show && (
            <motion.div
                data-testid="boomerang-moment"
                role="status"
                initial={{ opacity: 0, scale: 0.6, rotate: -8 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ type: 'spring', stiffness: 260, damping: 16 }}
                className="pointer-events-none absolute inset-x-0 top-6 z-20 flex justify-center px-4"
            >
                <div className="max-w-md rounded-3xl bg-paper/95 px-6 py-4 text-center shadow-xl ring-2 ring-violet-400">
                    <p className="text-3xl sm:text-4xl font-black tracking-tight text-violet-700">
                        <span aria-hidden className="inline-block mr-2 animate-[spin_1.2s_linear_infinite] motion-reduce:animate-none">🪃</span>
                        Boomerang!
                    </p>
                    <p className="mt-1 text-base font-semibold text-gray-800">{BOOMERANG.oneLine}</p>
                    <p className="mt-1 text-sm text-gray-600">{BOOMERANG.market} {BOOMERANG.earlyPickers}</p>
                    <p className="mt-1 text-sm font-bold text-gray-700">{firstName ? `${firstName} has the final word.` : BOOMERANG.finalWord}</p>
                </div>
            </motion.div>
        )}
    </AnimatePresence>
);
