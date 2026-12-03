import * as THREE from 'three';

/**
 * A paper lunch sack. Its bottom is a flat rectangle; closed, its top is pinched flat (front and back
 * pressed together, the side gussets tucked in) and rolled down a couple of times, so it tapers from
 * a box at the bottom to a thin ridge at the roll. Opened (for lunch), the roll's undone and the
 * mouth is pulled open into a rectangle again.
 *
 * `sackBody` is that shape as one geometry whose top can be moved (the 3D unwrap opens it), shared
 * by the table and the unwrap so it's the same in both. Sizes at size 1, standing on y = 0, open at
 * the top (the mouth is drawn separately).
 */
export type SackPose = {
    /** How tall the bag is to its top edge (or to the roll, closed). */
    h: number;
    /** How deep its top is, front to back: nearly nothing pinched shut, the bag's depth pulled open. */
    topD: number;
    /** How wide its top is (a pinched top spreads a touch, the gussets folded in). */
    topW: number;
};

export function sackBody(w: number, d: number, pose: SackPose) {
    const geo = new THREE.BufferGeometry();
    // Four sides and the bottom, as separate triangles (flat-shaded, like everything on the table).
    const pos = new THREE.BufferAttribute(new Float32Array(10 * 3 * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    const set = (p: SackPose) => {
        const b = [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2]];
        const t = [[-p.topW / 2, p.h, p.topD / 2], [p.topW / 2, p.h, p.topD / 2], [p.topW / 2, p.h, -p.topD / 2], [-p.topW / 2, p.h, -p.topD / 2]];
        const tris: number[][][] = [];
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            tris.push([b[i], b[j], t[j]], [b[i], t[j], t[i]]);
        }
        tris.push([b[0], b[3], b[2]], [b[0], b[2], b[1]]);
        let k = 0;
        for (const tri of tris) for (const v of tri) pos.setXYZ(k++, v[0], v[1], v[2]);
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
    };
    set(pose);
    return { geo, set };
}

/** Where the sack's front is at height y (it leans back toward a pinched top). */
export const sackFrontAt = (d: number, pose: SackPose, y: number) => {
    const f = Math.min(1, Math.max(0, y / pose.h));
    return (d / 2) * (1 - f) + (pose.topD / 2) * f;
};
/** How far the front leans back (radians), for things stuck on it. */
export const sackLean = (d: number, pose: SackPose) => Math.atan((d - pose.topD) / 2 / pose.h);

/** Closed (pinched and rolled down), and opened (unrolled, its mouth pulled open). */
export const sackPose = (w: number, d: number, h: number, open: number): SackPose => {
    const e = Math.min(1, Math.max(0, open));
    return { h: h * (0.82 + 0.18 * e), topD: d * (0.1 + 0.85 * e), topW: w * (1.04 - 0.06 * e) };
};
/** The roll at a closed sack's top: its radius, shrinking to nothing as it's unrolled. */
export const sackRoll = (open: number) => 0.075 * (1 - Math.min(1, Math.max(0, open)));

/**
 * A gift bag's tissue paper: crumpled tufts filling the top and a few sheet corners sticking up out
 * of them, in white and soft pink. Positions are for the table's bag (0.85 wide, 0.5 deep, its top at
 * y = 0.95); the table and the unwrap both draw these.
 */
export type TissueBit = { kind: 'tuft' | 'corner'; x: number; y: number; z: number; s: [number, number, number]; rot: [number, number, number]; color: string };
export const BAG_TISSUE: readonly TissueBit[] = [
    { kind: 'tuft', x: -0.24, y: 0.98, z: 0.04, s: [1.25, 0.75, 0.9], rot: [0.3, 0.5, 0.1], color: '#ffffff' },
    { kind: 'tuft', x: 0.02, y: 1.02, z: -0.06, s: [1.35, 0.85, 0.95], rot: [0.1, 1.2, -0.2], color: '#ffe3ec' },
    { kind: 'tuft', x: 0.26, y: 0.98, z: 0.05, s: [1.15, 0.7, 0.85], rot: [-0.2, 0.3, 0.3], color: '#ffffff' },
    { kind: 'tuft', x: -0.05, y: 0.97, z: 0.12, s: [1.1, 0.6, 0.7], rot: [0.5, -0.4, 0], color: '#fff6f8' },
    { kind: 'corner', x: -0.16, y: 1.1, z: -0.02, s: [1, 1, 0.35], rot: [0.05, 0.6, 0.35], color: '#ffffff' },
    { kind: 'corner', x: 0.14, y: 1.13, z: 0.02, s: [1, 1, 0.35], rot: [-0.08, -0.5, -0.3], color: '#ffd9e4' },
    { kind: 'corner', x: 0.32, y: 1.06, z: -0.08, s: [0.8, 0.8, 0.35], rot: [0.1, 0.9, -0.55], color: '#ffffff' },
];
/** The shape of each bit (at size 1): a crumpled tuft, or a sheet's corner (a thin pyramid). */
export const tissueGeometry = (kind: TissueBit['kind']) =>
    kind === 'tuft' ? new THREE.IcosahedronGeometry(0.13, 0) : new THREE.ConeGeometry(0.15, 0.3, 4);
