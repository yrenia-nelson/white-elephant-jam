import { LID, PAPER, UNTIE } from './timeline';

/**
 * The wrapping paper as cloth: a small simulation run once, ahead of time, then played back by the
 * reveal's clock (so it can be scrubbed and replayed, and looks the same every time).
 *
 * The paper is a few sheets of points held at their spacing (stiff, so it doesn't stretch), across
 * the diagonals (so it doesn't shear) and two apart (so it resists bending, and keeps the creases it
 * was folded with round the box). It's torn ahead of time along a ragged line across the top and down
 * the corners, so there are four sheets:
 *  - left and right: each half of the top and the side below it, folded over the edge. A hand grabs
 *    the torn edge in the middle and pulls it up and back; the sheet peels over and falls away.
 *  - front and back: taped at the bottom; flicked outward at the top, they fall open and away.
 * The plain box inside is solid: the paper can't pass through it.
 *
 * Plain numbers (no three.js), in the gift's own space: the box stands on y = 0, middle at x = z = 0.
 */
export type Sheet = {
    nu: number;
    nv: number;
    /** Where each point starts (x, y, z, ...), row by row (u across, v up and over). */
    rest: Float32Array;
    /** When (reveal ms) it starts to come off. */
    start: number;
    kind: 'grab' | 'flick' | 'ribbon';
    /** Which way is out, for the pull or the flick. */
    out: [number, number, number];
    /** How much it resists bending (paper is stiff, ribbon is floppy). */
    bend?: number;
    /** The points the hand pulls (default: the far edge, the last row). */
    hand?: number[];
    /** The points held down until the tape gives (default: the first row). */
    taped?: number[];
    /** How far the hand pulls it out, and up. */
    reach?: number;
    lift?: number;
    /** When the held points let go (ms after it starts). */
    tapeMs?: number;
    /** A sheet that isn't a plain grid: its own links and triangles. */
    links?: Link[];
    tris?: number[];
    /** Several hands, each pulling its own piece at its own time (instead of the one `hand`). */
    hands?: Hand[];
};
/** Two points held at their distance (`k`: how firmly); `cut`: torn apart from then on (reveal ms). */
export type Link = { a: number; b: number; rest: number; k: number; cut?: number };
/** A hand: which points it holds, which way it pulls, from when, how far out and how high. */
export type Hand = { idx: number[]; out: V3; start: number; reach: number; lift: number };
type V3 = [number, number, number];
/** A stretch of time to simulate (reveal ms). */
export type ClothWindow = { from: number; to: number };

export const CLOTH_STEP_MS = 1000 / 120;
export const CLOTH_FROM = PAPER;
export const CLOTH_TO = LID;
export const CLOTH_STEPS = Math.ceil((CLOTH_TO - CLOTH_FROM) / CLOTH_STEP_MS);
/** The ribbon comes off while it's untied, before the paper tears. */
export const RIBBON_WINDOW: ClothWindow = { from: UNTIE, to: PAPER };
export const PAPER_WINDOW: ClothWindow = { from: CLOTH_FROM, to: CLOTH_TO };
const stepsIn = (w: ClothWindow) => Math.ceil((w.to - w.from) / CLOTH_STEP_MS);

const GRAVITY = 7;
const DAMP = 0.985;
const ITERATIONS = 12;
/** How long the hand pulls, then lets go; when the tape at the bottom gives. */
const GRAB_MS = 380, TAPE_MS = 430;
/** How fast a tear runs: a step (half the paper's spacing) every this many ms. */
const RIP_STEP_MS = 5;
/** How long a ribbon's end is pulled before it's let go. */
const RIBBON_HOLD_MS = 600;

