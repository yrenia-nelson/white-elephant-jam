import * as THREE from 'three';
import type { PatternKind } from './giftLook';

/**
 * Wrapping paper for the 3D table and the 3D unwrap: the same six patterns the 2D art draws
 * (GiftArt's PatternDef), as a small repeating texture, and a way to lay it on a shape so the
 * pattern stays square on every face (a box's faces have different sizes, so their own UVs would
 * stretch it).
 */

/** How much of a size-1 gift one repeat of the pattern covers (world units). */
export const PATTERN_TILE = 0.34;

const TILE_PX = 128;
const textures = new Map<string, THREE.CanvasTexture>();

/** One repeat of a pattern, drawn on a canvas: the paper's color with the pattern's color on it. */
function drawTile(ctx: CanvasRenderingContext2D, kind: PatternKind, bg: string, fg: string) {
    const s = TILE_PX;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = fg;
    ctx.strokeStyle = fg;
    switch (kind) {
        case 'stripes': {
            // Diagonal stripes, seamless at the edges (each drawn three times, shifted by a tile).
            ctx.lineWidth = s * 0.16;
            for (const off of [-s, 0, s]) for (const k of [0, 0.5]) {
                ctx.beginPath();
                ctx.moveTo(off + k * s - s * 0.1, s * 1.1);
                ctx.lineTo(off + k * s + s * 1.1, -s * 0.1);
                ctx.stroke();
            }
            break;
        }
        case 'dots':
            for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) {
                ctx.beginPath();
                ctx.arc(x * s, y * s, s * 0.1, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
        case 'stars':
            for (const [cx, cy, r] of [[0.28, 0.3, 0.16], [0.75, 0.74, 0.13]]) {
                ctx.beginPath();
                for (let i = 0; i < 10; i++) {
                    const a = -Math.PI / 2 + (i * Math.PI) / 5;
                    const rr = (i % 2 ? r * 0.45 : r) * s;
                    ctx.lineTo(cx * s + Math.cos(a) * rr, cy * s + Math.sin(a) * rr);
                }
                ctx.closePath();
                ctx.fill();
            }
            break;
        case 'zigzag':
            ctx.lineWidth = s * 0.07;
            ctx.lineJoin = 'miter';
            for (const y of [0.3, 0.8]) {
                ctx.beginPath();
                for (let i = 0; i <= 4; i++) ctx.lineTo((i / 4) * s, (y + (i % 2 ? -0.13 : 0.13)) * s);
                ctx.stroke();
            }
            break;
        case 'plaid':
            ctx.globalAlpha = 0.7;
            ctx.fillRect(0, s * 0.36, s, s * 0.2);
            ctx.fillRect(s * 0.36, 0, s * 0.2, s);
            ctx.globalAlpha = 0.35;
            ctx.fillRect(0, s * 0.82, s, s * 0.06);
            ctx.fillRect(s * 0.82, 0, s * 0.06, s);
            ctx.globalAlpha = 1;
            break;
        case 'confetti':
            for (const [x, y, rot] of [[0.2, 0.2, 0.35], [0.65, 0.6, -0.5], [0.3, 0.75, 1.1]]) {
                ctx.save();
                ctx.translate(x * s, y * s);
                ctx.rotate(rot);
                ctx.fillRect(-s * 0.08, -s * 0.035, s * 0.16, s * 0.07);
                ctx.restore();
            }
            for (const [x, y] of [[0.72, 0.22], [0.12, 0.55], [0.88, 0.9]]) {
                ctx.beginPath();
                ctx.arc(x * s, y * s, s * 0.04, 0, Math.PI * 2);
                ctx.fill();
            }
            break;
    }
}

/** The paper's texture (made once per paper and pattern, and kept). */
export function paperTexture(kind: PatternKind, bg: string, fg: string): THREE.CanvasTexture {
    const key = `${kind}|${bg}|${fg}`;
    let t = textures.get(key);
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = c.height = TILE_PX;
    const ctx = c.getContext('2d');
    if (ctx) drawTile(ctx, kind, bg, fg);
    t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    textures.set(key, t);
    return t;
}

/**
 * The same shape with texture coordinates laid out from its own corners: each face takes the pattern
 * straight on, from whichever side it mostly faces, one repeat per PATTERN_TILE. (It comes back
 * unindexed: corners shared by faces facing different ways need their own coordinates.)
 */
export function boxProjectUVs(src: THREE.BufferGeometry, tile = PATTERN_TILE): THREE.BufferGeometry {
    const geo = src.index ? src.toNonIndexed() : src.clone();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = new Float32Array(pos.count * 2);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
        n.subVectors(c, b).cross(a.clone().sub(b)).normalize();
        const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
        for (let k = 0; k < 3; k++) {
            const p = [a, b, c][k];
            const [u, v] = ax >= ay && ax >= az ? [p.z, p.y] : ay >= az ? [p.x, p.z] : [p.x, p.y];
            uv[(i + k) * 2] = u / tile;
            uv[(i + k) * 2 + 1] = v / tile;
        }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
}

/**
 * Texture coordinates for a sheet of paper that moves (the 3D unwrap's cloth): taken from where each
 * point starts, wrapped round the gift, so the pattern rides along as it tears off. Each point goes
 * by the side it's on (the largest of its distances from the middle, as on a box).
 */
export function restUVs(rest: Float32Array, center: [number, number, number], half: [number, number, number], tile = PATTERN_TILE): Float32Array {
    const n = rest.length / 3;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
        const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
        const dx = Math.abs(x - center[0]) / half[0], dy = Math.abs(y - center[1]) / half[1], dz = Math.abs(z - center[2]) / half[2];
        const [u, v] = dy >= dx && dy >= dz ? [x, z] : dx >= dz ? [z, y] : [x, y];
        uv[i * 2] = u / tile;
        uv[i * 2 + 1] = v / tile;
    }
    return uv;
}
