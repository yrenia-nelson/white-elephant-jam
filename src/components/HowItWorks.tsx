import { siteAddress } from '../context/lastGame';
import { useState } from 'react';
import { motion } from 'framer-motion';
import { closedByAny, useModalDialog } from './useModalDialog';
import { HelpCircle, X } from 'lucide-react';
import { ANYONE_CAN_NUDGE_MS, VOTE_MS, type GameDetails } from '../../shared/protocol';
import { rulesFor } from './rules';

const minutes = (ms: number) => `${Math.round(ms / 60_000)} minute${Math.round(ms / 60_000) === 1 ? "" : "s"}`;


/** The rules, in a dialog anyone can open from any screen. */
export const HowItWorksButton = ({ details, turnLimitMs, stealsPerGift, boomerang = false, noOwnGift, demo = false, compact = false, quiet = false }: { details?: GameDetails; turnLimitMs?: number; /** This game's steal limit (none: the general rules). */ stealsPerGift?: number; /** This game plays boomerang mode. */ boomerang?: boolean; /** This game's own-gift rule (none: the general rule). */ noOwnGift?: boolean; /** A demo: the front page never offers it back. */ demo?: boolean; compact?: boolean; quiet?: boolean }) => {
    const [open, setOpen] = useState(false);

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                data-testid="how-it-works"
                aria-label="How it works"
                title="How it works"
                className={quiet
                    ? "inline-flex items-center justify-center w-9 h-9 rounded-xl text-gray-600 hover:bg-gray-100"
                    : "inline-flex items-center gap-1.5 whitespace-nowrap text-base font-bold px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 bg-paper hover:bg-gray-50"}
            >
                {quiet ? <HelpCircle className="w-[18px] h-[18px]" /> : <>
                    {/* Only where the words are hidden (compact, on phones). */}
                    {compact && <HelpCircle className="w-4 h-4 sm:hidden" />}
                    <span className={compact ? "hidden sm:inline" : ""}>How it works</span>
                </>}
            </button>
            {open && (
                <RulesDialog onClosed={() => setOpen(false)}>
                            <div className="flex items-start justify-between gap-3">
                                <h1 id="how-it-works-title" className="font-display font-bold text-xl text-festive-red">How it works</h1>
                                <form method="dialog">
                                    <button type="submit" aria-label="Close" data-testid="how-it-works-close" data-autofocus className="-m-1 shrink-0 w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100">
                                        <X className="w-5 h-5" />
                                    </button>
                                </form>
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
                                {rulesFor(stealsPerGift, boomerang, noOwnGift).map(([title, body], i) => (
                                    <li key={title} className="flex gap-3">
                                        <span className="w-6 h-6 shrink-0 rounded-full bg-festive-red text-white text-sm font-bold flex items-center justify-center">{i + 1}</span>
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
                </RulesDialog>
            )}
        </>
    );
};

/**
 * A native modal dialog: Escape, the back gesture or a click outside closes it, and focus goes back
 * to the button that opened it. It springs in; closing is instant.
 */
const RulesDialog = ({ onClosed, children }: { onClosed: () => void; children: React.ReactNode }) => {
    const ref = useModalDialog();
    return (
        <dialog
            ref={ref}
            {...closedByAny}
            aria-labelledby="how-it-works-title"
            data-testid="how-it-works-dialog"
            onClose={onClosed}
            className="m-auto w-[min(92vw,32rem)] max-h-[85dvh] overflow-y-auto overscroll-contain bg-paper rounded-2xl shadow-2xl p-0 text-left text-gray-900 backdrop:bg-black/40 backdrop:overflow-hidden backdrop:overscroll-contain"
        >
            <motion.div
                initial={{ scale: 0.94, y: 12, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}
                className="p-5 space-y-4"
            >
                {children}
            </motion.div>
        </dialog>
    );
};