/** Random numbers from a seed: the same seed, the same numbers (so a gift tears the same way every time it's shown). */
export function rng(seed: number) {
    let a = (seed * 2654435761) >>> 0 || 1;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A ragged tear (an offset, for a point `z` along it): where it runs and how it wanders depends on the seed. */
export function tearLine(seed: number) {
    if (!seed) return (z: number) => Math.sin(z * 23.1 + 1.3) * 0.045 + Math.sin(z * 57.7) * 0.02;
    const r = rng(seed);
    const shift = (r() - 0.5) * 0.24, f1 = 15 + r() * 16, f2 = 40 + r() * 30, p1 = r() * 6, p2 = r() * 6, a1 = 0.025 + r() * 0.04, a2 = 0.01 + r() * 0.025;
    return (z: number) => shift + Math.sin(z * f1 + p1) * a1 + Math.sin(z * f2 + p2) * a2;
}

/**
 * Each gift comes apart its own way: which piece goes first, which way each is pulled, how hard and
 * how high. Seed 0 is the plain, default way.
 */
export function vary(sheets: Sheet[], seed: number): Sheet[] {
    if (!seed) return sheets;
    const r = rng(seed + 101);
    return sheets.map(s => {
        const ribbon = s.kind === 'ribbon';
        const turn = (r() - 0.5) * (ribbon ? 0.6 : 0.9);
        const [x, y, z] = s.out, c = Math.cos(turn), sn = Math.sin(turn);
        if (s.hands) return s; // a wrap with its own rips already tears its own way
        return {
            ...s,
            out: [x * c - z * sn, y + (r() - 0.5) * 0.3, x * sn + z * c] as V3,
            start: s.start + Math.round(r() * (ribbon ? 60 : 110)),
            reach: (s.reach ?? 0.75) * (0.8 + r() * 0.4),
            lift: (s.lift ?? 0.55) * (0.7 + r() * 0.6),
        };
    });
}

/**
 * The ribbon: two strips, each once round the box (over the paper) and cut at the knot on top, so
 * each starts and ends there. One goes round the long way (x), the other round the other way (z),
 * a ribbon's thickness further out, over the first.
 */
export function buildRibbons(w: number, h: number, d: number, width: number, thick: number): Sheet[] {
    const strip = (half: number, off: number, alongX: boolean): Sheet => {
        const a = half + off, top = h + off, bottom = -off;
        // Round the loop: from the knot along the top, down a side, under, up the other side, back to the knot.
        const corners: [number, number][] = [[0, top], [a, top], [a, bottom], [-a, bottom], [-a, top], [0, top]];
        const legs = corners.slice(1).map((c, i) => Math.hypot(c[0] - corners[i][0], c[1] - corners[i][1]));
        const total = legs.reduce((x, y) => x + y, 0);
        const nv = 40;
        const rest: number[] = [];
        for (let j = 0; j <= nv; j++) {
            let s = (j / nv) * total, leg = 0;
            while (leg < legs.length - 1 && s > legs[leg]) s -= legs[leg++];
            const [x0, y0] = corners[leg], [x1, y1] = corners[leg + 1];
            const t = legs[leg] ? s / legs[leg] : 0;
            // The two cut ends sit a little apart, either side of the knot.
            const gap = j === 0 ? 0.03 : j === nv ? -0.03 : 0;
            const along = x0 + (x1 - x0) * t + gap, y = y0 + (y1 - y0) * t;
            for (const across of [-width / 2, width / 2]) rest.push(...(alongX ? [along, y, across] : [across, y, along]) as V3);
        }
        // Untied, the loop is pulled off sideways (over the edge of the box, the way you'd slide a
        // ribbon off), by one cut end, a little back the way it came and up; the rest follows.
        const out: V3 = alongX ? [-0.35, 0.3, 1] : [1, 0.3, -0.35];
        return { nu: 1, nv, rest: new Float32Array(rest), start: UNTIE + (alongX ? 0 : 120), kind: 'ribbon', out, bend: 0.04 };
    };
    return [strip(w / 2, thick, true), strip(d / 2, thick * 2.5, false)];
}

/**
 * A box's wrapping as one sheet, torn by its own rips. The paper is a lattice of points over the
 * box's top and sides (the underside is folded under and taped). Each gift gets its own rips: one to
 * three, each starting somewhere, wandering across the paper and over the edges until it runs out at
 * the bottom or into another rip. Wherever they run, the paper comes apart there: the pieces are
 * whatever the rips leave. A hand grabs each piece by its torn edge, high up, and pulls it away.
 */
export function buildBoxWrap(w: number, h: number, d: number, seed: number, grid = 0.09): Sheet {
    const n = [Math.max(3, Math.round(w / grid)), Math.max(2, Math.round(h / grid)), Math.max(3, Math.round(d / grid))];
    const size = [w, h, d], half = [w / 2, h / 2, d / 2];
    const spacing = Math.min(w / n[0], h / n[1], d / n[2]);
    const r = rng(seed * 13 + 5);
    // The paper: lattice points on the top and sides (not the underside).
    const lat: [number, number, number][] = [];
    const where = (l: [number, number, number]): V3 => [(l[0] / n[0] - 0.5) * w, (l[1] / n[1]) * h, (l[2] / n[2] - 0.5) * d];
    for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let k = 0; k <= n[2]; k++) {
        const onTopOrSide = i === 0 || i === n[0] || j === n[1] || k === 0 || k === n[2];
        if (onTopOrSide) lat.push([i, j, k]);
    }

    // The rips: walks over the box's surface (centred on its middle), wrapping round the edges.
    const samples: V3[] = [];
    /** When the tear reaches each point of each rip (it runs along, a step every RIP_STEP_MS). */
    const times: number[] = [];
    const step = spacing * 0.5;
    const walk = (p: V3, dir: V3, maxSteps: number, stopNear: number, t0: number) => {
        const mine: V3[] = [[...p] as V3]; // from where it starts
        for (let s = 0; s < maxSteps; s++) {
            // Wander: turn a little about the face's normal.
            const f = [0, 1, 2].find(a => Math.abs(Math.abs(p[a]) - half[a]) < 1e-6) ?? 1;
            const turn = (r() - 0.5) * 0.36;
            const [u, v] = [0, 1, 2].filter(a => a !== f);
            const du = dir[u], dv = dir[v];
            dir[u] = du * Math.cos(turn) - dv * Math.sin(turn);
            dir[v] = du * Math.sin(turn) + dv * Math.cos(turn);
            const q: V3 = [p[0] + dir[0] * step, p[1] + dir[1] * step, p[2] + dir[2] * step];
            // Off the edge of this face: over onto the next one.
            for (const a of [u, v]) {
                const over = Math.abs(q[a]) - half[a];
                if (over <= 0) continue;
                const sa = Math.sign(q[a]), sf = Math.sign(p[f]) || 1;
                q[a] = sa * half[a];
                q[f] = sf * half[f] - sf * over;
                dir[f] = -sf * Math.abs(dir[a]);
                dir[a] = 0;
            }
            const len = Math.hypot(...dir) || 1;
            dir = dir.map(x => x / len) as V3;
            p = q;
            // Out at the bottom (y is centred: the bottom is -h/2): it runs right off the edge.
            if (p[1] <= -half[1] + 1e-6) { mine.push(p); break; }
            if (s > 4 && samples.some(o => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < stopNear)) { mine.push(p); break; }
            mine.push(p);
        }
        samples.push(...mine);
        mine.forEach((_, i) => times.push(t0 + i * RIP_STEP_MS));
    };
    // A full rip: from the bottom of one side, up, over the top (wherever it wanders) and down.
    const side = (fi: number): [number, number] => [[0, -1], [0, 1], [2, -1], [2, 1]][fi] as [number, number];
    const fullRip = () => {
        const [a, sgn] = side(Math.floor(r() * 4));
        const other = a === 0 ? 2 : 0;
        const p: V3 = [0, -half[1] + 0.001, 0];
        p[a] = sgn * half[a];
        p[other] = (r() - 0.5) * size[other] * 0.7;
        const tilt = (r() - 0.5) * 1.2;
        const dir: V3 = [0, Math.cos(tilt), 0];
        dir[other] = Math.sin(tilt);
        walk(p, dir, 160, 0, CLOTH_FROM);
    };
    // Rip it until it really comes apart (a rip that wanders back down to the bottom too soon doesn't
    // split anything): at least one full rip that runs from the bottom, over the top, to the bottom.
    for (let tries = 0; tries < 6; tries++) {
        const before = samples.length;
        fullRip();
        const ys = samples.slice(before).map(q => q[1]);
        if (ys.length && Math.max(...ys) >= half[1] - 1e-6) break; // it got over the top
        samples.length = before;
        times.length = before;
    }
    // More rips (none, one or two), branching off the first somewhere and running off sideways.
    const more = Math.floor(r() * 3);
    for (let m = 0; m < more && samples.length > 8; m++) {
        const at0 = Math.floor(samples.length * (0.25 + r() * 0.5));
        const from = samples[at0];
        const f = [0, 1, 2].find(a => Math.abs(Math.abs(from[a]) - half[a]) < 1e-6) ?? 1;
        const [u, v] = [0, 1, 2].filter(a => a !== f);
        const ang = r() * Math.PI * 2;
        const dir: V3 = [0, 0, 0];
        dir[u] = Math.cos(ang);
        dir[v] = Math.sin(ang);
        walk([...from] as V3, dir, 80, spacing * 1.2, times[at0]); // it branches off as the first rip passes
    }
    // A rip takes no paper away: it parts it along a line. What it cuts is whatever crosses that line
    // (a link between two points, the edge of a triangle), at the moment the tear gets there.
    const index = new Map(lat.map((l, i) => [l.join(','), i]));
    const at = (l: number[]) => index.get(l.join(','));
    const rest0 = new Float32Array(lat.flatMap(where));
    const pt = (i: number): V3 => [rest0[i * 3], rest0[i * 3 + 1] - half[1], rest0[i * 3 + 2]];
    /** When the tear cuts the segment from a to b (Infinity: never), if it passes right by it. */
    const cutAt = (a: number, b: number) => {
        const A = pt(a), B = pt(b);
        const ab: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const ll = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
        let when = Infinity;
        samples.forEach((o, si) => {
            const t = Math.max(0, Math.min(1, ((o[0] - A[0]) * ab[0] + (o[1] - A[1]) * ab[1] + (o[2] - A[2]) * ab[2]) / ll));
            const dd = Math.hypot(A[0] + ab[0] * t - o[0], A[1] + ab[1] * t - o[1], A[2] + ab[2] * t - o[2]);
            if (dd < step * 0.9 && times[si] < when) when = times[si];
        });
        return when;
    };
    const shareFace = (a: number[], b: number[]) => [0, 1, 2].some(x => (a[x] === 0 && b[x] === 0) || (a[x] === n[x] && b[x] === n[x]));
    // The paper's triangles: each face's squares, facing out (on the lattice, before any tearing).
    const tri0: number[][] = [];
    for (const f of [0, 1, 2]) for (const sideVal of [0, n[f]]) {
        if (f === 1 && sideVal === 0) continue; // no underside
        const [u, v] = [0, 1, 2].filter(x => x !== f);
        // U x V points along +f when v follows u round the axes; flip it to face out on the low side.
        const flip = ((u + 1) % 3 === v ? 1 : -1) * (sideVal === 0 ? -1 : 1) < 0;
        for (let i = 0; i < n[u]; i++) for (let j = 0; j < n[v]; j++) {
            const c = (du: number, dv: number) => { const l = [0, 0, 0]; l[f] = sideVal; l[u] = i + du; l[v] = j + dv; return at(l)!; };
            const [a, b, cc, e] = [c(0, 0), c(1, 0), c(0, 1), c(1, 1)];
            for (const [x, y, z] of [[a, b, cc], [b, e, cc]]) tri0.push(flip ? [x, z, y] : [x, y, z]);
        }
    }
    // Which side of the rips each triangle is on: triangles that share an edge the rips don't cross
    // are on the same piece. (The pieces are torn along triangle edges, so none is lost.)
    const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const edgeTris = new Map<string, number[]>();
    tri0.forEach((t, ti) => { for (let e = 0; e < 3; e++) { const k = edgeKey(t[e], t[(e + 1) % 3]); edgeTris.set(k, [...(edgeTris.get(k) ?? []), ti]); } });
    const parent = tri0.map((_, i) => i);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    const crossed = new Map<string, number>();
    for (const [k, ts] of edgeTris) {
        const [a, b] = k.split('-').map(Number);
        const when = cutAt(a, b);
        if (when < Infinity) crossed.set(k, when);
        else if (ts.length === 2) parent[find(ts[0])] = find(ts[1]);
    }
    // A scrap of only a triangle or two goes with a neighbour (it would only be confetti).
    const sizeOf = new Map<number, number>();
    tri0.forEach((_, i) => sizeOf.set(find(i), (sizeOf.get(find(i)) ?? 0) + 1));
    tri0.forEach((t, ti) => {
        if ((sizeOf.get(find(ti)) ?? 0) > 3) return;
        for (let e = 0; e < 3; e++) for (const o of edgeTris.get(edgeKey(t[e], t[(e + 1) % 3])) ?? []) {
            if (find(o) !== find(ti) && (sizeOf.get(find(o)) ?? 0) > 3) { parent[find(ti)] = find(o); return; }
        }
    });
    // Split the points along the rips: one copy for each piece that uses it.
    const copyOf = new Map<string, number>();
    const pos: number[] = [];
    const origin: number[] = [];
    const comp: number[] = [];
    const copy = (v: number, c: number) => {
        const k = `${v}/${c}`;
        let id = copyOf.get(k);
        if (id === undefined) {
            id = origin.length;
            copyOf.set(k, id);
            origin.push(v);
            comp.push(c);
            pos.push(rest0[v * 3], rest0[v * 3 + 1], rest0[v * 3 + 2]);
        }
        return id;
    };
    const tris: number[] = [];
    tri0.forEach((t, ti) => { const c = find(ti); for (const v of t) tris.push(copy(v, c)); });
    const rest = new Float32Array(pos);
    const dist = (a: number, b: number) => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
    // Each piece holds its shape: the lattice's links, between the copies on the same piece.
    const links: Link[] = [];
    const comps = [...new Set(comp)];
    lat.forEach((l, ai) => {
        const tryLink = (dl: number[], k: number) => {
            const m = [l[0] + dl[0], l[1] + dl[1], l[2] + dl[2]];
            const bi = at(m);
            if (bi === undefined || !shareFace(l, m)) return;
            const mi = k === 0.25 ? at([l[0] + dl[0] / 2, l[1] + dl[1] / 2, l[2] + dl[2] / 2]) : undefined;
            if (k === 0.25 && mi === undefined) return;
            for (const c of comps) {
                const a = copyOf.get(`${ai}/${c}`), b = copyOf.get(`${bi}/${c}`);
                if (a === undefined || b === undefined) continue;
                if (mi !== undefined && copyOf.get(`${mi}/${c}`) === undefined) continue;
                links.push({ a, b, rest: dist(a, b), k });
            }
        };
        for (const dl of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) tryLink(dl, 1);
        for (const dl of [[1, 1, 0], [1, -1, 0], [1, 0, 1], [1, 0, -1], [0, 1, 1], [0, 1, -1]]) tryLink(dl, 0.9);
        for (const dl of [[2, 0, 0], [0, 2, 0], [0, 0, 2]]) tryLink(dl, 0.25);
    });
    // Until the tear gets there, the copies of a point are welded together (one sheet); the weld
    // snaps as the tear runs past.
    const tornAt = new Array(origin.length).fill(Infinity);
    const byPoint = new Map<number, number[]>();
    origin.forEach((v, id) => byPoint.set(v, [...(byPoint.get(v) ?? []), id]));
    for (const [v, ids] of byPoint) {
        if (ids.length < 2) continue;
        // When the tear passes: the first time it crosses an edge from this point.
        let when = Infinity;
        for (const [k, t] of crossed) { const [a, b] = k.split('-').map(Number); if ((a === v || b === v) && t < when) when = t; }
        if (when === Infinity) when = CLOTH_FROM;
        for (const id of ids) tornAt[id] = when;
        for (const id of ids.slice(1)) links.push({ a: ids[0], b: id, rest: 0, k: 1, cut: when });
    }
    // A hand for each piece of any size: it takes the piece by its torn edge, high up, once the tear
    // has got there, and pulls it out (away from the middle of the box) and up. One after another,
    // in a random order.
    const order = comps.slice().sort(() => r() - 0.5);
    const hands: Hand[] = [];
    let next = CLOTH_FROM;
    for (const pc of order) {
        const members = origin.map((_, i) => i).filter(i => comp[i] === pc);
        if (members.length < 6) continue;
        const edge = members.filter(i => tornAt[i] < Infinity).sort((a, b) => rest[b * 3 + 1] - rest[a * 3 + 1]);
        if (!edge.length) continue;
        const top = edge[0];
        const grip = edge.filter(i => dist(i, top) < spacing * 2.6).slice(0, 8);
        let cx = 0, cz = 0;
        for (const i of members) { cx += rest[i * 3]; cz += rest[i * 3 + 2]; }
        const len = Math.hypot(cx, cz) || 1;
        const ready = Math.max(...grip.map(i => tornAt[i])) + 30;
        const start = Math.max(next, ready);
        next = start + 60 + Math.round(r() * 80);
        hands.push({ idx: grip, out: [cx / len, 0, cz / len], start, reach: 0.32 + r() * 0.22, lift: 0.2 + r() * 0.22 });
    }
    // The paper folded under is taped along the bottom edge until it gives.
    const taped = origin.map((v, i) => (lat[v][1] === 0 ? i : -1)).filter(i => i >= 0);
    return { nu: 0, nv: 0, rest, start: CLOTH_FROM, kind: 'grab', out: [0, 0, 0], links, tris, hands, taped };
}

