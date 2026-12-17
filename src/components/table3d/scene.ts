/**
 * The 3D table, drawn like a cheap, low-spec game: chunky flat-shaded low-poly shapes in a few strong
 * colours, dark outlines for legibility, blob shadows instead of shadow maps. Imperative
 * three.js behind a tiny API; TableView owns the React side (name tags, buttons, the action bar).
 */
import * as THREE from 'three';
import { DEFAULT_ROOM, MAX_POSES_PER_MESSAGE, type GiftPose, type RoomStyle, type PresenceKind } from '../../../shared/protocol';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as CANNON from 'cannon-es';
import { WRAP_SHAPES, type InsideKind, type WrapShape } from '../../../shared/wrap';
import { SHAPE_DIMS, dimsOf, isBoxy, type RibbonTie } from '../../../shared/wrapDims';
import { curlGeometries } from '../ribbonCurls';
import { BAG_TISSUE, sackBody, sackFrontAt, sackLean, sackPose, sackRoll, tissueGeometry } from '../sackShape';
import { EMOTES, FIDGETS, REST, poseAt, type EmoteKind, type Pose } from './emotes';
import { THEFT_GRAB, THEFT_MS, aroundTable, besideVictim, cursorReach, easeStep, theftAt, turnBetween } from './theft';
import { SPOT_IN, litterOnTable } from './layout';
import { buildFigure, disposeFigureScene, figureAssets, placeEyes } from './pawn';
import type { TrashItem } from './trash';
import { PAWN, figureLook, figureTop, type FigureLook } from './figureLook';
import { lookKey, type PlayerLook } from '../../../shared/look';
import { buildShock, buildTears, shockFace, shockPose, tearsGone, tearsPose, type Shock, type Tears } from './shockMarks';
import { Gaze, giftNear, lookFromPresence, type Look, type LookTarget, type Vec3 } from './gaze';
import { isDarkTheme, subscribeTheme } from '../../theme';
import { boxProjectUVs, paperTexture } from '../paperTexture';
import type { PatternKind } from '../giftLook';
import { antialias, pixelRatio } from '../gpuBudget';
import { floorboards, tablecloth, wovenRug } from './room';
import { buildFurniture } from './furniture';
import { stepGift, swapArcs, type FlyingGift } from './giftFlight';
import { makeStealFx } from './stealFx';
import { DUST_PACE, STEP_ASIDE, SWING_WIDE, WALK_SPEED, footfall, headingRound, pathStretch, makeRoom, stepWalk, walkAt, walkDone, walkPose, type Walk } from './walk';
import { PLAIN_FLAIR, hashString, seededRandom, type StealFlair } from '../../../shared/stealFlair';
import { CROWD_DELAY, crowdMix } from '../cutsceneBeats';
import { iouTexture } from '../iouTexture';

export type SceneGift = {
    id: string;
    /** Wrapped on the pile, or opened in front of its holder. */
    state: 'wrapped' | 'opened';
    shape: WrapShape;
    k: number;
    paper: string;
    ribbon: string;
    x: number; y: number; z: number; rotY: number;
    /** Opened gifts in a big party ride on their holder's seat (drawn as a bubble, not in 3D). */
    hidden?: boolean;
    /** Its own slight stretch (width, height, depth: wrapJitter), so a pile doesn't look cloned. */
    jitter?: [number, number, number];
    /** The paper's pattern (giftLook's), drawn on it in its own color. A paper sack and an IOU card have none. */
    pattern?: { kind: PatternKind; fg: string };
    /** A paper sack's closure and decoration (from the gift's look). */
    sack?: { closure: SackClosure; mark: SackMark };
    /** How its ribbon is tied (ribbonTie; crossed if missing). */
    tie?: RibbonTie;
    /** Opened: what turned out to be inside (insideOf), drawn at its own size (k, like the gift's). */
    inside?: { shape: WrapShape; k: number; kind: InsideKind };
};
/** A color, or a material (patterned wrapping paper). */
type Paint = string | THREE.Material;
export type SackClosure = 'staple' | 'tape' | 'clip';
export type SackMark = 'sticker' | 'stamp' | 'doodle';
export type SceneSeat = { playerId: string; x: number; z: number; scale: number; color: string; active: boolean; /** What they picked for their figure (shared/look.ts), if anything. */ look?: PlayerLook };
export type SceneModel = {
    hw: number; hd: number; extentX: number; extentZ: number; gifts: SceneGift[]; seats: SceneSeat[]; selectedId: string | null;
    /** 'room': frame everyone round the table too (the film), not just the table top. */
    framing?: 'table' | 'room';
    roomStyle?: RoomStyle;
    /**
     * A big party's opened gifts' emptied boxes, in heaps on the floor past the crowd (trash.ts; each
     * drawn from its gift in `gifts`). `fromX`, `fromZ`: where a new one is tossed from (its holder's seat).
     */
    trash?: Array<TrashItem & { fromX?: number; fromZ?: number }>;
    /**
     * Whoever's up and choosing (their turn, before they open or steal): they walk round the table after
     * their cursor (walk.ts). Null when nobody should (between turns, a big party). Not with reduced motion.
     */
    walker?: string | null;
    /** Whoever just moved, while their unwrap or steal plays out: they stay where they are (then walk home). */
    holdStill?: string | null;
};
export type Pick = { giftId?: string; playerId?: string };
export type Handlers = {
    /** A tap (not a drag): what's under it, or null for empty table. */
    onTap?: (hit: Pick | null) => void;
    /** You picked up a wrapped gift (it's in your hand now). */
    onGrab?: (giftId: string) => void;
    /** Someone picked up a wrapped gift and shook it back and forth. */
    onWiggle?: (giftId: string) => void;
    /** The camera moved (redraw anything pinned to the scene). `moved`: the player has moved it. */
    onView?: (moved: boolean) => void;
    /** What your pointer is doing, for the other players to see (world coordinates). */
    onPresence?: (msg: PresenceMsg) => void;
    /** Point mode (setPointMode) ended by itself: you pointed and let go. */
    onPointMode?: (on: boolean) => void;
    /**
     * Where a player's cursor is on the table right now (world coordinates), if it's live: a thief
     * who sets off while it is runs over toward it (to the gift they went for), following it as it moves.
     */
    cursorOf?: (playerId: string) => [number, number, number] | null;
    /** A wrapped gift hit something hard enough to hear (soft: it landed on the rug). */
    onImpact?: (e: { giftId: string; shape: WrapShape; k: number; speed: number; soft: boolean }) => void;
};
export type PresenceMsg = { kind: PresenceKind; pointer: 'mouse' | 'touch'; p?: [number, number, number]; giftId?: string; poses?: GiftPose[] };

export interface TableScene {
    update(model: SceneModel): void;
    resize(width: number, height: number): void;
    /** What's under a point on the canvas (CSS pixels from its top-left). Bows count as part of their gift. */
    pick(x: number, y: number): Pick | null;
    /** A world point on the canvas, in CSS pixels (`behind`: it's behind the camera). */
    project(x: number, y: number, z: number): { x: number; y: number; behind: boolean };
    /** Somebody shook it (or the Shake button / phone): it hops and tumbles. */
    shake(giftId: string): void;
    /** Where a wrapped gift is on screen right now (its middle and its bow), or null if it isn't on the table. */
    screenOf(giftId: string): { x: number; y: number; bowX: number; bowY: number } | null;
    /** Another player's hand and the gifts their screen is moving (everyone sees the same thing). */
    remote(playerId: string, msg: PresenceMsg): void;
    /** Where gifts came to rest before you arrived (from the server), so your pile matches everyone's. */
    setRestPoses(poses: GiftPose[]): void;
    /** Where a gift is on the table (wrapped or opened), in table coordinates. */
    worldOf(giftId: string): [number, number, number] | null;
    /** Where a wrapped gift is and how it's turned right now (null: it isn't on the pile). */
    poseOf(giftId: string): GiftPose | null;
    /** Where a wrapped gift has come to rest (null while it's moving, held or in the air). */
    restingPoseOf(giftId: string): GiftPose | null;
    /** Whether a wrapped gift is clear to lift and shake: nothing on it or pressed against it, nobody holding it. */
    clearToLift(giftId: string): boolean;
    /**
     * A player acts something out (see emotes.ts): a hop when their turn starts, a topple when robbed.
     * `toward`: whom they turn to look at (the thief, say), for the emotes that look at someone.
     */
    emote(playerId: string, kind: EmoteKind, toward?: string): void;
    /** Straining at something heavy (shaking a heavy gift): sweat drops fly off them and strain marks flash by their head. */
    strain(playerId: string): void;
    /**
     * Hold reactions while something covers the table (the big unwrap reveal): emotes started now
     * wait, and play when the hold is let go. Idle fidgets are skipped meanwhile.
     */
    holdReactions(on: boolean): void;
    /**
     * A steal, acted out (see theft.ts): the thief scurries over to the one robbed, grabs the opened gift
     * and dashes back with it overhead; the one robbed topples, everyone else gasps. Call it after
     * the update that moved the gift. It plays even while reactions are held (it is the moment itself).
     * `flair` (stealFlair.ts): how this one goes (the getaway, how the one robbed and the others take it,
     * a hot gift's smoke, the victory dance); without it, the tiptoe and the topple.
     */
    steal(giftId: string, fromId: string, toId: string, flair?: StealFlair): void;
    /**
     * Where a player is looking (see gaze.ts): a gift they're eyeing, or a point; null looks away.
     * Presence (hovers, taps, pick-ups) feeds it; anything else (a bot thinking) can too.
     */
    setLookTarget(playerId: string, target: LookTarget | null): void;
    /** How far a player's look has them turned and leaning right now (null: not looking at anything). */
    lookOf(playerId: string): Look | null;
    /** Where a player's figure stands on the floor right now (null: no seat). */
    pawnAt(playerId: string): { x: number; z: number } | null;
    /** The look someone's figure is drawn with right now (tests read it). */
    figureOf(playerId: string): FigureLook | null;
    /** Whether the players have eyes (on by default). */
    setFaces(on: boolean): void;
    /** Gifts lit up as the ones you can pick now (Open or Steal, under the table): outlined like the selected one. */
    highlight(ids: string[]): void;
    /**
     * Boomerang mode's big moment (every gift is open, play comes back the other way): a boomerang
     * flies around the table and back, and the camera swings with it and returns (unless you've moved
     * the view yourself). Reduced motion: no fling, no swing.
     */
    boomerang(): void;
    /**
     * Boomerang mode's way back: the two gifts just swapped (call it after the update that moved them)
     * fly to their new places in curves that cross, spinning, like boomerangs passing.
     */
    swapArcs(giftA: string, giftB: string): void;
    /** Back to the starting view. */
    resetView(): void;
    /**
     * Turn the view round the table by `turn` radians (+: the table turns anticlockwise on screen, as
     * dragging it right does) and zoom by `zoom` (under 1: closer), gliding there, within the usual limits.
     */
    orbitBy(turn: number, zoom?: number): void;
    /**
     * The opening swing: the camera comes round to the starting view from partway round the table, so
     * it reads as a room you can look around. Skipped with reduced motion; any touch stops it.
     */
    sweep(): void;
    /**
     * Look closer at a gift: the camera glides in, from the angle you were looking at it. null: glide
     * back to where you were before.
     */
    focus(giftId: string | null): void;
    /** Whether you may pick gifts up (only on your turn). Off: taps and looking around still work. */
    setCanHandle(on: boolean): void;
    /**
     * Point mode (the table's Point button): your pointer points for everyone, as when holding P, and a
     * press on the table points there (on a gift too: it isn't picked up) until you let go.
     */
    setPointMode(on: boolean): void;
    /** Testing: tips a wrapped gift over by `rad` (it wakes and does what it would) and says how it's leaning, in degrees. */
    tip(giftId: string, rad: number): void;
    tiltOf(giftId: string): number | null;
    setHandlers(handlers: Handlers): void;
    dispose(): void;
}

const OUTLINE = '#2b2118';
const SELECTED = '#f8b229';
const TABLE_TOP = 0;
const FLOOR = -0.9;
/** Soft gifts (no box in them): they can tip over (a lump stays over; a sack rocks back up). */
const SOFT_SHAPES = new Set<WrapShape>(['lumpy', 'sack']);
/** How far a soft gift may lean and stay leaning (radians, ~9°): it rocks back up to about here. */
const SOFT_LEAN = 0.16;
/** How far a lump may lie over (radians, ~95°: on its side, never upside down). */
const LUMP_LEAN = 1.66;
/** How hard it rocks back (angular acceleration a radian of lean past that, per second squared). */
const SOFT_RIGHTING = 120;

