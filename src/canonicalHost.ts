/**
 * The game lives at whiteelephantjam.com. The old workers.dev address (where the 2026-12-16 work game
 * was played, for a workplace that wouldn't let the .com through) now sends its pages there.
 *
 * That happens in the page, not with a server redirect, because a player's seat is saved in that
 * address's browser storage, which the other address can't read: the move carries it along as a
 * personal link (?game=...&seat=...). Staging and local dev stay where they are.
 */
export const CANONICAL_ORIGIN = "https://whiteelephantjam.com";
/** Addresses whose pages move to CANONICAL_ORIGIN. */
export const MOVED_HOSTS: ReadonlySet<string> = new Set(["white-elephant-jam.cc.workers.dev"]);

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
