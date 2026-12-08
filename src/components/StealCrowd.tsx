import { motion } from 'framer-motion';
import type { StealFlair } from '../../shared/stealFlair';
import { type StealStage } from './stealBeats';

type CrowdProps = {
    flair: StealFlair;
    /** The splash has reached this beat. */
    past: (s: StealStage) => boolean;
    /** It started after this beat's own moment was over (show it as it ends up, not arriving). */
    late: (s: StealStage) => boolean;
    speed: number;
    reduced: boolean;
};

/** What the onlookers get up to: phones flash over the splash; with no onlookers in the cutscene, a sign of it in the corner. */
export function StealCrowd({ flair, past, late, speed, reduced, flat }: CrowdProps & {
    /** No onlookers in the cutscene (flat figures, or nobody else there): a sign of them in the corner instead. */
    flat: boolean;
}) {
    const c = flair.crowd;
    if (c === 'gasp') return null;
    const t = (sec: number) => sec / speed;
    const low = 'bottom-2';
    return (
        <div data-testid="steal-crowd" data-crowd={c} aria-hidden className="absolute inset-0 pointer-events-none z-10">
            {c === 'photo' && past('snatch') && !reduced && !late('land') && (
                // Phones going off: two soft flashes.
                <motion.div className="absolute inset-0 bg-white rounded-[2rem]" initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 0.45, 0, 0, 0.35, 0] }} transition={{ duration: t(0.9), times: [0, 0.08, 0.25, 0.55, 0.63, 0.85] }} />
            )}
            {flat && c === 'photo' && past('snatch') && <span className={`absolute right-3 ${low} text-2xl`}>📸</span>}
            {flat && c === 'popcorn' && (
                <motion.span className={`absolute left-3 ${low} text-2xl`} animate={reduced ? undefined : { y: [0, -4, 0] }}
                    transition={{ duration: t(0.5), repeat: Infinity }}>🍿</motion.span>
            )}
            {flat && c === 'slowclap' && past('land') && (
                <motion.span className={`absolute right-3 ${low} text-2xl`}
                    animate={reduced ? undefined : { scale: [1, 1.35, 1] }}
                    transition={{ duration: t(0.9), repeat: 3, repeatDelay: t(0.3) }}>👏</motion.span>
            )}
        </div>
    );
}
