import { describe, expect, it } from 'vitest';
import { EMOTES, FIDGETS, REST, poseAt, type EmoteKind, type Pose } from '../src/components/table3d/emotes';

const kinds = Object.keys(EMOTES) as EmoteKind[];
const TAU = Math.PI * 2;
/** Spins of whole turns end where they started. */
const near = (ch: keyof Pose, a: number, b: number) =>
    ch === 'spin' ? Math.abs(Math.sin(a / 2) - Math.sin(b / 2)) < 1e-6 || Math.abs(a % TAU) < 1e-6 : Math.abs(a - b) < 1e-6;

describe('player emotes', () => {
    it('every emote starts and ends at rest, so nobody jumps when one begins or ends', () => {
        for (const k of kinds) {
            for (const p of [0, 1]) {
                const pose = poseAt(k, p);
                for (const ch of Object.keys(REST) as Array<keyof Pose>) {
                    expect(near(ch, pose[ch], REST[ch]), `${k} ${ch} at ${p}: ${pose[ch]}`).toBe(true);
                }
            }
        }
    });

    it('keyframes run forward in time, within the emote', () => {
        for (const k of kinds) {
            for (const [ch, track] of Object.entries(EMOTES[k].tracks)) {
                const times = track!.map(([t]) => t);
                expect(times.every((t, i) => t >= 0 && t <= 1 && (i === 0 || t > times[i - 1])), `${k} ${ch}`).toBe(true);
            }
        }
    });

    it('the big reactions are big: a real jump, a real topple, really wide eyes', () => {
        const peak = (k: EmoteKind, f: (p: Pose) => number) => Math.max(...Array.from({ length: 101 }, (_, i) => f(poseAt(k, i / 100))));
        expect(peak('turn', p => p.y)).toBeGreaterThan(0.9);
        expect(peak('turn', p => p.spin)).toBeCloseTo(TAU, 3);
        expect(peak('robbed', p => Math.abs(p.tilt))).toBeGreaterThan(1.4);
        expect(peak('gasp', p => p.eyes)).toBeGreaterThan(1.4);
        expect(peak('gasp', p => p.look)).toBe(1);
    });

    it('knocked over, a player lies on the floor instead of sinking through it', () => {
        const lying = poseAt('robbed', 0.4);
        expect(Math.abs(lying.tilt)).toBeGreaterThan(1.4);
        expect(lying.y).toBeGreaterThan(0.3);
    });

    it('with reduce motion, only the eyes and head move', () => {
        for (const k of kinds) {
            for (let i = 0; i <= 20; i++) {
                const pose = poseAt(k, i / 20, true);
                expect([pose.y, pose.lean, pose.tilt, pose.spin], k).toEqual([0, 0, 0, 0]);
                expect(pose.squash, k).toBe(1);
            }
        }
    });

    it('idle fidgets are short and small next to the reactions', () => {
        for (const k of FIDGETS) expect(EMOTES[k].ms).toBeLessThanOrEqual(2600);
    });
});
