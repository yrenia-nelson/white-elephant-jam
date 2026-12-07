/**
 * How hard the 3D may push this device's GPU. A weak one (few cores, or little memory) draws at
 * most 1.5 pixels per CSS pixel (2 elsewhere), and without antialiasing on a sharp screen, where the
 * extra pixels smooth the edges anyway. Every 3D canvas asks here, so they all agree.
 */
export function weakDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    const cores = navigator.hardwareConcurrency ?? 8;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    return cores <= 4 || memory <= 4;
}

/** The screen's pixels per CSS pixel (1 where there's no screen: a worker). */
const screenRatio = () => (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1;

/** Pixels per CSS pixel to draw at. */
export function pixelRatio(): number {
    const dpr = screenRatio();
    return Math.min(dpr, weakDevice() ? 1.5 : 2);
}

/** Whether to antialias (a weak device on a sharp screen goes without). */
export function antialias(): boolean {
    const dpr = screenRatio();
    return !(weakDevice() && dpr >= 1.5);
}
