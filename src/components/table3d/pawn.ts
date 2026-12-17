/**
 * A player's figure in 3D, the same wherever it's drawn (the table, the steal cutscene, the dev room's
 * gallery): a soft capsule body and a round head in their colour, a cream face window with two pill
 * eyes, and their own look (figureLook.ts): build, hat, scarf, accessory, a face detail.
 *
 * `facing` turns to face somewhere; `rig` hops, squashes and leans about the feet; `neck` turns and
 * tilts the head. Hats and earmuffs ride on the neck (they move with the head); scarves and bow ties on
 * the rig; face details sit with the face (hidden with it).
 */
import * as THREE from 'three';
import { PAWN, figureTop, type FigureLook } from './figureLook';
import type { Pose } from './emotes';

export const OUTLINE = '#2b2118';
export const HEAD_R = PAWN.headR;

/** What a figure is drawn with: a coloured, flat-shaded shape with an outline, and plain materials. */
export type MeshKit = {
    assets: ReturnType<typeof figureAssets>;
    mesh: (shape: THREE.BufferGeometry, color: string, outline?: number, grounded?: boolean) => THREE.Mesh;
    mat: (color: string) => THREE.Material;
};

/** A kit of its own (the table scene brings its own, which can also thicken outlines when selected). */
export function simpleKit(): MeshKit {
    const mats = new Map<string, THREE.Material>();
    const mat = (color: string) => {
        let m = mats.get(color);
        if (!m) mats.set(color, (m = new THREE.MeshLambertMaterial({ color, flatShading: true })));
        return m;
    };
    const outlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
    const mesh = (shape: THREE.BufferGeometry, color: string, outline = 1.06, grounded = false) => {
        const m = new THREE.Mesh(shape, mat(color));
        if (outline) {
            const o = new THREE.Mesh(shape, outlineMat);
            o.scale.setScalar(outline);
            if (grounded) {
                shape.computeBoundingBox();
                const { min, max } = shape.boundingBox!;
                const h = max.y - min.y;
                const sy = (h - 0.004 + ((outline - 1) * h) / 2) / h;
                o.scale.y = sy;
                o.position.y = min.y + 0.004 - sy * min.y;
            }
            o.userData.outline = true;
            m.add(o);
        }
        return m;
    };
    return { mesh, mat, assets: figureAssets() };
}

/** A point on the head's surface: `yaw` right of the middle, `pitch` up, `out` times the radius. */
export const onHead = (yaw: number, pitch: number, out: number) =>
    new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(HEAD_R * out);

/**
 * The face window: a rounded-corner panel (a superellipse, `a` wide and `b` high, in radians) that
 * follows the curve of the head, in rings, so it never cuts into it.
 */
function facePanel(a: number, b: number, pitch: number, out: number) {
    const RINGS = 4, SEGS = 28, pos: number[] = [], idx: number[] = [];
    const c0 = onHead(0, pitch, out);
    pos.push(c0.x, c0.y, c0.z);
    for (let k = 1; k <= RINGS; k++) {
        for (let j = 0; j < SEGS; j++) {
            const th = (j / SEGS) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
            const x = Math.sign(c) * Math.abs(c) ** 0.5 * a * (k / RINGS);
            const y = Math.sign(sn) * Math.abs(sn) ** 0.5 * b * (k / RINGS);
            const v = onHead(x, pitch + y, out);
            pos.push(v.x, v.y, v.z);
        }
    }
    const at = (k: number, j: number) => (k === 0 ? 0 : 1 + (k - 1) * SEGS + (j % SEGS));
    for (let j = 0; j < SEGS; j++) idx.push(0, at(1, j), at(1, j + 1));
    for (let k = 1; k < RINGS; k++) for (let j = 0; j < SEGS; j++) idx.push(at(k, j), at(k + 1, j), at(k + 1, j + 1), at(k, j), at(k + 1, j + 1), at(k, j + 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}
export const FACE = { a: 0.66, b: 0.42, pitch: 0.06 };
/** The eyes sit this far either side of the middle of the face, and this far up. */
export const EYE = { yaw: 0.22, pitch: 0.12 };

/** One set per renderer. A pawn can leave the table while its siblings still need these. */
export function figureAssets() {
    const assets = {
        body: new THREE.CapsuleGeometry(0.4, 0.34, 3, 9),
        head: new THREE.IcosahedronGeometry(HEAD_R, 1),
        face: facePanel(FACE.a, FACE.b, FACE.pitch, 1.03),
        rim: facePanel(FACE.a + 0.08, FACE.b + 0.08, FACE.pitch, 1.015),
        ball: new THREE.SphereGeometry(1, 10, 8),
        lowBall: new THREE.IcosahedronGeometry(1, 0),
        eyeWhite: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
        eyeDark: new THREE.MeshBasicMaterial({ color: OUTLINE }),
        faceMat: new THREE.MeshLambertMaterial({ color: '#fff3df', flatShading: true }),
        blushMat: new THREE.MeshBasicMaterial({ color: '#ff8fa3', transparent: true, opacity: 0.75 }),
        // A dome over the top of the head (a beanie or a cap's crown), down to `deep` radians from the top.
        dome: (deep: number) => new THREE.SphereGeometry(HEAD_R * 1.07, 12, 6, 0, Math.PI * 2, 0, deep),
        // A stolen gift's shock marks and tears also come and go between frames.
        markShapes: new Map<string, THREE.BufferGeometry>(),
        markColors: new Map<string, THREE.MeshBasicMaterial>(),
    };
    for (const v of Object.values(assets)) if (v instanceof THREE.BufferGeometry) v.userData.shared = true;
    return assets;
}

/** Release each shape and material once, including cached ones no longer in the scene. */
export function disposeFigureScene(scene: THREE.Scene, { assets }: MeshKit, cached: Iterable<THREE.Material> = []) {
    const resources = new Set<THREE.BufferGeometry | THREE.Material>(cached);
    for (const v of Object.values(assets)) {
        if (v instanceof THREE.BufferGeometry || v instanceof THREE.Material) resources.add(v);
    }
    for (const g of assets.markShapes.values()) resources.add(g);
    for (const m of assets.markColors.values()) resources.add(m);
    scene.traverse(o => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points)) return;
        resources.add(o.geometry);
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) resources.add(m);
        if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const r of resources) r.dispose();
}

