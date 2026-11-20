import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../appUpdate';

/** A small note while the page waits for its moment (with a button to do it now). */
export function UpdateBanner() {
    const { level, auto, reload } = useAppUpdate();
    return (
        <AnimatePresence>
            {level !== "none" && (
                <motion.div
                    role="status"
                    data-testid="update-banner"
                    data-level={level}
                    initial={{ opacity: 0, y: -12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -12 }}
                    className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-gray-900 text-white shadow-xl px-4 py-3 flex items-center gap-3 text-sm"
                >
                    <RefreshCw className="w-4 h-4 shrink-0 text-festive-gold" aria-hidden />
                    <p className="flex-1 min-w-0">
                        {level === "soft"
                            ? "A new version is ready. It loads when you pause. You keep your seat."
                            : auto ? "This game has a new version. The page reloads now." : "This game has a new version. Reload the page to keep playing."}
                    </p>
                    {(level === "soft" || !auto) && (
                        <button type="button" onClick={reload} data-testid="update-now" className="shrink-0 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 font-bold">
                            Reload now
                        </button>
                    )}
                </motion.div>
            )}
        </AnimatePresence>
    );
}
