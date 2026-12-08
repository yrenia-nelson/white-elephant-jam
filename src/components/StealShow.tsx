import { motion } from 'framer-motion';
import type { StealFlair } from '../../shared/stealFlair';
import { STEAL_STAGES, type StealStage, type StealWho } from './stealBeats';
import { BOWL_HIT, BOWL_RELEASE } from './cutsceneBeats';

/**
 * A steal splash's show, like the gags on a bowling alley's screen (stealFlair.ts deals one per steal):
 * STRIKE! with the pins flying, a comic YOINK!, a heist's title card and laser grid, a nature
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

/** A bowling pin, flat. */
const Pin = ({ className }: { className?: string }) => (
    <svg viewBox="0 0 20 52" className={className} aria-hidden>
        <path d="M10 1c3 0 4.5 3 4.5 6.5 0 2.5-1.6 4.3-1.6 6.5 0 3 6.1 8.5 6.1 19 0 9-4 17-9 17s-9-8-9-17c0-10.5 6.1-16 6.1-19 0-2.2-1.6-4-1.6-6.5C4.5 4 6 1 10 1z" fill="#fffdf7" stroke="#1f1813" strokeWidth="1.5" />
        <path d="M6.6 14.5h6.8M6.3 17.5h7.4" stroke="#e23b3b" strokeWidth="2" />
    </svg>
);
/** Where each pin flies (px) and how far it spins (deg), from where the one robbed stands. */
const PINS = [[-110, -90, -320], [-60, -140, 280], [10, -120, -200], [-150, -20, 400], [60, -70, 260], [-30, -40, -380]] as const;

export function StealShow({ flair, past, late, thief, victim, description, speed, reduced }: ShowProps) {
    const s = flair.show;
    const t = (sec: number) => sec / speed;
    const pop = (stage: StealStage) => (reduced || late(stage) ? false : undefined);
    return (
        <div data-testid="steal-show" data-show={s} aria-hidden className="absolute inset-0 pointer-events-none z-20">
            {s === 'strike' && past('snatch') && (
                <>
                    {!reduced && !late('land') && PINS.map(([x, y, r], i) => (
                        <motion.div key={i} className="absolute left-[18%] top-[42%] w-6 h-14"
                            initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
                            animate={{ x, y: [0, y, y + 160], rotate: r, opacity: [1, 1, 0] }}
                            transition={{ duration: t(1.1), times: [0, 0.45, 1], ease: 'easeOut' }}>
                            <Pin className="w-full h-full" />
                        </motion.div>
                    ))}
                    <motion.p data-testid="steal-show-words" className="absolute inset-x-0 top-[30%] text-center font-display font-black text-6xl sm:text-7xl italic text-festive-gold [text-shadow:0_4px_0_#1f1813,0_0_24px_rgba(255,210,63,0.7)] -rotate-6"
                        initial={pop('snatch') ?? { scale: 3, opacity: 0 }}
                        animate={reduced ? { scale: 1, opacity: 1 } : { scale: past('land') ? 0.7 : 1, opacity: past('land') ? 0 : 1, y: past('land') ? -60 : 0 }}
                        transition={{ type: 'spring', stiffness: 420 * speed, damping: 15 }}>
                        STRIKE!
                    </motion.p>
                </>
            )}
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
                    {/* The laser grid the thief ducks through, gone (alarm!) as it's snatched. */}
                    {!reduced && past('creep') && !past('snatch') && [18, 38, 58].map((top, i) => (
                        <motion.div key={top} className="absolute inset-x-6 h-[3px] rounded-full bg-red-500 shadow-[0_0_8px_2px_rgba(239,68,68,0.8)]"
                            style={{ top: `${top}%`, rotate: i % 2 ? '-7deg' : '6deg' }}
                            initial={{ opacity: 0 }} animate={{ opacity: [0.9, 0.5, 0.9] }}
                            transition={{ duration: t(0.4), repeat: Infinity }} />
                    ))}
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
                    {/* Telestrator scribbles: the getaway, and a ring round the loot. */}
                    {!reduced && (
                        <svg viewBox="0 0 400 240" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
                            {past('snatch') && (
                                <motion.path d="M90 170 C 150 60, 250 60, 310 150" fill="none" stroke="#ffd23f" strokeWidth="5" strokeLinecap="round"
                                    initial={late('land') ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: t(0.5) }} />
                            )}
                            {past('snatch') && <motion.path d="M296 132 L312 152 L288 156" fill="none" stroke="#ffd23f" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
                                initial={late('land') ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: t(0.45) }} />}
                            {past('land') && (
                                <motion.ellipse cx="292" cy="58" rx="62" ry="56" fill="none" stroke="#ffd23f" strokeWidth="4"
                                    initial={late('count') ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: t(0.45) }} />
                            )}
                        </svg>
                    )}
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

