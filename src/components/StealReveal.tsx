import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, type Transition, type Variants } from 'framer-motion';
import { HandGrab, Lock } from 'lucide-react';
import type { Gift, TugShare } from '../../shared/protocol';
import { displayGiftText } from '../../shared/text';
import { Burglar } from './Burglar';
import { StealRing } from './StealRing';
import { PersonAvatar } from './PersonAvatar';
import { ProductPhoto } from './ProductLink';
import { giftEmoji } from './giftLook';
import { photoSrc } from '../../shared/product';
import * as sfx from '../audio/sfx';
import {
    STEAL_STAGES, kickerLine, robbedLine, stealHeadline, swapHeadline, swappedLine, stealRevealMs, stealStageAt, stealStageFor, stealStages, stealsLeftLine,
    type StealStage, type StealWho,
} from './stealBeats';
import { faster, fasterTransition } from './revealSpeed';
import { StealCutscene } from './StealCutscene';
import { StealBall, StealCrowd, StealShow, StealTicker, StealTrail } from './StealShow';
import { PLAIN_FLAIR, type StealFlair } from '../../shared/stealFlair';
import { STEALS_PER_GIFT } from '../../shared/protocol';
import { TUG_SHIFT, type CutTug } from './cutsceneBeats';
import { FuseSpark, Sting, type StingCue } from './Microgame';
import { STOP_ZONE, TUG, TUG_GAME, TUG_WORDS, stopMarker, tugCountdown, tugDragPull, tugHeard, tugHeave, tugLetGo, tugMash, tugMs, tugPull, tugStart, tugStep, tugStop, tugYank } from './stealTug';

export type StealGift = Pick<Gift, 'id' | 'description' | 'icon' | 'photo'>;
/**
 * A steal's snatch by hand (stealTug.ts): who this screen is, whether it's the thief's (which keeps it
 * and shares it), and the presence to share it on (the thief's only) and hear the thief's.
 */
export type StealTug = {
    me: 'thief' | 'victim' | 'other';
    keeper: boolean;
    send?: (t: TugShare) => void;
    /** Hears the thief; returns its unsubscribe. */
    feed?: (listener: (t: TugShare) => void) => () => void;
};
/** Pixels per world unit in the cutscene (StealCutscene's PPU): the gift shifts with the two of them. */
const CUT_PPU = 50;
export type StealPerson = StealWho & { /** Their player id: their figure's look (figureLook). */ id?: string; /** Their player colour, for the avatar (a neutral grey when left out). */ color?: string };

/** How far the gift travels: from in front of the one robbed (left) to the thief (right). */
const REACH = 'clamp(88px, 26vw, 190px)';
/** REACH in pixels (vw is the viewport's width, in a film's frame too), for the cutscene's figures. */
const reachPx = () => Math.min(190, Math.max(88, 0.26 * window.innerWidth));

// Stable variants (not inline objects): the board re-renders often, and a fresh keyframe array would restart a move.
const LOOT: Variants = {
    // Sitting with its owner, bobbing a little, unaware.
    rest: { x: `calc(-1 * ${REACH})`, y: [0, -5, 0], rotate: 0, scale: 1, transition: { y: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } } },
    // A nervous wobble as the burglar's hand closes on it.
    creep: { x: `calc(-1 * ${REACH})`, y: 0, rotate: [0, -6, 5, -3, 0], scale: 1, transition: { duration: 0.6 } },
    // Snatched: up, over, and across in an arc, a spin on the way.
    snatch: {
        x: [`calc(-1 * ${REACH})`, '0px', REACH], y: [0, -40, 0], rotate: [0, -20, 0], scale: [1, 1.12, 1],
        transition: { duration: (STEAL_STAGES.land - STEAL_STAGES.snatch) / 1000, times: [0, 0.5, 1], ease: ['easeOut', 'easeIn'] },
    },
    // Set down with the thief: a little bounce, then still. Evenly, never squashed: on a shop photo a
    // squash reads as a stretched picture.
    land: { x: REACH, y: [0, 4, 0], rotate: 0, scale: [1.12, 0.96, 1], transition: { duration: 0.35 } },
};
/** A breakable gift: tossed up high and spun on the way across, juggled. */
const JUGGLED: Variants = {
    ...LOOT,
    snatch: {
        x: [`calc(-1 * ${REACH})`, '0px', REACH], y: [0, -95, 0], rotate: [0, 360, 720], scale: [1, 1.05, 1],
        transition: { duration: (STEAL_STAGES.land - STEAL_STAGES.snatch) / 1000, times: [0, 0.5, 1], ease: ['easeOut', 'easeIn'] },
    },
};
/**
 * Where the loot sits once it's landed, for a reveal that starts after that (a seek in the film, a page
 * catching up). Starting on the 'land' variant itself would begin from its first keyframe, mid-bounce.
 */
