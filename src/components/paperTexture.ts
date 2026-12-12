import * as THREE from 'three';
import type { PatternKind } from './giftLook';
import { pixelRatio } from './gpuBudget';

/**
 * Wrapping paper for the 3D table and the 3D unwrap: the same six patterns the 2D art draws
 * (GiftArt's PatternDef), as a small repeating texture, and a way to lay it on a shape so the
 * pattern stays square on every face (a box's faces have different sizes, so their own UVs would
 * stretch it).
 */

/** How much of a size-1 gift one repeat of the pattern covers (world units). */
export const PATTERN_TILE = 0.34;

const textures = new Map<string, THREE.CanvasTexture>();

/** One repeat of a pattern, drawn on a canvas: the paper's color with the pattern's color on it. */
function drawTile(ctx: CanvasRenderingContext2D, kind: PatternKind, bg: string, fg: string) {
    const s = ctx.canvas.width;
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
    // A repeat on a close-up box spans about 135 pixels at 2x, more at the near edge.
    // Keep the smaller tile at the weak-device cap (1.5x) and below.
    c.width = c.height = pixelRatio() > 1.5 ? 256 : 128;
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

/** A round gift stands up, except for a poster tube lying on its side. */
type RoundWrap = { radius: number; horizontal?: boolean };

/**
 * The unwrap's cloth keeps its starting UVs as it tears. At a fold the same cloth point
 * needs different coordinates on each face. Split only those vertices for drawing, keeping
 * the simulation's original point numbers and recording which point each extra vertex follows.
 */
export function projectCloth(geo: THREE.BufferGeometry, round?: RoundWrap): number[] {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const index = geo.index!;
    const copies: number[] = [];
    const uv: number[] = [];
    const vertices = new Int32Array(pos.count * 3).fill(-1);
    const corner = (i: number, face: number, u: number, v: number) => {
        const point = index.getX(i);
        const key = point * 3 + face;
        let vertex = vertices[key];
        if (vertex === -1) {
            vertex = point;
            if (uv[point * 2] !== undefined) {
                vertex = pos.count + copies.length;
                copies.push(point);
            }
            vertices[key] = vertex;
            uv[vertex * 2] = u;
            uv[vertex * 2 + 1] = v;
        }
        index.setX(i, vertex);
    };

    if (round) {
        // Whole repeats around the body. A triangle straddling the circular seam must take
        // the short way around it, or all the stripes get squeezed into that one triangle.
        const repeats = Math.round(2 * Math.PI * round.radius / PATTERN_TILE);
        const turns = new Float32Array(pos.count);
        for (let p = 0; p < pos.count; p++) {
            const across = round.horizontal ? pos.getY(p) - round.radius : pos.getX(p);
            turns[p] = Math.atan2(across, pos.getZ(p)) / (2 * Math.PI);
        }
        for (let i = 0; i < index.count; i += 3) {
            const a = turns[index.getX(i)], b = turns[index.getX(i + 1)], c = turns[index.getX(i + 2)];
            const seam = Math.max(a, b, c) - Math.min(a, b, c) > 0.5;
            for (let k = i; k < i + 3; k++) {
                const p = index.getX(k);
                const offset = seam && turns[p] < 0 ? 1 : 0;
                const along = round.horizontal ? pos.getX(p) : pos.getY(p);
                corner(k, offset, (turns[p] + offset) * repeats, along / PATTERN_TILE);
            }
        }
    } else {
        // Each box triangle lies in one plane. Choose that plane for all three corners.
        for (let i = 0; i < index.count; i += 3) {
            const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
            const side = pos.getX(a) === pos.getX(b) && pos.getX(a) === pos.getX(c);
            const top = pos.getY(a) === pos.getY(b) && pos.getY(a) === pos.getY(c);
            for (let k = i; k < i + 3; k++) {
                const p = index.getX(k);
                const u = side ? pos.getZ(p) : pos.getX(p);
                const v = top ? pos.getZ(p) : pos.getY(p);
                corner(k, side ? 0 : top ? 1 : 2, u / PATTERN_TILE, v / PATTERN_TILE);
            }
        }
    }
    if (copies.length) {
        const expanded = new THREE.BufferAttribute(new Float32Array((pos.count + copies.length) * 3), 3);
        expanded.copyArray(pos.array);
        copies.forEach((point, i) => expanded.copyAt(pos.count + i, pos, point));
        geo.setAttribute('position', expanded);
    }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return copies;
}
