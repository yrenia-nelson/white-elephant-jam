/**
 * The backup reader for shop pages our own parser couldn't make sense of (no name or no photo):
 * Cloudflare's Clairic extraction model reads a short digest of the page and picks out the
 * product's name and main photo. Still only name and photo, never prices (see link-preview scope).
 *
 * Clairic answers text fields as spans of the text we send, so the photo can only ever be one of
 * the image URLs that were on the page.
 * https://developers.cloudflare.com/workers-ai/models/clairic/
 */
import type { LinkPreview } from "./linkPreview";

export const EXTRACT_MODEL = "@cf/cloudflare/clairic";

/** Below this, an answer is a guess we'd rather not show. */
const MIN_CONFIDENCE = 0.6;
/** Keeps each pass small: we pay for the digest once per field. */
const MAX_TEXT_CHARS = 5000;
const MAX_IMAGES = 25;

const decode = (s: string) => s
    .replace(/&amp;/g, "&").replace(/&quot;|&#34;/g, '"').replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");

/**
 * What the model reads: the page's title, its description tags, its image URLs (with their alt
 * text), and the start of its visible text. Scripts, styles and markup are dropped.
 */
export function pageDigest(html: string, pageUrl: string): string {
    // Scripts and styles out first: an <img> inside a script's string isn't on the page.
    const head = html.slice(0, 1024 * 1024).replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ");
    const title = decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
    const metas: string[] = [];
    for (const m of head.matchAll(/<meta\s[^>]*>/gi)) {
        const tag = m[0];
        const key = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
        const content = tag.match(/content\s*=\s*["']([^"']*)["']/i)?.[1];
        if (key && content && /title|description|image|product|name/.test(key)) metas.push(`${key}: ${decode(content).trim()}`);
        if (metas.length >= 20) break;
    }
    const images: string[] = [];
    const seen = new Set<string>();
    for (const m of head.matchAll(/<img\s[^>]*>/gi)) {
        const tag = m[0];
        const src = tag.match(/(?:data-old-hires|data-src|src)\s*=\s*["']([^"']+)["']/i)?.[1];
        if (!src || src.startsWith("data:")) continue;
        let abs: string;
        try { abs = new URL(decode(src), pageUrl).toString(); } catch { continue; }
        if (!abs.startsWith("https://") || seen.has(abs)) continue;
        seen.add(abs);
        const alt = decode(tag.match(/alt\s*=\s*["']([^"']*)["']/i)?.[1] ?? "").trim();
        images.push(`${alt || "(no alt text)"} | ${abs}`);
        if (images.length >= MAX_IMAGES) break;
    }
    const text = decode(head.replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_CHARS);
    return [
        `Page: ${pageUrl}`,
        `Title: ${title}`,
        metas.length ? `Tags:\n${metas.join("\n")}` : "",
        images.length ? `Images:\n${images.join("\n")}` : "",
        `Text: ${text}`,
    ].filter(Boolean).join("\n\n");
}

type Answer = { value?: unknown; confidence?: number } | null | undefined;
const accepted = (a: Answer) => typeof a?.value === "string" && a.value.trim() && (a.confidence ?? 0) >= MIN_CONFIDENCE
    ? a.value.trim()
    : null;

/** The model's read of the page: a name and a photo URL, either possibly null. Never throws. */
export async function extractProduct(ai: Ai, html: string, pageUrl: string): Promise<{ title: string | null; photo: string | null }> {
    try {
        const result = await (ai as unknown as { run: (model: string, input: unknown) => Promise<unknown> }).run(EXTRACT_MODEL, {
            model: "clairic",
            state: pageDigest(html, pageUrl),
            fields: {
                product_name: {
                    type: "text",
                    instructions: "The name of the one product this shop page sells, as the shop writes it. Null if the page is a search, a list, an error or a robot check.",
                },
                photo_url: {
                    type: "text",
                    instructions: "From the Images list: the full URL of that product's main photo. Not a logo, icon, banner, sprite or a different product.",
                },
            },
        }) as { answers?: { product_name?: Answer; photo_url?: Answer } };
        const photo = accepted(result?.answers?.photo_url);
        return {
            title: accepted(result?.answers?.product_name),
            photo: photo && /^https:\/\/\S+$/.test(photo) ? photo : null,
        };
    } catch (e) {
        // Off Cloudflare (no login) or the model is unavailable: keep what our own parser found.
        console.warn("Link extraction unavailable:", (e as Error)?.message);
        return { title: null, photo: null };
    }
}

/** Should the backup reader look at this page? Only when ours came back without a name or photo. */
export const needsBackup = (p: LinkPreview) => !p.title || !p.photo;
