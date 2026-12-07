/**
 * Where everything sits on the 3D table, in world units (y up, the table top at y = 0, "you" toward +z,
 * i.e. toward the camera). Plain math with no three.js, so it can be unit-tested.
 */
import type { Gift, Player } from '../../../shared/protocol';
import { WRAP_SHAPES, knownShape, type WrapShape, type WrapSize } from '../../../shared/wrap';
import { SHAPE_DIMS as DIMS } from '../../../shared/wrapDims';

// Drawn a bit larger than life next to the table, so gifts stay legible.
export const SIZE_K: Record<WrapSize, number> = { pocket: 0.7, shoebox: 0.98, big: 1.25, huge: 1.55 };

/** Footprint (radius) and height of each shape at size 1, and whether something can rest on top of it. */
export const SHAPE_DIMS: Record<WrapShape, { r: number; h: number; stackable: boolean }> = Object.fromEntries(
    WRAP_SHAPES.map(s => [s, { r: DIMS[s].r, h: DIMS[s].bodyH, stackable: DIMS[s].stackable }]),
) as Record<WrapShape, { r: number; h: number; stackable: boolean }>;

export type PileSpot = { giftId: string; shape: WrapShape; k: number; x: number; y: number; z: number; rotY: number };
export type SeatSpot = { playerId: string; x: number; z: number; angle: number; scale: number; ring: 0 | 1 };
export type TableLayout = {
    /** Half the table's width (x, left to right) and depth (z, toward you). It grows for big parties. */
    hw: number;
    hd: number;
    /** 13+ players: opened gifts ride on their holder's seat instead of sitting in front of it. */
    dense: boolean;
    seats: SeatSpot[];
    pile: PileSpot[];
    /** Where each player's opened gift sits (in front of them), by player id. */
    spots: Map<string, { x: number; z: number; angle: number }>;
    /** How far out the outermost seats are, left/right and front/back, for framing the camera. */
    extentX: number;
    extentZ: number;
};

const GOLDEN = 2.39996;
/** Seats stand this far out from the table's edge. */
const SEAT_OUT = 0.85;
/** Opened gifts sit this far in from the edge, in front of their holder. */
export const SPOT_IN = 0.6;
/** Opened gifts keep at least this far apart, centre to centre: an open box's width and a bit. */
export const OPENED_GAP = 1.3;

/** Seed from an id, so the same gift always lands the same way. */
const hash = (s: string) => {
    let h = 2166136261;
    for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return (h >>> 0) / 4294967296;
};

/** The table's size for a party of n: a 6-foot folding table for a few, longer (and a bit deeper) for more. */
export function tableSize(n: number) {
    const hd = Math.max(2.3, 1.9 + n * 0.03);
    // Room along the seats' path around it (one seat every ~1.2), with a long table's proportions.
    const hw = Math.max(5, 0.3 * n - (hd + SEAT_OUT) - SEAT_OUT, hd * 2);
    return { hw, hd };
}

/**
 * A point on the path the seats stand along: everywhere SEAT_OUT out from the table's edge (straight
 * along the sides, round at the corners). `s` runs from the middle of the front side toward the left
 * (-x), around the back and the right, and back to the front. Returns the point and which way is out.
 */
