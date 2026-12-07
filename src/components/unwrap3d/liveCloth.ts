import { rng, type ClothBox, type Sheet } from './cloth';

/**
 * Tearing the paper off yourself, for real: the box's wrapping as cloth that's simulated as you pull
 * at it (in a worker: liveCloth.worker.ts), and tears wherever it's pulled too hard, not along lines
 * worked out ahead of time.
 *
 * The paper is a lattice of small squares over the box's top and sides, or right round a tube, a
 * hatbox, a lump or a poster tube (their corners jiggled a little, so a tear wanders). Each square has its own four corners,
 * held at their spacing, and is welded to its neighbours along their shared edge: where a weld is
 * pulled apart further than paper gives, it tears. A tear runs: a weld next to a torn one gives more
 * easily. The bottom edge is taped (folded under the box), until it's pulled hard enough.
 *
 * You hold a little patch of it where you grabbed it (it goes where your finger goes). "Open it for
 * me" (or giving up, or a while) finishes it: what's left is torn into a few big pieces, the tape
 * lets go, and each piece is pulled off and away, then it all fades.
 *
 * Plain numbers, no three.js or browser: tested on their own. The same space as cloth.ts (the box
 * stands on y = 0, its middle at x = z = 0).
 */

export const LIVE = {
    /** A step of the simulation (ms), and at most this many per frame (a slow frame just runs slow). */
    stepMs: 1000 / 120,
    maxSteps: 4,
    /** Being finished for you, it keeps time (no hand to wait on): as many steps as the frame took, up to this many. */
    finishSteps: 30,
    iterations: 10,
    gravity: 7,
    damp: 0.985,
    /** A weld tears when pulled this far apart (of the squares' spacing); next to a tear, this much of that. */
    tear: 0.42,
    weak: 0.55,
    /** The tape gives when the paper's pulled this far off it (of the spacing). */
    tape: 0.5,
    /** At most this many edges tear a step (the most pulled first): a tear runs along, it doesn't all go at once. */
    tearsPerStep: 1,
    /** How much of the paper you hold, round where you grabbed it (of the spacing). */
    grip: 1.35,
    /** A square this far from where it started is off (counts toward how much is torn off). */
    off: 0.3,
    /** Finishing: one piece pulled after another, this far apart (ms); each pulled this long. */
    finishGap: 90,
    pullMs: 380,
    /** And then the paper fades, over this long (ms), and it's done. */
    fadeMs: 260,
} as const;

/** The wrap: one Sheet (to draw: points, triangles), and how it's put together, to tear. */
export type LiveWrap = {
    sheet: Sheet;
    /** The squares: each one's four corners are points 4c..4c+3. */
    cells: number;
    spacing: number;
    /** Which of the lattice's points each point is a copy of (copies are welded together). */
    lattice: Int32Array;
    /** The links, as columns: ends, length, stiffness, kind (0 edge, 1 across, 2 weld, 3 bend). */
    a: Int32Array; b: Int32Array; rest: Float32Array; k: Float32Array; kind: Uint8Array;
    /** For each bend link, the two welds along the edge it's across (torn: it goes too). */
    bendWelds: Int32Array;
    /** For each weld, the other weld along the same edge (an edge tears as one). */
    partner: Int32Array;
    /** The taped points (on the bottom edge). */
    taped: Int32Array;
    /** Which big piece each square goes with when it's finished for you. */
    piece: Uint8Array;
    /** Where the middle of the box is (for which way is out). */
    middle: [number, number, number];
};

const EDGE = 0, ACROSS = 1, WELD = 2, BEND = 3;

