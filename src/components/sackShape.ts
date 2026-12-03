import * as THREE from 'three';

/**
 * A paper lunch sack's body: wider at the bottom than the top (`taper` is the top's width over the
 * bottom's), standing on y = 0. Shared by the table and the 3D unwrap so the sack is the same in both.
 */
export function sackGeometry(w: number, h: number, d: number, taper: number) {
    // A four-sided cylinder turned an eighth is a square frustum; scaled to the sack's width and depth.
    const g = new THREE.CylinderGeometry(taper / Math.SQRT2, 1 / Math.SQRT2, h, 4, 1);
    g.rotateY(Math.PI / 4);
    g.scale(w, 1, d);
    g.translate(0, h / 2, 0);
    return g;
}

/** How far out the sack's front is at height y (its sides lean in toward the top). */
export const sackFrontAt = (d: number, h: number, taper: number, y: number) => (d / 2) * (1 - (1 - taper) * Math.min(1, Math.max(0, y / h)));
/** The closed sack is narrower at the top, where it's folded; opened, the top's unrolled and wider. */
export const SACK_TAPER = { closed: 0.78, open: 0.88 } as const;