/** The points down one column of a sheet (u = i), bottom to top. */
const column = (nu: number, nv: number, i: number) => Array.from({ length: nv + 1 }, (_, j) => j * (nu + 1) + i);

/**
 * A tube (or bottle): the paper round it is torn down the front and the back, into two halves. A hand
 * grabs each half at the front tear and pulls it open and away; the back tear holds a moment, then
 * gives. Each half runs up the body, over the shoulder and up the neck.
 */
export function buildTubeSheets(r: number, bodyH: number, neckR: number, top: number, seed = 0): Sheet[] {
    // The outline from bottom to top: (radius, height).
    const shoulder = bodyH + Math.min(0.16, (top - bodyH) * 0.5);
    const profile: [number, number][] = [];
    const nBody = 6, nNeck = 3;
    for (let j = 0; j <= nBody; j++) profile.push([r, (j / nBody) * bodyH]);
    profile.push([(r + neckR) / 2, (bodyH + shoulder) / 2], [neckR, shoulder]);
    for (let j = 1; j <= nNeck; j++) profile.push([neckR, shoulder + (j / nNeck) * (top - shoulder)]);
    const nv = profile.length - 1, nu = 7;
    // The tears wander a little either side of straight down.
    const lines = [tearLine(seed && seed * 3 + 1), tearLine(seed && seed * 3 + 2)];
    const wander = (y: number, k: number) => (seed ? lines[k ? 1 : 0](y) * 2.2 : Math.sin(y * 19.3 + k) * 0.07 + Math.sin(y * 41.9 + k * 2) * 0.035);
    return [0, 1].map(half => {
        const rest: number[] = [];
        for (const [rad, y] of profile) for (let i = 0; i <= nu; i++) {
            // Round from the front tear (angle 0 on this half's side) to the back tear (pi).
            const a0 = half * Math.PI + wander(y, half), a1 = (half + 1) * Math.PI + wander(y, (half + 1) % 2);
            const a = a0 + (i / nu) * (a1 - a0);
            rest.push(rad * Math.sin(a), y, rad * Math.cos(a));
        }
        // Half 0 is round the +x side (its front tear is column 0); half 1 round -x (its front tear is column nu).
        const front = column(nu, nv, half === 0 ? 0 : nu), back = column(nu, nv, half === 0 ? nu : 0);
        return {
            nu, nv, rest: new Float32Array(rest), start: CLOTH_FROM + half * 80, kind: 'grab',
            out: half === 0 ? [0.8, 0, 0.6] : [-0.8, 0, 0.6], hand: front, taped: back, reach: 0.5, lift: 0.25, tapeMs: 160,
        } as Sheet;
    });
}

