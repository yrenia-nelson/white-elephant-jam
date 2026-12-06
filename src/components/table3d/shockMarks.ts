import * as THREE from 'three';

/**
 * Shocked (the one being robbed, as it's snatched): a big comic "!" pops up over their head, a burst of
 * spiky lines flashes round it, and a couple of nervous sweat drops fly. Like the heavy-shake strain,
 * but alarmed. Plain meshes (no outlines kit), so the table and the steal splash's cutscene can both
 * put it on a figure: `shockPose` runs it on, `ms` from when it popped.
 */
export type Shock = { group: THREE.Group; bang: THREE.Group; lines: THREE.Mesh[]; drops: THREE.Group[] };

const flat = (color: string) => new THREE.MeshBasicMaterial({ color });
const INK = '#1f1813', GOLD = '#ffd23f', SWEAT = '#8fd3ff';

/**
 * Built at a figure's head height (`top`: the top of its head or hat, in its own units). `aside`: off to
 * that side of the head (screen units, - is left), level with it, instead of over it (for a figure holding
 * something up over its head).
 */
export function buildShock(top: number, aside = 0): Shock {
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
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16 + grow, 0.42 + grow, 0.04), flat(color));
        bar.position.set(0, 0.12, z);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.1 + grow / 2, 12, 8), flat(color));
        dot.scale.z = 0.35;
        dot.position.set(0, -0.22, z);
        bang.add(bar, dot);
    }
    inner.add(bang);
    // Spiky lines round it (the burst).
    const lines = [0, 1, 2, 3, 4, 5].map(i => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.03), flat(INK));
        const a = Math.PI * (0.05 + i * 0.18);
        m.position.set(Math.cos(a) * 0.45, 0.5 + Math.sin(a) * 0.4, 0);
        m.rotation.z = a - Math.PI / 2;
        inner.add(m);
        return m;
    });
    const drops = [0, 1].map(() => {
        const d = new THREE.Group();
        d.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), flat(SWEAT)));
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.12, 8), flat(SWEAT));
        tip.position.y = 0.08;
        d.add(tip);
        inner.add(d);
        return d;
    });
    group.traverse(o => { o.raycast = () => undefined; });
    return { group, bang, lines, drops };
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
    s.drops.forEach((d, i) => {
        const ph = ((ms / 640) + i / 2) % 1;
        const side = i ? 1 : -1;
        // Flicked off up by the "!", out and away (clear of the face below).
        d.position.set(side * (0.38 + ph * 0.35), 0.5 + Math.sin(ph * Math.PI) * 0.22 - ph * 0.12, 0.05);
        d.rotation.z = side * (0.4 + ph);
        d.scale.setScalar(Math.max(0.01, (1 - ph * 0.6) * fade));
    });
}

const q = new THREE.Quaternion();
/** Turns it to face the camera, whichever way its figure's turned. */
export function shockFace(s: Shock, camera: THREE.Camera) {
    if (!s.group.parent) return;
    s.group.parent.getWorldQuaternion(q).invert();
    s.group.quaternion.copy(q.multiply(camera.quaternion));
}