export type Figure = {
    facing: THREE.Group; rig: THREE.Group; neck: THREE.Group; eyes: THREE.Group[];
    /** The face window, eyes and face details (hidden when faces are off). */
    face: THREE.Group;
    look: FigureLook;
    /** Little floating mitts (only when asked for: the cutscene's figures grab things; the table's don't). */
    hands: THREE.Object3D[];
};

/**
 * A figure, standing at its origin and facing +z. Its hat, scarf and the rest come from `look`; the
 * parts of it are named for the scene to pose.
 */
export function buildFigure(kit: MeshKit, color: string, look: FigureLook, faces = true, withHands = false): Figure {
    const G = kit.assets;
    const { height: h, width: w } = look;
    const facing = new THREE.Group();
    const rig = new THREE.Group();
    // A squat capsule, standing on its base (its outline stays above the floor), stretched to their build.
    const body = kit.mesh(G.body, color, 1.06, true);
    body.scale.set(w, h, w);
    body.position.y = 0.57 * h;
    const neck = new THREE.Group();
    neck.position.y = PAWN.neckY * h;
    neck.rotation.order = 'YXZ'; // turn, then nod (as a head does), so looking aside and down stays level
    const head = kit.mesh(G.head, color, 1.07);
    head.position.y = PAWN.headUp;
    // The face: a cream window with a dark rim, set into the front of the head, and two calm dark pill
    // eyes with a glint. They blink, glance, and squash and stretch with the emotes.
    const rim = new THREE.Mesh(G.rim, G.eyeDark);
    const faceWindow = new THREE.Mesh(G.face, G.faceMat);
    const eyes = [-1, 1].map(side => {
        const eye = new THREE.Group();
        eye.userData.side = side;
        const dark = new THREE.Mesh(G.ball, G.eyeDark);
        dark.scale.set(0.045, 0.078, 0.02);
        const glint = new THREE.Mesh(G.ball, G.eyeWhite);
        glint.scale.setScalar(0.016);
        glint.position.set(0.014, 0.034, 0.016);
        eye.add(dark, glint);
        return eye;
    });
    const face = new THREE.Group();
    face.position.y = PAWN.headUp;
    face.add(rim, faceWindow, ...eyes, ...faceDetail(kit, look));
    face.visible = faces;
    face.userData.face = true;
    neck.add(head, face, ...earmuffs(kit, look));
    const hat = hatOf(kit, look, color);
    if (hat) {
        hat.position.y += PAWN.headUp;
        neck.add(hat);
    }
    rig.add(body, neck, ...neckwear(kit, look));
    const hands = withHands ? [-1, 1].map(side => {
        const mitt = kit.mesh(G.lowBall, color, 1.14);
        mitt.scale.set(0.16, 0.15, 0.15);
        mitt.userData.side = side;
        return mitt;
    }) : [];
    if (hands.length) rig.add(...hands);
    facing.add(rig);
    const f: Figure = { facing, rig, neck, eyes, face, look, hands };
    placeEyes(f, 0, 1);
    placeHands(f, 0, 0);
    return f;
}