function aroundTable(hw: number, hd: number, s: number) {
    const r = SEAT_OUT;
    const corner = (Math.PI / 2) * r;
    // Segments, from the middle of the front: front-left, corner, left, corner, back, corner, right,
    // corner, front-right.
    const segs: Array<{ len: number; at: (t: number) => { x: number; z: number; nx: number; nz: number } }> = [
        { len: hw, at: t => ({ x: -t, z: hd + r, nx: 0, nz: 1 }) },
        { len: corner, at: t => { const a = Math.PI / 2 + t / r; return { x: -hw + Math.cos(a) * r, z: hd + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }; } },
        { len: 2 * hd, at: t => ({ x: -hw - r, z: hd - t, nx: -1, nz: 0 }) },
        { len: corner, at: t => { const a = Math.PI + t / r; return { x: -hw + Math.cos(a) * r, z: -hd + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }; } },
        { len: 2 * hw, at: t => ({ x: -hw + t, z: -hd - r, nx: 0, nz: -1 }) },
        { len: corner, at: t => { const a = (3 * Math.PI) / 2 + t / r; return { x: hw + Math.cos(a) * r, z: -hd + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }; } },
        { len: 2 * hd, at: t => ({ x: hw + r, z: -hd + t, nx: 1, nz: 0 }) },
        { len: corner, at: t => { const a = t / r; return { x: hw + Math.cos(a) * r, z: hd + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }; } },
        { len: hw, at: t => ({ x: hw - t, z: hd + r, nx: 0, nz: 1 }) },
    ];
    const total = segs.reduce((sum, g) => sum + g.len, 0);
    let rest = ((s % total) + total) % total;
    for (const g of segs) {
        if (rest <= g.len) return g.at(rest);
        rest -= g.len;
    }
    return segs[0].at(0);
}

/**
 * Moves the opened gifts' spots apart where they crowd (two seats either side of a corner both point
 * at it), in place. Each one stays on the line SPOT_IN in from the table's edge and slides along it,
 * so none ends up nearer the edge or the pile; a corner seat's starts at that line's corner.
 */
export function spreadSpots(spots: Array<{ x: number; z: number }>, hw: number, hd: number, gap = OPENED_GAP) {
    const a = hw - SPOT_IN, b = hd - SPOT_IN;
    /** Onto the line: out to it from inside (toward whichever side is nearer), back to it from outside. */
    const onLine = (p: { x: number; z: number }) => {
        const x = Math.max(-a, Math.min(a, p.x)), z = Math.max(-b, Math.min(b, p.z));
        const inside = Math.abs(x) < a && Math.abs(z) < b;
        const toSide = inside && a - Math.abs(x) < b - Math.abs(z);
        p.x = inside && toSide ? (x < 0 ? -a : a) : x;
        p.z = inside && !toSide ? (z < 0 ? -b : b) : z;
    };
    spots.forEach(onLine);
    for (let pass = 0; pass < 40; pass++) {
        let moved = false;
        for (let i = 0; i < spots.length; i++) {
            for (let j = i + 1; j < spots.length; j++) {
                const p = spots[i], q = spots[j];
                let dx = q.x - p.x, dz = q.z - p.z;
                const d = Math.hypot(dx, dz);
                if (d >= gap - 1e-3) continue;
                // Two on the same point: apart along the side they're on.
                if (d < 1e-6) { dx = Math.abs(p.z) >= b ? 1 : 0; dz = 1 - dx; } else { dx /= d; dz /= d; }
                // A bit more than half each: sliding back onto the line gives some of it up at a corner.
                const push = (gap - d) * 0.6;
                p.x -= dx * push; p.z -= dz * push;
                q.x += dx * push; q.z += dz * push;
                onLine(p); onLine(q);
                moved = true;
            }
        }
        if (!moved) break;
    }
}

/**
 * Where a bit of an opened gift's litter (a ribbon, a scrap, the little box beside it) lies so that
 * it's on the table: `off` is where it would lie from the gift at `at`, `r` how big it is. Still on
 * the table, it stays. Otherwise it goes round the gift to the nearest place that is (`tuck`: it's
 * pulled in toward the gift instead, as a flap of paper under the box is).
 */
export function litterOnTable(at: { x: number; z: number }, off: { x: number; z: number }, r: number, hw: number, hd: number, tuck = false) {
    const mx = Math.max(0, hw - r - LITTER_IN), mz = Math.max(0, hd - r - LITTER_IN);
    const on = (o: { x: number; z: number }) => Math.abs(at.x + o.x) <= mx + 1e-9 && Math.abs(at.z + o.z) <= mz + 1e-9;
    if (on(off)) return off;
    if (!tuck) {
        for (let step = 1; step <= 12; step++) {
            for (const turn of [step, -step]) {
                const c = Math.cos(turn * (Math.PI / 12)), s = Math.sin(turn * (Math.PI / 12));
                const o = { x: off.x * c - off.z * s, z: off.x * s + off.z * c };
                if (on(o)) return o;
            }
        }
    }
    // Toward the gift, as far as it takes (the gift itself is on the table; if not, as near as the table goes).
    for (let k = 0.9; k > 0; k -= 0.1) {
        const o = { x: off.x * k, z: off.z * k };
        if (on(o)) return o;
    }
    return { x: Math.max(-mx, Math.min(mx, at.x)) - at.x, z: Math.max(-mz, Math.min(mz, at.z)) - at.z };
}
/** Litter keeps this far in from the table's edge. */
const LITTER_IN = 0.05;