const LANDED = { x: REACH, y: 0, rotate: 0, scale: 1 };
/** How long the burglar takes to carry the loot across (the loot's snatch keyframes, in step with it). */
const CARRY: Transition = { duration: (STEAL_STAGES.land - STEAL_STAGES.snatch) / 1000, times: [0, 0.5, 1], ease: ['easeOut', 'easeIn'] };
const BURGLAR: Variants = {
    // Waiting off to the thief's side.
    rest: { x: `calc(${REACH} + 40px)`, y: 10, opacity: 0, scale: 0.6, rotate: 0 },
    // Tiptoes over and gets under the gift, hands up.
    creep: {
        x: [`calc(${REACH} + 40px)`, `calc(-1 * ${REACH})`], y: [10, -4, 8, -6, 0], opacity: 1, scale: 1, rotate: [-8, 8, -8, 8, 0],
        transition: { duration: (STEAL_STAGES.snatch - STEAL_STAGES.creep) / 1000, ease: 'easeInOut' },
    },
    // Carries it off overhead: the same path as the loot, so it's plainly the burglar taking it.
    snatch: { x: [`calc(-1 * ${REACH})`, '0px', REACH], y: [0, -40, 0], rotate: [0, -10, 0], opacity: 1, scale: 1, transition: CARRY },
    // Sets it down with the thief and hops away, pleased with itself.
    land: { x: [REACH, `calc(${REACH} + 64px)`], y: [0, -30, 8], rotate: 12, opacity: 1, scale: 0.85, transition: { duration: 0.45 } },
};

const PULSE: Variants = { still: { scale: 1 }, pulse: { scale: [1, 1.12, 1], transition: { duration: 0.35 } } };
const PERSON: Variants = {
    still: { opacity: 1, x: 0, scaleX: 1, scaleY: 1, rotate: 0 },
    // The thief lunges in for it: a squashy spring toward the gift and back.
    lunge: { x: [0, -30, 0], scaleX: [1, 1.25, 0.9, 1], scaleY: [1, 0.8, 1.1, 1], rotate: [0, -10, 0], transition: { duration: 0.55, ease: 'easeOut' } },
    robbed: { opacity: 0.75, x: 0, scaleX: [1, 1.2, 1], scaleY: [1, 0.75, 1], rotate: [0, -24, 8, -8, 0], transition: { duration: 0.6 } },
    won: { opacity: 1, x: 0, scaleX: [1, 0.85, 1.15, 1], scaleY: [1, 1.25, 0.9, 1], rotate: 0, transition: { duration: 0.5 } },
};
/** The kicker pops in, bouncy, and keeps a little wiggle. */
const KICKER: Variants = {
    in: { scale: [0.3, 1.25, 0.95, 1], rotate: [-8, 4, -2, 0], opacity: 1, transition: { duration: 0.5, ease: 'easeOut' } },
};
/** The banner: a dark strip that slams in from the side once the loot lands. */
const BANNER: Variants = {
    hidden: { x: '-105%', skewY: -2, opacity: 1 },
    shown: { x: ['-105%', '4%', '0%'], skewY: -2, opacity: 1, transition: { duration: 0.42, times: [0, 0.75, 1], ease: 'easeOut' } },
};
const LINE: Variants = {
    hidden: { opacity: 0, y: 8, scale: 0.9 },
    shown: { opacity: 1, y: 0, scale: [0.9, 1.06, 1], transition: { duration: 0.35, delay: 0.25 } },
    late: { opacity: 1, y: 0, scale: [0.9, 1.06, 1], transition: { duration: 0.35, delay: 0.6 } },
};

/**
 * A steal, as a moment as big as an unwrap: a short full-screen cutscene. The gift sits with the one
 * being robbed; the thief lunges, a burglar tiptoes over, lifts it overhead and carries it across to the thief;
 * then a dark banner slams in ("Bea stole a yodeling pickle." / "Ann has been robbed."), the gift's
 * steal ring loses an arc and, if that was its last, a padlock slams on it ("Locked"). Picture and sound
 * run off the same beats (STEAL_STAGES). Like UnwrapReveal it clears itself, or on Skip, and clicks pass
 * through it.
 *
 * Plain props (no game context), so the how-to-play film can play one too: `contained` fills its nearest
 * positioned parent instead of the window, `speed` plays it faster (2: twice as fast), `sound` false
 * leaves the sound to the caller, and `startAtMs` starts it part way in (at that beat, for a seek).
 */
