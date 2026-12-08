import { EMOTES, REST, poseAt, type EmoteKind, type Pose } from './table3d/emotes';
import { CROWDS, type StealFlair } from '../../shared/stealFlair';
import { STEAL_STAGES } from './stealBeats';

/**
 * The steal splash's cutscene: the thief's and the victim's own figures (pawn.ts) act the steal out,
 * timed on the splash's beats (STEAL_STAGES), so the picture, the gift's flight and the sounds land
 * together. The one robbed stands on the left holding the gift up, pleased with it; the thief, on the
 * right, tiptoes over, gets both hands on it, there's a tug of war, and on the snatch (its sound) the
 * thief yanks it free and the one robbed goes flying; the thief scampers home with it held high.
 *
 * Plain numbers over time (ms into the splash, at speed 1), so it can be seeked (the film) and tested.
 * x is across the stage in world units (0 in the middle); a figure's yaw is 0 facing the viewer, and
 * + turns it toward +x (to its left, our right).
 */
export type CutFigure = { x: number; yaw: number; pose: Pose; /** 0: hands at its sides; 1: held up overhead. */ hands: number; /** Hands toward the other one (in the tug). */ reach: number };
export type CutFrame = { thief: CutFigure; victim: CutFigure };

/** The beats inside the splash's own: the thief arrives and the tug starts, and the one robbed notices. */
export const CUT = {
    /** The thief sets off (the splash's creep). */
    setOff: STEAL_STAGES.creep,
    /** The thief is beside the one robbed and grabs hold. */
    arrive: 760,
    /** The one robbed notices (a moment before the tug). */
    notice: 700,
    /** The yank: the splash's snatch (its sound). */
    yank: STEAL_STAGES.snatch,
    /** Home with it (the splash's land). */
    home: STEAL_STAGES.land,
} as const;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Little hops: `n` over 0..1, `h` high. */
const hops = (u: number, n: number, h: number) => (u <= 0 || u >= 1 ? 0 : Math.abs(Math.sin(u * Math.PI * n)) * h);

/**
 * Where the gift's bubble is across the stage on the way over (the splash's snatch keyframes: from over
 * the one robbed through the middle to over the thief, easing out then in), as 0..1 of the way.
 */
export function carried(u: number): number {
    u = clamp01(u);
    if (u < 0.5) { const t = u / 0.5; return 0.5 * (1 - (1 - t) * (1 - t)); }
    const t = (u - 0.5) / 0.5;
    return 0.5 + 0.5 * t * t;
}

/** World units the two of them (and the gift) shift toward the thief, as the tug goes their way. */
export const TUG_SHIFT = 0.25;
/**
 * A tug of war by hand (stealTug.ts), held at the tug: where the gift is between them (`x`, -1 to 1),
 * how long they've been at it (`t`, ms) and how much grip the one robbed has left (`grip`, 1 to 0).
 */
export type CutTug = { x: number; t: number; grip: number };

/**
 * The cutscene `ms` in. `reach`: how far either side of the middle the two stand (the gift's bubble is
 * over each of them in turn); `gap`: how far from the one robbed the thief stands to grab it. `tug`:
 * held at the tug, by hand (instead of the usual few hauls). `flair` (stealFlair.ts): how the thief gets
 * home, how the one robbed takes it, and the victory dance; without it, the bounding dash and the topple.
 */