/** The box's wrap, untorn. `grid`: the squares' size (as cloth.ts's box wrap). */
export function buildLiveBoxWrap(w: number, h: number, d: number, seed: number, grid = 0.09): LiveWrap {
    const n = [Math.max(3, Math.round(w / grid)), Math.max(2, Math.round(h / grid)), Math.max(3, Math.round(d / grid))];
    const size = [w, h, d];
    const spacing = Math.min(w / n[0], h / n[1], d / n[2]);
    const r = rng(seed * 17 + 3);
    // The lattice: points on the top and sides (not the underside).
    const lat: number[][] = [];
    for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let k = 0; k <= n[2]; k++) {
        if (i === 0 || i === n[0] || j === n[1] || k === 0 || k === n[2]) lat.push([i, j, k]);
    }
    const index = new Map(lat.map((l, i) => [l.join(','), i]));
    const at = (l: number[]) => index.get(l.join(','))!;
    // Where each is: on the box, the ones in the middle of a face moved about a little within it.
    const pos = new Float32Array(lat.length * 3);
    lat.forEach((l, i) => {
        const p = [(l[0] / n[0] - 0.5) * w, (l[1] / n[1]) * h, (l[2] / n[2] - 0.5) * d];
        const onEdge = [0, 1, 2].filter(x => l[x] === 0 || l[x] === n[x]).length;
        const jx = r() - 0.5, jy = r() - 0.5;
        if (onEdge === 1) {
            const f = [0, 1, 2].find(x => l[x] === 0 || l[x] === n[x])!;
            const [u, v] = [0, 1, 2].filter(x => x !== f);
            p[u] += jx * 0.45 * (size[u] / n[u]);
            p[v] += jy * 0.45 * (size[v] / n[v]);
        }
        pos.set(p, i * 3);
    });
    // The squares: each face's, facing out.
    const quads: Quad[] = [];
    for (const f of [0, 1, 2]) for (const sideVal of [0, n[f]]) {
        if (f === 1 && sideVal === 0) continue;
        const [u, v] = [0, 1, 2].filter(x => x !== f);
        const flip = ((u + 1) % 3 === v ? 1 : -1) * (sideVal === 0 ? -1 : 1) < 0;
        for (let i = 0; i < n[u]; i++) for (let j = 0; j < n[v]; j++) {
            const c = (du: number, dv: number) => { const l = [0, 0, 0]; l[f] = sideVal; l[u] = i + du; l[v] = j + dv; return at(l); };
            quads.push({ q: [c(0, 0), c(1, 0), c(0, 1), c(1, 1)], flip });
        }
    }
    return assemble(pos, quads, lat.map(l => l[1] === 0), spacing, [0, h * 0.55, 0], r);
}

/** A square of the wrap: its corners' lattice points (u0v0, u1v0, u0v1, u1v1), and whether it's turned over to face out. */
type Quad = { q: [number, number, number, number]; flip: boolean };

/**
 * A wrap round something that isn't a box (a tube, a hatbox, a lumpy gift, a poster tube): a grid of
 * squares right round it (`around` of them, the last joined back to the first) by `along`, at
 * `point(a, t)` (a: 0 to 1 round, t: 0 to 1 along). Taped along `tapedAt` (lattice i, j), and outward
 * is away from `core` (the nearest point inside, for each point).
 */
function buildLiveRoundWrap(
    around: number, along: number, point: (a: number, t: number) => [number, number, number],
    tapedAt: (i: number, j: number) => boolean, core: (p: [number, number, number]) => [number, number, number],
    middle: [number, number, number], spacing: number, seed: number,
): LiveWrap {
    const r = rng(seed * 17 + 3);
    const at = (i: number, j: number) => j * around + (i % around);
    const pos = new Float32Array(around * (along + 1) * 3);
    const taped: boolean[] = [];
    for (let j = 0; j <= along; j++) for (let i = 0; i < around; i++) {
        // Moved about a little round and along (not off the open ends), so a tear wanders.
        const jx = (r() - 0.5) * 0.45, jy = j > 0 && j < along ? (r() - 0.5) * 0.45 : 0;
        pos.set(point((i + jx) / around, (j + jy) / along), at(i, j) * 3);
        taped[at(i, j)] = tapedAt(i, j);
    }
    const P = (l: number): [number, number, number] => [pos[l * 3], pos[l * 3 + 1], pos[l * 3 + 2]];
    const quads: Quad[] = [];
    for (let j = 0; j < along; j++) for (let i = 0; i < around; i++) {
        const q: Quad['q'] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
        // Turned over if its front (corner 0, 1, 2 anticlockwise) faces in.
        const [p0, p1, p2] = [P(q[0]), P(q[1]), P(q[2])];
        const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
        const nrm = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const mid = [0, 1, 2].map(c => (p0[c] + P(q[3])[c]) / 2) as [number, number, number];
        const cr = core(mid);
        quads.push({ q, flip: nrm[0] * (mid[0] - cr[0]) + nrm[1] * (mid[1] - cr[1]) + nrm[2] * (mid[2] - cr[2]) < 0 });
    }
    return assemble(pos, quads, taped, spacing, middle, r);
}

