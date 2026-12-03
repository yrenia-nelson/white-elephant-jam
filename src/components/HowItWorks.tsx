import { siteAddress } from '../context/lastGame';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HelpCircle, X } from 'lucide-react';
import { ANYONE_CAN_NUDGE_MS, VOTE_MS, type GameDetails } from '../../shared/protocol';
import { rulesFor } from './rules';

const minutes = (ms: number) => `${Math.round(ms / 60_000)} minute${Math.round(ms / 60_000) === 1 ? "" : "s"}`;


/** The rules, in a dialog anyone can open from any screen. */
export const HowItWorksButton = ({ details, turnLimitMs, stealsPerGift, demo = false, compact = false, quiet = false }: { details?: GameDetails; turnLimitMs?: number; /** This game's steal limit (none: the general rules). */ stealsPerGift?: number; /** A demo: the front page never offers it back. */ demo?: boolean; compact?: boolean; quiet?: boolean }) => {
    const [open, setOpen] = useState(false);
    // Opening moves focus into the dialog (its Close button); closing puts it back on this button.
    const openerRef = useRef<HTMLButtonElement>(null);
    const close = () => {
        setOpen(false);
        openerRef.current?.focus({ preventScroll: true });
    };

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            e.preventDefault();
            setOpen(false);
            openerRef.current?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    return (
        <>
            <button
                ref={openerRef}
                type="button"
                onClick={() => setOpen(true)}
                data-testid="how-it-works"
                aria-label="How it works"
                title="How it works"
                className={quiet
                    ? "inline-flex items-center justify-center w-9 h-9 rounded-xl text-gray-600 hover:bg-gray-100"
                    : "inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 bg-paper hover:bg-gray-50"}
            >
                {quiet ? <HelpCircle className="w-[18px] h-[18px]" /> : <>
                    {/* Only where the words are hidden (compact, on phones). */}
                    {compact && <HelpCircle className="w-4 h-4 sm:hidden" />}
                    <span className={compact ? "hidden sm:inline" : ""}>How it works</span>
                </>}
            </button>
            <AnimatePresence>
                {open && (
                    <motion.div
                        className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/40"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        onClick={close}
                    >
                        <motion.div
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="how-it-works-title"
                            data-testid="how-it-works-dialog"
                            initial={{ scale: 0.94, y: 12 }}
                            animate={{ scale: 1, y: 0 }}
                            exit={{ scale: 0.96, y: 8 }}
                            transition={{ type: "spring", stiffness: 380, damping: 28 }}
                            className="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-paper rounded-2xl shadow-2xl p-5 space-y-4 text-left"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex items-start justify-between gap-3">
                                <h2 id="how-it-works-title" className="font-display font-bold text-xl text-festive-red">How it works</h2>
                                <button type="button" onClick={close} aria-label="Close" data-testid="how-it-works-close" autoFocus className="-m-1 shrink-0 w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100">
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                            {!!turnLimitMs && (
                                <p data-testid="rules-timer" className="rounded-xl bg-gray-50 border border-gray-200 px-3 py-2 text-sm text-gray-800">
                                    <span className="font-bold">Turn timer:</span> {minutes(turnLimitMs)} per turn. When time's up, the game opens a random gift for you
                                    (on the final turn, you keep yours). Hosts can add time or pause it.
                                </p>
                            )}
                            {details && (details.budget || details.notes) && (
                                <div className="rounded-xl bg-festive-gold/10 border border-festive-gold/30 px-3 py-2 text-sm text-gray-800 space-y-1">
                                    {details.budget && <p><span className="font-bold">Budget:</span> {details.budget}</p>}
                                    {details.notes && <p><span className="font-bold">Handing gifts over:</span> {details.notes}</p>}
                                </div>
                            )}
                            <ol className="space-y-3">
                                {rulesFor(stealsPerGift).map(([title, body], i) => (
                                    <li key={title} className="flex gap-3">
                                        <span className="w-6 h-6 shrink-0 rounded-full bg-festive-red text-white text-xs font-bold flex items-center justify-center">{i + 1}</span>
                                        <p className="text-sm text-gray-700"><span className="font-bold text-gray-900">{title}.</span> {body}</p>
                                    </li>
                                ))}
                            </ol>
                            <div className="border-t border-gray-100 pt-3 space-y-2 text-sm text-gray-700">
                                <p>
                                    <span className="font-bold text-gray-900">Someone stepped away?</span> The host can let them go last, or mark
                                    them away: then everyone else gets {Math.round(VOTE_MS / 1000)} seconds to vote on their move each time they're up.
                                    If a turn is stuck for {minutes(ANYONE_CAN_NUDGE_MS)}, anyone can do this. Nobody gets kicked out, and everyone ends up with a gift.
                                </p>
                                {!demo && (
                                    <p>
                                        <span className="font-bold text-gray-900">Closed the tab or dropped out?</span> No need to dig up the link: go to {siteAddress()} on
                                        the same device. The front page has your game, with a Rejoin button that puts you back in your seat.
                                    </p>
                                )}
                                <p>
                                    <span className="font-bold text-gray-900">Your personal link</span> signs you in on any device. Keep it to yourself:
                                    anyone with it can play as you.
                                </p>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
};
