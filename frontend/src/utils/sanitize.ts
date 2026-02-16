export const MAX_PLAYER_NAME_LEN = 24;
export const MAX_GIFT_DESC_LEN = 120;

function stripControlChars(value: string): string {
    return value.replace(/[\u0000-\u001f\u007f]/g, "");
}

function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

export function sanitizePlayerName(raw: string): string {
    const cleaned = collapseWhitespace(stripControlChars(String(raw ?? "")));
    return cleaned.slice(0, MAX_PLAYER_NAME_LEN);
}

export function sanitizeGiftDescription(raw: string): string {
    const cleaned = collapseWhitespace(stripControlChars(String(raw ?? "")));
    return cleaned.slice(0, MAX_GIFT_DESC_LEN);
}

