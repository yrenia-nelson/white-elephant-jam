import { describe, expect, it } from 'vitest';
import { csvCell, resultsCsv, resultsFileName } from '../src/components/resultsCsv';
import type { GameState } from '../shared/protocol';

const state = (over: Partial<GameState> = {}): GameState => ({
    players: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cat, Jr.' }],
    gifts: [
        { id: 'g1', description: 'Lava lamp', submittedById: 'a', ownerId: 'b', isUnwrapped: true, stealsLeft: 1, link: 'https://www.amazon.com/Lamp/dp/B000000001' },
        { id: 'g2', description: '=SUM(1,2) "x"', submittedById: 'b', ownerId: 'c', isUnwrapped: true, stealsLeft: 3 },
        { id: 'g3', description: 'Socks "deluxe"', submittedById: 'c', ownerId: 'a', isUnwrapped: true, stealsLeft: 2 },
    ],
    events: [],
    status: 'ENDED',
    turnOrder: ['a', 'b', 'c'],
    activePlayerId: null,
    currentPlayerIndex: 3,
    delivery: { mine: 'Ann A\n1 Elm', send: [{ giftId: 'g1', toPlayerId: 'b', to: 'Bob B\n2 Oak', sent: true }], receive: { giftId: 'g3', sent: false } },
    ...over,
});

const parse = (csv: string) => csv.replace(/^\ufeff/, '').trimEnd().split('\r\n');

describe('end-of-game results download', () => {
    it("lists every gift for the viewer, with only the address they're shown on screen", () => {
        const csv = resultsCsv(state(), 'a');
        expect(csv.startsWith('\ufeff')).toBe(true);
        const lines = parse(csv);
        expect(lines[0]).toBe('Gift,Brought by,Taken home by,Times stolen,Shop link,Send to,Sent');
        // Ann's gift went to Bob: his address (with its line break) and the "sent" mark; the Amazon link carries the tag.
        expect(csv).toContain('Lava lamp,Ann (you),Bob,2,https://www.amazon.com/dp/B000000001?tag=');
        expect(csv).toContain(',"Bob B\n2 Oak",Yes\r\n');
        // Commas and quotes are escaped, and a formula is shown as text.
        expect(csv).toContain(`"'=SUM(1,2) ""x""",Bob,"Cat, Jr.",0,,,\r\n`);
        expect(csv).toContain('"Socks ""deluxe""","Cat, Jr.",Ann (you),1,,,\r\n');
        // Ann's own address isn't in it: it's for whoever sends her gift.
        expect(csv).not.toContain('1 Elm');
    });

    it('works for someone who only hosted, and when the server sent no delivery details', () => {
        const csv = resultsCsv(state({ delivery: undefined }), 'host-only');
        expect(parse(csv)).toHaveLength(4);
        expect(csv).not.toContain('Oak');
        expect(csv).not.toContain('(you)');
    });

    it('cells and file names', () => {
        expect(csvCell('plain')).toBe('plain');
        expect(csvCell('-5')).toBe("'-5");
        expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
        expect(resultsFileName('abc1234')).toBe('white-elephant-abc1234-results.csv');
        expect(resultsFileName(null)).toBe('white-elephant-game-results.csv');
    });
});