/** Each square gets its own corners; neighbours are welded; the big pieces for finishing are cut. */
function assemble(pos: Float32Array, quads: Quad[], tapedLattice: boolean[], spacing: number, middle: [number, number, number], r: () => number): LiveWrap {
    const corners: number[] = []; // lattice point of each copy
    const tris: number[] = [];
    const edgeCells = new Map<string, [number, number, number][]>(); // lattice edge -> (cell, its corner at the edge's low end, at its high end)
    const key = (x: number, y: number) => (x < y ? `${x}-${y}` : `${y}-${x}`);
    for (const { q, flip } of quads) {
        const cell = corners.length / 4;
        corners.push(...q);
        const id = (m: number) => cell * 4 + m;
        for (const [x, y, z] of [[0, 1, 2], [1, 3, 2]]) tris.push(...(flip ? [id(x), id(z), id(y)] : [id(x), id(y), id(z)]));
        for (const [m1, m2] of [[0, 1], [0, 2], [1, 3], [2, 3]]) {
            const kk = key(q[m1], q[m2]);
            const lo = q[m1] < q[m2] ? m1 : m2, hi = lo === m1 ? m2 : m1;
            edgeCells.set(kk, [...(edgeCells.get(kk) ?? []), [cell, lo, hi]]);
        }
    }
    const cells = corners.length / 4;
    const rest = new Float32Array(corners.length * 3);
    corners.forEach((l, i) => rest.set(pos.subarray(l * 3, l * 3 + 3), i * 3));
    const dist = (x: number, y: number) => Math.hypot(rest[x * 3] - rest[y * 3], rest[x * 3 + 1] - rest[y * 3 + 1], rest[x * 3 + 2] - rest[y * 3 + 2]);
    const A: number[] = [], B: number[] = [], R: number[] = [], K: number[] = [], KIND: number[] = [], BW: number[] = [];
    const link = (x: number, y: number, k: number, kind: number, rl = dist(x, y)) => { A.push(x); B.push(y); R.push(rl); K.push(k); KIND.push(kind); return A.length - 1; };
    // Each square holds its shape.
    for (let c = 0; c < cells; c++) {
        const id = (m: number) => c * 4 + m;
        link(id(0), id(1), 1, EDGE); link(id(0), id(2), 1, EDGE); link(id(1), id(3), 1, EDGE); link(id(2), id(3), 1, EDGE);
        link(id(0), id(3), 0.9, ACROSS); link(id(1), id(2), 0.9, ACROSS);
    }
    // Neighbours are welded along their shared edge, and resist being bent across it (or bent back
    // straight, over the box's edges: it keeps its folds).
    const other = [[2, 1], [3, 0], [0, 3], [1, 2]]; // each corner's two neighbours in its square: [along v, along u]
    const opposite = (m: number, notM: number) => other[m].find(o => o !== notM)!;
    for (const list of edgeCells.values()) {
        if (list.length !== 2) continue;
        const [[c1, lo1, hi1], [c2, lo2, hi2]] = list;
        const wLo = link(c1 * 4 + lo1, c2 * 4 + lo2, 1, WELD, 0);
        const wHi = link(c1 * 4 + hi1, c2 * 4 + hi2, 1, WELD, 0);
        for (const [m1, m2, n1, n2] of [[lo1, lo2, hi1, hi2], [hi1, hi2, lo1, lo2]]) {
            link(c1 * 4 + opposite(m1, n1), c2 * 4 + opposite(m2, n2), 0.25, BEND);
            BW.push(wLo, wHi);
        }
    }
    const bendWelds = new Int32Array(A.length * 2).fill(-1);
    const partner = new Int32Array(A.length).fill(-1);
    KIND.forEach((kd, li) => { if (kd === WELD && li + 1 < A.length && KIND[li + 1] === WELD && partner[li] < 0) { partner[li] = li + 1; partner[li + 1] = li; } });
    let bi = 0;
    KIND.forEach((kd, li) => { if (kd === BEND) { bendWelds[li * 2] = BW[bi++]; bendWelds[li * 2 + 1] = BW[bi++]; } });
    const taped = corners.map((l, i) => (tapedLattice[l] ? i : -1)).filter(i => i >= 0);
    // The big pieces it comes apart in, when finished for you: cut by a few planes through the middle.
    const planes = [0, 1, 2].map(() => {
        const t = r() * Math.PI * 2, y = (r() - 0.5) * 0.8;
        return [Math.cos(t), y, Math.sin(t)];
    });
    const piece = new Uint8Array(cells);
    for (let c = 0; c < cells; c++) {
        let cx = 0, cy = 0, cz = 0;
        for (let m = 0; m < 4; m++) { cx += rest[(c * 4 + m) * 3]; cy += rest[(c * 4 + m) * 3 + 1]; cz += rest[(c * 4 + m) * 3 + 2]; }
        cx /= 4; cy /= 4; cz /= 4;
        piece[c] = planes.reduce((acc, p, pi) => acc | ((p[0] * (cx - middle[0]) + p[1] * (cy - middle[1]) + p[2] * (cz - middle[2]) > 0 ? 1 : 0) << pi), 0);
    }
    return {
        sheet: { nu: 0, nv: 0, rest, start: 0, kind: 'grab', out: [0, 0, 0], tris, taped },
        cells, spacing, lattice: Int32Array.from(corners),
        a: Int32Array.from(A), b: Int32Array.from(B), rest: Float32Array.from(R), k: Float32Array.from(K), kind: Uint8Array.from(KIND),
        bendWelds, partner, taped: Int32Array.from(taped), piece, middle,
    };
}