/** How far it is all the way around the seats' path. */
const pathLength = (hw: number, hd: number) => 4 * hw + 4 * hd + 2 * Math.PI * SEAT_OUT;

export function layoutTable(players: Pick<Player, 'id'>[], turnOrder: string[], gifts: Gift[], meId: string | null): TableLayout {
    const order = turnOrder.length ? turnOrder : players.map(p => p.id);
    const n = Math.max(1, order.length);
    const dense = n > 12;
    const twoRings = n > 20;
    const { hw, hd } = tableSize(n);
    const me = Math.max(0, order.indexOf(meId ?? ""));

    const around = pathLength(hw, hd);
    const spacing = (around / n) * (twoRings ? 2 : 1);
    const scale = Math.max(0.5, Math.min(1, spacing / 1.15));
    const seats: SeatSpot[] = order.map((playerId, i) => {
        // You sit in the middle of the front side (toward the camera), everyone else around the table
        // in turn order.
        const p = aroundTable(hw, hd, (((i - me + n) % n) / n) * around);
        const ring: 0 | 1 = twoRings && (i - me + n) % 2 === 1 ? 1 : 0;
        const out = ring * 0.9 * scale;
        return { playerId, x: p.x + p.nx * out, z: p.z + p.nz * out, angle: Math.atan2(p.nz, p.nx), scale, ring };
    });
    const spots = new Map<string, { x: number; z: number; angle: number }>();
    for (const s of seats) {
        // In front of them, just in from the edge (or, at a big party, riding on their seat).
        const nx = Math.cos(s.angle), nz = Math.sin(s.angle);
        const back = dense ? 0 : SEAT_OUT + SPOT_IN + s.ring * 0.9 * s.scale;
        spots.set(s.playerId, { x: s.x - nx * back, z: s.z - nz * back, angle: s.angle });
    }
    // On the table, neighbours' open boxes mustn't run into each other (on seats they're as far apart as the seats).
    if (!dense) spreadSpots([...spots.values()], hw, hd);

    // The pile: biggest first in the middle, spiralling out, each gift on the table beside the others.
    // Only when there's no room left does one go on top of another, and then squarely in the middle of a
    // bigger box with nothing on it yet (half on, half off, it lands tipped against the box: it looked
    // dropped there). Soft or round things can't hold anything.
    const wrapped = gifts.filter(g => !g.isUnwrapped && !g.ownerId);
    // Keeps clear of the opened gifts along the edges (in SPOT_IN from it, ~0.33 across their half),
    // and spreads only as far as the pile needs: a few gifts stay together in the middle.
    const roomX = hw - SPOT_IN - 0.4, roomZ = hd - SPOT_IN - 0.4;
    // Too many to sit side by side: the pile's gifts are drawn a little smaller, as small as it takes
    // (down to MIN_PILE_SCALE; past that, a few go on top).
    let pileScale = Math.max(MIN_PILE_SCALE, Math.min(1, Math.sqrt(10 / Math.max(1, wrapped.length))));
    let pile = placePile(wrapped, pileScale, roomX, roomZ);
    while (pile.cramped && pileScale > MIN_PILE_SCALE) {
        pileScale = Math.max(MIN_PILE_SCALE, pileScale * 0.92);
        pile = placePile(wrapped, pileScale, roomX, roomZ);
    }

    const extentX = Math.max(...seats.map(s => Math.abs(s.x)), hw) + 0.9;
    const extentZ = Math.max(...seats.map(s => Math.abs(s.z)), hd) + 0.9;
    return { hw, hd, dense, seats, pile: pile.spots, spots, extentX, extentZ };
}

