import type { RipShare } from '../../shared/protocol';
import { PAPER } from '../components/unwrap3d/timeline';

/**
 * The dev room's stand-in opener, ripping their gift open for a watcher's reveal to follow (what
 * they'd share over presence): at the paper, they grab the top of the box and pull it up and away for
 * a second and a half, let go, then have the rest done for them. Times from when the reveal starts, at `speed`.
 */
export function scriptedRip(speed = 1) {
    return (listener: (r: RipShare) => void) => {
        const timers: number[] = [];
        const at = (ms: number, r: RipShare) => timers.push(window.setTimeout(() => listener(r), ms / speed));
        at(PAPER - 100, { s: 'hold', pr: 0 });
        const from: [number, number, number] = [0.15, 0.76, 0.25];
        for (let k = 0; k <= 15; k++) {
            const e = k / 15;
            at(PAPER + 300 + k * 100, { s: 'tear', pr: Math.round(e * 30) / 100, at: from, to: [from[0] + 0.7 * e, from[1] + 0.6 * e, from[2] + 0.5 * e] });
        }
        at(PAPER + 2000, { s: 'tear', pr: 0.3 });
        at(PAPER + 2600, { s: 'done', pr: 1 });
        return () => timers.forEach(t => window.clearTimeout(t));
    };
}
