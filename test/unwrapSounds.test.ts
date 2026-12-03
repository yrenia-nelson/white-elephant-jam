import { describe, expect, it } from 'vitest';
import { unwrapSoundGift, unwrapSoundPlan, type UnwrapCue } from '../src/audio/unwrapSounds';
import { plansFor } from '../src/components/unwrap3d/recipe';
import { FLIP, LID, OPEN, PAPER, UNTIE } from '../src/components/unwrap3d/timeline';
import { REVEAL_TOTAL_MS } from '../src/components/giftLook';
import { WRAP_SHAPES, type VisibleWrap, type WrapShape } from '../shared/wrap';

const plan = (wrap: VisibleWrap, closure?: 'staple' | 'tape' | 'clip') => unwrapSoundPlan(unwrapSoundGift(wrap, closure));
const cues = (p: UnwrapCue[]) => p.map(c => c.cue);
const one = (p: UnwrapCue[], cue: UnwrapCue['cue']) => {
    const found = p.filter(c => c.cue === cue);
    expect(found).toHaveLength(1);
    return found[0];
};
const sec = (ms: number) => ms / 1000;

// Each wrapping's unwrap sounds like what the 3D unwrap shows (unwrap3d/scene.ts).
describe('unwrap sounds, shape by shape', () => {
    it('every shape: rises in, a rising tone while it strains, and the fanfare as it opens; in time order, inside the reveal', () => {
        for (const shape of WRAP_SHAPES) {
            const p = plan({ size: 'shoebox', shape });
            expect(cues(p)).toEqual(expect.arrayContaining(['rise', 'tension', 'fanfare']));
            expect(one(p, 'fanfare').at).toBe(sec(OPEN));
            for (let i = 1; i < p.length; i++) expect(p[i].at).toBeGreaterThanOrEqual(p[i - 1].at);
            // Web Audio can't start a sound before now, and none should outlast the reveal.
            for (const c of p) expect(c.at - (c.cue === 'land' ? 0.22 : c.cue === 'wobble' ? 0.06 : 0)).toBeGreaterThanOrEqual(0);
            for (const c of p) expect(c.at + (c.dur ?? 0)).toBeLessThan(sec(REVEAL_TOTAL_MS));
        }
    });

    it('paper tears only where the 3D unwrap tears paper, and a ribbon slides only where there is one', () => {
        for (const shape of WRAP_SHAPES) {
            const parts = plansFor({ shape, seed: 1, quality: 'high' }).map(x => x.part);
            const p = cues(plan({ size: 'shoebox', shape }));
            expect([shape, p.includes('tear')]).toEqual([shape, parts.includes('paper')]);
            expect([shape, p.includes('ribbon')]).toEqual([shape, parts.includes('ribbon')]);
        }
    });

    it.each(['box', 'flat', 'longbox', 'tallbox'] as const)('%s: ribbon, bow, tear, a cardboard lid that strains and flies off', shape => {
        const p = plan({ size: 'big', shape });
        expect(cues(p)).toEqual(expect.arrayContaining(['ribbon', 'bow', 'tear', 'roll', 'knock', 'whoosh', 'lidOff']));
        expect(one(p, 'ribbon').at).toBe(sec(UNTIE));
        expect(one(p, 'tear').at).toBe(sec(PAPER));
        expect(one(p, 'lidOff')).toMatchObject({ at: sec(OPEN), lid: 'cardboard' });
        // Three knocks, as the lid drops back after each of its three pushes, each harder.
        const knocks = p.filter(c => c.cue === 'knock');
        expect(knocks).toHaveLength(3);
        for (const k of knocks) expect(k.at).toBeGreaterThan(sec(LID));
        expect(knocks[2].loud).toBeGreaterThan(knocks[0].loud!);
        expect(cues(p)).not.toContain('packing');
    });

    it('a flat box sounds a little higher than a long one', () => {
        expect(one(plan({ size: 'big', shape: 'flat' }), 'lidOff').pitch).toBeGreaterThan(one(plan({ size: 'big', shape: 'longbox' }), 'lidOff').pitch!);
    });

    it('tube: a cardboard can, hollow knocks, and its cap pops off', () => {
        const p = plan({ size: 'shoebox', shape: 'tube' });
        expect(cues(p)).toEqual(expect.arrayContaining(['ribbon', 'bow', 'tear', 'roll']));
        expect(one(p, 'lidOff').lid).toBe('can');
        for (const k of p.filter(c => c.cue === 'knock')) expect(k.lid).toBe('can');
    });

    it('round: a hatbox lid', () => {
        const p = plan({ size: 'big', shape: 'round' });
        expect(cues(p)).toEqual(expect.arrayContaining(['ribbon', 'bow', 'tear']));
        expect(one(p, 'lidOff').lid).toBe('hatbox');
    });

    it('lumpy: a bow but no ribbon, the paper tears, then a tissue bundle rustles and bursts (no lid, no knocks)', () => {
        const p = cues(plan({ size: 'shoebox', shape: 'lumpy' }));
        expect(p).toEqual(expect.arrayContaining(['bow', 'tear', 'wobble', 'burst']));
        for (const no of ['ribbon', 'roll', 'knock', 'lidOff'] as const) expect(p).not.toContain(no);
        expect(p.filter(c => c === 'wobble')).toHaveLength(3);
    });

    it('bag: no bow, no ribbon, no tearing and no lid; lifted, tissue tumbles out, and what was inside lands', () => {
        const p = plan({ size: 'shoebox', shape: 'bag' });
        for (const no of ['ribbon', 'bow', 'tear', 'roll', 'knock', 'lidOff', 'whoosh', 'unroll'] as const) expect(cues(p)).not.toContain(no);
        expect(one(p, 'lift')).toMatchObject({ at: sec(FLIP.tipFrom), what: 'tissue' });
        const spills = p.filter(c => c.cue === 'spill');
        expect(spills.map(c => c.at)).toEqual([0, 1, 2].map(i => sec(FLIP.tossFrom + i * FLIP.tossGap)));
        for (const sp of spills) expect(sp.what).toBe('tissue');
        // A soft thing usually: a flop. A pocket-sized one clinks.
        expect(one(p, 'land')).toMatchObject({ at: sec(OPEN), land: 'soft' });
        expect(one(plan({ size: 'pocket', shape: 'bag' }), 'land').land).toBe('clink');
    });

    it('sack: its closure comes off (staple pings, tape peels, clothespin clacks), the top unrolls and pops open, crumpled paper spills, no tearing', () => {
        for (const closure of ['staple', 'tape', 'clip'] as const) {
            const p = plan({ size: 'shoebox', shape: 'sack' }, closure);
            expect(cues(p)).toContain(closure);
            for (const other of ['staple', 'tape', 'clip'].filter(c => c !== closure)) expect(cues(p)).not.toContain(other);
            for (const no of ['ribbon', 'bow', 'tear', 'roll', 'knock', 'lidOff', 'whoosh'] as const) expect(cues(p)).not.toContain(no);
            expect(one(p, 'unroll')).toMatchObject({ at: sec(PAPER), dur: sec(FLIP.unrollMs) });
            expect(one(p, 'sackOpen').at).toBeLessThan(sec(PAPER + FLIP.unrollMs));
            expect(one(p, 'lift').what).toBe('paper');
            for (const sp of p.filter(c => c.cue === 'spill')) expect(sp.what).toBe('paper');
        }
        // A staple by default (an older page's look).
        expect(cues(plan({ size: 'shoebox', shape: 'sack' }))).toContain('staple');
        // What's in it lands: a pocket-sized thing clinks, a bigger one thuds.
        expect(one(plan({ size: 'pocket', shape: 'sack' }), 'land').land).toBe('clink');
        expect(one(plan({ size: 'shoebox', shape: 'sack' }), 'land').land).toBe('thud');
    });

    it('IOU card: the seal peels, the flap flutters, the card slides out; no ribbon, paper or lid', () => {
        const p = plan({ size: 'pocket', shape: 'card' });
        expect(one(p, 'seal').at).toBe(sec(UNTIE));
        expect(p.filter(c => c.cue === 'flutter')).toHaveLength(3);
        expect(one(p, 'cardSlide').at).toBe(sec(OPEN));
        for (const no of ['ribbon', 'bow', 'tear', 'roll', 'knock', 'lidOff', 'land'] as const) expect(cues(p)).not.toContain(no);
    });

    it('box-in-a-box: a smaller box inside, higher knocks, and packing paper as it opens', () => {
        const outer = plan({ size: 'huge', shape: 'box' });
        const nested = plan({ size: 'huge', shape: 'box', nested: true });
        expect(one(nested, 'lidOff').pitch).toBeGreaterThan(one(outer, 'lidOff').pitch!);
        expect(one(nested, 'packing').at).toBeGreaterThan(sec(OPEN));
        expect(cues(outer)).not.toContain('packing');
    });

    it("what's inside: a product's own box inside a tube, a round box or a lumpy wrap is a cardboard box's lid", () => {
        for (const shape of ['tube', 'round', 'lumpy'] as const) {
            const p = plan({ size: 'big', shape, inside: { size: 'shoebox', shape: 'box' } });
            expect(one(p, 'lidOff').lid).toBe('cardboard');
            expect(cues(p)).toContain('packing');
            expect(cues(p)).not.toContain('burst');
        }
    });

    it('a bag or sack with a little box inside: the box lands with a cardboard thump', () => {
        for (const shape of ['bag', 'sack'] as const) {
            expect(one(plan({ size: 'shoebox', shape, inside: { size: 'pocket', shape: 'box' } }), 'land').land).toBe('box');
            expect(one(plan({ size: 'shoebox', shape, nested: true }), 'land').land).toBe('box');
        }
    });

    it('the flat (2D) reveal tears paper off a kraft box whatever the shape, and reduced motion is just the open', () => {
        expect(cues(unwrapSoundPlan(null))).toEqual(['rise', 'ribbon', 'bow', 'tear', 'tension', 'roll', 'knock', 'knock', 'knock', 'whoosh', 'lidOff', 'fanfare']);
        expect(unwrapSoundPlan(null, true)).toEqual([{ cue: 'lidOff', at: 0, lid: 'cardboard', pitch: 1 }, { cue: 'fanfare', at: 0 }]);
        expect(unwrapSoundPlan(unwrapSoundGift({ size: 'shoebox', shape: 'bag' }), true)).toEqual(unwrapSoundPlan(null, true));
    });

    it('an unknown shape (a newer server) sounds like a box', () => {
        expect(plan({ size: 'shoebox', shape: 'blimp' as WrapShape })).toEqual(plan({ size: 'shoebox', shape: 'box' }));
    });
});
