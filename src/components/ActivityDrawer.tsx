import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ScrollText, X } from 'lucide-react';
import type { GameEvent } from '../../shared/protocol';
import { ActivityLog } from './ActivityLog';
import { isMoveEvent } from './logKinds';

type Tab = "players" | "log";

/**
 * Phones and tablets: a floating "Activity" button (with an unread count of moves) that opens a
 * bottom sheet holding the players list and the running log. Swipe down, tap outside or press
 * Escape to close.
 */
export const ActivityDrawer = ({ events, players }: { events: GameEvent[]; players: ReactNode }) => {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<Tab>("log");
    const moveCount = events.filter(isMoveEvent).length;
    // Moves already seen: the history from before you arrived doesn't count as unread.
    const [seenMoves, setSeenMoves] = useState(moveCount);
    if (open && seenMoves !== moveCount) setSeenMoves(moveCount);
    const unread = Math.max(0, moveCount - seenMoves);

    // Closing puts focus back on the Activity button (opening puts it on the sheet's Close button).
    const openerRef = useRef<HTMLButtonElement>(null);
    const close = () => {
        setOpen(false);
        openerRef.current?.focus({ preventScroll: true });
    };
    useEffect(() => {
        if (!open) return;
        // An Escape something on top already used (a player's menu, a personal link) leaves the sheet open.
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            setOpen(false);
            openerRef.current?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', onKey);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden'; // the page doesn't scroll behind the sheet
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = previousOverflow;
        };
    }, [open]);

    const tabButton = (value: Tab, label: string) => (
        <button
            type="button"
            data-testid={`sidebar-tab-${value}`}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={`flex-1 px-3 py-1.5 rounded-lg text-sm font-bold transition-colors ${tab === value ? "bg-paper text-gray-800 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
        >
            {label}
        </button>
    );

    return (
        <div className="lg:hidden">
            <motion.button
                ref={openerRef}
                type="button"
                data-testid="drawer-open"
                aria-label={unread ? `Activity, ${unread} new` : "Activity"}
                onClick={() => setOpen(true)}
                whileTap={{ scale: 0.92 }}
                className="fixed bottom-5 right-5 z-[65] flex items-center gap-2 rounded-full bg-ink text-white pl-4 pr-5 py-3 shadow-2xl"
            >
                <ScrollText className="w-5 h-5" />
                <span className="text-sm font-bold">Activity</span>
                <AnimatePresence>
                    {unread > 0 && (
                        <motion.span
                            key={unread}
                            data-testid="drawer-unread"
                            initial={{ scale: 0.4 }}
                            animate={{ scale: 1 }}
                            exit={{ scale: 0 }}
                            className="absolute -top-1.5 -right-1.5 min-w-6 h-6 px-1.5 rounded-full bg-festive-red text-white text-xs font-black flex items-center justify-center ring-2 ring-white"
                        >
                            {unread > 99 ? "99+" : unread}
                        </motion.span>
                    )}
                </AnimatePresence>
            </motion.button>

            <AnimatePresence>
                {open && (
                    <>
                        <motion.div
                            key="scrim"
                            className="fixed inset-0 z-[70] bg-black/40"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={close}
                        />
                        <motion.div
                            key="sheet"
                            role="dialog"
                            aria-modal="true"
                            aria-label="Players and activity"
                            data-testid="activity-drawer"
                            className="fixed inset-x-0 bottom-0 z-[75] h-[78vh] bg-paper rounded-t-3xl shadow-2xl flex flex-col"
                            initial={{ y: "100%" }}
                            animate={{ y: 0 }}
                            exit={{ y: "100%" }}
                            transition={{ type: "spring", stiffness: 380, damping: 36 }}
                            drag="y"
                            dragConstraints={{ top: 0, bottom: 0 }}
                            dragElastic={{ top: 0, bottom: 0.7 }}
                            onDragEnd={(_, info) => {
                                if (info.offset.y > 120 || info.velocity.y > 600) close();
                            }}
                        >
                            <div className="pt-3 pb-2 px-4 cursor-grab active:cursor-grabbing">
                                <div className="mx-auto w-10 h-1.5 rounded-full bg-gray-300" aria-hidden />
                                <div className="mt-3 flex items-center gap-2">
                                    <div className="flex-1 flex items-center gap-1 rounded-xl bg-gray-100 p-1">
                                        {tabButton("players", "Players")}
                                        {tabButton("log", "Activity")}
                                    </div>
                                    <button type="button" onClick={close} aria-label="Close" data-testid="drawer-close" autoFocus className="p-2 rounded-lg text-gray-500 hover:bg-gray-100">
                                        <X className="w-5 h-5" />
                                    </button>
                                </div>
                            </div>
                            {/* Content scrolls; dragging it doesn't move the sheet. */}
                            <div className="flex-1 min-h-0 px-4 pb-4" onPointerDown={e => e.stopPropagation()}>
                                {tab === "players" ? (
                                    <div data-testid="sidebar-panel-players" className="h-full overflow-y-auto space-y-2 pr-1">{players}</div>
                                ) : (
                                    <div data-testid="sidebar-panel-log" className="h-full">
                                        <ActivityLog events={events} variant="bare" hideTitle showFilter fill />
                                    </div>
                                )}
                            </div>
                        </motion.div>
                    </>
                )}
            </AnimatePresence>
        </div>
    );
};