/** Room left between gifts on the pile. */
const PILE_GAP = 0.08;
/** The pile's gifts can be drawn down to this much of their usual size, to all fit side by side. */
const MIN_PILE_SCALE = 0.4;

/**
 * Lays out the pile (see layoutTable) with its gifts drawn at `pileScale`, in the room it has.
 * `cramped`: some gift had no room of its own on the table (it went on top of one, or against one).
 */
function placePile(wrapped: Gift[], pileScale: number, roomX: number, roomZ: number): { spots: PileSpot[]; cramped: boolean } {
    let cramped = false;
    const sized = wrapped
        .map(g => ({ g, shape: knownShape(g.wrap?.shape), k: SIZE_K[g.wrap?.size ?? "shoebox"] * pileScale }))
        .sort((a, b) => b.k - a.k || a.g.id.localeCompare(b.g.id));
    const placed: Array<PileSpot & { r: number; top: number; stackable: boolean; covered: boolean }> = [];
    const spread = 0.9 + 0.5 * Math.sqrt(sized.length);
    const pileX = Math.min(roomX, spread * 1.4), pileZ = Math.min(roomZ, spread);
    sized.forEach(({ g, shape, k }, i) => {
        const dims = SHAPE_DIMS[shape];
        const r = dims.r * k;
        const jitter = hash(g.id);
        // Inside the pile's area, with room for the gift's own size.
        const fits = (x: number, z: number) => Math.abs(x) + r <= roomX && Math.abs(z) + r <= roomZ;
        // Clear of every gift already down, with a little gap (turned, a box's corners and bow reach out).
        const clear = (x: number, z: number) => placed.every(p => Math.hypot(p.x - x, p.z - z) >= p.r + r + PILE_GAP);
        let best: { x: number; z: number; y: number; on?: (typeof placed)[number] } | null = null;
        // The pile's own spiral first, then further out, as far as the table's room goes.
        for (let tryN = 0; tryN < 60 && !best; tryN++) {
            const out = tryN < 14 ? 1 : 1 + (tryN - 14) / 30;
            const t = Math.min(1.6, Math.sqrt((i + 0.5 + tryN * 0.7) / Math.max(1, sized.length)) * out);
            const a = (i + tryN * 0.37) * GOLDEN + jitter * 0.6;
            const x = Math.max(-roomX + r, Math.min(roomX - r, Math.cos(a) * t * pileX));
            const z = Math.max(-roomZ + r, Math.min(roomZ - r, Math.sin(a) * t * pileZ));
            if (fits(x, z) && clear(x, z)) best = { x, z, y: 0 };
        }
        if (!best) cramped = true;
        if (!best) {
            // No room on the table: squarely on top of the biggest box that's free and will hold it.
            const under = placed
                .filter(p => p.stackable && !p.covered && p.r >= r * 1.05 && p.top + dims.h * k < 2.4)
                .sort((a, b) => b.r - a.r || a.top - b.top)[0];
            if (under) best = { x: under.x, z: under.z, y: under.top, on: under };
        }
        if (!best) {
            // Room at the edge of the pile, on the table.
            const a = i * GOLDEN;
            best = {
                x: Math.max(-roomX + r, Math.min(roomX - r, Math.cos(a) * pileX)),
                z: Math.max(-roomZ + r, Math.min(roomZ - r, Math.sin(a) * pileZ)),
                y: 0,
            };
        }
        if (best.on) best.on.covered = true;
        placed.push({ giftId: g.id, shape, k, x: best.x, y: best.y, z: best.z, rotY: (jitter - 0.5) * 1.2, r, top: best.y + dims.h * k, stackable: dims.stackable, covered: false });
    });
    return { spots: placed.map(({ giftId, shape, k, x, y, z, rotY }) => ({ giftId, shape, k, x, y, z, rotY })), cramped };
}