/**
 * A poster tube lying on its side (along x, its middle `r` up): the paper rolled round it and twisted
 * shut past each end. It's torn along the top and taped along the bottom; a hand grabs each half at
 * the top tear and pulls it out to its side (front or back) and away.
 */
export function buildPosterSheets(r: number, len: number, ends: number, seed = 0): Sheet[] {
    // The outline along x: (x, radius), pinched in past each end and flaring out a little.
    const profile: [number, number][] = [];
    const nBody = 12;
    profile.push([-len / 2 - ends, r * 0.62], [-len / 2 - ends * 0.6, r * 0.3]);
    for (let j = 0; j <= nBody; j++) profile.push([-len / 2 + (j / nBody) * len, r]);
    profile.push([len / 2 + ends * 0.6, r * 0.3], [len / 2 + ends, r * 0.62]);
    const nv = profile.length - 1, nu = 7;
    const lines = [tearLine(seed && seed * 7 + 1), tearLine(seed && seed * 7 + 2)];
    const wander = (x: number, k: number) => (seed ? lines[k](x) * 1.6 : Math.sin(x * 9.3 + k) * 0.06 + Math.sin(x * 23.9 + k * 2) * 0.03);
    return [0, 1].map(half => {
        const side = half === 0 ? 1 : -1;
        const rest: number[] = [];
        for (const [x, rad] of profile) for (let i = 0; i <= nu; i++) {
            // From the top tear (angle 0) round this half's side to the bottom (pi). The back half is
            // the front mirrored, so its tears wander the other way to meet the front's.
            const a0 = side * wander(x, 0), a1 = Math.PI + side * wander(x, 1) * 0.5;
            const a = a0 + (i / nu) * (a1 - a0);
            rest.push(x, r + rad * Math.cos(a), side * rad * Math.sin(a));
        }
        return {
            nu, nv, rest: new Float32Array(rest), start: CLOTH_FROM + half * 80, kind: 'grab',
            out: [half === 0 ? 0.25 : -0.25, 0.5, side], hand: column(nu, nv, 0), taped: column(nu, nv, nu), reach: 0.55, lift: 0.3, tapeMs: 160,
        } as Sheet;
    });
}

