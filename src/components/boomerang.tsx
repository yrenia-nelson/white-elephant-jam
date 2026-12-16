import { AnimatePresence, motion } from 'framer-motion';
import { BOOMERANG } from './boomerangMode';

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
                className="pointer-events-none absolute inset-x-0 top-6 z-30 flex justify-center px-4"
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
