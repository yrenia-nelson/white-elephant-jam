import * as THREE from 'three';

/**
 * Curling ribbon: a few springy corkscrew tails from the bow, across the top and over the edge. As
 * geometry around the bow's knot (y = 0 there, a size-1 gift); the table and the 3D unwrap each
 * give it their own material. `reach`: how far out the tails go before they drop.
 */
export function curlGeometries(reach: number, drop: number): THREE.BufferGeometry[] {
    return [0.5, 2.6, 4.3].map((a, n) => {
        const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        const side = new THREE.Vector3(-dir.z, 0, dir.x);
        const len = reach * (0.85 + n * 0.12);
        const pts: THREE.Vector3[] = [];
        const N = 40, turns = 5 + n;
        for (let i = 0; i <= N; i++) {
            const t = i / N;
            // Out across the top, then over the edge and down; coiling all the way, tighter at the end.
            const out = len * Math.min(1, t * 1.25);
            const down = -0.02 - Math.max(0, t - 0.75) * 4 * drop;
            const r = 0.055 * (1 - t * 0.4);
            const ang = t * turns * Math.PI * 2;
            pts.push(dir.clone().multiplyScalar(out).addScaledVector(side, Math.cos(ang) * r).add(new THREE.Vector3(0, down + Math.sin(ang) * r, 0)));
        }
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.018, 4);
    });
}
