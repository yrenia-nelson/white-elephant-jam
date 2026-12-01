/**
 * The call services' own favicons for the topic banner, passed through from a fixed address per
 * service (never one from the request) and cached. Same-origin, so the page's CSP stays
 * `img-src 'self'` and viewers' browsers never contact the services until someone clicks.
 */

/** Keyed by TOPIC_SERVICE_ICONS slugs (shared/topic.ts); a test checks every service has one. */
export const UPSTREAM: Record<string, string> = {
    discord: "https://discord.com/assets/favicon.ico", // what discord.com/app links as its icon
    teams: "https://teams.microsoft.com/favicon.ico",
    slack: "https://slack.com/favicon.ico",
    zoom: "https://zoom.us/favicon.ico",
    meet: "https://meet.google.com/favicon.ico",
};
const MAX_ICON_BYTES = 256 * 1024;
const WEEK_S = 7 * 24 * 3600;
const FETCH_TIMEOUT_MS = 5000;

export async function serveTopicIcon(request: Request, doFetch: typeof fetch = fetch, cache: Cache | null = typeof caches === "undefined" ? null : caches.default): Promise<Response> {
    const deny = (status: number, why: string) => new Response(why, { status, headers: { "cache-control": "no-store" } });
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return deny(403, "Icons are only for this site's pages.");
    const slug = new URL(request.url).pathname.split("/").pop() ?? "";
    const upstream = Object.hasOwn(UPSTREAM, slug) ? UPSTREAM[slug] : null;
    if (!upstream) return deny(404, "No icon for that.");

    // One cache entry per service, whatever the request's query or headers.
    const key = new Request(`https://topic-icon.cache/${slug}`);
    const hit = await cache?.match(key);
    if (hit) return hit;

    let res: Response;
    try {
        res = await doFetch(upstream, {
            redirect: "follow",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: { accept: "image/png,image/x-icon,image/*;q=0.8", "user-agent": "Mozilla/5.0 (compatible; WhiteElephantJam/1.0)" },
            cf: { cacheEverything: true, cacheTtl: WEEK_S },
        } as RequestInit);
    } catch {
        return deny(502, "The icon did not load.");
    }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!res.ok || !type.startsWith("image/") || type.includes("svg")) {
        await res.body?.cancel().catch(() => {});
        return deny(502, "The icon did not load.");
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ICON_BYTES) return deny(502, "The icon did not load.");
    const out = new Response(bytes, {
        headers: {
            "content-type": type,
            "cache-control": `public, max-age=${WEEK_S}`,
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
            "cross-origin-resource-policy": "same-origin",
        },
    });
    await cache?.put(key, out.clone()).catch(() => {});
    return out;
}
