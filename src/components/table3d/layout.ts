/**
 * Where everything sits on the 3D table, in world units (y up, the table top at y = 0, "you" toward +z,
 * i.e. toward the camera). Plain math with no three.js, so it can be unit-tested.
 */
import type { Gift, Player } from '../../../shared/protocol';
import type { WrapShape, WrapSize } from '../../../shared/wrap';

// Drawn a bit larger than life next to the table, so gifts stay legible.
export const SIZE_K: Record<WrapSize, number> = { pocket: 0.7, shoebox: 0.98, big: 1.25, huge: 1.55 };

/** Footprint (radius) and height of each shape at size 1, and whether something can rest on top of it. */
export const SHAPE_DIMS: Record<WrapShape, { r: number; h: number; stackable: boolean }> = {
    box: { r: 0.6, h: 0.75, stackable: true },
    flat: { r: 0.75, h: 0.3, stackable: true },
    tube: { r: 0.36, h: 1.3, stackable: false },
    bag: { r: 0.5, h: 1.0, stackable: false },
    lumpy: { r: 0.6, h: 0.88, stackable: false },
};

export type PileSpot = { giftId: string; shape: WrapShape; k: number; x: number; y: number; z: number; rotY: number };
export type SeatSpot = { playerId: string; x: number; z: number; angle: number; scale: number; ring: 0 | 1 };
export type TableLayout = {
    /** Table radius (it grows a little for big parties). */
    R: number;
    /** 13+ players: opened gifts ride on their holder's seat instead of sitting in front of it. */
    dense: boolean;
    seats: SeatSpot[];
    pile: PileSpot[];
    /** Where each player's opened gift sits (in front of them), by player id. */
    spots: Map<string, { x: number; z: number; angle: number }>;
    /** How far out the outermost seat is, for framing the camera. */
    extent: number;
};

const GOLDEN = 2.39996;

/** Seed from an id, so the same gift always lands the same way. */
const hash = (s: string) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return (h >>> 0) / 4294967296;
};

export function layoutTable(players: Pick<Player, 'id'>[], turnOrder: string[], gifts: Gift[], meId: string | null): TableLayout {
    const order = turnOrder.length ? turnOrder : players.map(p => p.id);
    const n = Math.max(1, order.length);
    const dense = n > 12;
    const twoRings = n > 20;
    const R = Math.max(4.2, 2.4 + n * 0.1);
    const me = Math.max(0, order.indexOf(meId ?? ""));

    const seatR = R + 0.85;
    const spacing = (2 * Math.PI * seatR) / n * (twoRings ? 2 : 1);
    const scale = Math.max(0.5, Math.min(1, spacing / 1.15));
    const seats: SeatSpot[] = order.map((playerId, i) => {
        // You sit at the front (toward the camera), everyone else around the table in turn order.
        const angle = Math.PI / 2 + ((i - me) / n) * Math.PI * 2;
        const ring: 0 | 1 = twoRings && (i - me + n) % 2 === 1 ? 1 : 0;
        const r = seatR + ring * 0.9 * scale;
        return { playerId, x: Math.cos(angle) * r, z: Math.sin(angle) * r, angle, scale, ring };
    });
    const spots = new Map<string, { x: number; z: number; angle: number }>();
    for (const s of seats) {
        const r = dense ? R + 0.85 + s.ring * 0.9 * s.scale : R - 0.6;
        spots.set(s.playerId, { x: Math.cos(s.angle) * r, z: Math.sin(s.angle) * r, angle: s.angle });
    }

    // The pile: biggest first at the middle, spiralling out; a gift lands on top of the boxes it overlaps
    // (soft or round things can't hold anything, so it slides off to the side instead).
    const wrapped = gifts.filter(g => !g.isUnwrapped && !g.ownerId);
    const pileScale = Math.max(0.45, Math.min(1, Math.sqrt(10 / Math.max(1, wrapped.length))));
    const sized = wrapped
        .map(g => ({ g, shape: (g.wrap?.shape ?? "box") as WrapShape, k: SIZE_K[g.wrap?.size ?? "shoebox"] * pileScale }))
        .sort((a, b) => b.k - a.k || a.g.id.localeCompare(b.g.id));
    const placed: Array<PileSpot & { r: number; top: number; stackable: boolean }> = [];
    // Keeps clear of the opened gifts around the edge (they sit at R - 0.6).
    const pileR = R * 0.46;
    sized.forEach(({ g, shape, k }, i) => {
        const dims = SHAPE_DIMS[shape];
        const r = dims.r * k;
        const jitter = hash(g.id);
        let best: { x: number; z: number; y: number } | null = null;
        for (let tryN = 0; tryN < 14 && !best; tryN++) {
            const t = Math.sqrt((i + 0.5 + tryN * 0.7) / Math.max(1, sized.length)) * pileR;
            const a = (i + tryN * 0.37) * GOLDEN + jitter * 0.6;
            const x = Math.cos(a) * t, z = Math.sin(a) * t * 0.9;
            let y = 0, blocked = false;
            for (const p of placed) {
                const d = Math.hypot(p.x - x, p.z - z);
                if (d < (p.r + r) * 0.85) {
                    if (!p.stackable || p.r < r * 0.7) blocked = true;
                    y = Math.max(y, p.top);
                }
            }
            if (!blocked && y < 2.4) best = { x, z, y };
        }
        if (!best) {
            // Room at the edge of the pile, on the table.
            const a = i * GOLDEN;
            best = { x: Math.cos(a) * pileR * 1.15, z: Math.sin(a) * pileR, y: 0 };
        }
        placed.push({ giftId: g.id, shape, k, ...best, rotY: (jitter - 0.5) * 1.2, r, top: best.y + dims.h * k, stackable: dims.stackable });
    });

    const extent = Math.max(...seats.map(s => Math.hypot(s.x, s.z)), R) + 0.9;
    return { R, dense, seats, pile: placed.map(({ giftId, shape, k, x, y, z, rotY }) => ({ giftId, shape, k, x, y, z, rotY })), spots, extent };
}