/** What the onlookers get up to, in the corner of the splash (the table shows them at it too). */
export function StealCrowd({ flair, past, late, speed, reduced }: Pick<ShowProps, 'flair' | 'past' | 'late' | 'speed' | 'reduced'>) {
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
            {c === 'photo' && past('snatch') && <span className={`absolute right-3 ${low} text-2xl`}>📸</span>}
            {c === 'popcorn' && (
                <motion.span className={`absolute left-3 ${low} text-2xl`} animate={reduced ? undefined : { y: [0, -4, 0] }}
                    transition={{ duration: t(0.5), repeat: Infinity }}>🍿</motion.span>
            )}
            {c === 'slowclap' && past('land') && (
                <motion.span className={`absolute right-3 ${low} text-2xl`}
                    animate={reduced ? undefined : { scale: [1, 1.35, 1] }}
                    transition={{ duration: t(0.9), repeat: 3, repeatDelay: t(0.3) }}>👏</motion.span>
            )}
        </div>
    );
}

/** The getaway's trail along the floor as it's carried off: puffs of dust (a sprint), a skid streak. */
export function StealTrail({ flair, past, late, speed, reduced }: Pick<ShowProps, 'flair' | 'past' | 'late' | 'speed' | 'reduced'>) {
    if (reduced || late('land') || !past('snatch') || past('count')) return null;
    const t = (sec: number) => sec / speed;
    if (flair.getaway === 'sprint') return (
        <div data-testid="steal-trail" aria-hidden className="absolute inset-x-0 bottom-0 h-10 pointer-events-none">
            {[22, 36, 50, 64, 78].map((left, i) => (
                <motion.span key={left} className="absolute bottom-1 w-7 h-7 rounded-full bg-[#e9d8b8]" style={{ left: `${left}%` }}
                    initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.4, 1.8], opacity: [0, 0.8, 0] }}
                    transition={{ duration: t(0.5), delay: t(i * 0.1) }} />
            ))}
        </div>
    );
    if (flair.getaway === 'skid') return (
        <motion.div data-testid="steal-trail" aria-hidden className="absolute bottom-1 right-[14%] h-1.5 w-[34%] rounded-full bg-[#3b2a20]/60 origin-left pointer-events-none"
            initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: [0, 0.8, 0.8, 0] }} transition={{ delay: t(0.25), duration: t(0.9) }} />
    );
    return null;
}

/**
 * Bowled at (the `bowl` getaway): the ball rolls from the thief, on the right, along the floor to the one
 * robbed, on the left, striking them on the snatch. `reach`: how far either side of the middle they stand (a CSS length).
 */
export function StealBall({ flair, past, late, speed, reduced, reach }: Pick<ShowProps, 'flair' | 'past' | 'late' | 'speed' | 'reduced'> & { reach: string }) {
    if (flair.getaway !== 'bowl' || reduced || !past('creep') || past('land') || late('snatch')) return null;
    const t = (ms: number) => ms / 1000 / speed;
    return (
        <motion.div data-testid="steal-ball" aria-hidden className="absolute bottom-1 left-1/2 -ml-5 w-10 h-10 rounded-full pointer-events-none z-20 shadow-[0_4px_8px_rgba(0,0,0,0.5)]"
            style={{ background: 'radial-gradient(circle at 35% 30%, #5b6fd6, #1d2a6b 60%, #0a0f26)' }}
            initial={{ x: `calc(${reach} - 1rem)`, opacity: 0, rotate: 0 }}
            animate={{ x: [`calc(${reach} - 1rem)`, `calc(${reach} - 1rem)`, `calc(-1 * ${reach} + 1.5rem)`, `calc(-1 * ${reach} - 4rem)`], opacity: [0, 1, 1, 0], rotate: [0, 0, -720, -900] }}
            transition={{ duration: t(STEAL_STAGES.land - STEAL_STAGES.creep), times: [0, (BOWL_RELEASE - STEAL_STAGES.creep) / (STEAL_STAGES.land - STEAL_STAGES.creep), (BOWL_HIT - STEAL_STAGES.creep) / (STEAL_STAGES.land - STEAL_STAGES.creep), 1], ease: ['linear', 'easeIn', 'easeOut'] }}>
            <span className="absolute left-[30%] top-[22%] w-1.5 h-1.5 rounded-full bg-[#0a0f26]" />
            <span className="absolute left-[52%] top-[18%] w-1.5 h-1.5 rounded-full bg-[#0a0f26]" />
            <span className="absolute left-[42%] top-[40%] w-1.5 h-1.5 rounded-full bg-[#0a0f26]" />
        </motion.div>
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
