/**
 * Playing a reveal faster (the how-to-play film runs them sped up): every time in a framer-motion
 * transition (duration, delay, repeatDelay, at any depth, including per-property transitions) is
 * divided by `speed`. Springs have no duration and keep their own pace. Results are cached per object
 * and speed, so a variants object stays the same object from render to render (a fresh one would
 * restart a move).
 */
const TIMES = new Set(['duration', 'delay', 'repeatDelay']);
const cache = new WeakMap<object, Map<number, unknown>>();

function scaleInside(value: unknown, speed: number): unknown {
    if (Array.isArray(value) || value === null || typeof value !== 'object') return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = TIMES.has(k) && typeof v === 'number' ? v / speed : scaleInside(v, speed);
    return out;
}

/** A transition, `speed` times faster. */
export function fasterTransition<T>(transition: T, speed: number): T {
    if (speed === 1 || !transition || typeof transition !== 'object') return transition;
    return scaleInside(transition, speed) as T;
}

/** A target or variants object with every `transition` in it `speed` times faster (cached). */
export function faster<T>(target: T, speed: number): T {
    if (speed === 1 || !target || typeof target !== 'object') return target;
    const obj = target as unknown as object;
    let bySpeed = cache.get(obj);
    if (!bySpeed) cache.set(obj, (bySpeed = new Map()));
    if (bySpeed.has(speed)) return bySpeed.get(speed) as T;
    const walk = (v: unknown): unknown => {
        if (Array.isArray(v) || v === null || typeof v !== 'object') return v;
        const out: Record<string, unknown> = {};
        for (const [k, x] of Object.entries(v)) out[k] = k === 'transition' ? scaleInside(x, speed) : walk(x);
        return out;
    };
    const result = walk(target) as T;
    bySpeed.set(speed, result);
    return result;
}
