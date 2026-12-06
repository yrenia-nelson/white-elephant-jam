import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useModalDialog } from './useModalDialog';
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


    const tabButton = (value: Tab, label: string) => (
        <button
            type="button"
            data-testid={`sidebar-tab-${value}`}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
            className={`flex-1 px-3 py-1.5 rounded-lg text-base font-bold transition-colors ${tab === value ? "bg-paper text-gray-800 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
        >
            {label}
        </button>
    );

    return (
        <div className="lg:hidden">
            <motion.button
                type="button"
                data-testid="drawer-open"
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
                            className="absolute -top-1.5 -right-1.5 min-w-6 h-6 px-1.5 rounded-full bg-festive-red text-white text-sm font-black flex items-center justify-center ring-2 ring-white"
                        >
                            {unread > 99 ? "99+" : unread}<span className="sr-only"> new</span>
                        </motion.span>
                    )}
                </AnimatePresence>
            </motion.button>

            {open && (
                <Sheet onClosed={() => setOpen(false)}>
                    <>
                            <div className="pt-3 pb-2 px-4 cursor-grab active:cursor-grabbing">
                                <div className="mx-auto w-10 h-1.5 rounded-full bg-gray-300" aria-hidden />
                                <div className="mt-3 flex items-center gap-2">
                                    <div className="flex-1 flex items-center gap-1 rounded-xl bg-gray-100 p-1">
                                        {tabButton("players", "Players")}
                                        {tabButton("log", "Activity")}
                                    </div>
                                    <form method="dialog">
                                        <button type="submit" aria-label="Close" data-testid="drawer-close" data-autofocus className="w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">
                                            <X className="w-5 h-5" />
                                        </button>
                                    </form>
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
                    </>
                </Sheet>
            )}
        </div>
    );
};

/**
 * The sheet, in a native modal dialog that fills the screen (so a tap on the dimmed part closes it, as
 * does Escape, the back gesture or a swipe down). Focus moves into it and back to Activity after.
 * A player's ⋯ menu inside opens in this dialog, and a dialog opened from it sits on top: Escape
 * closes the top one only.
 */
const Sheet = ({ onClosed, children }: { onClosed: () => void; children: ReactNode }) => {
    const ref = useModalDialog(false);
    const close = () => ref.current?.close();
    useEffect(() => {
        // The page doesn't scroll behind the sheet (Safari doesn't keep a scroll inside the dialog).
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previousOverflow; };
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label="Players and activity"
            onClose={onClosed}
            className="fixed inset-0 m-0 p-0 w-full h-full max-w-none max-h-none bg-transparent overflow-hidden overscroll-contain backdrop:bg-transparent"
        >
            <motion.div
                className="absolute inset-0 bg-black/40"
                aria-hidden
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onClick={close}
            />
            <motion.div
                data-testid="activity-drawer"
                className="absolute inset-x-0 bottom-0 h-[78vh] bg-paper text-gray-900 rounded-t-3xl shadow-2xl flex flex-col"
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 36 }}
                drag="y"
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.7 }}
                onDragEnd={(_, info) => {
                    if (info.offset.y > 120 || info.velocity.y > 600) close();
                }}
            >
                {children}
            </motion.div>
        </dialog>
    );
};