export function createTableScene(canvas: HTMLCanvasElement): TableScene {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: antialias(), alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(pixelRatio());
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    // Bright and airy: a light, cool fill from below (no muddy brown sides), and a strong sun.
    scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
    const sun = new THREE.DirectionalLight('#ffffff', 1.9);
    sun.position.set(-4, 10, 6);
    scene.add(sun);

    // Shared materials and geometry (a few dozen objects at most, so no instancing needed).
    const mats = new Map<string, THREE.Material>();
    const mat = (color: string) => {
        let m = mats.get(color);
        if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
        return m;
    };
    /** Wrapping paper with its pattern on (paperTexture.ts), one material per paper and pattern. */
    const patternMats = new Map<string, THREE.Material>();
    const paperOf = (g: SceneGift): Paint => {
        if (!g.pattern) return g.paper;
        const key = `${g.pattern.kind}|${g.paper}|${g.pattern.fg}`;
        let m = patternMats.get(key);
        if (!m) {
            m = new THREE.MeshLambertMaterial({ map: paperTexture(g.pattern.kind, g.paper, g.pattern.fg), flatShading: true });
            m.userData.patterned = true;
            patternMats.set(key, m);
        }
        return m;
    };
    const outlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
    const selectedMat = new THREE.MeshBasicMaterial({ color: SELECTED, side: THREE.BackSide });
    const shadowMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false });
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const circle = new THREE.CircleGeometry(1, 16);
    circle.userData.shared = true;
    /**
     * Frees the GPU side of something taken off the table for good: its own geometry (not what's
     * shared, marked `shared`), and any material made just for it (marked `own`; the rest are shared
     * and cached). Without this, every gift opened, figure rebuilt or heap moved left buffers behind.
     */
    const disposeTree = (root: THREE.Object3D) => {
        root.traverse(o => {
            const m = o as THREE.Mesh;
            if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
            for (const mt of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
                if (!mt.userData.own) continue;
                (mt as THREE.MeshBasicMaterial).map?.dispose();
                mt.dispose();
            }
            if (o instanceof THREE.InstancedMesh) o.dispose();
        });
    };
    /** Takes it off the table and frees it. */
    const drop = (...objs: THREE.Object3D[]) => {
        for (const o of objs) {
            o.removeFromParent();
            disposeTree(o);
        }
    };

    /**
     * A shape with its outline: a slightly bigger copy drawn inside out behind it. `grounded`: the shape
     * stands on the table or floor, so its outline grows outward and upward only. Grown evenly, its
     * bottom would sink below the surface, and the surface would hide the outline's bottom edge.
     */
    const mesh = (shape: THREE.BufferGeometry, color: Paint, outline = 1.06, grounded = false) => {
        // Patterned paper: texture coordinates laid out so the pattern stays square on every face.
        const geo = typeof color !== 'string' && color.userData.patterned ? boxProjectUVs(shape) : shape;
        const m = new THREE.Mesh(geo, typeof color === 'string' ? mat(color) : color);
        if (outline) {
            const o = new THREE.Mesh(geo, outlineMat);
            if (grounded) geo.computeBoundingBox();
            /** Sizes the outline (selecting a gift thickens it). */
            const fit = (scale: number) => {
                o.scale.setScalar(scale);
                if (!grounded) return;
                const { min, max } = geo.boundingBox!;
                const h = max.y - min.y;
                const lift = 0.004; // just above the surface, so the two never flicker
                // Same top as when grown evenly; the bottom stays on the surface (a thin rim around the base).
                const sy = (h - lift + ((scale - 1) * h) / 2) / h;
                o.scale.y = sy;
                o.position.y = min.y + lift - sy * min.y;
            };
            fit(outline);
            o.userData.outline = true;
            o.userData.baseScale = outline;
            o.userData.fit = fit;
            m.add(o);
        }
        return m;
    };
    /** The figures are drawn with the scene's own shapes and outlines (pawn.ts). */
    const kit = { mesh, mat, assets: figureAssets() };
    /**
     * A gift's shadow follows its footprint: a soft rounded rectangle under a box, a flat gift or a
     * bag; a soft oval under a tube or a lumpy one. Sizes are for a size-1 gift (scale by k).
     */
    const FOOTPRINT = (shape: WrapShape) => dimsOf(shape);
    const softShadowMat = (round: boolean) => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const ctx = c.getContext('2d');
        if (ctx) {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, 64, 64);
            ctx.filter = 'blur(5px)';
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            if (round) ctx.ellipse(32, 32, 22, 22, 0, 0, Math.PI * 2);
            else ctx.roundRect(10, 10, 44, 44, 8);
            ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        return new THREE.MeshBasicMaterial({ color: '#000', alphaMap: tex, transparent: true, opacity: 0.3, depthWrite: false });
    };
    const footprintMats = { round: softShadowMat(true), square: softShadowMat(false) };
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.userData.shared = true;
    /** A soft shadow the shape of `shape`'s footprint, 1.4x its size (the blur eats the edge). */
    const footprintShadow = (shape: WrapShape, y = 0.012) => {
        const f = FOOTPRINT(shape);
        const m = new THREE.Mesh(plane, f.round ? footprintMats.round : footprintMats.square);
        m.rotation.x = -Math.PI / 2;
        m.position.y = y;
        m.scale.set(f.w * 1.4, f.d * 1.4, 1);
        m.userData.footprint = f;
        return m;
    };

    const blob = (r: number, y = 0.012) => {
        const b = new THREE.Mesh(circle, shadowMat);
        b.rotation.x = -Math.PI / 2;
        b.scale.setScalar(r);
        b.position.y = y;
        return b;
    };

    // A folding table with a moulded edge, steel frame and legs. Classic shows the speckled
    // plastic top. The other rooms pair a patterned rug with an ivory cloth.
    let staticGroup = new THREE.Group();
    scene.add(staticGroup);
    let builtTable = '';
    let roomStyle: RoomStyle = DEFAULT_ROOM;
    const steelMat = new THREE.MeshLambertMaterial({ color: '#7f848b', flatShading: true });
    const underMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.1, depthWrite: false });
    // The dark theme is an evening room: the rug, which fills most of the view, goes dark green.
    // The table, pawns and gifts keep their colours, so they read the same.
    const buildRoom = (hw: number, hd: number) => {
        const dark = isDarkTheme();
        const key = `${hw.toFixed(3)}|${hd.toFixed(3)}|${dark}|${roomStyle}`;
        if (key === builtTable) return;
        builtTable = key;
        drop(staticGroup);
        staticGroup = new THREE.Group();
        const flat = (w: number, d: number, color: string | THREE.Material, y: number) => {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), typeof color === 'string' ? mat(color) : color);
            m.rotation.x = -Math.PI / 2;
            m.position.y = y;
            return m;
        };
        const w = 2 * hw + 7, d = 2 * hd + 6;
        if (roomStyle !== 'classic') {
            const span = 200;
            staticGroup.add(flat(span, span, floorboards(dark, span), FLOOR - 0.04), flat(w, d, wovenRug(roomStyle, w, d, dark), FLOOR));
        } else {
            staticGroup.add(flat(w, d, dark ? '#26331f' : '#b4cda6', FLOOR),
                flat(w - 0.6, d - 0.6, dark ? '#334530' : '#cfe0c3', FLOOR + 0.002));
        }
        canvas.dataset.roomStyle = roomStyle;
        const under = flat(2 * hw - 0.4, 2 * hd - 0.4, underMat, FLOOR + 0.006);

        // The top: rounded corners, bevelled edges; its upper face is the table top (y = 0).
        const THICK = 0.1, BEVEL = 0.05, CORNER = 0.3;
        const outline = new THREE.Shape();
        const x0 = -hw + BEVEL, x1 = hw - BEVEL, z0 = -hd + BEVEL, z1 = hd - BEVEL, c = CORNER - BEVEL;
        outline.moveTo(x0 + c, z0);
        outline.lineTo(x1 - c, z0);
        outline.quadraticCurveTo(x1, z0, x1, z0 + c);
        outline.lineTo(x1, z1 - c);
        outline.quadraticCurveTo(x1, z1, x1 - c, z1);
        outline.lineTo(x0 + c, z1);
        outline.quadraticCurveTo(x0, z1, x0, z1 - c);
        outline.lineTo(x0, z0 + c);
        outline.quadraticCurveTo(x0, z0, x0 + c, z0);
        const slab = new THREE.ExtrudeGeometry(outline, { depth: THICK, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 2, curveSegments: 4 });
        slab.rotateX(Math.PI / 2); // the shape lies flat; the extrusion goes down from the top face
        const plastic = mat('#f2f0ea');
        const top = new THREE.Mesh(slab, roomStyle !== 'classic' ? [tablecloth(roomStyle, 2 * hw, 2 * hd), plastic] : plastic);
        top.position.y = TABLE_TOP - BEVEL;
        if (roomStyle === 'classic') {
            // The speckle moulded into the plastic (one draw call for all of it).
            const dots = Math.round(hw * hd * 16);
            const speckleMat = new THREE.MeshBasicMaterial({ color: '#c8c4b8' });
            speckleMat.userData.own = true;
            const speckle = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 5), speckleMat, dots);
            const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)), v = new THREE.Vector3(), sc = new THREE.Vector3();
            let seed = 7;
            const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
            for (let i = 0; i < dots; i++) {
                const size = 0.015 + rand() * 0.025;
                v.set((rand() * 2 - 1) * (hw - 0.15), TABLE_TOP + 0.002, (rand() * 2 - 1) * (hd - 0.15));
                speckle.setMatrixAt(i, m4.compose(v, q, sc.set(size, size, size)));
            }
            staticGroup.add(speckle);
        }

        // Underneath: a steel frame just in from the edge, and a folding leg frame near each end
        // (two legs, a foot bar, and a brace up to the middle of the frame).
        const frameY = TABLE_TOP - THICK - BEVEL * 2 - 0.04;
        const rail = (len: number, alongX: boolean, x: number, z: number) => {
            const b = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : 0.06, 0.08, alongX ? 0.06 : len), steelMat);
            b.position.set(x, frameY, z);
            return b;
        };
        const fx = hw - 0.35, fz = hd - 0.35;
        const frame = [rail(2 * fx, true, 0, fz), rail(2 * fx, true, 0, -fz), rail(2 * fz, false, fx, 0), rail(2 * fz, false, -fx, 0)];
        const tube = (from: THREE.Vector3, to: THREE.Vector3, r = 0.045) => {
            const len = from.distanceTo(to);
            const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), steelMat);
            t.position.copy(from).add(to).multiplyScalar(0.5);
            t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
            return t;
        };
        const legs: THREE.Mesh[] = [];
        for (const side of [-1, 1]) {
            const lx = side * (hw - 0.75);
            const foot = FLOOR + 0.03;
            for (const zs of [-1, 1]) legs.push(tube(new THREE.Vector3(lx, frameY, zs * (fz - 0.1)), new THREE.Vector3(lx + side * 0.12, foot, zs * (fz - 0.05))));
            legs.push(tube(new THREE.Vector3(lx + side * 0.12, foot, -(fz - 0.05)), new THREE.Vector3(lx + side * 0.12, foot, fz - 0.05), 0.05));
            legs.push(tube(new THREE.Vector3(lx + side * 0.1, FLOOR + 0.25, 0), new THREE.Vector3(side * (hw * 0.25), frameY, 0), 0.03));
        }
        staticGroup.add(under, top, ...frame, ...legs);
        // The rest of the room, past the rug (furniture.ts).
        staticGroup.add(buildFurniture(kit, hw, hd, { x: 3.5, z: 3 }, FLOOR, roomStyle, dark));
        scene.add(staticGroup);
    };

    const bow = (color: string, y: number, giftId: string) => {
        const g = new THREE.Group();
        for (const s of [-1, 1]) {
            const loop = mesh(new THREE.ConeGeometry(0.16, 0.34, 4), color, 1.1);
            loop.rotation.z = (s * Math.PI) / 2.6;
            loop.position.set(s * 0.15, y + 0.1, 0);
            g.add(loop);
        }
        const knot = mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), color, 1.15);
        knot.position.y = y + 0.05;
        g.add(knot);
        // The bow is a generous tap target: on a heaped pile it's often all you can see of a gift.
        const hit = new THREE.Mesh(new THREE.SphereGeometry(0.36, 6, 4), hitMat);
        hit.position.y = y + 0.1;
        hit.userData.giftId = giftId;
        g.add(hit);
        return g;
    };

    /** The wrapped present, at size 1 (the group is scaled). */
    const buildWrapped = (g: SceneGift) => {
        const grp = new THREE.Group();
        const { ribbon } = g;
        const paper = paperOf(g);
        const dims = dimsOf(g.shape);
        // The ribbon: round it both ways, once round (the long way), or none (a stick-on bow).
        const tie = g.tie ?? 'cross';
        const bands = tie === 'bow' ? 0 : tie === 'band' ? 1 : 2;
        let top = 0;
        if (isBoxy(g.shape)) {
            const { w, h, d } = dims;
            const body = mesh(new THREE.BoxGeometry(w, h, d), paper, 1.05, true);
            body.position.y = h / 2;
            grp.add(body);
            if (bands >= 1) {
                const b1 = mesh(new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.16), ribbon, 0);
                b1.position.y = h / 2;
                grp.add(b1);
            }
            if (bands >= 2) {
                const b2 = mesh(new THREE.BoxGeometry(0.16, h + 0.02, d + 0.02), ribbon, 0);
                b2.position.y = h / 2;
                grp.add(b2);
            }
            top = h;
        } else if (g.shape === 'round') {
            // A hatbox: a drum with a lid, the ribbon crossed over the top.
            const r = dims.w / 2, h = dims.h;
            const body = mesh(new THREE.CylinderGeometry(r * 0.97, r * 0.97, h * 0.82, 10), paper, 1.05, true);
            body.position.y = (h * 0.82) / 2;
            const lid = mesh(new THREE.CylinderGeometry(r, r, h * 0.2, 10), paper, 1.05);
            lid.position.y = h * 0.9;
            grp.add(body, lid);
            if (bands >= 1) {
                const b1 = mesh(new THREE.BoxGeometry(r * 2 + 0.02, h + 0.02, 0.15), ribbon, 0);
                b1.position.y = h / 2;
                grp.add(b1);
            }
            if (bands >= 2) {
                const b2 = mesh(new THREE.BoxGeometry(0.15, h + 0.02, r * 2 + 0.02), ribbon, 0);
                b2.position.y = h / 2;
                grp.add(b2);
            }
            top = h;
        } else if (g.shape === 'tube') {
            const body = mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.0, 6), paper, 1.06, true);
            body.position.y = 0.5;
            const neck = mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.32, 6), paper, 1.08);
            neck.position.y = 1.16;
            grp.add(body, neck);
            if (bands >= 1) {
                const band = mesh(new THREE.CylinderGeometry(0.335, 0.335, 0.14, 6), ribbon, 0);
                band.position.y = 0.62;
                grp.add(band);
            }
            top = 1.32;
        } else if (g.shape === 'poster') {
            // A poster tube lying on its side, the paper rolled round it and twisted shut past each end
            // like a sweet's wrapper, a ribbon round the middle.
            const r = dims.h / 2, len = dims.w * 0.8, e1 = (dims.w - len) * 0.3, e2 = (dims.w - len) * 0.2;
            const body = mesh(new THREE.CylinderGeometry(r, r, len, 8), paper, 1.06, true);
            body.rotation.z = Math.PI / 2;
            body.position.y = r;
            grp.add(body);
            if (bands >= 1) {
                const band = mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.14, 8), ribbon, 0);
                band.rotation.z = Math.PI / 2;
                band.position.y = r;
                grp.add(band);
            }
            for (const s of [-1, 1]) {
                // Pinched in past the cap, then flaring out a little.
                const pinch = mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.97, e1, 8), paper, 1.08);
                const flare = mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.3, e2, 8), paper, 1.08);
                pinch.rotation.z = flare.rotation.z = -s * Math.PI / 2;
                pinch.position.set(s * (len / 2 + e1 / 2), r, 0);
                flare.position.set(s * (len / 2 + e1 + e2 / 2), r, 0);
                grp.add(pinch, flare);
            }
            top = dims.h;
        } else if (g.shape === 'bag') {
            // A gift bag: tissue paper puffing out, a card tucked in the front, rope handles.
            grp.add(...giftBag(paper, ribbon));
            // Crumpled tissue filling the top, a few sheet corners sticking up out of it.
            const tissue = new THREE.Group();
            tissue.userData.tissue = true;
            for (const b of BAG_TISSUE) {
                const t = mesh(tissueGeometry(b.kind), b.color, 1.06);
                t.position.set(b.x, b.y, b.z);
                t.scale.set(...b.s);
                t.rotation.set(...b.rot);
                tissue.add(t);
            }
            const card = mesh(new THREE.BoxGeometry(0.34, 0.24, 0.03), '#fffdf5', 1.1);
            card.position.set(0.18, 1.0, 0.24);
            card.rotation.set(-0.25, 0, 0.18);
            const cardStripe = mesh(new THREE.BoxGeometry(0.34, 0.05, 0.032), '#e35d4f', 0);
            cardStripe.position.y = 0.06;
            card.add(cardStripe);
            grp.add(tissue, card);
            // Soft and tall: the tissue is a fine place to grab it too.
            grp.add(grabSphere(g.id, 0.4, 1.05));
            top = -1;
        } else if (g.shape === 'card') {
            // An IOU card: an envelope lying on the pile, sealed with a dab of the ribbon's color.
            grp.add(...envelope(g.paper, ribbon, false));
            grp.add(grabSphere(g.id, 0.42, 0.06));
            top = -1;
        } else if (g.shape === 'sack') {
            // A paper lunch sack, its top folded over twice and closed with a staple, tape or a clothespin.
            grp.add(...paperSack(g, false));
            grp.add(grabSphere(g.id, 0.42, 0.6));
            top = -1;
        } else {
            const body = mesh(new THREE.IcosahedronGeometry(0.55, 0), paper, 1.06, true);
            body.scale.set(1.1, 0.8, 1);
            body.position.y = 0.45;
            grp.add(body);
            top = 0.86;
        }
        if (top > 0) grp.add(bow(ribbon, top, g.id));
        if (top > 0 && tie === 'curl') {
            // Curling ribbon trailing from the bow, across the top and over the edge.
            const curls = new THREE.Group();
            for (const geo of curlGeometries(Math.min(0.8, Math.max(dims.w, dims.d) * 0.6), Math.min(0.35, top * 0.7))) curls.add(mesh(geo, ribbon, 0));
            curls.position.y = top + 0.03;
            grp.add(curls);
        }
        return grp;
    };
    const grabSphere = (giftId: string, r: number, y: number) => {
        const hit = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 4), hitMat);
        hit.position.y = y;
        hit.userData.giftId = giftId;
        return hit;
    };
    /** A gift bag's body, folded rim and rope handles. */
    const giftBag = (paper: Paint, ribbon: string) => {
        const body = mesh(new THREE.BoxGeometry(0.85, 0.95, 0.5), paper, 1.05, true);
        body.position.y = 0.475;
        const fold = mesh(new THREE.BoxGeometry(0.87, 0.12, 0.52), ribbon, 0);
        fold.position.y = 0.9;
        const parts: THREE.Object3D[] = [body, fold];
        for (const s of [-1, 1]) {
            const handle = mesh(new THREE.TorusGeometry(0.16, 0.035, 4, 8, Math.PI), ribbon, 0);
            handle.position.set(s * 0.02, 0.95, s * 0.14);
            parts.push(handle);
        }
        return parts;
    };
    /**
     * A paper lunch sack (sackShape.ts): closed, its top pinched flat and rolled down, held with a
     * staple, tape or a clothespin; opened, unrolled and pulled open, the closure lying beside it.
     * A sticker, stamp or doodle on the front in the accent color.
     */
    const paperSack = (g: SceneGift, open: boolean) => {
        const { w, d, h } = SHAPE_DIMS.sack;
        const { paper, ribbon: accent } = g;
        const closure = g.sack?.closure ?? 'staple', mark = g.sack?.mark ?? 'sticker';
        const pose = sackPose(w, d, h, open ? 1 : 0);
        const parts: THREE.Object3D[] = [];
        parts.push(mesh(sackBody(w, d, pose).geo, paper, 1.05, true));
        // The fold lines across the top, where it was (or is) rolled.
        const roll = sackRoll(open ? 1 : 0);
        if (!open) {
            // The roll: the pinched top rolled down toward you a couple of times.
            const r = mesh(new THREE.CylinderGeometry(0.075, 0.075, pose.topW + 0.02, 7), shade(paper, 0.08), 1.06);
            r.rotation.z = Math.PI / 2;
            r.position.set(0, pose.h + roll * 0.4, 0.03);
            parts.push(r);
            // A stick-on bow on the roll, for a bit of color.
            const b = bow(accent, pose.h + roll * 1.1, g.id);
            b.scale.setScalar(0.8);
            b.position.y = (pose.h + roll * 1.1) * (1 - 0.8);
            parts.push(b);
            const front = 0.03 + roll + 0.006;
            if (closure === 'staple') {
                const staple = mesh(new THREE.BoxGeometry(0.13, 0.022, 0.02), '#c9ccd1', 0);
                staple.position.set(0, pose.h + roll * 0.4, front);
                staple.rotation.z = 0.12;
                parts.push(staple);
            } else if (closure === 'tape') {
                // A strip from the roll down onto the front.
                const tape = mesh(new THREE.BoxGeometry(0.11, 0.26, 0.012), '#efe2b8', 0);
                tape.position.set(0, pose.h - 0.06, sackFrontAt(d, pose, pose.h - 0.06) + 0.02);
                tape.rotation.x = -sackLean(d, pose);
                parts.push(tape);
            } else {
                parts.push(clothespin(new THREE.Vector3(0.2, pose.h + 0.06, 0.03), false));
            }
        } else {
            // The open mouth, and the creases where the top was rolled.
            const mouth = new THREE.Mesh(new THREE.PlaneGeometry(pose.topW - 0.03, pose.topD - 0.03), mat('#3b2a20'));
            mouth.rotation.x = -Math.PI / 2;
            mouth.position.y = pose.h + 0.002;
            parts.push(mouth);
            for (const y of [pose.h - 0.08, pose.h - 0.16]) {
                const crease = mesh(new THREE.BoxGeometry(pose.topW + 0.01, 0.012, 0.012), shade(paper, -0.12), 0);
                crease.position.set(0, y, sackFrontAt(d, pose, y) + 0.004);
                parts.push(crease);
            }
            // The closure, off and lying on the table.
            if (closure === 'clip') parts.push(clothespin(new THREE.Vector3(w / 2 + 0.22, 0.03, 0.25), true));
            else {
                const bit = closure === 'staple' ? mesh(new THREE.BoxGeometry(0.13, 0.02, 0.022), '#c9ccd1', 0) : mesh(new THREE.BoxGeometry(0.11, 0.012, 0.26), '#efe2b8', 0);
                bit.position.set(w / 2 + 0.2, 0.012, 0.22);
                bit.rotation.y = 0.7;
                parts.push(bit);
            }
        }
        // The decoration, on the front and leaning back with it.
        const markY = h * 0.3;
        const face = new THREE.Group();
        face.position.set(0, markY, sackFrontAt(d, pose, markY) + 0.006);
        face.rotation.x = -sackLean(d, pose);
        if (mark === 'sticker') {
            const dot = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.01, 10), accent, 0);
            dot.rotation.x = Math.PI / 2;
            dot.position.x = 0.04;
            const shine = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 8), '#fffdf5', 0);
            shine.rotation.x = Math.PI / 2;
            shine.position.set(0.04, 0, 0.002);
            face.add(dot, shine);
        } else if (mark === 'stamp') {
            for (const [sx, sy, x, y] of [[0.22, 0.025, 0, 0.1], [0.22, 0.025, 0, -0.1], [0.025, 0.22, 0.1, 0], [0.025, 0.22, -0.1, 0]]) {
                const edge = mesh(new THREE.BoxGeometry(sx, sy, 0.008), accent, 0);
                edge.position.set(-0.02 + x, y, 0);
                face.add(edge);
            }
            const heart = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.008, 4), accent, 0);
            heart.rotation.x = Math.PI / 2;
            heart.position.x = -0.02;
            face.add(heart);
        } else {
            // A doodled zigzag, like a hand-drawn star's edge.
            [-0.1, -0.03, 0.04, 0.11].forEach((x, i) => {
                const stroke = mesh(new THREE.BoxGeometry(0.1, 0.022, 0.008), accent, 0);
                stroke.position.set(x, i % 2 ? 0.03 : -0.03, 0);
                stroke.rotation.z = i % 2 ? -0.75 : 0.75;
                face.add(stroke);
            });
        }
        parts.push(face);
        return parts;
    };
    /** A little wooden clothespin: standing, clipping the sack's fold, or lying on the table. */
    const clothespin = (at: THREE.Vector3, lying: boolean) => {
        const pin = new THREE.Group();
        for (const s of [-1, 1]) {
            const leg = mesh(new THREE.BoxGeometry(0.035, 0.24, 0.05), '#d8b27a', 1.08);
            leg.position.x = s * 0.02;
            pin.add(leg);
        }
        const spring = mesh(new THREE.BoxGeometry(0.1, 0.03, 0.06), '#9aa0a6', 0);
        spring.position.y = 0.02;
        pin.add(spring);
        pin.position.copy(at);
        if (lying) pin.rotation.set(Math.PI / 2, 0, 0.9);
        return pin;
    };
    /** An envelope (cream, its flap in the paper's color), closed and sealed, or open with its IOU card out. */
    const envelope = (paper: string, seal: string, open: boolean) => {
        const { w, d } = SHAPE_DIMS.card;
        const parts: THREE.Object3D[] = [];
        const body = mesh(new THREE.BoxGeometry(w, 0.05, d), '#fbf6ea', 1.06, true);
        body.position.y = 0.025;
        parts.push(body);
        // The flap: a triangle over the back half (folded back when open).
        const flap = mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.012, 3), paper, 0);
        flap.scale.set(1, 1, (d * 0.9) / w);
        flap.rotation.y = Math.PI / 2;
        flap.position.set(0, 0.056, open ? -d * 0.62 : -d * 0.12);
        if (open) flap.rotation.set(0, -Math.PI / 2, 0);
        parts.push(flap);
        if (!open) {
            const dab = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.025, 8), seal, 1.1);
            dab.position.set(0, 0.07, d * 0.08);
            parts.push(dab);
        } else {
            // The card, out and standing up against the envelope: it says IOU.
            const card = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, d * 0.75, 0.02), [mat('#fffdf5'), mat('#fffdf5'), mat('#fffdf5'), mat('#fffdf5'), iouMat(seal), mat('#fffdf5')]);
            card.position.set(0.05, d * 0.36, 0.05);
            card.rotation.set(-0.25, 0.15, 0);
            const edge = new THREE.Mesh(card.geometry, outlineMat);
            edge.scale.setScalar(1.04);
            card.add(edge);
            parts.push(card);
        }
        return parts;
    };
    const iouMats = new Map<string, THREE.Material>();
    /** The face of an IOU card: the letters in the ribbon's color on cream. */
    const iouMat = (color: string) => {
        let m = iouMats.get(color);
        if (m) return m;
        m = new THREE.MeshLambertMaterial({ map: iouTexture(color) });
        iouMats.set(color, m);
        return m;
    };
    /** A color a little lighter (amount > 0) or darker. */
    const shade = (hex: string, amount: number) => {
        const c = new THREE.Color(hex);
        return '#' + (amount > 0 ? c.lerp(new THREE.Color('#ffffff'), amount) : c.lerp(new THREE.Color('#000000'), -amount)).getHexString();
    };

    /**
     * An opened gift, in front of whoever holds it (the item floats above, in HTML). Its paper is
     * torn off and what was inside shows: the box it was wrapped as (lid off), or, when it wasn't the
     * same (insideOf), the product's own box with packing paper, the little box from a bag or sack,
     * or a small box out of a big one. A lumpy one is torn open flat; a sack is unrolled.
     */
    // An opened gift's box, its wrapping torn off: on the table (buildOpened) and tossed on the heaps (buildEmptied).
    const hole = (w: number, d: number, y: number) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat('#3b2a20'));
        m.rotation.x = -Math.PI / 2;
        m.position.y = y;
        return m;
    };
    /** An open box (of `color`), lid off and leaning on it; a flat one's lid goes under it. */
    const openBox = (shape: WrapShape, color: Paint, scale: number, at: THREE.Vector3, packing: boolean) => {
        const box = new THREE.Group();
        box.position.copy(at);
        box.scale.setScalar(scale);
        const dims = dimsOf(shape);
        if (shape === 'poster') {
            // A cardboard poster tube on its side: one end's cap is off and lying by it, and the
            // poster's half slid out of that end, rolled up.
            const r = (dims.h / 2) * 0.92, len = dims.w * 0.78, x0 = -0.2;
            const tube = mesh(new THREE.CylinderGeometry(r, r, len, 8), color, 1.05, true);
            tube.rotation.z = Math.PI / 2;
            tube.position.set(x0, r, 0);
            const far = mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.07, 8), '#f4f1ea', 1.06);
            far.rotation.z = Math.PI / 2;
            far.position.set(x0 - len / 2 - 0.02, r, 0);
            const cap = mesh(new THREE.CylinderGeometry(r * 1.08, r * 1.08, 0.08, 8), '#f4f1ea', 1.06);
            cap.position.set(x0 + len / 2 + 0.3, 0.04, 0.34);
            const roll = mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, len * 0.62, 8), '#fbf8f1', 1.05);
            roll.rotation.z = Math.PI / 2;
            roll.position.set(x0 + len / 2 + len * 0.12, r * 0.85, 0.02);
            // The outer end of the sheet, curling off the roll.
            const lip = mesh(new THREE.BoxGeometry(len * 0.62, 0.012, r * 0.55), '#e9e2d2', 0);
            lip.position.set(roll.position.x, r * 0.85 - r * 0.35, r * 0.85);
            lip.rotation.x = 0.9;
            box.add(tube, far, cap, roll, lip);
            return box;
        }
        if (shape === 'round' || shape === 'tube') {
            // A drum (or a can), its lid beside it.
            const r = shape === 'tube' ? 0.32 : dims.w / 2, h = shape === 'tube' ? 1.0 : dims.h * 0.85;
            const body = mesh(new THREE.CylinderGeometry(r, r, h, shape === 'tube' ? 6 : 10), color, 1.05, true);
            body.position.y = h / 2;
            const lid = mesh(shape === 'tube' ? new THREE.CylinderGeometry(0.2, 0.14, 0.32, 6) : new THREE.CylinderGeometry(r * 1.03, r * 1.03, 0.12, 10), color, 1.06);
            lid.rotation.z = Math.PI / 2;
            lid.position.set(r + (shape === 'tube' ? 0.25 : 0.08), shape === 'tube' ? 0.16 : r * 0.9, 0.15);
            const opening = new THREE.Mesh(new THREE.CircleGeometry(r * 0.88, shape === 'tube' ? 6 : 10), mat('#3b2a20'));
            opening.rotation.x = -Math.PI / 2;
            opening.position.y = h + 0.002;
            box.add(body, opening, lid);
            if (packing) box.add(packingPaper(r * 1.4, r * 1.4, h));
            return box;
        }
        const { w, h, d } = isBoxy(shape) ? dims : SHAPE_DIMS.box;
        const body = mesh(new THREE.BoxGeometry(w, h, d), color, 1.05, true);
        body.position.y = h / 2;
        const lid = mesh(new THREE.BoxGeometry(w + 0.04, 0.08, d + 0.04), color, 1.06);
        if (h < 0.4) {
            // A shallow box's lid goes underneath, peeking out.
            lid.position.set(-w * 0.28, 0.04, -d * 0.12);
            lid.rotation.y = 0.18;
            body.position.y += 0.08;
        } else {
            // The lid, off and leaning against the side (a tall box's stands on its edge).
            lid.position.set(-(w / 2 + 0.1), Math.min(0.35, h * 0.45), 0.05);
            lid.rotation.z = 1.15;
        }
        box.add(body, hole(w - 0.1, d - 0.1, body.position.y + h / 2 + 0.002), lid);
        if (packing) box.add(packingPaper(w - 0.1, d - 0.1, body.position.y + h / 2));
        return box;
    };
    /** Crumpled packing paper poking out of a box. */
    const packingPaper = (w: number, d: number, y: number) => {
        const pack = new THREE.Group();
        [[-0.3, -0.2, '#f6f2e8'], [0.25, 0.15, '#e8e0cc'], [0.05, -0.05, '#fbf8f1'], [-0.1, 0.3, '#e8e0cc']].forEach(([x, z, color], i) => {
            const ball = mesh(new THREE.IcosahedronGeometry(0.11 + (i % 2) * 0.03, 0), color as string, 1.05);
            ball.position.set((x as number) * w, y + 0.03, (z as number) * d);
            ball.scale.set(1.2, 0.7, 1);
            pack.add(ball);
        });
        return pack;
    };
    /** What's under the paper: a plain kraft box (as the unwrap shows it). */
    const KRAFT_BOX = '#cf9d63';
    const buildOpened = (g: SceneGift) => {
        const grp = new THREE.Group();
        const { ribbon } = g;
        const paper = paperOf(g);
        const inside = g.inside ?? { shape: g.shape, k: g.k, kind: 'same' as const };
        const ratio = Math.min(1, inside.k / g.k);
        // What lies loose about the gift: settleLitter keeps it on the table, wherever the gift ends up.
        const litter = <T extends THREE.Object3D>(o: T, r: number, tuck = false) => {
            o.userData.litter = { x: o.position.x, z: o.position.z, r, tuck };
            return o;
        };
        // The ribbon, untied: two loose strips on the table beside the gift.
        const looseRibbon = (x: number, z: number) => {
            for (const [dx, rot] of [[0, 0.5], [0.12, -0.7]] as const) {
                const strip = mesh(new THREE.BoxGeometry(0.5, 0.02, 0.09), ribbon, 0);
                strip.position.set(x + dx, 0.012, z);
                strip.rotation.y = rot;
                grp.add(litter(strip, 0.26));
            }
        };
        // Torn scraps of the paper around the base.
        const scraps = (r: number) => {
            for (let i = 0; i < 4; i++) {
                const a = i * 1.7 + 0.4;
                const bit = mesh(new THREE.CircleGeometry(0.1 + (i % 2) * 0.04, 3), paper, 0);
                bit.rotation.set(-Math.PI / 2, 0, a);
                bit.position.set(Math.cos(a) * r, 0.01, Math.sin(a) * r);
                grp.add(litter(bit, 0.14));
            }
        };
        // The paper, torn off and crumpled flat where the gift stood.
        const tornPaper = (r: number) => {
            for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2;
                const flap = mesh(new THREE.ConeGeometry(0.34 * r / 0.6, 0.16, 3), paper, 1.06);
                flap.position.set(Math.cos(a) * r * 0.65, 0.06, Math.sin(a) * r * 0.65);
                flap.rotation.set(Math.PI / 2 - 0.35, 0, a + Math.PI / 2);
                grp.add(litter(flap, 0.3 * r / 0.6, true));
            }
        };
        const PRODUCT = '#f2eee6', KRAFT = '#cf9d63';
        const outerDims = dimsOf(g.shape);
        const reach = Math.max(outerDims.w, outerDims.d) / 2;
        if (inside.kind === 'iou' || g.shape === 'card') {
            // An IOU card: the envelope's open and the card stands up (the real thing comes later).
            grp.add(...envelope(g.paper, ribbon, true));
        } else if (inside.kind === 'nested') {
            // Box-in-a-box: the big box, opened and empty but for paper; the small one beside it, opened too.
            grp.add(openBox(isBoxy(g.shape) ? g.shape : 'box', KRAFT, 1, new THREE.Vector3(-0.15, 0, 0), true));
            scraps(reach * 1.5);
            const small = openBox(inside.shape, KRAFT, Math.max(0.3, ratio), new THREE.Vector3(reach + 0.25, 0, 0.35), false);
            small.rotation.y = 0.4;
            grp.add(litter(small, (Math.max(dimsOf(inside.shape).w, dimsOf(inside.shape).d) / 2) * Math.max(0.3, ratio)));
            looseRibbon(-reach, reach + 0.1);
        } else if (inside.kind === 'product') {
            const at = new THREE.Vector3(0, 0, 0);
            if (g.shape === 'bag' || g.shape === 'sack') {
                // The bag stays: the little box that was in it is out beside it.
                if (g.shape === 'bag') grp.add(...giftBag(paper, ribbon), hole(0.75, 0.4, 0.952));
                else grp.add(...paperSack(g, true));
                at.set(reach + 0.3 * ratio + 0.15, 0, 0.3);
            } else {
                tornPaper(reach);
                looseRibbon(reach * 0.8, reach * 0.9);
            }
            const product = openBox(inside.shape, inside.shape === 'tube' ? KRAFT : PRODUCT, ratio, at, true);
            // Out beside a bag, it's loose on the table too.
            grp.add(at.x ? litter(product, (Math.max(dimsOf(inside.shape).w, dimsOf(inside.shape).d) / 2) * ratio) : product);
        } else if (isBoxy(g.shape) || g.shape === 'round') {
            // The paper's torn off: the plain box it was round, the paper in torn flaps and scraps about it.
            grp.add(openBox(g.shape, KRAFT, 1, new THREE.Vector3(), false));
            tornPaper(reach * 1.75);
            looseRibbon(outerDims.w / 2 + 0.15, outerDims.d / 2);
            scraps(reach * 1.4);
        } else if (g.shape === 'poster') {
            // The paper's torn off the tube (cardboard underneath), and the poster's sliding out.
            grp.add(openBox('poster', KRAFT, 1, new THREE.Vector3(), false));
            looseRibbon(-0.3, 0.45);
            scraps(reach);
        } else if (g.shape === 'tube') {
            grp.add(openBox('tube', KRAFT, 1, new THREE.Vector3(), false));
            tornPaper(0.75);
            looseRibbon(-0.45, 0.35);
            scraps(0.55);
        } else if (g.shape === 'bag') {
            // Still a gift bag; its tissue is pulled out and lies on the table.
            grp.add(...giftBag(paper, ribbon), hole(0.75, 0.4, 0.952));
            ['#ffffff', '#ffe0ea', '#ffffff'].forEach((color, i) => {
                const sheet = mesh(new THREE.BoxGeometry(0.42, 0.03, 0.36), color, 1.08);
                sheet.position.set(0.55 + i * 0.12, 0.02 + i * 0.025, -0.15 + i * 0.16);
                sheet.rotation.set(0.08 * (i - 1), i * 0.6, 0.06 * i);
                grp.add(litter(sheet, 0.25));
            });
        } else if (g.shape === 'sack') {
            grp.add(...paperSack(g, true));
        } else {
            // A lumpy gift has no box: its paper is torn open and crumpled flat where it was.
            tornPaper(0.6);
            const crumple = mesh(new THREE.IcosahedronGeometry(0.2, 0), paper, 1.06);
            crumple.scale.set(1.2, 0.6, 1);
            crumple.position.set(-0.55, 0.12, 0.25);
            grp.add(litter(crumple, 0.24), hole(0.5, 0.5, 0.012));
            looseRibbon(0.45, 0.4);
        }
        grp.add(footprintShadow(g.shape));
        // As big as it was wrapped (a huge gift is capped so it doesn't crowd its holder's seat), but
        // no bigger than fits between its spot and the table's edge (SPOT_IN). Its own x is toward its
        // holder; something long (a long box, a poster) lies along the edge instead, and no longer than
        // leaves its neighbours room.
        const [jx, jy, jz] = g.jitter ?? [1, 1, 1];
        const long = inside.kind !== 'iou' && (g.shape === 'flat' || g.shape === 'longbox' || g.shape === 'poster');
        // A drum's lid leans against its side, toward the edge.
        const out = long ? (outerDims.d / 2) * jz : (outerDims.w / 2 + (g.shape === 'round' ? 0.14 : 0)) * jx;
        const k = Math.min(g.k, 1.15, (SPOT_IN - 0.02) / out, long ? OPENED_LONG / ((outerDims.w / 2) * jx) : Infinity);
        grp.scale.set(k * jx, k * jy, k * jz);
        grp.userData.turn = long ? Math.PI / 2 : 0;
        return grp;
    };
    /** Half the length an opened long gift may lie along the edge. */
    const OPENED_LONG = 0.8;
    /**
     * Moves an opened gift's litter (ribbon, scraps, torn paper, the little box beside it) so none of it
     * lies past the table's edge, for the gift resting at (x, z). Again whenever that changes: the same
     * gift is someone else's after a steal, in front of another seat.
     */
    const settleLitter = (group: THREE.Group, x: number, z: number, hw: number, hd: number) => {
        const key = `${x}|${z}|${group.rotation.y}|${hw}|${hd}`;
        if (group.userData.settled === key) return;
        group.userData.settled = key;
        const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y), sx = group.scale.x, sz = group.scale.z;
        for (const child of group.children) {
            const l = child.userData.litter as { x: number; z: number; r: number; tuck: boolean } | undefined;
            if (!l) continue;
            // From the group's own axes to the room's (turned about y, as three.js turns it), and back.
            const lx = l.x * sx, lz = l.z * sz;
            const to = litterOnTable({ x, z }, { x: lx * c + lz * s, z: -lx * s + lz * c }, l.r * Math.max(sx, sz), hw, hd, l.tuck);
            child.position.x = (to.x * c - to.z * s) / sx;
            child.position.z = (to.x * s + to.z * c) / sz;
        }
        dirty = true;
    };

    /**
     * An opened gift once it's been dealt with, for the heaps at a big party (trash.ts): its own box
     * (or bag, sack, envelope), emptied, its paper torn off but for a strip or two still stuck to it, so
     * each one is that gift's. Nothing in it (what was inside is with its holder).
     */
    const buildEmptied = (g: SceneGift) => {
        const grp = new THREE.Group();
        const paper = paperOf(g);
        const strip = (x: number, y: number, z: number, turn: number) => {
            const f = mesh(new THREE.ConeGeometry(0.24, 0.12, 3), paper, 1.06);
            f.position.set(x, y, z);
            f.rotation.set(Math.PI / 2 - 0.5, 0, turn);
            grp.add(f);
        };
        if (g.shape === 'bag') grp.add(...giftBag(paper, g.ribbon), hole(0.75, 0.4, 0.952));
        else if (g.shape === 'sack') grp.add(...paperSack(g, true));
        else if (g.shape === 'card') grp.add(...envelope(g.paper, g.ribbon, true));
        else if (isBoxy(g.shape) || g.shape === 'round' || g.shape === 'tube' || g.shape === 'poster') {
            grp.add(openBox(g.shape, KRAFT_BOX, 1, new THREE.Vector3(), false));
            const { w, d } = g.shape === 'tube' ? { w: 0.64, d: 0.64 } : isBoxy(g.shape) ? dimsOf(g.shape) : { w: dimsOf(g.shape).w, d: dimsOf(g.shape).d };
            strip(w / 2, 0.12, d / 2 - 0.1, 0.8);
            strip(-w / 2 + 0.1, 0.1, -d / 2, -2.2);
        } else {
            // A lumpy gift had no box: what's left is its paper, crumpled up.
            for (const [x, z, r] of [[0, 0, 0.32], [0.3, 0.15, 0.22], [-0.2, 0.25, 0.18]] as const) {
                const c = mesh(new THREE.IcosahedronGeometry(r, 0), paper, 1.06);
                c.scale.set(1.15, 0.75, 1);
                c.position.set(x, r * 0.7, z);
                grp.add(c);
            }
        }
        grp.scale.setScalar(Math.min(g.k, 1.15));
        grp.traverse(o => { o.raycast = () => undefined; });
        return grp;
    };

    // ---------------------------------------------------------------------------------------------
    // Physics: wrapped gifts are rigid bodies (cannon-es) that rest on, lean on and knock into each other.
    // Mass comes from size, never the gift's real (secret) weight: only shaking tells you that.
    // ---------------------------------------------------------------------------------------------
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0), allowSleep: true });
    world.broadphase = new CANNON.SAPBroadphase(world);
    world.defaultContactMaterial.friction = 0.55;
    world.defaultContactMaterial.restitution = 0.12;
    const GIFT_GROUP = 1, STATIC_GROUP = 4;
    // Gift on gift is a little slipperier than gift on table (0.55): a knocked one travels a bit, one set on another can slide.
    const giftMaterial = new CANNON.Material('gift');
    world.addContactMaterial(new CANNON.ContactMaterial(giftMaterial, giftMaterial, { friction: 0.4, restitution: 0.12 }));
    let tableBodies: CANNON.Body[] = [];
    let floorBody: CANNON.Body | null = null;
    // Sounds: each gift is heard at most every ~90 ms (a jittery contact isn't a drum roll).
    const lastImpactAt = new Map<string, number>();
    const heard = (giftId: string, speed: number, soft: boolean) => {
        const w = wrapped.get(giftId);
        const now = performance.now();
        if (!w || !Number.isFinite(speed) || speed < 0.8 || now - (lastImpactAt.get(giftId) ?? 0) < 90) return;
        lastImpactAt.set(giftId, now);
        // A sound that fails (the audio not ready, say) mustn't stop the physics step it's heard in.
        try { handlers.onImpact?.({ giftId, shape: w.shape, k: w.k, speed, soft }); } catch (e) { console.warn('impact sound', e); }
    };
    const buildTableBodies = (hw: number, hd: number) => {
        for (const b of tableBodies) world.removeBody(b);
        // The top as one flat box (flat box contacts settle cleanly).
        const top = new CANNON.Body({ mass: 0, collisionFilterGroup: STATIC_GROUP });
        top.addShape(new CANNON.Box(new CANNON.Vec3(hw, 0.45, hd)), new CANNON.Vec3(0, -0.45, 0));
        const floor = new CANNON.Body({ mass: 0, collisionFilterGroup: STATIC_GROUP });
        floor.addShape(new CANNON.Plane());
        floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        floor.position.set(0, FLOOR, 0);
        tableBodies = [top, floor];
        floorBody = floor;
        for (const b of tableBodies) world.addBody(b);
    };

    /** Collision shape (half extents, size 1) and full height of each kind of wrapped gift (see wrapDims). */
    const BODY = Object.fromEntries(WRAP_SHAPES.map(sh => [sh, { half: SHAPE_DIMS[sh].half, h: SHAPE_DIMS[sh].bodyH }])) as Record<WrapShape, { half: [number, number, number]; h: number }>;

    type Wrapped = {
        kind: 'wrapped';
        /** Soft (a lumpy gift, a paper sack): it can tip and flop (a lump stays over, a sack rocks back up; not snapped up). */
        soft: boolean;
        outer: THREE.Group;
        inner: THREE.Group;
        body: CANNON.Body;
        shadow: THREE.Mesh;
        shape: WrapShape;
        k: number;
        /** Its collider's half extents and full height, in world units (its size and its own stretch). */
        half: [number, number, number];
        hk: number;
        key: string;
        home: THREE.Vector3;
        rotY: number;
    };
    type Opened = FlyingGift & {
        kind: 'opened';
        target: THREE.Vector3;
        key: string;
    };
    const wrapped = new Map<string, Wrapped>();
    const opened = new Map<string, Opened>();
    /**
     * A player: a soft capsule body and a round head, in their colour. `group` stands at the seat (with
     * the gold ring and the shadow, which stay on the floor); `facing` turns to the table; `rig` hops,
     * squashes and leans about the feet; `neck` turns and tilts the head.
     */
    type Pawn = {
        group: THREE.Group; facing: THREE.Group; rig: THREE.Group; neck: THREE.Group; eyes: THREE.Group[];
        /** Blinking: when the next blink starts, and when the current one started. */
        blinkAt: number; blinkT0: number;
        /** Glancing at whoever's up: the head's turn now, and where it's heading. */
        gaze: number; gazeTo: number;
        /** Still settling (an emote, a blink or a glance just ended): set the rest pose once more. */
        live: boolean;
        ring: THREE.Mesh; shadow: THREE.Mesh; key: string; yaw: number; active: boolean;
        /** The cursor they last turned their eyes to while walking after it (a key: only a new spot re-aims). */
        eyesOn?: string;
        /** The gift under that cursor, if any. */
        eyesGift?: string;
        /** Their figure's look (figureLook.ts). */
        figure: FigureLook;
        emote: { kind: EmoteKind; t0: number; toward?: string } | null;
        /** Up next, once this one's done (robbed, and then it's your turn). */
        queued: EmoteKind | null;
        /** Eyeing a gift (gaze.ts): how far to turn, nod and lean this frame. */
        look?: Look | null;
        /** Their seat (where they stand, unless they're off walking or stealing). */
        home: THREE.Vector3;
        /** Away from their seat after their cursor (walk.ts), or on their way back to it. */
        walk: Walk | null;
        /** How fast they're going (over walking pace: more than 1 is a run): the walk's sway. */
        stride?: number;
        /** Which footfall last kicked up dust (running). */
        dustStep?: number;
        /** How far they've stepped in toward the table, out of the way of someone going past behind them. */
        aside?: number;
    };
    const pawns = new Map<string, Pawn>();
    const looks = new Map<string, Gaze>();
    let faces = true;
    let first = true;
    let framing: SceneModel['framing'] = 'table';
    let outlined = new Set<string>();
    let selectedId: string | null = null;
    let highlighted: string[] = [];
    /** Outlined: the selected gift, and any lit up as ones you can pick. */
    const outline = () => {
        const lit = new Set(highlighted);
        if (selectedId) lit.add(selectedId);
        for (const id of outlined) if (!lit.has(id)) { const g = objectOf(id); if (g) setOutline(g, false); }
        for (const id of lit) { const g = objectOf(id); if (g) setOutline(g, true); }
        outlined = lit;
    };

    const tagHits = (group: THREE.Object3D, giftId: string) => group.traverse(o => { if (!o.userData.giftId) o.userData.giftId = giftId; });
    // Selected: a thick gold outline (thin lines vanish on a phone).
    const setOutline = (group: THREE.Object3D, selected: boolean) => {
        group.traverse(c => {
            if (!c.userData.outline) return;
            (c as THREE.Mesh).material = selected ? selectedMat : outlineMat;
            (c.userData.fit as (scale: number) => void)(selected ? c.userData.baseScale + 0.1 : c.userData.baseScale);
        });
        dirty = true;
    };
    const objectOf = (id: string) => wrapped.get(id)?.outer ?? opened.get(id)?.group;

    const addWrapped = (g: SceneGift, drop: boolean) => {
        const spec = BODY[g.shape];
        const k = g.k;
        const [jx, jy, jz] = g.jitter ?? [1, 1, 1];
        const half: [number, number, number] = [spec.half[0] * k * jx, spec.half[1] * k * jy, spec.half[2] * k * jz];
        const hk = spec.h * k * jy;
        const inner = buildWrapped(g);
        inner.scale.set(k * jx, k * jy, k * jz);
        inner.position.y = -hk / 2;
        const outer = new THREE.Group();
        outer.add(inner);
        tagHits(outer, g.id);
        scene.add(outer);
        const soft = SOFT_SHAPES.has(g.shape);
        const body = new CANNON.Body({
            mass: Math.max(0.3, half[0] * half[1] * half[2] * 8),
            collisionFilterGroup: GIFT_GROUP,
            collisionFilterMask: GIFT_GROUP | STATIC_GROUP,
            material: giftMaterial,
            linearDamping: 0.08,
            // A lump is squishy: it barely rolls, so it settles where it flops instead of rocking back flat.
            angularDamping: g.shape === 'lumpy' ? 0.9 : soft ? 0.45 : 0.18,
            sleepSpeedLimit: 0.3,
            sleepTimeLimit: 0.35,
        });
        if (g.shape === 'lumpy') {
            // A lump is round: as a box, tipped, it stood on the box's corner with the lump floating off
            // the table. One ball (a little more than its height): round every way, so nothing rolls it
            // back up, and knocked over it lies where it flops (its heavy damping keeps it from rolling off).
            body.addShape(new CANNON.Sphere(half[1] + 0.25 * (Math.max(half[0], half[2]) - half[1])));
        } else body.addShape(new CANNON.Box(new CANNON.Vec3(...half)));
        // (Not a rest on the rug, off the table: it goes back on the pile.)
        const kept = restPoses.get(g.id);
        const rest = kept && kept.p[1] >= TABLE_TOP - 0.05 ? kept : undefined;
        if (rest) {
            // Where it came to rest on everyone's table (someone moved it before you arrived).
            body.position.set(...rest.p);
            body.quaternion.set(...rest.q);
            if (!soft) upright(body.quaternion);
        } else {
            body.position.set(g.x, g.y + hk / 2 + 0.02 + (drop ? 2.2 : 0), g.z);
            body.quaternion.setFromEuler(0, g.rotY, 0);
        }
        // Gifts stay upright on the table: they can spin and slide, but never tip onto a side. A soft
        // one can tip and flop: a lump lies where it lands, a sack rocks back up by itself (see the preStep below).
        if (!soft) body.angularFactor.set(0, 1, 0);
        world.addBody(body);
        if (rest) body.sleep();
        bodyIds.set(body, g.id);
        // Whatever a gift you're moving knocks into is yours to move too (until it settles).
        body.addEventListener('collide', (e: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
            const other = bodyIds.get(e.body);
            // Heard once per pair of gifts (each gift gets this event), and against the table or rug.
            if (!other || g.id < other) heard(g.id, Math.abs(e.contact.getImpactVelocityAlongNormal()), e.body === floorBody);
            if (!other || mine.has(other) || remoteOwned.has(other)) return;
            if (mine.has(g.id)) mine.add(other);
            else {
                // Bumped by a gift someone else is moving: it's their screen's to move, so it holds
                // still here until they say where it went (if their gift didn't move it, it stays).
                const r = remoteOwned.get(g.id);
                if (r) holdForRemote(other, r.playerId);
            }
        });
        lastTouch = performance.now();
        const shadow = footprintShadow(g.shape);
        scene.add(shadow);
        const w: Wrapped = { kind: 'wrapped', soft, outer, inner, body, shadow, shape: g.shape, k, half, hk, key: wrappedKey(g), home: new THREE.Vector3(g.x, g.y, g.z), rotY: g.rotY };
        wrapped.set(g.id, w);
        syncWrapped(w);
        return w;
    };
    const removeWrapped = (id: string) => {
        const w = wrapped.get(id);
        if (!w) return null;
        if (grab?.giftId === id) releaseGrab();
        mine.delete(id);
        remoteOwned.delete(id);
        bodyIds.delete(w.body);
        world.removeBody(w.body);
        drop(w.outer, w.shadow);
        wrapped.delete(id);
        return w;
    };
    const wrappedKey = (g: SceneGift) => `${g.shape}|${g.k.toFixed(3)}|${g.paper}|${g.pattern?.kind ?? ''}${g.pattern?.fg ?? ''}|${g.ribbon}|${g.jitter?.join() ?? ''}|${g.sack?.closure ?? ''}${g.sack?.mark ?? ''}`;
    const shadowTurn = new THREE.Euler();
    const syncWrapped = (w: Wrapped) => {
        w.outer.position.set(w.body.position.x, w.body.position.y, w.body.position.z);
        w.outer.quaternion.set(w.body.quaternion.x, w.body.quaternion.y, w.body.quaternion.z, w.body.quaternion.w);
        // A soft shadow on whatever's below: fainter and smaller the higher it's held.
        const ground = Math.abs(w.body.position.x) < tableHW && Math.abs(w.body.position.z) < tableHD ? TABLE_TOP : FLOOR;
        const height = Math.max(0, w.body.position.y - ground - w.hk / 2);
        w.shadow.position.set(w.body.position.x, ground + 0.012, w.body.position.z);
        const fade = 1 / (1 + height * 0.8);
        const f = FOOTPRINT(w.shape), grow = 1.4 * w.k * (0.6 + 0.4 * fade);
        w.shadow.scale.set(f.w * grow, f.d * grow, 1);
        // Turned with the gift (only its spin about the vertical matters for a shadow).
        shadowTurn.setFromQuaternion(w.outer.quaternion, 'YXZ');
        w.shadow.rotation.set(-Math.PI / 2, 0, shadowTurn.y, 'XYZ');
        w.shadow.visible = fade > 0.15;
    };

    let held: Array<[string, EmoteKind, string | undefined]> | null = null;
    /** Steals being acted out, by thief: where they set off from, where they're going, and the loot. */
    type Theft = {
        giftId: string; victimId: string; t0: number; seat: THREE.Vector3; reach: THREE.Vector3; giftFrom: THREE.Vector3; reacted: boolean;
        /** When they grabbed it (it flies to their hands from where it was, in case they reached from a way off). */
        grabbedAt?: number;
        /** Going by their cursor (else to beside the one robbed): settled as they set off. */
        byCursor: boolean;
        /** Already off walking round the table when they stole (walk.ts): how far round from their seat they set off. */
        fromTurn: number;
        /** Where they're heading now (reach follows it, eased). */
        goal: THREE.Vector3;
        /** How far round the table from their seat: to the goal, and where the reach has got to (signed; the way they set off). */
        goalTurn: number; turn: number;
        /** How far from the middle the reach is (beside the one robbed; by their cursor, it follows the table's edge). */
        r: number;
        /** The last frame's time. */
        at: number;
        /** How this one goes, and its own seeded randomness (dust, smoke: the same each time it's played). */
        flair: StealFlair; rnd: () => number;
        /** When it last smoked. */
        smokeAt: number;
        /** A hot gift's glow, round it while it's carried. */
        glow: THREE.Mesh | null;
    };
    /** Takes a theft's extras (a hot gift's glow) off the table. */
    const theftGone = (th: Theft) => {
        for (const m of [th.glow]) {
            if (!m) continue;
            m.removeFromParent();
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
        }
        th.glow = null;
    };
    const fx = makeStealFx(scene);
    /** Who reacts how to a steal (stealFlair.ts's names, as emotes). */
    const REACT: Record<StealFlair['reaction'], EmoteKind> = { topple: 'robbed', faint: 'faint', fist: 'fist', chase: 'chase', knees: 'knees', cling: 'cling' };
    const CROWD: Record<StealFlair['crowd'], EmoteKind> = { gasp: 'gasp', popcorn: 'popcorn', photo: 'photo', slowclap: 'slowclap' };
    /** The one robbed and everyone else, as the thief grabs it. */
    const reactToSteal = (thiefId: string, victimId: string, flair: StealFlair) => {
        startEmote(victimId, REACT[flair.reaction], thiefId);
        shock(victimId);
        let i = 0;
        for (const id of pawns.keys()) {
            if (id === thiefId || id === victimId) continue;
            // A crowd, not a chorus line: each does their own thing (the steal's crowd thing first), in their own time.
            const kind = CROWD[crowdMix(flair.crowd, i)];
            const go = () => {
                const p = pawns.get(id);
                if (!p) return;
                startEmote(id, kind, thiefId);
                if (!reducedMotion && (kind === 'popcorn' || kind === 'photo')) fx.prop(kind === 'photo' ? 'phone' : 'popcorn', p.rig, figureTop(p.figure), performance.now(), EMOTES[kind].ms);
            };
            const late = reducedMotion ? 0 : CROWD_DELAY[i % CROWD_DELAY.length] + Math.floor(i / CROWD_DELAY.length) * 70;
            if (late) window.setTimeout(go, late);
            else go();
            i++;
        }
    };
    /** How far out from the table's edge the seats are (layout.ts's SEAT_OUT). */
    const SEAT_OUT = 0.85;
    /** How quickly a thief's reach catches up with their cursor (ms). */
    const REACH_EASE_MS = 140;
    /**
     * Where a thief stops to grab if they go by their cursor: at the seats' distance from the table's
     * edge, level with the cursor. Null if it isn't live (or is at the very middle of the table).
     */
    const reachByCursor = (thiefId: string) => {
        const c = handlers.cursorOf?.(thiefId);
        return c ? cursorReach({ x: c[0], z: c[2] }, tableHW, tableHD, SEAT_OUT) : null;
    };
    /** The spot at the seats' distance from the table's edge, in the direction `a`. */
    const cursorXZ = (a: number): [number, number] => {
        const at = cursorReach({ x: Math.cos(a), z: Math.sin(a) }, tableHW, tableHD, SEAT_OUT)!;
        return [at.x, at.z];
    };
    /** Sets the reach from how far round and how far out it has got to. */
    const placeReach = (th: Theft) => {
        const a = Math.atan2(th.seat.z, th.seat.x) + th.turn;
        // By their cursor, it keeps the seats' distance from the edge all the way round (so it stays on the rug).
        const r = th.byCursor ? Math.hypot(...cursorXZ(a)) : th.r;
        th.reach.set(Math.cos(a) * r, th.seat.y, Math.sin(a) * r);
    };
    /**
     * On the way there, the reach goes where their cursor goes (if that's what they set off by; once it
     * goes quiet, where it last was), or stays beside the one robbed. It eases over, and keeps to the way
     * round they set off, so the thief never jumps.
     */
    const steerTheft = (thiefId: string, th: Theft, step: number, t: number) => {
        const victim = pawns.get(th.victimId)?.group.position;
        const to = th.byCursor ? reachByCursor(thiefId) : victim ? besideVictim({ x: th.seat.x, z: th.seat.z }, { x: victim.x, z: victim.z }, step) : null;
        if (to) th.goal.set(to.x, th.seat.y, to.z);
        th.goalTurn = turnBetween(th.seat, th.goal, th.goalTurn);
        const k = easeStep(t - th.at, REACH_EASE_MS);
        th.turn += (th.goalTurn - th.turn) * k;
        th.r += (Math.hypot(th.goal.x, th.goal.z) - th.r) * k;
        placeReach(th);
    };
    const thefts = new Map<string, Theft>();
    /** Facing the nearest stretch of table from (x, z): along the sides, straight across; at the ends, inward. */
    const tableYaw = (x: number, z: number) => Math.atan2(Math.max(-tableHW + 1, Math.min(tableHW - 1, x)) - x, 0 - z);
    /** Whoever's up, and whoever walks after their cursor (SceneModel's walker). */
    let upId: string | null = null;
    let walker: string | null = null;
    let holdStill: string | null = null;
    /** Everyone glances at whoever's up (who looks at the pile), wherever they've walked to; a turn changing turns heads. */
    const glanceAtUp = () => {
        const up = upId ? pawns.get(upId)?.group.position : undefined;
        for (const [id, p] of pawns) {
            if (p.walk) continue; // the walker looks where they're going
            let to = 0;
            if (up && id !== upId) {
                to = turnTo(p.yaw, Math.atan2(up.x - p.home.x, up.z - p.home.z));
                to = Math.max(-0.9, Math.min(0.9, to));
            }
            if (Math.abs(to - p.gazeTo) > 0.002) { p.gazeTo = to; p.live = true; dirty = true; }
        }
    };
    /** How far out from the table's edge a walker keeps (as a thief does). */
    const walkClear = (p: Pawn) => 0.55 * p.group.scale.x;
    /** Reactions (not fidgets, thinking or your turn's hop) stop a walker where they are. */
    const STILL_FOR = (kind: EmoteKind) => !FIDGETS.includes(kind) && kind !== 'think' && kind !== 'turn';
    /**
     * Whoever's up walks after their cursor (round the table, never across it), and anyone who was walking
     * when their turn ended heads back to their seat. True while anyone's on the move.
     */
    let lastWalkT = 0;
    const walkPawns = (t: number) => {
        const dt = Math.min(100, Math.max(0, t - (lastWalkT || t)));
        lastWalkT = t;
        let any = false;
        for (const [id, p] of pawns) {
            if (thefts.has(id)) continue;
            if (id === holdStill || (id === walker && p.emote && STILL_FOR(p.emote.kind))) {
                // Reacting to something: they stop where they are, in a step or two (and go on after it).
                if (p.walk) p.walk = { ...p.walk, goal: p.walk.turn, v: p.walk.v * (1 - easeStep(dt, 60)) };
            } else if (id === walker) {
                const c = handlers.cursorOf?.(id);
                const reach = c ? cursorReach({ x: c[0], z: c[2] }, tableHW, tableHD, SEAT_OUT) : null;
                // Eyes on it as they go: the gift under their cursor, or else the spot itself (on every
                // screen, your own figure too; others' pointing already turns their heads, this keeps it on).
                // Held for as long as they're up and walking after it (a pointer that's gone still included).
                if (c) {
                    const key = `${c[0].toFixed(2)},${c[2].toFixed(2)}`;
                    if (key !== p.eyesOn) {
                        p.eyesOn = key;
                        const gifts = [...wrapped].map(([gid, w]): [string, number, number] => [gid, w.body.position.x, w.body.position.z])
                            .concat([...opened].filter(([, o]) => o.group.visible).map(([gid, o]) => [gid, o.group.position.x, o.group.position.z]));
                        p.eyesGift = giftNear([c[0], c[1], c[2]], gifts);
                    }
                    let g = looks.get(id);
                    if (!g) looks.set(id, (g = new Gaze()));
                    g.set({ p: [c[0], c[1], c[2]], giftId: p.eyesGift, loose: false, holdMs: 400 }, t);
                }
                // Once it goes quiet (or sits over the middle), they stay where they got to.
                if (reach) {
                    const w = p.walk ?? { turn: 0, v: 0, goal: 0 };
                    // The shorter way round from where they stand now (not wound on from the last goal).
                    const goal = turnBetween(p.home, reach, w.turn);
                    // Near enough their own seat: they stay put (no shuffling about for a cursor just in front of them).
                    p.walk = { ...w, goal: Math.abs(goal) < 0.12 ? 0 : goal };
                }
            } else if (p.walk) p.walk.goal = 0;
            if (!p.walk) continue;
            const was = p.group.position.clone();
            // How far along the rug a step round (one radian) goes here: further along the long sides and
            // round the far ends than near the middle of a side. Speed is along the path, so it stays even.
            const r = pathStretch(p.home, p.walk.turn, tableHW, tableHD, walkClear(p));
            p.walk = stepWalk(p.walk, dt, r, id !== walker);
            // Round anyone sitting in the way, a little wider (they step in, too: see below).
            const base = walkAt(p.home, p.walk.turn, tableHW, tableHD, walkClear(p));
            let wide = 0;
            for (const [oid, o] of pawns) {
                if (o === p || o.walk || thefts.has(oid)) continue;
                wide = Math.max(wide, makeRoom(Math.hypot(base.x - o.home.x, base.z - o.home.z), ROOM_REACH * o.group.scale.x));
            }
            const at = walkAt(p.home, p.walk.turn, tableHW, tableHD, walkClear(p), wide * SWING_WIDE * p.group.scale.x);
            p.group.position.set(at.x, FLOOR, at.z);
            const pace = Math.abs(p.walk.v) * r / WALK_SPEED;
            // Facing the way they're going, turning back to the table as they stop.
            const dx = at.x - was.x, dz = at.z - was.z;
            const face = pace > 0.15 && Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : tableYaw(at.x, at.z);
            const turning = Math.abs(turnTo(p.yaw, face)) > 0.002;
            p.yaw += turnTo(p.yaw, face) * easeStep(dt, 140);
            p.gazeTo = 0;
            p.stride = pace;
            const moved = Math.abs(dx) + Math.abs(dz) > 1e-5;
            if (moved || turning) p.live = true;
            // Flat out only (not a walk, nor the speed-up into a run): a little white cloud kicked up behind them at each footfall.
            if (pace >= DUST_PACE && moved) {
                const step = footfall(pace, t);
                if (step !== p.dustStep) {
                    p.dustStep = step;
                    const len = Math.hypot(dx, dz);
                    fx.puff('dust', new THREE.Vector3(at.x - (dx / len) * 0.25, FLOOR + 0.08, at.z - (dz / len) * 0.25), Math.random, t);
                    canvas.dataset.dust = String(Number(canvas.dataset.dust ?? 0) + 1); // (tests count them)
                }
            }
            if (walkDone(p.walk)) {
                p.walk = null;
                p.stride = 0;
                p.live = true;
                p.group.position.copy(p.home);
                p.yaw = tableYaw(p.home.x, p.home.z);
            }
            if (moved || turning || !p.walk) any = true;
        }
        // Anyone sitting near someone going past (walking, or off on a steal) steps in toward the table, out
        // of their way, and back once they've gone by.
        const movers: THREE.Vector3[] = [];
        for (const [id, p] of pawns) if (p.walk || thefts.has(id)) movers.push(p.group.position);
        for (const [id, p] of pawns) {
            if (p.walk || thefts.has(id)) { p.aside = 0; continue; }
            let k = 0;
            for (const m of movers) k = Math.max(k, makeRoom(Math.hypot(m.x - p.home.x, m.z - p.home.z), ROOM_REACH * p.group.scale.x));
            const goal = k * STEP_ASIDE * p.group.scale.x;
            const was = p.aside ?? 0;
            if (!goal && !was) continue;
            let aside = was + (goal - was) * easeStep(dt, 110);
            if (!goal && aside < 0.002) aside = 0;
            p.aside = aside;
            const [ix, iz] = inwardOf(p.home);
            p.group.position.set(p.home.x + ix * aside, FLOOR, p.home.z + iz * aside);
            any = true;
        }
        if (any) {
            glanceAtUp();
            viewChanged = true; // name tags follow
            dirty = true;
        }
        return any;
    };
    /** How near someone going past has to come before a seated figure makes room (times their size). */
    const ROOM_REACH = 1.5;
    /** Straight in toward the table from a spot round it (a unit step: across a side, or in from a corner). */
    const inwardOf = (h: THREE.Vector3): [number, number] => {
        const nx = Math.max(0, Math.abs(h.x) - tableHW) * Math.sign(h.x), nz = Math.max(0, Math.abs(h.z) - tableHD) * Math.sign(h.z);
        const n = Math.hypot(nx, nz);
        if (n > 1e-6) return [-nx / n, -nz / n];
        const r = Math.hypot(h.x, h.z) || 1;
        return [-h.x / r, -h.z / r];
    };
    const startEmote = (playerId: string, kind: EmoteKind, toward?: string) => {
        const p = pawns.get(playerId);
        if (!p) return;
        if (held) {
            if (!FIDGETS.includes(kind) && kind !== 'think') held.push([playerId, kind, toward]);
            return;
        }
        // A reaction cuts in on your turn's hop; the hop comes after it.
        if (p.emote?.kind === 'turn' && kind !== 'turn') p.queued = 'turn';
        p.emote = { kind, t0: performance.now(), toward };
        // The reactions to what happened (not idle fidgets), newest last, for tests to read.
        if (!FIDGETS.includes(kind) && kind !== 'think') {
            reactions = [...reactions, `${playerId}:${kind}`].slice(-12);
            canvas.dataset.reactions = reactions.join(' ');
        }
        dirty = true;
    };
    let reactions: string[] = [];
    /** Shortest turn from angle a to b. */
    const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
    /** The reactions that take steps toward whoever they look at (a chase, dragged along clinging on). */
    const STEPS_TOWARD: ReadonlySet<EmoteKind> = new Set(['chase', 'cling']);
    const applyPose = (p: Pawn, pose: Pose, toward?: string, stepsToward = false) => {
        let yaw = p.yaw + pose.spin;
        const other = toward ? pawns.get(toward) : undefined;
        if (other && pose.look) {
            let d = other.group.position.clone().sub(p.group.position);
            if (stepsToward) {
                // Off after them round the table, not straight at them over it: facing along the edge,
                // the shorter way round to them (anyone close by: straight at them, there's no table between).
                const h = headingRound(p.home, other.group.position, tableHW, tableHD, walkClear(p));
                if (h) d = new THREE.Vector3(h.x, 0, h.z);
            }
            yaw += turnTo(p.yaw, Math.atan2(d.x, d.z)) * pose.look;
        }
        p.facing.rotation.y = yaw;
        p.rig.position.y = pose.y;
        p.rig.position.z = pose.step;
        const w = 1 / Math.sqrt(pose.squash);
        p.rig.scale.set(w, pose.squash, w);
        // Eyeing a gift wins over the usual glance (gaze.ts eases it away during a reaction).
        const l = p.look;
        const lw = l?.weight ?? 0;
        const turn = pose.headTurn + p.gaze * 0.6;
        p.rig.rotation.set(pose.lean + (l ? l.lean * lw : 0), 0, pose.tilt + (l ? l.tilt * lw : 0));
        p.neck.rotation.set(pose.nod + (l ? l.pitch * lw : 0), turn + (l ? (l.yaw - turn) * lw : 0), pose.headTilt);
        placeEyes(p, p.gaze * 0.25 + (l ? (l.yaw * 0.2 - p.gaze * 0.25) * lw : 0), pose.eyes * blinkOf(p, performance.now()));
        // Up in the air, the shadow shrinks.
        p.shadow.scale.setScalar(0.6 / (1 + pose.y * 0.6));
    };
    const BLINK_MS = 150;
    /** How open the eyes are for blinking: 1, closing to 0 and opening again over a blink. */
    const blinkOf = (p: Pawn, t: number) => {
        const u = (t - p.blinkT0) / BLINK_MS;
        return u >= 0 && u < 1 ? 1 - Math.sin(Math.PI * u) : 1;
    };
    /** Moves everyone who's acting something out, blinking or glancing; true while anyone is. */
    let lastPawnT = 0;
    const lookAt = (target: LookTarget): Vec3 | null => {
        const w = target.giftId ? wrapped.get(target.giftId) : undefined;
        if (w) return [w.body.position.x, w.body.position.y, w.body.position.z];
        const o = target.giftId ? opened.get(target.giftId) : undefined;
        if (o?.group.visible) return [o.group.position.x, o.group.position.y + 0.3, o.group.position.z];
        return target.p ?? null;
    };
    const animatePawns = (t: number) => {
        let any = false;
        const dt = Math.min(0.1, Math.max(0, (t - (lastPawnT || t)) / 1000));
        lastPawnT = t;
        for (const [id, p] of pawns) {
            // A thief on the move is posed by the theft (below).
            if (thefts.has(id)) { any = true; continue; }
            const g = looks.get(id);
            const was = !!p.look;
            const reacting = !!p.emote && !FIDGETS.includes(p.emote.kind) && p.emote.kind !== 'think';
            p.look = g?.step(t, dt, { x: p.group.position.x, z: p.group.position.z, yaw: p.yaw, scale: p.group.scale.x, floor: FLOOR }, lookAt, reducedMotion, reacting) ?? null;
            // Everyone blinks on their own clock, now and then twice in a row.
            if (t >= p.blinkAt) {
                p.blinkT0 = t;
                p.blinkAt = t + (Math.random() < 0.2 ? 260 : 2200 + Math.random() * 3800);
            }
            const blinking = t - p.blinkT0 < BLINK_MS;
            const glancing = Math.abs(p.gazeTo - p.gaze) > 0.002;
            if (glancing) p.gaze = reducedMotion ? p.gazeTo : p.gaze + (p.gazeTo - p.gaze) * 0.18;
            if (p.emote && (t - p.emote.t0) / EMOTES[p.emote.kind].ms >= 1) {
                p.emote = null;
                if (p.queued) {
                    p.emote = { kind: p.queued, t0: t };
                    p.queued = null;
                }
            }
            if (p.emote) applyPose(p, poseAt(p.emote.kind, Math.max(0, (t - p.emote.t0) / EMOTES[p.emote.kind].ms), reducedMotion), p.emote.toward, STEPS_TOWARD.has(p.emote.kind));
            else if (p.walk) applyPose(p, walkPose(p.stride ?? 0, t));
            else if (blinking || glancing || p.live || p.look || was) applyPose(p, REST);
            p.live = !!p.emote || blinking || glancing || !!p.look;
            if (p.live) any = true;
        }
        return any;
    };
    // Now and then somebody fidgets (looks around, blinks, stretches); whoever's up thinks it over.
    let nextFidget = performance.now() + 2500;
    const fidget = (t: number) => {
        if (t < nextFidget || reducedMotion || document.hidden) return;
        nextFidget = t + 1800 + Math.random() * 3200;
        const idle = [...pawns.entries()].filter(([id, p]) => !p.emote && !looks.get(id)?.busy);
        if (!idle.length) return;
        const [id, p] = idle[Math.floor(Math.random() * idle.length)];
        startEmote(id, p.active && Math.random() < 0.5 ? 'think' : FIDGETS[Math.floor(Math.random() * FIDGETS.length)]);
    };

    // The heaps: each opened gift's emptied box (buildEmptied), tossed over from its holder's seat
    // and eased to where its heap puts it.
    type Trash = { group: THREE.Group; key: string; from: THREE.Vector3; to: THREE.Vector3; rot: THREE.Euler; t0: number; arc: number };
    const trash = new Map<string, Trash>();
    let trashMoving = false;
    const TRASH_MS = 700;
    const trashP = new THREE.Vector3();
    const setTrash = (items: NonNullable<SceneModel['trash']>, gifts: Map<string, SceneGift>, now: number, animate: boolean) => {
        const seen = new Set<string>();
        items.forEach((b, n) => {
            const g = gifts.get(b.giftId);
            if (!g) return;
            seen.add(b.giftId);
            const key = `${g.paper}|${g.pattern?.kind ?? ''}|${g.ribbon}|${g.shape}|${g.k}|${b.scale}`;
            const to = new THREE.Vector3(b.x, b.y, b.z);
            let was = trash.get(b.giftId);
            if (was && was.key !== key) { drop(was.group); was = undefined; }
            if (was && was.to.equals(to)) return;
            const from = was ? was.group.position.clone()
                : animate && !reducedMotion && b.fromX !== undefined ? new THREE.Vector3(b.fromX, FLOOR + 1.4, b.fromZ) : to.clone();
            let group = was?.group;
            if (!group) {
                group = new THREE.Group();
                const box = buildEmptied(g);
                box.scale.multiplyScalar(b.scale);
                group.add(box);
                group.position.copy(from);
                scene.add(group);
            }
            trash.set(b.giftId, { group, key, from, to, rot: new THREE.Euler(b.tiltX, b.rotY, b.tiltZ), t0: now + (was ? 0 : (n % 6) * 70), arc: was ? 0.2 : 1.8 });
        });
        for (const [id, t] of [...trash]) if (!seen.has(id)) { drop(t.group); trash.delete(id); }
        trashMoving = true;
    };
    /** Places the boxes (some on their way, tumbling); true while any is still moving. */
    const drawTrash = (t: number) => {
        let moving = false;
        for (const b of trash.values()) {
            const p = Math.max(0, Math.min(1, (t - b.t0) / TRASH_MS));
            if (p < 1) moving = true;
            const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
            trashP.lerpVectors(b.from, b.to, e);
            trashP.y += Math.sin(Math.PI * p) * b.arc;
            b.group.position.copy(trashP);
            b.group.rotation.set(b.rot.x + (1 - e) * 3.5, b.rot.y + (1 - e) * 2, b.rot.z);
        }
        canvas.dataset.trash = String(trash.size);
        return moving;
    };

    // Straining (a heavy gift, shaken): sweat drops flicking off both sides of the head and comic
    // strain marks by it, over their hat, turned to face you; for a moment, then gone.
    type Strain = { group: THREE.Group; drops: THREE.Group[]; marks: THREE.Mesh[]; t0: number; pawn: Pawn };
    const strains = new Map<string, Strain>();
    const STRAIN_MS = 1700;
    const strainQ = new THREE.Quaternion();
    const strain = (playerId: string) => {
        const p = pawns.get(playerId);
        if (!p) return;
        const was = strains.get(playerId);
        if (was) drop(was.group);
        const group = new THREE.Group();
        group.position.y = figureTop(p.figure) - 0.25;
        group.scale.setScalar(1.6);
        const drops = [0, 1, 2, 3].map(() => {
            const d = new THREE.Group();
            d.add(mesh(new THREE.SphereGeometry(0.075, 8, 6), '#8fd3ff', 1.14));
            const tip = mesh(new THREE.ConeGeometry(0.073, 0.13, 8), '#8fd3ff', 1.14);
            tip.position.y = 0.09;
            d.add(tip);
            group.add(d);
            return d;
        });
        // Three short lines fanned out from the head (a comic's "nngh"), on the other side from where you look.
        const marks = [0, 1, 2].map(i => {
            const m = mesh(new THREE.BoxGeometry(0.045, 0.22, 0.045), '#2b2118', 0);
            const a = 0.25 + i * 0.4;
            m.position.set(Math.cos(a) * 0.62, 0.1 + Math.sin(a) * 0.5, 0);
            m.rotation.z = a - Math.PI / 2;
            group.add(m);
            return m;
        });
        group.traverse(o => { o.raycast = () => undefined; });
        p.group.add(group);
        strains.set(playerId, { group, drops, marks, t0: performance.now(), pawn: p });
    };
    // Shocked (the one robbed, as the thief grabs it): a "!" pops up over them, for a moment.
    const shocks = new Map<string, Shock & { t0: number; tears: Tears | null; pawn: Pawn }>();
    const headAt = new THREE.Vector3();
    const SHOCK_MS = 1600;
    const shock = (playerId: string) => {
        const p = pawns.get(playerId);
        if (!p || reducedMotion) return;
        const was = shocks.get(playerId);
        was?.group.removeFromParent();
        if (was?.tears) tearsGone(was.tears);
        const s = buildShock(kit.assets, figureTop(p.figure));
        p.group.add(s.group);
        // And tears, on their face (the eyes' group).
        const face = p.eyes[0]?.parent;
        shocks.set(playerId, { ...s, t0: performance.now(), tears: face ? buildTears(kit.assets, face) : null, pawn: p });
    };
    const drawShocks = (t: number) => {
        for (const [id, s] of shocks) {
            const k = (t - s.t0) / SHOCK_MS;
            if (k >= 1 || !s.group.parent) { s.group.removeFromParent(); if (s.tears) tearsGone(s.tears); shocks.delete(id); continue; }
            // Over the middle of their head, straight up, wherever it is (knocked flat, it's down by the floor).
            const look = s.pawn.figure;
            s.pawn.neck.updateWorldMatrix(true, false);
            s.pawn.group.worldToLocal(s.pawn.neck.localToWorld(headAt.set(0, PAWN.headUp, 0)));
            s.group.position.set(headAt.x, headAt.y + figureTop(look) + 0.05 - (PAWN.neckY * look.height + PAWN.headUp), headAt.z);
            shockPose(s, t - s.t0, Math.min(1, (1 - k) * 4));
            if (s.tears) tearsPose(s.tears, t - s.t0, Math.min(1, (1 - k) * 4));
            shockFace(s, camera);
        }
        return shocks.size > 0;
    };
    /** Their pawn is going (rebuilt, or they left): its "!", tears and sweat go with it, not left on the old one. */
    const marksGone = (playerId: string) => {
        const s = shocks.get(playerId);
        if (s) { s.group.removeFromParent(); if (s.tears) tearsGone(s.tears); shocks.delete(playerId); }
        const st = strains.get(playerId);
        if (st) { drop(st.group); strains.delete(playerId); }
    };
    /** Moves the sweat and the marks along; true while anyone's still straining. */
    const drawStrains = (t: number) => {
        for (const [id, st] of strains) {
            const k = (t - st.t0) / STRAIN_MS;
            if (k >= 1 || !st.group.parent) { drop(st.group); strains.delete(id); continue; }
            // Facing the camera, whichever way they're turned.
            st.group.parent.getWorldQuaternion(strainQ).invert();
            st.group.quaternion.copy(strainQ.multiply(camera.quaternion));
            const fade = Math.min(1, (1 - k) * 4);
            st.drops.forEach((d, i) => {
                const ph = ((t - st.t0) / 520 + i / 4) % 1;
                const side = i % 2 ? 1 : -1;
                d.position.set(side * (0.32 + ph * 0.45), 0.25 + Math.sin(ph * Math.PI) * 0.3 - ph * 0.35, 0.1);
                d.rotation.z = side * (0.5 + ph * 1.2);
                d.scale.setScalar(Math.max(0.01, (1 - ph * 0.5) * fade));
            });
            const pulse = 0.65 + 0.35 * Math.abs(Math.sin((t - st.t0) / 85));
            st.marks.forEach(m => m.scale.set(fade, pulse * fade, fade));
        }
        return strains.size > 0;
    };

    const update = (model: SceneModel) => {
        const resized = tableHW !== model.hw || tableHD !== model.hd || framing !== (model.framing ?? 'table');
        framing = model.framing ?? 'table';
        if (resized || first) buildTableBodies(model.hw, model.hd);
        roomStyle = model.roomStyle ?? DEFAULT_ROOM;
        buildRoom(model.hw, model.hd);
        const now = performance.now();
        setTrash(model.trash ?? [], new Map(model.gifts.map(g => [g.id, g])), now, !first);
        const seen = new Set<string>();
        for (const g of model.gifts) {
            seen.add(g.id);
            if (g.state === 'wrapped') {
                if (opened.has(g.id)) {
                    // Undone: back to the pile.
                    drop(opened.get(g.id)!.group);
                    opened.delete(g.id);
                }
                const w = wrapped.get(g.id);
                if (!w) addWrapped(g, !first);
                else if (w.key !== wrappedKey(g)) {
                    const at = w.body.position.clone();
                    removeWrapped(g.id);
                    addWrapped({ ...g, x: at.x, y: Math.max(0, at.y - (BODY[g.shape].h * g.k * (g.jitter?.[1] ?? 1)) / 2), z: at.z }, false);
                }
                continue;
            }
            // Opened: the wrapped gift (wherever it is now) becomes an open box that flies to its holder.
            const target = new THREE.Vector3(g.x, g.y, g.z);
            const key = `${g.paper}|${g.pattern?.kind ?? ''}${g.pattern?.fg ?? ''}|${g.ribbon}|${g.shape}|${g.k}|${g.hidden ? 1 : 0}|${g.jitter?.join() ?? ''}|${g.sack?.closure ?? ''}${g.sack?.mark ?? ''}|${g.inside ? `${g.inside.kind}/${g.inside.shape}/${g.inside.k}` : ''}`;
            let o = opened.get(g.id);
            if (!o || o.key !== key) {
                const from = wrapped.get(g.id)?.body.position ?? o?.group.position ?? target;
                const start = new THREE.Vector3(from.x, from.y, from.z);
                removeWrapped(g.id);
                if (o) drop(o.group);
                const group = buildOpened(g);
                tagHits(group, g.id);
                group.rotation.y = g.rotY + group.userData.turn;
                group.visible = !g.hidden;
                group.position.copy(first ? target : start);
                scene.add(group);
                o = { kind: 'opened', group, target: first ? target : start, anim: null, key };
                opened.set(g.id, o);
            }
            if (!o.target.equals(target)) {
                const from = o.group.position.clone();
                const far = from.distanceTo(target);
                o.anim = { from, to: target, t0: now, dur: Math.min(1000, 350 + far * 90), arc: Math.min(2.5, 0.6 + far * 0.25) };
                o.target = target;
            }
            o.group.rotation.y = g.rotY + o.group.userData.turn;
            // On a seat (a big party) there's no table under it to keep to.
            if (!g.hidden) settleLitter(o.group, g.x, g.z, model.hw, model.hd);
        }
        for (const id of [...wrapped.keys()]) if (!seen.has(id)) removeWrapped(id);
        for (const [id, o] of opened) if (!seen.has(id)) { drop(o.group); opened.delete(id); }

        const seatSeen = new Set<string>();
        for (const s of model.seats) {
            seatSeen.add(s.playerId);
            const look = figureLook(s.playerId, s.look);
            // A look they pick mid-game redraws their figure.
            const key = `${s.color}|${s.scale}|${lookKey(s.look)}`;
            let p = pawns.get(s.playerId);
            if (!p || p.key !== key) {
                if (p) { marksGone(s.playerId); drop(p.group); }
                const group = new THREE.Group();
                // Their own figure (figureLook.ts: build, hat, scarf and the rest), the same on every screen.
                const { facing, rig, neck, eyes } = buildFigure(kit, s.color, look, faces);
                const ringMat = new THREE.MeshBasicMaterial({ color: SELECTED });
                ringMat.userData.own = true;
                const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 16), ringMat);
                ring.rotation.x = -Math.PI / 2;
                ring.position.y = 0.015;
                const shadow = blob(0.6 * look.width, 0.01);
                group.add(facing, ring, shadow);
                group.traverse(c => { c.userData.playerId = s.playerId; });
                group.scale.setScalar(s.scale);
                scene.add(group);
                // A rebuilt pawn carries on with whatever it was acting out.
                p = {
                    group, facing, rig, neck, eyes, ring, shadow, key, yaw: 0, active: s.active, figure: look,
                    emote: p?.emote ?? null, queued: p?.queued ?? null,
                    blinkAt: performance.now() + 800 + Math.random() * 4000, blinkT0: -1e9,
                    gaze: p?.gaze ?? 0, gazeTo: p?.gazeTo ?? 0, live: true,
                    home: new THREE.Vector3(s.x, FLOOR, s.z), walk: p?.walk ?? null,
                };
                pawns.set(s.playerId, p);
            }
            const theft = thefts.get(s.playerId);
            p.home.set(s.x, FLOOR, s.z);
            if (theft) theft.seat.set(s.x, FLOOR, s.z); // off stealing: they come back to their seat
            else if (!p.walk) p.group.position.set(s.x, FLOOR, s.z); // (a walker is placed by the walk)
            // Facing the nearest stretch of table (along the sides, straight across; at the ends, inward).
            if (!p.walk) {
                p.yaw = tableYaw(s.x, s.z);
                if (!p.emote) p.facing.rotation.y = p.yaw;
            }
            p.ring.visible = s.active;
            // Your turn starts: a jump and a spin (not on arrival, or everyone would hop as the page opens).
            if (s.active && !p.active && !first) startEmote(s.playerId, 'turn');
            p.active = s.active;
        }
        for (const [id, p] of pawns) if (!seatSeen.has(id)) { marksGone(id); drop(p.group); pawns.delete(id); }
        walker = reducedMotion ? null : model.walker ?? null;
        holdStill = model.holdStill ?? null;
        upId = model.seats.find(s => s.active)?.playerId ?? null;
        glanceAtUp();

        selectedId = model.selectedId;
        outline();

        // Where the seats stand (the view is framed to keep the ones along the sides in it: see frame).
        const seatsAt = model.seats.map(s => [Math.round(s.x * 100) / 100, Math.round(s.z * 100) / 100] as [number, number]);
        const seatsMoved = seatsAt.length !== seatSpots.length || seatsAt.some((s, i) => s[0] !== seatSpots[i][0] || s[1] !== seatSpots[i][1]);
        seatSpots = seatsAt;
        if (first || resized || seatsMoved || Math.abs(extentX - model.extentX) > 0.01 || Math.abs(extentZ - model.extentZ) > 0.01) {
            tableHW = model.hw;
            tableHD = model.hd;
            // The table's half width and depth (tests check a walker keeps off it).
            canvas.dataset.table = `${model.hw} ${model.hd}`;
            extentX = model.extentX;
            extentZ = model.extentZ;
            frame(first || !userMoved);
            first = false;
        }
        dirty = true;
    };

    // The camera starts close on the table top (the pile and opened gifts are what you read); you can
    // orbit, zoom (wheel or pinch) and pan (right-drag or two fingers) to look around, within limits:
    // never under the table, never far off it.
    let width = 1, height = 1, extentX = 7, extentZ = 4.5, tableHW = 5, tableHD = 2.3;
    let userMoved = false;
    /** Where each seat stands (x, z), as last given: the view is framed to keep the side seats in it. */
    let seatSpots: Array<[number, number]> = [];
    const ELEVATION = (55 * Math.PI) / 180;
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.14;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = 1.2;
    controls.screenSpacePanning = false;
    controls.rotateSpeed = 0.7;
    controls.zoomSpeed = 0.9;
    // You've moved the view once it turns under your hand (a click on its own doesn't count).
    let steering = false;
    controls.addEventListener('start', () => { steering = true; glide = null; });
    controls.addEventListener('end', () => { steering = false; });
    controls.addEventListener('change', () => {
        if (steering) userMoved = true;
        // Keep the view on the table: the point we orbit around stays over it.
        const t = controls.target;
        t.x = Math.max(-tableHW * 0.9, Math.min(tableHW * 0.9, t.x));
        t.z = Math.max(-tableHD * 0.9, Math.min(tableHD * 0.9, t.z));
        t.y = Math.min(2, Math.max(0, t.y)); // on the table top, or up to a gift you're looking at
        dirty = true;
        viewChanged = true;
    });
    /** Distance that fits this much (half width, half depth) on screen, looking down at ELEVATION. */
    const fitDistance = (halfW: number, halfD: number) => {
        const v = (camera.fov * Math.PI) / 180;
        const h = 2 * Math.atan(Math.tan(v / 2) * camera.aspect);
        const dh = (halfW + 0.3) / Math.tan(h / 2);
        const dv = (halfD * Math.sin(ELEVATION) + 1.2) / Math.tan(v / 2);
        return Math.max(dh, dv) * 1.02;
    };
    /** How much of a seat past its middle the starting view takes in (a pawn is ~0.35 across its half, its turn ring 0.8). */
    const SEAT_IN_VIEW = 0.45;
    /** How high up a seated figure the starting view keeps in (above the floor): its shoulders and head. */
    const SEAT_HEAD = 1.4;
    const frame = (moveCamera: boolean) => {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        controls.maxDistance = fitDistance(extentX, extentZ) * 1.25;
        controls.minDistance = 3.2;
        if (moveCamera) {
            // Framed on the whole table top, end to end, and wide enough that whoever sits along the
            // sides is in view: the figure, and more than half of the ring under them when it's their turn.
            // (A seat nearer the camera than the table's middle is cut off sooner: the view narrows toward
            // you, so fitting the table's width at its middle left those seats as slivers at the edge.)
            let d = framing === 'room' ? fitDistance(tableHW + 1.6, tableHD + 0.6) : fitDistance(tableHW + 0.5, tableHD * 0.92);
            if (framing !== 'room') {
                const tanH = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
                for (const [x, z] of seatSpots) {
                    // (An outer ring of seats, at a big party, doesn't push the view out further.)
                    const ax = Math.min(Math.abs(x), tableHW + SEAT_OUT);
                    // How far along the view the seat's figure is (up at its shoulders and head, which are nearer
                    // the camera than its feet, so further out to the side), short of the distance to the target.
                    const nearer = (z - 0.3) * Math.cos(ELEVATION) + (FLOOR + SEAT_HEAD) * Math.sin(ELEVATION);
                    d = Math.max(d, (ax + SEAT_IN_VIEW) / tanH + nearer);
                }
                // (On a narrow screen that can be further out than zooming out goes: it goes that far,
                // or the seats at the corners start out cut off at the sides.)
                controls.maxDistance = Math.max(controls.maxDistance, d);
            }
            controls.target.set(0, 0, 0.3);
            camera.position.set(0, d * Math.sin(ELEVATION), 0.3 + d * Math.cos(ELEVATION));
            camera.lookAt(controls.target);
            userMoved = false;
        }
        controls.update();
        dirty = true;
        viewChanged = true;
    };

    // ---------------------------------------------------------------------------------------------
    // Hands: a tap selects; dragging the table moves the camera; dragging a wrapped gift picks it up the
    // way you'd carry a parcel, in both hands: by its middle, upright, facing the way it was. It lags a
    // little behind your hand, leans into the way you move it, and rocks as a whole when you shake it.
    // (Not hung from one pin where you touched it, which made it dangle and spin like a node in a graph.)
    // ---------------------------------------------------------------------------------------------
    let handlers: Handlers = {};
    const raycaster = new THREE.Raycaster();
    const ndc = (x: number, y: number) => new THREE.Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1);
    const local = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    let press: { x: number; y: number; t: number; giftId: string | null; point: THREE.Vector3 | null; pointer: 'mouse' | 'touch' } | null = null;
    /** A gift held in two hands: where the hands are (smoothed), where they're heading, and how fast. */
    type Hold = { giftId: string; hand: CANNON.Vec3; target: CANNON.Vec3; vel: CANNON.Vec3; yaw: number };
    const yawOf = (q: CANNON.Quaternion) => {
        const v = q.vmult(new CANNON.Vec3(1, 0, 0));
        return Math.atan2(-v.z, v.x);
    };
    /**
     * Keeps a carried gift over the tabletop (less the gift's own size):
     * you can carry a gift anywhere on the table, not out over the floor.
     */
    const overTable = (v: CANNON.Vec3, w: Wrapped) => {
        const half = Math.max(w.half[0], w.half[2]) + 0.15;
        const mx = Math.max(0, tableHW - half), mz = Math.max(0, tableHD - half);
        v.x = Math.max(-mx, Math.min(mx, v.x));
        v.z = Math.max(-mz, Math.min(mz, v.z));
        return v;
    };
    /** The same heading, standing upright (any tilt removed). */
    const upright = (q: CANNON.Quaternion) => q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yawOf(q));
    const beginHold = (giftId: string, w: Wrapped, at: CANNON.Vec3): Hold => {
        // In your hands it may lean a little into the way you move it.
        w.body.angularFactor.set(1, 1, 1);
        w.body.wakeUp();
        w.body.allowSleep = false;
        return { giftId, hand: w.body.position.clone(), target: at.clone(), vel: new CANNON.Vec3(), yaw: yawOf(w.body.quaternion) };
    };
    const endHold = (h: Hold) => {
        const w = wrapped.get(h.giftId);
        if (!w) return;
        w.body.allowSleep = true;
        // Back on the table a box can't tip again (and rights itself from any lean: see preStep). A soft
        // one (a lump, a sack) can still tip and flop, as before it was picked up.
        if (!w.soft) {
            w.body.angularFactor.set(0, 1, 0);
            w.body.angularVelocity.x = 0;
            w.body.angularVelocity.z = 0;
        }
        // Let go: it's set down, not thrown (a little of your hand's motion, and never off the table).
        const v = w.body.velocity, flat = Math.hypot(v.x, v.z);
        if (flat > 2) { v.x *= 2 / flat; v.z *= 2 / flat; }
        if (v.y > 1) v.y = 1;
        w.body.wakeUp();
    };
    // The hands' pull, every physics substep: the gift's middle follows the hands (stiff enough to keep
    // up, soft enough to feel carried), and it turns upright, leaning a little into the way they move.
    const HOLD_FOLLOW = 13, HOLD_MAX_SPEED = 16, HOLD_TURN = 11, HOLD_LEAN = 0.055, HOLD_MAX_LEAN = 0.4;
    const tmpQ = new CANNON.Quaternion(), tiltQ = new CANNON.Quaternion(), yawQ = new CANNON.Quaternion();
    const servo = (h: Hold) => {
        const w = wrapped.get(h.giftId);
        if (!w) return;
        const b = w.body, p = b.position, v = b.velocity;
        let dx = (h.hand.x - p.x) * HOLD_FOLLOW, dy = (h.hand.y - p.y) * HOLD_FOLLOW, dz = (h.hand.z - p.z) * HOLD_FOLLOW;
        const n = Math.hypot(dx, dy, dz);
        if (n > HOLD_MAX_SPEED) { dx *= HOLD_MAX_SPEED / n; dy *= HOLD_MAX_SPEED / n; dz *= HOLD_MAX_SPEED / n; }
        v.x += (dx - v.x) * 0.3;
        v.y += (dy - v.y) * 0.3 - world.gravity.y / 60; // the arms hold its weight up
        v.z += (dz - v.z) * 0.3;
        // Upright and facing the way it was, tipped toward the hands' motion (up x velocity).
        const speed = Math.hypot(h.vel.x, h.vel.z);
        const lean = Math.min(HOLD_MAX_LEAN, speed * HOLD_LEAN);
        if (speed > 1e-3) tiltQ.setFromAxisAngle(new CANNON.Vec3(h.vel.z / speed, 0, -h.vel.x / speed), lean);
        else tiltQ.set(0, 0, 0, 1);
        yawQ.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), h.yaw);
        const want = tiltQ.mult(yawQ, tmpQ);
        const err = want.mult(b.quaternion.conjugate());
        if (err.w < 0) { err.x = -err.x; err.y = -err.y; err.z = -err.z; err.w = -err.w; }
        const angle = 2 * Math.acos(Math.min(1, err.w));
        const s = Math.sqrt(Math.max(1e-9, 1 - err.w * err.w));
        const k = angle * HOLD_TURN;
        const av = b.angularVelocity;
        av.x += ((err.x / s) * k - av.x) * 0.3;
        av.y += ((err.y / s) * k - av.y) * 0.3;
        av.z += ((err.z / s) * k - av.z) * 0.3;
    };
    const straight = new CANNON.Quaternion();
    const softUp = new CANNON.Vec3();
    world.addEventListener('preStep', () => {
        if (grab) servo(grab);
        // Anything left leaning (set down mid-lean) rights itself within a fraction of a second.
        for (const [id, w] of wrapped) {
            const q = w.body.quaternion;
            if (grab?.giftId === id || remoteOwned.has(id) || w.body.sleepState === CANNON.Body.SLEEPING) continue;
            if (w.soft) {
                // A sack rocks back up, like a roly-poly toy: a pull toward upright that grows with
                // how far it leans (past a little lean it's allowed to keep), damped so it settles. A lump
                // lies where it flops (on its side, say), but never upside down: past on its side, it
                // rolls back onto it.
                q.vmult(CANNON.Vec3.UNIT_Y, softUp);
                const lean = Math.acos(Math.max(-1, Math.min(1, softUp.y)));
                const over = lean - (w.shape === 'lumpy' ? LUMP_LEAN : SOFT_LEAN);
                if (over <= 0) {
                    // A lump rolled back onto its side stops there (squishy), rather than carrying on up.
                    if (w.shape === 'lumpy' && over > -0.5) {
                        w.body.angularVelocity.x *= 0.7;
                        w.body.angularVelocity.z *= 0.7;
                    }
                    continue;
                }
                const n = Math.hypot(softUp.x, softUp.z) || 1;
                const pull = over * SOFT_RIGHTING / 60;
                const av = w.body.angularVelocity;
                // The axis that turns its up back toward the sky: up x Y = (-up.z, 0, up.x).
                // Damped as it rocks (its tipping, not its turning), so it settles instead of swinging.
                av.x = av.x * 0.94 + (-softUp.z / n) * pull;
                av.z = av.z * 0.94 + (softUp.x / n) * pull;
                continue;
            }
            if (Math.abs(q.x) + Math.abs(q.z) < 1e-4) continue;
            straight.copy(q);
            upright(straight);
            q.slerp(straight, 0.25, q);
            q.normalize();
        }
    });
    // The hands move toward their target (smoothed), and we keep how fast they're going for the lean.
    const moveHands = (h: Hold, follow: number, dt: number) => {
        const before = h.hand.clone();
        h.hand.x += (h.target.x - h.hand.x) * follow;
        h.hand.y += (h.target.y - h.hand.y) * follow;
        h.hand.z += (h.target.z - h.hand.z) * follow;
        const k = Math.min(1, dt * 12);
        h.vel.x += ((h.hand.x - before.x) / dt - h.vel.x) * k;
        h.vel.z += ((h.hand.z - before.z) / dt - h.vel.z) * k;
    };
    const v3 = (v: { x: number; y: number; z: number }): [number, number, number] => [v.x, v.y, v.z];
    const onTable = (x: number, y: number) => {
        raycaster.setFromCamera(ndc(x, y), camera);
        const p = new THREE.Vector3();
        if (!raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return null;
        return Math.abs(p.x) < tableHW + 2 && Math.abs(p.z) < tableHD + 2 ? p : null;
    };
    // ---------------------------------------------------------------------------------------------
    // Sharing the table: whoever moves gifts runs their physics, and everyone else sees exactly that.
    // The gift you pick up (or shake) is yours, and so is anything it knocks into, until it all comes
    // to rest. Your screen sends where those gifts are (~12 times a second) and, once each settles,
    // its final place. Other screens don't simulate them meanwhile: they follow what you send.
    // ---------------------------------------------------------------------------------------------
    const mine = new Set<string>();
    const remoteOwned = new Map<string, { playerId: string; p: CANNON.Vec3; q: CANNON.Quaternion; at: number; vy?: number }>();
    const restPoses = new Map<string, GiftPose>();
    const bodyIds = new Map<CANNON.Body, string>();
    let lastPosesSent = 0;
    const round = (n: number, d = 1000) => Math.round(n * d) / d;
    const poseOf = (id: string, b: CANNON.Body, rest: boolean): GiftPose => ({
        id,
        p: [round(b.position.x), round(b.position.y), round(b.position.z)],
        q: [round(b.quaternion.x, 10000), round(b.quaternion.y, 10000), round(b.quaternion.z, 10000), round(b.quaternion.w, 10000)],
        ...(rest ? { rest: true as const } : {}),
    });
    /** Hands a gift to another player's screen: it follows what they send from here on. */
    const holdForRemote = (id: string, playerId: string) => {
        const b = wrapped.get(id)?.body;
        if (!b) return null;
        mine.delete(id);
        let r = remoteOwned.get(id);
        if (!r) {
            r = { playerId, p: b.position.clone(), q: b.quaternion.clone(), at: performance.now() };
            remoteOwned.set(id, r);
            b.type = CANNON.Body.KINEMATIC;
            b.velocity.setZero();
            b.angularVelocity.setZero();
            b.wakeUp();
        }
        r.playerId = playerId;
        r.at = performance.now();
        return r;
    };
    /** Hands a gift back to this screen's physics (its owner is done with it, or went quiet). */
    const releaseRemote = (id: string, settle: boolean) => {
        remoteOwned.delete(id);
        const b = wrapped.get(id)?.body;
        if (!b) return;
        b.type = CANNON.Body.DYNAMIC;
        b.velocity.setZero();
        b.angularVelocity.setZero();
        if (settle) b.sleep(); else b.wakeUp();
    };
    /** Sends where your gifts are; a gift that has settled goes out once more, as its final place. */
    const sendPoses = (t: number) => {
        if (!mine.size || t - lastPosesSent < 80) return;
        lastPosesSent = t;
        const poses: GiftPose[] = [];
        for (const id of mine) {
            const b = wrapped.get(id)?.body;
            if (!b) { mine.delete(id); continue; }
            const rest = b.sleepState === CANNON.Body.SLEEPING && grab?.giftId !== id;
            poses.push(poseOf(id, b, rest));
            if (rest) mine.delete(id);
            if (poses.length >= MAX_POSES_PER_MESSAGE) break;
        }
        if (!poses.length) return;
        const pointer = press?.pointer ?? 'mouse';
        if (grab) handlers.onPresence?.({ kind: 'hold', pointer, giftId: grab.giftId, p: v3(grab.target), poses });
        else handlers.onPresence?.({ kind: 'poses', pointer, poses });
    };
    let grab: (Hold & {
        /** Carrying height of the gift's middle. */
        handY: number;
        /** From where the pointer is to the gift's middle (so it doesn't jump into your palm). */
        offset: CANNON.Vec3;
        lastX: number; dir: number; reversals: number[]; quietUntil: number;
    }) | null = null;

    const pickHit = (x: number, y: number) => {
        raycaster.setFromCamera(ndc(x, y), camera);
        const targets: THREE.Object3D[] = [
            ...[...wrapped.values()].map(w => w.outer),
            ...[...opened.values()].filter(o => o.group.visible).map(o => o.group),
            // (Not someone walking round after their cursor: they'd stand between you and what you're aiming at.)
            ...[...pawns.values()].filter(p => !p.walk).map(p => p.group),
        ];
        for (const hit of raycaster.intersectObjects(targets, true)) {
            if (hit.object.userData.giftId) return { giftId: hit.object.userData.giftId as string, point: hit.point };
            if (hit.object.userData.playerId) return { playerId: hit.object.userData.playerId as string, point: hit.point };
        }
        return null;
    };
    /**
     * Where a pointer at (x, y) is aiming, in the room: the spot on the gift or figure under it, else on
     * the table top, else on the floor round it (null: off past the room).
     */
    const aimAt = (x: number, y: number) => {
        const hit = pickHit(x, y);
        if (hit) return hit.point.clone();
        const top = onTable(x, y);
        if (top && Math.abs(top.x) <= tableHW && Math.abs(top.z) <= tableHD) return top;
        raycaster.setFromCamera(ndc(x, y), camera);
        const p = new THREE.Vector3();
        if (!raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR), p)) return top;
        return Math.abs(p.x) < tableHW + 2 && Math.abs(p.z) < tableHD + 2 ? p : top;
    };
    const handTargetAt = (x: number, y: number, handY: number) => {
        raycaster.setFromCamera(ndc(x, y), camera);
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -handY);
        const p = new THREE.Vector3();
        if (!raycaster.ray.intersectPlane(plane, p)) return null;
        p.x = Math.max(-tableHW - 0.6, Math.min(tableHW + 0.6, p.x));
        p.z = Math.max(-tableHD - 0.6, Math.min(tableHD + 0.6, p.z));
        return new CANNON.Vec3(p.x, handY, p.z);
    };
    /** Where the held gift's middle goes for a pointer at (x, y). */
    const holdTargetAt = (x: number, y: number) => {
        if (!grab) return null;
        const t = handTargetAt(x, y, grab.handY);
        const w = wrapped.get(grab.giftId);
        return t && w ? overTable(new CANNON.Vec3(t.x + grab.offset.x, grab.handY, t.z + grab.offset.z), w) : null;
    };
    const startGrab = (giftId: string, point: THREE.Vector3) => {
        const w = wrapped.get(giftId);
        if (!w) return;
        const c = w.body.position;
        const handY = Math.max(c.y + 1.1, 1.4 + w.hk / 2);
        // The pointer stays over the same spot of the gift as you carry it.
        const under = handTargetAt(press?.x ?? 0, press?.y ?? 0, handY) ?? new CANNON.Vec3(point.x, handY, point.z);
        const offset = new CANNON.Vec3(c.x - under.x, 0, c.z - under.z);
        const at = new CANNON.Vec3(c.x, c.y, c.z);
        grab = { ...beginHold(giftId, w, at), handY, offset, lastX: press?.x ?? 0, dir: 0, reversals: [], quietUntil: 0 };
        mine.add(giftId);
        handlers.onGrab?.(giftId);
        handlers.onPresence?.({ kind: 'grab', pointer: press?.pointer ?? 'mouse', giftId, p: v3(at) });
        dirty = true;
    };
    function releaseGrab() {
        if (!grab) return;
        handlers.onPresence?.({ kind: 'drop', pointer: press?.pointer ?? 'mouse', giftId: grab.giftId, p: v3(grab.hand) });
        endHold(grab);
        grab = null;
        delete canvas.dataset.holdTilt;
    }
    let canHandle = true;
    // Pointing on purpose (shared at any table size, shown big with your name): hold P while hovering,
    // or long-press the table and drag your finger about.
    const LONG_PRESS_MS = 450;
    let pointKey = false;
    let pointMode = false;
    let pointing = false;
    let longPress = 0;
    /** Where the mouse is over the table (screen px): what it's on is worked out when needed (P pressed). */
    let hoverAt: { x: number; y: number } | null = null;
    /** The latest pointer move to share, handled once a frame (a mouse can send several a frame, each a raycast). */
    let pendingMove: { x: number; y: number; pointer: 'mouse' | 'touch' } | null = null;
    let moveFrame = 0;
    const shareMove = () => {
        moveFrame = 0;
        const m = pendingMove;
        pendingMove = null;
        if (!m) return;
        // What's under it: a gift or someone if it's on one (where on it), else the table or the floor.
        const p = aimAt(m.x, m.y);
        if (pointing || ((pointKey || pointMode) && !press)) point(p, m.pointer);
        else if (p) handlers.onPresence?.({ kind: 'move', pointer: m.pointer, p: v3(p) });
    };
    const point = (p: THREE.Vector3 | null, pointer: 'mouse' | 'touch') => {
        if (p) handlers.onPresence?.({ kind: 'point', pointer, p: v3(p) });
    };
    const setPointing = (on: boolean) => {
        if (on) canvas.dataset.pointing = 'true';
        else delete canvas.dataset.pointing;
    };
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const onKeyDown = (e: KeyboardEvent) => {
        if ((e.key !== 'p' && e.key !== 'P') || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
        pointKey = true;
        setPointing(true);
        point(hoverAt && aimAt(hoverAt.x, hoverAt.y), 'mouse');
    };
    const onKeyUp = (e: KeyboardEvent) => {
        if (e.key !== 'p' && e.key !== 'P') return;
        pointKey = false;
        if (!pointing && !pointMode) setPointing(false);
    };
    const onBlur = () => { pointKey = false; pointing = false; setPointing(false); };
    const onDown = (e: PointerEvent) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        const { x, y } = local(e);
        const hit = pickHit(x, y);
        if (pointMode) {
            // Point mode: pointing right away, wherever you press (nothing picked up, the camera stays put).
            window.clearTimeout(longPress);
            lastTouch = performance.now();
            press = { x, y, t: performance.now(), giftId: null, point: null, pointer: e.pointerType === 'mouse' ? 'mouse' : 'touch' };
            pointing = true;
            controls.enabled = false;
            point(hit?.point ?? aimAt(x, y), press.pointer);
            return;
        }
        // A gift in someone else's hands can't be taken from them, and off your turn you can only look
        // (either way, dragging there moves the camera).
        const giftId = canHandle && hit?.giftId && wrapped.has(hit.giftId) && !remoteOwned.has(hit.giftId) ? hit.giftId : null;
        lastTouch = performance.now();
        // A touch ends the opening swing (or a turn from the view buttons) at once, where it was heading
        // (stopped partway, the view would be off to one side with no Reset view to put it back).
        if (glide?.orbit) {
            controls.target.copy(glide.toT);
            camera.position.copy(glide.toP);
            glide = null;
            controls.update();
            dirty = true;
            viewChanged = true;
        }
        // On a wrapped gift, the drag is yours to pick it up, not the camera's.
        controls.enabled = !giftId;
        press = { x, y, t: performance.now(), giftId, point: giftId && hit ? hit.point.clone() : null, pointer: e.pointerType === 'mouse' ? 'mouse' : 'touch' };
        window.clearTimeout(longPress);
        // Held still (not on a gift you'd pick up): you're pointing at it, for everyone to see.
        if (!giftId) longPress = window.setTimeout(() => {
            if (!press || grab) return;
            pointing = true;
            controls.enabled = false;
            setPointing(true);
            point(hit?.point ?? aimAt(press.x, press.y), press.pointer);
        }, LONG_PRESS_MS);
    };
    const onMove = (e: PointerEvent) => {
        if (!press?.giftId) {
            // Hovering (a mouse) or dragging a finger across the table: others see where you're pointing.
            if (e.target !== canvas && !press) return;
            if (!press && e.pointerType !== 'mouse') return;
            const { x, y } = local(e);
            if (press && !pointing && Math.hypot(x - press.x, y - press.y) >= 8) window.clearTimeout(longPress);
            if (e.target === canvas) hoverAt = { x, y };
            // Turning the view (a drag on the table): whatever you were pointing at stays put, in the
            // room, while it turns; it doesn't slide off after the spot under your pointer.
            if (press && !pointing && steering) return;
            pendingMove = { x, y, pointer: e.pointerType === 'mouse' ? 'mouse' : 'touch' };
            moveFrame ||= requestAnimationFrame(shareMove);
            return;
        }
        const { x, y } = local(e);
        if (!grab) {
            if (Math.hypot(x - press.x, y - press.y) < 6 || !press.point) return;
            startGrab(press.giftId, press.point);
        }
        if (!grab) return;
        const t = holdTargetAt(x, y);
        if (t) grab.target = t; // shared with the gift's place on the next frame (sendPoses)
        // Shaking: quick back-and-forth with the gift in hand.
        const dx = x - grab.lastX;
        if (Math.abs(dx) < 5) return;
        const dir = Math.sign(dx);
        const now = performance.now();
        // Three changes of direction within ~2 s is a shake (a sliding window, so a slow start, or a slow
        // device that delivers few pointer events, still counts).
        if (grab.dir && dir !== grab.dir) grab.reversals = [...grab.reversals.filter(r => now - r < 2000), now];
        grab.dir = dir;
        grab.lastX = x;
        if (grab.reversals.length >= 3 && now >= grab.quietUntil) {
            handlers.onWiggle?.(grab.giftId);
            grab.reversals = [];
            grab.quietUntil = now + 600; // one shake per flurry, then a breather
        }
    };
    const onUp = (e: PointerEvent) => {
        window.clearTimeout(longPress);
        // A move still waiting for its frame belongs to the press that just ended: drop it (else a
        // stray "move" goes out after the point or the touch has ended).
        pendingMove = null;
        if (!press) return;
        if (pointing) {
            // A long-press point ends when you let go (it stays up on everyone's screen a few seconds).
            pointing = false;
            if (pointMode) { pointMode = false; handlers.onPointMode?.(false); }
            if (!pointKey) setPointing(false);
            press = null;
            controls.enabled = true;
            return;
        }
        const { x, y } = local(e);
        const moved = Math.hypot(x - press.x, y - press.y);
        if (grab) releaseGrab();
        else if (moved < 8 && performance.now() - press.t < 700) {
            handlers.onTap?.(api.pick(x, y));
            const at = aimAt(x, y);
            if (at) handlers.onPresence?.({ kind: 'tap', pointer: press.pointer, p: v3(at) });
        } else if (press.pointer === 'touch') handlers.onPresence?.({ kind: 'leave', pointer: 'touch' });
        press = null;
        controls.enabled = true;
    };
    const onLeave = () => {
        hoverAt = null;
        pendingMove = null;
        if (!press) handlers.onPresence?.({ kind: 'leave', pointer: 'mouse' });
    };
    canvas.addEventListener('pointerdown', onDown, { capture: true });
    canvas.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    // ---------------------------------------------------------------------------------------------
    // The loop: physics while anything's awake, drawing only when something changed (an idle table
    // costs nothing, which matters on phones and when several players share a slow machine).
    // Looking closer at a gift: the camera glides there, and back to where it was when you let go.
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** A gift being looked at that may be on the move (tossed, carried, flying to a thief): it's followed. */
    type Follow = { giftId: string; aim: (at: [number, number, number]) => THREE.Vector3; off: THREE.Vector3; last: [number, number, number] };
    /** `orbit`: it goes round the target on an arc (not straight across, which cuts in close). `ms`: how long. */
    let glide: { fromT: THREE.Vector3; toT: THREE.Vector3; fromP: THREE.Vector3; toP: THREE.Vector3; start: number; follow?: Follow; orbit?: boolean; ms?: number } | null = null;
    /** How long after the glide a gift that's still moving is followed, at most (ms): a whole theft. */
    const FOLLOW_MS = THEFT_MS + 500;
    let beforeFocus: { t: THREE.Vector3; p: THREE.Vector3; moved: boolean } | null = null;
    const GLIDE_MS = 450;
    const glideTo = (toT: THREE.Vector3, toP: THREE.Vector3, follow?: Follow, orbit?: { ms: number }) => {
        glide = { fromT: controls.target.clone(), toT, fromP: camera.position.clone(), toP, start: performance.now(), follow, orbit: !!orbit, ms: orbit?.ms };
        dirty = true;
    };
    const fromSph = new THREE.Spherical(), toSph = new THREE.Spherical(), atSph = new THREE.Spherical();
    const offA = new THREE.Vector3(), offB = new THREE.Vector3();
    /** Partway (e: 0 to 1) round an orbit glide: the target slides, the camera swings round it. */
    const orbitStep = (g: NonNullable<typeof glide>, e: number) => {
        fromSph.setFromVector3(offA.copy(g.fromP).sub(g.fromT));
        toSph.setFromVector3(offB.copy(g.toP).sub(g.toT));
        let dTheta = toSph.theta - fromSph.theta;
        dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta)); // the short way round
        atSph.set(
            fromSph.radius + (toSph.radius - fromSph.radius) * e,
            fromSph.phi + (toSph.phi - fromSph.phi) * e,
            fromSph.theta + dTheta * e,
        );
        controls.target.lerpVectors(g.fromT, g.toT, e);
        camera.position.setFromSpherical(atSph).add(controls.target);
    };

    // Boomerang mode's moment: a boomerang goes three-quarters of the way round the table, turns, and
    // comes back to where it set off; the camera swings out with it and back.
    const FLING_MS = 3600;
    let fling: { start: number; group: THREE.Group; swing: boolean; fromP: THREE.Vector3; target: THREE.Vector3 } | null = null;
    const buildBoomerang = () => {
        const group = new THREE.Group();
        const wood = new THREE.MeshStandardMaterial({ color: '#d98b3a', roughness: 0.55 });
        const stripe = new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.6 });
        for (const side of [-1, 1]) {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.2), wood);
            arm.position.set(side * 0.34, 0, -0.14);
            arm.rotation.y = side * 0.62;
            group.add(arm);
            const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.21), stripe);
            band.position.set(side * 0.56, 0, -0.3);
            band.rotation.y = side * 0.62;
            group.add(band);
        }
        group.scale.setScalar(1.1);
        return group;
    };
    const stepFling = (t: number) => {
        if (!fling) return;
        const p = Math.min(1, (t - fling.start) / FLING_MS);
        // Out and round (ease out), a beat at the turn, then back the way it came (ease in).
        const out = p < 0.5 ? 1 - (1 - p / 0.5) ** 2 : 1 - ((p - 0.5) / 0.5) ** 2;
        const theta = -Math.PI / 2 + out * Math.PI * 1.5;
        const rx = tableHW + 0.9, rz = tableHD + 0.9;
        fling.group.position.set(Math.cos(theta) * rx, 1.5 + Math.sin(p * Math.PI) * 0.9, Math.sin(theta) * rz);
        fling.group.rotation.set(0.35, t * 0.022, 0);
        if (fling.swing && !steering) {
            // Round the table a little way, following it out, then back.
            const angle = Math.sin(p * Math.PI) * 0.7;
            const off = fling.fromP.clone().sub(fling.target);
            off.applyAxisAngle(new THREE.Vector3(0, 1, 0), -angle);
            camera.position.copy(fling.target).add(off);
            camera.lookAt(controls.target);
            viewChanged = true;
        }
        canvas.dataset.boomerang = p < 1 ? 'flying' : 'back';
        if (p >= 1) {
            scene.remove(fling.group);
            fling.group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
            if (fling.swing && !steering) camera.position.copy(fling.fromP);
            fling = null;
        }
        dirty = true;
    };

    // ---------------------------------------------------------------------------------------------
    let dirty = true;
    const onScheme = () => {
        if (!first) buildRoom(tableHW, tableHD);
        dirty = true;
    };
    const stopThemeWatch = subscribeTheme(onScheme);
    let viewChanged = true;
    let wasMoving = false;
    let last = 0;
    let lastPhysics = 0;
    let lastTouch = 0;
    const tick = (t: number) => {
        if (glide) {
            const ms = glide.ms ?? GLIDE_MS;
            const p = reducedMotion ? 1 : Math.min(1, (t - glide.start) / ms);
            const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; // ease in and out
            // Where the gift is now (not where it was when it was picked).
            const f = glide.follow;
            const now = f ? api.worldOf(f.giftId) : null;
            // (On the move: it moved this frame, or it's being stolen (it waits for the thief's hand, then
            // flies), or it's a wrapped gift still tumbling.)
            const w = f ? wrapped.get(f.giftId) : undefined;
            const moved = !!(f && now && (Math.hypot(now[0] - f.last[0], now[1] - f.last[1], now[2] - f.last[2]) > 1e-3
                || [...thefts.values()].some(th => th.giftId === f.giftId)
                || (w && w.body.sleepState !== CANNON.Body.SLEEPING)));
            if (f && now) {
                glide.toT.copy(f.aim(now));
                glide.toP.copy(glide.toT).add(f.off);
                f.last = now;
            }
            if (glide.orbit) orbitStep(glide, e);
            else {
                controls.target.lerpVectors(glide.fromT, glide.toT, e);
                camera.position.lerpVectors(glide.fromP, glide.toP, e);
            }
            // Done, unless it's still on the move (then it's kept in view a little longer).
            if (p >= 1 && (!moved || t - glide.start > ms + FOLLOW_MS)) glide = null;
            dirty = true;
            viewChanged = true;
        }
        stepFling(t);
        if (controls.update()) dirty = true;
        const moving = !!glide || !!grab || mine.size > 0 || remoteOwned.size > 0 || [...wrapped.values()].some(w => w.body.sleepState !== CANNON.Body.SLEEPING);
        fidget(t);
        walkPawns(t);
        const acting = [...pawns.values()].some(p => p.live || p.emote || t >= p.blinkAt);
        const fxOn = fx.step(t);
        const animating = acting || fxOn || !!fling || thefts.size > 0 || trashMoving || strains.size > 0 || shocks.size > 0 || [...opened.values()].some(o => o.anim);
        const writeRest = () => {
            canvas.dataset.settled = 'true';
            canvas.dataset.offTable = String([...wrapped.values()].filter(w => w.body.position.y < TABLE_TOP - 0.3).length);
            // The most any resting gift leans, in degrees (tests check they all stand upright); soft ones,
            // which may keep a little lean, on their own.
            const tilt = (w: Wrapped) => {
                const up = w.body.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
                return (Math.acos(Math.max(-1, Math.min(1, up.y))) * 180) / Math.PI;
            };
            const all = [...wrapped.values()];
            canvas.dataset.maxTilt = String(Math.round(Math.max(0, ...all.filter(w => !w.soft).map(tilt))));
            canvas.dataset.maxSoftTilt = String(Math.round(Math.max(0, ...all.filter(w => w.soft).map(tilt))));
            // Where each wrapped gift came to rest (tests compare players' tables).
            canvas.dataset.pile = JSON.stringify(Object.fromEntries([...wrapped].map(([id, w]) => [id, [round(w.body.position.x, 100), round(w.body.position.z, 100)]])));
        };
        if (wasMoving !== moving) {
            // Everything settled (or started moving): overlays catch up, and tests can wait on it.
            if (moving) canvas.dataset.settled = 'false';
            else writeRest();
            if (!moving) { viewChanged = true; dirty = true; }
            wasMoving = moving;
        } else if (!moving && dirty && wrapped.size > 0) {
            // A rest pose can arrive after the pile already settled (a reload, a late update).
            // Refresh the hook, or tests keep the place gifts first stopped.
            writeRest();
        }
        if (!moving && !animating && !dirty) {
            lastPhysics = t;
            return;
        }
        // At most 60 frames a second (a 120 Hz screen draws every other frame), to spare the battery;
        // 30 when all that's moving is the players acting something out.
        if (t - last < (moving || dirty || !acting || [...opened.values()].some(o => o.anim) ? 15 : 32)) return;
        last = t;
        dirty = false;
        if (moving) {
            const dt = Math.min(0.05, (t - (lastPhysics || t)) / 1000) || 1 / 60;
            lastPhysics = t;
            if (grab) {
                // The hands lift it to carrying height, then follow the pointer (a touch of smoothing).
                grab.target.y = Math.min(grab.handY, Math.max(grab.target.y, grab.hand.y + 0.25));
                moveHands(grab, 0.55, dt);
                const b = wrapped.get(grab.giftId)?.body;
                if (b) {
                    // How far from upright it is, in degrees (tests check it's carried, not dangled).
                    const up = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
                    canvas.dataset.holdTilt = String(Math.round((Math.acos(Math.max(-1, Math.min(1, up.y))) * 180) / Math.PI));
                }
            }
            const now = performance.now();
            for (const [id, r] of remoteOwned) {
                // Gifts someone else is moving: follow what their screen sends, smoothed between updates.
                const b = wrapped.get(id)?.body;
                if (!b) { remoteOwned.delete(id); continue; }
                if (now - r.at > 2500) { releaseRemote(id, false); continue; } // they went quiet
                b.position.x += (r.p.x - b.position.x) * 0.4;
                b.position.y += (r.p.y - b.position.y) * 0.4;
                b.position.z += (r.p.z - b.position.z) * 0.4;
                b.quaternion.slerp(r.q, 0.4, b.quaternion);
                b.velocity.setZero();
                b.angularVelocity.setZero();
                lastTouch = t;
            }
            world.step(1 / 60, dt, 4);
            // Backstop: nothing keeps twitching (and costing battery) long after anyone touched the table.
            if (!grab && remoteOwned.size === 0 && t - lastTouch > 6000) for (const w of wrapped.values()) w.body.sleep();
            sendPoses(t);
            for (const [id, w] of wrapped) {
                // Knocked off the table (another gift shoved it over the edge): you see it fall, and as it
                // reaches the rug it drops back onto the pile (by whoever's screen knocked it off).
                // Off: well below the tabletop, or beside the table and below its top (a big gift lying
                // on the rug sits higher than a small one, and it used to stay there).
                const bp = w.body.position;
                const beside = Math.abs(bp.x) > tableHW + 0.05 || Math.abs(bp.z) > tableHD + 0.05;
                if ((bp.y < (TABLE_TOP + FLOOR) / 2 || (beside && bp.y < TABLE_TOP)) && grab?.giftId !== id && !remoteOwned.has(id)) {
                    mine.add(id);
                    w.body.position.set(w.home.x, w.hk + 2.2, w.home.z);
                    w.body.velocity.setZero();
                    w.body.angularVelocity.setZero();
                    w.body.quaternion.setFromEuler(0, w.rotY, 0);
                    w.body.wakeUp();
                }
                syncWrapped(w);
                // A gift bag's tissue paper flutters while it moves.
                const speed = w.body.angularVelocity.length() + w.body.velocity.length() * 0.5;
                w.inner.traverse(c => { if (c.userData.tissue) c.rotation.z = Math.sin(t / 45) * Math.min(0.45, speed * 0.06); });
            }
        }
        for (const [thiefId, th] of thefts) {
            const p = pawns.get(thiefId);
            const o = opened.get(th.giftId);
            if (!p) {
                thefts.delete(thiefId);
                theftGone(th);
                continue;
            }
            const u = (t - th.t0) / THEFT_MS;
            const f = theftAt(u, th.flair);
            if (u < THEFT_GRAB) steerTheft(thiefId, th, 1.15 * p.group.scale.x, t);
            else placeReach(th); // their seat may have moved
            th.at = t;
            // Round the table (never over it), and facing the way it's going.
            const clear = 0.55 * p.group.scale.x;
            // Over from where they stood (they may have walked off after their cursor); back to their seat.
            const from = u < THEFT_GRAB && th.fromTurn ? walkAt(th.seat, th.fromTurn, tableHW, tableHD, clear) : null;
            const at = (k: number) => from
                ? aroundTable(from, th.reach, k, tableHW, tableHD, clear, th.turn - th.fromTurn)
                : aroundTable(th.seat, th.reach, k, tableHW, tableHD, clear, th.turn);
            const here = at(f.travel);
            p.group.position.set(here.x, th.seat.y, here.z);
            const ahead = f.facing === 'seat' ? at(f.travel - 0.02) : at(Math.min(1, f.travel + 0.02));
            const victimPos = pawns.get(th.victimId)?.group.position;
            const d = f.travel >= 0.99 && f.facing === 'victim' && victimPos
                ? { x: victimPos.x - here.x, z: victimPos.z - here.z }
                : { x: ahead.x - here.x, z: ahead.z - here.z };
            const spin = f.facing === 'table' ? 0 : turnTo(p.yaw, Math.atan2(d.x, d.z));
            applyPose(p, { ...f.pose, spin });
            if (!th.reacted && u >= THEFT_GRAB) {
                // The grab: the one robbed takes it (toppling, fainting…), and the others react (now, even while reactions are held).
                th.reacted = true;
                // Where they went for it, for tests (whatever frames a busy page got to draw on the way).
                canvas.dataset.grabReach = `${th.reach.x.toFixed(3)} ${th.reach.z.toFixed(3)}`;
                const waiting = held;
                held = null;
                reactToSteal(thiefId, th.victimId, th.flair);
                held = waiting;
            }
            if (o) {
                o.anim = null;
                if (f.carrying) {
                    o.group.position.copy(p.group.position).add(new THREE.Vector3(0, (figureTop(p.figure) + 0.3 + f.pose.y + f.giftLift) * p.group.scale.y, 0));
                    o.group.rotation.x = f.giftSpin;
                    // Snatched from a way off: it flies over into their hands (a quick arc).
                    th.grabbedAt ??= t;
                    const k = Math.min(1, (t - th.grabbedAt) / 240);
                    if (k < 1) o.group.position.lerpVectors(th.giftFrom, o.group.position, k * (2 - k)).y += Math.sin(Math.PI * k) * 0.4;
                } else o.group.position.copy(th.giftFrom);
                viewChanged = true; // the item over it follows (TableView re-projects)
                // A gift stolen over and over: smoke off it, then a glow, then sparks.
                const heat = th.flair.heat;
                if (heat > 0 && t - th.smokeAt > (heat >= 2 ? 90 : 160)) {
                    th.smokeAt = t;
                    fx.puff('smoke', o.group.position, th.rnd, t);
                    if (heat >= 3) fx.puff('spark', o.group.position, th.rnd, t);
                }
                if (heat >= 2) {
                    th.glow ??= (() => {
                        const g = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff7a1a', transparent: true, opacity: 0.25, depthWrite: false }));
                        scene.add(g);
                        return g;
                    })();
                    th.glow.position.copy(o.group.position);
                    (th.glow.material as THREE.MeshBasicMaterial).opacity = (heat >= 3 ? 0.32 : 0.22) + Math.sin(t / 70) * 0.06;
                }
            }
            if (u >= 1) {
                thefts.delete(thiefId);
                p.group.position.copy(th.seat);
                p.live = true;
                if (o) o.group.rotation.x = 0;
                theftGone(th);
                // The steal that locks it: a victory dance, back home.
                if (th.flair.dance) startEmote(thiefId, 'dance');
                // Set down in front of them.
                if (o) o.anim = { from: o.group.position.clone(), to: o.target.clone(), t0: t, dur: 420, arc: 0.3 };
                viewChanged = true;
            }
            dirty = true;
        }
        for (const o of opened.values()) {
            if (!o.anim) continue;
            stepGift(o, t);
            viewChanged = true; // the item over it rides along
        }
        if (trashMoving) trashMoving = drawTrash(t);
        if (strains.size) drawStrains(t);
        if (shocks.size) drawShocks(t);
        animatePawns(t);
        renderer.render(scene, camera);
        if (viewChanged) {
            viewChanged = false;
            handlers.onView?.(userMoved);
        }
    };
    // A frame that throws must not stop the table for good (three.js schedules the next frame only after
    // this one returns): say so once, and carry on with the next frame.
    let tickFailed = false;
    renderer.setAnimationLoop(t => {
        try {
            tick(t);
        } catch (e) {
            if (!tickFailed) console.error('table frame', e);
            tickFailed = true;
            dirty = true;
        }
    });
    // The context came back after being lost (three.js sets itself up again): draw it all afresh.
    const onRestored = () => { dirty = true; viewChanged = true; };
    canvas.addEventListener('webglcontextrestored', onRestored);

    const api: TableScene = {
        update,
        emote: startEmote,
        strain,
        holdReactions(on) {
            if (on && !held) held = [];
            else if (!on && held) {
                const waiting = held;
                held = null;
                for (const [id, kind, toward] of waiting) startEmote(id, kind, toward);
            }
        },
        steal(giftId, fromId, toId, flair) {
            const look = flair ?? PLAIN_FLAIR;
            const thief = pawns.get(toId), victim = pawns.get(fromId), o = opened.get(giftId);
            if (!thief || !victim || !o || reducedMotion) {
                // No room to run (or reduced motion): the reactions, in place.
                reactToSteal(toId, fromId, look);
                startEmote(toId, 'sneak');
                return;
            }
            // Their seat, even if they'd walked off after their cursor: they set off from where they are, and come back to it.
            const seat = thief.home.clone();
            const fromTurn = thief.walk?.turn ?? 0;
            thief.walk = null;
            thief.stride = 0;
            // Toward their cursor, if it's live; else beside the one robbed, a step round toward the thief's side of them.
            // Which of the two is settled here, for the whole steal.
            const byCursor = reachByCursor(toId);
            const to = byCursor ?? besideVictim({ x: seat.x, z: seat.z }, { x: victim.group.position.x, z: victim.group.position.z }, 1.15 * thief.group.scale.x);
            const goal = new THREE.Vector3(to.x, seat.y, to.z);
            // The shorter way round (from where they're standing), and that's the way they keep to.
            const turn = turnBetween(seat, goal, fromTurn);
            const now = performance.now();
            thief.emote = null;
            thief.queued = null;
            thefts.set(toId, {
                giftId, victimId: fromId, t0: now, seat, reach: goal.clone(), giftFrom: (o.anim?.from ?? o.group.position).clone(), reacted: false,
                byCursor: !!byCursor, fromTurn, goal, goalTurn: turn, turn, r: Math.hypot(goal.x, goal.z), at: now,
                flair: look, rnd: seededRandom(hashString(`${giftId}:${fromId}:${toId}`)), smokeAt: 0, glow: null,
            });
            reactions = [...reactions, `${toId}:steal`].slice(-12);
            canvas.dataset.reactions = reactions.join(' ');
            // How this one goes, for tests to read.
            canvas.dataset.stealFlair = `${look.getaway} ${look.reaction} ${look.crowd} heat${look.heat}${look.dance ? ' dance' : ''}${look.gag ? ` ${look.gag}` : ''}`;
            dirty = true;
        },
        setLookTarget(playerId, target) {
            if (!pawns.has(playerId)) return; // watchers have no seat
            let g = looks.get(playerId);
            if (!g) looks.set(playerId, (g = new Gaze()));
            g.set(target, performance.now());
            dirty = true;
        },
        lookOf(playerId) {
            return pawns.get(playerId)?.look ?? null;
        },
        figureOf(playerId) {
            return pawns.get(playerId)?.figure ?? null;
        },
        pawnAt(playerId) {
            const p = pawns.get(playerId)?.group.position;
            return p ? { x: p.x, z: p.z } : null;
        },
        setFaces(on) {
            faces = on;
            for (const p of pawns.values()) p.neck.traverse(c => { if (c.userData.face) c.visible = on; });
            dirty = true;
            dirty = true;
        },
        resize(w, h) {
            width = Math.max(1, w);
            height = Math.max(1, h);
            renderer.setSize(width, height, false);
            frame(!userMoved);
        },
        pick(x, y) {
            const hit = pickHit(x, y);
            if (!hit) return null;
            return hit.giftId ? { giftId: hit.giftId } : { playerId: hit.playerId };
        },
        project(x, y, z) {
            const v = new THREE.Vector3(x, y, z).project(camera);
            return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height, behind: v.z > 1 };
        },
        screenOf(giftId) {
            const w = wrapped.get(giftId);
            if (!w) return null;
            const mid = w.outer.position.clone().project(camera);
            const bow = w.outer.localToWorld(new THREE.Vector3(0, w.hk / 2 + 0.12 * w.k, 0)).project(camera);
            const px = (v: THREE.Vector3) => ({ x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height });
            const m = px(mid), b = px(bow);
            return { x: m.x, y: m.y, bowX: b.x, bowY: b.y };
        },
        shake(giftId) {
            // Your own shake: it hops on your screen and everyone sees that (someone else's arrives the same way).
            const w = wrapped.get(giftId);
            if (!w || grab?.giftId === giftId) return; // you're already shaking it yourself
            if (remoteOwned.has(giftId)) return; // someone else has it
            mine.add(giftId);
            // Picked up and given a shake: a hop and a tumble.
            const m = w.body.mass;
            w.body.wakeUp();
            w.body.applyImpulse(new CANNON.Vec3((Math.random() - 0.5) * m * 2, m * 6.5, (Math.random() - 0.5) * m * 2));
            w.body.angularVelocity.set(0, (Math.random() - 0.5) * 6, 0); // a hop with a twist: it lands upright
            lastTouch = performance.now();
            dirty = true;
        },
        remote(playerId, msg) {
            // Where they point is where they look: at the gift under it, or loosely toward the point.
            const look = lookFromPresence(msg);
            if (look !== undefined) {
                const gifts = [...wrapped].map(([id, w]): [string, number, number] => [id, w.body.position.x, w.body.position.z])
                    .concat([...opened].filter(([, o]) => o.group.visible).map(([id, o]) => [id, o.group.position.x, o.group.position.z]));
                const giftId = look?.giftId ?? (look?.p ? giftNear(look.p, gifts) : undefined);
                api.setLookTarget(playerId, look && { ...look, giftId, loose: !giftId });
            }
            // They're moving it now: their screen runs it (unless it's in your hands).
            const claim = (id: string) => (grab?.giftId === id ? null : holdForRemote(id, playerId));
            if (msg.kind === 'grab' && msg.giftId) claim(msg.giftId);
            for (const pose of msg.poses ?? []) {
                const prevAt = remoteOwned.get(pose.id)?.at;
                const r = claim(pose.id);
                if (!r) continue;
                // Their screen runs it, so it doesn't hit anything here: hear it land when it stops falling.
                const dt = Math.max(0.02, (performance.now() - (prevAt ?? performance.now())) / 1000);
                const vy = r.vy === undefined ? 0 : (pose.p[1] - r.p.y) / dt;
                if ((r.vy ?? 0) < -1.5 && vy > -0.4) heard(pose.id, -(r.vy ?? 0) * 0.8, pose.p[1] < TABLE_TOP - 0.3);
                r.vy = vy;
                r.p.set(...pose.p);
                r.q.set(...pose.q);
                if (pose.rest) {
                    // Its final place: exactly there, then it's an ordinary resting gift again.
                    const b = wrapped.get(pose.id)!.body;
                    b.position.set(...pose.p);
                    b.quaternion.set(...pose.q);
                    if (!wrapped.get(pose.id)!.soft) upright(b.quaternion); // (pages from before gifts stayed upright could send a tilt)
                    restPoses.set(pose.id, pose);
                    releaseRemote(pose.id, true);
                }
            }
            dirty = true;
        },
        clearToLift(giftId) {
            const w = wrapped.get(giftId);
            if (!w || grab?.giftId === giftId || remoteOwned.has(giftId) || mine.has(giftId)) return false;
            const reach = (o: Wrapped) => Math.max(o.half[0], o.half[2]);
            for (const [id, o] of wrapped) {
                if (id === giftId) continue;
                const dx = o.body.position.x - w.body.position.x, dz = o.body.position.z - w.body.position.z;
                // Footprints touching (with a little room for the shake's swing): it would knock it.
                if (Math.hypot(dx, dz) < reach(w) + reach(o) + 0.2) return false;
            }
            return true;
        },
        poseOf(giftId) {
            const b = wrapped.get(giftId)?.body;
            return b ? poseOf(giftId, b, false) : null;
        },
        restingPoseOf(giftId) {
            const b = wrapped.get(giftId)?.body;
            return b && b.sleepState === CANNON.Body.SLEEPING ? poseOf(giftId, b, true) : null;
        },
        worldOf(giftId) {
            const w = wrapped.get(giftId);
            if (w) return [w.body.position.x, w.body.position.y + w.hk / 2, w.body.position.z];
            const o = opened.get(giftId);
            return o ? [o.group.position.x, o.group.position.y + 0.6, o.group.position.z] : null;
        },
        setRestPoses(poses) {
            for (const pose of poses) {
                restPoses.set(pose.id, pose);
                const b = wrapped.get(pose.id)?.body;
                if (!b || mine.has(pose.id) || remoteOwned.has(pose.id)) continue;
                b.position.set(...pose.p);
                b.quaternion.set(...pose.q);
                if (!wrapped.get(pose.id)?.soft) upright(b.quaternion);
                b.velocity.setZero();
                b.angularVelocity.setZero();
                b.sleep();
            }
            dirty = true;
        },
        highlight(ids) {
            highlighted = ids;
            outline();
        },
        swapArcs(giftA, giftB) {
            if (reducedMotion) return;
            if (!swapArcs(opened.get(giftA), opened.get(giftB))) {
                delete canvas.dataset.swapArcs;
                return;
            }
            canvas.dataset.swapArcs = `${giftA} ${giftB}`;
            dirty = true;
        },
        boomerang() {
            if (fling) return;
            if (reducedMotion) { canvas.dataset.boomerang = 'back'; return; }
            const group = buildBoomerang();
            scene.add(group);
            glide = null;
            fling = { start: performance.now(), group, swing: !userMoved, fromP: camera.position.clone(), target: controls.target.clone() };
            dirty = true;
        },
        resetView() {
            glide = null;
            beforeFocus = null;
            frame(true);
        },
        orbitBy(turn, zoom = 1) {
            // From where a glide that's under way is heading, so quick presses add up.
            const fromT = glide?.orbit ? glide.toT.clone() : controls.target.clone();
            const fromP = glide?.orbit ? glide.toP.clone() : camera.position.clone();
            const s = new THREE.Spherical().setFromVector3(fromP.clone().sub(fromT));
            s.theta -= turn;
            s.radius = Math.min(controls.maxDistance, Math.max(controls.minDistance, s.radius * zoom));
            beforeFocus = null;
            userMoved = true;
            glideTo(fromT, new THREE.Vector3().setFromSpherical(s).add(fromT), undefined, { ms: 380 });
            viewChanged = true;
        },
        sweep() {
            if (reducedMotion) return;
            // Where the starting view is; the camera starts a third of the way round and higher up.
            const toT = controls.target.clone(), toP = camera.position.clone();
            const s = new THREE.Spherical().setFromVector3(toP.clone().sub(toT));
            const end = s.clone();
            s.theta += 0.95;
            s.phi = Math.max(controls.minPolarAngle, s.phi - 0.35);
            s.radius *= 1.12;
            camera.position.setFromSpherical(s).add(toT);
            camera.lookAt(toT);
            glideTo(toT, new THREE.Vector3().setFromSpherical(end).add(toT), undefined, { ms: 2200 });
        },
        focus(giftId) {
            if (!giftId) {
                if (!beforeFocus) return;
                glideTo(beforeFocus.t, beforeFocus.p);
                userMoved = beforeFocus.moved;
                beforeFocus = null;
                return;
            }
            const at = api.worldOf(giftId);
            if (!at) return;
            if (!beforeFocus) beforeFocus = { t: controls.target.clone(), p: camera.position.clone(), moved: userMoved };
            // Over the gift (kept over the table), at the angle you were looking from but no flatter
            // than the starting view, close enough that it fills a good part of the screen.

            const w = wrapped.get(giftId);
            // Aimed at its middle (bow included); an opened gift's item floats above its box.
            const aim = (a: [number, number, number]) => new THREE.Vector3(
                Math.max(-tableHW * 0.9, Math.min(tableHW * 0.9, a[0])),
                w ? w.body.position.y + 0.15 * w.k : 0.5,
                Math.max(-tableHD * 0.9, Math.min(tableHD * 0.9, a[2])),
            );
            const toT = aim(at);
            const dir = camera.position.clone().sub(controls.target);
            const flat = Math.hypot(dir.x, dir.z) || 1;
            const angle = Math.max(Math.atan2(dir.y, flat), ELEVATION);
            // Its size (bow included) fills about a third of the view's height.
            const span = w ? 2 * Math.max(...w.half) + 0.4 * w.k : 1.4;
            const dist = Math.max(controls.minDistance, span / (0.35 * 2 * Math.tan((camera.fov * Math.PI) / 360)));
            const toP = toT.clone().add(new THREE.Vector3((dir.x / flat) * Math.cos(angle) * dist, Math.sin(angle) * dist, (dir.z / flat) * Math.cos(angle) * dist));
            userMoved = true;
            glideTo(toT, toP, { giftId, aim, off: toP.clone().sub(toT), last: at });
        },
        tip(giftId, rad) {
            const b = wrapped.get(giftId)?.body;
            if (!b) return;
            b.quaternion.copy(new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(1, 0, 0), rad).mult(b.quaternion));
            b.position.y += 0.3;
            b.wakeUp();
            lastTouch = performance.now();
            dirty = true;
        },
        tiltOf(giftId) {
            const b = wrapped.get(giftId)?.body;
            if (!b) return null;
            const up = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0));
            return (Math.acos(Math.max(-1, Math.min(1, up.y))) * 180) / Math.PI;
        },
        setPointMode(on) {
            pointMode = on;
            setPointing(on || pointKey || pointing);
        },
        setCanHandle(on) {
            canHandle = on;
            if (on) return;
            // Your turn ended with a gift in hand: let it go (it lands, and everyone sees where).
            if (grab) releaseGrab();
            if (press?.giftId) press = { ...press, giftId: null, point: null };
        },
        setHandlers(h) {
            handlers = h;
        },
        dispose() {
            renderer.setAnimationLoop(null);
            fx.clear();
            canvas.removeEventListener('webglcontextrestored', onRestored);
            stopThemeWatch();
            controls.dispose();
            canvas.removeEventListener('pointerdown', onDown, { capture: true });
            canvas.removeEventListener('pointerleave', onLeave);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', onBlur);
            window.clearTimeout(longPress);
            cancelAnimationFrame(moveFrame);
            drop(staticGroup);
            disposeFigureScene(scene, kit, [...mats.values(), ...patternMats.values(), steelMat, underMat, outlineMat, selectedMat, shadowMat, hitMat]);
            renderer.dispose();
            // And give the browser its WebGL context back now (it holds only so many; past that it drops the oldest).
            renderer.forceContextLoss();
        },
    };
    return api;
}