export const StealReveal = ({ gift, thief, victim, stealsLeft, stealsPerGift, onDone, contained = false, speed = 1, sound = true, startAtMs = 0, tug: tugNow, swap = false, wayBack = false, flair }: {
    gift: StealGift;
    thief: StealPerson;
    victim: StealPerson;
    /** The last word's swap at the end of the game (they give their own gift for it), not a steal. */
    swap?: boolean;
    /** Boomerang mode's way back: a swap there is headed Swap ⇄ (with ⇄ on the badge), not Steal!. */
    wayBack?: boolean;
    /** Steals the gift has left after this one (0: this steal locked it). */
    stealsLeft: number;
    /** The game's steal limit (the ring's arcs). */
    stealsPerGift?: number;
    onDone: () => void;
    contained?: boolean;
    speed?: number;
    sound?: boolean;
    /** Where to start, in ms of this (sped up) reveal: it jumps to the beat playing then. */
    startAtMs?: number;
    /** A snatch by hand: it holds where the thief has hold of it until they rip it free (in a game, not a film). */
    tug?: StealTug;
    /** How this one goes (stealFlair.ts): its show, getaway, the one robbed's reaction, kicker line. Plain without. */
    flair?: StealFlair;
}) => {
    const reduced = !!useReducedMotion();
    // The two figures act it out in 3D (StealCutscene); with no WebGL, flat avatars and a burglar stand in.
    const [figures, setFigures] = useState<'loading' | '3d' | 'flat'>('loading');
    const flat = figures === 'flat';
    // Who and what, as of the start: whatever happens next doesn't rename the moment.
    const [shown] = useState({ thief, victim, stealsLeft: Math.max(0, stealsLeft), description: gift.description });
    const left = shown.stealsLeft;
    // Its look, as of the start too.
    const [look] = useState<StealFlair>(flair ?? PLAIN_FLAIR);
    /** Started after this beat's moment was over (a seek): its extras show as they end up, not arriving. */
    const late = (s: StealStage) => startAtMs * speed >= stealStageAt(s) + 600;
    const locks = left <= 0;
    const stages = stealStages(locks);
    const [timed, setStage] = useState<StealStage>(() => stealStageFor(startAtMs * speed, locks));
    // Reduced motion: no flight, straight to how it ends.
    const stage: StealStage = reduced ? stages[stages.length - 1] : timed;
    const past = (s: StealStage) => stages.indexOf(stage) >= stages.indexOf(s);
    const role = shown.thief.isMe ? 'thief' : shown.victim.isMe ? 'victim' : 'other';
    const v = <T,>(x: T) => faster(x, speed);
    const tr = <T,>(x: T) => fasterTransition(x, speed);

    // The snatch by hand: only at full speed from the start, with motion. As of the start, like who and what.
    const [tug] = useState(tugNow);
    // (Nor on a page in the background: no frames there, so nothing live.)
    const [tugOn] = useState(!!tug && !reduced && speed === 1 && startAtMs === 0 && !document.hidden);
    // A tug by hand is its own snatch: no bowling ball then (the cutscene acts out the tug instead).
    const cutLook: StealFlair = tugOn && look.getaway === 'bowl' ? { ...look, getaway: 'tiptoe' } : look;
    // Which microgame the snatch is (the getaway's): its word, and how you play it.
    const game = TUG_GAME[look.getaway];
    const words = TUG_WORDS[game];
    const tugRef = useRef(tugStart(!!tug?.keeper, game));
    /** The stop game's sweeping marker (the thief's screen). */
    const stopRef = useRef<HTMLDivElement | null>(null);
    const [tugging, setTugging] = useState(false);
    const clockRef = useRef<(() => { ms: number; tug?: CutTug }) | null>(null);
    const lootRef = useRef<HTMLDivElement | null>(null);
    const takeRef = useRef<HTMLButtonElement | null>(null);
    /** "Mine!" when the thief snatched it themselves (a pull or a tap, not "Just take it" or waiting). */
    const [sting, setSting] = useState<StingCue | null>(null);
    /** The thief's pull (from where they took hold, in pixels), while they've hold of it; null once let go. */
    const pullRef = useRef<[number, number] | null>(null);
    /** Everyone else's view of the thief's hand on it: the hand and the stretch from the gift to it. */
    const handRef = useRef<HTMLDivElement | null>(null);
    const stretchRef = useRef<HTMLDivElement | null>(null);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const doneRef = useRef(onDone);
    useEffect(() => { doneRef.current = onDone; });
    // It ends once (Skip, then its own end, both call this).
    const finishedRef = useRef(false);
    const finish = () => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        doneRef.current();
    };
    /** Stops its sound now (Skip: it doesn't play on through the splash fading out). */
    const stopSoundRef = useRef<() => void>(() => undefined);
    /** The thief's screen tells everyone else it's snatched, if it hasn't yet (ending early: they'd wait on it). */
    const sayTakenRef = useRef<() => void>(() => undefined);
    const tugMe = tug?.me ?? 'other';
    // (The thief's, with nothing live on it (reduced motion): it's snatched at once, for everyone else's.)
    useEffect(() => {
        if (tug?.keeper && !tugOn) tug.send?.({ s: 'yank', x: 1 });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per steal (the caller keys it)
    }, []);

    useEffect(() => {
        if (tugOn) return;
        const timers: number[] = [];
        const stop = !sound || startAtMs > 0 ? () => undefined
            : sfx.stealCeremony({ role, locks, short: reduced, snatchMs: STEAL_STAGES.snatch / speed, lockMs: STEAL_STAGES.lock / speed });
        const after = (ms: number) => Math.max(0, ms / speed - startAtMs);
        if (!reduced) for (const s of stages.slice(1)) if (stealStageAt(s) / speed > startAtMs) timers.push(window.setTimeout(() => setStage(s), after(stealStageAt(s))));
        timers.push(window.setTimeout(finish, after(stealRevealMs(locks, reduced))));
        stopSoundRef.current = stop;
        return () => {
            timers.forEach(t => window.clearTimeout(t));
            stop();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per steal (the caller keys it)
    }, [gift.id, reduced, onDone, sound, speed]);

    // The snatch: the splash runs off its own clock, held where the thief has hold of it until it's ripped free.
    useEffect(() => {
        if (!tugOn || !tug) return;
        const st = tugRef.current;
        const t0 = performance.now();
        let last = t0, raf = 0, at: StealStage = 'present', yanked = false, sentAt = -Infinity, sentKey = '', creakAt = 0;
        let stopSound = () => undefined as void;
        stopSoundRef.current = () => stopSound();
        // Whatever ends it (snatched, Skip before the hold, a frame that throws, the splash going), the
        // thief's screen says it's snatched: everyone else is holding at the snatch, waiting to hear.
        let saidTaken = false;
        sayTakenRef.current = () => {
            if (saidTaken || !tug.keeper) return;
            saidTaken = true;
            tug.send?.({ s: 'yank', x: 1 });
        };
        const share = (now: number, force = false) => {
            if (!tug.keeper || !tug.send) return;
            const x = Math.round(st.x * 100) / 100;
            // Where their hand is (from where they took hold, in pulls), for everyone to see it yank.
            const p = pullRef.current;
            const at = p ? [Math.round((p[0] / TUG.pullPx) * 100) / 100, Math.round((p[1] / TUG.pullPx) * 100) / 100] as [number, number] : undefined;
            const key = `${x}:${at}`;
            if (!force && (now - sentAt < TUG.sendMs || (key === sentKey && now - sentAt < 1000))) return;
            sentAt = now; sentKey = key;
            tug.send({ s: 'tug', x, ...(at ? { at } : {}) });
        };
        let ms = 0;
        clockRef.current = () => {
            const now = performance.now();
            // (The cutscene's tug: how far it's pulled, and the one robbed losing hold of it as it goes.)
            return { ms, tug: st.at !== null && st.yankAt === null ? { x: st.x, t: now - st.at, grip: 1 - st.x } : undefined };
        };
        // Following: the thief's hand, where they've said it is (eased toward it), or none.
        let handTo: [number, number] | null = null;
        const hand: [number, number] = [0, 0];
        const unhear = tug.feed?.(m => {
            tugHeard(st, m, performance.now());
            handTo = m.s === 'tug' && m.at ? [m.at[0] * TUG.pullPx, m.at[1] * TUG.pullPx] : null;
        });
        let shownX = 0;
        const step = () => {
            const now = performance.now();
            const e = now - t0;
            const dt = now - last;
            const was = st.at;
            tugStep(st, e, now, dt);
            last = now;
            if (was === null && st.at !== null && st.yankAt === null) { setTugging(true); share(now, true); }
            if (st.at !== null && st.yankAt === null) share(now);
            // The gift creaks as it strains (on everyone's screen, as it's pulled further).
            if (st.at !== null && st.yankAt === null && st.x - shownX > 0.12 && now - creakAt > 90) { creakAt = now; sfx.tugHaul(tug.keeper); }
            if (st.x < shownX || st.x - shownX > 0.12) shownX = st.x;
            if (st.yankAt !== null && !yanked) {
                yanked = true;
                setTugging(false);
                sayTakenRef.current();
                if (sound) stopSound = sfx.stealCeremony({ role, locks, yanked: true, snatchMs: 0, lockMs: STEAL_STAGES.lock - STEAL_STAGES.snatch });
            }
            ms = tugMs(st, e, now);
            const s = stealStageFor(ms, locks);
            if (s !== at) { at = s; setStage(s); }
            // The gift strains the thief's way as far as it's pulled; "Just take it" fills as the time runs out.
            const held = st.at !== null && st.yankAt === null;
            if (lootRef.current) lootRef.current.style.translate = held ? `${(st.x * TUG_SHIFT * 2 * CUT_PPU).toFixed(1)}px 0` : '';
            takeRef.current?.style.setProperty('--left', tugCountdown(st, now).toFixed(3));
            stopRef.current?.style.setProperty('--at', stopMarker(st, now).toFixed(3));
            // The thief's hand, yanking (on everyone else's screen): from the gift's middle, less how far it's come.
            if (handRef.current && stretchRef.current) {
                const on = held && handTo !== null;
                if (on) {
                    const k = Math.min(1, (dt || 16) / 1000 * 14);
                    hand[0] += (handTo![0] - hand[0]) * k;
                    hand[1] += (handTo![1] - hand[1]) * k;
                }
                const hx = hand[0] - st.x * TUG_SHIFT * 2 * CUT_PPU, hy = hand[1];
                handRef.current.style.opacity = on ? '1' : '0';
                handRef.current.style.transform = `translate(calc(-50% + ${hx.toFixed(1)}px), calc(-50% + ${hy.toFixed(1)}px)) rotate(${(st.x * 14).toFixed(1)}deg)`;
                stretchRef.current.style.opacity = on ? '0.8' : '0';
                stretchRef.current.style.width = `${Math.hypot(hx, hy).toFixed(1)}px`;
                stretchRef.current.style.transform = `rotate(${Math.atan2(hy, hx).toFixed(3)}rad)`;
            }
            if (rootRef.current) rootRef.current.dataset.tugX = st.x.toFixed(2);
            if (ms >= stealRevealMs(locks, false)) { finish(); return; }
            raf = requestAnimationFrame(frame);
        };
        // A frame that throws mustn't leave the splash up over the table for good: it ends there.
        const frame = () => {
            try { step(); } catch (e) { console.error('steal splash frame', e); sayTakenRef.current(); finish(); }
        };
        raf = requestAnimationFrame(frame);
        return () => {
            cancelAnimationFrame(raf);
            // Gone for good, not just run again (development runs every effect twice at first, and the second
            // puts its own sayTaken in): only then is it said, or the thief's screen would say it at once.
            const say = sayTakenRef.current;
            queueMicrotask(() => { if (sayTakenRef.current === say) say(); });
            unhear?.();
            stopSound();
            clockRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per steal (the caller keys it)
    }, []);

    /** The thief's hold on it: where they took hold (a tap, without pulling, snatches it at once). */
    const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
    const take = () => {
        const st = tugRef.current;
        if (tugging && tug?.keeper && st.yankAt === null) tugYank(st, performance.now());
    };
    const skip = () => {
        const st = tugRef.current;
        // The thief's Skip snatches it (for everyone), and it goes on from there.
        if (tugging && tug?.keeper && st.yankAt === null) tugYank(st, performance.now());
        else { sayTakenRef.current(); stopSoundRef.current(); finish(); }
    };

    useEffect(() => {
        if (gift.photo) new Image().src = photoSrc(gift.photo);
    }, [gift.photo]);

    const description = displayGiftText(shown.description);
    const headline = swap ? swapHeadline(shown.thief, description) : stealHeadline(shown.thief, description);
    const robbed = swap ? swappedLine(shown.victim, shown.thief) : robbedLine(shown.victim);
    // The ring still shows the steal about to be used until the loot lands with the thief.
    const ringLeft = past('count') ? left : left + 1;
    const announced = `${headline} ${robbed} ${locks ? "It's locked now: nobody can steal it again." : `${stealsLeftLine(left)}.`}`;
    const kicker = look.kickers[0] ? kickerLine(look.kickers[0], shown.thief, shown.victim, Math.max(1, (stealsPerGift ?? STEALS_PER_GIFT) - left)) : null;
    const lootVariants = look.gag === 'juggle' ? JUGGLED : LOOT;
    const flying = past('snatch') && !past('land');
    const landed = past('land');

    const skipRef = useRef<HTMLButtonElement>(null);
    // Keyboard users: the Unwrap/Steal button they pressed is gone, so focus would fall to <body>.
    // Put it on Skip (without scrolling), and hand it back to the table when the reveal ends.
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        const skip = skipRef.current;
        skip?.focus({ preventScroll: true });
        return () => {
            // (Only if it's still on Skip, or nowhere: someone who's gone on to type in the chat keeps their place.)
            const now = document.activeElement;
            if (now && now !== document.body && now !== skip) return;
            const back = before?.isConnected ? before : document.querySelector<HTMLElement>('[data-testid="table-view"] button');
            back?.focus({ preventScroll: true });
        };
    }, []);

    return (
        <motion.div
            ref={rootRef}
            data-testid="steal-reveal"
            data-tug={tugOn ? (tugging ? 'on' : 'off') : undefined}
            data-stage={stage}
            data-steals-left={left}
            data-figures={figures}
            data-show={look.show}
            data-getaway={look.getaway}
            data-reaction={look.reaction}
            className={`pointer-events-none ${contained ? 'absolute z-10' : 'fixed z-[90]'} inset-0 flex flex-col items-center justify-center py-6 overflow-hidden bg-[#1a1030]/20`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: tr({ duration: 0.35 }) }}
            transition={tr({ duration: 0.3 })}
        >
            <p className="sr-only" role="status">{announced}{kicker ? ` ${kicker}` : ''}</p>
            <Sting cue={sting} sound={sound} />
            {/* The snatch: the thief grabs it anywhere and pulls (any way): far enough, and it rips free. */}
            {tugging && tug?.keeper && (
                <div
                    data-testid="steal-tug-pad"
                    className="absolute inset-0 pointer-events-auto touch-none select-none cursor-grab active:cursor-grabbing"
                    data-game={game}
                    onPointerDown={e => {
                        const st = tugRef.current, now = performance.now();
                        const won = () => setSting({ text: words.win, key: now });
                        // The tap games: each press is a go.
                        if (game === 'mash') { if (tugMash(st, now)) won(); return; }
                        if (game === 'stop') {
                            const r = tugStop(st, now);
                            if (r === 'hit') won();
                            else if (r === 'miss') setSting({ text: 'Whoops!', key: now });
                            return;
                        }
                        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                        if (game === 'heave') { tugHeave(st, true, now); return; }
                        drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
                        pullRef.current = [0, 0];
                        tugPull(st, 0, now);
                    }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (!d) return;
                        const dx = e.clientX - d.x, dy = e.clientY - d.y;
                        d.moved = Math.max(d.moved, Math.hypot(dx, dy));
                        pullRef.current = [dx, dy];
                        const was = tugRef.current.yankAt;
                        tugPull(tugRef.current, tugDragPull(game, dx, dy), performance.now());
                        if (was === null && tugRef.current.yankAt !== null) setSting({ text: words.win, key: performance.now() });
                    }}
                    onPointerUp={() => {
                        const st = tugRef.current, now = performance.now();
                        if (game === 'heave') { tugHeave(st, false, now); return; }
                        const d = drag.current;
                        drag.current = null;
                        pullRef.current = null;
                        if (!d) return;
                        // A tap snatches it, in the plain yank.
                        if (game === 'yank' && d.moved < 10) { take(); setSting({ text: words.win, key: now }); return; }
                        const was = st.yankAt;
                        tugLetGo(st, now);
                        if (was === null && st.yankAt !== null) setSting({ text: words.win, key: now });
                    }}
                    onPointerCancel={() => { drag.current = null; pullRef.current = null; tugLetGo(tugRef.current, performance.now()); }}
                />
            )}
            {/* A red flash as the gift is snatched. */}
            {past('snatch') && !reduced && (
                <motion.div aria-hidden className="absolute inset-0 bg-festive-red" initial={{ opacity: 0.4 }} animate={{ opacity: 0 }} transition={tr({ duration: 0.45, ease: 'easeOut' })} />
            )}
            {/* The scene pops up over the table (which stays in view, barely dimmed): a bright stage of its own. */}
            <motion.div
                data-testid="steal-reveal-stage"
                className={`relative flex flex-col items-center w-[min(94vw,40rem)] pt-5 ${look.show === 'news' ? 'pb-11' : 'pb-4'} rounded-[2rem] border-4 border-[#1f1813] shadow-[0_10px_0_rgba(31,24,19,0.45),0_24px_48px_rgba(0,0,0,0.35)]`}
                style={{ background: STAGE_BG }}
                initial={reduced ? { opacity: 0 } : { scale: 0.55, rotate: -4, opacity: 0 }}
                animate={reduced ? { opacity: 1 } : { scale: 1, rotate: 0, opacity: 1 }}
                transition={reduced ? { duration: 0.25 } : { type: 'spring', stiffness: 420 * speed, damping: 20 * Math.sqrt(speed) }}
            >
            <StealCrowd flair={look} past={past} late={late} speed={speed} reduced={reduced} />
            {(!swap || wayBack) && <StealTicker flair={look} thief={shown.thief} victim={shown.victim} description={description} speed={speed} reduced={reduced} />}
            <div className="relative flex flex-col items-center text-center w-full max-w-xl px-6">
                <motion.p
                    className="text-festive-gold font-display font-black text-2xl sm:text-3xl uppercase tracking-[0.2em] flex items-center gap-3 drop-shadow-lg"
                    variants={v(KICKER)}
                    initial={{ scale: 0.3, opacity: 0 }}
                    animate="in"
                >
                    {/* The burglar on a gold badge with a dark edge, big enough to read at a glance. */}
                    <span data-testid="steal-reveal-badge" className="flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-festive-gold text-[#1f1813] ring-4 ring-[#1f1813] shadow-[0_4px_12px_rgba(0,0,0,0.5)]">
                        {swap && wayBack
                            ? <span className="text-3xl sm:text-4xl font-black leading-none" aria-hidden>⇄</span>
                            : <Burglar className="w-9 h-9 sm:w-10 sm:h-10" />}
                    </span>
                    {swap && wayBack ? "Swap ⇄" : "Steal!"}
                </motion.p>

                <div className="relative mt-6 w-full h-60 flex items-center justify-center">
                    {/* The two of them, the one robbed on the left and the thief on the right: their own
                        figures, acting it out (the thief goes over and yanks it away), or flat avatars. */}
                    {!flat && (
                        <StealCutscene
                            thief={shown.thief}
                            victim={shown.victim}
                            reachPx={reachPx()}
                            fromMs={startAtMs * speed}
                            speed={speed}
                            reduced={reduced}
                            onReady={() => setFigures('3d')}
                            onFail={() => setFigures('flat')}
                            clock={tugOn ? clockRef : undefined}
                            flair={cutLook}
                        />
                    )}
                    <Person who={shown.victim} side="left" testId="steal-reveal-victim" avatar={flat} act={flat && landed ? 'robbed' : 'still'} variants={v(PERSON)} />
                    <Person who={shown.thief} side="right" testId="steal-reveal-thief" avatar={flat} act={!flat ? 'still' : landed ? 'won' : past('creep') && !reduced ? 'lunge' : 'still'} variants={v(PERSON)} glow={landed} />

                    {/* A streak behind the loot while it flies. */}
                    {flying && !reduced && (
                        <motion.div
                            aria-hidden
                            className="absolute top-1/2 left-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-white/50 to-transparent"
                            style={{ width: `calc(2 * ${REACH})`, marginLeft: `calc(-1 * ${REACH})` }}
                            initial={{ opacity: 0, scaleX: 0.2 }}
                            animate={{ opacity: [0, 1, 0], scaleX: 1 }}
                            transition={tr({ duration: 0.5 })}
                        />
                    )}

                    {/* The loot, in its steal ring. */}
                    <motion.div
                        ref={lootRef}
                        data-testid="steal-reveal-gift"
                        className="absolute top-0"
                        variants={reduced ? undefined : v(lootVariants)}
                        initial={reduced ? { x: REACH } : past('land') ? LANDED : past('snatch') ? 'snatch' : 'rest'}
                        animate={reduced ? { x: REACH } : landed ? 'land' : past('snatch') ? 'snatch' : past('creep') ? 'creep' : 'rest'}
                    >
                        <div className="relative w-28 h-28 sm:w-32 sm:h-32">
                            {/* The thief's hand on it, yanking (everyone else's screen, while they pull). */}
                            {tugOn && !tug?.keeper && (
                                <>
                                    <div ref={stretchRef} aria-hidden className="absolute left-1/2 top-1/2 h-1.5 -mt-[3px] rounded-full bg-white/80 origin-left opacity-0 pointer-events-none z-10" style={{ width: 0 }} />
                                    <div ref={handRef} data-testid="steal-tug-hand" aria-hidden className="absolute left-1/2 top-1/2 flex items-center justify-center w-12 h-12 rounded-full bg-festive-gold text-[#1f1813] ring-4 ring-[#1f1813] shadow-lg opacity-0 pointer-events-none z-20">
                                        <HandGrab className="w-7 h-7" strokeWidth={2.5} />
                                    </div>
                                </>
                            )}
                            {/* A gift stolen over and over: smoke off it, a glow, then flames. */}
                            {look.heat > 0 && <Heat heat={look.heat} reduced={reduced} />}
                            {/* A tiny one, pocketed. */}
                            {look.gag === 'pocket' && landed && (
                                <motion.span data-testid="steal-reveal-pocketed" className="absolute -bottom-3 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap px-2 py-0.5 rounded-full bg-white text-[#1f1813] text-xs font-black shadow ring-2 ring-[#1f1813] -rotate-6"
                                    initial={reduced || late('land') ? false : { scale: 0 }} animate={{ scale: 1 }} transition={tr({ type: 'spring', stiffness: 500, damping: 14, delay: 0.3 })}>
                                    Pocketed!
                                </motion.span>
                            )}
                            <motion.div className="absolute -inset-2" variants={v(PULSE)} initial="still" animate={past('count') && !reduced ? 'pulse' : 'still'}>
                                {/* Gold arcs for the steals left (the plain ring's dark ones vanish on the dark backdrop). */}
                                <StealRing left={ringLeft} total={stealsPerGift} selected next={false} />
                            </motion.div>
                            <span className="absolute inset-2 flex items-center justify-center rounded-full bg-white shadow-xl overflow-hidden text-6xl leading-none select-none" aria-hidden>
                                {gift.photo
                                    ? <ProductPhoto photo={gift.photo} alt="" className="w-full h-full object-contain p-2"
                                        fallback={<span>{giftEmoji(gift)}</span>} />
                                    : giftEmoji(gift)}
                            </span>
                            {/* The padlock slams on. */}
                            {locks && past('lock') && (
                                <motion.span
                                    data-testid="steal-reveal-lock"
                                    className="absolute -top-3 -left-3 flex items-center justify-center w-11 h-11 rounded-full bg-red-700 text-white shadow-lg ring-4 ring-white"
                                    initial={reduced ? { opacity: 0 } : { scale: 3, opacity: 0, rotate: -30 }}
                                    animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1, rotate: 0 }}
                                    transition={reduced ? { duration: 0.3 } : { type: 'spring', stiffness: 520 * speed, damping: 16 * Math.sqrt(speed) }}
                                >
                                    <Lock className="w-5 h-5" strokeWidth={3} />
                                </motion.span>
                            )}
                        </div>
                    </motion.div>

                    {/* Without the figures, a burglar does the deed: under the gift, carrying it across. */}
                    {flat && !reduced && (
                        <motion.div
                            aria-hidden
                            className="absolute top-[5.25rem] sm:top-[5.75rem]"
                            variants={v(BURGLAR)}
                            initial="rest"
                            animate={landed ? 'land' : past('snatch') ? 'snatch' : past('creep') ? 'creep' : 'rest'}
                        >
                            {/* On a gold badge with a dark edge: a bare silhouette gets lost against the blurred table. */}
                            <span data-testid="steal-reveal-burglar" className="flex items-center justify-center w-[4.5rem] h-[4.5rem] rounded-full bg-festive-gold text-[#1f1813] ring-4 ring-[#1f1813] shadow-[0_6px_16px_rgba(0,0,0,0.55)]">
                                <Burglar withSack className="w-14 h-14" />
                            </span>
                        </motion.div>
                    )}
                    <StealTrail flair={look} past={past} late={late} speed={speed} reduced={reduced} />
                    <StealBall flair={cutLook} past={past} late={late} speed={speed} reduced={reduced} reach={REACH} />
                    {!swap || wayBack ? <StealShow flair={look} past={past} late={late} thief={shown.thief} victim={shown.victim} description={description} speed={speed} reduced={reduced} /> : null}
                </div>
            </div>

            {/* The banner: who stole what, and who was robbed. It slams in from the side, inside the card's edges (clipped to them, side to side). */}
            <div className="relative w-full mt-9 min-h-[6.5rem] [overflow-x:clip]">
                {tugging && (
                    <div data-testid="steal-tug" data-me={tugMe} className="flex flex-col items-center gap-2 px-6 text-center">
                        <p className="text-white text-2xl sm:text-3xl font-black drop-shadow-lg motion-safe:animate-bounce">
                            {tugMe === 'thief' ? words.call : `${shown.thief.name} is taking it!`}
                        </p>
                        {tug?.keeper && (
                            <>
                                <p data-testid="steal-tug-hint" className="text-white/90 text-base font-semibold">{words.hint}</p>
                                {game === 'stop' && (
                                    // The sweep: a marker going to and fro over a bar with a gold middle.
                                    <div data-testid="steal-tug-stop" ref={stopRef} className="relative w-56 h-5 rounded-full bg-white/25 ring-2 ring-white/60 overflow-hidden" style={{ '--at': 0 } as React.CSSProperties}>
                                        <div className="absolute inset-y-0 bg-festive-gold" style={{ left: `${(0.5 - STOP_ZONE) * 100}%`, width: `${STOP_ZONE * 200}%` }} />
                                        <div className="absolute inset-y-[-2px] w-1.5 -ml-[3px] rounded bg-[#1f1813]" style={{ left: 'calc(var(--at) * 100%)' }} />
                                    </div>
                                )}
                                <button
                                    ref={takeRef}
                                    type="button"
                                    data-testid="steal-tug-take"
                                    autoFocus
                                    // Its own colors (it sits on the dark backdrop in either theme); it fills as its time runs out.
                                    className="relative pointer-events-auto mt-1 inline-flex items-center gap-2.5 rounded-full px-7 py-3 text-lg font-black shadow-xl ring-4 ring-white/30 transition-transform hover:scale-105 active:scale-95"
                                    style={{ background: 'linear-gradient(to right, #fcd34d calc(var(--left, 0) * 100%), #fffdf7 0)', color: '#1f2937' }}
                                    onPointerDown={e => e.stopPropagation()}
                                    onClick={take}
                                >
                                    <span aria-hidden className="text-2xl leading-none">{'\u23E9\uFE0E'}</span>
                                    Just take it
                                    <FuseSpark />
                                </button>
                            </>
                        )}
                    </div>
                )}
                {landed && (
                    <motion.div
                        data-testid="steal-reveal-banner"
                        className="w-full bg-[#120d0a]/95 border-y-4 border-festive-red py-3 px-6 shadow-2xl"
                        variants={reduced ? undefined : v(BANNER)}
                        initial={reduced ? { opacity: 0 } : 'hidden'}
                        animate={reduced ? { opacity: 1 } : 'shown'}
                    >
                        <motion.h2
                            data-testid="steal-reveal-headline"
                            className="mx-auto max-w-2xl font-display font-black text-2xl sm:text-4xl text-white [overflow-wrap:anywhere]"
                            variants={reduced ? undefined : v(LINE)}
                            initial={reduced ? false : 'hidden'}
                            animate="shown"
                        >
                            {headline}
                        </motion.h2>
                        <motion.p
                            data-testid="steal-reveal-robbed"
                            className="mt-1 mx-auto max-w-2xl font-bold text-base sm:text-xl text-red-300 [overflow-wrap:anywhere]"
                            variants={reduced ? undefined : v(LINE)}
                            initial={reduced ? false : 'hidden'}
                            animate="late"
                        >
                            {robbed}
                        </motion.p>
                        {kicker && (
                            <motion.p
                                data-testid="steal-reveal-kicker"
                                data-kicker={look.kickers[0]}
                                className="mt-1 mx-auto max-w-2xl font-display font-black italic text-base sm:text-xl text-festive-gold [overflow-wrap:anywhere]"
                                initial={reduced ? false : { opacity: 0, scale: 1.6, rotate: -4 }}
                                animate={{ opacity: 1, scale: 1, rotate: -2 }}
                                transition={tr({ delay: 0.9, type: 'spring', stiffness: 420, damping: 14 })}
                            >
                                {kicker}
                            </motion.p>
                        )}
                    </motion.div>
                )}
            </div>

            {/* How many steals it has left now, or the stamp that says it's locked. */}
            <div className="relative mt-3 min-h-12 flex items-center justify-center">
                {past('count') && (locks
                    ? past('lock') && (
                        <motion.p
                            data-testid="steal-reveal-locked"
                            className="flex items-center gap-2 px-4 py-1.5 rounded-lg border-4 border-red-500 text-red-400 font-display font-black text-2xl uppercase tracking-widest -rotate-6 bg-black/40"
                            initial={reduced ? { opacity: 0 } : { scale: 2.4, opacity: 0 }}
                            animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
                            transition={reduced ? { duration: 0.3 } : { type: 'spring', stiffness: 500 * speed, damping: 18 * Math.sqrt(speed) }}
                        >
                            <Lock className="w-6 h-6" strokeWidth={3} /> Locked
                        </motion.p>
                    )
                    : (
                        <motion.p
                            data-testid="steal-reveal-left"
                            className="text-white/90 font-bold text-lg"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={tr({ duration: 0.3 })}
                        >
                            {stealsLeftLine(left)}
                        </motion.p>
                    ))}
            </div>
            <button
                ref={skipRef}
                type="button"
                data-testid="steal-reveal-skip"
                onClick={skip}
                className="relative pointer-events-auto mt-2 text-base font-bold text-white hover:text-white px-4 py-1.5 rounded-full border-2 border-white/80"
            >
                Skip
            </button>
            </motion.div>
        </motion.div>
    );
};

