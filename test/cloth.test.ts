import { describe, expect, it } from 'vitest';
import * as cloth from '../src/components/unwrap3d/cloth';
import { CLOTH_STEPS, RIBBON_WINDOW, buildBoxWrap, buildRibbons, clothAt, simulate, type ClothBox, type Sheet } from '../src/components/unwrap3d/cloth';
import { LID, PAPER } from '../src/components/unwrap3d/timeline';

// The 3D unwrap prototype's paper (dev room): a small cloth simulation, run ahead of time.
const [w, h, d] = [0.9, 0.75, 0.9];
const box = { hx: 0.408, hz: 0.408, top: 0.68 };
const sheets = [buildBoxWrap(w, h, d, 3)];
const frames = simulate(sheets, box);

describe('paper cloth', () => {
    it('starts wrapped round the box, and every step is recorded', () => {
        expect(frames[0]).toHaveLength(CLOTH_STEPS + 1);
        expect(Array.from(frames[0][0])).toEqual(Array.from(sheets[0].rest));
    });
    it('is the same every time, and plays back between steps', () => {
        expect(simulate(sheets, box)[0][CLOTH_STEPS]).toEqual(frames[0][CLOTH_STEPS]);
        const out = new Float32Array(sheets[0].rest.length);
        expect(Array.from(clothAt(frames[0], PAPER - 500, out))).toEqual(Array.from(sheets[0].rest));
        expect(Array.from(clothAt(frames[0], LID + 500, out))).toEqual(Array.from(frames[0][CLOTH_STEPS]));
    });
});

describe('ribbon cloth', () => {
    const strips = buildRibbons(w, h, d, 0.15, 0.018);
    const runs = simulate(strips, { hx: w / 2, hz: d / 2, top: h }, RIBBON_WINDOW);
    it('starts tied round the box, both ways, cut at the knot on top', () => {
        for (const st of strips) {
            const first = st.rest.slice(0, 3), last = st.rest.slice(-6, -3);
            expect(first[1]).toBeGreaterThan(h);
            expect(first[1]).toBeLessThan(h + 0.06);
            expect(Math.hypot(first[0] - last[0], first[2] - last[2])).toBeLessThan(0.1);
        }
    });
    it('slithers off: by the time the paper tears, none of it is on the box', () => {
        for (const run of runs) {
            const end = run[run.length - 1];
            let onBox = 0;
            for (let k = 0; k < end.length; k += 3) if (Math.abs(end[k]) < w / 2 && Math.abs(end[k + 2]) < d / 2 && end[k + 1] > 0 && end[k + 1] < h + 0.06) onBox++;
            expect(onBox).toBe(0);
        }
    });
    it("is ribbon: it doesn't stretch much along its length", () => {
        for (const [n, st] of strips.entries()) for (const f of runs[n]) for (let j = 0; j < st.nv; j++) {
            const a = j * 6, b = a + 6;
            const rest = Math.hypot(st.rest[b] - st.rest[a], st.rest[b + 1] - st.rest[a + 1], st.rest[b + 2] - st.rest[a + 2]);
            expect(Math.hypot(f[b] - f[a], f[b + 1] - f[a + 1], f[b + 2] - f[a + 2]) / rest).toBeLessThan(1.3);
        }
    });
});