export function cutsceneAt(ms: number, reach: number, gap: number, reduced = false, tug?: CutTug, flair?: Pick<StealFlair, 'getaway' | 'reaction' | 'dance'>): CutFrame {
    if (reduced) return settled(reach);
    const getaway = flair?.getaway ?? 'tiptoe';
    // (Hanging on is what a tug by hand already is: after one, they topple.)
    const reaction = flair?.reaction === 'cling' && tug ? 'topple' : flair?.reaction ?? 'topple';
    const thief: CutFigure = { x: reach, yaw: -0.5, pose: { ...REST }, hands: 0, reach: 0 };
    const victim: CutFigure = { x: -reach, yaw: 0.25, pose: { ...REST }, hands: 1, reach: 0 };
    const grab = -reach + gap;

    // The one robbed: holding the gift up, pleased, swaying, until they notice; the tug; then flying.
    if (ms < CUT.notice) {
        victim.pose.eyes = 0.3; // happy squint
        victim.pose.tilt = Math.sin(ms / 160) * 0.06;
        victim.pose.y = hops(ms / 700, 2, 0.06);
    } else if (ms < CUT.yank) {
        const n = (ms - CUT.notice) / (CUT.yank - CUT.notice);
        victim.yaw = lerp(0.25, 1.1, smooth(n * 3));
        victim.pose.eyes = 1.6;
        victim.pose.y = n < 0.25 ? Math.sin((n / 0.25) * Math.PI) * 0.2 : 0;
        // Leaning back, hauling on it (back is away from the thief: they face the thief).
        const pull = tug ? Math.sin(tug.t / 85) * (0.4 + 0.6 * tug.grip) : ms >= CUT.arrive ? Math.sin(((ms - CUT.arrive) / (CUT.yank - CUT.arrive)) * Math.PI * 3) : 0;
        victim.pose.lean = ms >= CUT.arrive ? -0.25 - 0.12 * pull - (tug ? 0.15 * tug.grip : 0) : 0;
        victim.x = -reach - (ms >= CUT.arrive ? 0.06 * pull : 0) + (tug ? tug.x * TUG_SHIFT : 0);
        // Losing their grip: wide eyes, and they sag.
        if (tug) victim.pose.eyes = 1.6 + (1 - tug.grip) * 0.6;
        victim.reach = ms >= CUT.arrive ? 0.6 : 0;
        victim.pose.squash = 1 + 0.06 * pull;
    } else if (reaction === 'topple') {
        // Yanked off their feet: the robbed emote (knocked flat, a beat, up again dazed), knocked back too.
        const r = (ms - CUT.yank) / 2100;
        victim.pose = poseAt('robbed', r);
        victim.yaw = 1.1 - 0.6 * smooth((ms - CUT.yank) / 1600);
        victim.x = -reach - 0.45 * smooth((ms - CUT.yank) / 260);
        victim.hands = 1 - smooth((ms - CUT.yank) / 220);
    } else {
        // Their own way of taking it (fainting, a shaken fist, a chase, on their knees, clinging on), facing the thief.
        const kind: EmoteKind = reaction;
        victim.pose = poseAt(kind, (ms - CUT.yank) / EMOTES[kind].ms);
        victim.yaw = 1.1;
        victim.x = -reach - 0.2 * smooth((ms - CUT.yank) / 260);
        victim.hands = 1 - smooth((ms - CUT.yank) / 220);
    }

    // The thief.
    if (ms < CUT.setOff) {
        // Crouched at home, eyeing it, shifty.
        thief.pose.squash = lerp(1, 0.86, smooth(ms / 300));
        thief.pose.eyes = 0.45;
        thief.pose.headTurn = Math.sin(ms / 90) * 0.25;
    } else if (ms < CUT.arrive) {
        // Tiptoeing over: quick little hops, leaning in.
        const u = (ms - CUT.setOff) / (CUT.arrive - CUT.setOff);
        thief.x = lerp(reach, grab, smooth(u));
        thief.yaw = -1.25;
        thief.pose.y = hops(u, 5, 0.22);
        thief.pose.squash = 0.86 + thief.pose.y * 0.6;
        thief.pose.lean = 0.3;
        thief.pose.eyes = 0.45;
        thief.hands = smooth((u - 0.6) / 0.4) * 0.8;
    } else if (ms < CUT.yank) {
        // The tug of war: both hands on it, hauling back, in time with the one robbed.
        const n = (ms - CUT.arrive) / (CUT.yank - CUT.arrive);
        const pull = tug ? Math.sin(tug.t / 85 + Math.PI) * 0.8 : Math.sin(n * Math.PI * 3);
        thief.x = grab + 0.06 * pull + (tug ? tug.x * TUG_SHIFT : 0.1 * smooth(n));
        thief.yaw = -1.1;
        thief.hands = 1;
        thief.reach = 0.6;
        thief.pose.lean = -0.28 + 0.12 * pull;
        thief.pose.squash = 1 - 0.06 * pull;
        thief.pose.eyes = 1.2;
    } else if (ms < CUT.home) {
        // Yanked free: off home with it held high (the gift's bubble rides on the hands), their own way.
        const u = (ms - CUT.yank) / (CUT.home - CUT.yank);
        const c = carried(u);
        thief.x = lerp(-reach, reach, c) + (gap + 0.1) * (1 - c);
        thief.yaw = 1.2;
        thief.hands = 1;
        if (getaway === 'sprint') {
            // Flat out: quick low strides, leaning hard.
            thief.pose.y = hops(u, 7, 0.14);
            thief.pose.squash = 0.9 + thief.pose.y * 0.6;
            thief.pose.lean = 0.7;
            thief.pose.eyes = 1.6;
        } else if (getaway === 'skid') {
            // Two bounds, then sliding on their heels, leaning back.
            thief.pose.y = u < 0.5 ? hops(u / 0.5, 2, 0.35) : 0;
            thief.pose.lean = u < 0.5 ? 0.45 : -0.4 * (1 - smooth((u - 0.5) / 0.5) * 0.5);
            thief.pose.squash = u < 0.5 ? 0.88 + thief.pose.y * 0.5 : 0.86;
            thief.pose.eyes = 1.6;
        } else if (getaway === 'moonwalk') {
            // Backwards, gliding, smug: facing the one robbed the whole way.
            thief.yaw = -1.2;
            thief.pose.squash = 1 + Math.sin(u * Math.PI * 6) * 0.05;
            thief.pose.headTilt = Math.sin(u * Math.PI * 3) * 0.2;
            thief.pose.lean = -0.12;
            thief.pose.eyes = 0.3;
        } else if (getaway === 'stagger') {
            // Weighed down: sagging under it, tottering side to side.
            thief.pose.squash = 0.8 + Math.abs(Math.sin(u * Math.PI * 4)) * 0.06;
            thief.pose.tilt = Math.sin(u * Math.PI * 3) * 0.3;
            thief.pose.lean = 0.15;
            thief.pose.y = hops(u, 4, 0.05);
            thief.pose.eyes = 1.3;
        } else {
            thief.pose.y = hops(u, 3, 0.35);
            thief.pose.squash = 0.88 + thief.pose.y * 0.5;
            thief.pose.lean = 0.35;
            thief.pose.eyes = 1.4;
        }
    } else if (flair?.dance && ms - CUT.home > 300) {
        // The steal that locks it: a victory dance, holding it up, over and over till the splash goes.
        const g = ms - CUT.home - 300;
        thief.hands = 1;
        thief.yaw = -0.3;
        thief.pose = poseAt('dance', (g % EMOTES.dance.ms) / EMOTES.dance.ms);
    } else {
        // Home: a landing squash, then smug, holding it up, a little victory bounce.
        const g = ms - CUT.home;
        thief.hands = 1;
        thief.yaw = lerp(1.2, -0.3, smooth(g / 350));
        thief.pose.squash = 1 - 0.3 * Math.sin(Math.PI * clamp01(g / 300)) * (1 - clamp01(g / 300));
        thief.pose.y = g > 400 ? hops(((g - 400) % 900) / 900, 1, 0.12) : 0;
        thief.pose.eyes = 0.35;
        thief.pose.headTilt = g > 300 ? 0.2 : 0;
    }
    return { thief, victim };
}

