/**
 * Gifts are real products: a giver can attach the shop's link, and we show the shop's photo.
 * Shared by the browser (instant checks) and the Worker (the source of truth).
 */

export const MAX_PRODUCT_LINK_LEN = 600;
export const MAX_PHOTO_URL_LEN = 1000;

/** Hosts we never fetch or link to: this machine, private networks, bare IPs. */
function isPrivateHost(host: string): boolean {
    const h = host.toLowerCase().replace(/^\[|\]$/g, "");
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
    if (/^\d+(\.\d+){3}$/.test(h)) return true; // IPv4
    if (h.includes(":")) return true; // IPv6
    return !h.includes("."); // a single-label name like "intranet"
}

function cleanUrl(raw: unknown, maxLength: number, schemes: string[]): string {
    if (typeof raw !== "string") return "";
    const text = raw.trim();
    if (!text || text.length > maxLength) return "";
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        return "";
    }
    if (!schemes.includes(url.protocol) || url.username || url.password || isPrivateHost(url.hostname)) return "";
    if (url.port && url.port !== "443" && url.port !== "80") return "";
    return url.toString();
}

/** A link to the gift in a shop (http or https). Empty when it isn't one. */
export function sanitizeProductLink(raw: unknown): string {
    const schemes = ["https:", "http:"];
    const link = cleanUrl(raw, MAX_PRODUCT_LINK_LEN, schemes);
    if (link || typeof raw !== "string" || raw.trim().length <= MAX_PRODUCT_LINK_LEN) return link;
    // Too long, most likely with tracking clutter (an address bar's Amazon link can run past it): keep
    // just the product (an Amazon product by its ASIN, anything else without its query).
    let u: URL;
    try {
        u = new URL(raw.trim());
    } catch {
        return "";
    }
    const asin = /(^|\.)amazon\./i.test(u.hostname)
        ? u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]
        : undefined;
    return cleanUrl(`${u.origin}${asin ? `/dp/${asin.toUpperCase()}` : u.pathname}`, MAX_PRODUCT_LINK_LEN, schemes);
}

/** Our Amazon Associates store ID (US: it only earns on amazon.com). The About page says so. */
export const AMAZON_ASSOCIATE_TAG = "whiteelephantjam-20";

/**
 * Where a gift's shop link takes you when clicked. An amazon.com link becomes the plain product
 * page with our Associates tag (dropping the search clutter: ref=, keywords=, qid=, someone
 * else's tag); other amazon.com pages keep their address with our tag in place of any other.
 * Other shops, other Amazon countries and short links (a.co, amzn.to) are left as they are.
 */
export function shopHref(link: string): string {
    let u: URL;
    try {
        u = new URL(link);
    } catch {
        return link;
    }
    const host = u.hostname.toLowerCase().replace(/^(www|smile|m)\./, "");
    if (host !== "amazon.com") return link;
    const asin = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1];
    if (asin) return `https://www.amazon.com/dp/${asin.toUpperCase()}?tag=${AMAZON_ASSOCIATE_TAG}`;
    u.protocol = "https:";
    u.hostname = "www.amazon.com";
    u.searchParams.set("tag", AMAZON_ASSOCIATE_TAG);
    return u.toString();
}

/**
 * Which product a link is for, so a giver who pastes a link to something else starts fresh (a new
 * name, a new wrapping) while tidying the same product's link doesn't: an Amazon product by its
 * ASIN (any Amazon country, any tracking clutter), anything else by its address without the query.
 * Empty for no link.
 */
export function productKey(link: string): string {
    let u: URL;
    try {
        u = new URL(link);
    } catch {
        return "";
    }
    const host = u.hostname.toLowerCase().replace(/^(www|smile|m)\./, "");
    const asin = /(^|\.)amazon\./.test(host) ? u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1] : undefined;
    if (asin) return `amazon:${asin.toUpperCase()}`;
    return `${host}${u.pathname.replace(/\/+$/, "")}`;
}

/** The shop's photo of the gift (https only). Empty when it isn't one. */
export function sanitizePhotoUrl(raw: unknown): string {
    return cleanUrl(raw, MAX_PHOTO_URL_LEN, ["https:"]);
}

/** The first link in some text (people paste "look at this https://..."), or null. */
export function findLink(text: string): string | null {
    const match = text.match(/https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|co|net|org|shop|store|ca|co\.uk|io)\/\S*/i);
    if (!match) return null;
    return sanitizeProductLink(/^https?:/i.test(match[0]) ? match[0] : `https://${match[0]}`) || null;
}

/**
 * Where the page loads a gift photo from: our own server fetches it from the shop (one of our own,
 * a path on this site, loads straight from it). Shops then never
 * see players' addresses or the game link, the page's strict image policy stays as it is, and
 * shops that refuse images shown on other sites still work.
 */
export function photoSrc(photo: string): string {
    // A photo we serve ourselves (the front page's demo gifts): as it is.
    if (/^\/(?!\/)/.test(photo)) return photo;
    return `/img?u=${encodeURIComponent(photo)}`;
}

/** A shop's page title, minus the shop's own name ("Stanley Cup : Amazon.com: Home" → "Stanley Cup"). */
/**
 * Shop titles are often a list of selling points ("Skillet, PFAS-Free, 10.25 Inches | Non-Toxic &
 * ..."). A long one is cut at its first break once there's enough of a name, not mid-word.
 */
function shortName(t: string): string {
    if (t.length <= 70) return t;
    let cut = -1;
    for (const sep of [" | ", " ― ", " — ", " – ", ": ", ", ", " - ", " ("]) {
        const i = t.indexOf(sep, 12);
        if (i > 0 && (cut < 0 || i < cut)) cut = i;
    }
    return cut > 0 ? t.slice(0, cut).trim() : t;
}

export function cleanProductTitle(raw: string, host: string): string {
    let t = raw
        .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/\s+/g, " ").trim();
    // Amazon: "Amazon.com: <product> : <category>" (or "Amazon.com | <product>").
    if (/^Amazon\.[a-z.]+\s*[:|]\s*/i.test(t)) {
        t = t.replace(/^Amazon\.[a-z.]+\s*[:|]\s*/i, "");
        const i = t.lastIndexOf(" : ");
        if (i > 0) t = t.slice(0, i).trim();
    }
    const site = host.replace(/^www\./, "").split(".")[0].toLowerCase();
    // Drop " | Target", " - Etsy", " : Amazon.com: Toys & Games" style endings.
    for (const sep of [" : ", " | ", " – ", " — ", " - "]) {
        const i = t.lastIndexOf(sep);
        if (i > 0) {
            const tail = t.slice(i + sep.length).toLowerCase();
            if (tail.includes(site) || tail.length <= 3) t = t.slice(0, i).trim();
        }
    }
    const amazonTail = t.search(/\s*:\s*Amazon\.[a-z.]+.*$/i);
    if (amazonTail > 0) t = t.slice(0, amazonTail).trim();
    return shortName(t);
}
