import { cleanProductTitle, sanitizePhotoUrl, sanitizeProductLink } from "../shared/product";
import { sanitizeGiftDescription } from "../shared/text";
import { wrapHintFrom, type Measurements, type WrapHint } from "../shared/wrap";

export type LinkPreview = { title: string | null; photo: string | null; wrap?: WrapHint };

/**
 * How much of a shop's page we read. The name and photo are near the top; Amazon's size and weight
 * are in a details table a few megabytes down, so we read that far but only search it for those.
 */
const MAX_PAGE_BYTES = 4 * 1024 * 1024;
const MAX_TAG_SCAN_CHARS = 1024 * 1024;
const FETCH_TIMEOUT_MS = 6000;

/** Reads up to `limit` bytes of a page as text (a huge page can't tie the Worker up). */
async function readCapped(body: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
    return new TextDecoder().decode((await readCappedBytes(body, limit)).subarray(0, limit));
}

const DETAIL_ROW = />\s*(Item Weight|Package Weight|Product Dimensions|Item Dimensions|Package Dimensions|Item Package Dimensions)\b[^<]{0,40}<\/(?:th|td|span|dt)>([\s\S]{0,500}?)<\/(?:td|span|dd)>/g;

const plainText = (html: string) => html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#34;|&quot;|″/g, '"').replace(/&#x200[ef];|&lrm;|&rlm;|[\u200e\u200f]/gi, "").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();

/** "1.2 pounds", "12 ounces", "1.5 Kilograms", in pounds. */
function readWeight(text: string): number | undefined {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(pounds?|lbs?|ounces?|oz|kilograms?|kg|grams?|g)\b/i);
    if (!m) return undefined;
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    const lb = unit.startsWith("o") ? n / 16 : unit.startsWith("k") ? n * 2.2046 : unit.startsWith("g") ? n / 453.6 : n;
    return lb > 0 && lb < 2000 ? lb : undefined;
}

/** '10"L x 5"W x 3"H', "10 x 5 x 3 inches", "25 x 12 x 8 cm", in inches. */
function readDimensions(text: string): number[] | undefined {
    const part = text.split(";")[0];
    const nums = [...part.matchAll(/(\d+(?:\.\d+)?)/g)].map(m => Number(m[1])).slice(0, 3);
    if (nums.length < 2) return undefined;
    const scale = /\bmm\b|millimet/i.test(part) ? 1 / 25.4 : /\bcm\b|centimet/i.test(part) ? 1 / 2.54 : 1;
    const dims = nums.map(n => n * scale);
    return dims.every(d => d > 0 && d < 500) ? dims : undefined;
}

/**
 * The product's size and weight from a shop's details table (Amazon's "Item Weight" and "Product
 * Dimensions" rows, in either of its layouts). The item's own numbers win over its shipping box's.
 */
export function readMeasurements(html: string): Measurements {
    const found: Record<string, string> = {};
    for (const m of html.matchAll(DETAIL_ROW)) {
        const label = m[1].toLowerCase();
        if (!(label in found)) found[label] = plainText(m[2]).replace(/^[:\s]+/, "");
    }
    const productDims = found["product dimensions"] ?? found["item dimensions"];
    const packageDims = found["package dimensions"] ?? found["item package dimensions"];
    // Amazon often writes "10 x 5 x 3 inches; 1.2 Pounds" in the dimensions row.
    const afterSemi = (t?: string) => t?.includes(";") ? t.slice(t.indexOf(";") + 1) : undefined;
    const weightLb = readWeight(found["item weight"] ?? "") ?? readWeight(afterSemi(productDims) ?? "")
        ?? readWeight(found["package weight"] ?? "") ?? readWeight(afterSemi(packageDims) ?? "");
    const dimsIn = (productDims && readDimensions(productDims)) || (packageDims && readDimensions(packageDims)) || undefined;
    const out: Measurements = {};
    if (weightLb !== undefined) out.weightLb = weightLb;
    if (dimsIn) out.dimsIn = dimsIn;
    return out;
}

/** The product's name and photo from a shop page's HTML (Open Graph and Twitter tags, then <title>). */
export async function parseProductPage(html: string, pageUrl: string): Promise<LinkPreview> {
    const meta: Record<string, string> = {};
    let title = "";
    let inTitle = false;
    // Amazon sends no preview tags; its main product photo is this element (books use the other two).
    let mainImage = "";
    const rewritten = new HTMLRewriter()
        .on("img#landingImage, img#imgBlkFront, img#ebooksImgBlkFront", {
            element(el) {
                if (!mainImage) mainImage = el.getAttribute("data-old-hires") || el.getAttribute("src") || "";
            },
        })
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
        .transform(new Response(html.slice(0, MAX_TAG_SCAN_CHARS), { headers: { "content-type": "text/html" } }));
    await rewritten.text();

    const host = new URL(pageUrl).hostname;
    const rawTitle = meta["og:title"] ?? meta["twitter:title"] ?? title;
    const cleaned = sanitizeGiftDescription(cleanProductTitle(rawTitle, host));
    const rawPhoto = (meta["og:image:secure_url"] ?? meta["og:image"] ?? meta["twitter:image"] ?? meta["twitter:image:src"] ?? mainImage).replace(/&amp;/g, "&");
    let photo: string | null = null;
    if (rawPhoto) {
        try {
            photo = sanitizePhotoUrl(new URL(rawPhoto, pageUrl).toString()) || null;
        } catch {
            photo = null;
        }
    }
    const wrap = wrapHintFrom(readMeasurements(html));
    return Object.keys(wrap).length ? { title: cleaned || null, photo, wrap } : { title: cleaned || null, photo };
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
