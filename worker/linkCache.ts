import { DurableObject } from "cloudflare:workers";
import type { LinkPreview } from "./linkPreview";

/**
 * Bump this whenever reading a shop's page changes (what we pull out, or how): every answer cached
 * under the old number is ignored from then on, so a better scraper never serves an old result.
 */
export const LINK_PREVIEW_VERSION = 4; // 2: pages we couldn't fully read get a second look from Clairic; 3: rolled, folded and deflated things wrap by how they're packed; 4: puzzles and beans pour, glass and china clink

/** A product's answer is good for a week; "the shop wouldn't say" is retried after an hour. */
const FOUND_TTL_MS = 7 * 24 * 3600 * 1000;
const EMPTY_TTL_MS = 3600 * 1000;
/** How often old answers are swept out, and how many per sweep. */
const SWEEP_EVERY_MS = 24 * 3600 * 1000;
const SWEEP_BATCH = 1000;

type Entry = { preview: LinkPreview; expiresAt: number };

const isEmpty = (p: LinkPreview) => !p.title && !p.photo;

/**
 * The same product can be linked many ways (tracking parameters, /gp/product/, smile., no www):
 * one cache key for all of them. Other shops are keyed by the link as given.
 */
export function linkCacheKey(url: string): string {
    try {
        const u = new URL(url);
        const host = u.hostname.toLowerCase().replace(/^(www|smile|m)\./, "");
        if (/^amazon\.[a-z.]+$/.test(host)) {
            const asin = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1];
            const lang = u.pathname.match(/^\/-\/([a-z]{2})\//i)?.[1]; // /-/es/ pages are in another language
            if (asin) return `v${LINK_PREVIEW_VERSION}:${host}${lang ? `/-/${lang.toLowerCase()}` : ""}/dp/${asin.toUpperCase()}`;
        }
    } catch {
        // fall through: key by the link itself
    }
    return `v${LINK_PREVIEW_VERSION}:${url}`;
}

/**
 * One cache for the whole site (a single instance, named "global"): what each shop link's page
 * said, so a product is fetched once, not once per game, and answers come back at once.
 */
export class LinkCache extends DurableObject<Env> {
    async read(key: string): Promise<LinkPreview | null> {
        const entry = await this.ctx.storage.get<Entry>(key);
        if (!entry) return null;
        if (entry.expiresAt <= Date.now()) {
            await this.ctx.storage.delete(key);
            return null;
        }
        return entry.preview;
    }

    async write(key: string, preview: LinkPreview): Promise<void> {
        const expiresAt = Date.now() + (isEmpty(preview) ? EMPTY_TTL_MS : FOUND_TTL_MS);
        await this.ctx.storage.put(key, { preview, expiresAt } satisfies Entry);
        if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + SWEEP_EVERY_MS);
    }

    /** Clears out expired answers (and ones from older scraper versions), a batch at a time. */
    async alarm(): Promise<void> {
        const now = Date.now();
        const current = `v${LINK_PREVIEW_VERSION}:`;
        const entries = await this.ctx.storage.list<Entry>({ limit: SWEEP_BATCH });
        const stale = [...entries].filter(([k, e]) => !k.startsWith(current) || e.expiresAt <= now).map(([k]) => k);
        for (let i = 0; i < stale.length; i += 128) await this.ctx.storage.delete(stale.slice(i, i + 128));
        const more = entries.size === SWEEP_BATCH && stale.length > 0;
        if (more || entries.size > stale.length) await this.ctx.storage.setAlarm(now + (more ? 60_000 : SWEEP_EVERY_MS));
    }
}

const cache = (env: Env) => env.LINK_CACHE.get(env.LINK_CACHE.idFromName("global"));

/** A cached answer for this link, or null. Never throws: a missing cache just means fetching. */
export async function readLinkCache(env: Env, url: string): Promise<LinkPreview | null> {
    try {
        return await cache(env).read(linkCacheKey(url));
    } catch (e) {
        console.warn("Link cache unavailable:", (e as Error)?.message);
        return null;
    }
}

export async function writeLinkCache(env: Env, url: string, preview: LinkPreview): Promise<void> {
    try {
        await cache(env).write(linkCacheKey(url), preview);
    } catch (e) {
        console.warn("Link cache unavailable:", (e as Error)?.message);
    }
}