/** The mitts: `up` 0 at its sides, 1 held up overhead; `reach` toward whoever it faces. */
export function placeHands(f: Figure, up: number, reach: number) {
    const { height: h, width: w } = f.look;
    const top = figureTop(f.look) + 0.06;
    for (const m of f.hands) {
        const side = m.userData.side as number;
        m.position.set(side * (0.5 * w + (0.26 - 0.5 * w) * up), 0.5 * h + (top - 0.5 * h) * up, 0.1 + 0.4 * reach);
    }
}

/** Eyes on the face: shifted `look` (radians) toward where they're looking, `open` 1 open, 0 shut. */
export function placeEyes(f: Pick<Figure, 'eyes'>, look: number, open: number) {
    for (const e of f.eyes) {
        const yaw = e.userData.side * EYE.yaw + look;
        e.position.copy(onHead(yaw, FACE.pitch + EYE.pitch, 1.045));
        e.rotation.set(-(FACE.pitch + EYE.pitch), yaw, 0, 'YXZ');
        e.scale.y = Math.max(0.1, open);
    }
}

/** Poses a figure (an emote's channels: see emotes.ts), turned `yaw` about the vertical. */
export function poseFigure(f: Figure, pose: Pose, yaw: number, eyeLook = 0) {
    f.facing.rotation.y = yaw + pose.spin;
    f.rig.position.y = pose.y;
    f.rig.position.z = pose.step;
    const w = 1 / Math.sqrt(pose.squash);
    f.rig.scale.set(w, pose.squash, w);
    f.rig.rotation.set(pose.lean, 0, pose.tilt);
    f.neck.rotation.set(pose.nod, pose.headTurn, pose.headTilt);
    placeEyes(f, eyeLook, pose.eyes);
}

/** Something placed at a point on the head (the face's frame), turned to sit flat on it. */
function onFace(m: THREE.Object3D, yaw: number, pitch: number, out: number) {
    m.position.copy(onHead(yaw, FACE.pitch + pitch, out));
    m.rotation.set(-(FACE.pitch + pitch), yaw, 0, 'YXZ');
    return m;
}

function faceDetail(kit: MeshKit, look: FigureLook): THREE.Object3D[] {
    const G = kit.assets;
    const out: THREE.Object3D[] = [];
    const dot = (yaw: number, pitch: number, sx: number, sy: number, material: THREE.Material, out2 = 1.04) => {
        const m = new THREE.Mesh(G.ball, material);
        m.scale.set(sx, sy, 0.012);
        return onFace(m, yaw, pitch, out2);
    };
    if (look.face === 'blush') for (const s of [-1, 1]) out.push(dot(s * 0.4, -0.06, 0.06, 0.035, G.blushMat));
    if (look.face === 'freckles') for (const s of [-1, 1]) for (const [y, p] of [[0.34, -0.02], [0.42, -0.06], [0.3, -0.09]]) out.push(dot(s * y, p, 0.012, 0.012, kit.mat('#a0522d')));
    if (look.face === 'brows') for (const s of [-1, 1]) {
        const b = dot(s * EYE.yaw, EYE.pitch + 0.17, 0.065, 0.016, G.eyeDark, 1.045);
        b.rotateZ(-s * 0.18);
        out.push(b);
    }
    if (look.face === 'mustache') for (const s of [-1, 1]) {
        const m = dot(s * 0.08, -0.13, 0.085, 0.03, G.eyeDark, 1.045);
        m.rotateZ(s * 0.25);
        out.push(m);
    }
    if (look.accessory === 'glasses') {
        const ring = new THREE.TorusGeometry(0.075, 0.014, 5, 14);
        for (const s of [-1, 1]) out.push(onFace(new THREE.Mesh(ring, G.eyeDark), s * EYE.yaw, EYE.pitch, 1.1));
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.014, 0.014), G.eyeDark);
        out.push(onFace(bridge, 0, EYE.pitch + 0.02, 1.1));
    }
    // Antlers come with a red nose.
    if (look.hat === 'antlers') {
        const nose = new THREE.Mesh(G.ball, kit.mat('#e53935'));
        nose.scale.setScalar(0.055);
        out.push(onFace(nose, 0, -0.04, 1.08));
    }
    return out;
}

