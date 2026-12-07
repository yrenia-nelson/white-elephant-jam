import * as THREE from 'three';

/**
 * The little extras a steal kicks up at the table (stealFlair.ts says which): dust behind a sprinting
 * thief, skid marks on the rug, smoke and sparks off a gift that's been stolen too often, a glow round
 * it, and the onlookers' props (a tub of popcorn, a phone that flashes). Plain meshes on shared
 * geometry, each with its own material (they fade on their own); all gone by `clear()`.
 * Randomness comes from the caller's seeded generator, so a steal kicks up the same each time.
 */
export type PuffKind = 'dust' | 'skid' | 'smoke' | 'spark' | 'flash';

type Puff = { mesh: THREE.Mesh; t0: number; life: number; vel: THREE.Vector3; grow: number; from: number; kind: PuffKind };
type Prop = { group: THREE.Group; t0: number; until: number; flashes: number[]; flashed: number };

const ball = new THREE.SphereGeometry(1, 10, 8);
const disc = new THREE.CircleGeometry(1, 16);
const STYLE: Record<PuffKind, { color: string; life: number; size: number; opacity: number }> = {
    dust: { color: '#d8c3a0', life: 650, size: 0.16, opacity: 0.75 },
    skid: { color: '#3b2a20', life: 1600, size: 0.12, opacity: 0.5 },
    smoke: { color: '#9a9a9a', life: 1300, size: 0.14, opacity: 0.55 },
    spark: { color: '#ffd23f', life: 420, size: 0.05, opacity: 1 },
    flash: { color: '#ffffff', life: 220, size: 0.35, opacity: 0.9 },
};

export function makeStealFx(scene: THREE.Scene) {
    const puffs: Puff[] = [];
    const props: Prop[] = [];

    const puff = (kind: PuffKind, at: THREE.Vector3, rnd: () => number, t: number) => {
        const st = STYLE[kind];
        const mat = new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: st.opacity, depthWrite: false });
        const mesh = new THREE.Mesh(kind === 'skid' ? disc : ball, mat);
        mesh.position.copy(at);
        const size = st.size * (0.7 + rnd() * 0.6);
        if (kind === 'skid') {
            mesh.rotation.x = -Math.PI / 2;
            mesh.position.y += 0.012;
            mesh.scale.set(size * 1.8, size * 0.6, 1);
        } else mesh.scale.setScalar(size);
        mesh.renderOrder = 3;
        scene.add(mesh);
        const a = rnd() * Math.PI * 2;
        const vel = kind === 'spark' ? new THREE.Vector3(Math.cos(a) * 2.2, 1.5 + rnd() * 1.5, Math.sin(a) * 2.2)
            : kind === 'smoke' ? new THREE.Vector3((rnd() - 0.5) * 0.3, 0.9 + rnd() * 0.4, (rnd() - 0.5) * 0.3)
            : kind === 'dust' ? new THREE.Vector3((rnd() - 0.5) * 0.6, 0.35 + rnd() * 0.3, (rnd() - 0.5) * 0.6)
            : new THREE.Vector3();
        puffs.push({ mesh, t0: t, life: st.life, vel, grow: kind === 'dust' || kind === 'smoke' ? 2.2 : kind === 'flash' ? 1.8 : 1, from: size, kind });
    };

    /** A prop in someone's hands (on their rig, in front of them, about chest height) for `ms`; a phone flashes at `flashes` (ms in). */
    const prop = (kind: 'popcorn' | 'phone', rig: THREE.Object3D, top: number, t: number, ms: number) => {
        const group = new THREE.Group();
        if (kind === 'popcorn') {
            const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.3, 12), new THREE.MeshLambertMaterial({ color: '#e23b3b' }));
            const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.15, 0.1, 12), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
            stripe.position.y = 0.02;
            group.add(tub, stripe);
            const corn = new THREE.MeshLambertMaterial({ color: '#fff2b3' });
            for (let i = 0; i < 7; i++) {
                const k = new THREE.Mesh(ball, corn);
                k.scale.setScalar(0.06);
                k.position.set(Math.cos(i * 0.9) * 0.09 * (i % 3), 0.17 + (i % 2) * 0.03, Math.sin(i * 0.9) * 0.09 * (i % 3));
                group.add(k);
            }
        } else {
            const phone = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.03), new THREE.MeshLambertMaterial({ color: '#222831' }));
            phone.rotation.x = -0.2;
            group.add(phone);
        }
        group.position.set(0, top * 0.55, 0.42);
        rig.add(group);
        props.push({ group, t0: t, until: t + ms, flashes: kind === 'phone' ? [0.34 * ms, 0.6 * ms] : [], flashed: 0 });
        return group;
    };

    const at = new THREE.Vector3();
    const noRnd = () => 0.5;
    /** Moves it all along; true while anything's still showing. */
    const step = (t: number) => {
        for (let i = puffs.length - 1; i >= 0; i--) {
            const p = puffs[i];
            const k = (t - p.t0) / p.life;
            if (k >= 1 || k < 0) {
                p.mesh.removeFromParent();
                (p.mesh.material as THREE.Material).dispose();
                puffs.splice(i, 1);
                continue;
            }
            const dt = 0.016;
            p.mesh.position.addScaledVector(p.vel, dt);
            if (p.kind === 'spark') p.vel.y -= 6 * dt;
            if (p.kind !== 'skid') p.mesh.scale.setScalar(p.from * (1 + (p.grow - 1) * k));
            (p.mesh.material as THREE.MeshBasicMaterial).opacity = STYLE[p.kind].opacity * (1 - k);
        }
        for (let i = props.length - 1; i >= 0; i--) {
            const p = props[i];
            while (p.flashed < p.flashes.length && t >= p.t0 + p.flashes[p.flashed]) {
                p.group.getWorldPosition(at);
                at.y += 0.2;
                puff('flash', at, noRnd, t);
                p.flashed++;
            }
            if (t >= p.until || !p.group.parent) {
                drop(p.group);
                props.splice(i, 1);
            }
        }
        return puffs.length > 0 || props.length > 0;
    };

    const drop = (g: THREE.Object3D) => {
        g.removeFromParent();
        g.traverse(o => {
            if (!(o instanceof THREE.Mesh)) return;
            if (o.geometry !== ball && o.geometry !== disc) o.geometry.dispose();
            (o.material as THREE.Material).dispose();
        });
    };

    const clear = () => {
        for (const p of puffs) { p.mesh.removeFromParent(); (p.mesh.material as THREE.Material).dispose(); }
        puffs.length = 0;
        for (const p of props) drop(p.group);
        props.length = 0;
    };

    return { puff, prop, step, clear, get count() { return puffs.length + props.length; } };
}
export type StealFx = ReturnType<typeof makeStealFx>;