/** How it ends, for reduced motion (a still): the thief at home holding it up, the one robbed glum. */
function settled(reach: number): CutFrame {
    return {
        thief: { x: reach, yaw: -0.3, pose: { ...REST, eyes: 0.35, headTilt: 0.2 }, hands: 1, reach: 0 },
        victim: { x: -reach - 0.3, yaw: 0.5, pose: { ...REST, eyes: 0.6, nod: 0.3, squash: 0.9 }, hands: 0, reach: 0 },
    };
}

/** An onlooker in the splash's back row, `ms` in: their body, hands, what they're holding, a camera flash (0..1) and a clap (1: hands together). */
export type CrowdFigure = CutFigure & { prop: 'popcorn' | 'phone' | null; flash: number; clap: number };

/**
 * A crowd, not a chorus line: the steal's crowd thing (stealFlair.ts) is the first onlooker's, and each
 * one after does the next (a gasp, popcorn, a photo, a slow clap), each in their own time.
 */
export const crowdMix = (crowd: StealFlair['crowd'], i: number): StealFlair['crowd'] => CROWDS[(CROWDS.indexOf(crowd) + i) % CROWDS.length];
/** How late each one is to react (ms): not all at once. */
export const CROWD_DELAY = [0, 260, 120] as const;

/** The back row's places across the stage (of `reach`), for 1 to 3 onlookers: clear of the two at the front's ends. */
export const crowdSpots = (n: number): number[] => (n >= 3 ? [-0.5, 0.05, 0.55] : n === 2 ? [-0.3, 0.35] : n === 1 ? [0.05] : []);