/** A poster tube's ribbon: one band round its middle (round the x axis), cut on top; pulled by one end, it unwinds and falls away. */
export function buildPosterRibbon(r: number, cy: number, width: number): Sheet {
    const nv = 30, rest: number[] = [];
    for (let j = 0; j <= nv; j++) {
        const a = 0.12 + (j / nv) * (Math.PI * 2 - 0.24);
        for (const dx of [-width / 2, width / 2]) rest.push(dx, cy + r * Math.cos(a), r * Math.sin(a));
    }
    return { nu: 1, nv, rest: new Float32Array(rest), start: UNTIE, kind: 'ribbon', out: [0.5, 1, 0.5], bend: 0.04 };
}

/** A tube's ribbon: one band round its middle, cut at the front; pulled up by one end, it slides off over the neck. */
export function buildTubeRibbon(r: number, y: number, width: number): Sheet {
    const nv = 30, rest: number[] = [];
    for (let j = 0; j <= nv; j++) {
        const a = 0.12 + (j / nv) * (Math.PI * 2 - 0.24);
        for (const dy of [-width / 2, width / 2]) rest.push(r * Math.sin(a), y + dy, r * Math.cos(a));
    }
    return { nu: 1, nv, rest: new Float32Array(rest), start: UNTIE, kind: 'ribbon', out: [0.4, 1, 0.6], bend: 0.04 };
}

