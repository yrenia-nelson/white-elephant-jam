import type * as THREE from 'three';

export type FlyingGift = {
    group: THREE.Group;
    /** Moving to its place: an arc over (`arc` high); `swerve`, a curve out to the side as well (a boomerang swap's), and `twirl` turns as it goes. */
    anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; arc: number; swerve?: number; twirl?: number; baseY?: number } | null;
};

/** Bend the two flights already started by the change of owner. */
export function swapArcs(a?: FlyingGift, b?: FlyingGift): boolean {
    if (!a?.anim || !b?.anim) return false;
    // Each gift's local perpendicular already reverses with its direction of travel.
    const bend = (anim: NonNullable<FlyingGift['anim']>, group: THREE.Group) => {
        const far = anim.from.distanceTo(anim.to);
        anim.dur = Math.max(anim.dur, 1100);
        anim.arc = Math.max(0.8, anim.arc * 0.6);
        anim.swerve = Math.min(2.5, 0.6 + far * 0.3);
        anim.twirl = Math.PI * 4;
        anim.baseY = group.rotation.y;
    };
    bend(a.anim, a.group);
    bend(b.anim, b.group);
    return true;
}

/** Move an open gift and its attached item along the arc, settling at the exact target. */
export function stepGift(o: FlyingGift, t: number) {
    if (!o.anim) return;
    const p = Math.min(1, (t - o.anim.t0) / o.anim.dur);
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    o.group.position.lerpVectors(o.anim.from, o.anim.to, e);
    o.group.position.y += Math.sin(Math.PI * p) * o.anim.arc;
    if (o.anim.swerve) {
        // Out to the side of the straight line between, and back: two of them swerve opposite ways and pass.
        const dx = o.anim.to.x - o.anim.from.x, dz = o.anim.to.z - o.anim.from.z, len = Math.hypot(dx, dz) || 1;
        const side = Math.sin(Math.PI * p) * o.anim.swerve;
        o.group.position.x += (-dz / len) * side;
        o.group.position.z += (dx / len) * side;
    }
    if (o.anim.twirl) o.group.rotation.y = (o.anim.baseY ?? 0) + o.anim.twirl * e;
    if (p >= 1) {
        if (o.anim.twirl) o.group.rotation.y = o.anim.baseY ?? 0;
        o.group.position.copy(o.anim.to);
        o.anim = null;
    }
}
