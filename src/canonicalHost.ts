/**
 * The game lives at white-elephant-jam.cc.workers.dev. It was at whiteelephantjam.com for a while (and
 * may be again), but some workplaces won't let the new domain through, so for now pages opened there
 * move back. This happens in the page, not with a server redirect, because a player's seat is saved in
 * that address's browser storage, which the other address can't read: the move carries it along as a
 * personal link (?game=...&seat=...).
 */
export const CANONICAL_ORIGIN = "https://white-elephant-jam.cc.workers.dev";
const OLD_HOSTS = new Set(["whiteelephantjam.com", "www.whiteelephantjam.com"]);

/** Where a page at `href` should go instead (null: it's already in the right place). */
export function canonicalUrl(href: string, seatFor: (gameId: string) => string): string | null {
    const url = new URL(href);
    if (!OLD_HOSTS.has(url.hostname)) return null;
    const target = new URL(url.pathname + url.search + url.hash, CANONICAL_ORIGIN);
    const game = (url.searchParams.get("game") ?? "").trim().toLowerCase();
    if (game && !url.searchParams.get("seat")) {
        const seat = seatFor(game);
        if (seat) target.searchParams.set("seat", seat);
    }
    return target.toString();
}
