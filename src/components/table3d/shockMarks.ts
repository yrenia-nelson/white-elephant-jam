import * as THREE from 'three';
import { EYE, FACE, onHead, type MeshKit } from './pawn';

/**
 * Shocked (the one being robbed, as it's snatched): a big comic "!" pops up over their head, a burst of
 * spiky lines flashes round it, and tears well up in their eyes and run down their cheeks (`buildTears`,
 * on the face itself). Like the heavy-shake strain, but alarmed. Plain meshes (no outlines kit), so the table and the steal splash's cutscene can both
 * put it on a figure: `shockPose` runs it on, `ms` from when it popped.
 */
export type Shock = { group: THREE.Group; bang: THREE.Group; lines: THREE.Mesh[] };

// A new mark for each steal, with shapes and colors cached only for this scene.
function markKit({ markShapes: geos, markColors: flats }: MeshKit['assets']) {
    const flat = (color: string) => {
        let m = flats.get(color);
        if (!m) flats.set(color, (m = new THREE.MeshBasicMaterial({ color })));
        return m;
    };
    const geo = <T extends THREE.BufferGeometry>(key: string, make: () => T): T => {
        let g = geos.get(key) as T | undefined;
        if (!g) {
            geos.set(key, (g = make()));
            g.userData.shared = true;
        }
        return g;
    };
    return { flat, geo };
}
const INK = '#1f1813', GOLD = '#ffd23f', SWEAT = '#8fd3ff';

/**
 * Built at a figure's head height (`top`: the top of its head or hat, in its own units). `aside`: off to
 * that side of the head (screen units, - is left), level with it, instead of over it (for a figure holding
 * something up over its head).
 */
export function buildShock(assets: MeshKit['assets'], top: number, aside = 0): Shock {
    const { flat, geo } = markKit(assets);
    const group = new THREE.Group();
    group.position.y = top + 0.05;
    group.scale.setScalar(1.5);
    const inner = new THREE.Group();
    inner.position.set(aside, aside ? -0.55 : 0, 0);
    group.add(inner);
    // The "!": a gold bar and dot, each over a slightly bigger dark one (its outline), just behind.
    const bang = new THREE.Group();
    bang.position.y = 0.55;
    for (const [color, grow, z] of [[INK, 0.05, -0.02], [GOLD, 0, 0]] as const) {
        const bar = new THREE.Mesh(geo(`bar${grow}`, () => new THREE.BoxGeometry(0.16 + grow, 0.42 + grow, 0.04)), flat(color));
        bar.position.set(0, 0.12, z);
        const dot = new THREE.Mesh(geo(`dot${grow}`, () => new THREE.SphereGeometry(0.1 + grow / 2, 12, 8)), flat(color));
        dot.scale.z = 0.35;
        dot.position.set(0, -0.22, z);
        bang.add(bar, dot);
    }
    inner.add(bang);
    // Spiky lines round it (the burst).
    const lines = [0, 1, 2, 3, 4, 5].map(i => {
        const m = new THREE.Mesh(geo('line', () => new THREE.BoxGeometry(0.05, 0.2, 0.03)), flat(INK));
        const a = Math.PI * (0.05 + i * 0.18);
        m.position.set(Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.4, 0);
        m.rotation.z = a - Math.PI / 2;
        inner.add(m);
        return m;
    });
    group.traverse(o => { o.raycast = () => undefined; });
    return { group, bang, lines };
}

/** It, `ms` after it popped (`fade` 1 to 0 to take it away). */
export function shockPose(s: Shock, ms: number, fade = 1) {
    // Pops up big, overshoots, settles; then quivers.
    const k = Math.min(1, ms / 220);
    const pop = k < 1 ? 1.45 * Math.sin((k * Math.PI) / 2) : 1 + 0.12 * Math.max(0, 1 - (ms - 220) / 300);
    s.bang.scale.setScalar(Math.max(0.01, pop * fade));
    s.bang.rotation.z = Math.sin(ms / 45) * 0.09 * Math.min(1, ms / 300);
    // The burst flashes out, then pulses.
    const out = Math.min(1, ms / 160);
    const pulse = 0.7 + 0.3 * Math.abs(Math.sin(ms / 95));
    s.lines.forEach((m, i) => m.scale.set(fade, Math.max(0.01, out * pulse * fade * (i % 2 ? 0.8 : 1)), fade));
}

/** Tears on a face: one at the outer corner of each eye. */
export type Tears = { drops: THREE.Group[] };

/**
 * Tears for a figure's face (`face`: the group its eyes are in, pawn.ts), sitting on it, so they turn
 * and go with the head. Each a little drop, pointed end up, with a dark edge.
 */
export function buildTears(assets: MeshKit['assets'], face: THREE.Object3D): Tears {
    const { flat, geo } = markKit(assets);
    const drops = [-1, 1].map(side => {
        const d = new THREE.Group();
        d.userData.side = side;
        for (const [color, grow, z] of [[INK, 0.02, -0.01], [SWEAT, 0, 0]] as const) {
            const ball = new THREE.Mesh(geo(`tear${grow}`, () => new THREE.SphereGeometry(0.065 + grow, 12, 8)), flat(color));
            ball.scale.z = 0.4;
            ball.position.z = z;
            const tip = new THREE.Mesh(geo(`tip${grow}`, () => new THREE.ConeGeometry(0.063 + grow, 0.11 + grow * 2, 12)), flat(color));
            tip.scale.z = 0.4;
            tip.position.set(0, 0.075, z);
            d.add(ball, tip);
        }
        d.traverse(o => { o.raycast = () => undefined; });
        face.add(d);
        return d;
    });
    return { drops };
}

/** Takes them off the face. */
export function tearsGone(t: Tears) {
    for (const d of t.drops) d.removeFromParent();
}

/**
 * Them, `ms` after they started (`fade` 1 to 0 takes them away): each wells up at the outer corner of
 * its eye, then runs down the cheek, faster as it goes, and drips off the bottom of the face. Over and over.
 */
export function tearsPose(t: Tears, ms: number, fade = 1) {
    const top = FACE.pitch + EYE.pitch - 0.1, bottom = FACE.pitch - FACE.b - 0.04;
    t.drops.forEach((d, i) => {
        const side = d.userData.side as number;
        const ph = (ms / 760 + i * 0.37) % 1;
        // Welling up (the first quarter), then running down.
        const well = Math.min(1, ph / 0.25);
        const run = Math.max(0, (ph - 0.25) / 0.75) ** 1.6;
        const yaw = side * (EYE.yaw + 0.1 + run * 0.1);
        const pitch = top + (bottom - top) * run;
        d.position.copy(onHead(yaw, pitch, 1.09));
        d.rotation.set(-pitch, yaw, 0, 'YXZ');
        d.scale.set(1, 1 + run * 0.35, 1).multiplyScalar(Math.max(0.01, (0.35 + 0.65 * well) * (1 - Math.max(0, ph - 0.85) / 0.15) * fade));
    });
}

const q = new THREE.Quaternion();
/** Turns it to face the camera, whichever way its figure's turned. */
export function shockFace(s: Shock, camera: THREE.Camera) {
    if (!s.group.parent) return;
    s.group.parent.getWorldQuaternion(q).invert();
    s.group.quaternion.copy(q.multiply(camera.quaternion));
}
