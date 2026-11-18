import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { Gift } from '../../shared/protocol';
import { WrappedGiftArt } from './GiftArt';
import { REVEAL_POP_MS, REVEAL_TOTAL_MS, giftEmoji, type GiftLook } from './giftLook';
import { ConfettiBurst } from './fx';
import { displayGiftText } from '../../shared/text';

/**
 * The unwrapping moment everyone watches: the gift (in its own paper) pops up, shakes, the lid
 * bursts off in a flash, and what's inside springs out. Clears itself after a few seconds, or on tap,
 * so it never holds up the next turn.
 */
export const UnwrapReveal = ({ gift, look, ownerName, isMine, onDone }: {
    gift: Gift;
    look: GiftLook;
    ownerName: string;
    isMine: boolean;
    onDone: () => void;
}) => {
    const reduced = useReducedMotion();
    const [opened, setOpened] = useState(!!reduced);
    const { paper } = look;

    useEffect(() => {
        const pop = window.setTimeout(() => setOpened(true), reduced ? 0 : REVEAL_POP_MS);
        const done = window.setTimeout(onDone, reduced ? 2000 : REVEAL_TOTAL_MS);
        return () => {
            window.clearTimeout(pop);
            window.clearTimeout(done);
        };
    }, [gift.id, reduced, onDone]);

    return (
        <motion.div
            data-testid="unwrap-reveal"
            // Clicks pass through: the reveal is a show, never a wall in front of the next turn.
            className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-6"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            role="status"
            aria-live="polite"
        >
            <div className="relative flex flex-col items-center text-center">
                <div className="relative w-56 h-56 flex items-center justify-center">
                    {/* Glow behind the box, in the paper's color. */}
                    <motion.div
                        className="absolute inset-0 rounded-full blur-2xl"
                        style={{ background: paper.ribbon }}
                        initial={{ opacity: 0, scale: 0.4 }}
                        animate={opened ? { opacity: [0.9, 0.35], scale: [0.6, 1.6] } : { opacity: 0.25, scale: 0.8 }}
                        transition={{ duration: opened ? 0.7 : 0.3 }}
                    />
                    <AnimatePresence mode="wait">
                        {!opened ? (
                            <motion.div
                                key="box"
                                initial={{ scale: 0.3, y: 40, opacity: 0 }}
                                animate={{
                                    scale: [0.3, 1.05, 1, 1.04, 1, 1.06, 1.1],
                                    y: 0,
                                    opacity: 1,
                                    rotate: [0, 0, -7, 7, -9, 9, -4],
                                }}
                                exit={{ scale: 1.5, y: -30, opacity: 0, rotate: 12, transition: { duration: 0.22 } }}
                                transition={{ duration: REVEAL_POP_MS / 1000, times: [0, 0.3, 0.45, 0.6, 0.72, 0.86, 1] }}
                            >
                                <WrappedGiftArt look={look} wrap={gift.wrap} className="w-48 h-48" />
                            </motion.div>
                        ) : (
                            <motion.div
                                key="inside"
                                data-testid="unwrap-reveal-emoji"
                                className="text-[7rem] leading-none select-none drop-shadow-xl"
                                initial={{ scale: 0, rotate: -40, y: 30 }}
                                animate={{ scale: [0, 1.35, 1], rotate: [-40, 12, 0], y: 0 }}
                                transition={{ duration: 0.6, ease: "easeOut" }}
                            >
                                {giftEmoji(gift)}
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {opened && <ConfettiBurst burstKey={`reveal-${gift.id}`} count={44} spread={240} />}
                </div>
                <motion.p
                    className="mt-2 text-white/90 font-bold text-lg"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.15 }}
                >
                    {isMine ? "You got…" : `${ownerName} got…`}
                </motion.p>
                <motion.p
                    data-testid="unwrap-reveal-description"
                    className="mt-1 max-w-md font-display font-black text-3xl sm:text-4xl text-white drop-shadow-lg break-words [overflow-wrap:anywhere]"
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={opened ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.8 }}
                    transition={{ type: "spring", stiffness: 300, damping: 18, delay: opened ? 0.15 : 0 }}
                >
                    {opened ? displayGiftText(gift.description) : " "}
                </motion.p>
                <button
                    type="button"
                    data-testid="unwrap-reveal-skip"
                    onClick={onDone}
                    className="pointer-events-auto mt-6 text-xs font-bold text-white/80 hover:text-white px-3 py-1 rounded-full border border-white/30"
                >
                    Skip
                </button>
            </div>
        </motion.div>
    );
};
