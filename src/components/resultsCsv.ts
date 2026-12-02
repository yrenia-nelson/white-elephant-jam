import { stealsPerGiftOf, type GameState } from '../../shared/protocol';
import { shopHref } from '../../shared/product';
import { displayGiftText } from '../../shared/text';

/**
 * The end-of-game results as a spreadsheet (CSV), for any player: who took home what, who brought
 * it, how often it was stolen, and its shop link. Built only from this viewer's own game state, so
 * it holds nothing the server didn't already show them. The "Send to" column is filled in only for
 * the gifts they brought, with the address the winner gave them (the same one on their screen).
 */
export function resultsCsv(state: GameState, viewerId: string | null): string {
    const nameOf = (id: string | null) => (id ? state.players.find(p => p.id === id)?.name ?? '' : '');
    const steals = stealsPerGiftOf(state);
    const sends = new Map((state.delivery?.send ?? []).map(s => [s.giftId, s]));
    const rows: string[][] = [['Gift', 'Brought by', 'Taken home by', 'Times stolen', 'Shop link', 'Send to', 'Sent']];
    for (const g of state.gifts) {
        const send = sends.get(g.id);
        const giver = g.submittedById === viewerId && viewerId ? `${nameOf(g.submittedById)} (you)` : nameOf(g.submittedById);
        const owner = g.ownerId === viewerId && viewerId ? `${nameOf(g.ownerId)} (you)` : nameOf(g.ownerId) || 'Not taken';
        rows.push([
            displayGiftText(g.description),
            giver,
            owner,
            String(Math.max(0, steals - g.stealsLeft)),
            g.link ? shopHref(g.link) : '',
            send?.to ?? '',
            send && send.toPlayerId ? (send.sent ? 'Yes' : 'No') : '',
        ]);
    }
    // A byte-order mark so spreadsheet apps read names and emoji as UTF-8; CRLF line ends, as CSV expects.
    return '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * One CSV cell: quoted when needed, and a cell starting with = + - @ (or a tab / carriage return)
 * gets a leading apostrophe so a spreadsheet shows it as text instead of running it as a formula.
 */
export function csvCell(value: string): string {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** e.g. "white-elephant-abc1234-results.csv" */
export function resultsFileName(gameId: string | null): string {
    const id = (gameId ?? '').replace(/[^a-z0-9]/gi, '');
    return `white-elephant-${id || 'game'}-results.csv`;
}
