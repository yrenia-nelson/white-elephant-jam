import { describe, expect, it } from 'vitest';
import { Group, Vector3 } from 'three';
import { stepGift, swapArcs, type FlyingGift } from '../src/components/table3d/giftFlight';
import { aroundTable, besideVictim, cursorReach, easeStep, turnBetween } from '../src/components/table3d/theft';

describe('swapping two gifts', () => {
    const gift = (from: Vector3, to: Vector3): FlyingGift => ({
        group: new Group(), anim: { from, to, t0: 0, dur: 710, arc: 1.6 },
    });

    it('passes on opposite sides at halfway and lands on the other seat', () => {
        for (const from of [new Vector3(-2, 0, 0), new Vector3(0, 0, -2), new Vector3(1, 0, 2)]) {
            const to = from.clone().negate();
            const a = gift(from, to), b = gift(to, from);
            expect(swapArcs(a, b)).toBe(true);
            for (const o of [a, b]) stepGift(o, 550);
            const p = a.group.position, q = b.group.position;
            expect(p.distanceTo(q)).toBeGreaterThan(3);
            expect(p.x).toBeCloseTo(-q.x);
            expect(p.z).toBeCloseTo(-q.z);
            for (const o of [a, b]) stepGift(o, 1100);
            expect(p.equals(to) && q.equals(from)).toBe(true);
            expect(swapArcs(a, b)).toBe(false);
        }
    });
});

// The table for a few (layout.ts's tableSize), its seats 0.85 out, and the thief's clearance.
const hw = 5, hd = 2.3, OUT = 0.85, clear = 0.55;
// The rug (scene.ts's buildRoom): 2hw + 6.4 by 2hd + 5.4.
const onRug = (p: { x: number; z: number }) => Math.abs(p.x) <= hw + 3.2 && Math.abs(p.z) <= hd + 2.7;
const deg = (d: number) => (d * Math.PI) / 180;
const at = (d: number, r = 2) => ({ x: Math.cos(deg(d)) * r, z: Math.sin(deg(d)) * r });
/** Seats all round: at the seats' distance from the edge, every 10 degrees. */
const seats = Array.from({ length: 36 }, (_, i) => cursorReach(at(i * 10), hw, hd, OUT)!);

describe('a thief going by their cursor', () => {
    const seat = { x: 0, z: 3.4 };
    it('does not jump to the other side of the table when the cursor passes the point opposite their seat', () => {
        const before = cursorReach(at(-89.9), hw, hd, OUT)!, after = cursorReach(at(-90.1), hw, hd, OUT)!;
        // The shorter way flips there (what it did every frame before).
        expect(aroundTable(seat, before, 0.5, hw, hd, clear).x).toBeGreaterThan(5);
        expect(aroundTable(seat, after, 0.5, hw, hd, clear).x).toBeLessThan(-5);
        // Keeping to the way they set off, they carry on the same side.
        const turn = turnBetween(seat, before);
        const kept = turnBetween(seat, after, turn);
        expect(Math.abs(kept - turn)).toBeLessThan(0.01);
        expect(aroundTable(seat, after, 0.5, hw, hd, clear, kept).x).toBeGreaterThan(5);
    });
    it('moves a little when the cursor moves a little, all the way round and back', () => {
        let turn = turnBetween(seat, cursorReach(at(80), hw, hd, OUT)!);
        let was = aroundTable(seat, cursorReach(at(80), hw, hd, OUT)!, 0.5, hw, hd, clear, turn);
        // Round one way past opposite, then back the other way past it again.
        const sweep = [...Array.from({ length: 600 }, (_, i) => 80 - i * 0.5), ...Array.from({ length: 1200 }, (_, i) => -220 + i * 0.5)];
        for (const d of sweep) {
            const reach = cursorReach(at(d), hw, hd, OUT)!;
            turn = turnBetween(seat, reach, turn);
            const p = aroundTable(seat, reach, 0.5, hw, hd, clear, turn);
            expect(Math.hypot(p.x - was.x, p.z - was.z), `cursor at ${d}`).toBeLessThan(0.2);
            was = p;
        }
    });
    it('never goes more than a lap round', () => {
        let turn = 0;
        for (let d = 90; d < 900; d += 3) turn = turnBetween(seat, at(d), turn);
        expect(turn).toBeLessThan(2 * Math.PI);
        expect(turn).toBeGreaterThan(Math.PI);
    });
    it('stops level with the cursor, as far from the table as the seats are', () => {
        for (let d = 0; d < 360; d += 7) {
            const r = cursorReach(at(d, 1.5), hw, hd, OUT)!;
            expect(Math.atan2(r.z, r.x)).toBeCloseTo(Math.atan2(at(d).z, at(d).x));
            expect(Math.max(Math.abs(r.x) - hw, Math.abs(r.z) - hd)).toBeCloseTo(OUT);
        }
        expect(cursorReach({ x: 0.1, z: 0.1 }, hw, hd, OUT)).toBeNull();
    });
});

describe('the thief stays on the rug', () => {
    it('from any seat to any cursor, either way round', () => {
        for (const seat of seats) for (let d = 0; d < 360; d += 15) {
            const reach = cursorReach(at(d), hw, hd, OUT)!;
            const short = turnBetween(seat, reach);
            const long = short - Math.sign(short || 1) * 2 * Math.PI;
            for (const turn of [short, long]) for (let t = 0; t <= 1.001; t += 0.05) {
                const p = aroundTable(seat, reach, t, hw, hd, clear, turn);
                expect(onRug(p), `${JSON.stringify(seat)} to ${d} at ${t}: ${JSON.stringify(p)}`).toBe(true);
                expect(Math.abs(p.x) > hw + clear - 1e-6 || Math.abs(p.z) > hd + clear - 1e-6).toBe(true);
            }
        }
    });
    it('from any seat to beside any other', () => {
        for (const seat of seats) for (const victim of seats) {
            if (seat === victim) continue;
            const reach = besideVictim(seat, victim, 1.15);
            for (let t = 0; t <= 1.001; t += 0.05) expect(onRug(aroundTable(seat, reach, t, hw, hd, clear))).toBe(true);
        }
    });
    it('starts at the seat and ends at the reach', () => {
        for (const seat of seats) for (const reach of seats) {
            const turn = turnBetween(seat, reach);
            const a = aroundTable(seat, reach, 0, hw, hd, clear, turn), b = aroundTable(seat, reach, 1, hw, hd, clear, turn);
            expect(Math.hypot(a.x - seat.x, a.z - seat.z)).toBeLessThan(1e-9);
            expect(Math.hypot(b.x - reach.x, b.z - reach.z)).toBeLessThan(1e-9);
        }
    });
});

describe('easing the reach over', () => {
    it('gets as far in two short frames as in one long one', () => {
        const go = (x: number, dt: number) => x + (1 - x) * easeStep(dt, 140);
        expect(go(go(0, 8), 8)).toBeCloseTo(go(0, 16));
        expect(go(go(go(0, 5), 20), 8)).toBeCloseTo(go(0, 33));
    });
    it('stays put in no time, and never overshoots', () => {
        expect(easeStep(0, 140)).toBe(0);
        expect(easeStep(-5, 140)).toBe(0);
        expect(easeStep(1e6, 140)).toBeLessThanOrEqual(1);
    });
});
