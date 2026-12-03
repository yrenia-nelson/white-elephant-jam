import { cleanProductTitle, sanitizePhotoUrl, sanitizeProductLink } from "../shared/product";
import { sanitizeGiftDescription } from "../shared/text";
import { wrapHintFrom, type Measurements, type WrapHint } from "../shared/wrap";

export type LinkPreview = { title: string | null; photo: string | null; wrap?: WrapHint };
/** A second reader for a page ours couldn't fully read (worker/linkExtract.ts). */
export type BackupReader = (html: string, pageUrl: string) => Promise<{ title: string | null; photo: string | null }>;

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

/**
 * A row of a shop's details: a label ("Item Weight", "Product Dimensions D x W x H", a spec sheet's
 * "Size") closing its own cell, then the row's value up to the end of the row. Amazon has at least
 * four layouts: the overview table, the details table, a bulleted list and a maker's spec sheet.
 */
const DETAIL_ROW = />\s*(Item Weight|Package Weight|Weight|Size|(?:Product|Item|Package|Item Package) Dimensions(?:\s+[LWDH](?:\s*x\s*[LWDH])*)?)(?:\s|:|&lrm;|&rlm;|[\u200e\u200f])*<\/[a-z]+>([\s\S]{0,600}?)<\/(?:tr|li|dl)>/g;

const plainText = (html: string) => html
    .replace(/<[^>]*>/g, " ")
    .replace(/&#34;|&quot;|″|”|“/g, '"').replace(/&#x200[ef];|&lrm;|&rlm;|[\u200e\u200f]/gi, "").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();

/** "1.2 pounds", "12 ounces", "10.6 oz. (300 grams)", "2.3 kg", in pounds. */
function readWeight(text: string): number | undefined {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(pounds?|lbs?|ounces?|oz|kilograms?|kg|grams?|g)\b/i);
    if (!m) return undefined;
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    const lb = unit.startsWith("o") ? n / 16 : unit.startsWith("k") ? n * 2.2046 : unit.startsWith("g") ? n / 453.6 : n;
    return lb > 0 && lb < 2000 ? lb : undefined;
}

/** '10"L x 5"W x 3"H', "10 x 5 x 3 inches", '3.9" x 3.9" x 1.7" (99 mm x ...)', "25 x 12 x 8 cm", "2 x 3 feet", in inches. */
function readDimensions(text: string): number[] | undefined {
    const part = text.split(/[;(]/)[0];
    const nums = [...part.matchAll(/(\d+(?:\.\d+)?)/g)].map(m => Number(m[1])).slice(0, 3);
    if (nums.length < 2) return undefined;
    // The first unit named is the one the numbers are in.
    const unit = part.match(/"|\binch|\bin\b|\bcm\b|centimet|\bmm\b|millimet|\bf(?:ee|oo)?t\b|'/i)?.[0].toLowerCase() ?? '"';
    const scale = unit.startsWith("m") ? 1 / 25.4 : unit.startsWith("c") ? 1 / 2.54 : unit.startsWith("f") || unit === "'" ? 12 : 1;
    const dims = nums.map(n => n * scale);
    return dims.every(d => d > 0 && d < 500) ? dims : undefined;
}

/**
 * The product's size and weight from a shop's details. The item's own numbers win over a spec
 * sheet's, and both over its shipping box's.
 */
export function readMeasurements(html: string): Measurements {
    const rows: Record<"itemWeight" | "packageWeight" | "weight" | "itemDims" | "packageDims" | "size", string[]> = {
        itemWeight: [], packageWeight: [], weight: [], itemDims: [], packageDims: [], size: [],
    };
    for (const m of html.matchAll(DETAIL_ROW)) {
        const label = m[1].toLowerCase();
        const value = plainText(m[2]).replace(/^[:\s]+/, "");
        if (!value) continue;
        const key = label === "item weight" ? "itemWeight" : label === "package weight" ? "packageWeight" : label === "weight" ? "weight"
            : label === "size" ? "size" : label.includes("package") ? "packageDims" : "itemDims";
        if (rows[key].length < 4) rows[key].push(value);
    }
    const first = <T>(values: string[], read: (v: string) => T | undefined) => {
        for (const v of values) {
            const x = read(v);
            if (x !== undefined) return x;
        }
        return undefined;
    };
    // Amazon often writes "10 x 5 x 3 inches; 1.2 Pounds" in a dimensions row.
    const afterSemi = (values: string[]) => values.filter(v => v.includes(";")).map(v => v.slice(v.indexOf(";") + 1));
    const weightLb = first(rows.itemWeight, readWeight) ?? first(afterSemi(rows.itemDims), readWeight) ?? first(rows.weight, readWeight)
        ?? first(rows.packageWeight, readWeight) ?? first(afterSemi(rows.packageDims), readWeight);
    const dimsIn = first(rows.itemDims, readDimensions) ?? first(rows.size, readDimensions) ?? first(rows.packageDims, readDimensions);
    const out: Measurements = {};
    if (weightLb !== undefined) out.weightLb = weightLb;
    if (dimsIn) out.dimsIn = dimsIn;
    return out;
}

/** The words in a link's path ("/Trends-Attack-Titan-Poster/dp/B017S9THMC" is "Trends Attack Titan Poster dp B017S9THMC"). */
function slugWords(link: string): string {
    try {
        return decodeURIComponent(new URL(link, "https://x.invalid").pathname).replace(/[-_/+.]+/g, " ").trim();
    } catch {
        return "";
    }
}

/** The product's name and photo from a shop page's HTML (Open Graph and Twitter tags, then <title>). */
export async function parseProductPage(html: string, pageUrl: string): Promise<LinkPreview> {
    const meta: Record<string, string> = {};
    let title = "";
    let inTitle = false;
    // Amazon sends no preview tags; its main product photo is this element (books use the other two).
    let mainImage = "";
    // The page's own link, whose slug often still says what it is ("...-Wall-Poster/dp/...").
    let canonical = "";
    const rewritten = new HTMLRewriter()
        .on('link[rel="canonical"]', {
            element(el) {
                if (!canonical) canonical = el.getAttribute("href") ?? "";
            },
        })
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
    // How it's packed (a rolled poster, a folded flag) goes by the shop's whole name for it, which our
    // short name may have lost ("Attack on Titan - Key Art Wall Poster" is shortened to "Attack on Titan").
    const wrap = wrapHintFrom(readMeasurements(html), [rawTitle, slugWords(canonical), slugWords(pageUrl)].join(" "));
    return Object.keys(wrap).length ? { title: cleaned || null, photo, wrap } : { title: cleaned || null, photo };
}

/**
 * Fetches a shop page and pulls out the product's name and photo. Many shops turn away automated
 * visitors; then this returns nothing, and the gift keeps the name worked out from its link.
 */
export async function fetchLinkPreview(rawUrl: string, doFetch: typeof fetch = fetch, backup?: BackupReader): Promise<LinkPreview> {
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
        const pageUrl = res.url || url;
        const preview = await parseProductPage(html, pageUrl);
        if (!backup || (preview.title && preview.photo)) return preview;
        // Our parser came up short: let the backup reader fill in only what's missing.
        const more = await backup(html, pageUrl).catch(() => ({ title: null, photo: null }));
        const title = preview.title ?? (more.title ? sanitizeGiftDescription(cleanProductTitle(more.title, new URL(pageUrl).hostname)) || null : null);
        const photo = preview.photo ?? (more.photo ? sanitizePhotoUrl(more.photo) || null : null);
        return { ...preview, title, photo };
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