/** The hat, in the head's frame (y 0 at the middle of the head), or null for none. */
function hatOf(kit: MeshKit, look: FigureLook, bodyColor: string): THREE.Group | null {
    const G = kit.assets;
    const c = look.hatColor;
    const g = new THREE.Group();
    const pompom = (y: number, color = '#fdfdfd', r = 0.085) => {
        const p = kit.mesh(G.lowBall, color, 1.12);
        p.scale.setScalar(r);
        p.position.y = y;
        return p;
    };
    switch (look.hat) {
        case 'none': return null;
        case 'beanie': {
            const dome = kit.mesh(G.dome(1.05), c, 1.04);
            const trim = c === '#f2f2f2' ? '#c0392b' : '#f2f2f2';
            const cuff = kit.mesh(new THREE.TorusGeometry(HEAD_R * 0.92, 0.065, 6, 16), trim, 1.05);
            cuff.rotation.x = Math.PI / 2;
            cuff.position.y = HEAD_R * 1.07 * Math.cos(1.05);
            g.add(dome, cuff, pompom(HEAD_R * 1.07 + 0.05, trim));
            break;
        }
        case 'topHat': {
            const dark = c === '#f2f2f2' || c === '#f4c542' ? '#2b2118' : c;
            const brim = kit.mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 16), dark, 1.04);
            brim.position.y = 0.3;
            const crown = kit.mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.4, 14), dark, 1.05);
            crown.position.y = 0.52;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(0.265, 0.265, 0.07, 14), kit.mat(dark === '#c0392b' ? '#f4c542' : '#c0392b'));
            band.position.y = 0.36;
            g.add(brim, crown, band);
            g.rotation.z = -0.12;
            break;
        }
        case 'party': {
            const cone = kit.mesh(new THREE.ConeGeometry(0.19, 0.46, 12), c, 1.06);
            cone.position.y = 0.52;
            const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.02, 4, 12), kit.mat('#fdfdfd'));
            stripe.rotation.x = Math.PI / 2;
            stripe.position.y = 0.5;
            g.add(cone, stripe, pompom(0.76, '#f4c542', 0.06));
            g.rotation.z = 0.18;
            g.position.x = -0.06;
            break;
        }
        case 'santa': {
            const cone = kit.mesh(new THREE.ConeGeometry(0.33, 0.52, 12), '#c0392b', 1.05);
            cone.position.y = 0.48;
            cone.rotation.z = 0.35;
            cone.position.x = -0.08;
            const fur = kit.mesh(new THREE.TorusGeometry(0.31, 0.07, 6, 16), '#fdfdfd', 1.04);
            fur.rotation.x = Math.PI / 2;
            fur.position.y = 0.26;
            const tip = pompom(0.66);
            tip.position.x = -0.27;
            g.add(cone, fur, tip);
            break;
        }
        case 'cap': {
            const dome = kit.mesh(G.dome(1.15), c, 1.04);
            const bill = kit.mesh(new THREE.BoxGeometry(0.4, 0.035, 0.28), c, 1.08);
            bill.position.set(0, HEAD_R * 1.07 * Math.cos(1.15) + 0.01, 0.36);
            bill.rotation.x = 0.12;
            g.add(dome, bill, pompom(HEAD_R * 1.07 + 0.01, c, 0.045));
            break;
        }
        case 'antlers': {
            const brown = '#8d6e63';
            const stick = new THREE.CylinderGeometry(0.025, 0.035, 0.34, 6);
            const twig = new THREE.CylinderGeometry(0.02, 0.028, 0.16, 6);
            for (const s of [-1, 1]) {
                const a = new THREE.Group();
                const main = kit.mesh(stick, brown, 1.15);
                main.position.y = 0.17;
                const side = kit.mesh(twig, brown, 1.15);
                side.position.set(s * 0.06, 0.2, 0);
                side.rotation.z = -s * 0.9;
                const top = kit.mesh(twig, brown, 1.15);
                top.position.set(-s * 0.04, 0.33, 0);
                top.rotation.z = s * 0.6;
                a.add(main, side, top);
                a.position.set(s * 0.17, 0.27, -0.02);
                a.rotation.z = -s * 0.35;
                g.add(a);
            }
            break;
        }
        case 'ears': {
            const ear = new THREE.ConeGeometry(0.12, 0.22, 4);
            for (const s of [-1, 1]) {
                const e = kit.mesh(ear, bodyColor, 1.1);
                e.position.set(s * 0.22, 0.33, 0);
                e.rotation.z = -s * 0.35;
                const inner = new THREE.Mesh(ear, kit.mat('#ffb3c1'));
                inner.scale.setScalar(0.55);
                inner.position.set(s * 0.215, 0.32, 0.05);
                inner.rotation.z = -s * 0.35;
                g.add(e, inner);
            }
            break;
        }
        case 'bow': {
            const loop = new THREE.ConeGeometry(0.1, 0.17, 4);
            const bow = new THREE.Group();
            for (const s of [-1, 1]) {
                const l = kit.mesh(loop, c, 1.1);
                l.rotation.z = s * Math.PI / 2;
                l.position.x = -s * 0.085;
                bow.add(l);
            }
            const knot = kit.mesh(G.lowBall, c, 1.15);
            knot.scale.setScalar(0.05);
            bow.add(knot);
            bow.position.set(0.17, 0.3, 0.06);
            bow.rotation.z = -0.5;
            g.add(bow);
            break;
        }
        case 'crown': {
            // A gold band with five points, a jewel in the hat colour at the front (only ever picked).
            const gold = '#f4c542';
            const band = kit.mesh(new THREE.CylinderGeometry(0.25, 0.23, 0.12, 14), gold, 1.06);
            band.position.y = 0.33;
            const point = new THREE.ConeGeometry(0.06, 0.14, 4);
            for (let i = 0; i < 5; i++) {
                const a = (i / 5) * Math.PI * 2;
                const p = kit.mesh(point, gold, 1.1);
                p.position.set(Math.sin(a) * 0.235, 0.45, Math.cos(a) * 0.235);
                g.add(p);
            }
            const jewel = kit.mesh(G.lowBall, c === gold ? '#c0392b' : c, 1.15);
            jewel.scale.setScalar(0.045);
            jewel.position.set(0, 0.33, 0.25);
            g.add(band, jewel);
            g.rotation.z = 0.1;
            break;
        }
    }
    return g;
}

