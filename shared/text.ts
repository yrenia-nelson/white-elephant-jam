/**
 * Text cleaning shared by the browser (instant feedback) and the Worker (the source of truth).
 */
export const MAX_PLAYER_NAME_LEN = 24;
export const MAX_GIFT_DESC_LEN = 120;
export const MAX_BUDGET_LEN = 40;
export const MAX_NOTES_LEN = 280;
export const MAX_TOPIC_LEN = 140;

// Control characters plus invisible formatting characters (zero-width space, bidi overrides,
// byte-order mark) that could make two different names look identical or reorder text.
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

function cleanText(raw: unknown, maxLength: number): string {
    if (typeof raw !== "string") return "";
    const cleaned = raw.normalize("NFC").replace(UNSAFE_CHARS, "").replace(/\s+/g, " ").trim();
    // Cut by whole characters so an emoji is never split in half.
    return Array.from(cleaned).slice(0, maxLength).join("").trim();
}

export function sanitizePlayerName(raw: unknown): string {
    return cleanText(raw, MAX_PLAYER_NAME_LEN);
}

export function sanitizeGiftDescription(raw: unknown): string {
    return cleanText(raw, MAX_GIFT_DESC_LEN);
}

/** The host's gift budget, e.g. "$25". */
export function sanitizeBudget(raw: unknown): string {
    return cleanText(raw, MAX_BUDGET_LEN);
}

/** The host's notes on handing gifts over, e.g. "Bring it wrapped to the party on the 18th". */
export function sanitizeNotes(raw: unknown): string {
    return cleanText(raw, MAX_NOTES_LEN);
}

/** The game's one-line topic, e.g. "Call's on Discord: https://discord.gg/abc". Links are only made when shown (shared/topic.ts). */
export function sanitizeTopic(raw: unknown): string {
    // Line breaks become spaces (not nothing), so a pasted "Call:\nhttps://…" keeps the link apart.
    return cleanText(typeof raw === "string" ? raw.replace(/[\r\n\t\u2028\u2029]+/g, " ") : raw, MAX_TOPIC_LEN);
}

export const MAX_EVENT_MESSAGE_LEN = 300;

/** A line of the activity log (from a backup file, so it's cleaned like anything else typed in). */
export function sanitizeEventMessage(raw: unknown): string {
    return cleanText(raw, MAX_EVENT_MESSAGE_LEN);
}

export const MAX_DELIVERY_LEN = 300;

/**
 * Where a player's winnings should go: an address, or "hand it to me at the party". Line breaks
 * are kept (addresses have lines), up to six of them.
 */
export function sanitizeDelivery(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const lines = raw.normalize("NFC").split(/\r?\n/)
        .map(line => line.replace(UNSAFE_CHARS, "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 6);
    return Array.from(lines.join("\n")).slice(0, MAX_DELIVERY_LEN).join("").trim();
}

/** The first letter of a name for an avatar circle (whole characters, so an emoji isn't split in half). */
export function nameInitial(name: string | null | undefined): string {
    return (Array.from((name ?? "").trim())[0] ?? "?").toUpperCase();
}

/**
 * People paste product links as their gift ("https://www.amazon.com/Stanley-Quencher-.../dp/B0..").
 * This turns a link into something readable ("Stanley Quencher FlowState Stainless Insulated"), or
 * returns null when the text isn't a link.
 */
export function giftNameFromLink(raw: string): string | null {
    const text = raw.trim();
    // A link anywhere in the text: with a scheme, starting www., or a bare shop domain with a path.
    const match = text.match(/(https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|co|net|org|shop|store|ca|co\.uk|io)\/\S*)/i);
    if (!match) return null;
    let url: URL;
    try {
        url = new URL(/^https?:/i.test(match[1]) ? match[1] : `https://${match[1]}`);
    } catch {
        return null;
    }
    const host = url.hostname.replace(/^www\./, "");
    const SHORT_HOSTS: Record<string, string> = { "a.co": "amazon", "amzn.to": "amazon", "amzn.com": "amazon", "tgt.biz": "target", "etsy.me": "etsy" };
    const site = SHORT_HOSTS[host] ?? host.split(".")[0];
    const segments = url.pathname.split("/").filter(Boolean).map(seg => decodeURIComponent(seg));
    // The most word-like part of the path: Amazon puts the product name right before /dp/.
    const slug = segments
        .filter(seg => /[a-z].*-.*[a-z]/i.test(seg) && !/^(dp|gp|product|ref=|item|p)$/i.test(seg))
        .sort((a, b) => b.split("-").length - a.split("-").length)[0];
    if (slug) {
        const words = slug.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 7).join(" ");
        if (words.length >= 3) return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return site ? `Something from ${site.charAt(0).toUpperCase()}${site.slice(1)}` : "A mystery link";
}

/** How a gift's description is shown: a pasted link becomes a readable name. */
export function displayGiftText(description: string): string {
    return giftNameFromLink(description) ?? description;
}