/**
 * A gift bag's tissue paper: a few crumpled sheets standing up out of the bag. Each is pulled up by
 * its top edge and out to one side, and floats away. (A bag has no paper to tear.)
 */
export function buildTissue(w: number, d: number, inside: number, top: number): Sheet[] {
    const nu = 5, nv = 5;
    const sheets: [number, number, number][] = [[-0.2, -0.06, -0.35], [0.05, 0.05, 0.1], [0.24, -0.02, 0.4]]; // x, z, tilt
    return sheets.map(([x0, z0, tilt], n) => {
        const rest: number[] = [];
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
            const u = i / nu - 0.5, v = j / nv;
            const y = inside + v * (top - inside);
            // Crumpled: folds across it, and fanned out more toward the top.
            const crumple = Math.sin(u * 9 + n * 2) * 0.05 * (0.3 + v);
            rest.push(x0 + u * w * 0.55 + tilt * v * 0.25, y, z0 + crumple + u * d * 0.1);
        }
        return {
            nu, nv, rest: new Float32Array(rest), start: CLOTH_FROM + n * 110, kind: 'grab',
            out: [x0 >= 0 ? 0.7 : -0.7, 0.9, 0.3], reach: 0.9, lift: 0.5, bend: 0.06, taped: [],
        } as Sheet;
    });
}

/**
 * A lumpy gift: paper crumpled round something odd-shaped, a lumpy ball. Torn down the front and back
 * like a tube's, and pulled open the same way.
 */
export function buildLumpySheets(rx: number, ry: number, rz: number, cy: number, seed = 0): Sheet[] {
    const lines = [tearLine(seed && seed * 5 + 1), tearLine(seed && seed * 5 + 2)];
    const nu = 7, nv = 8;
    const lump = (a: number, t: number) => 1 + Math.sin(a * 3 + t * 2) * 0.05 + Math.sin(a * 5 - t * 3) * 0.03;
    return [0, 1].map(half => {
        const rest: number[] = [];
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
            // From near the bottom (j = 0) up to near the top; round from the front tear to the back.
            const t = Math.PI * (0.87 - (j / nv) * 0.74);
            const tw = (k: number) => (seed ? lines[k](t) * 2 : Math.sin(t * 5 + k * 2) * 0.12);
            const a0 = half * Math.PI + tw(half), a1 = (half + 1) * Math.PI + tw((half + 1) % 2);
            const a = a0 + (i / nu) * (a1 - a0), k = lump(a, t);
            rest.push(rx * k * Math.sin(t) * Math.sin(a), cy + ry * k * Math.cos(t), rz * k * Math.sin(t) * Math.cos(a));
        }
        return {
            nu, nv, rest: new Float32Array(rest), start: CLOTH_FROM + half * 80, kind: 'grab',
            out: half === 0 ? [0.8, 0, 0.6] : [-0.8, 0, 0.6],
            hand: column(nu, nv, half === 0 ? 0 : nu).slice(Math.ceil(nv / 2)), taped: column(nu, nv, half === 0 ? nu : 0), reach: 0.5, lift: 0.3, tapeMs: 120,
        } as Sheet;
    });
}

