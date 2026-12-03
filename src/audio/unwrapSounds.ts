/**
 * What the unwrap reveal sounds like, gift by gift, as plain data: a list of cues (what to play, and
 * when, in seconds from the reveal's start at normal speed). sfx.ts plays them; this file has no
 * audio in it, so which sounds each shape gets can be tested without a browser.
 *
 * The cues follow what the 3D unwrap shows for each wrapping (unwrap3d/scene.ts, timeline.ts):
 *
 *   box, flat, long, tall  satin ribbon slides off, bow plucks loose, the paper rips, the cardboard lid
 *                          strains (a mallet roll, knocks as it drops back) and flies off
 *   tube                   the same, but a cardboard can: hollow knocks, and its cap comes off with a "pomp"
 *   poster                 a long cardboard tube on its side: like a tube, lower, as its end cap pops off
 *   round                  a hatbox: rounder, lower knocks, and its lid slides off with a whump
 *   lumpy                  only a bow (no ribbon), the paper rips, then the tissue bundle inside rustles as
 *                          it's pushed, and bursts open
 *   bag                    no bow, nothing to tear: lifted, turned over, the tissue tumbles out, and what's
 *                          inside slides out and lands (a clink for something small, a soft flop otherwise)
 *   sack                   the closure comes off (a staple pings, tape peels, a clothespin clacks), the
 *                          rolled top crinkles open and the mouth pops wide, then as a bag, with crumpled paper
 *   card                   the envelope's seal peels off, the flap flutters and opens, the card slides out
 *
 * A box with a box inside (box-in-a-box, or the product's own box) has a smaller box's lid: higher
 * knocks, and the packing paper crinkles as it opens. Out of a bag or sack, that little box lands
 * with a cardboard thump.
 *
 * The 2D reveal (no WebGL) tears paper off a kraft box whatever the shape, so it keeps that sound.
 */

import { FLIP, LID_DROPS, LID_PUSHES } from '../components/unwrap3d/timeline';
import { REVEAL_STAGES } from '../components/giftLook';
import { isBoxy } from '../../shared/wrapDims';
import { insideOf, knownShape, type VisibleWrap, type WrapShape, type WrapSize } from '../../shared/wrap';

/** How a lid (or what stands for one) sounds: cardboard, a tube's can, a hatbox. */
export type LidSound = 'cardboard' | 'can' | 'hatbox';
/** What lands when it drops out of a bag or sack. */
export type LandSound = 'box' | 'thud' | 'clink' | 'soft';
export type SackClosure = 'staple' | 'tape' | 'clip';

export type UnwrapCue = {
    cue:
        | 'rise' | 'ribbon' | 'bow' | 'seal' | SackClosure
        | 'tear' | 'unroll' | 'sackOpen'
        | 'tension' | 'roll' | 'knock' | 'wobble' | 'flutter' | 'whoosh' | 'lift' | 'spill'
        | 'lidOff' | 'burst' | 'cardSlide' | 'packing' | 'land' | 'fanfare';
    /** Seconds from the start of the reveal, at normal speed. */
    at: number;
    /** How long it runs (a roll, a rise, an unroll), seconds at normal speed. */
    dur?: number;
    /** Higher for smaller things (1: a big box). */
    pitch?: number;
    /** 0 to 1: how hard (a push that grows). */
    loud?: number;
    lid?: LidSound;
    land?: LandSound;
    /** What drops out of a bag (tissue) or a sack (crumpled paper). */
    what?: 'tissue' | 'paper';
};

/** What the sound needs to know about a gift: all of it seen by everyone (no weight or rattle). */
export type UnwrapSoundGift = {
    shape: WrapShape;
    /** The box (or thing) that's under the wrapping. */
    inside: { kind: ReturnType<typeof insideOf>['kind']; size: WrapSize };
    closure?: SackClosure;
};

export function unwrapSoundGift(wrap: VisibleWrap | undefined, closure?: SackClosure): UnwrapSoundGift {
    const shape = knownShape(wrap?.shape);
    const inside = insideOf(wrap);
    return { shape, inside: { kind: inside.kind, size: inside.size }, ...(shape === 'sack' ? { closure: closure ?? 'staple' } : {}) };
}

/** Smaller things sound higher. */
const SIZE_PITCH: Record<WrapSize, number> = { pocket: 1.35, shoebox: 1.12, big: 1, huge: 0.86 };
const SHAPE_PITCH: Partial<Record<WrapShape, number>> = { flat: 1.15, longbox: 0.9, tallbox: 0.95, poster: 0.85 };

const s = (ms: number) => ms / 1000;
const UNTIE = s(REVEAL_STAGES.untie), PAPER = s(REVEAL_STAGES.paper), LID = s(REVEAL_STAGES.lid), OPEN = s(REVEAL_STAGES.open);
const STRAIN = OPEN - LID;
/** A breath of quiet before it opens: the roll stops this much short. */
const HUSH = 0.22;

