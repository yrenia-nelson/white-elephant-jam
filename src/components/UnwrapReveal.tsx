import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion, type Variant, type Variants } from 'framer-motion';
import type { Gift } from '../../shared/protocol';
import { WrappedGiftArt } from './GiftArt';
import { REVEAL_STAGES, REVEAL_TOTAL_MS, SIZE_SCALE, giftEmoji, type GiftLook } from './giftLook';
import { ConfettiBurst } from './fx';
import { ProductPhoto } from './ProductLink';
import { photoSrc } from '../../shared/product';
import { displayGiftText } from '../../shared/text';
import * as sfx from '../audio/sfx';
import { unwrapSoundGift, unwrapSoundPlan } from '../audio/unwrapSounds';
import { faster, fasterTransition } from './revealSpeed';

type Stage = 'present' | 'untie' | 'paper' | 'lid' | 'open';
const ORDER: Stage[] = ['present', 'untie', 'paper', 'lid', 'open'];
const at = (s: Stage) => (s === 'present' ? 0 : REVEAL_STAGES[s]);

// Stable variants (not inline objects): the board re-renders often, and a fresh keyframe array would restart a move.
const BOB: Variant = { y: [0, -4, 0], transition: { duration: 2.2, repeat: Infinity, ease: 'easeInOut' } };
const RIBBON: Variants = {
    on: BOB,
    off: { y: [0, 5, -95], x: [0, 0, 36], rotate: [0, -4, 24], scale: [1, 1.04, 0.9], opacity: [1, 1, 0], transition: { duration: 0.95, times: [0, 0.3, 1], ease: 'easeInOut' } },
};
// The tear opens from the top first (a gap along the ragged edge), then each half peels off and drops.
const paperOff = (dir: number): Variants['off'] => ({
    x: [0, 3 * dir, 10 * dir, 95 * dir], y: [0, 0, 3, 90], rotate: [0, 4 * dir, 11 * dir, 62 * dir], opacity: [1, 1, 1, 0],
    transition: { duration: 1.05, times: [0, 0.28, 0.42, 1], ease: ['easeOut', 'easeOut', 'easeIn'] },
});
/** A ragged line down the middle, for the two halves of the paper to tear along. */
const SEAM = [50, 47, 53, 48, 54, 46, 52, 49, 55, 47, 51, 48, 53, 50];
const seam = SEAM.map((x, i) => `${x}% ${(i / (SEAM.length - 1)) * 100}%`);
const TEAR_LEFT = `polygon(0 0, ${seam.join(', ')}, 0 100%)`;
const TEAR_RIGHT = `polygon(${seam.join(', ')}, 100% 100%, 100% 0)`;
const PAPER_LEFT: Variants = { on: BOB, off: paperOff(-1) };
const PAPER_RIGHT: Variants = { on: BOB, off: paperOff(1) };
// The box is gone in the flash: what's inside has the stage to itself.
const BOX: Variants = { on: { opacity: 1, y: 0 }, off: { opacity: 0, y: 10, transition: { duration: 0.28, ease: 'easeOut' } } };
const LID: Variants = {
    rest: { y: 0, rotate: 0 },
    // Something inside pushes, harder each time.
    strain: {
        y: [0, -3, 0, -5, 0, -8, -1, -12, -10, -12.5, -10.5, -13], rotate: [0, -2, 0, 3, 0, -4, 0, 4, 2.5, 4.5, 2, 4],
        transition: { duration: (REVEAL_STAGES.open - REVEAL_STAGES.lid) / 1000, times: [0, 0.1, 0.18, 0.3, 0.38, 0.52, 0.6, 0.74, 0.8, 0.86, 0.93, 1] },
    },
    off: { y: -150, x: 40, rotate: 55, opacity: 0, transition: { duration: 0.7, ease: [0.1, 0.8, 0.3, 1] } },
};
/** The stage: it creeps closer while the lid strains, and jolts when it opens. */
const STAGE: Variants = {
    still: { scale: 1, x: 0 },
    strain: { scale: 1.07, transition: { duration: (REVEAL_STAGES.open - REVEAL_STAGES.lid) / 1000, ease: 'easeIn' } },
    open: { scale: 1, x: [0, -7, 6, -4, 2, 0], transition: { duration: 0.4, ease: 'easeOut' } },
};
/** What's inside: it shoots up spinning, lands with a squash, and settles. */
const ITEM: Variants = {
    hidden: { y: 20, scaleX: 0.2, scaleY: 0.2, rotateY: 0, opacity: 0 },
    shown: {
        y: [20, -80, -14, -22, -14], scaleX: [0.2, 1.1, 1.18, 0.96, 1], scaleY: [0.2, 1.1, 0.84, 1.05, 1],
        rotateY: [0, 720, 720, 720, 720], opacity: [0, 1, 1, 1, 1],
        transition: { duration: 1.35, times: [0, 0.5, 0.7, 0.85, 1], ease: ['easeOut', 'easeIn', 'easeOut', 'easeInOut'] },
    },
};
const FLOAT: Variant = { y: [0, -7, 0], transition: { duration: 2.4, repeat: Infinity, ease: 'easeInOut', delay: 1.4 } };
const GLOW: Variants = {
    rest: { opacity: 0 },
    strain: { opacity: [0, 0.6, 0.3, 0.9, 1], transition: { duration: (REVEAL_STAGES.open - REVEAL_STAGES.lid) / 1000 } },
    off: { opacity: 1 },
};

