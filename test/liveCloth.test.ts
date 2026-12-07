import { describe, expect, it } from 'vitest';
import { LIVE, buildLiveBoxWrap, buildLiveWrap, liveSolid, liveDone, liveFade, liveFinish, liveGrab, liveProgress, liveStart, liveStep, type LiveState } from '../src/components/unwrap3d/liveCloth';
import { LOOSE_DIMS, LUMP, POSTER, TUBE, solidFor } from '../src/components/unwrap3d/recipe';

// Tearing a box's paper off yourself, live: it tears where it's pulled, not along lines worked out ahead.
const FRAME = 1000 / 60;
const box = () => liveStart(buildLiveBoxWrap(0.9, 0.75, 0.9, 3, 0.13), solidFor('box'));
/** The point on the paper nearest a spot. */
const nearest = (s: LiveState, x: number, y: number, z: number) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i < s.p.length / 3; i++) {
        const d = Math.hypot(s.p[i * 3] - x, s.p[i * 3 + 1] - y, s.p[i * 3 + 2] - z);
        if (d < bd) { bd = d; best = i; }
    }
    return best;
};
/** Grab the paper at a spot and pull it `by` over a second, then let go. */
const pull = (s: LiveState, at: [number, number, number], by: [number, number, number]) => {
    const i = nearest(s, ...at);
    const from = [s.p[i * 3], s.p[i * 3 + 1], s.p[i * 3 + 2]];
    for (let f = 1; f <= 60; f++) {
        liveGrab(s, i, [from[0] + by[0] * f / 60, from[1] + by[1] * f / 60, from[2] + by[2] * f / 60]);
        liveStep(s, FRAME);
    }
    liveGrab(s, null);
};
/** The torn edges (by the lattice points they run between), and where they are on average. */
const torn = (s: LiveState) => {
    const w = s.wrap, edges = new Set<string>();
    let x = 0, z = 0, n = 0;
    for (let l = 0; l < w.a.length; l++) if (w.kind[l] === 2 && !s.alive[l]) {
        edges.add(`${w.lattice[w.a[l]]}`);
        x += w.sheet.rest[w.a[l] * 3]; z += w.sheet.rest[w.a[l] * 3 + 2]; n++;
    }
    return { edges, x: x / n, z: z / n };
};

