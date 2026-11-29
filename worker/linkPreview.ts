import { cleanProductTitle, sanitizePhotoUrl, sanitizeProductLink } from "../shared/product";
import { sanitizeGiftDescription } from "../shared/text";

export type LinkPreview = { title: string | null; photo: string | null };

/** How much of a shop's page we read: the name and photo tags are near the top. */
const MAX_PAGE_BYTES = 768 * 1024;
const FETCH_TIMEOUT_MS = 6000;

/** Reads up to `limit` bytes of a page as text (a huge page can't tie the Worker up). */
async function readCapped(body: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
    return new TextDecoder().decode((await readCappedBytes(body, limit)).subarray(0, limit));
}

/** The product's name and photo from a shop page's HTML (Open Graph and Twitter tags, then <title>). */
export async function parseProductPage(html: string, pageUrl: string): Promise<LinkPreview> {
    const meta: Record<string, string> = {};
    let title = "";
    let inTitle = false;
    const rewritten = new HTMLRewriter()
        .on("meta", {
            element(el) {
                const key = (el.getAttribute("property") ?? el.getAttribute("name") ?? "").toLowerCase();
                const content = el.getAttribute("content");
                if (key && content && !(key in meta)) meta[key] = content;
            },
        })
        .on("title", {
            element() { inTitle = true; },
            text(t) {
                if (inTitle && title.length < 400) title += t.text;
                if (t.lastInTextNode) inTitle = false;
            },
        })
        .transform(new Response(html, { headers: { "content-type": "text/html" } }));
    await rewritten.text();

    const host = new URL(pageUrl).hostname;
    const rawTitle = meta["og:title"] ?? meta["twitter:title"] ?? title;
    const cleaned = sanitizeGiftDescription(cleanProductTitle(rawTitle, host));
    const rawPhoto = (meta["og:image:secure_url"] ?? meta["og:image"] ?? meta["twitter:image"] ?? meta["twitter:image:src"] ?? "").replace(/&amp;/g, "&");
    let photo: string | null = null;
    if (rawPhoto) {
        try {
            photo = sanitizePhotoUrl(new URL(rawPhoto, pageUrl).toString()) || null;
        } catch {
            photo = null;
        }
    }
    return { title: cleaned || null, photo };
}

/**
 * Fetches a shop page and pulls out the product's name and photo. Many shops turn away automated
 * visitors; then this returns nothing, and the gift keeps the name worked out from its link.
 */
export async function fetchLinkPreview(rawUrl: string, doFetch: typeof fetch = fetch): Promise<LinkPreview> {
    const url = sanitizeProductLink(rawUrl);
    if (!url) return { title: null, photo: null };
    try {
        const res = await doFetch(url, {
            redirect: "follow",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: {
                "user-agent": "Mozilla/5.0 (compatible; WhiteElephantJam/1.0; gift link preview)",
                accept: "text/html,application/xhtml+xml",
                "accept-language": "en",
            },
        });
        const type = res.headers.get("content-type") ?? "";
        if (!res.ok || !type.includes("html")) {
            await res.body?.cancel().catch(() => {});
            return { title: null, photo: null };
        }
        const html = await readCapped(res.body, MAX_PAGE_BYTES);
        return await parseProductPage(html, res.url || url);
    } catch {
        return { title: null, photo: null };
    }
}

/** Largest photo we pass through (shops' product photos are well under this). */
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

/**
 * GET /img?u=<photo>: passes a shop's product photo through to the page. Images only (no SVG,
 * which can carry scripts), https only, size-capped, cached, and only for our own pages.
 */
export async function servePhoto(request: Request, doFetch: typeof fetch = fetch): Promise<Response> {
    const deny = (status: number, why: string) => new Response(why, { status, headers: { "cache-control": "no-store" } });
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return deny(403, "Photos are only for this site's pages.");
    const photo = sanitizePhotoUrl(new URL(request.url).searchParams.get("u"));
    if (!photo) return deny(400, "Not a photo link.");
    let res: Response;
    try {
        res = await doFetch(photo, {
            redirect: "follow",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
            headers: { accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9", "user-agent": "Mozilla/5.0 (compatible; WhiteElephantJam/1.0)" },
            cf: { cacheEverything: true, cacheTtl: 7 * 24 * 3600 },
        } as RequestInit);
    } catch {
        return deny(502, "The shop's photo did not load.");
    }
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const length = Number(res.headers.get("content-length") ?? 0);
    if (!res.ok || !type.startsWith("image/") || type.includes("svg") || length > MAX_PHOTO_BYTES) {
        await res.body?.cancel().catch(() => {});
        return deny(502, "The shop's photo did not load.");
    }
    const bytes = await readCappedBytes(res.body, MAX_PHOTO_BYTES + 1);
    if (bytes.byteLength > MAX_PHOTO_BYTES) return deny(502, "The shop's photo is too large.");
    return new Response(bytes, {
        headers: {
            "content-type": type,
            "cache-control": "public, max-age=604800, immutable",
            "x-content-type-options": "nosniff",
            "content-security-policy": "default-src 'none'; sandbox",
            "cross-origin-resource-policy": "same-origin",
        },
    });
}

/** Reads a body until it ends or passes `limit` bytes, then stops reading. */
async function readCappedBytes(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array> {
    if (!body) return new Uint8Array();
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (size < limit) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.byteLength;
    }
    await reader.cancel().catch(() => {});
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.byteLength; }
    return out;
}