/** A sheet's links: its own, or a grid's. */
export function linksOf(s: Sheet): Link[] {
    if (s.links) return s.links;
    const links: Link[] = [];
    const at = (i: number, j: number) => j * (s.nu + 1) + i;
    const dist = (a: number, b: number) => Math.hypot(s.rest[a * 3] - s.rest[b * 3], s.rest[a * 3 + 1] - s.rest[b * 3 + 1], s.rest[a * 3 + 2] - s.rest[b * 3 + 2]);
    const link = (a: number, b: number, k: number) => links.push({ a, b, rest: dist(a, b), k });
    for (let j = 0; j <= s.nv; j++) for (let i = 0; i <= s.nu; i++) {
        if (i < s.nu) link(at(i, j), at(i + 1, j), 1);
        if (j < s.nv) link(at(i, j), at(i, j + 1), 1);
        if (i < s.nu && j < s.nv) { link(at(i, j), at(i + 1, j + 1), 0.9); link(at(i + 1, j), at(i, j + 1), 0.9); }
        // Two apart: it resists bending, and remembers being folded over the edge.
        if (i + 2 <= s.nu) link(at(i, j), at(i + 2, j), s.bend ?? 0.25);
        if (j + 2 <= s.nv) link(at(i, j), at(i, j + 2), s.bend ?? 0.25);
    }
    return links;
}

/** What's inside, which the paper can't pass through: a box (half its width and depth, its height), or round (a can: `hx` is its radius). */
export type ClothBox = { hx: number; hz: number; top: number; round?: boolean; /** Where it starts (default: the floor of the gift, 0). */ bottom?: number; /** Torn live only: an egg (its radii and middle's height) instead; or a rod lying along x (its radius, its middle's height, half its length). */ egg?: [number, number, number, number]; rod?: [number, number, number] };

/**
 * Runs it: every sheet's points at every step, from CLOTH_FROM to CLOTH_TO. `box`: the plain box
 * inside, which the paper can't pass through (half its width and depth, and its height).
 */
