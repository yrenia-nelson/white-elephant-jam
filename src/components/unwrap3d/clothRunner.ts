import { simulate, unpackFrames, type Sheet } from './cloth';
import { buildFromRecipe, plansFor, type ClothPlan, type UnwrapSpec } from './recipe';
import type { ClothDone, ClothJob } from './cloth.worker';

/**
 * Gets a gift's cloth worked out in a worker, and keeps the results: the same gift always tears the
 * same way, so a replay (or a reveal prepared ahead of time) is ready at once. One worker for the
 * page; it works through requests in order.
 */
export type ClothResult = { sheets: Sheet[]; frames: Float32Array[][] };

let worker: Worker | null | undefined;
let nextId = 0;
/** Jobs the worker has: what to do with its answer, and how to work it out here instead if it can't. */
const waiting = new Map<number, { done: (done: ClothDone) => void; here: () => void }>();
const cache = new Map<string, Promise<ClothResult>>();
// Each gift's results are well under a megabyte, so a whole table's worth can be kept.
const KEEP = 96;

function getWorker(): Worker | null {
    if (worker !== undefined) return worker;
    try {
        worker = new Worker(new URL('./cloth.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent<ClothDone>) => {
            waiting.get(e.data.id)?.done(e.data);
            waiting.delete(e.data.id);
        };
        // The worker fell over (or couldn't load): its jobs are worked out on the page instead (an
        // unwrap waiting on one would wait for ever), and so is everything after.
        worker.onerror = e => {
            console.warn('cloth worker failed; working the cloth out on the page', e);
            worker?.terminate();
            worker = null;
            const jobs = [...waiting.values()];
            waiting.clear();
            for (const j of jobs) j.here();
        };
    } catch {
        worker = null;
    }
    return worker;
}

/** A plan's sheets and every step of them. `delayMs` (testing): the worker answers that much later, like a slow device. */
export function requestCloth(plan: ClothPlan, delayMs = 0): Promise<ClothResult> {
    const hit = delayMs ? undefined : cache.get(plan.key);
    if (hit) return hit;
    const result = new Promise<ClothResult>(resolve => {
        // Worked out on the page, but not in the middle of a frame.
        const here = () => setTimeout(() => {
            const sheets = buildFromRecipe(plan.recipe);
            resolve({ sheets, frames: simulate(sheets, plan.solid, plan.window) });
        }, 0);
        const w = getWorker();
        if (!w) {
            // No workers here at all (rare).
            here();
            return;
        }
        const id = nextId++;
        waiting.set(id, { done: done => resolve({ sheets: done.sheets, frames: done.packed.map((buf, i) => unpackFrames(buf, done.sheets[i].rest.length)) }), here });
        w.postMessage({ id, recipe: plan.recipe, solid: plan.solid, window: plan.window, delayMs } satisfies ClothJob);
    });
    if (!delayMs) {
        cache.set(plan.key, result);
        if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
    }
    return result;
}

/** Start working out a gift's unwrap now (before it's opened), so it's ready the moment it is. */
export function prepareCloth(spec: UnwrapSpec): Promise<unknown> {
    return Promise.all(plansFor(spec).map(plan => requestCloth(plan)));
}
