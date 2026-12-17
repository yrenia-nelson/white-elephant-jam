/**
 * The rest of the room, far off past the rug: a sofa behind the far side of the table (with a side
 * table and a lamp), and an armchair off each end, all facing the table. Plain boxes and cylinders with
 * the scene's outlines, static (no physics), in the room's colours (darker in the evening theme).
 *
 * Out of everyone's way: past the rug (`rug`: how far its edge is from the table's, each way), so
 * beyond where anyone stands or walks round the table, and clear of a big party's heaps of emptied boxes
 * (trash.ts: off the corners, or in a line just behind the far row on a phone).
 */
import * as THREE from 'three';
import type { RoomStyle } from '../../../shared/protocol';

type Kit = {
    mesh: (shape: THREE.BufferGeometry, color: string, outline?: number, grounded?: boolean) => THREE.Mesh;
};

/** Each room's upholstery and wood. */
const COLOURS: Record<RoomStyle, { sofa: string; cushion: string; chair: string; chairCushion: string; wood: string; shade: string }> = {
    classic: { sofa: '#4f7cac', cushion: '#6a95c2', chair: '#d9a441', chairCushion: '#e8bd62', wood: '#8a5a3b', shade: '#f4e3b5' },
    winter: { sofa: '#8c2f39', cushion: '#a8434d', chair: '#2f5d50', chairCushion: '#3f7565', wood: '#7a4a2e', shade: '#f6ead0' },
    hearthside: { sofa: '#8b4a2b', cushion: '#a45c37', chair: '#6b4e3d', chairCushion: '#82604b', wood: '#5c3a24', shade: '#f2d9a6' },
    midnight: { sofa: '#3b3f6b', cushion: '#4c5185', chair: '#5a4a7a', chairCushion: '#6e5d93', wood: '#4a3a30', shade: '#e9e2c8' },
};

const darker = (hex: string) => `#${new THREE.Color(hex).multiplyScalar(0.62).getHexString()}`;

/** How far past the rug's edge the armchairs stand, and the sofa (further: on a phone a big party's boxes heap up just behind the far row). */
export const FURNITURE_GAP = 1.15, SOFA_GAP = 2.1;

/**
 * Where each piece stands (its middle on the floor, in table coordinates, +z toward you) and which
 * way it faces (radians about y; 0 faces +z). Plain numbers, so a test can check they're clear.
 */
export function furnitureSpots(hw: number, hd: number, rug: { x: number; z: number }) {
    const backZ = -(hd + rug.z + SOFA_GAP);
    const sideX = hw + rug.x + FURNITURE_GAP;
    return {
        sofa: { x: 0, z: backZ, turn: 0, w: 3.4, d: 1.15 },
        sideTable: { x: 2.35, z: backZ + 0.05, turn: 0, w: 0.7, d: 0.7 },
        chairs: [
            { x: -sideX, z: 0, turn: Math.PI / 2, w: 1.35, d: 1.15 },
            { x: sideX, z: 0, turn: -Math.PI / 2, w: 1.35, d: 1.15 },
        ],
    };
}

/** A box standing on the floor: `w` wide (x), `h` tall, `d` deep (z), its base at y. */
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);

export function buildFurniture(kit: Kit, hw: number, hd: number, rug: { x: number; z: number }, floor: number, style: RoomStyle, dark: boolean): THREE.Group {
    const room = new THREE.Group();
    room.name = 'furniture';
    const c0 = COLOURS[style];
    const c = dark ? Object.fromEntries(Object.entries(c0).map(([k, v]) => [k, k === 'shade' ? v : darker(v)])) as typeof c0 : c0;
    const part = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => {
        const m = kit.mesh(geo, color, 1.04, true);
        m.position.set(x, y, z);
        return m;
    };

    /** A sofa or an armchair: `w` wide, facing +z, its middle at the origin. */
    const seat = (w: number, d: number, cushions: number, body: string, cushion: string) => {
        const g = new THREE.Group();
        const arm = 0.22, backD = 0.26, baseH = 0.38, legH = 0.08;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(part(box(0.1, legH, 0.1), c.wood, sx * (w / 2 - 0.12), 0, sz * (d / 2 - 0.12)));
        g.add(part(box(w, baseH, d), body, 0, legH, 0));
        g.add(part(box(w, 0.62, backD), body, 0, legH + baseH, -d / 2 + backD / 2));
        for (const sx of [-1, 1]) g.add(part(box(arm, 0.3, d), body, sx * (w / 2 - arm / 2), legH + baseH, 0));
        const inner = w - 2 * arm, cw = inner / cushions;
        for (let i = 0; i < cushions; i++) {
            const x = -inner / 2 + cw * (i + 0.5);
            g.add(part(box(cw - 0.04, 0.14, d - backD - 0.06), cushion, x, legH + baseH, backD / 2));
            g.add(part(box(cw - 0.08, 0.42, 0.16), cushion, x, legH + baseH + 0.12, -d / 2 + backD + 0.06));
        }
        return g;
    };

    const spots = furnitureSpots(hw, hd, rug);
    const sofa = seat(spots.sofa.w, spots.sofa.d, 3, c.sofa, c.cushion);
    sofa.position.set(spots.sofa.x, floor, spots.sofa.z);
    sofa.rotation.y = spots.sofa.turn;
    room.add(sofa);
    for (const s of spots.chairs) {
        const chair = seat(s.w, s.d, 1, c.chair, c.chairCushion);
        chair.position.set(s.x, floor, s.z);
        chair.rotation.y = s.turn;
        room.add(chair);
    }

    // The side table, and a lamp on it.
    const t = spots.sideTable;
    const side = new THREE.Group();
    side.add(part(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 12).translate(0, 0.03, 0), c.wood, 0, 0.6, 0));
    side.add(part(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 8).translate(0, 0.3, 0), c.wood, 0, 0, 0));
    side.add(part(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 12).translate(0, 0.02, 0), c.wood, 0, 0, 0));
    side.add(part(new THREE.CylinderGeometry(0.04, 0.06, 0.42, 8).translate(0, 0.21, 0), '#c9b27c', 0, 0.66, 0));
    side.add(part(new THREE.CylinderGeometry(0.16, 0.26, 0.3, 12, 1, true).translate(0, 0.15, 0), c.shade, 0, 1.0, 0));
    side.position.set(t.x, floor, t.z);
    room.add(side);
    return room;
}