/**
 * What an onlooker in the splash does (stealFlair.ts's crowd), `ms` in, standing at `x`: watching the
 * thief creep over, then, on the snatch, their thing. A gasp (jump back, hands up); munching popcorn (the
 * whole show, a jolt on the snatch); phones up, flashing on the snatch; a slow clap once the thief is home.
 * `i` (which of them it is) sets how late they are to it, so they're not in lockstep (CROWD_DELAY).
 */
export function crowdAt(ms: number, crowd: StealFlair['crowd'], x: number, i: number, reduced = false): CrowdFigure {
    const f: CrowdFigure = { x, yaw: x > 0 ? -0.45 : 0.45, pose: { ...REST }, hands: 0, reach: 0, prop: null, flash: 0, clap: 0 };
    const t = ms - CROWD_DELAY[i % CROWD_DELAY.length];
    if (reduced) {
        // A still: in the act.
        if (crowd === 'popcorn') { f.prop = 'popcorn'; f.hands = 0.35; f.reach = 0.5; }
        else if (crowd === 'photo') { f.prop = 'phone'; f.hands = 0.8; f.reach = 0.6; }
        else if (crowd === 'slowclap') { f.hands = 0.45; f.reach = 0.5; f.clap = 1; }
        else { f.hands = 0.7; f.pose.eyes = 1.6; }
        return f;
    }
    // Watching, a little sway, eyes on it.
    f.pose.tilt = Math.sin(t / 260 + i) * 0.04;
    f.pose.eyes = t >= CUT.notice ? 1.4 : 1.1;
    const after = t - CUT.yank;
    switch (crowd) {
        case 'gasp':
            if (after >= 0) {
                f.pose = poseAt('gasp', after / EMOTES.gasp.ms);
                // Hands fly up to their face, and stay a while.
                f.hands = smooth(after / 120) * (1 - smooth((after - 1000) / 300));
                f.reach = 0.3;
            }
            break;
        case 'popcorn':
            f.prop = 'popcorn';
            f.hands = 0.35;
            f.reach = 0.5;
            // Munching through it all; a jolt on the snatch (the good bit).
            f.pose = poseAt('popcorn', ((Math.max(0, t) % EMOTES.popcorn.ms) / EMOTES.popcorn.ms) * 0.8 + 0.1);
            if (after >= 0 && after < 300) f.pose.y = Math.sin((after / 300) * Math.PI) * 0.25;
            break;
        case 'photo':
            if (t >= CUT.notice - 250) {
                f.prop = 'phone';
                f.hands = 0.8 * smooth((t - CUT.notice + 250) / 200);
                f.reach = 0.6;
                f.pose = poseAt('photo', clamp01((t - CUT.notice + 250) / EMOTES.photo.ms) * 0.85);
                // Click… click: a flash on the snatch, and another just after.
                for (const at of [0, 380]) if (after >= at && after < at + 160) f.flash = Math.max(f.flash, 1 - (after - at) / 160);
            }
            break;
        case 'slowclap': {
            const home = t - CUT.home;
            if (home >= 0) {
                f.pose = poseAt('slowclap', clamp01(home / EMOTES.slowclap.ms));
                f.hands = 0.45;
                f.reach = 0.5;
                // Clap… clap… clap.
                const k = (home % 700) / 700;
                f.clap = home < 2100 ? (k < 0.15 ? smooth(k / 0.15) : 1 - smooth((k - 0.15) / 0.25)) : 0;
            }
            break;
        }
    }
    return f;
}
