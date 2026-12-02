/// <reference lib="webworker" />
import { packFrames, simulate, type ClothBox, type ClothWindow, type Sheet } from './cloth';
import { buildFromRecipe, type Recipe } from './recipe';

/**
 * Builds a gift's wrapping and runs its cloth simulation off the page's thread, so the page never
 * stalls for it. It gets a recipe and sends back the sheets it built and every step of each, packed.
 */
export type ClothJob = { id: number; recipe: Recipe; solid: ClothBox; window: ClothWindow; /** Testing: answer this much later (a slow device). */ delayMs?: number };
export type ClothDone = { id: number; sheets: Sheet[]; packed: Float32Array[] };

declare const self: DedicatedWorkerGlobalScope;
self.onmessage = (e: MessageEvent<ClothJob>) => {
    const { id, recipe, solid, window, delayMs = 0 } = e.data;
    const sheets = buildFromRecipe(recipe);
    const packed = simulate(sheets, solid, window).map(packFrames);
    const send = () => self.postMessage({ id, sheets, packed } satisfies ClothDone, packed.map(p => p.buffer));
    if (delayMs > 0) setTimeout(send, delayMs); else send();
};
