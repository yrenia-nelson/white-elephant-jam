import { PaperStrip, WrappedGiftArt } from './GiftArt';
import { giftEmoji, type GiftLook } from './giftLook';
import { displayGiftText } from '../../shared/text';
import { Gift } from '../../shared/protocol';
import { AnimatePresence, motion } from 'framer-motion';
import { Vibrate } from 'lucide-react';
import type { GiftMoment } from './useGiftMoments';
import { SHAPE_LABELS, SIZE_LABELS } from '../../shared/wrap';

interface GiftCardProps {
    gift: Gift;
    onClick: () => void;
    canInteract: boolean;
    actionLabel: string;
    disabledLabel?: string;
    disabledAriaLabel?: string;
    /** Something just happened to this gift: plays a one-off animation. */
    moment?: { kind: GiftMoment; key: number };
    /** Staggers idle animations so a grid of cards doesn't move in lockstep. */
    index?: number;
    /** This gift's wrapping paper, ribbon and box shape. */
    look: GiftLook;
    /** Shake it (wrapped gifts on the pile, during play). */
    onShake?: () => void;
    /** When it was last shaken, by anyone: it wobbles. */
    shakenAt?: number;
    /** What you felt when you shook it. */
    feel?: { line: string; key: number } | null;
}

export const GiftCard: React.FC<GiftCardProps> = ({ gift, onClick, canInteract, actionLabel, disabledLabel, disabledAriaLabel, moment, index = 0, look, onShake, shakenAt, feel }) => {
    const isUnwrapped = gift.isUnwrapped;
    const inactiveLabel = (disabledLabel || "").trim() || "Not available";
    const aria = canInteract ? actionLabel : ((disabledAriaLabel || "").trim() || inactiveLabel);
    const justUnwrapped = moment?.kind === "unwrapped";
    const justStolen = moment?.kind === "stolen";


    const card = (
        <motion.button
            type="button"
            layout
            layoutId={gift.id}
            data-gift-id={gift.id}
            whileHover={canInteract ? { scale: 1.05, rotate: isUnwrapped ? 0 : 1.5 } : {}}
            whileTap={canInteract ? { scale: 0.95 } : {}}
            animate={justStolen ? { x: [0, -10, 10, -7, 7, -3, 0] } : { x: 0 }}
            transition={justStolen ? { duration: 0.55 } : { type: "spring", stiffness: 300, damping: 25 }}
            disabled={!canInteract}
            aria-label={aria}
            className={`relative w-full max-w-[11rem] sm:max-w-none h-56 sm:w-48 sm:h-64 rounded-2xl shadow-lg border-2 transition-colors overflow-hidden flex flex-col items-center justify-center text-center p-4 ${canInteract
                ? "cursor-pointer border-festive-gold bg-white shadow-festive-gold/20 animate-glow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-festive-gold focus-visible:ring-offset-2"
                : "cursor-not-allowed border-gray-100 bg-gray-50 opacity-90"
                }`}
            onClick={onClick}
        >
            {/* Its wrapping paper stays visible as a strip once opened, so it's still recognizable. */}
            {isUnwrapped && <PaperStrip look={look} className="absolute inset-x-0 top-0 h-3 w-full" />}
            {isUnwrapped ? (
                <motion.div
                    key={justUnwrapped ? `reveal-${moment!.key}` : "opened"}
                    initial={justUnwrapped ? { rotateY: 90, scale: 0.6, opacity: 0 } : false}
                    animate={{ rotateY: 0, scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 220, damping: 16 }}
                    className="flex flex-col items-center gap-3"
                >
                    <motion.div
                        className="w-16 h-16 rounded-full flex items-center justify-center text-4xl ring-4"
                        style={{ background: `${look.paper.bg}1f`, ['--tw-ring-color' as string]: `${look.paper.bg}33` }}
                        animate={justUnwrapped ? { rotate: [0, -20, 20, -10, 0], scale: [1, 1.3, 1] } : {}}
                        transition={{ duration: 0.8, delay: 0.2 }}
                        aria-hidden
                    >
                        {giftEmoji(gift)}
                    </motion.div>
                    <div>
                        <p className="text-[10px] font-bold text-gray-600 uppercase tracking-widest mb-1">Opened Gift</p>
                        <h4 className="font-display font-bold text-base text-gray-800 leading-tight px-2 break-words [overflow-wrap:anywhere] overflow-hidden [display:-webkit-box] [-webkit-line-clamp:4] [-webkit-box-orient:vertical]">
                            {displayGiftText(gift.description)}
                        </h4>
                    </div>
                    <motion.div
                        key={gift.stealsLeft}
                        initial={{ scale: 1.4 }}
                        animate={{ scale: 1 }}
                        className={`mt-2 px-3 py-1 rounded-full text-[10px] font-bold ${gift.stealsLeft > 0 ? "bg-festive-gold/10 text-festive-gold" : "bg-red-100 text-red-500"}`}
                    >
                        {gift.stealsLeft > 0 ? `${gift.stealsLeft} steals left` : "Locked"}
                    </motion.div>
                </motion.div>
            ) : (
                <div className="flex flex-col items-center gap-4">
                    {/* Only the icon bobs: the button itself stays still so it's easy (and stable) to click. */}
                    <div className="animate-bob" style={{ animationDelay: `${-(index % 5) * 0.45}s` }}>
                        <motion.div
                            key={shakenAt ?? 0}
                            data-testid="gift-wobble"
                            initial={false}
                            animate={shakenAt ? { rotate: [0, -12, 11, -9, 7, -4, 0], x: [0, -3, 3, -2, 2, 0, 0] } : { rotate: 0 }}
                            transition={{ duration: 0.6 }}
                        >
                            <WrappedGiftArt look={look} wrap={gift.wrap} className="w-28 h-28" />
                        </motion.div>
                    </div>
                    <div className="space-y-1">
                        <p className="font-display font-black text-2xl text-festive-red/50 tracking-taller">? ? ?</p>
                        <p className="text-[10px] uppercase font-bold text-gray-500 tracking-widest" data-testid="wrap-label">
                            {gift.wrap ? `${SIZE_LABELS[gift.wrap.size]} · ${SHAPE_LABELS[gift.wrap.shape]}` : "Wrapped"}
                        </p>
                    </div>
                </div>
            )}

            <AnimatePresence>
                {justStolen && (
                    <motion.div
                        key={`stamp-${moment!.key}`}
                        aria-hidden
                        initial={{ scale: 2.4, opacity: 0, rotate: -25 }}
                        animate={{ scale: 1, opacity: 1, rotate: -12 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                        transition={{ type: "spring", stiffness: 500, damping: 18 }}
                        className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 px-3 py-1 border-4 border-festive-red text-festive-red font-display font-black text-xl rounded-lg bg-white/85"
                    >
                        STOLEN!
                    </motion.div>
                )}
            </AnimatePresence>

            {(canInteract || disabledLabel) && (
                <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`absolute inset-x-0 bottom-0 font-bold text-xs py-2 ${canInteract
                        ? "bg-festive-gold text-white"
                        : "bg-gray-200 text-gray-700"
                        }`}
                >
                    {canInteract ? actionLabel : inactiveLabel}
                </motion.div>
            )}
        </motion.button>
    );
    if (isUnwrapped || !onShake) return card;
    const size = gift.wrap ? SIZE_LABELS[gift.wrap.size] : null;
    return (
        <div className="relative w-full max-w-[11rem] sm:max-w-none sm:w-48 mx-auto">
            {card}
            {/* A sibling of the card (a button can't hold another button). */}
            <button
                type="button"
                data-testid="shake-gift"
                onClick={onShake}
                aria-label={`Shake this gift${size ? ` (${size.toLowerCase()}, ${SHAPE_LABELS[gift.wrap!.shape].toLowerCase()})` : ""}`}
                title="Shake it to feel how heavy it is"
                className="absolute top-2 right-2 z-10 rounded-full bg-white/90 border border-gray-200 shadow-sm px-2 py-1 text-[10px] font-bold text-gray-600 hover:bg-festive-gold/10 hover:border-festive-gold/60 active:scale-95"
            >
                <Vibrate className="inline w-3 h-3 -mt-0.5 mr-0.5" aria-hidden /> Shake
            </button>
            <AnimatePresence>
                {feel && (
                    <motion.p
                        key={feel.key}
                        role="status"
                        data-testid="shake-feel"
                        initial={{ opacity: 0, y: 6, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6 }}
                        className="pointer-events-none absolute left-2 right-2 top-10 z-10 rounded-xl bg-gray-900/85 text-white text-xs font-bold px-2 py-1.5 text-center shadow-lg"
                    >
                        {feel.line}
                    </motion.p>
                )}
            </AnimatePresence>
        </div>
    );
};