/** A hot gift (stolen over and over): wisps of smoke from the second steal, a glow from the third, flames from the fourth. */
const Heat = ({ heat, reduced }: { heat: number; reduced: boolean }) => (
    <div data-testid="steal-reveal-heat" data-heat={heat} aria-hidden className="absolute inset-0 pointer-events-none">
        {heat >= 2 && <div className="absolute -inset-3 rounded-full shadow-[0_0_28px_10px_rgba(255,122,26,0.75)] motion-safe:animate-pulse" />}
        {!reduced && [0, 1, 2].map(i => (
            <motion.span key={i} className="absolute top-0 w-5 h-5 rounded-full bg-gray-300/70 blur-[2px]" style={{ left: `${30 + i * 18}%` }}
                animate={{ y: [0, -46], opacity: [0, 0.8, 0], scale: [0.6, 1.6] }}
                transition={{ duration: 1.3, repeat: Infinity, delay: i * 0.4, ease: 'easeOut' }} />
        ))}
        {heat >= 3 && <span className="absolute -top-4 -right-2 text-3xl motion-safe:animate-bounce">🔥</span>}
    </div>
);

/** The pop-up stage: grape to bubblegum, with soft sunburst rays (bright, and white words still read on it). */
const STAGE_BG = [
    'repeating-conic-gradient(from 0deg at 50% 42%, rgba(255,255,255,0.09) 0deg 10deg, transparent 10deg 20deg)',
    'radial-gradient(circle at 50% 42%, #9d6bff 0%, #7a4cf0 45%, #e0479e 100%)',
].join(', ');

/**
 * One of the two people in the steal: their name ("You" for you), under their figure; or, without
 * the 3D figures, under a flat avatar.
 */
const Person = ({ who, side, testId, act, variants, avatar, glow = false }: { who: StealPerson; side: 'left' | 'right'; testId: string; act: 'still' | 'lunge' | 'robbed' | 'won'; variants: Variants; avatar: boolean; glow?: boolean }) => (
    <motion.div
        data-testid={testId}
        className={`absolute ${avatar ? 'bottom-0' : 'top-full mt-0.5'} flex flex-col items-center gap-1 w-28`}
        style={{ [side === 'left' ? 'right' : 'left']: `calc(50% + ${REACH} - 3.5rem)` }}
        variants={variants}
        initial="still"
        animate={act}
    >
        {avatar && <PersonAvatar color={who.color ?? '#4b5563'} className={`w-12 h-12 rounded-full ring-2 ${glow ? 'ring-festive-gold' : 'ring-white/60'}`} />}
        <span className={`max-w-full truncate font-bold text-base sm:text-lg drop-shadow ${!avatar && glow ? 'text-festive-gold' : 'text-white'}`}>{who.isMe ? 'You' : who.name}</span>
    </motion.div>
);