export function simulate(sheets: Sheet[], box: ClothBox, window: ClothWindow = PAPER_WINDOW): Float32Array[][] {
    const dt = CLOTH_STEP_MS / 1000;
    const steps = stepsIn(window);
    return sheets.map(s => {
        const n = s.rest.length / 3;
        const p = Float32Array.from(s.rest), prev = Float32Array.from(s.rest);
        const links = linksOf(s);
        const row = (j: number) => Array.from({ length: s.nu + 1 }, (_, i) => j * (s.nu + 1) + i);
        const tape = s.taped ?? row(0);
        const hands: Hand[] = s.hands ?? (s.kind === 'grab' ? [{ idx: s.hand ?? row(s.nv), out: s.out, start: s.start, reach: s.reach ?? 0.75, lift: s.lift ?? 0.55 }] : []);
        const frames: Float32Array[] = [Float32Array.from(p)];
        const margin = 0.03;
        const floor = box.bottom ?? 0;
        let flicked = false;
        // A ribbon's cut end, the one that's pulled.
        const end = row(0);
        /** The box is solid: anything inside it goes out the nearest side. */
        const collide = () => {
                if (box.round) for (let k = 0; k < n; k++) {
                    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
                    const rr = Math.hypot(x, z), or = box.hx + margin - rr;
                    const oy = box.top + margin - y, ob = y - floor + margin;
                    if (or <= 0 || oy <= 0 || ob <= 0) continue;
                    const least = Math.min(or, oy, ob);
                    if (least === or) { const f = (box.hx + margin) / (rr || 1e-6); p[k * 3] = (rr ? x : box.hx) * f; p[k * 3 + 2] = z * f; }
                    else if (least === oy) p[k * 3 + 1] = box.top + margin;
                    else p[k * 3 + 1] = floor - margin;
                }
                else for (let k = 0; k < n; k++) {
                    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
                    const ox = box.hx + margin - Math.abs(x), oz = box.hz + margin - Math.abs(z);
                    const oy = box.top + margin - y, ob = y - floor + margin; // to the top, and to the bottom
                    if (ox <= 0 || oz <= 0 || oy <= 0 || ob <= 0) continue;
                    const least = Math.min(ox, oz, oy, ob);
                    if (least === ox) p[k * 3] = Math.sign(x || 1) * (box.hx + margin);
                    else if (least === oz) p[k * 3 + 2] = Math.sign(z || 1) * (box.hz + margin);
                    else if (least === oy) p[k * 3 + 1] = box.top + margin;
                    else p[k * 3 + 1] = floor - margin;
                }
        };
        for (let step = 1; step <= steps; step++) {
            const ms = window.from + step * CLOTH_STEP_MS;
            const since = ms - s.start;
            if (since < 0) { frames.push(Float32Array.from(p)); continue; }
            if (s.kind === 'flick' && !flicked) {
                // Flicked open: the top edge (and a little of what's below) starts moving out and up.
                flicked = true;
                for (let j = 0; j <= s.nv; j++) for (const k of row(j)) {
                    const f = (j / s.nv) ** 2;
                    prev[k * 3] -= s.out[0] * 1.6 * f * dt;
                    prev[k * 3 + 1] -= 0.5 * f * dt;
                    prev[k * 3 + 2] -= s.out[2] * 1.6 * f * dt;
                }
            }
            // Move: what it was doing, slowed a touch by the air, and gravity.
            for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) {
                const x = p[k * 3 + c];
                p[k * 3 + c] += (x - prev[k * 3 + c]) * DAMP - (c === 1 ? GRAVITY * dt * dt : 0);
                prev[k * 3 + c] = x;
            }
            const taped = s.kind !== 'ribbon' && since < (s.tapeMs ?? TAPE_MS);
            const tug = s.kind === 'ribbon' && since < RIBBON_HOLD_MS ? 1.7 * (since / RIBBON_HOLD_MS) ** 1.5 : -1;
            // Each hand pulls its torn edge out and up, easing in, then lets go.
            const pulls = hands.map(hd => {
                const t = ms - hd.start;
                if (t < 0 || t >= GRAB_MS) return -1;
                const e = t / GRAB_MS;
                return 1 - (1 - e) * (1 - e);
            });
            // A long thin ribbon needs more passes for a pull at one end to reach the other.
            const passes = s.kind === 'ribbon' ? ITERATIONS * 4 : ITERATIONS;
            for (let it = 0; it < passes; it++) {
                for (const l of links) {
                    if (l.cut !== undefined && ms >= l.cut) continue;
                    const ax = l.a * 3, bx = l.b * 3;
                    const dx = p[bx] - p[ax], dy = p[bx + 1] - p[ax + 1], dz = p[bx + 2] - p[ax + 2];
                    const len = Math.hypot(dx, dy, dz) || 1e-6;
                    const c = ((len - l.rest) / len) * 0.5 * l.k;
                    p[ax] += dx * c; p[ax + 1] += dy * c; p[ax + 2] += dz * c;
                    p[bx] -= dx * c; p[bx + 1] -= dy * c; p[bx + 2] -= dz * c;
                }
                hands.forEach((hd, hi) => {
                    const pull = pulls[hi];
                    if (pull < 0) return;
                    for (const k of hd.idx) {
                        const tx = s.rest[k * 3] + hd.out[0] * hd.reach * pull;
                        const ty = s.rest[k * 3 + 1] + hd.out[1] * hd.reach * pull + hd.lift * Math.sin(pull * Math.PI * 0.75);
                        const tz = s.rest[k * 3 + 2] + hd.out[2] * hd.reach * pull;
                        p[k * 3] += (tx - p[k * 3]) * 0.3; p[k * 3 + 1] += (ty - p[k * 3 + 1]) * 0.3; p[k * 3 + 2] += (tz - p[k * 3 + 2]) * 0.3;
                    }
                });
                if (tug >= 0) for (const k of end) for (let c = 0; c < 3; c++) {
                    p[k * 3 + c] += (s.rest[k * 3 + c] + s.out[c] * tug - p[k * 3 + c]) * 0.08;
                }
                if (taped) for (const k of tape) for (let c = 0; c < 3; c++) p[k * 3 + c] = s.rest[k * 3 + c];
                collide();
            }
            // Strain limiting: paper and ribbon barely stretch, so a link pulled more than a tenth
            // past its length (by a fast pull, or the box pushing back) is brought back.
            // It alternates with keeping out of the box, so the two settle together.
            const limited = links.filter(l => l.k === 1);
            for (let round = 0; round < 3; round++) {
            if (round) collide();
            for (let pass = 0; pass < 6; pass++) for (const l of limited) {
                if (l.cut !== undefined && ms >= l.cut) continue;
                const ax = l.a * 3, bx = l.b * 3;
                const dx = p[bx] - p[ax], dy = p[bx + 1] - p[ax + 1], dz = p[bx + 2] - p[ax + 2];
                const len = Math.hypot(dx, dy, dz);
                if (len <= l.rest * 1.1) continue;
                const c = ((len - l.rest * 1.1) / len) * 0.5;
                p[ax] += dx * c; p[ax + 1] += dy * c; p[ax + 2] += dz * c;
                p[bx] -= dx * c; p[bx + 1] -= dy * c; p[bx + 2] -= dz * c;
            }
            }
            collide();
            frames.push(Float32Array.from(p));
        }
        return frames;
    });
}

/** Where it is `ms` in (between two steps, blended), into `out`. */
export function clothAt(frames: Float32Array[], ms: number, out: Float32Array, from: number = CLOTH_FROM) {
    const f = Math.max(0, Math.min(frames.length - 1, (ms - from) / CLOTH_STEP_MS));
    const i = Math.floor(f), t = f - i;
    const a = frames[i], b = frames[Math.min(frames.length - 1, i + 1)];
    for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * t;
    return out;
}

/** The paper fades as the last of it falls away, gone by the time the lid strains. */
export const clothFadeAt = (ms: number) => Math.max(0, Math.min(1, (CLOTH_TO - 20 - ms) / 220));
/** The ribbon too, before the paper tears. */
export const ribbonFadeAt = (ms: number) => Math.max(0, Math.min(1, (RIBBON_WINDOW.to - 20 - ms) / 200));

/** A run's steps in one buffer (to hand between threads without copying), and back into steps. */
export function packFrames(frames: Float32Array[]): Float32Array {
    const size = frames[0]?.length ?? 0;
    const out = new Float32Array(frames.length * size);
    frames.forEach((f, i) => out.set(f, i * size));
    return out;
}
export function unpackFrames(buf: Float32Array, size: number): Float32Array[] {
    return Array.from({ length: size ? buf.length / size : 0 }, (_, i) => buf.subarray(i * size, (i + 1) * size));
}