/** The shapes torn live (cloth.ts's recipes): a box's wrap, or a grid round a tube, hatbox, lump or poster tube. */
export type LiveMake = 'boxWrap' | 'tube' | 'round' | 'lumpy' | 'poster';
export const LIVE_MAKES: readonly LiveMake[] = ['boxWrap', 'tube', 'round', 'lumpy', 'poster'];
export type LiveRecipe = { make: 'boxWrap'; w: number; h: number; d: number; seed: number } | { make: Exclude<LiveMake, 'boxWrap'>; seed: number };

/** An outline to turn round an axis: (radius, along) points, evened out by length into `n` steps. */
function evenly(profile: [number, number][], n: number): [number, number][] {
    const lens = [0];
    for (let k = 1; k < profile.length; k++) lens.push(lens[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
    const total = lens[lens.length - 1];
    return Array.from({ length: n + 1 }, (_, j) => {
        const want = (j / n) * total;
        let k = 1;
        while (k < lens.length - 1 && lens[k] < want) k++;
        const f = (want - lens[k - 1]) / ((lens[k] - lens[k - 1]) || 1);
        return [profile[k - 1][0] + (profile[k][0] - profile[k - 1][0]) * f, profile[k - 1][1] + (profile[k][1] - profile[k - 1][1]) * f];
    });
}
const lengthOf = (profile: [number, number][]) => profile.reduce((sum, p, k) => sum + (k ? Math.hypot(p[0] - profile[k - 1][0], p[1] - profile[k - 1][1]) : 0), 0);

/** The wrap to tear live for a recipe (its sizes as cloth.ts's, from recipe.ts). `grid`: the squares' size. */
export function buildLiveWrap(recipe: LiveRecipe, grid: number, dims: LiveDims): LiveWrap {
    if (recipe.make === 'boxWrap') return buildLiveBoxWrap(recipe.w, recipe.h, recipe.d, recipe.seed, grid);
    const seed = recipe.seed;
    if (recipe.make === 'tube' || recipe.make === 'round') {
        // A bottle (body, shoulder, neck: taped round it at the top, where it's gathered) or a hatbox
        // (straight up, a little lip at the top), standing up; taped round the bottom.
        const { r, body, neck, top } = recipe.make === 'tube' ? dims.tube : { r: dims.round.r, body: dims.round.h, neck: dims.round.r * 0.97, top: dims.round.h + 0.03 };
        const shoulder = body + Math.min(0.16, (top - body) * 0.5);
        const profile: [number, number][] = [[r, 0], [r, body], [(r + neck) / 2, (body + shoulder) / 2], [neck, shoulder], [neck, top]];
        const around = Math.max(10, Math.round((Math.PI * 2 * r) / grid)), along = Math.max(4, Math.round(lengthOf(profile) / grid));
        const out = evenly(profile, along);
        return buildLiveRoundWrap(around, along, (a, t) => {
            const [rad, y] = sample(out, t);
            return [rad * Math.sin(a * Math.PI * 2), y, rad * Math.cos(a * Math.PI * 2)];
        }, (_i, j) => j === 0 || (recipe.make === 'tube' && j === along), p => [0, Math.max(0, Math.min(top, p[1])), 0], [0, top * 0.5, 0], grid * 0.9, seed);
    }
    if (recipe.make === 'poster') {
        // Lying along x, its middle r up: rolled round it, twisted shut past each end; taped along the bottom.
        const { r, len, ends } = dims.poster;
        const profile: [number, number][] = [[r * 0.62, -len / 2 - ends], [r * 0.3, -len / 2 - ends * 0.6], [r, -len / 2], [r, len / 2], [r * 0.3, len / 2 + ends * 0.6], [r * 0.62, len / 2 + ends]];
        const around = Math.max(10, Math.round((Math.PI * 2 * r) / grid) & ~1), along = Math.max(6, Math.round(lengthOf(profile) / grid));
        const out = evenly(profile, along);
        return buildLiveRoundWrap(around, along, (a, t) => {
            const [rad, x] = sample(out, t);
            return [x, r + rad * Math.cos(a * Math.PI * 2), rad * Math.sin(a * Math.PI * 2)];
        }, i => i === around / 2, p => [Math.max(-len / 2, Math.min(len / 2, p[0])), r, 0], [0, r, 0], grid * 0.9, seed);
    }
    // A lumpy ball: crumpled paper round something odd-shaped, gathered and taped at the very top and bottom.
    const { rx, ry, rz, cy } = dims.lump;
    const lump = (a: number, t: number) => 1 + Math.sin(a * 3 + t * 2) * 0.05 + Math.sin(a * 5 - t * 3) * 0.03;
    const around = Math.max(12, Math.round((Math.PI * 2 * Math.max(rx, rz)) / grid)), along = Math.max(5, Math.round((Math.PI * 0.74 * (rx + ry) / 2) / grid));
    return buildLiveRoundWrap(around, along, (u, v) => {
        const t = Math.PI * (0.87 - v * 0.74), a = u * Math.PI * 2, k = lump(a, t);
        return [rx * k * Math.sin(t) * Math.sin(a), cy + ry * k * Math.cos(t), rz * k * Math.sin(t) * Math.cos(a)];
    }, (_i, j) => j === 0 || j === along, () => [0, cy, 0], [0, cy, 0], grid * 0.9, seed);
}
/** What the paper can't pass through, torn live: as the played-back paper's, but snug (a lump's or a poster tube's fills most of its paper), or it'd slide round it instead of tearing. */
export function liveSolid(recipe: LiveRecipe, solid: ClothBox, dims: LiveDims): ClothBox {
    if (recipe.make === 'poster') return { ...solid, rod: [dims.poster.r * 0.9, dims.poster.r, dims.poster.len / 2] };
    if (recipe.make === 'round') return { ...solid, hx: dims.round.r * 0.93, hz: dims.round.r * 0.93 };
    if (recipe.make !== 'lumpy') return solid;
    const { rx, ry, rz, cy } = dims.lump;
    return { ...solid, egg: [rx * 0.86, ry * 0.86, rz * 0.86, cy] };
}
/** The gifts' sizes (recipe.ts's), passed in: this file stays plain numbers. */
export type LiveDims = {
    tube: { r: number; body: number; neck: number; top: number };
    round: { r: number; h: number };
    poster: { r: number; len: number; ends: number };
    lump: { rx: number; ry: number; rz: number; cy: number };
};
/** Along an evened-out outline, at t (0 to 1, between its points). */
function sample(out: [number, number][], t: number): [number, number] {
    const f = Math.max(0, Math.min(1, t)) * (out.length - 1), k = Math.min(out.length - 2, Math.floor(f)), e = f - k;
    return [out[k][0] + (out[k + 1][0] - out[k][0]) * e, out[k][1] + (out[k + 1][1] - out[k][1]) * e];
}

type Hand = { idx: number[]; base: Float32Array; out: [number, number, number]; start: number };

/** A wrap being torn: where everything is, what's torn, what's held. */
export type LiveState = {
    wrap: LiveWrap;
    solid: ClothBox;
    p: Float32Array;
    prev: Float32Array;
    alive: Uint8Array;
    pinned: Uint8Array;
    /** How many torn welds each lattice point has (a tear runs from there). */
    tornAt: Uint16Array;
    /** Simulated time (ms). */
    ms: number;
    /** What you're holding: the points, where each is from the one you grabbed, and where that is to go. */
    grip: { idx: number[]; offset: Float32Array; target: [number, number, number] } | null;
    gripAt: number;
    /** Finished for you: when, and the hands pulling the pieces off. */
    finishAt: number | null;
    hands: Hand[];
    /** Edges torn so far. */
    torn: number;
};

export function liveStart(wrap: LiveWrap, solid: ClothBox): LiveState {
    const linkCount = wrap.a.length;
    const pinned = new Uint8Array(wrap.sheet.rest.length / 3);
    for (const t of wrap.taped) pinned[t] = 1;
    return {
        wrap, solid,
        p: Float32Array.from(wrap.sheet.rest), prev: Float32Array.from(wrap.sheet.rest),
        alive: new Uint8Array(linkCount).fill(1), pinned,
        tornAt: new Uint16Array(wrap.lattice.reduce((m, l) => Math.max(m, l), 0) + 1),
        ms: 0, grip: null, gripAt: -1, finishAt: null, hands: [], torn: 0,
    };
}

/**
 * You take hold of the paper at point `idx` (or let go: null), and pull it toward `target` (in the
 * wrap's space). Taking hold of the same point again just moves where it's pulled to.
 */
export function liveGrab(s: LiveState, idx: number | null, target?: [number, number, number]) {
    if (idx === null || !target || s.finishAt !== null) { s.grip = null; s.gripAt = -1; return; }
    if (s.grip && s.gripAt === idx) { s.grip.target = target; return; }
    const { p } = s, r = LIVE.grip * s.wrap.spacing;
    const idxs: number[] = [];
    const n = p.length / 3;
    for (let i = 0; i < n; i++) if (Math.hypot(p[i * 3] - p[idx * 3], p[i * 3 + 1] - p[idx * 3 + 1], p[i * 3 + 2] - p[idx * 3 + 2]) <= r) idxs.push(i);
    const offset = new Float32Array(idxs.length * 3);
    idxs.forEach((i, m) => { for (let c = 0; c < 3; c++) offset[m * 3 + c] = p[i * 3 + c] - p[idx * 3 + c]; });
    s.grip = { idx: idxs, offset, target };
    s.gripAt = idx;
}

/** "Open it for me": what's left comes apart in a few big pieces, the tape lets go, and each is pulled off. */
export function liveFinish(s: LiveState) {
    if (s.finishAt !== null) return;
    s.finishAt = s.ms;
    s.grip = null;
    s.gripAt = -1;
    const { wrap, p, alive } = s;
    s.pinned.fill(0);
    const cellOf = (i: number) => (i / 4) | 0;
    for (let l = 0; l < wrap.a.length; l++) {
        if (wrap.kind[l] === WELD && alive[l] && wrap.piece[cellOf(wrap.a[l])] !== wrap.piece[cellOf(wrap.b[l])]) breakLink(s, l);
    }
    // A hand for each piece still on: it takes it by its highest point and pulls it out and up.
    const on = new Map<number, number[]>();
    for (let c = 0; c < wrap.cells; c++) if (!cellOff(s, c)) on.set(wrap.piece[c], [...(on.get(wrap.piece[c]) ?? []), c]);
    let order = 0;
    for (const cellsOn of [...on.values()].sort((x, y) => y.length - x.length)) {
        if (cellsOn.length < 2) continue;
        const pts = cellsOn.flatMap(c => [c * 4, c * 4 + 1, c * 4 + 2, c * 4 + 3]);
        const top = pts.reduce((best, i) => (p[i * 3 + 1] > p[best * 3 + 1] ? i : best), pts[0]);
        const idx = pts.filter(i => Math.hypot(p[i * 3] - p[top * 3], p[i * 3 + 1] - p[top * 3 + 1], p[i * 3 + 2] - p[top * 3 + 2]) < wrap.spacing * 2.6).slice(0, 12);
        let cx = 0, cz = 0;
        for (const i of pts) { cx += p[i * 3] - wrap.middle[0]; cz += p[i * 3 + 2] - wrap.middle[2]; }
        const len = Math.hypot(cx, cz) || 1;
        const base = new Float32Array(idx.length * 3);
        idx.forEach((i, m) => base.set(p.subarray(i * 3, i * 3 + 3), m * 3));
        s.hands.push({ idx, base, out: [cx / len, 0, cz / len], start: s.ms + order++ * LIVE.finishGap });
    }
}

/** How long after "Open it for me" until it's all off and faded (ms). */
export const liveFinishMs = (s: LiveState) => Math.max(0, s.hands.length - 1) * LIVE.finishGap + LIVE.pullMs + 220 + LIVE.fadeMs;
/** How much of the paper still shows (1, until it's finished for you and fading). */
export function liveFade(s: LiveState) {
    if (s.finishAt === null) return 1;
    const left = s.finishAt + liveFinishMs(s) - s.ms;
    return Math.max(0, Math.min(1, left / LIVE.fadeMs));
}
export const liveDone = (s: LiveState) => s.finishAt !== null && s.ms >= s.finishAt + liveFinishMs(s);

/** Whether a square has come off (it's moved well away from where it was). */
function cellOff(s: LiveState, c: number) {
    const { p } = s, rest = s.wrap.sheet.rest;
    let dx = 0, dy = 0, dz = 0;
    for (let m = 0; m < 4; m++) {
        const i = (c * 4 + m) * 3;
        dx += p[i] - rest[i]; dy += p[i + 1] - rest[i + 1]; dz += p[i + 2] - rest[i + 2];
    }
    return Math.hypot(dx, dy, dz) / 4 > LIVE.off;
}
/** How much of the paper has come off (0 to 1). */
export function liveProgress(s: LiveState) {
    let off = 0;
    for (let c = 0; c < s.wrap.cells; c++) if (cellOff(s, c)) off++;
    return off / s.wrap.cells;
}

/** An edge between two squares tears (both its welds). */
function breakLink(s: LiveState, l: number) {
    const o = s.wrap.partner[l];
    for (const w of o >= 0 ? [l, o] : [l]) {
        if (!s.alive[w]) continue;
        s.alive[w] = 0;
        s.tornAt[s.wrap.lattice[s.wrap.a[w]]]++;
    }
    s.torn++;
}

/** Moves it on by `dtMs` (at most a few steps). Returns how many welds tore. */
export function liveStep(s: LiveState, dtMs: number): number {
    const steps = Math.max(1, Math.min(s.finishAt !== null ? LIVE.finishSteps : LIVE.maxSteps, Math.round(dtMs / LIVE.stepMs)));
    const before = s.torn;
    for (let i = 0; i < steps; i++) step(s);
    return s.torn - before;
}

const over: [number, number][] = [];
function step(s: LiveState) {
    const { wrap, p, prev, alive, pinned, solid } = s;
    const { a, b, k, kind } = wrap;
    const restLen = wrap.rest, rest0 = wrap.sheet.rest;
    const n = p.length / 3, links = a.length;
    const dt = LIVE.stepMs / 1000;
    s.ms += LIVE.stepMs;
    for (let i = 0; i < n * 3; i++) {
        const x = p[i];
        p[i] += (x - prev[i]) * LIVE.damp - (i % 3 === 1 ? LIVE.gravity * dt * dt : 0);
        prev[i] = x;
    }
    const margin = 0.03, floor = solid.bottom ?? 0;
    const egg = solid.egg, rod = solid.rod;
    const collide = () => {
        if (rod) {
            for (let q = 0; q < n; q++) {
                // A poster tube lying along x: kept out of it round x (its ends are open: the paper's twisted shut past them).
                if (Math.abs(p[q * 3]) > rod[2]) continue;
                const y = p[q * 3 + 1] - rod[1], z = p[q * 3 + 2], rr = Math.hypot(y, z);
                if (rr >= rod[0] || rr < 1e-6) continue;
                p[q * 3 + 1] = rod[1] + (y / rr) * rod[0]; p[q * 3 + 2] = (z / rr) * rod[0];
            }
            return;
        }
        if (egg) for (let q = 0; q < n; q++) {
            // Something odd-shaped, filling most of its paper: kept out of it (pushed out along the way out).
            const x = p[q * 3] / egg[0], y = (p[q * 3 + 1] - egg[3]) / egg[1], z = p[q * 3 + 2] / egg[2];
            const rr = Math.sqrt(x * x + y * y + z * z);
            if (rr >= 1 || rr < 1e-6) continue;
            p[q * 3] = (x / rr) * egg[0]; p[q * 3 + 1] = egg[3] + (y / rr) * egg[1]; p[q * 3 + 2] = (z / rr) * egg[2];
        }
        else if (solid.round) for (let q = 0; q < n; q++) {
            // A can (or what's inside a lump): round, `hx` its radius.
            const x = p[q * 3], y = p[q * 3 + 1], z = p[q * 3 + 2];
            const rr = Math.hypot(x, z), or = solid.hx + margin - rr;
            const oy = solid.top + margin - y, ob = y - floor + margin;
            if (or <= 0 || oy <= 0 || ob <= 0) continue;
            const least = Math.min(or, oy, ob);
            if (least === or) { const f = (solid.hx + margin) / (rr || 1e-6); p[q * 3] = (rr ? x : solid.hx) * f; p[q * 3 + 2] = z * f; }
            else if (least === oy) p[q * 3 + 1] = solid.top + margin;
            else p[q * 3 + 1] = floor - margin;
        }
        else for (let q = 0; q < n; q++) {
            const x = p[q * 3], y = p[q * 3 + 1], z = p[q * 3 + 2];
            const ox = solid.hx + margin - Math.abs(x), oz = solid.hz + margin - Math.abs(z);
            const oy = solid.top + margin - y, ob = y - floor + margin;
            if (ox <= 0 || oz <= 0 || oy <= 0 || ob <= 0) continue;
            const least = Math.min(ox, oz, oy, ob);
            if (least === ox) p[q * 3] = Math.sign(x || 1) * (solid.hx + margin);
            else if (least === oz) p[q * 3 + 2] = Math.sign(z || 1) * (solid.hz + margin);
            else if (least === oy) p[q * 3 + 1] = solid.top + margin;
            else p[q * 3 + 1] = floor - margin;
        }
    };
    const hold = () => {
        const g = s.grip;
        if (g) g.idx.forEach((q, m) => { for (let c = 0; c < 3; c++) p[q * 3 + c] = g.target[c] + g.offset[m * 3 + c]; });
        for (const hd of s.hands) {
            const t = s.ms - hd.start;
            if (t < 0 || t >= LIVE.pullMs) continue;
            const e = t / LIVE.pullMs, pull = 1 - (1 - e) * (1 - e);
            hd.idx.forEach((q, m) => {
                const tx = hd.base[m * 3] + hd.out[0] * 0.55 * pull, ty = hd.base[m * 3 + 1] + 0.35 * Math.sin(pull * Math.PI * 0.75), tz = hd.base[m * 3 + 2] + hd.out[2] * 0.55 * pull;
                p[q * 3] += (tx - p[q * 3]) * 0.3; p[q * 3 + 1] += (ty - p[q * 3 + 1]) * 0.3; p[q * 3 + 2] += (tz - p[q * 3 + 2]) * 0.3;
            });
        }
    };
    const pin = () => { for (const q of wrap.taped) if (pinned[q]) { p[q * 3] = rest0[q * 3]; p[q * 3 + 1] = rest0[q * 3 + 1]; p[q * 3 + 2] = rest0[q * 3 + 2]; } };
    for (let it = 0; it < LIVE.iterations; it++) {
        pin();
        for (let l = 0; l < links; l++) {
            if (!alive[l]) continue;
            const ax = a[l] * 3, bx = b[l] * 3;
            const dx = p[bx] - p[ax], dy = p[bx + 1] - p[ax + 1], dz = p[bx + 2] - p[ax + 2];
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
            const c = ((len - restLen[l]) / len) * 0.5 * k[l];
            p[ax] += dx * c; p[ax + 1] += dy * c; p[ax + 2] += dz * c;
            p[bx] -= dx * c; p[bx + 1] -= dy * c; p[bx + 2] -= dz * c;
        }
        hold();
        collide();
    }
    // What's pulled too far apart tears (before it's all pulled back into shape below): welds,
    // more easily next to a tear; and the tape, where it's pulled off.
    const tearAt = LIVE.tear * wrap.spacing;
    over.length = 0;
    for (let l = 0; l < links; l++) {
        if (kind[l] !== WELD || !alive[l]) continue;
        const ax = a[l] * 3, bx = b[l] * 3;
        const len = Math.hypot(p[bx] - p[ax], p[bx + 1] - p[ax + 1], p[bx + 2] - p[ax + 2]);
        // Next to a tear (at either end of this edge): it runs on.
        const o = wrap.partner[l];
        const weak = s.tornAt[wrap.lattice[a[l]]] > 0 || (o >= 0 && s.tornAt[wrap.lattice[a[o]]] > 0) ? LIVE.weak : 1;
        const by = len / (tearAt * weak);
        if (by > 1) over.push([by, l]);
    }
    if (over.length > LIVE.tearsPerStep) over.sort((x, y) => y[0] - x[0]);
    for (let m = 0; m < Math.min(LIVE.tearsPerStep, over.length); m++) if (alive[over[m][1]]) breakLink(s, over[m][1]);
    for (let l = 0; l < links; l++) {
        if (kind[l] === BEND && alive[l] && !alive[wrap.bendWelds[l * 2]]) alive[l] = 0;
    }
    const tapeAt = LIVE.tape * wrap.spacing;
    for (const q of wrap.taped) {
        if (pinned[q] && Math.hypot(p[q * 3] - rest0[q * 3], p[q * 3 + 1] - rest0[q * 3 + 1], p[q * 3 + 2] - rest0[q * 3 + 2]) > tapeAt) pinned[q] = 0;
    }
    // Paper barely stretches: edges are kept within a tenth of their length, welds together.
    for (let round = 0; round < 2; round++) {
        for (let pass = 0; pass < 4; pass++) for (let l = 0; l < links; l++) {
            if (!alive[l] || (kind[l] !== EDGE && kind[l] !== WELD)) continue;
            const ax = a[l] * 3, bx = b[l] * 3;
            const dx = p[bx] - p[ax], dy = p[bx + 1] - p[ax + 1], dz = p[bx + 2] - p[ax + 2];
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const most = restLen[l] * 1.1;
            if (len <= most || len < 1e-9) continue;
            const c = ((len - most) / len) * 0.5;
            p[ax] += dx * c; p[ax + 1] += dy * c; p[ax + 2] += dz * c;
            p[bx] -= dx * c; p[bx + 1] -= dy * c; p[bx + 2] -= dz * c;
        }
        pin();
        hold();
        collide();
    }
}
