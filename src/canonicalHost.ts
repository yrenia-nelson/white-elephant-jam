/**
 * The game used to live at white-elephant-jam.cc.workers.dev; now it's whiteelephantjam.com. Pages
 * opened at the old address move to the new one. This happens in the page, not with a server
 * redirect, because a player's seat is saved in the old address's browser storage, which the new
 * address can't read: the move carries it along as a personal link (?game=...&seat=...).
 */
export const CANONICAL_ORIGIN = "https://whiteelephantjam.com";
const OLD_HOST = "white-elephant-jam.cc.workers.dev";

/** Where a page at `href` should go instead (null: it's already in the right place). */
export function canonicalUrl(href: string, seatFor: (gameId: string) => string): string | null {
    const url = new URL(href);
    if (url.hostname !== OLD_HOST) return null;
    const target = new URL(url.pathname + url.search + url.hash, CANONICAL_ORIGIN);
    const game = (url.searchParams.get("game") ?? "").trim().toLowerCase();
    if (game && !url.searchParams.get("seat")) {
        const seat = seatFor(game);
        if (seat) target.searchParams.set("seat", seat);
    }
    return target.toString();
}
