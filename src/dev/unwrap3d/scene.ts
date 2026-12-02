import * as THREE from 'three';
import { clothAt, clothFadeAt, ribbonFadeAt, type Sheet } from './cloth';
import { requestCloth } from './clothRunner';
import { LUMP, RT, RW, TUBE, TUBE_CAN, boxDims, buildFromRecipe, innerBox, plansFor, type ClothPlan, type ClothQuality } from './recipe';
import { UNTIE, FLAP_STARTS, bobAt, bowAt, boxGoneAt, flapAt, flyAt, lidAt, pushInAt, ribbonAt, shardAt, type Shard } from './timeline';

/**
 * The 3D unwrap: the gift, built like the table's (flat-shaded, a dark outline), its paper cut into
 * triangles that tear off. `renderAt(ms)` draws any moment, so it can be scrubbed and replayed.
 *
 * Every shape unwraps as cloth (simulated ahead of time: cloth.ts); boxes can also peel or shatter.
 */
export type Unwrap3DOptions = {
    shape: 'box' | 'flat' | 'tube' | 'bag' | 'lumpy';
    paper: string;
    ribbon: string;
    /** How big it is (the 2D reveal's SIZE_SCALE). */
    size: number;
    /** How the paper comes off: peeled in flaps, or shattered into triangles. */
    tear: 'peel' | 'shatter' | 'cloth';
    /** Which way this gift comes apart (0: the plain way). The same seed tears the same way every time. */
    seed?: number;
    /** 'low': coarser paper (slow devices). */
    quality?: ClothQuality;
    /** Testing: the worker answers this much later, like a slow device. */
    workerDelayMs?: number;
};
/** Where things are on the canvas, in CSS pixels: where it starts (on the table) and where it ends up. */
export type ScreenPoint = { x: number; y: number };

export interface Unwrap3DScene {
    /** Where it's drawn: the one canvas every unwrap shares (put it on the page; take it off after). */
    canvas: HTMLCanvasElement;
    resize(width: number, height: number): void;
    renderAt(ms: number, from: ScreenPoint, to: ScreenPoint): void;
    dispose(): void;
}

const OUTLINE = '#2b2118';
const KRAFT = '#cf9d63', KRAFT_DARK = '#b8864f', KRAFT_LID = '#e3b77e';
/** How tall the gift stands on screen once it's arrived, as a share of the canvas height. */
const SCREEN_SHARE = 0.2;

/** A number from 0 to 1 that's the same every time for the same input (so the tear is the same on a replay). */
const rand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const addLights = (scene: THREE.Scene) => {
    scene.add(new THREE.HemisphereLight('#fffaf0', '#b9a98a', 1.6));
    const sun = new THREE.DirectionalLight('#ffffff', 1.6);
    sun.position.set(-4, 10, 6);
    scene.add(sun);
};

/**
 * One renderer (and canvas) for every unwrap in the session: making a WebGL renderer and compiling
 * its shaders is the slow part of starting one (on a slow phone, most of a second), so it's done
 * once. A few materials of every kind the unwraps use are kept for good, so their compiled shaders
 * stay too (three.js lets a shader go when the last material using it is thrown away); they're
 * compiled in the background, using the browser's parallel compiling where it has it.
 */
let shared: { renderer: THREE.WebGLRenderer; warm: Promise<void> } | null = null;
function sharedRenderer() {
    if (shared) return shared;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.dataset.testid = 'unwrap3d-canvas';
    renderer.domElement.className = 'w-full h-full';
    const keeper = new THREE.Scene();
    addLights(keeper);
    const tiny = new THREE.PlaneGeometry(0.001, 0.001);
    const kinds: THREE.Material[] = [];
    for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) for (const transparent of [false, true]) {
        kinds.push(new THREE.MeshLambertMaterial({ flatShading: true, side, transparent }));
        kinds.push(new THREE.MeshBasicMaterial({ side, transparent }));
    }
    for (const m of kinds) keeper.add(new THREE.Mesh(tiny, m));
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    const warm = renderer.compileAsync(keeper, camera).then(() => undefined, () => undefined);
    shared = { renderer, warm };
    return shared;
}

