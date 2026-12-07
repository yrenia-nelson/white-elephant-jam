import * as THREE from 'three';
import { CLOTH_TO, clothAt, clothFadeAt, ribbonFadeAt, type Sheet } from './cloth';
import { requestCloth } from './clothRunner';
import type { LiveIn, LiveOut } from './liveCloth.worker';
import { LIVE_MAKES, type LiveMake, type LiveRecipe } from './liveCloth';
import { LUMP, POSTER, ROUND, RT, RW, TUBE, TUBE_CAN, boxDims, buildFromRecipe, innerBox, plansFor, type ClothPlan, type ClothQuality } from './recipe';
import type { InsideKind, WrapShape } from '../../../shared/wrap';
import { SHAPE_DIMS, isBoxy, type RibbonTie } from '../../../shared/wrapDims';
import { curlGeometries } from '../ribbonCurls';
import { boxProjectUVs, paperTexture, restUVs } from '../paperTexture';
import type { PatternKind } from '../giftLook';
import { BAG_TISSUE, sackBody, sackFrontAt, sackLean, sackPose, sackRoll, tissueGeometry, type SackPose } from '../sackShape';
import { OPEN, UNTIE, FLAP_STARTS, FLIP, bobAt, flipAt, bowAt, boxGoneAt, flapAt, flyAt, lidAt, pushInAt, ribbonAt, shardAt, type Shard } from './timeline';
import { antialias, pixelRatio } from '../gpuBudget';

/**
 * The 3D unwrap: the gift, built like the table's (flat-shaded, a dark outline), its paper cut into
 * triangles that tear off. `renderAt(ms)` draws any moment, so it can be scrubbed and replayed.
 *
 * Every shape unwraps as cloth (simulated ahead of time: cloth.ts); boxes can also peel or shatter.
 */
export type Unwrap3DOptions = {
    shape: WrapShape;
    /** What's inside, if it isn't the box it was wrapped as (insideOf): `scale` is its size over the wrapping's. */
    inside?: { shape: WrapShape; scale: number; kind: InsideKind };
    /** The gift's own slight stretch (wrapJitter), as on the table. */
    jitter?: [number, number, number];
    /** A paper sack's closure and decoration (paper is its color, ribbon its accent). */
    sack?: { closure: 'staple' | 'tape' | 'clip'; mark: 'sticker' | 'stamp' | 'doodle' };
    /** How its ribbon is tied (as on the table; crossed if missing). */
    tie?: RibbonTie;
    /** The paper's pattern, in its own color (as on the table). None: plain paper. */
    pattern?: { kind: PatternKind; fg: string };
    paper: string;
    ribbon: string;
    /** How big it was wrapped (the 2D reveal's SIZE_SCALE). The 3D unwrap draws every gift the same size. */
    size?: number;
    /** How the paper comes off: peeled in flaps, or shattered into triangles. */
    tear: 'peel' | 'shatter' | 'cloth';
    /** Which way this gift comes apart (0: the plain way). The same seed tears the same way every time. */
    seed?: number;
    /** 'low': coarser paper (slow devices). */
    quality?: ClothQuality;
    /** Testing: the worker answers this much later, like a slow device. */
    workerDelayMs?: number;
    /**
     * Ripping it open yourself, for real (a box's paper): the paper is simulated as you pull at it and
     * tears where you pull (liveCloth.ts, in a worker of its own), instead of played back. Hold the
     * reveal at the paper beat while it's torn (scene.live).
     */
    live?: boolean;
};
/** What the paper's doing, ripped live: how much is off, how many tears so far, how much still shows. */
export type LiveInfo = { ready: boolean; failed: boolean; progress: number; torn: number; fade: number; done: boolean; stepMs: number };
/** Ripping it live: take hold of the paper at a screen point (false: that's not the paper), pull it to another, let go; or have it finished for you. */
export interface LiveControl {
    grab(x: number, y: number): boolean;
    drag(x: number, y: number): void;
    release(): void;
    finish(): void;
    /** What you're holding, to share: the bit of paper (where it started, in the gift's own space) and where you're pulling it. */
    held(): { at: [number, number, number]; to: [number, number, number] } | null;
    /** Someone else ripping it: pull the paper nearest `at` toward `to` as they do (none: they've let go). */
    follow(at?: [number, number, number], to?: [number, number, number]): void;
    readonly info: LiveInfo;
}
/** Where things are on the canvas, in CSS pixels: where it starts (on the table) and where it ends up. */
/** `size`: for where it ends up, how big the reveal's spot is (px): the gift is drawn about that big. */
export type ScreenPoint = { x: number; y: number; size?: number };

export interface Unwrap3DScene {
    /** Where it's drawn: the one canvas every unwrap shares (put it on the page; take it off after). */
    canvas: HTMLCanvasElement;
    resize(width: number, height: number): void;
    renderAt(ms: number, from: ScreenPoint, to: ScreenPoint): void;
    dispose(): void;
    /** Ripping it live (opts.live, paper to tear: not a bag, sack or envelope): null otherwise. */
    live: LiveControl | null;
    /** Pulling the bow off yourself (or watching someone do it): see BowControl. */
    bow: BowControl;
    /** Pulling the lid off yourself (or watching someone do it): as the bow (it pops off at the open beat regardless). */
    lid: LidControl;
    /** A bag or sack being tipped out: which way it's turned over (1: to the left, as it always was; -1: to the right). */
    tipSide(side: 1 | -1): void;
}
/**
 * The bow, pulled off by hand: take hold of it at a screen point (false: that's not the bow), pull it
 * (it stretches a little way, then pops off: `popped`), let go (not popped: it springs back). Or
 * someone else's pull: `follow` with how far they have it. Once the reveal's clock goes past the untie
 * beat, it's off whatever happened (flying the way it was pulled).
 */
export interface BowControl {
    grab(x: number, y: number): boolean;
    drag(x: number, y: number): void;
    release(): void;
    follow(to?: [number, number, number]): void;
    /** How far it's pulled (the bow's offset, in the gift's own space), to share; null when not. */
    pulled(): [number, number, number] | null;
    readonly popped: boolean;
}

/** The lid: as the bow, and it strains at being held shut while it waits for you (`strain`). */
export interface LidControl extends BowControl {
    strain(on: boolean): void;
}

