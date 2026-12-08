import { motion } from 'framer-motion';
import type { StealFlair } from '../../shared/stealFlair';
import { type StealStage, type StealWho } from './stealBeats';

/**
 * A steal splash's show, like the gags on a bowling alley's screen (stealFlair.ts deals one per steal):
 * a comic YOINK!, a heist's title card, a nature
 * documentary's captions, a sports replay's scribbles, a news ticker, a wanted poster. All of it sits
 * over the figures (never over the banner, which says who took what from whom), runs off the splash's
 * beats, and starts settled when the splash starts part way in (a seek in the film). Reduced motion: the
 * words only, still.
 */
export type ShowProps = {
    flair: StealFlair;
    /** The splash has reached this beat. */
    past: (s: StealStage) => boolean;
    /** It started after this beat's own moment was over (show it as it ends up, not arriving). */
    late: (s: StealStage) => boolean;
    thief: StealWho;
    victim: StealWho;
    description: string;
    speed: number;
    reduced: boolean;
};

const name = (w: StealWho) => (w.isMe ? 'You' : w.name);
/** "A yodeling pickle" → "PICKLE": the heist's name. */
export function heistName(description: string): string {
    const words = description.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').trim().split(/\s+/).filter(w => !/^(a|an|the|some|my|our|of|and|with)$/i.test(w));
    const word = words.at(-1) ?? 'GIFT';
    return `THE ${word.slice(0, 16).toUpperCase()} JOB`;
}

export function StealShow({ flair, past, late, thief, victim, description, speed, reduced }: ShowProps) {
    const s = flair.show;
    const t = (sec: number) => sec / speed;
    const pop = (stage: StealStage) => (reduced || late(stage) ? false : undefined);
    return (
        <div data-testid="steal-show" data-show={s} aria-hidden className="absolute inset-0 pointer-events-none z-20">
            {s === 'yoink' && past('snatch') && (
                <motion.div className="absolute left-1/2 top-[22%] -translate-x-1/2"
                    initial={pop('snatch') ?? { scale: 0.2, rotate: -25, opacity: 0 }}
                    animate={{ scale: 1, rotate: -8, opacity: past('count') && !reduced ? 0 : 1 }}
                    transition={{ type: 'spring', stiffness: 500 * speed, damping: 12 }}>
                    <svg viewBox="0 0 200 120" className="w-52 h-32 drop-shadow-xl">
                        <polygon points="100,2 118,30 156,10 146,44 196,48 156,68 184,104 138,90 124,118 100,92 76,118 62,90 16,104 44,68 4,48 54,44 44,10 82,30" fill="#ffd23f" stroke="#1f1813" strokeWidth="5" strokeLinejoin="round" />
                    </svg>
                    <p data-testid="steal-show-words" className="absolute inset-0 flex items-center justify-center font-display font-black text-4xl italic text-[#e23b3b] [text-shadow:0_2px_0_#1f1813]">YOINK!</p>
                </motion.div>
            )}
            {s === 'heist' && (
                <>
                    {(!past('snatch') || reduced) && (
                        <motion.div data-testid="steal-show-words" className="absolute inset-x-0 top-[38%] flex flex-col items-center"
                            initial={pop('present') ?? { opacity: 0, letterSpacing: '0.6em' }}
                            animate={{ opacity: 1, letterSpacing: '0.25em' }}
                            transition={{ duration: t(0.5) }}>
                            <span className="text-white/80 text-xs font-bold tracking-[0.4em]">TONIGHT</span>
                            <span className="px-3 py-1 bg-black/70 text-white font-display font-black text-2xl sm:text-3xl tracking-[0.25em]">{heistName(description)}</span>
                        </motion.div>
                    )}
                </>
            )}
            {s === 'nature' && (
                <div className="absolute inset-x-4 bottom-1 flex justify-center">
                    <motion.p key={past('land') ? 'l' : past('snatch') ? 's' : 'c'} data-testid="steal-show-words"
                        className="px-3 py-1 rounded bg-black/55 text-white font-serif italic text-base sm:text-lg text-center"
                        initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: t(0.4) }}>
                        {past('land') || reduced
                            ? `${victim.isMe ? 'You' : `The ${victim.name}`} will never be the same.`
                            : past('snatch') ? '…then strikes.'
                            : `Observe ${thief.isMe ? 'yourself' : `the ${thief.name}`} in the wild. It waits…`}
                    </motion.p>
                </div>
            )}
            {s === 'replay' && (
                <>
                    <p data-testid="steal-show-words" className="absolute left-2 top-1 flex items-center gap-1.5 px-2 py-0.5 rounded bg-black/60 text-white text-sm font-black tracking-widest">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500 motion-safe:animate-pulse" /> REPLAY
                    </p>
                </>
            )}
            {s === 'wanted' && (past('land') || reduced) && (
                <motion.div data-testid="steal-show-words" className="absolute left-2 top-1 w-28 px-2 py-1.5 bg-[#f3e2b3] text-[#3b2a20] text-center shadow-xl border-2 border-[#3b2a20] -rotate-6 font-serif"
                    initial={pop('land') ?? { y: -160, rotate: -30, opacity: 0 }}
                    animate={{ y: 0, rotate: -6, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 260 * speed, damping: 14, delay: t(0.5) }}>
                    <p className="font-black text-lg leading-none tracking-wider">WANTED</p>
                    <p className="text-[10px] leading-tight mt-0.5">for gift theft</p>
                    <p className="font-black text-sm leading-tight truncate mt-0.5">{name(thief)}</p>
                    <p className="text-[10px] leading-tight mt-0.5">Reward: one gift</p>
                </motion.div>
            )}
        </div>
    );
}

/** What the onlookers get up to: phones flash over the splash; with no onlookers in the cutscene, a sign of it in the corner. */
export function StealCrowd({ flair, past, late, speed, reduced, flat }: Pick<ShowProps, 'flair' | 'past' | 'late' | 'speed' | 'reduced'> & {
    /** No onlookers in the cutscene (flat figures, or nobody else there): a sign of them in the corner instead. */
    flat: boolean;
}) {
    const c = flair.crowd;
    if (c === 'gasp') return null;
    const t = (sec: number) => sec / speed;
    // (Clear of the news ticker, when there's one along the bottom.)
    const low = flair.show === 'news' ? 'bottom-10' : 'bottom-2';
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

/** The news show's ticker: a BREAKING strip along the bottom of the splash's card (under Skip, clear of the figures and the banner). */
export function StealTicker({ flair, thief, victim, description, speed, reduced }: Pick<ShowProps, 'flair' | 'thief' | 'victim' | 'description' | 'speed' | 'reduced'>) {
    if (flair.show !== 'news') return null;
    return (
        <div aria-hidden className="absolute inset-x-0 bottom-0 flex items-stretch h-8 overflow-hidden rounded-b-[1.75rem] bg-[#0b1c3f]/90 text-white text-sm font-bold pointer-events-none">
            <span data-testid="steal-show-words" className="shrink-0 flex items-center pl-6 pr-2 bg-red-600 font-black tracking-widest">BREAKING</span>
            <div className="relative flex-1 overflow-hidden">
                <motion.p className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap"
                    initial={{ x: reduced ? '2%' : '40%' }} animate={reduced ? { x: '2%' } : { x: '-110%' }}
                    transition={reduced ? { duration: 0 } : { duration: 6 / speed, ease: 'linear' }}>
                    {`${description} stolen from ${name(victim)} in broad daylight  •  Suspect: ${name(thief)}  •  Witnesses "shocked"  •`}
                </motion.p>
            </div>
        </div>
    );
}
