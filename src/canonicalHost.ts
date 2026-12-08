/**
 * The game is served at both white-elephant-jam.cc.workers.dev and whiteelephantjam.com, the same games
 * on either (some workplaces won't let the .com through, so neither address sends you to the other).
 *
 * To move an address's pages to another instead, name it in MOVED_HOSTS. That happens in the page, not
 * with a server redirect, because a player's seat is saved in that address's browser storage, which the
 * other address can't read: the move carries it along as a personal link (?game=...&seat=...).
 */
export const CANONICAL_ORIGIN = "https://white-elephant-jam.cc.workers.dev";
/** Addresses whose pages move to CANONICAL_ORIGIN. None, while both addresses serve the game. */
export const MOVED_HOSTS: ReadonlySet<string> = new Set();

/** Where a page at `href` should go instead (null: it's already in the right place). */
export function canonicalUrl(href: string, seatFor: (gameId: string) => string, moved: ReadonlySet<string> = MOVED_HOSTS, to = CANONICAL_ORIGIN): string | null {
    const url = new URL(href);
    if (!moved.has(url.hostname)) return null;
    const target = new URL(url.pathname + url.search + url.hash, to);
    const game = (url.searchParams.get("game") ?? "").trim().toLowerCase();
    if (game && !url.searchParams.get("seat")) {
        const seat = seatFor(game);
        if (seat) target.searchParams.set("seat", seat);
    }
    return target.toString();
}