const OUTLINE = '#2b2118';
const KRAFT = '#cf9d63', KRAFT_DARK = '#b8864f', KRAFT_LID = '#e3b77e', PRODUCT_WHITE = '#f2eee6';
/** A paper sack, as the table draws it (closed, its top folded over). */
const CARD = SHAPE_DIMS.card;
/** An IOU card's face: the letters in the ribbon's color on cream. */
const iouFace = (color: string) => {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 96;
    const ctx = c.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#fffdf5';
        ctx.fillRect(0, 0, 128, 96);
        ctx.fillStyle = color;
        ctx.font = 'bold 44px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('IOU', 64, 46);
        ctx.fillRect(16, 78, 96, 5);
    }
    const map = new THREE.CanvasTexture(c);
    return { material: new THREE.MeshLambertMaterial({ map }), map };
};
const SACK_W = SHAPE_DIMS.sack.w, SACK_D = SHAPE_DIMS.sack.d, SACK_H = SHAPE_DIMS.sack.h;
/** How tall the gift stands on screen once it's arrived, as a share of the canvas height. */
/**
 * How big every gift is on screen once it's arrived, whatever its size or shape: its biggest side is
 * this share of the reveal's spot (as big as the item that comes out of it), or of the canvas height
 * when there's no spot.
 */
const SPOT_SHARE = 0.62, SCREEN_SHARE = 0.26;

/** A number from 0 to 1 that's the same every time for the same input (so the tear is the same on a replay). */
const rand = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