/** The 2D reveal's score (and reduced motion's): paper off a kraft box whatever the shape. */
function flatPlan(short: boolean): UnwrapCue[] {
    if (short) return [{ cue: 'lidOff', at: 0, lid: 'cardboard', pitch: 1 }, { cue: 'fanfare', at: 0 }];
    return [
        { cue: 'rise', at: 0 },
        { cue: 'ribbon', at: UNTIE },
        { cue: 'bow', at: UNTIE + 0.42 },
        { cue: 'tear', at: PAPER },
        { cue: 'tension', at: LID, dur: STRAIN },
        { cue: 'roll', at: LID, dur: STRAIN - HUSH, pitch: 1, lid: 'cardboard' },
        // The 2D lid's knocks (its own keyframes, UnwrapReveal's LID).
        ...[0.28, 0.6, 0.95].map((k, i) => ({ cue: 'knock' as const, at: LID + STRAIN * k, pitch: 1, lid: 'cardboard' as const, loud: 0.5 + i * 0.25 })),
        { cue: 'whoosh', at: OPEN - 1.1, dur: 1.08 },
        { cue: 'lidOff', at: OPEN, lid: 'cardboard', pitch: 1 },
        { cue: 'fanfare', at: OPEN },
    ];
}

/**
 * The cues for a gift's unwrap. `gift` null: the 2D reveal's. `short`: reduced motion, just the open.
 * Sorted by time.
 */
export function unwrapSoundPlan(gift: UnwrapSoundGift | null, short = false): UnwrapCue[] {
    if (!gift || short) return flatPlan(short);
    const { shape, inside } = gift;
    const boxInside = inside.kind === 'nested' || inside.kind === 'product';
    const flips = shape === 'bag' || shape === 'sack';
    const cues: UnwrapCue[] = [{ cue: 'rise', at: 0 }];

    // Untie: what comes off first.
    if (isBoxy(shape) || shape === 'tube' || shape === 'poster' || shape === 'round') cues.push({ cue: 'ribbon', at: UNTIE }, { cue: 'bow', at: UNTIE + 0.05 });
    else if (shape === 'lumpy') cues.push({ cue: 'bow', at: UNTIE + 0.05 }); // a bow on the lump, no ribbon round it
    else if (shape === 'card') cues.push({ cue: 'seal', at: UNTIE });
    else if (shape === 'sack') cues.push({ cue: gift.closure ?? 'staple', at: UNTIE + 0.05 });
    // (A gift bag has no bow: nothing comes off.)

    // The paper: torn off, or (a sack) its top unrolled and pulled open. A bag and an envelope have no paper.
    if (shape === 'sack') cues.push({ cue: 'unroll', at: PAPER, dur: s(FLIP.unrollMs) }, { cue: 'sackOpen', at: PAPER + s(FLIP.unrollMs) * 0.8 });
    else if (!flips && shape !== 'card') cues.push({ cue: 'tear', at: PAPER });

    // The strain: a rising tone under it all.
    cues.push({ cue: 'tension', at: LID, dur: STRAIN });
    const drops = LID_DROPS.map(k => LID + STRAIN * k), pushes = LID_PUSHES.map(k => LID + STRAIN * k);
    if (flips) {
        // No lid: it's lifted, turned over, and what's inside drops out.
        const what = shape === 'bag' ? 'tissue' : 'paper';
        cues.push({ cue: 'lift', at: s(FLIP.tipFrom), dur: s(FLIP.tipTo - FLIP.tipFrom), what });
        for (let i = 0; i < 3; i++) cues.push({ cue: 'spill', at: s(FLIP.tossFrom + i * FLIP.tossGap), what, loud: 1 - i * 0.2 });
        const land: LandSound = boxInside ? 'box' : inside.size === 'pocket' ? 'clink' : shape === 'bag' ? 'soft' : 'thud';
        cues.push({ cue: 'land', at: OPEN, land, pitch: SIZE_PITCH[inside.size] });
    } else if (shape === 'card') {
        // The envelope's flap lifts with each push, then swings open and the card slides out.
        pushes.forEach((at, i) => cues.push({ cue: 'flutter', at, loud: 0.5 + i * 0.25 }));
        cues.push({ cue: 'cardSlide', at: OPEN });
    } else if (shape === 'lumpy' && !boxInside) {
        // A bundle of tissue, pushed from inside, then it bursts.
        pushes.forEach((at, i) => cues.push({ cue: 'wobble', at, loud: 0.5 + i * 0.25 }));
        cues.push({ cue: 'whoosh', at: OPEN - 1.1, dur: 1.08 }, { cue: 'burst', at: OPEN });
    } else {
        const lid: LidSound = boxInside ? 'cardboard' : shape === 'tube' || shape === 'poster' ? 'can' : shape === 'round' ? 'hatbox' : 'cardboard';
        const pitch = boxInside ? SIZE_PITCH[inside.size] * 1.08 : (SHAPE_PITCH[shape] ?? 1);
        cues.push({ cue: 'roll', at: LID, dur: STRAIN - HUSH, pitch, lid });
        drops.forEach((at, i) => cues.push({ cue: 'knock', at, pitch, lid, loud: 0.5 + i * 0.25 }));
        cues.push({ cue: 'whoosh', at: OPEN - 1.1, dur: 1.08 }, { cue: 'lidOff', at: OPEN, lid, pitch });
        if (boxInside) cues.push({ cue: 'packing', at: OPEN + 0.08 });
    }
    cues.push({ cue: 'fanfare', at: OPEN });
    return cues.sort((a, b) => a.at - b.at);
}
