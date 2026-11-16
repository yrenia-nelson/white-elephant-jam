/**
 * Text cleaning shared by the browser (instant feedback) and the Worker (the source of truth).
 */
export const MAX_PLAYER_NAME_LEN = 24;
export const MAX_GIFT_DESC_LEN = 120;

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
