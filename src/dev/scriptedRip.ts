import type { RipShare } from '../../shared/protocol';
import { PAPER, UNTIE } from '../components/unwrap3d/timeline';

/**
 * The dev room's stand-in opener, ripping their gift open for a watcher's reveal to follow (what
 * they'd share over presence): at the bow, they pull it up and off; at the paper, they grab the top of
 * the box and pull it up and away for a second and a half, let go, then have the rest done for them;
 * then they pull the lid up and off.
 * Times from when the reveal starts, at `speed`.
 */
export function scriptedRip(speed = 1) {
    return (listener: (r: RipShare) => void) => {
        const timers: number[] = [];
        const at = (ms: number, r: RipShare) => timers.push(window.setTimeout(() => listener(r), ms / speed));
        // The bow: pulled for most of a second, then off (everything after comes that much later).
        const BOW = 800;
        at(UNTIE - 50, { s: 'bow', pr: 0 });
        for (let k = 1; k <= 6; k++) at(UNTIE + k * 100, { s: 'bow', pr: 0, to: [0.03 * k, 0.06 * k, 0.02 * k] });
        at(UNTIE + BOW, { s: 'tear', pr: 0 });
        const paper = PAPER + BOW;
        at(paper - 100, { s: 'hold', pr: 0 });
        const from: [number, number, number] = [0.15, 0.76, 0.25];
        for (let k = 0; k <= 15; k++) {
            const e = k / 15;
            at(paper + 300 + k * 100, { s: 'tear', pr: Math.round(e * 30) / 100, at: from, to: [from[0] + 0.7 * e, from[1] + 0.6 * e, from[2] + 0.5 * e] });
        }
        at(paper + 2000, { s: 'tear', pr: 0.3 });
        at(paper + 2600, { s: 'done', pr: 1 });
        // The lid: it strains a moment, then they pull it up and off.
        for (let k = 0; k <= 6; k++) at(paper + 3800 + k * 100, { s: 'lid', pr: 1, ...(k ? { to: [0.02 * k, 0.05 * k, 0.01 * k] as [number, number, number] } : {}) });
        at(paper + 4500, { s: 'open', pr: 1 });
        return () => timers.forEach(t => window.clearTimeout(t));
    };
}