/**
 * The unwrapping moment everyone watches, taken slowly, like a small ceremony: the gift rises into a
 * spotlight, the ribbon comes off, the paper parts, the box inside strains at its lid, and then it
 * opens in a burst of light. Picture and sound run off the same stage times (REVEAL_STAGES). It clears
 * itself afterwards, or on Skip, and clicks pass through it, so it never holds up the next turn.
 */
export const UnwrapReveal = ({ gift, look, ownerName, isMine, giverLine = null, onDone, contained = false, speed = 1, sound = true, startAtMs = 0, art = true, holdForRip = false, ripDoneAt = null, holdForBow = false, bowOffAt = null, holdAt, holdForLid = false, lidOffAt = null }: {
    gift: Gift;
    look: GiftLook;
    ownerName: string;
    isMine: boolean;
    /** "From Priya" (or "You brought this one!"), shown after the item when the host names givers on opening. */
    giverLine?: string | null;
    onDone: () => void;
    /** Fill the nearest positioned parent instead of the window (the how-to-play film plays it in its frame). */
    contained?: boolean;
    /** Faster (2: twice as fast): the stages, and every move in them. The film plays it sped up. */
    speed?: number;
    /** false: no sound (the film has its own narrator and music). */
    sound?: boolean;
    /** Where to start, in ms of this (sped up) reveal: it jumps to the stage playing then (for a seek). */
    startAtMs?: number;
    /** false: leave out the flat gift art (the 3D unwrap prototype draws the gift over this instead). */
    art?: boolean;
    /**
     * You're ripping the paper off yourself (the 3D unwrap, unwrap3d/rip.ts): it holds at the paper
     * beat (and so does its sound) until `ripDoneAt` (performance.now() when the paper was all off),
     * then goes on from the lid. The paper's own sounds are the ripper's to play, as they tear.
     */
    /** Held from here (ms), not the paper beat: a gift bag or sack held as it's about to be turned over. */
    holdAt?: number;
    /** And the lid, off by hand: once the paper's off, held at the lid's beat (its sounds too) until `lidOffAt`. */
    holdForLid?: boolean;
    lidOffAt?: number | null;
    holdForRip?: boolean;
    ripDoneAt?: number | null;
    /**
     * And the bow first: it holds at the untie beat too (and its sounds), until `bowOffAt`
     * (performance.now() when the bow came off), then the ribbon comes off as usual up to the paper.
     */
    holdForBow?: boolean;
    bowOffAt?: number | null;
}) => {
    const reduced = !!useReducedMotion();
    const [timed, setStage] = useState<Stage>(() => {
        let s: Stage = 'present';
        for (const x of ORDER) if (at(x) / speed <= startAtMs) s = x;
        return s;
    });
    const v = <T,>(x: T) => faster(x, speed);
    const tr = <T,>(x: T) => fasterTransition(x, speed);
    // Reduced motion: no stages, straight to what's inside.
    const stage: Stage = reduced ? 'open' : timed;
    // Who opened it, as of the start: a steal mid-reveal doesn't rename the moment.
    const [who] = useState({ ownerName, isMine, giverLine });
    const { paper } = look;
    // The plain box inside is about the size of the wrapped gift.
    const boxScale = 0.8 * SIZE_SCALE[gift.wrap?.size ?? 'shoebox'];

    // What it sounds like: the 3D unwrap's wrapping (a bag tips out, a sack's staple pings...), or the
    // flat reveal's paper and kraft box, whatever the shape (that's what it draws).
    const soundPlan = useMemo(
        () => unwrapSoundPlan(art || reduced ? null : unwrapSoundGift(gift.wrap, look.sack.closure), reduced),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
        [gift.id, art, reduced],
    );

    // Held for ripping: only what comes before the paper, until it's off (below).
    const hold = holdForRip && !reduced;
    const holdBow = hold && holdForBow;
    const holdLid = hold && holdForLid;
    // Held up to here at first: the bow's beat, or the paper's.
    const heldTo = holdBow ? REVEAL_STAGES.untie : holdAt ?? REVEAL_STAGES.paper;
    useEffect(() => {
        const timers: number[] = [];
        const plan = hold ? soundPlan.filter(c => c.at * 1000 < heldTo) : soundPlan;
        const stop = !sound || startAtMs > 0 ? () => undefined : sfx.unwrapCeremony(plan, speed);
        const after = (ms: number) => Math.max(0, ms / speed - startAtMs);
        if (!reduced) for (const s of ORDER.slice(1)) if (at(s) / speed > startAtMs && !(hold && at(s) > heldTo) && !(holdBow && at(s) >= heldTo)) timers.push(window.setTimeout(() => setStage(s), after(at(s))));
        if (!hold) timers.push(window.setTimeout(onDone, after(reduced ? 2400 : REVEAL_TOTAL_MS)));
        return () => {
            timers.forEach(t => window.clearTimeout(t));
            stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
    }, [gift.id, reduced, onDone, sound, speed]);

    // The bow's off: the ribbon (and its sounds) as usual, up to the paper.
    useEffect(() => {
        if (!holdBow || bowOffAt === null) return;
        const { untie, paper } = REVEAL_STAGES;
        const plan = soundPlan.filter(c => c.at * 1000 >= untie && c.at * 1000 < paper).map(c => ({ ...c, at: c.at - untie / 1000 }));
        const stop = sound ? sfx.unwrapCeremony(plan, speed) : () => undefined;
        const since = performance.now() - bowOffAt;
        const after = (ms: number) => Math.max(0, (ms - untie) / speed - since);
        const timers = [window.setTimeout(() => setStage('untie'), after(untie)), window.setTimeout(() => setStage('paper'), after(paper))];
        return () => { timers.forEach(t => window.clearTimeout(t)); stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the bow's off
    }, [bowOffAt]);

    // The paper's all off: on from the lid (its strain, what's inside, the fanfare), as usual.
    useEffect(() => {
        if (!hold || ripDoneAt === null) return;
        const lid = REVEAL_STAGES.lid;
        // From where it is now (the lid's beat was a moment ago, for a bag that's just spilled).
        const since = performance.now() - ripDoneAt;
        const from = lid + Math.max(0, since * speed - 20);
        // (Held at the lid: only what comes before it flies; the rest once it's off, below.)
        const until = holdLid ? REVEAL_STAGES.open : Infinity;
        const plan = soundPlan.filter(c => c.at * 1000 >= from && c.at * 1000 < until).map(c => ({ ...c, at: c.at - from / 1000 }));
        const stop = sound ? sfx.unwrapCeremony(plan, speed) : () => undefined;
        const after = (ms: number) => Math.max(0, (ms - lid) / speed - since);
        const timers = [window.setTimeout(() => setStage('lid'), after(lid))];
        if (!holdLid) timers.push(window.setTimeout(() => setStage('open'), after(REVEAL_STAGES.open)), window.setTimeout(onDone, after(REVEAL_TOTAL_MS)));
        return () => { timers.forEach(t => window.clearTimeout(t)); stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the paper's off
    }, [ripDoneAt]);

    // The lid's off: what's inside, the fanfare, and done.
    useEffect(() => {
        if (!holdLid || lidOffAt === null) return;
        const open = REVEAL_STAGES.open;
        const since = performance.now() - lidOffAt;
        const from = open + Math.max(0, since * speed - 20);
        const plan = soundPlan.filter(c => c.at * 1000 >= from).map(c => ({ ...c, at: c.at - from / 1000 }));
        const stop = sound ? sfx.unwrapCeremony(plan, speed) : () => undefined;
        const after = (ms: number) => Math.max(0, (ms - open) / speed - since);
        const timers = [window.setTimeout(() => setStage('open'), after(open)), window.setTimeout(onDone, after(REVEAL_TOTAL_MS))];
        return () => { timers.forEach(t => window.clearTimeout(t)); stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the lid's off
    }, [lidOffAt]);

    // Fetch the shop's photo while the paper comes off, so it's there the moment the lid flies.
    useEffect(() => {
        if (gift.photo) new Image().src = photoSrc(gift.photo);
    }, [gift.photo]);

    const past = (s: Stage) => ORDER.indexOf(stage) >= ORDER.indexOf(s);
    const opened = stage === 'open';
    const announced = opened
        ? `${who.isMine ? "You got" : `${who.ownerName} got`} ${displayGiftText(gift.description)}${who.giverLine ? `. ${who.giverLine}` : ""}.`
        : who.isMine ? "You are opening a gift." : `${who.ownerName} is opening a gift.`;

    const skipRef = useRef<HTMLButtonElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    // While you rip it, "Open it for me" stands in for Skip (hidden, so it can't hold focus).
    const skipHidden = hold && (ripDoneAt === null || (holdLid && lidOffAt === null));
    // Keyboard users: the Unwrap/Steal button they pressed is gone, so focus would fall to <body>.
    // Put it on Skip (without scrolling), or on the reveal itself while Skip's hidden (till "Open it
    // for me" takes it), and hand it back to the table when the reveal ends.
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        const skip = skipRef.current, root = rootRef.current;
        skip?.focus({ preventScroll: true });
        if (document.activeElement !== skip) root?.focus({ preventScroll: true });
        return () => {
            // (Only if it's still here, or nowhere: someone who's gone on to type in the chat keeps their place.)
            const now = document.activeElement;
            if (now && now !== document.body && now !== skip && now !== root) return;
            const back = before?.isConnected ? before : document.querySelector<HTMLElement>('[data-testid="table-view"] button');
            back?.focus({ preventScroll: true });
        };
    }, []);
    // Skip's back (the paper's off, and "Open it for me" with it): focus left with nowhere to be goes to it.
    useEffect(() => {
        if (skipHidden) return;
        const now = document.activeElement;
        if (!now || now === document.body || now === rootRef.current) skipRef.current?.focus({ preventScroll: true });
    }, [skipHidden]);

    return (
        <motion.div
            ref={rootRef}
            tabIndex={-1}
            data-testid="unwrap-reveal"
            data-stage={stage}
            data-sound-plan={soundPlan.map(c => c.cue).join(' ')}
            // Clicks pass through: the reveal is a show, never a wall in front of the next turn.
            // Until it opens, the blur keeps the table (where the gift is already open) from spoiling it. A
            // bright grape frost (the steal's pop-up colours), not a dark one: the room stays lit.
            className={`pointer-events-none outline-none ${contained ? 'absolute' : 'fixed'} inset-0 z-[90] flex items-center justify-center p-6 transition-[backdrop-filter,background-color] duration-700 ${opened ? 'bg-[#4a22b8]/40 backdrop-blur-[3px]' : 'bg-[#4a22b8]/55 backdrop-blur-md'}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.4 } }}
            transition={tr({ duration: 0.6 })}
        >
            <p className="sr-only" role="status">{announced}</p>
            {/* The flash as it opens. */}
            {opened && !reduced && (
                <motion.div aria-hidden className="absolute inset-0 bg-paper" initial={{ opacity: 0.85 }} animate={{ opacity: 0 }} transition={tr({ duration: 0.5, ease: 'easeOut' })} />
            )}
            <div className="relative flex flex-col items-center text-center">
                <p className="text-white/90 font-bold text-base uppercase tracking-[0.2em] min-h-6 max-w-xs [overflow-wrap:anywhere]">
                    {opened ? '' : who.isMine ? 'You are opening a gift' : `${who.ownerName} is opening a gift`}
                </p>
                <motion.div data-testid="unwrap-reveal-spot" className="relative w-72 h-72 max-h-[40svh] max-w-[40svh] flex items-center justify-center" variants={v(STAGE)} initial="still" animate={opened ? 'open' : stage === 'lid' ? 'strain' : 'still'}>
                    {/* The spotlight from above. */}
                    <motion.div
                        aria-hidden
                        className="absolute -top-40 left-1/2 -translate-x-1/2 w-72 h-[26rem] pointer-events-none"
                        // Brightest at its foot, so it fades out there too: no hard edge where the cone stops.
                        style={{
                            background: 'radial-gradient(ellipse 50% 60% at 50% 100%, rgba(255,244,214,0.38), rgba(255,244,214,0) 70%)', clipPath: 'polygon(38% 0, 62% 0, 100% 100%, 0 100%)',
                            maskImage: 'linear-gradient(to bottom, black 55%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to bottom, black 55%, transparent 100%)',
                        }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: opened ? 0.5 : 1 }}
                        transition={tr({ duration: 1 })}
                    />
                    {/* A pool of light on the floor. */}
                    <motion.div
                        aria-hidden
                        className="absolute bottom-2 left-1/2 -translate-x-1/2 w-56 h-10 rounded-[50%] bg-[#fffbeb]/25 blur-md"
                        initial={{ opacity: 0, scaleX: 0.4 }}
                        animate={{ opacity: 1, scaleX: 1 }}
                        transition={tr({ duration: 1 })}
                    />
                    {/* Light rays once it opens, slowly turning. */}
                    {opened && !reduced && (
                        <motion.div
                            aria-hidden
                            className="absolute -inset-24 rounded-full pointer-events-none"
                            style={{
                                background: `repeating-conic-gradient(from 0deg, ${paper.ribbon}55 0deg 7deg, transparent 7deg 22deg)`,
                                maskImage: 'radial-gradient(circle, black 18%, transparent 68%)',
                                WebkitMaskImage: 'radial-gradient(circle, black 18%, transparent 68%)',
                            }}
                            initial={{ opacity: 0, scale: 0.3, rotate: 0 }}
                            animate={{ opacity: [0, 1, 0.75], scale: [0.3, 1.15, 1], rotate: 40 }}
                            transition={tr({ duration: 3.5, ease: 'easeOut', times: [0, 0.2, 1] })}
                        />
                    )}
                    {opened && !reduced && (
                        <motion.div
                            aria-hidden
                            className="absolute inset-16 rounded-full border-[6px] border-white/80"
                            initial={{ scale: 0.3, opacity: 1 }}
                            animate={{ scale: 2.6, opacity: 0 }}
                            transition={tr({ duration: 0.75, ease: 'easeOut' })}
                        />
                    )}
                    {opened && (
                        <motion.div
                            aria-hidden
                            className="absolute inset-6 rounded-full blur-2xl"
                            style={{ background: paper.ribbon }}
                            initial={{ opacity: 0, scale: 0.4 }}
                            animate={{ opacity: [0.95, 0.4], scale: [0.5, 1.5] }}
                            transition={tr({ duration: 1.2 })}
                        />
                    )}

                    {!reduced && art && (
                        <motion.div
                            className="relative w-64 h-64"
                            initial={{ y: 90, opacity: 0, scale: 0.85 }}
                            animate={{ y: 0, opacity: 1, scale: 1 }}
                            transition={tr({ duration: 1, ease: [0.2, 0.8, 0.3, 1] })}
                        >
                            {/* The plain box under the paper: it strains at its lid, then the lid comes off. */}
                            {past('paper') && (
                                <motion.div className="absolute inset-0" style={{ scale: boxScale, transformOrigin: '50% 88%' }} variants={v(BOX)} initial="on" animate={opened ? 'off' : 'on'}>
                                    <KraftBox stage={stage} glow={paper.ribbon} speed={speed} />
                                </motion.div>
                            )}
                            {/* The paper, in two halves that part and fall away. */}
                            {!opened && (['left', 'right'] as const).map(side => (
                                <motion.div
                                    key={side}
                                    className="absolute inset-0"
                                    style={{ clipPath: side === 'left' ? TEAR_LEFT : TEAR_RIGHT, transformOrigin: side === 'left' ? '42% 92%' : '58% 92%' }}
                                    variants={v(side === 'left' ? PAPER_LEFT : PAPER_RIGHT)}
                                    animate={past('paper') ? 'off' : 'on'}
                                >
                                    <WrappedGiftArt look={look} wrap={gift.wrap} layer="paper" className="w-full h-full" />
                                </motion.div>
                            ))}
                            {stage === 'paper' && <Scraps colors={[paper.bg, paper.fg, paper.bg]} speed={speed} />}
                            {/* The ribbon: it loosens, lifts, and drifts off. */}
                            {!past('paper') && (
                                <motion.div className="absolute inset-0" variants={v(RIBBON)} animate={past('untie') ? 'off' : 'on'}>
                                    <WrappedGiftArt look={look} wrap={gift.wrap} layer="ribbon" className="w-full h-full" />
                                </motion.div>
                            )}
                        </motion.div>
                    )}

                    {opened && (
                        <motion.div className="absolute" style={{ perspective: 600 }} animate={reduced ? undefined : v(FLOAT)}>
                            <motion.div
                                key="inside"
                                data-testid="unwrap-reveal-emoji"
                                aria-hidden
                                className="text-[7.5rem] leading-none select-none drop-shadow-xl"
                                variants={reduced ? undefined : v(ITEM)}
                                initial={reduced ? { opacity: 0 } : 'hidden'}
                                animate={reduced ? { opacity: 1 } : 'shown'}
                            >
                                {gift.photo
                                    ? <span className="block w-44 h-44 sm:w-52 sm:h-52 rounded-3xl bg-white p-3 shadow-2xl">
                                        <ProductPhoto photo={gift.photo} alt="" className="w-full h-full object-contain"
                                            fallback={<span className="flex w-full h-full items-center justify-center">{giftEmoji(gift)}</span>} />
                                    </span>
                                    : giftEmoji(gift)}
                            </motion.div>
                        </motion.div>
                    )}
                    {opened && <ConfettiBurst burstKey={`reveal-${gift.id}`} count={40} spread={280} />}
                    {opened && !reduced && <Sparkles speed={speed} />}
                </motion.div>
                <motion.p
                    className="mt-1 text-white font-bold text-lg min-h-7 max-w-md [overflow-wrap:anywhere] [text-shadow:0_1px_3px_rgb(30_10_80/0.85)]"
                    animate={{ opacity: opened ? 1 : 0 }}
                    transition={tr({ delay: opened ? 0.3 : 0, duration: 0.5 })}
                >
                    {who.isMine ? 'You got…' : `${who.ownerName} got…`}
                </motion.p>
                <motion.p
                    data-testid="unwrap-reveal-description"
                    className="mt-1 max-w-md font-display font-black text-3xl sm:text-4xl text-white drop-shadow-lg break-words [overflow-wrap:anywhere]"
                    initial={{ opacity: 0, y: 10 }}
                    animate={opened ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
                    transition={tr({ duration: 0.7, delay: opened ? 0.6 : 0, ease: 'easeOut' })}
                >
                    {opened ? displayGiftText(gift.description) : ' '}
                </motion.p>
                {who.giverLine && (
                    <motion.p
                        data-testid="unwrap-reveal-giver"
                        className="mt-2 max-w-md rounded-full bg-ink/70 px-3 text-festive-gold font-bold text-lg [overflow-wrap:anywhere]"
                        initial={{ opacity: 0, y: 6 }}
                        animate={opened ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                        transition={tr({ duration: 0.5, delay: opened ? 1.3 : 0, ease: 'easeOut' })}
                    >
                        {opened ? who.giverLine : ' '}
                    </motion.p>
                )}
                <button
                    ref={skipRef}
                    type="button"
                    data-testid="unwrap-reveal-skip"
                    onClick={onDone}
                    // While you rip it, "Open it for me" stands in for it.
                    className={`pointer-events-auto mt-6 [@media(max-height:480px)]:mt-2 text-base font-bold text-white hover:text-white px-3 py-1 rounded-full border border-white/70 ${skipHidden ? 'invisible' : ''}`}
                >
                    Skip
                </button>
            </div>
        </motion.div>
    );
};

/** Isometric point, the same projection as the wrapped art (viewBox 0..100). */
const P = (x: number, y: number, z: number) => `${(50 + (x - y) * 0.866).toFixed(1)},${(64 + (x + y) / 2 - z).toFixed(1)}`;
const quad = (pts: Array<[number, number, number]>) => pts.map(p => P(...p)).join(' ');
const H = 24, Z = 28, L = 25.5, LZ = 7;

/** The plain cardboard box that was under the paper, with a lid that can lift. */
const KraftBox = ({ stage, glow, speed }: { stage: Stage; glow: string; speed: number }) => {
    const v = <T,>(x: T) => faster(x, speed);
    const lid = stage === 'open' ? 'off' : stage === 'lid' ? 'strain' : 'rest';
    return (
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible drop-shadow-md" aria-hidden data-testid="reveal-box">
            <polygon points={quad([[H + 2, H + 2, 0], [-(H + 2), H + 2, 0], [-(H + 2), -(H + 2), 0], [H + 2, -(H + 2), 0]])} fill="black" opacity="0.15" />
            {/* the two faces we can see */}
            <polygon points={quad([[H, -H, 0], [H, H, 0], [H, H, Z], [H, -H, Z]])} fill="#b8864f" />
            <polygon points={quad([[-H, H, 0], [H, H, 0], [H, H, Z], [-H, H, Z]])} fill="#cf9d63" />
            <polygon points={quad([[H, -H, 0], [H, H, 0], [H, H, Z], [H, -H, Z]])} fill="none" stroke="#5b3a1c" strokeOpacity="0.35" strokeWidth="0.7" strokeLinejoin="round" />
            <polygon points={quad([[-H, H, 0], [H, H, 0], [H, H, Z], [-H, H, Z]])} fill="none" stroke="#5b3a1c" strokeOpacity="0.35" strokeWidth="0.7" strokeLinejoin="round" />
            {/* light from inside, seen when the lid lifts */}
            <motion.polygon
                points={quad([[-H, -H, Z], [H, -H, Z], [H, H, Z], [-H, H, Z]])}
                fill="#fff6d8"
                style={{ filter: `drop-shadow(0 0 6px ${glow})` }}
                variants={v(GLOW)}
                initial="rest"
                animate={lid}
            />
            <motion.g style={{ transformBox: 'fill-box', transformOrigin: '50% 50%' }} variants={v(LID)} initial="rest" animate={lid}>
                <polygon points={quad([[L, -L, Z - 2], [L, L, Z - 2], [L, L, Z - 2 + LZ], [L, -L, Z - 2 + LZ]])} fill="#c08d55" />
                <polygon points={quad([[-L, L, Z - 2], [L, L, Z - 2], [L, L, Z - 2 + LZ], [-L, L, Z - 2 + LZ]])} fill="#d8a96f" />
                <polygon points={quad([[-L, -L, Z - 2 + LZ], [L, -L, Z - 2 + LZ], [L, L, Z - 2 + LZ], [-L, L, Z - 2 + LZ]])} fill="#e3b77e" />
                <polygon points={quad([[-L, -L, Z - 2 + LZ], [L, -L, Z - 2 + LZ], [L, L, Z - 2 + LZ], [-L, L, Z - 2 + LZ]])} fill="none" stroke="#5b3a1c" strokeOpacity="0.35" strokeWidth="0.7" strokeLinejoin="round" />
                <polyline points={`${P(L, -L, Z - 2)} ${P(L, L, Z - 2)} ${P(-L, L, Z - 2)}`} fill="none" stroke="#5b3a1c" strokeOpacity="0.4" strokeWidth="0.7" />
            </motion.g>
        </svg>
    );
};

/** Bits of paper that fly off where it tears. */
const Scraps = ({ colors, speed }: { colors: string[]; speed: number }) => (
    <div aria-hidden className="pointer-events-none absolute inset-0">
        {Array.from({ length: 12 }, (_, i) => {
            const dir = i % 2 ? 1 : -1, k = ((i * 37) % 11) / 10;
            return (
                <motion.span
                    key={i}
                    className="absolute left-1/2 rounded-[2px]"
                    style={{ top: `${32 + ((i * 23) % 40)}%`, width: 7 + k * 6, height: 4 + k * 4, background: colors[i % colors.length], boxShadow: '0 0 0 1px rgba(0,0,0,0.12)' }}
                    initial={{ x: 0, y: 0, rotate: 0, opacity: 0 }}
                    animate={{ x: dir * (30 + k * 70), y: [0, -30 - k * 40, 110], rotate: dir * (200 + k * 300), opacity: [0, 1, 1, 0] }}
                    transition={fasterTransition({ duration: 1.1, delay: 0.15 + (i % 4) * 0.04, ease: 'easeOut', times: [0, 0.35, 1] }, speed)}
                />
            );
        })}
    </div>
);

/** Little stars that keep twinkling around what's inside. */
const Sparkles = ({ speed }: { speed: number }) => (
    <div aria-hidden className="pointer-events-none absolute inset-0">
        {[[18, 22], [80, 18], [12, 62], [86, 58], [30, 8], [70, 74]].map(([x, y], i) => (
            <motion.span
                key={i}
                className="absolute text-amber-100 drop-shadow-[0_0_6px_rgba(255,236,170,0.9)]"
                style={{ left: `${x}%`, top: `${y}%`, fontSize: 14 + (i % 3) * 6 }}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: [0, 1, 0], opacity: [0, 1, 0], rotate: [0, 90] }}
                transition={fasterTransition({ duration: 1.1, repeat: Infinity, repeatDelay: 0.5 + (i % 3) * 0.3, delay: 0.3 + i * 0.22 }, speed)}
            >
                ✦
            </motion.span>
        ))}
    </div>
);