describe('live paper', () => {
    it('is one untorn sheet over the top and sides, every square welded to its neighbours, the bottom taped', () => {
        const s = box();
        const w = s.wrap;
        expect(w.sheet.rest.length / 3).toBe(w.cells * 4);
        expect(w.sheet.tris!.length).toBe(w.cells * 6);
        const welds = [...w.kind].filter(k => k === 2).length;
        expect(welds).toBeGreaterThan(w.cells * 3); // about two edges a square, two welds an edge
        for (let l = 0; l < w.a.length; l++) if (w.kind[l] === 2) expect(w.partner[w.partner[l]]).toBe(l);
        expect(w.taped.length).toBeGreaterThan(0);
        for (const t of w.taped) expect(w.sheet.rest[t * 3 + 1]).toBeCloseTo(0, 5);
    });

    it('left alone, it stays on: nothing tears, nothing comes off', () => {
        const s = box();
        for (let f = 0; f < 120; f++) liveStep(s, FRAME);
        expect(s.torn).toBe(0);
        expect(liveProgress(s)).toBe(0);
        expect(liveFade(s)).toBe(1);
    });

    it('tears where it is pulled: pulled at on one side or the other, it tears on that side', () => {
        const right = box(), left = box();
        pull(right, [0.3, 0.8, 0], [0.7, 0.6, 0]);
        pull(left, [-0.3, 0.8, 0], [-0.7, 0.6, 0]);
        const r = torn(right), l = torn(left);
        expect(right.torn).toBeGreaterThan(3);
        expect(left.torn).toBeGreaterThan(3);
        expect(r.x).toBeGreaterThan(l.x + 0.2);
        // Not the same tears turned round: different edges.
        expect([...r.edges].filter(e => l.edges.has(e)).length).toBeLessThan(Math.min(r.edges.size, l.edges.size));
        expect(liveProgress(right)).toBeGreaterThan(0.05);
    });

    it('the same pull tears it the same way (a gift tears the same for the same hands)', () => {
        const a = box(), b = box();
        pull(a, [0, 0.8, 0.3], [0, 0.7, 0.6]);
        pull(b, [0, 0.8, 0.3], [0, 0.7, 0.6]);
        expect([...torn(a).edges]).toEqual([...torn(b).edges]);
    });

    it('a tear runs along: no more than a few edges a step', () => {
        const s = box();
        const i = nearest(s, 0, 0.8, 0);
        liveGrab(s, i, [0, 2.5, 0]); // a hard yank
        const tore = liveStep(s, FRAME);
        expect(tore).toBeLessThanOrEqual(LIVE.tearsPerStep * LIVE.maxSteps);
    });

    it('"Open it for me" pulls off what is left in a few pieces, and it fades and is done', () => {
        const s = box();
        pull(s, [0.3, 0.8, 0], [0.5, 0.5, 0]);
        liveFinish(s);
        expect(s.hands.length).toBeGreaterThan(1);
        expect(s.pinned.every(p => p === 0)).toBe(true);
        let frames = 0;
        while (!liveDone(s) && frames < 300) { liveStep(s, FRAME); frames++; }
        expect(liveDone(s)).toBe(true);
        expect(frames * FRAME).toBeLessThan(2000);
        expect(liveFade(s)).toBe(0);
        expect(liveProgress(s)).toBeGreaterThan(0.6);
    });

    it('finished for you on a slow device, it keeps time (torn by hand, a slow frame just runs slow)', () => {
        const slow = 200;
        const byHand = box(), ms0 = byHand.ms;
        liveStep(byHand, slow);
        expect(byHand.ms - ms0).toBeCloseTo(LIVE.maxSteps * LIVE.stepMs);
        const s = box();
        liveFinish(s);
        let frames = 0;
        while (!liveDone(s) && frames < 100) { liveStep(s, slow); frames++; }
        expect(liveDone(s)).toBe(true);
        expect(frames * slow).toBeLessThan(2500);
    });

    describe('round a tube, a hatbox, a lump or a poster tube', () => {
        const make = (shape: 'tube' | 'round' | 'lumpy' | 'poster') => liveStart(buildLiveWrap({ make: shape, seed: 3 }, 0.13, LOOSE_DIMS), liveSolid({ make: shape, seed: 3 }, solidFor(shape), LOOSE_DIMS));
        // Somewhere on its side, and out from there.
        const side: Record<string, { at: [number, number, number]; by: [number, number, number] }> = {
            tube: { at: [0, TUBE.body * 0.6, TUBE.r], by: [0.2, 0.3, 0.9] },
            round: { at: [0, 0.3, 0.5], by: [0.2, 0.3, 0.9] },
            lumpy: { at: [0, LUMP.cy, LUMP.rz], by: [0.2, 0.3, 0.9] },
            poster: { at: [0, POSTER.r * 2, 0], by: [0.2, 0.9, 0.3] },
        };
        for (const shape of ['tube', 'round', 'lumpy', 'poster'] as const) {
            it(`${shape}: right round it, welded all the way (the last squares to the first), facing out; stays on; tears where pulled; finishes`, () => {
                const s = make(shape);
                const w = s.wrap;
                expect(w.cells).toBeGreaterThan(40);
                expect(w.sheet.tris!.length).toBe(w.cells * 6);
                // Every square's front faces out (away from the middle of the gift, roughly).
                const rest = w.sheet.rest, P = (i: number) => [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
                let outward = 0;
                for (let c = 0; c < w.cells; c++) {
                    const [a, b, d] = w.sheet.tris!.slice(c * 6, c * 6 + 3).map(P);
                    const e1 = b.map((v, k) => v - a[k]), e2 = d.map((v, k) => v - a[k]);
                    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
                    const out = shape === 'poster' ? [0, a[1] - POSTER.r, a[2]] : [a[0], 0, a[2]];
                    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0) outward++;
                }
                expect(outward / w.cells).toBeGreaterThan(0.9);
                // No open seam: every square's welded on both sides round it.
                const welds = [...w.kind].filter(k => k === 2).length;
                expect(welds).toBeGreaterThan(w.cells * 3.5);
                expect(w.taped.length).toBeGreaterThan(4);

                for (let f = 0; f < 120; f++) liveStep(s, FRAME);
                expect(s.torn).toBe(0);
                expect(liveProgress(s)).toBe(0);

                pull(s, side[shape].at, side[shape].by);
                expect(s.torn).toBeGreaterThan(2);
                expect(liveProgress(s)).toBeGreaterThan(0.02);
                // Where it tore: on the side it was pulled.
                const t = torn(s);
                if (shape === 'poster') expect(t.edges.size).toBeGreaterThan(0);
                else expect(t.z).toBeGreaterThan(0);

                liveFinish(s);
                for (let f = 0; f < 200 && !liveDone(s); f++) liveStep(s, FRAME);
                expect(liveDone(s)).toBe(true);
                for (const v of s.p) expect(Number.isFinite(v)).toBe(true);
            });
        }
    });
});