/** Scarves and bow ties, on the body (in the rig's frame). */
function neckwear(kit: MeshKit, look: FigureLook): THREE.Object3D[] {
    const G = kit.assets;
    const { height: h, width: w } = look;
    const out: THREE.Object3D[] = [];
    // The capsule's top: its round end is centred at 0.74 h, radius 0.4 w across.
    const across = (y: number) => w * Math.sqrt(Math.max(0, 0.16 - ((y - 0.74 * h) / h) ** 2));
    if (look.scarf) {
        const y = 0.99 * h;
        const r = across(y);
        const wrap = kit.mesh(new THREE.TorusGeometry(r, 0.075, 6, 16), look.scarf, 1.06);
        wrap.rotation.x = Math.PI / 2;
        wrap.position.y = y;
        const tail = kit.mesh(new THREE.BoxGeometry(0.13, 0.34, 0.05), look.scarf, 1.06);
        tail.position.set(0.16 * w, y - 0.2, across(y - 0.2) + 0.05);
        tail.rotation.set(-0.15, 0, 0.12);
        out.push(wrap, tail);
    }
    if (look.accessory === 'bowtie') {
        const y = 0.97 * h;
        const tie = new THREE.Group();
        const wing = new THREE.ConeGeometry(0.075, 0.13, 4);
        for (const s of [-1, 1]) {
            const l = kit.mesh(wing, '#c0392b', 1.1);
            l.rotation.z = s * Math.PI / 2;
            l.position.x = -s * 0.07;
            tie.add(l);
        }
        const knot = kit.mesh(G.lowBall, '#c0392b', 1.15);
        knot.scale.setScalar(0.04);
        tie.add(knot);
        tie.position.set(0, y, across(y) + 0.03);
        out.push(tie);
    }
    return out;
}

/** Earmuffs, in the neck's frame (they move with the head). */
function earmuffs(kit: MeshKit, look: FigureLook): THREE.Object3D[] {
    if (look.accessory !== 'earmuffs') return [];
    const G = kit.assets;
    const band = kit.mesh(new THREE.TorusGeometry(HEAD_R * 1.08, 0.028, 5, 14, Math.PI), '#4a4a4a', 1.1);
    band.position.y = PAWN.headUp;
    const muffs: THREE.Object3D[] = [band];
    for (const s of [-1, 1]) {
        const m = kit.mesh(G.ball, look.hatColor === '#2b2118' ? '#e84393' : look.hatColor, 1.08);
        m.scale.set(0.08, 0.13, 0.13);
        m.position.set(s * HEAD_R * 1.05, PAWN.headUp, 0);
        muffs.push(m);
    }
    return muffs;
}