const addLights = (scene: THREE.Scene) => {
    scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
    const sun = new THREE.DirectionalLight('#ffffff', 1.9);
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
/**
 * Whose renderer it is just now: the unwrap made last. The one before may still be on the page for a
 * moment (fading out as the next starts), and mustn't draw over the new one, size the canvas, or
 * shrink it to nothing as it goes.
 */
let owner: object | null = null;
function sharedRenderer() {
    // Its context was lost (a GPU reset, the browser short of room): a new one, or every unwrap after would draw nothing.
    if (shared?.renderer.getContext().isContextLost()) {
        shared.renderer.dispose();
        shared = null;
    }
    if (shared) return shared;
    const renderer = new THREE.WebGLRenderer({ antialias: antialias(), alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(pixelRatio());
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
    const me = {};
    owner = me;
    delete canvas.dataset.cloth;
    delete canvas.dataset.live;
    delete canvas.dataset.liveStepMs;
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
    /** The paper's pattern, as a texture (none for plain paper). */
    const paperMap = opts.pattern ? paperTexture(opts.pattern.kind, opts.paper, opts.pattern.fg) : null;
    const boxy = isBoxy(shape);
    const inside = opts.inside && opts.inside.kind !== 'same' && opts.inside.kind !== 'item' ? opts.inside : null;
    // Peeling and shattering are for boxes; everything else comes off as cloth.
    const tear = boxy ? opts.tear : 'cloth';
    // The wrapped size (a box's; for other shapes, what they stand in), and how tall it all is.
    const [w, h, d] = boxDims(shape);
    let iouCard: THREE.Mesh | null = null;
    /** A bag's tissue on top (hidden once it's tipped out). */
    const puffs: THREE.Object3D[] = [];
    const flips = shape === 'bag' || shape === 'sack';
    /** A sack's moving parts: its body (re-shaped as it opens), the roll, the mouth and its glow, the sticker. */
    let sack: { set: (p: SackPose) => void; roll: THREE.Object3D; mouth: THREE.Object3D; glow: THREE.Object3D; face: THREE.Object3D } | null = null;
    /** A poster tube's roll, which slides out of the open end once the cap's off (where it starts). */
    let posterRoll: THREE.Object3D | null = null;
    const rollX = -POSTER.len * 0.05;
    const H = shape === 'card' ? 0.5 : shape === 'tube' ? TUBE.top : shape === 'bag' ? 1.2 : shape === 'lumpy' ? LUMP.cy + LUMP.ry : shape === 'round' ? ROUND.h + 0.1
        : shape === 'sack' ? SACK_H : h;
    // The gift turns about its middle; this group carries it in from the table.
    const gift = new THREE.Group();
    const body = new THREE.Group();
    body.position.y = -H / 2;
    if (opts.jitter) body.scale.set(...opts.jitter);
    // Its biggest side (across or up), for sizing it on screen the same as every other gift.
    const dims = SHAPE_DIMS[shape] ?? SHAPE_DIMS.box;
    const EXTENT = Math.max(H, dims.w, dims.d, 0.6);
    gift.add(body);
    scene.add(gift);

    // What's inside the wrapping: a plain cardboard box (a can, for a tube), a good bit smaller than
    // the wrapping so it never pokes through it, with a lid that strains and the light from inside.
    // A gift bag is its own container: there's only tissue paper to pull out.
    const box = new THREE.Group();
    const lid = new THREE.Group();
    const glowMat = keep(new THREE.MeshBasicMaterial({ color: '#fff6d8', transparent: true, opacity: 0 }));
    let lidY = 0;
    /**
     * A box with a lid (cardboard, or the product's own white box), packed with crumpled paper that
     * shows when the lid comes off. Its body goes in `into`, its lid in `lid`.
     */
    const cardboardBox = (into: THREE.Group, kw: number, kh: number, kd: number, lidH: number, color: string, lidColor: string, packing: boolean) => {
        const kraft = mesh(new THREE.BoxGeometry(kw, kh - lidH * 0.5, kd), color, 1.03);
        kraft.position.y = (kh - lidH * 0.5) / 2;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(kw * 0.92, kd * 0.92)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = kh - lidH * 0.5 + 0.004;
        lid.add(mesh(new THREE.BoxGeometry(kw + 0.03, lidH, kd + 0.03), lidColor, 1.03));
        // A darker band round the box, so its sides read as cardboard (or a printed band on a product box).
        const band = mesh(new THREE.BoxGeometry(kw + 0.005, Math.min(0.05, kh * 0.15), kd + 0.005), color === KRAFT ? KRAFT_DARK : opts.ribbon, 0);
        band.position.y = Math.min(0.06, kh * 0.3);
        into.add(kraft, glow, band);
        if (packing) {
            [[-0.25, -0.2, '#f6f2e8'], [0.22, 0.18, '#e8e0cc'], [0.02, -0.02, '#fbf8f1']].forEach(([x, z, color], i) => {
                const ball = mesh(new THREE.IcosahedronGeometry(Math.min(0.09 + (i % 2) * 0.03, kw * 0.25), 0), color as string, 1.04);
                ball.position.set((x as number) * kw, kh - lidH * 0.5 + 0.02, (z as number) * kd);
                ball.scale.set(1.2, 0.6, 1);
                into.add(ball);
            });
        }
        return kh - lidH * 0.5 + lidH / 2;
    };
    /** The inside's box, its size relative to the wrapping, never bigger than the room inside it. */
    const insideBox = (room: { kw: number; kh: number; kd: number }) => {
        const s = inside!.scale;
        const [iw, ih, id] = inside!.shape === 'tube' ? [TUBE_CAN.r * 2, TUBE_CAN.h, TUBE_CAN.r * 2] : boxDims(inside!.shape);
        const kw = Math.min(room.kw, iw * 0.84 * s), kh = Math.min(room.kh, ih * 0.8 * s), kd = Math.min(room.kd, id * 0.84 * s);
        return { kw, kh, kd, lidH: Math.min(0.12, kh * 0.3) };
    };
    const insideColor = inside?.kind === 'product' ? PRODUCT_WHITE : KRAFT;
    const insideLid = inside?.kind === 'product' ? PRODUCT_WHITE : KRAFT_LID;
    if (shape === 'tube' && !inside) {
        const cr = TUBE_CAN.r, ch = TUBE_CAN.h, capH = TUBE_CAN.cap;
        const can = mesh(new THREE.CylinderGeometry(cr, cr, ch, 10), KRAFT, 1.04);
        can.position.y = ch / 2;
        const glow = new THREE.Mesh(keep(new THREE.CircleGeometry(cr * 0.9, 10)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = ch + 0.004;
        lid.add(mesh(new THREE.CylinderGeometry(cr + 0.02, cr + 0.02, capH, 10), KRAFT_LID, 1.05));
        lidY = ch + capH / 2 - 0.02;
        box.add(can, glow);
    } else if (shape === 'poster' && !inside) {
        // A cardboard poster tube on its side, a white plastic cap on each end. The near cap (+x) is
        // the "lid": it strains, pops off along the tube, and the rolled-up poster slides out after it.
        const r = POSTER.r * 0.86, len = POSTER.len;
        const tube = mesh(new THREE.CylinderGeometry(r, r, len, 10).rotateZ(Math.PI / 2), KRAFT, 1.04);
        tube.position.y = POSTER.r;
        const far = mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.06, 10).rotateZ(Math.PI / 2), PRODUCT_WHITE, 1.05);
        far.position.set(-len / 2 - 0.02, POSTER.r, 0);
        // A stripe round each end, where the caps go on.
        const stripe = mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, 0.04, 10).rotateZ(Math.PI / 2), KRAFT_DARK, 0);
        stripe.position.set(len * 0.3, POSTER.r, 0);
        const roll = mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, len * 0.9, 10).rotateZ(Math.PI / 2), '#fbf8f1', 1.03);
        roll.position.set(rollX, POSTER.r, 0);
        posterRoll = roll;
        const glow = new THREE.Mesh(keep(new THREE.CircleGeometry(r * 0.9, 10)), glowMat);
        glow.rotation.y = Math.PI / 2;
        glow.position.set(len / 2 + 0.004, POSTER.r, 0);
        lid.add(mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.08, 10).rotateZ(Math.PI / 2), PRODUCT_WHITE, 1.05));
        lid.position.x = len / 2 + 0.02;
        lidY = POSTER.r;
        box.add(tube, far, stripe, roll, glow);
    } else if (shape === 'round' && !inside) {
        // A round cardboard drum, its lid on top.
        const r = ROUND.r * 0.84, rh = ROUND.h * 0.78;
        const drum = mesh(new THREE.CylinderGeometry(r, r, rh, 12), KRAFT, 1.04);
        drum.position.y = rh / 2;
        const glow = new THREE.Mesh(keep(new THREE.CircleGeometry(r * 0.9, 12)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = rh + 0.004;
        lid.add(mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.1, 12), KRAFT_LID, 1.04));
        lidY = rh + 0.03;
        box.add(drum, glow);
    } else if (shape === 'bag') {
        const bag = paperMap
            ? (() => {
                const g = keep(boxProjectUVs(new THREE.BoxGeometry(w, h, d)));
                const m = new THREE.Mesh(g, keep(new THREE.MeshLambertMaterial({ map: paperMap, flatShading: true })));
                const o = new THREE.Mesh(g, outlineMat);
                o.scale.setScalar(1.05);
                m.add(o);
                return m;
            })()
            : mesh(new THREE.BoxGeometry(w, h, d), opts.paper, 1.05);
        bag.position.y = h / 2;
        const fold = mesh(new THREE.BoxGeometry(w + 0.02, 0.12, d + 0.02), opts.ribbon, 0);
        fold.position.y = h - 0.05;
        const hole = new THREE.Mesh(keep(new THREE.PlaneGeometry(w - 0.06, d - 0.06)), mat('#3b2a20'));
        hole.rotation.x = -Math.PI / 2;
        hole.position.y = h - 0.01;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(w - 0.08, d - 0.08)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = h + 0.004;
        box.add(bag, fold, hole, glow);
        for (const s of [-1, 1]) {
            const handle = mesh(new THREE.TorusGeometry(0.16, 0.035, 4, 8, Math.PI), opts.ribbon, 0);
            handle.position.set(s * 0.02, h, s * 0.14);
            box.add(handle);
        }
        // Tissue paper puffing out of the top (it tumbles out when the bag's tipped over).
        for (const b of BAG_TISSUE) {
            const t = mesh(tissueGeometry(b.kind), b.color, 1.06);
            t.position.set(b.x, b.y - 0.95 + h, b.z);
            t.scale.set(...b.s);
            t.rotation.set(...b.rot);
            puffs.push(t);
            box.add(t);
        }
        lidY = h;
    } else if (shape === 'card') {
        // An IOU card: an envelope, its flap (the "lid") opens and the card slides up out of it.
        const env = mesh(new THREE.BoxGeometry(CARD.w, 0.05, CARD.d), '#fbf6ea', 1.06);
        env.position.y = 0.025;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(CARD.w * 0.9, CARD.d * 0.9)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = 0.056;
        // (Its texture is thrown away with it too: throwing a material away leaves its texture.)
        const face = iouFace(opts.ribbon);
        keep(face.map);
        const iou = keep(face.material);
        const card = new THREE.Mesh(keep(new THREE.BoxGeometry(CARD.w * 0.8, CARD.d * 0.75, 0.02)), [mat('#fffdf5'), mat('#fffdf5'), mat('#fffdf5'), mat('#fffdf5'), iou, mat('#fffdf5')]);
        card.rotation.x = -Math.PI / 2;
        card.position.y = 0.04;
        iouCard = card;
        box.add(env, glow, card);
        const flap = mesh(new THREE.CylinderGeometry(CARD.w / 2, CARD.w / 2, 0.012, 3), opts.paper, 0);
        flap.scale.set(1, 1, (CARD.d * 0.9) / CARD.w);
        flap.rotation.y = Math.PI / 2;
        flap.position.z = CARD.d * 0.3;
        lid.add(flap);
        lid.position.z = -CARD.d / 2;
        lidY = 0.056;
    } else if (shape === 'sack') {
        // A paper lunch sack (sackShape.ts), pinched shut and rolled down. It opens the way you'd open
        // one for lunch: the closure comes off, the roll's undone, and the mouth is pulled open.
        const closed = sackPose(SACK_W, SACK_D, SACK_H, 0);
        const sb = sackBody(SACK_W, SACK_D, closed);
        const bag = mesh(sb.geo, opts.paper, 1.05);
        const roll = mesh(new THREE.CylinderGeometry(0.075, 0.075, closed.topW + 0.02, 7), opts.paper, 1.06);
        roll.rotation.z = Math.PI / 2;
        const mouth = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), mat('#3b2a20'));
        mouth.rotation.x = -Math.PI / 2;
        const glow = new THREE.Mesh(keep(new THREE.PlaneGeometry(1, 1)), glowMat);
        glow.rotation.x = -Math.PI / 2;
        const face = new THREE.Group();
        const sticker = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.01, 10), opts.ribbon, 0);
        sticker.rotation.x = Math.PI / 2;
        sticker.position.x = 0.04;
        face.add(sticker);
        box.add(bag, roll, mouth, glow, face);
        sack = { set: sb.set, roll, mouth, glow, face };
        lidY = SACK_H;
    } else if (shape === 'lumpy' && !inside) {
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
        // A box inside a box: plain cardboard the wrapping's shape, or what's really inside (the
        // product's own box, or the small box of a box-in-a-box).
        const room = shape === 'tube' ? { kw: TUBE_CAN.r * 2, kh: TUBE_CAN.h, kd: TUBE_CAN.r * 2 }
            : shape === 'poster' ? { kw: POSTER.len * 0.8, kh: POSTER.r * 1.3, kd: POSTER.r * 1.3 }
            : shape === 'round' ? { kw: ROUND.r * 1.3, kh: ROUND.h * 0.8, kd: ROUND.r * 1.3 }
            : shape === 'lumpy' ? { kw: 0.7, kh: 0.6, kd: 0.7 } : innerBox(shape);
        const b = inside ? insideBox(room) : { ...room, lidH: Math.min(0.12, room.kh * 0.3) };
        lidY = cardboardBox(box, b.kw, b.kh, b.kd, b.lidH, inside ? insideColor : KRAFT, inside ? insideLid : KRAFT_LID, !!inside);
    }
    lid.position.y = lidY;
    box.add(lid);
    // A bag or sack turns over about its middle (see flipAt); everything else stays put.
    const bagH = shape === 'bag' ? h : SACK_H;
    const tip = new THREE.Group();
    let tipSide: 1 | -1 = 1;
    if (flips) {
        tip.position.y = bagH / 2;
        box.position.y = -bagH / 2;
        tip.add(box);
        body.add(tip);
    } else body.add(box);
    /** What tumbles out of a tipped bag or sack: tissue (a bag) or crumpled paper (a sack), and the little box when there's one. */
    type Tossed = { obj: THREE.Object3D; vx: number; vy: number; vz: number; spin: number; delay: number };
    const tossed: Tossed[] = [];
    if (flips) {
        const bits = shape === 'bag'
            ? BAG_TISSUE.filter(b => b.kind === 'tuft').map(b => {
                const t = mesh(tissueGeometry('tuft'), b.color, 1.06);
                t.scale.set(...b.s);
                return t;
            })
            : [0, 1, 2].map(() => {
                const ball = mesh(new THREE.IcosahedronGeometry(0.1, 0), '#efe6d2', 1.05);
                ball.scale.set(1.2, 0.8, 1);
                return ball;
            });
        // Dropping out of the mouth, spreading a little as they fall.
        bits.forEach((obj, i) => tossed.push({ obj, vx: (i - 1) * 0.35, vy: 0.15, vz: (i % 2 ? 0.2 : -0.15), spin: 3 + i * 2, delay: i * FLIP.tossGap }));
        if (inside) {
            const b = insideBox({ kw: (shape === 'bag' ? w : SACK_W) * 0.8, kh: bagH * 0.8, kd: (shape === 'bag' ? d : SACK_D) * 0.8 });
            const small = mesh(new THREE.BoxGeometry(b.kw, b.kh, b.kd), insideColor, 1.04);
            const band = mesh(new THREE.BoxGeometry(b.kw + 0.005, Math.min(0.05, b.kh * 0.15), b.kd + 0.005), insideColor === KRAFT ? KRAFT_DARK : opts.ribbon, 0);
            small.add(band);
            tossed.push({ obj: small, vx: 0.05, vy: 0, vz: 0.1, spin: 1.2, delay: FLIP.boxDelay });
        }
        for (const t of tossed) { t.obj.visible = false; body.add(t.obj); }
    }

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
    else if (shape === 'round') outlineOf(new THREE.CylinderGeometry(ROUND.r, ROUND.r, ROUND.h, 10), ROUND.h / 2);
    else if (shape === 'poster') outlineOf(new THREE.CylinderGeometry(POSTER.r, POSTER.r, POSTER.len, 10).rotateZ(Math.PI / 2), POSTER.r);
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
    // The paper's pattern rides on it as it tears: each point keeps the spot it started on (restUVs).
    const clothFront = keep(new THREE.MeshLambertMaterial(paperMap ? { map: paperMap, flatShading: true, transparent: true } : { color: opts.paper, flatShading: true, transparent: true }));
    /** The middle and half-size of what the paper's wrapped round, for laying its pattern out. */
    const wrapCenter: [number, number, number] = shape === 'lumpy' ? [0, LUMP.cy, 0] : shape === 'poster' ? [0, POSTER.r, 0] : shape === 'tube' ? [0, TUBE.top / 2, 0] : shape === 'round' ? [0, ROUND.h / 2, 0] : [0, h / 2, 0];
    const wrapHalf: [number, number, number] = shape === 'lumpy' ? [LUMP.rx, LUMP.ry, LUMP.rz] : shape === 'poster' ? [POSTER.len / 2 + POSTER.ends, POSTER.r, POSTER.r] : shape === 'tube' ? [TUBE.r, TUBE.top / 2, TUBE.r]
        : shape === 'round' ? [ROUND.r, ROUND.h / 2, ROUND.r] : [w / 2, h / 2, d / 2];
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
    /** Draws a part's sheets (wrapped); returns the meshes with the paper's outside. */
    const attach = (part: Part, sheets: Sheet[]) => {
        const fronts: THREE.Mesh[] = [];
        if (part.tracks.length) return fronts;
        sheets.forEach((sh, n) => {
            const geo = keep(new THREE.BufferGeometry());
            const pos = new THREE.BufferAttribute(Float32Array.from(sh.rest), 3);
            pos.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('position', pos);
            geo.setIndex(indexOf(sh));
            if (part.plan.part === 'ribbon') body.add(new THREE.Mesh(geo, ribbonMat));
            else if (shape === 'bag') body.add(new THREE.Mesh(geo, n === 1 ? tissuePink : tissueMat));
            else {
                if (paperMap) geo.setAttribute('uv', new THREE.BufferAttribute(restUVs(sh.rest, wrapCenter, wrapHalf), 2));
                const front = new THREE.Mesh(geo, clothFront);
                fronts.push(front);
                body.add(front, new THREE.Mesh(geo, clothBack));
            }
            const track: Track = { pos, frames: null, buf: new Float32Array(sh.rest.length) };
            part.tracks.push(track);
            (part.plan.part === 'ribbon' ? ribbonCloth : cloth).push(track);
        });
        if (part.plan.part === 'paper') standIn.visible = false;
        return fronts;
    };
    // Ripping it live: the paper (a box's, or round a tube, hatbox, lump or poster tube) is torn as it's pulled at, in a worker of its own (so nothing
    // else the shared one is working out can hold it up). It sends each frame's paper back; the next
    // frame isn't sent until it's back.
    type Live = {
        worker: Worker; part: Part; front: THREE.Mesh | null; pending: boolean; lastStep: number; finish: boolean;
        grab: { idx: number; plane: THREE.Plane; from: THREE.Vector3; out: THREE.Vector3; target: [number, number, number] } | null;
        /** Following someone else's rip: the point they hold, where it's headed (eased toward), and where it is. */
        follow: { at: [number, number, number]; idx: number; goal: [number, number, number]; target: [number, number, number] } | null;
        /** Where every point started (from the worker), and what to follow once it's here. */
        rest: Float32Array | null;
        pendingFollow: { at?: [number, number, number]; to?: [number, number, number] } | null;
        info: LiveInfo;
    };
    let live: Live | null = null;
    const liveWanted = !!opts.live && tear === 'cloth' && typeof Worker !== 'undefined';
    const livePaper = (plan: ClothPlan) => plan.part === 'paper' && (LIVE_MAKES as readonly string[]).includes(plan.recipe.make);
    /** Which way is out from a point on the paper (pulled that way, it peels off instead of sliding over what's inside). */
    const outFrom = (p: THREE.Vector3) => {
        const core = shape === 'poster' ? np.set(Math.max(-POSTER.len / 2, Math.min(POSTER.len / 2, p.x)), POSTER.r, 0)
            : shape === 'tube' || shape === 'round' ? np.set(0, Math.min(p.y, (shape === 'tube' ? TUBE.top : ROUND.h) * 0.8), 0)
            : shape === 'lumpy' ? np.set(0, LUMP.cy, 0) : np.set(0, h * 0.5, 0);
        return p.clone().sub(core).normalize();
    };
    /** Pull the paper as someone else does (see LiveControl.follow). */
    function followLive(l: Live, at?: [number, number, number], to?: [number, number, number]) {
        if (!l.rest) { l.pendingFollow = { at, to }; return; }
        if (!at || !to || l.finish) { l.follow = null; return; }
        if (l.follow && l.follow.at.every((v, i) => v === at[i])) { l.follow.goal = to; return; }
        let idx = 0, best = Infinity;
        for (let i = 0; i < l.rest.length / 3; i++) {
            const dd = (l.rest[i * 3] - at[0]) ** 2 + (l.rest[i * 3 + 1] - at[1]) ** 2 + (l.rest[i * 3 + 2] - at[2]) ** 2;
            if (dd < best) { best = dd; idx = i; }
        }
        const pos = l.part.tracks[0]?.pos.array as Float32Array | undefined;
        const from: [number, number, number] = pos ? [pos[idx * 3], pos[idx * 3 + 1], pos[idx * 3 + 2]] : [...at];
        l.follow = { at, idx, goal: to, target: from };
    }
    function startLive(plan: ClothPlan): Live | null {
        if (!livePaper(plan)) return null;
        let worker: Worker;
        try {
            worker = new Worker(new URL('./liveCloth.worker.ts', import.meta.url), { type: 'module' });
        } catch {
            return null;
        }
        const l: Live = {
            worker, part: { plan, tracks: [], offset: 0, ready: false }, front: null, pending: false, lastStep: 0, finish: false, grab: null,
            follow: null, rest: null, pendingFollow: null,
            info: { ready: false, failed: false, progress: 0, torn: 0, fade: 1, done: false, stepMs: 0 },
        };
        const r = plan.recipe;
        const recipe: LiveRecipe = r.make === 'boxWrap' ? { make: 'boxWrap', w: r.w, h: r.h, d: r.d, seed: r.seed } : { make: r.make as Exclude<LiveMake, 'boxWrap'>, seed: r.seed };
        // The squares: as a box's paper (finer for a fast device); round shapes the same.
        const spacing = r.make === 'boxWrap' ? r.spacing : (opts.quality ?? 'high') === 'low' ? 0.13 : 0.09;
        worker.onmessage = (e: MessageEvent<LiveOut>) => {
            const m = e.data;
            if (m.type === 'ready') {
                l.front = attach(l.part, [m.sheet])[0] ?? null;
                l.rest = m.sheet.rest;
                l.part.ready = true;
                if (l.pendingFollow) followLive(l, l.pendingFollow.at, l.pendingFollow.to);
                l.info.ready = true;
                canvas.dataset.live = 'ready';
                return;
            }
            const track = l.part.tracks[0];
            if (track) { (track.pos.array as Float32Array).set(m.pos); track.pos.needsUpdate = true; }
            l.pending = false;
            l.info.progress = m.progress;
            l.info.torn += m.torn;
            l.info.fade = m.fade;
            l.info.done = m.done;
            l.info.stepMs = m.stepMs;
            canvas.dataset.liveStepMs = m.stepMs.toFixed(2);
        };
        worker.onerror = () => { l.info.failed = true; canvas.dataset.live = 'failed'; };
        worker.postMessage({ type: 'init', recipe, spacing, solid: plan.solid } satisfies LiveIn);
        canvas.dataset.live = 'pending';
        return l;
    }
    if (tear === 'cloth') {
        if (boxy) {
            standIn.add(new THREE.Mesh(keep(paperMap ? boxProjectUVs(new THREE.BoxGeometry(w, h, d)) : new THREE.BoxGeometry(w, h, d)), paperMap ? keep(new THREE.MeshLambertMaterial({ map: paperMap, flatShading: true })) : mat(opts.paper)));
            standIn.position.y = h / 2;
            body.add(standIn);
        }
        for (const plan of plansFor({ shape, seed: opts.seed ?? 0, quality: opts.quality ?? 'high', tie: opts.tie })) {
            if (liveWanted && !live && livePaper(plan)) {
                live = startLive(plan);
                if (live) continue;
            }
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
    const tie = opts.tie ?? 'cross';
    if (tear !== 'cloth' && boxy && tie !== 'bow') body.add(...(tie === 'band' ? [bandX] : [bandX, bandZ]));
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
    let bowY = boxy ? h + 2 * RT : shape === 'poster' ? POSTER.r * 2 + RT : shape === 'tube' ? TUBE.top : shape === 'round' ? ROUND.h + 0.02 : LUMP.cy + LUMP.ry - 0.03;
    if (shape === 'card') {
        // An envelope's sealed with a dab of the ribbon's color, which pops off first.
        bow.clear();
        bow.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.025, 8), opts.ribbon, 1.1));
        bow.position.z = CARD.d * 0.08;
        bowY = 0.07;
    } else if (shape === 'sack') {
        // A stick-on bow sits on the roll (for a bit of color), with its staple, tape or clothespin
        // at the front: they pop off together.
        const c = opts.sack?.closure ?? 'staple';
        const closed = sackPose(SACK_W, SACK_D, SACK_H, 0);
        const front = 0.03 + sackRoll(0) + 0.01;
        if (c === 'staple') {
            const staple = mesh(new THREE.BoxGeometry(0.13, 0.022, 0.02), '#c9ccd1', 0);
            staple.position.set(0, -0.02, front);
            bow.add(staple);
        } else if (c === 'tape') {
            const tape = mesh(new THREE.BoxGeometry(0.11, 0.26, 0.012), '#efe2b8', 0);
            tape.position.set(0, -0.1, front - 0.02);
            bow.add(tape);
        } else for (const s of [-1, 1]) {
            const leg = mesh(new THREE.BoxGeometry(0.035, 0.24, 0.05), '#d8b27a', 1.08);
            leg.position.set(0.14 + s * 0.02, 0.04, 0);
            bow.add(leg);
        }
        bow.scale.setScalar(0.85);
        bowY = closed.h + sackRoll(0) * 1.1;
    }
    if (tie === 'curl' && shape !== 'card' && shape !== 'sack' && shape !== 'bag') {
        // Curling ribbon trailing from the bow: it pops off with it.
        for (const geo of curlGeometries(Math.min(0.8, Math.max(dims.w, dims.d) * 0.6), Math.min(0.35, H * 0.7))) bow.add(mesh(geo, opts.ribbon, 0));
    }
    bow.position.y = bowY;
    if (shape !== 'bag') body.add(bow);
    const bowBase = bow.position.clone();
    /** The bow pulled by hand: how far (gift space), where to (following someone), and which way it flew. */
    const bowPull = {
        offset: new THREE.Vector3(), goal: null as THREE.Vector3 | null, dir: new THREE.Vector3(0, 1, 0), popped: false, lastMs: 0,
        grab: null as { plane: THREE.Plane; from: THREE.Vector3; x: number; y: number } | null,
    };
    /**
     * How far a pull shows (gift space: it gives a little, then less), and how far (of the smaller
     * side of the screen) pops it off: on the screen, so a small gift's bow is as easy as a big one's.
     */
    const BOW_GIVE = 0.45, BOW_POP = 0.24;
    const pullOf = (px: number, give: number, pop: number) => give * (1 - Math.exp(-px / (pop * Math.min(width, height) * 0.55)));
    /** The lid pulled by hand, as the bow (a lid gives less, and comes off sooner); and straining while it waits. */
    const lidPull = {
        offset: new THREE.Vector3(), goal: null as THREE.Vector3 | null, dir: new THREE.Vector3(0, 1, 0), popped: false, lastMs: 0,
        grab: null as { plane: THREE.Plane; from: THREE.Vector3; x: number; y: number } | null, straining: false,
    };
    const LID_GIVE = 0.3, LID_POP = 0.2;

    // Off to the worker. How it went is noted on the canvas (for tests): 'ready' (back before it was
    // needed), 'late' (back after: the tearing started later), or 'pending'.
    let lastMs = 0, disposed = false;
    const note = () => {
        if (!parts.length || owner !== me) return;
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
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    // How big a unit is on screen at the middle of the scene, to size the gift to the canvas.
    const visibleHeight = () => 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

    return {
        canvas,
        resize(wPx, hPx) {
            width = Math.max(1, wPx);
            height = Math.max(1, hPx);
            // (A newer unwrap has the canvas: it sizes it.)
            if (owner === me) renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        },
        renderAt(ms, from, to) {
            // A newer unwrap has the renderer (this one's on its way out): nothing more of this one is drawn.
            if (owner !== me) return;
            const fly = flyAt(ms);
            toWorld(from, fromW);
            toWorld(to, toW);
            const onScreen = to.size ? Math.min(to.size * SPOT_SHARE, height * 0.34) / height : SCREEN_SHARE;
            const target = (visibleHeight() * onScreen) / EXTENT;
            gift.position.lerpVectors(fromW, toW, fly.t);
            gift.position.y += fly.arc + bobAt(ms);
            gift.scale.setScalar(target * (0.25 + 0.75 * fly.t) * pushInAt(ms));
            // Seen a little from above and turned to show two sides, like the gifts on the table.
            gift.rotation.set(0.38, -Math.PI / 4 + fly.spin, 0);

            const bw = bowAt(ms);
            // Pulled by hand: stretched toward the hand, sprung back, or popped off and flying that way.
            if (ms > UNTIE + 1 && !bowPull.popped) {
                bowPull.popped = true;
                // (Never pulled: it pops off as it always has, and doesn't fly.)
                if (bowPull.offset.lengthSq() > 1e-6) bowPull.dir.copy(bowPull.offset).normalize();
                else bowPull.dir.set(0, 0, 0);
            }
            if (bowPull.popped) bowPull.offset.addScaledVector(bowPull.dir, Math.max(0, ms - bowPull.lastMs) / 1000 * 1.6);
            else if (bowPull.goal) bowPull.offset.lerp(bowPull.goal, 0.35);
            else bowPull.offset.multiplyScalar(0.8);
            bowPull.lastMs = ms;
            bow.position.set(bowBase.x + bowPull.offset.x, bowY + bw.lift + bowPull.offset.y, bowBase.z + bowPull.offset.z);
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
                const fade = live ? Math.min(clothFadeAt(ms), live.info.fade) : clothFadeAt(ms);
                clothFront.opacity = clothBack.opacity = tissueMat.opacity = tissuePink.opacity = fade;
                // Live: never got going (no worker after all) — the stand-in goes when the lid comes off.
                if (live?.info.failed) standIn.visible = ms < CLOTH_TO;
                // (Torn by hand, or finished for you, it comes off before the paper beat: its outline goes with the first tear.)
                anyLoose ||= ms >= PAPER_AT || (!!live && (live.finish || live.info.torn > 0 || live.info.progress > 0));
            }
            paperOutline.visible = !anyLoose;

            const l = lidAt(ms);
            if (iouCard) {
                // The card slides up out of the envelope and stands, facing you.
                const up = Math.min(1, l.off * 1.3);
                iouCard.position.set(0, 0.04 + up * CARD.d * 0.45, up * 0.05);
                iouCard.rotation.x = -Math.PI / 2 + up * (Math.PI / 2 - 0.2);
            }
            const fl = flipAt(ms);
            if (shape === 'sack') {
                // Unrolled and pulled open: the roll shrinks away as the top rises, and the mouth opens.
                const pose = sackPose(SACK_W, SACK_D, SACK_H, fl.unroll);
                const r = sackRoll(fl.unroll);
                sack?.set(pose);
                if (sack) {
                    sack.roll.scale.setScalar(Math.max(0.0001, r / sackRoll(0)));
                    sack.roll.position.set(0, pose.h + r * 0.4, 0.03);
                    sack.roll.visible = r > 0.002;
                    for (const [m, dy] of [[sack.mouth, 0.002], [sack.glow, 0.005]] as const) {
                        m.scale.set(Math.max(0.0001, pose.topW - 0.03), Math.max(0.0001, pose.topD - 0.03), 1);
                        m.position.y = pose.h + dy;
                        m.visible = fl.unroll > 0.2;
                    }
                    const markY = SACK_H * 0.3;
                    sack.face.position.set(0, markY, sackFrontAt(SACK_D, pose, markY) + 0.006);
                    sack.face.rotation.x = -sackLean(SACK_D, pose);
                }
            } else if (shape === 'poster' && posterRoll) {
                // The cap's pushed at from inside, pops off along the tube and tumbles away; the roll
                // slides out of the open end after it.
                lid.position.set(POSTER.len / 2 + 0.02 + l.lift * 0.25 + l.off * 0.9, lidY + l.off * 0.5 - l.off * l.off * 0.7, 0);
                lid.rotation.set(0, 0, l.tilt * 0.6 + l.off * 2.2);
                // Quick, so it's out before the tube drops away.
                posterRoll.position.x = rollX + Math.min(1, l.off * 1.8) * POSTER.len * 0.6;
            } else if (shape === 'card') {
                // The flap swings up and back.
                lid.position.set(0, lidY + l.lift * 0.5, -CARD.d / 2);
                lid.rotation.set(-Math.min(1, l.off * 1.4 + l.tilt * 2) * 2.6, 0, 0);
            } else {
                lid.position.set(l.off * 0.6, lidY + l.lift, 0);
                lid.rotation.set(0, l.off * 1.5, l.tilt);
            }
            // Pulled by hand: as the bow (stretched toward the hand, sprung back, or popped off and flying that way).
            if (ms > OPEN + 1 && !lidPull.popped) {
                lidPull.popped = true;
                if (lidPull.offset.lengthSq() > 1e-6) lidPull.dir.copy(lidPull.offset).normalize();
                else lidPull.dir.set(0, 0, 0);
            }
            if (lidPull.popped) lidPull.offset.addScaledVector(lidPull.dir, Math.max(0, ms - lidPull.lastMs) / 1000 * 1.6);
            else if (lidPull.goal) lidPull.offset.lerp(lidPull.goal, 0.35);
            else if (!lidPull.grab) lidPull.offset.multiplyScalar(0.8);
            lidPull.lastMs = ms;
            if (!flips) {
                const k = 1 / Math.max(0.0001, box.scale.x);
                lid.position.addScaledVector(lidPull.offset, k);
                // Waiting for you: it keeps pushing at the lid (a jiggle, now and then a big one).
                if (lidPull.straining && !lidPull.popped && !lidPull.grab) {
                    const t = performance.now() / 1000;
                    const push = Math.max(0, Math.sin(t * 7)) * 0.035 + Math.max(0, Math.sin(t * 2.1) - 0.85) * 0.5;
                    lid.position.y += push;
                    lid.rotation.z += push * 1.2;
                }
            }
            glowMat.opacity = l.glow;
            const gone = boxGoneAt(ms);
            if (flips) {
                // Lifted up over the middle and turned right over; then it floats off upward, empty.
                tip.rotation.z = fl.tip * tipSide;
                tip.position.set(0, bagH / 2 + fl.lift + gone * 0.8, 0);
                tip.scale.setScalar(Math.max(0.0001, 1 - gone));
                tip.visible = gone < 0.999;
                for (const p of puffs) p.visible = fl.toss <= 0;
                // The mouth, wherever the turn has it: everything tumbles out from there.
                const mx = -Math.sin(fl.tip * tipSide) * bagH / 2, my = bagH / 2 + fl.lift + Math.cos(fl.tip) * bagH / 2;
                for (const t of tossed) {
                    const s = Math.max(0, (ms - FLIP.tossFrom - t.delay) / 1000);
                    t.obj.visible = fl.toss > 0 && s > 0 && s < 1.3;
                    t.obj.position.set(mx + t.vx * s, my + t.vy * s - 2.6 * s * s, t.vz * s);
                    t.obj.rotation.set(t.spin * s * 0.6, t.spin * s * 0.3, t.spin * s);
                    t.obj.scale.setScalar(Math.max(0.0001, 1 - Math.max(0, s - 0.9) / 0.4));
                }
            } else {
                box.scale.setScalar(Math.max(0.0001, 1 - gone));
                box.position.y = -gone * 0.6;
                box.visible = gone < 0.999;
            }

            if (compiled) renderer.render(scene, camera);
            else renderer.clear();
            // Live: the next frame of the paper, once the last is back.
            if (live?.info.ready && !live.pending && !live.info.done) {
                const now = performance.now();
                // (Being finished: all of a slow frame, so it's off as soon on a slow device, and the opener's 'done' isn't seconds late.)
                const dtMs = live.lastStep ? Math.min(live.finish ? 250 : 50, now - live.lastStep) : 1000 / 60;
                live.lastStep = now;
                live.pending = true;
                // Following someone: their pull arrives a few times a second; it's eased toward, so it moves smoothly.
                const f = live.follow;
                if (f) for (let c = 0; c < 3; c++) f.target[c] += (f.goal[c] - f.target[c]) * 0.35;
                const held = live.grab ?? f;
                live.worker.postMessage({ type: 'step', dtMs, grab: held?.idx ?? null, target: held ? [...held.target] : undefined, finish: live.finish } satisfies LiveIn);
            }
        },
        tipSide(side) { tipSide = side; },
        lid: {
            get popped() { return lidPull.popped; },
            strain(on) { lidPull.straining = on; },
            grab(x, y) {
                if (lidPull.popped || flips || !lid.visible) return false;
                gift.updateMatrixWorld(true);
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                // Anywhere will do (it's what there is to pull at, and a small one's hard to hit): pulled
                // from wherever you pressed, by as much as you drag.
                const hit = ray.intersectObject(lid, true)[0];
                const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(np).negate(), hit ? hit.point : lid.getWorldPosition(p3));
                const at = hit ? hit.point : ray.ray.intersectPlane(plane, new THREE.Vector3());
                if (!at) return false;
                lidPull.grab = { plane, from: body.worldToLocal(at.clone()).sub(lidPull.offset), x, y };
                lidPull.goal = null;
                return true;
            },
            drag(x, y) {
                const g = lidPull.grab;
                if (!g || lidPull.popped) return;
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                if (!ray.ray.intersectPlane(g.plane, vp)) return;
                const pull = body.worldToLocal(vp).sub(g.from);
                const px = Math.hypot(x - g.x, y - g.y);
                if (px > LID_POP * Math.min(width, height)) {
                    lidPull.popped = true;
                    lidPull.dir.copy(pull).normalize();
                    lidPull.grab = null;
                    return;
                }
                if (pull.lengthSq() > 1e-12) lidPull.offset.copy(pull).setLength(pullOf(px, LID_GIVE, LID_POP));
            },
            release() { lidPull.grab = null; },
            follow(to) { lidPull.goal = to ? new THREE.Vector3(...to) : null; },
            pulled() {
                if (lidPull.popped || lidPull.offset.lengthSq() < 1e-6) return null;
                const r = (v: number) => Math.round(v * 1000) / 1000;
                return [r(lidPull.offset.x), r(lidPull.offset.y), r(lidPull.offset.z)];
            },
        },
        bow: {
            get popped() { return bowPull.popped; },
            grab(x, y) {
                if (bowPull.popped || !bow.visible || !bow.parent) return false;
                gift.updateMatrixWorld(true);
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                // Anywhere will do (it's what there is to pull at, and a small one's hard to hit): pulled
                // from wherever you pressed, by as much as you drag.
                const hit = ray.intersectObject(bow, true)[0];
                const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(np).negate(), hit ? hit.point : bow.getWorldPosition(p3));
                const at = hit ? hit.point : ray.ray.intersectPlane(plane, new THREE.Vector3());
                if (!at) return false;
                bowPull.grab = { plane, from: body.worldToLocal(at.clone()), x, y };
                bowPull.goal = null;
                return true;
            },
            drag(x, y) {
                const g = bowPull.grab;
                if (!g || bowPull.popped) return;
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                if (!ray.ray.intersectPlane(g.plane, vp)) return;
                const pull = body.worldToLocal(vp).sub(g.from);
                const px = Math.hypot(x - g.x, y - g.y);
                if (px > BOW_POP * Math.min(width, height)) {
                    bowPull.popped = true;
                    bowPull.dir.copy(pull).normalize();
                    bowPull.grab = null;
                    return;
                }
                // It gives: further and further for less and less, like a ribbon pulled tight.
                if (pull.lengthSq() > 1e-12) bowPull.offset.copy(pull).setLength(pullOf(px, BOW_GIVE, BOW_POP));
            },
            release() { bowPull.grab = null; },
            follow(to) { bowPull.goal = to ? new THREE.Vector3(...to) : null; },
            pulled() {
                if (bowPull.popped || bowPull.offset.lengthSq() < 1e-6) return null;
                const r = (v: number) => Math.round(v * 1000) / 1000;
                return [r(bowPull.offset.x), r(bowPull.offset.y), r(bowPull.offset.z)];
            },
        },
        live: live && {
            get info() { return live!.info; },
            grab(x, y) {
                const l = live!;
                if (!l.front || l.finish) return false;
                const geo = l.front.geometry;
                geo.computeBoundingSphere();
                gift.updateMatrixWorld(true);
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                const hit = ray.intersectObject(l.front, false)[0];
                if (!hit?.face) return false;
                // The nearest corner of the bit of paper it hit.
                const local = l.front.worldToLocal(hit.point.clone());
                const pos = geo.getAttribute('position') as THREE.BufferAttribute;
                let idx = hit.face.a, best = Infinity;
                for (const v of [hit.face.a, hit.face.b, hit.face.c]) {
                    const dd = p3.fromBufferAttribute(pos, v).distanceToSquared(local);
                    if (dd < best) { best = dd; idx = v; }
                }
                const from = p3.fromBufferAttribute(pos, idx).clone();
                // Pulled away from the box as it's dragged, so it peels off instead of sliding over it.
                const out = outFrom(from);
                const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(np).negate(), hit.point);
                l.grab = { idx, plane, from, out, target: [from.x, from.y, from.z] };
                return true;
            },
            drag(x, y) {
                const g = live!.grab;
                if (!g || !live!.front) return;
                ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
                if (!ray.ray.intersectPlane(g.plane, vp)) return;
                const local = live!.front.worldToLocal(vp);
                const pulled = local.distanceTo(g.from);
                local.addScaledVector(g.out, pulled * 0.6);
                g.target = [local.x, local.y, local.z];
            },
            release() { live!.grab = null; },
            finish() { live!.finish = true; live!.grab = null; live!.follow = null; },
            held() {
                const l = live!, g = l.grab;
                if (!g || !l.rest) return null;
                const r = (v: number) => Math.round(v * 1000) / 1000;
                return { at: [r(l.rest[g.idx * 3]), r(l.rest[g.idx * 3 + 1]), r(l.rest[g.idx * 3 + 2])], to: [r(g.target[0]), r(g.target[1]), r(g.target[2])] };
            },
            follow(at, to) { followLive(live!, at, to); },
        },
        dispose() {
            disposed = true;
            live?.worker.terminate();
            for (const x of disposables) x.dispose();
            // The renderer (and its canvas) is kept for the next unwrap, but not its full-screen buffers
            // (with antialiasing, a lot of GPU memory to hold all game long): the next unwrap sizes it again.
            // Unless the next is already using it: then it's left as that one has it.
            if (owner !== me) return;
            owner = null;
            renderer.setSize(1, 1, false);
        },
    };
}