export function createUnwrap3D(opts: Unwrap3DOptions): Unwrap3DScene {
    const { renderer, warm } = sharedRenderer();
    const canvas = renderer.domElement;
    delete canvas.dataset.cloth;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(0, 0, 8);
    addLights(scene);

    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };
    const mats = new Map<string, THREE.Material>();
    const mat = (color: string, side: THREE.Side = THREE.FrontSide) => {
        const key = `${color}/${side}`;
        let m = mats.get(key);
        if (!m) mats.set(key, (m = keep(new THREE.MeshLambertMaterial({ color, flatShading: true, side }))));
        return m;
    };
    const outlineMat = keep(new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide }));
    /** A shape with the table's outline: a slightly bigger copy, drawn inside out behind it. */
    const mesh = (geo: THREE.BufferGeometry, color: string, outline = 1.06) => {
        keep(geo);
        const m = new THREE.Mesh(geo, mat(color));
        if (outline) {
            const o = new THREE.Mesh(geo, outlineMat);
            o.scale.setScalar(outline);
            m.add(o);
        }
        return m;
    };

    const shape = opts.shape;
    const boxy = shape === 'box' || shape === 'flat';
    // Peeling and shattering are for boxes; everything else comes off as cloth.
    const tear = boxy ? opts.tear : 'cloth';
    // The wrapped size (a box's; for other shapes, what they stand in), and how tall it all is.
    const [w, h, d] = boxDims(shape);
    const H = shape === 'tube' ? TUBE.top : shape === 'bag' ? 1.2 : shape === 'lumpy' ? LUMP.cy + LUMP.ry : h;
    // The gift turns about its middle; this group carries it in from the table.
    const gift = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = -H / 2;
    gift.add(body);
    scene.add(gift);

    // What's inside the wrapping: a plain cardboard box (a can, for a tube), a good bit smaller than
    // the wrapping so it never pokes through it, with a lid that strains and the light from inside.
    // A gift bag is its own container: there's only tissue paper to pull out.
    const box = new THREE.Group();
    const lid = new THREE.Group();
    const glowMat = keep(new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0 }));
    let lidY = 0;
    if (shape === 'tube') {
        const cr = TUBE_CAN.r, ch = TUBE_CAN.h, capH = TUBE_CAN.cap;
        const can = mesh(new THREE.CylinderGeometry(cr, cr, ch, 10), KRAFT, 1.04);
        can.position.y = ch / 2;
        const glow = new THREE.Mesh(keep(new THREE.CircleGeometry(cr * 0.9, 10)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = ch + 0.004;
        lid.add(mesh(new THREE.CylinderGeometry(cr + 0.02, cr + 0.02, capH, 10), KRAFT_LID, 1.05));
        lidY = ch + capH / 2 - 0.02;
        box.add(can, glow);
    } else if (shape === 'bag') {
        const bag = mesh(new THREE.BoxGeometry(w, h, d), opts.paper, 1.05);
        bag.position.y = h / 2;
        const fold = mesh(new THREE.BoxGeometry(w + 0.02, 0.12, d + 0.02), opts.ribbon, 0);
        fold.position.y = h - 0.05;
        const inside = new THREE.Mesh(keep(new THREE.PlaneGeometry(w - 0.06, d - 0.06)), mat('#3b2a20'));
        inside.rotation.x = -Math.PI / 2;
        inside.position.y = h - 0.01;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(w - 0.08, d - 0.08)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = h + 0.004;
        box.add(bag, fold, inside, glow);
        for (const s of [-1, 1]) {
            const handle = mesh(new THREE.TorusGeometry(0.16, 0.035, 4, 8, Math.PI), opts.ribbon, 0);
            handle.position.set(s * 0.02, h, s * 0.14);
            box.add(handle);
        }
        lidY = h;
    } else if (shape === 'lumpy') {
        // Something odd-shaped isn't in a box: it's bundled in crumpled tissue. The bundle wobbles
        // as the thing inside pushes (the "lid" beat), then bursts off it.
        const ball = mesh(new THREE.IcosahedronGeometry(0.4, 1), '#fffdf8', 1.03);
        const pos = ball.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
            // Crumpled: each point in or out a little (the same point on each face moves together).
            const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            const k = 1 + (rand(Math.round(x * 50) * 7 + Math.round(y * 50) * 13 + Math.round(z * 50) * 29) - 0.5) * 0.16;
            pos.setXYZ(i, x * k, y * k, z * k);
        }
        ball.scale.set(1.05, 0.85, 1);
        lid.add(ball);
        lidY = LUMP.cy;
    } else {
        // A box inside a box.
        const { kw, kh, kd, lidH } = innerBox(shape);
        const base = 0;
        const kraft = mesh(new THREE.BoxGeometry(kw, kh - lidH * 0.5, kd), KRAFT, 1.03);
        kraft.position.y = base + (kh - lidH * 0.5) / 2;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(kw * 0.92, kd * 0.92)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = base + kh - lidH * 0.5 + 0.004;
        lid.add(mesh(new THREE.BoxGeometry(kw + 0.03, lidH, kd + 0.03), KRAFT_LID, 1.03));
        lidY = base + kh - lidH * 0.5 + lidH / 2;
        // A darker band round the box, so its sides read as cardboard.
        const band = mesh(new THREE.BoxGeometry(kw + 0.005, 0.05, kd + 0.005), KRAFT_DARK, 0);
        band.position.y = base + 0.06;
        box.add(kraft, glow, band);
    }
    lid.position.y = lidY;
    box.add(lid);
    body.add(box);

    // ---- The paper ----
    // While it's whole the paper has the table's outline; it goes as soon as it starts to come off.
    const paperOutline = new THREE.Group();
    const outlineOf = (geo: THREE.BufferGeometry, y: number, sx = 1, sy = 1, sz = 1) => {
        const o = new THREE.Mesh(keep(geo), outlineMat);
        o.scale.set(sx * 1.05, sy * 1.05, sz * 1.05);
        o.position.y = y;
        paperOutline.add(o);
    };
    if (boxy) outlineOf(new THREE.BoxGeometry(w, h, d), h / 2);
    else if (shape === 'tube') {
        outlineOf(new THREE.CylinderGeometry(TUBE.r, TUBE.r, TUBE.body, 10), TUBE.body / 2);
        outlineOf(new THREE.CylinderGeometry(TUBE.neck, TUBE.r * 0.8, TUBE.top - TUBE.body, 10), (TUBE.top + TUBE.body) / 2);
    } else if (shape === 'lumpy') outlineOf(new THREE.IcosahedronGeometry(1, 1), LUMP.cy, LUMP.rx, LUMP.ry, LUMP.rz);
    body.add(paperOutline);

    // Shatter: the paper cut into ragged triangles that burst off (the first prototype).
    type Piece = { mesh: THREE.Mesh; home: THREE.Vector3; out: THREE.Vector3; axis: THREE.Vector3; shard: Shard };
    const pieces: Piece[] = [];
    if (tear === 'shatter') {
        const paperGeo = new THREE.BoxGeometry(w, h, d, shape === 'flat' ? 5 : 4, shape === 'flat' ? 2 : 3, 4);
        const pos = paperGeo.getAttribute('position') as THREE.BufferAttribute;
        const half = [w / 2, h / 2, d / 2];
        for (let i = 0; i < pos.count; i++) {
            const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
            // The same corner on two faces must move together: nudge by where it is, not by its index.
            const key = v[0] * 31.7 + v[1] * 17.3 + v[2] * 7.1;
            for (let a = 0; a < 3; a++) {
                if (Math.abs(Math.abs(v[a]) - half[a]) < 1e-4) continue; // on an edge along this axis: stay put
                v[a] += (rand(key + a * 9.3) - 0.5) * (half[a] * 2) * 0.16;
            }
            pos.setXYZ(i, v[0], v[1], v[2]);
        }
        const tris = paperGeo.toNonIndexed();
        paperGeo.dispose();
        const tp = tris.getAttribute('position') as THREE.BufferAttribute;
        const paperMat = mat(opts.paper, THREE.DoubleSide);
        const paper = new THREE.Group();
        paper.position.y = h / 2;
        for (let t = 0; t < tp.count / 3; t++) {
            const a = new THREE.Vector3().fromBufferAttribute(tp, t * 3);
            const b = new THREE.Vector3().fromBufferAttribute(tp, t * 3 + 1);
            const c = new THREE.Vector3().fromBufferAttribute(tp, t * 3 + 2);
            const mid = a.clone().add(b).add(c).divideScalar(3);
            const g = keep(new THREE.BufferGeometry().setFromPoints([a.sub(mid), b.sub(mid), c.sub(mid)]));
            g.computeVertexNormals();
            const m = new THREE.Mesh(g, paperMat);
            m.position.copy(mid);
            paper.add(m);
            pieces.push({
                mesh: m, home: mid, out: mid.clone().normalize(),
                axis: new THREE.Vector3(rand(t * 3.1) - 0.5, rand(t * 5.7) - 0.5, rand(t * 8.3) - 0.5).normalize(),
                shard: { height: (mid.y + h / 2) / h, seed: rand(t * 1.37) },
            });
        }
        tris.dispose();
        body.add(paper);
    }

    // Peel: the paper as a few flaps, each a sheet hinged along one edge. The top rips down the middle
    // (a ragged line) into two halves hinged at its outer edges; each side is hinged at the bottom.
    // A sheet is printed on the front and plain white on the back, like wrapping paper, so a curl
    // shows white. Each flap curls back from its free edge round a small roller, folds over its
    // hinge, and drops: bent, never stretched, which is what makes paper read as paper.
    type Flap = {
        pos: THREE.BufferAttribute; grid: { u: number; v: number }[];
        origin: THREE.Vector3; U: THREE.Vector3; V: THREE.Vector3; N: THREE.Vector3; start: number; lv: number;
    };
    const flaps: Flap[] = [];
    const paperFront = mat(opts.paper);
    const paperBack = mat('#fbf8f1', THREE.BackSide);
    const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    /** A flap hinged along `origin` (its middle), lying along V from there, facing N; `lvAt(u)`: how far it reaches. */
    const addFlap = (origin: THREE.Vector3, V: THREE.Vector3, N: THREE.Vector3, lu: number, lvAt: (u: number) => number, start: number, nu: number, nv: number) => {
        const U = new THREE.Vector3().crossVectors(V, N); // so its triangles face N
        const grid: { u: number; v: number }[] = [];
        for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
            const u = (i / nu - 0.5) * lu;
            grid.push({ u, v: (j / nv) * lvAt(u) });
        }
        const index: number[] = [];
        for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
            const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, e = c + 1;
            index.push(a, b, c, b, e, c);
        }
        const geo = keep(new THREE.BufferGeometry());
        const pos = new THREE.BufferAttribute(new Float32Array(grid.length * 3), 3);
        pos.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', pos);
        geo.setIndex(index);
        body.add(new THREE.Mesh(geo, paperFront), new THREE.Mesh(geo, paperBack));
        flaps.push({ pos, grid, origin, U, V, N, start, lv: Math.max(...grid.map(g => g.v)) });
    };
    if (tear === 'peel') {
        // The rip across the top: a ragged line down the middle.
        const seam = (z: number) => Math.sin(z * 23.1 + 1.3) * 0.045 + Math.sin(z * 57.7) * 0.02;
        addFlap(V3(-w / 2, h, 0), V3(1, 0, 0), V3(0, 1, 0), d, u => w / 2 + seam(u), FLAP_STARTS.top, 8, 5);
        addFlap(V3(w / 2, h, 0), V3(-1, 0, 0), V3(0, 1, 0), d, u => w / 2 - seam(-u), FLAP_STARTS.top + 40, 8, 5);
        const sides: [THREE.Vector3, THREE.Vector3, number][] = [
            [V3(0, 0, d / 2), V3(0, 0, 1), w], [V3(w / 2, 0, 0), V3(1, 0, 0), d],
            [V3(0, 0, -d / 2), V3(0, 0, -1), w], [V3(-w / 2, 0, 0), V3(-1, 0, 0), d],
        ];
        sides.forEach(([o, n, lu], i) => addFlap(o, V3(0, 1, 0), n, lu, () => h, FLAP_STARTS.sides[i], 6, shape === 'flat' ? 3 : 6));
    }
    // Cloth: the paper (and ribbon) simulated as cloth ahead of time, then played back (cloth.ts).
    // The simulating, and building a box's wrap, happen in a worker (clothRunner.ts), never on the
    // page: until the results are back, the gift just stays wrapped, and if they're late (a slow
    // device) the tearing starts that much later rather than the page freezing for it.
    type Track = { pos: THREE.BufferAttribute; frames: Float32Array[] | null; buf: Float32Array };
    type Part = { plan: ClothPlan; tracks: Track[]; offset: number; ready: boolean };
    const parts: Part[] = [];
    const cloth: Track[] = [];
    const ribbonCloth: Track[] = [];
    const clothFront = keep(new THREE.MeshLambertMaterial({ color: opts.paper, flatShading: true, transparent: true }));
    const clothBack = keep(new THREE.MeshLambertMaterial({ color: '#fbf8f1', flatShading: true, side: THREE.BackSide, transparent: true }));
    // A gift bag's tissue is thin, so it shows the same both sides.
    const tissueMat = keep(new THREE.MeshLambertMaterial({ color: '#fffdf8', flatShading: true, side: THREE.DoubleSide, transparent: true }));
    const tissuePink = keep(new THREE.MeshLambertMaterial({ color: '#ffd9e4', flatShading: true, side: THREE.DoubleSide, transparent: true }));
    const ribbonMat = keep(new THREE.MeshLambertMaterial({ color: opts.ribbon, flatShading: true, side: THREE.DoubleSide, transparent: true }));
    /** A sheet's triangles: its own, a ribbon strip's, or a grid's, row by row. */
    const indexOf = (sh: Sheet) => {
        if (sh.tris) return sh.tris;
        const index: number[] = [];
        for (let j = 0; j < sh.nv; j++) for (let i = 0; i < sh.nu; i++) {
            const a = j * (sh.nu + 1) + i, b = a + 1, c = a + sh.nu + 1, e = c + 1;
            index.push(a, b, c, b, e, c);
        }
        return index;
    };
    /** Until a box's wrap is back from the worker, a plain box of its paper stands in for it. */
    const standIn = new THREE.Group();
    const attach = (part: Part, sheets: Sheet[]) => {
        if (part.tracks.length) return;
        sheets.forEach((sh, n) => {
            const geo = keep(new THREE.BufferGeometry());
            const pos = new THREE.BufferAttribute(Float32Array.from(sh.rest), 3);
            pos.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('position', pos);
            geo.setIndex(indexOf(sh));
            if (part.plan.part === 'ribbon') body.add(new THREE.Mesh(geo, ribbonMat));
            else if (shape === 'bag') body.add(new THREE.Mesh(geo, n === 1 ? tissuePink : tissueMat));
            else body.add(new THREE.Mesh(geo, clothFront), new THREE.Mesh(geo, clothBack));
            const track: Track = { pos, frames: null, buf: new Float32Array(sh.rest.length) };
            part.tracks.push(track);
            (part.plan.part === 'ribbon' ? ribbonCloth : cloth).push(track);
        });
        if (part.plan.part === 'paper') standIn.visible = false;
    };
    if (tear === 'cloth') {
        if (boxy) {
            standIn.add(new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), mat(opts.paper)));
            standIn.position.y = h / 2;
            body.add(standIn);
        }
        for (const plan of plansFor({ shape, seed: opts.seed ?? 0, quality: opts.quality ?? 'high' })) {
            const part: Part = { plan, tracks: [], offset: 0, ready: false };
            parts.push(part);
            // Everything but a box's wrap is quick to build: draw it now, wrapped (the worker builds the same).
            if (plan.recipe.make !== 'boxWrap') attach(part, buildFromRecipe(plan.recipe));
        }
    }
    const ROLL = 0.07;
    const PAPER_AT = FLAP_STARTS.top;
    const RIBBON_WINDOW_FROM = UNTIE;
    const vp = new THREE.Vector3(), np = new THREE.Vector3(), p3 = new THREE.Vector3();
    /** Lays a flap out as it is `ms` in: curled back from its free edge, folded over its hinge, dropping. */
    const shapeFlap = (f: Flap, ms: number) => {
        const s = flapAt(ms, f.start);
        // Folded over the hinge: V turns toward N.
        vp.copy(f.V).multiplyScalar(Math.cos(s.fold)).addScaledVector(f.N, Math.sin(s.fold));
        np.copy(f.N).multiplyScalar(Math.cos(s.fold)).addScaledVector(f.V, -Math.sin(s.fold));
        const curlLen = s.curl * f.lv * 0.6;
        f.grid.forEach((g, k) => {
            // Curled round a roller from the free edge back: bent, so it keeps its length.
            const v0 = f.lv - curlLen;
            let along = g.v, up = 0;
            if (g.v > v0) {
                const arc = g.v - v0, a = arc / ROLL;
                if (a <= Math.PI) { along = v0 + ROLL * Math.sin(a); up = ROLL * (1 - Math.cos(a)); }
                else { along = v0 - (arc - Math.PI * ROLL); up = 2 * ROLL; }
            }
            p3.copy(f.U).multiplyScalar(g.u).addScaledVector(vp, along).addScaledVector(np, up).multiplyScalar(Math.max(0.0001, s.scale));
            p3.add(f.origin).addScaledVector(f.N, s.drop * 0.35);
            p3.y -= s.drop;
            f.pos.setXYZ(k, p3.x, p3.y, p3.z);
        });
        f.pos.needsUpdate = true;
        return s.loose;
    };

    // ---- The ribbon ----
    // Flat ribbon that hugs the paper: one band round the box one way, the other round the other way
    // and over the first; then a bow of two loops and two tails, tied on top.
    const slab = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
        const m = mesh(new THREE.BoxGeometry(sx, sy, sz), opts.ribbon, 0);
        m.position.set(x, y, z);
        return m;
    };
    const bandX = new THREE.Group(), bandZ = new THREE.Group();
    bandX.add(
        slab(w + 2 * RT, RT, RW, 0, h + RT / 2, 0), slab(w + 2 * RT, RT, RW, 0, -RT / 2, 0),
        slab(RT, h + 2 * RT, RW, w / 2 + RT / 2, h / 2, 0), slab(RT, h + 2 * RT, RW, -w / 2 - RT / 2, h / 2, 0),
    );
    bandZ.add(
        slab(RW, RT, d + 4 * RT, 0, h + RT * 1.5, 0), slab(RW, RT, d + 4 * RT, 0, -RT * 1.5, 0),
        slab(RW, h + 4 * RT, RT, 0, h / 2, d / 2 + RT * 1.5), slab(RW, h + 4 * RT, RT, 0, h / 2, -d / 2 - RT * 1.5),
    );
    const bands = [bandX, bandZ];
    // As cloth, the ribbon is two floppy strips instead (a part, above), cut at the knot: one end of
    // each is pulled back the way it came, and the ribbon slithers round the box after it and falls away.
    if (tear !== 'cloth' && boxy) body.add(bandX, bandZ);
    const bow = new THREE.Group();
    for (const s of [-1, 1]) {
        // A loop: a ring of ribbon standing up, leaning out.
        const loop = mesh(new THREE.TorusGeometry(0.11, 0.02, 4, 10), opts.ribbon, 1.1);
        loop.scale.set(1.15, 0.85, 3.4);
        loop.rotation.set(0, s * 0.25, s * -0.55);
        loop.position.set(s * 0.12, 0.1, 0);
        // A tail: a strip lying out across the top from the knot, cut in a V at the end.
        const tail = new THREE.Group();
        const strip = mesh(new THREE.BoxGeometry(0.11, RT, 0.24), opts.ribbon, 0);
        strip.position.z = 0.12;
        const notch = mesh(new THREE.CylinderGeometry(0.078, 0.078, RT, 4, 1, false, Math.PI / 4), opts.ribbon, 0);
        notch.scale.set(1, 1, 0.5);
        notch.position.z = 0.24;
        tail.add(strip, notch);
        tail.position.set(s * 0.05, 0.002, 0.02);
        tail.rotation.y = s * 0.45 + (s > 0 ? 0 : Math.PI * 0.12);
        bow.add(loop, tail);
    }
    const knot = mesh(new THREE.BoxGeometry(0.1, 0.07, 0.1), opts.ribbon, 1.12);
    knot.position.y = 0.05;
    bow.add(knot);
    // On top: of the box, the bottle's neck, or the lump. A gift bag has no bow.
    const bowY = boxy ? h + 2 * RT : shape === 'tube' ? TUBE.top : LUMP.cy + LUMP.ry - 0.03;
    bow.position.y = bowY;
    if (shape !== 'bag') body.add(bow);

    // Off to the worker. How it went is noted on the canvas (for tests): 'ready' (back before it was
    // needed), 'late' (back after: the tearing started later), or 'pending'.
    let lastMs = 0, disposed = false;
    const note = () => {
        if (!parts.length) return;
        canvas.dataset.cloth = parts.some(p => p.offset > 0) ? 'late' : parts.every(p => p.ready) ? 'ready' : 'pending';
    };
    note();
    for (const part of parts) {
        void requestCloth(part.plan, opts.workerDelayMs).then(res => {
            if (disposed) return;
            attach(part, res.sheets);
            part.tracks.forEach((t, i) => { t.frames = res.frames[i]; });
            // Back after it was needed: it starts from the top now, that much later.
            part.offset = Math.max(0, lastMs - part.plan.window.from);
            part.ready = true;
            note();
        });
    }
    /** Where a part's playback is at: the reveal's time, less however late it was. */
    const partMs = (t: Track, ms: number) => {
        const part = parts.find(p => p.tracks.includes(t));
        return ms - (part?.offset ?? 0);
    };

    // Don't draw until its shaders are compiled (in the background): a frame or two at most, while
    // the gift is still small and flying in, instead of the page stalling for it.
    let compiled = false;
    void warm.then(() => renderer.compileAsync(scene, camera)).then(() => { compiled = true; }, () => { compiled = true; });

    let width = 1, height = 1;
    /** The world point at a screen point, on the plane through the middle of the scene. */
    const toWorld = (p: ScreenPoint, out: THREE.Vector3) => {
        camera.updateMatrixWorld();
        dir.set((p.x / width) * 2 - 1, -(p.y / height) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize();
        return out.copy(camera.position).addScaledVector(dir, -camera.position.z / dir.z);
    };
    const fromW = new THREE.Vector3(), toW = new THREE.Vector3(), dir = new THREE.Vector3();
    // How big a unit is on screen at the middle of the scene, to size the gift to the canvas.
    const visibleHeight = () => 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

    return {
        canvas,
        resize(wPx, hPx) {
            width = Math.max(1, wPx);
            height = Math.max(1, hPx);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        },
        renderAt(ms, from, to) {
            const fly = flyAt(ms);
            toWorld(from, fromW);
            toWorld(to, toW);
            const target = (visibleHeight() * SCREEN_SHARE * opts.size) / Math.max(H, 0.75);
            gift.position.lerpVectors(fromW, toW, fly.t);
            gift.position.y += fly.arc + bobAt(ms);
            gift.scale.setScalar(target * (0.25 + 0.75 * fly.t) * pushInAt(ms));
            // Seen a little from above and turned to show two sides, like the gifts on the table.
            gift.rotation.set(0.38, -Math.PI / 4 + fly.spin, 0);

            const bw = bowAt(ms);
            bow.position.y = bowY + bw.lift;
            bow.rotation.y = bw.spin;
            bow.scale.setScalar(Math.max(0.0001, bw.scale));
            bow.visible = bw.scale > 0.001;
            const rb = ribbonAt(ms);
            bands[0].position.set(rb.slide, rb.lift, 0);
            bands[1].position.set(0, rb.lift, -rb.slide);
            for (const b of bands) { b.scale.setScalar(Math.max(0.0001, rb.scale)); b.visible = rb.scale > 0.001; }
            lastMs = ms;
            for (const r of ribbonCloth) {
                if (!r.frames) continue;
                (r.pos.array as Float32Array).set(clothAt(r.frames, partMs(r, ms), r.buf, RIBBON_WINDOW_FROM));
                r.pos.needsUpdate = true;
            }
            ribbonMat.opacity = ribbonFadeAt(ms);

            let anyLoose = false;
            for (const p of pieces) {
                const s = shardAt(ms, p.shard);
                anyLoose ||= s.loose;
                p.mesh.position.copy(p.home).addScaledVector(p.out, s.out);
                p.mesh.position.y += s.up;
                p.mesh.quaternion.setFromAxisAngle(p.axis, s.turn);
                p.mesh.scale.setScalar(Math.max(0.0001, s.scale));
                p.mesh.visible = s.scale > 0.001;
            }
            for (const f of flaps) anyLoose = shapeFlap(f, ms) || anyLoose;
            if (cloth.length || standIn.parent) {
                for (const c of cloth) {
                    if (!c.frames) continue;
                    (c.pos.array as Float32Array).set(clothAt(c.frames, partMs(c, ms), c.buf));
                    c.pos.needsUpdate = true;
                }
                const fade = clothFadeAt(ms);
                clothFront.opacity = clothBack.opacity = tissueMat.opacity = tissuePink.opacity = fade;
                anyLoose ||= ms >= PAPER_AT;
            }
            paperOutline.visible = !anyLoose;

            const l = lidAt(ms);
            lid.position.set(l.off * 0.6, lidY + l.lift, 0);
            lid.rotation.set(0, l.off * 1.5, l.tilt);
            glowMat.opacity = l.glow;
            const gone = boxGoneAt(ms);
            box.scale.setScalar(Math.max(0.0001, 1 - gone));
            box.position.y = -gone * 0.6;
            box.visible = gone < 0.999;

            if (compiled) renderer.render(scene, camera);
            else renderer.clear();
        },
        dispose() {
            disposed = true;
            for (const x of disposables) x.dispose();
            // The renderer (and its canvas) is kept for the next unwrap.
        },
    };
}
