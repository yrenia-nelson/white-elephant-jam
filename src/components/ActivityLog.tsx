import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { GameEvent } from "../../shared/protocol";
import { FALLBACK, KINDS, isMoveEvent } from "./logKinds";

interface ActivityLogProps {
    events: GameEvent[];
    title?: string;
    maxItems?: number;
    /** Shorter scroll area (lobby). */
    compact?: boolean;
    /** Grow to fill a fixed-height parent (desktop rail, mobile drawer) instead of a max height. */
    fill?: boolean;
    /** Offer the "Moves only" toggle. */
    showFilter?: boolean;
    variant?: "card" | "bare";
    hideTitle?: boolean;
}

/** A running play-by-play: one line per event, newest on top, color-coded by kind. */
export const ActivityLog: React.FC<ActivityLogProps> = ({
    events,
    title = "Activity Log",
    maxItems = 200,
    compact = false,
    fill = false,
    showFilter = false,
    variant = "card",
    hideTitle = false,
}) => {
    const [movesOnly, setMovesOnly] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    const [scrolledAway, setScrolledAway] = useState(false);
    const [seenTopId, setSeenTopId] = useState<string | null>(null);

    const shown = (movesOnly ? events.filter(isMoveEvent) : events).slice(-maxItems).reverse();
    const topId = shown[0]?.id ?? null;
    // While you're reading older entries, new ones don't yank the list: they're counted instead.
    const newCount = scrolledAway && seenTopId ? Math.max(0, shown.findIndex(e => e.id === seenTopId)) : 0;

    if (!scrolledAway && seenTopId !== topId) setSeenTopId(topId);

    const onScroll = () => {
        const el = listRef.current;
        if (el) setScrolledAway(el.scrollTop > 24);
    };
    const jumpToLatest = () => {
        listRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        setScrolledAway(false);
    };

    const content = (
        <div className={fill ? "flex flex-col h-full min-h-0" : ""}>
            {(!hideTitle || showFilter) && (
                <div className="flex items-center justify-between gap-2 mb-2">
                    {!hideTitle ? <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{title}</h4> : <span />}
                    {showFilter && (
                        <label className="flex items-center gap-1.5 py-2 -my-2 text-[11px] font-semibold text-gray-500 hover:text-gray-600 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                data-testid="log-moves-only"
                                checked={movesOnly}
                                onChange={e => setMovesOnly(e.target.checked)}
                                className="accent-festive-red w-4 h-4"
                            />
                            Moves only
                        </label>
                    )}
                </div>
            )}
            {shown.length === 0 ? (
                <p className="text-sm text-gray-500">{movesOnly ? "No moves yet." : "No activity yet."}</p>
            ) : (
                <div className={`relative ${fill ? "flex-1 min-h-0" : ""}`}>
                    <AnimatePresence>
                        {newCount > 0 && (
                            <motion.button
                                type="button"
                                data-testid="log-new-pill"
                                onClick={jumpToLatest}
                                initial={{ opacity: 0, y: -8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8 }}
                                className="absolute top-1 left-1/2 -translate-x-1/2 z-10 rounded-full bg-festive-red text-white text-xs font-bold px-3 py-1 shadow-lg"
                            >
                                {newCount} new ↑
                            </motion.button>
                        )}
                    </AnimatePresence>
                    <div
                        ref={listRef}
                        onScroll={onScroll}
                        data-testid="activity-log-list"
                        className={`overflow-y-auto pr-1 ${fill ? "h-full" : compact ? "max-h-56" : "max-h-80"}`}
                    >
                        <ul className="space-y-0.5">
                            <AnimatePresence initial={false}>
                                {shown.map(event => {
                                    const kind = KINDS[event.type] ?? FALLBACK;
                                    const Icon = kind.icon;
                                    return (
                                        <motion.li
                                            key={event.id}
                                            layout="position"
                                            initial={{ opacity: 0, x: -16 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{ type: "spring", stiffness: 320, damping: 28 }}
                                            data-testid="log-entry"
                                            data-event-type={event.type}
                                            className={`flex items-start gap-2 rounded-lg px-1.5 py-1.5 ${kind.move ? "" : "opacity-75"}`}
                                        >
                                            {/* Icons only mark game moves; routine lines (joined, added a gift) stay plain. */}
                                            <span className={`mt-0.5 w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${kind.move ? kind.tone : ""}`}>
                                                {kind.move ? <Icon className="w-3.5 h-3.5" /> : <span className="w-1 h-1 rounded-full bg-gray-300" />}
                                            </span>
                                            <span className={`flex-1 min-w-0 text-sm leading-snug ${kind.move ? "text-gray-800 font-medium" : "text-gray-500"}`}>
                                                {event.message}
                                            </span>
                                            <time dateTime={new Date(event.timestamp).toISOString()} className="shrink-0 text-[11px] text-gray-500 tabular-nums mt-0.5">
                                                {new Date(event.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
                                            </time>
                                        </motion.li>
                                    );
                                })}
                            </AnimatePresence>
                        </ul>
                    </div>
                </div>
            )}
        </div>
    );

    if (variant === "bare") return content;
    return <div data-testid="activity-log" className={`section-flat ${fill ? "flex flex-col min-h-0" : ""}`}>{content}</div>;
};