// Every shape, torn many different ways: the wrapping always comes off cleanly and in time.
// Eight seeds per shape, each checked frame by frame: ~2.5 s for a box locally, more on CI.
describe('every gift shape, torn many ways', { timeout: 30_000 }, () => {
    const { buildTubeSheets, buildLumpySheets, buildTissue, buildTubeRibbon, vary } = cloth;
    type Case = { name: string; sheets: (seed: number) => Sheet[]; solid: ClothBox };
    const cases: Case[] = [
        { name: 'box', sheets: seed => [cloth.buildBoxWrap(0.9, 0.75, 0.9, seed)], solid: { hx: 0.408, hz: 0.408, top: 0.68 } },
        { name: 'flat', sheets: seed => [cloth.buildBoxWrap(1.3, 0.3, 0.95, seed)], solid: { hx: 0.576, hz: 0.429, top: 0.3 * 0.8 + 0.06 } },
        { name: 'tube', sheets: seed => buildTubeSheets(0.32, 1.0, 0.17, 1.32, seed), solid: { hx: 0.282, hz: 0.282, top: 0.96, round: true } },
        { name: 'lumpy', sheets: seed => buildLumpySheets(0.605, 0.44, 0.55, 0.45, seed), solid: { hx: 0.36, hz: 0.36, top: 0.7, bottom: 0.2, round: true } },
        { name: 'bag tissue', sheets: () => buildTissue(0.85, 0.5, 0.665, 1.2), solid: { hx: 0.375, hz: 0.2, top: 0.52 } },
    ];
    const BUDGET_MS = 400;
    /** How much slower this machine is right now than a quiet one (at least 1): a fixed loop, ~36 ms quiet. */
    const slowness = () => {
        const a = new Float64Array(100_000);
        const t = performance.now();
        for (let r = 0; r < 600; r++) for (let i = 0; i < a.length; i++) a[i] = a[i] * 0.999 + Math.sqrt(i + r);
        return Math.max(1, (performance.now() - t) / 40) + (a[1] < 0 ? 1 : 0);
    };
    const inside = (b: ClothBox, x: number, y: number, z: number) => (b.round ? Math.hypot(x, z) < b.hx - 0.02 : Math.abs(x) < b.hx - 0.02 && Math.abs(z) < b.hz - 0.02) && y > (b.bottom ?? 0) + 0.02 && y < b.top - 0.02;
    for (const c of cases) it(`${c.name}: comes off, stays out of what's inside, hardly stretches`, () => {
        let slowest = 0;
        for (const seed of [0, 1, 2, 3, 7, 13, 29, 40]) {
            const sheets = vary(c.sheets(seed), seed);
            const t = performance.now();
            const runs = cloth.simulate(sheets, c.solid);
            let ms = performance.now() - t;
            // Timed on a shared machine (other test files run alongside, and a busy one runs everything
            // slower): over budget, it's timed twice more, each scaled to how slow the machine is just
            // then, and its best counts. Truly slower code is slow every time, on any machine.
            for (let retry = 0; retry < 2 && ms >= BUDGET_MS; retry++) {
                const again = vary(c.sheets(seed), seed);
                const t2 = performance.now();
                cloth.simulate(again, c.solid);
                ms = Math.min(ms, (performance.now() - t2) / slowness());
            }
            slowest = Math.max(slowest, ms);
            sheets.forEach((s, i) => {
                const frames = runs[i], end = frames[frames.length - 1];
                let moved = 0;
                for (let k = 0; k < end.length; k += 3) moved += Math.hypot(end[k] - s.rest[k], end[k + 1] - s.rest[k + 1], end[k + 2] - s.rest[k + 2]);
                expect(moved / (end.length / 3), `seed ${seed} sheet ${i} moved`).toBeGreaterThan(0.25);
                for (const f of frames) for (let k = 0; k < f.length; k += 3) expect(inside(c.solid, f[k], f[k + 1], f[k + 2]), `seed ${seed} inside`).toBe(false);
                const structural = cloth.linksOf(s).filter(l => l.k === 1 && l.rest > 0);
                let worst = 0;
                for (const [fi, f] of frames.entries()) for (const l of structural) {
                    if (l.cut !== undefined && l.cut <= cloth.CLOTH_FROM + fi * cloth.CLOTH_STEP_MS) continue; // torn by then
                    const a = l.a * 3, b = l.b * 3;
                    worst = Math.max(worst, Math.hypot(f[b] - f[a], f[b + 1] - f[a + 1], f[b + 2] - f[a + 2]) / l.rest);
                }
                expect(worst, `seed ${seed} stretch`).toBeLessThan(1.3);
            });
        }
        // Cheap enough: it runs once, in a worker, while the gift flies in (a guard against it getting much slower).
        expect(slowest).toBeLessThan(BUDGET_MS);
    });
    it('the tube ribbon slides off over the neck before the paper tears, torn any way', () => {
        for (const seed of [0, 1, 5, 19]) {
            const strips = vary([buildTubeRibbon(0.338, 0.62, 0.15)], seed);
            const end = cloth.simulate(strips, { hx: 0.32, hz: 0.32, top: 1.0, round: true }, cloth.RIBBON_WINDOW)[0].at(-1)!;
            for (let k = 0; k < end.length; k += 3) expect(Math.hypot(end[k], end[k + 2]) < 0.32 && end[k + 1] > 0 && end[k + 1] < 1.0, `seed ${seed}`).toBe(false);
        }
    });
    it('box ribbons come off before the paper tears, torn any way', () => {
        for (const seed of [1, 5, 19, 33]) {
            for (const end of cloth.simulate(vary(cloth.buildRibbons(0.9, 0.75, 0.9, 0.15, 0.018), seed), { hx: 0.45, hz: 0.45, top: 0.75 }, cloth.RIBBON_WINDOW).map(r => r.at(-1)!)) {
                for (let k = 0; k < end.length; k += 3) expect(Math.abs(end[k]) < 0.45 && Math.abs(end[k + 2]) < 0.45 && end[k + 1] > 0 && end[k + 1] < 0.81, `seed ${seed}`).toBe(false);
            }
        }
    });
    it('a box rip runs along (it is not there all at once), and takes no paper away', () => {
        const wrap = cloth.buildBoxWrap(0.9, 0.75, 0.9, 5);
        const welds = wrap.links!.filter(l => l.rest === 0);
        const snaps = welds.map(l => l.cut!);
        expect(Math.min(...snaps)).toBe(cloth.CLOTH_FROM);
        expect(Math.max(...snaps) - Math.min(...snaps)).toBeGreaterThan(150);
        // No triangle is lost to a rip: every square of the paper is there, torn or not.
        expect(wrap.tris!.length).toBe(cloth.buildBoxWrap(0.9, 0.75, 0.9, 9).tris!.length);
        // Each hand takes hold only once the tear has freed its piece there.
        for (const hd of wrap.hands!) for (const i of hd.idx) {
            const snapped = Math.min(...welds.filter(l => l.a === i || l.b === i).map(l => l.cut!));
            expect(hd.start).toBeGreaterThanOrEqual(snapped);
        }
        // Until the weld snaps, the two sides of a tear are one sheet: their points stay together.
        const frames = cloth.simulate([wrap], { hx: 0.408, hz: 0.408, top: 0.68 });
        for (const l of welds) frames[0].forEach((f, fi) => {
            if (cloth.CLOTH_FROM + fi * cloth.CLOTH_STEP_MS >= l.cut!) return;
            expect(Math.hypot(f[l.b * 3] - f[l.a * 3], f[l.b * 3 + 1] - f[l.a * 3 + 1], f[l.b * 3 + 2] - f[l.a * 3 + 2])).toBeLessThan(0.02);
        });
    });
    it('a box tears its own way: different rips (and pieces) for different gifts, the same for the same gift', () => {
        const shapes = new Set<string>();
        for (let seed = 1; seed <= 12; seed++) {
            const wrap = cloth.buildBoxWrap(0.9, 0.75, 0.9, seed);
            shapes.add(wrap.links!.filter(l => l.rest === 0).map(l => `${l.a}@${l.cut}`).join(','));
            // At least two pieces, each pulled away by a hand.
            expect(wrap.hands!.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
        }
        expect(shapes.size).toBe(12); // twelve gifts, twelve different rips
        expect(cloth.buildBoxWrap(0.9, 0.75, 0.9, 3).links).toEqual(cloth.buildBoxWrap(0.9, 0.75, 0.9, 3).links);
    });
});

describe('unwrap recipes (what the worker builds and runs)', () => {
    it('the ribbon comes first (it is needed first), and a gift always gets the same recipe', async () => {
        const { plansFor } = await import('../src/components/unwrap3d/recipe');
        for (const shape of ['box', 'flat', 'tube'] as const) {
            const plans = plansFor({ shape, seed: 4, quality: 'high' });
            expect(plans.map(p => p.part)).toEqual(['ribbon', 'paper']);
            expect(plans.map(p => p.key)).toEqual(plansFor({ shape, seed: 4, quality: 'high' }).map(p => p.key));
        }
        expect(plansFor({ shape: 'bag', seed: 4, quality: 'high' })).toEqual([]); // tipped out, not torn (scene.ts)
    });
    it('slow devices get coarser paper: far fewer points, and still comes off cleanly', async () => {
        const { plansFor, buildFromRecipe } = await import('../src/components/unwrap3d/recipe');
        const fine = buildFromRecipe(plansFor({ shape: 'box', seed: 4, quality: 'high' })[1].recipe)[0];
        const plan = plansFor({ shape: 'box', seed: 4, quality: 'low' })[1];
        const coarse = buildFromRecipe(plan.recipe)[0];
        expect(coarse.rest.length).toBeLessThan(fine.rest.length * 0.6);
        const frames = cloth.simulate([coarse], plan.solid, plan.window)[0];
        const end = frames[frames.length - 1];
        let moved = 0;
        for (let k = 0; k < end.length; k += 3) moved += Math.hypot(end[k] - coarse.rest[k], end[k + 1] - coarse.rest[k + 1], end[k + 2] - coarse.rest[k + 2]);
        expect(moved / (end.length / 3)).toBeGreaterThan(0.25);
    });
});
