import { describe, it, expect, beforeEach } from 'vitest';
import { GameLogic } from '../worker/gameLogic';

describe('GameLogic', () => {
    let game: GameLogic;

    beforeEach(() => {
        game = new GameLogic();
    });

    it('should add players', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        expect(game.players.size).toBe(2);
        expect(game.players.get('p1')).toEqual({ id: 'p1', name: 'Player 1' });
    });

    it('should add gifts in LOBBY', () => {
        game.addGift('Gift 1');
        expect(game.gifts.length).toBe(1);
        expect(game.gifts[0].description).toBe('Gift 1');
    });

    it('should not allow adding gifts after start', () => {
        game.status = 'PLAYING';
        expect(() => game.addGift('Gift 1')).toThrow();
    });

    it('logs a forced start as forced, but a demo (checks skipped, nobody forced it) as a plain start', () => {
        for (const plainStart of [false, true]) {
            const g = new GameLogic();
            g.addPlayer('p1', 'Ann');
            g.addPlayer('p2', 'Bo');
            g.addGift('Socks', 'p1');
            g.startGame(['p1', 'p2'], 'p1', true, { plainStart });
            const start = g.events.find(e => e.type === 'STARTED' || e.type === 'FORCE_STARTED')!;
            expect(start.type).toBe(plainStart ? 'STARTED' : 'FORCE_STARTED');
            expect(start.message).toBe(plainStart ? 'Ann started the game.' : 'Ann force-started the game.');
        }
    });

    it('should allow editing and retracting own gift in lobby', () => {
        game.addPlayer('p1', 'Player 1');
        const gift = game.addGift('Old Gift', 'p1');

        game.updateGift(gift.id, 'New Gift', 'p1');
        expect(game.gifts[0].description).toBe('New Gift');

        game.removeGift(gift.id, 'p1');
        expect(game.gifts).toHaveLength(0);
        expect(game.events.map(e => e.type)).toEqual(['GIFT_ADDED', 'GIFT_UPDATED', 'GIFT_REMOVED']);
    });

    it('should ignore no-op gift updates after sanitization', () => {
        game.addPlayer('p1', 'Player 1');
        const gift = game.addGift('Desk cactus', 'p1');

        // Same logical value after trim/collapse should not generate noise events.
        game.updateGift(gift.id, '   Desk   cactus   ', 'p1');

        expect(game.gifts[0].description).toBe('Desk cactus');
        expect(game.events.map(e => e.type)).toEqual(['GIFT_ADDED']);
    });

    it('should reject editing or retracting someone else\'s gift', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const gift = game.addGift('Gift 1', 'p1');

        expect(() => game.updateGift(gift.id, 'Nope', 'p2')).toThrow();
        expect(() => game.removeGift(gift.id, 'p2')).toThrow();
    });

    it('should reject editing or retracting gifts after game starts', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const gift = game.addGift('Gift 1', 'p1');
        game.addGift('Gift 2', 'p2');

        game.startGame();

        expect(() => game.updateGift(gift.id, 'Updated', 'p1')).toThrow();
        expect(() => game.removeGift(gift.id, 'p1')).toThrow();
    });

    it('a waiting player can jump the line to go next (practice tool); not once they have played', () => {
        for (const id of ['p1', 'p2', 'p3', 'p4']) {
            game.addPlayer(id, id);
            game.addGift(`Gift ${id}`, id);
        }
        game.startGame(['p1', 'p2', 'p3', 'p4']);
        expect(game.activePlayerId).toBe('p1');
        game.moveUpNext('p4');
        expect(game.turnOrder).toEqual(['p1', 'p4', 'p2', 'p3']);
        expect(game.activePlayerId).toBe('p1'); // the turn being played carries on
        expect(() => game.moveUpNext('p1')).toThrow(/your turn already/);
        game.unwrapGift('p1', game.gifts.find(g => !g.isUnwrapped)!.id);
        expect(game.activePlayerId).toBe('p4');
        expect(() => game.moveUpNext('p1')).toThrow(/had your turn/);
        expect(() => game.moveUpNext('nobody-in-line')).toThrow(/just hosting/);
    });

    it('jumping the line survives an undo of the move before it (the same jump is made in the undo snapshot)', () => {
        for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) {
            game.addPlayer(id, id);
            game.addGift(`Gift ${id}`, id);
        }
        game.startGame(['p1', 'p2', 'p3', 'p4', 'p5']);
        const snapshot = game.moveState(); // before p1's move
        game.unwrapGift('p1', game.gifts.find(g => !g.isUnwrapped)!.id);
        game.moveUpNext('p5');
        expect(game.turnOrder).toEqual(['p1', 'p2', 'p5', 'p3', 'p4']);
        game.moveUpNextInSnapshot(snapshot, 'p5');
        game.restoreMoveState(snapshot);
        expect(game.activePlayerId).toBe('p1');
        expect(game.turnOrder).toEqual(['p1', 'p5', 'p2', 'p3', 'p4']);
        // Left alone: the player whose turn the snapshot holds, one who is next already, one not in line.
        const again = game.moveState();
        for (const id of ['p1', 'p5', 'nobody-in-line']) game.moveUpNextInSnapshot(again, id);
        expect(again.turnOrder).toEqual(['p1', 'p5', 'p2', 'p3', 'p4']);
    });

    it('should start game and shuffle players', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addPlayer('p3', 'Player 3');
        game.addGift('Gift 1');
        game.addGift('Gift 2');
        game.addGift('Gift 3');

        game.startGame();

        expect(game.status).toBe('PLAYING');
        expect(game.turnOrder.length).toBe(3);
        expect(game.activePlayerId).toBe(game.turnOrder[0]);
    });

    it('should assign only admin by default', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addPlayer('p3', 'Player 3');

        const state = game.getState();
        expect(state.players.find(p => p.id === 'p1')?.isAdmin).toBe(true);
        expect(state.players.find(p => p.id === 'p2')?.isCoAdmin).toBe(false);
        expect(state.players.find(p => p.id === 'p3')?.isCoAdmin).toBe(false);
    });

    it('should allow only admin to grant co-admin', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addPlayer('p3', 'Player 3');

        expect(() => game.setCoAdmin('p2', 'p3', true)).toThrow();
        expect(() => game.setCoAdmin('p1', 'p3', true)).not.toThrow();
        expect(game.getState().players.find(p => p.id === 'p3')?.isCoAdmin).toBe(true);
    });

    it('should ignore no-op co-admin updates', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');

        game.setCoAdmin('p1', 'p2', true);
        game.setCoAdmin('p1', 'p2', true); // no-op
        game.setCoAdmin('p1', 'p2', false);
        game.setCoAdmin('p1', 'p2', false); // no-op

        expect(game.events.map(e => e.type)).toEqual(['CO_ADMIN_UPDATED', 'CO_ADMIN_UPDATED']);
    });

    it('should reject game start by non-admin players', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addGift('Gift 1');
        game.addGift('Gift 2');

        expect(() => game.startGame(undefined, 'p2', false)).toThrow();

        game = new GameLogic();
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addPlayer('p3', 'Player 3');
        game.addGift('Gift 1');
        game.addGift('Gift 2');
        game.addGift('Gift 3');

        expect(() => game.startGame(undefined, 'p3', false)).toThrow();
        game.setCoAdmin('p1', 'p2', true);
        expect(() => game.startGame(undefined, 'p2', false)).not.toThrow();
    });

    it('should unwrap gift and advance turn', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addGift('Gift 1');
        game.addGift('Gift 2');

        // Force order for deterministic testing
        game.startGame();
        game.turnOrder = ['p1', 'p2'];
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;

        const gift = game.gifts[0];
        game.unwrapGift('p1', gift.id);

        expect(gift.ownerId).toBe('p1');
        expect(gift.isUnwrapped).toBe(true);
        expect(game.activePlayerId).toBe('p2');
    });

    it('should steal gift and set victim as active', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const gift = game.addGift('Gift 1');
        game.addGift('Gift 2');

        game.stealsPerGift = 3;
        game.startGame();
        // Setup scenarios: P1 has Gift 1. P2 is active.
        game.turnOrder = ['p1', 'p2'];
        gift.ownerId = 'p1';
        gift.isUnwrapped = true;
        game.activePlayerId = 'p2';
        game.currentPlayerIndex = 1;

        game.stealGift('p2', gift.id);

        expect(gift.ownerId).toBe('p2');
        expect(gift.stealsLeft).toBe(2);
        expect(game.activePlayerId).toBe('p1'); // Victim goes next
        // currentPlayerIndex should SHOULD be 1 still?
        // Wait, steal doesn't advance index.
    });

    it('should advance turn skipping players with gifts', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addPlayer('p3', 'Player 3');

        const g1 = game.addGift('G1');
        game.addGift('G2');
        game.addGift('G3');

        // P1 has gift. P2 has gift (maybe stole from P1 earlier? or P1 stole from P2?). 
        // Let's say P1 went, got gift. Index 0->1.
        // P2 went, stole from P1. Victim P1 went, got new gift.
        // Now it's P2's turn again? No, P2 has gift.
        // We need to test `advanceTurn` logic.

        game.startGame();
        game.turnOrder = ['p1', 'p2', 'p3'];

        // Scenario: P1 unwraps.
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;

        // P1 unwraps G1
        game.unwrapGift('p1', g1.id);

        // Should be P2
        expect(game.activePlayerId).toBe('p2');
        expect(game.currentPlayerIndex).toBe(1);
    });

    it('should enter FINAL_STEAL when everyone has a gift', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const g1 = game.addGift('G1');
        const g2 = game.addGift('G2');
        game.startGame();

        // Force order and state for deterministic testing
        game.turnOrder = ['p1', 'p2'];
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;

        // P1 unwraps G1
        game.unwrapGift('p1', g1.id);
        // It's P2's turn
        expect(game.activePlayerId).toBe('p2');

        // P2 unwraps G2
        game.unwrapGift('p2', g2.id);

        // Instead of ending, it should be FINAL_STEAL for P1
        expect(game.status).toBe('FINAL_STEAL');
        expect(game.activePlayerId).toBe('p1');
    });

    it('the last word cannot hand over a locked gift', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const g1 = game.addGift('G1');
        const g2 = game.addGift('G2');
        game.startGame();
        game.turnOrder = ['p1', 'p2'];
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;
        game.unwrapGift('p1', g1.id);
        game.unwrapGift('p2', g2.id);
        expect(game.status).toBe('FINAL_STEAL');
        expect(game.isStealable('p1', g2)).toBe(true);

        g1.stealsLeft = 0; // p1's gift is locked
        expect(game.isStealable('p1', g2)).toBe(false);
        expect(game.moveOptions().map(o => o.kind)).toEqual(['keep']);
        try { game.stealGift('p1', g2.id); } catch { /* refused */ }
        expect(g1.ownerId).toBe('p1');
        expect(g2.ownerId).toBe('p2');
    });

    it('should end game after passing final steal', () => {
        game.status = 'FINAL_STEAL';
        game.activePlayerId = 'p1';
        game.passFinalSteal('p1');
        expect(game.status).toBe('ENDED');
    });

    it('should force advance to a different scheduled player during PLAYING', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addGift('G1');
        game.addGift('G2');
        game.startGame();

        game.turnOrder = ['p1', 'p2'];
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;

        game.forceAdvanceTurn('p1');

        // "Force next turn" now means "let them go last": p1 still gets a turn later.
        expect(game.activePlayerId).toBe('p2');
        expect(game.turnOrder).toEqual(['p2', 'p1']);
    });

    it('should ignore duplicate force-end calls after game is already ended', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        game.addGift('G1');
        game.addGift('G2');
        game.startGame();

        game.forceEndGame('p1');
        game.forceEndGame('p1');

        expect(game.status).toBe('ENDED');
        expect(game.events.filter(e => e.type === 'FORCED_END_GAME')).toHaveLength(1);
    });

    it('should create history events for gameplay actions', () => {
        game.addPlayer('p1', 'Player 1');
        game.addPlayer('p2', 'Player 2');
        const g1 = game.addGift('G1', 'p1');
        game.addGift('G2', 'p2');
        game.startGame(undefined, 'p1');

        game.turnOrder = ['p1', 'p2'];
        game.activePlayerId = 'p1';
        game.currentPlayerIndex = 0;
        game.unwrapGift('p1', g1.id);
        game.stealGift('p2', g1.id);

        const eventTypes = game.events.map(e => e.type);
        expect(eventTypes).toContain('STARTED');
        expect(eventTypes).toContain('UNWRAPPED');
        expect(eventTypes).toContain('STOLEN');
    });

    it('should recover from partial persisted state without throwing', () => {
        expect(() => game.fromState({})).not.toThrow();
        expect(game.players.size).toBe(0);
        expect(game.status).toBe('LOBBY');
        expect(game.turnOrder).toEqual([]);
        expect(game.activePlayerId).toBeNull();
    });

    it('should sanitize and validate restored players/admin/co-admins', () => {
        game.fromState({
            players: [
                ['p1', { id: 'ignored', name: '  Host   Name  ' }],
                ['p2', { id: 'ignored', name: '\u0000Co\u0007 Admin' }],
            ],
            adminId: 'missing-admin',
            coAdminIds: ['p2', 'missing'],
        });

        expect(game.players.get('p1')?.name).toBe('Host Name');
        expect(game.players.get('p2')?.name).toBe('Co Admin');
        expect(game.adminId).toBe('p1');
        expect(Array.from(game.coAdminIds)).toEqual(['p2']);
    });

    it('should ignore invalid turn order and active player ids during restore', () => {
        game.fromState({
            players: [
                ['p1', { name: 'A' }],
                ['p2', { name: 'B' }],
            ],
            turnOrder: ['p1', 'missing', 'p2'],
            activePlayerId: 'missing',
            currentPlayerIndex: -5,
            status: 'NOT_A_STATUS',
        });

        expect(game.turnOrder).toEqual(['p1', 'p2']);
        expect(game.activePlayerId).toBeNull();
        expect(game.currentPlayerIndex).toBe(0);
        expect(game.status).toBe('LOBBY');
    });
    describe('steal rules', () => {
        // p1, p2, p3 in fixed order with one gift each.
        const setup = () => {
            game.addPlayer('p1', 'Player 1');
            game.addPlayer('p2', 'Player 2');
            game.addPlayer('p3', 'Player 3');
            const g1 = game.addGift('G1', 'p1');
            const g2 = game.addGift('G2', 'p2');
            const g3 = game.addGift('G3', 'p3');
            game.startGame(['p1', 'p2', 'p3']);
            return { g1, g2, g3 };
        };

        it('blocks the victim from immediately stealing the same gift back', () => {
            const { g1, g2 } = setup();
            game.unwrapGift('p1', g1.id);            // p1 has G1
            game.stealGift('p2', g1.id);             // p2 steals G1, p1 is up
            expect(game.activePlayerId).toBe('p1');
            expect(game.isStealable('p1', g1)).toBe(false);
            expect(() => game.stealGift('p1', g1.id)).toThrow(/cannot steal it back/);
            expect(g1.ownerId).toBe('p2');

            // p1 unwraps instead; the block clears and normal play resumes.
            game.unwrapGift('p1', g2.id);
            expect(game.lastSteal).toBeNull();
            expect(game.activePlayerId).toBe('p3'); // p2 already holds G1
        });

        it('still lets the victim steal a different gift', () => {
            const { g1, g2 } = setup();
            game.unwrapGift('p1', g1.id);
            game.unwrapGift('p2', g2.id);            // p3 is up
            game.stealGift('p3', g1.id);             // p1 is victim
            expect(game.isStealable('p1', g2)).toBe(true);
            game.stealGift('p1', g2.id);             // p2 is victim
            expect(game.activePlayerId).toBe('p2');
            expect(game.isStealable('p2', g2)).toBe(false);
            expect(game.isStealable('p2', g1)).toBe(true);
        });

        it('final turn is a swap that ends the game with one gift per player', () => {
            const { g1, g2, g3 } = setup();
            game.unwrapGift('p1', g1.id);
            game.unwrapGift('p2', g2.id);
            game.unwrapGift('p3', g3.id);
            expect(game.status).toBe('FINAL_STEAL');
            expect(game.activePlayerId).toBe('p1');

            // No unwrapping a second gift during the final turn.
            game.unwrapGift('p1', g3.id);
            expect(game.status).toBe('FINAL_STEAL');

            game.stealGift('p1', g3.id);
            expect(game.status).toBe('ENDED');
            expect(g3.ownerId).toBe('p1');
            expect(g1.ownerId).toBe('p3');
            for (const id of ['p1', 'p2', 'p3']) {
                expect(game.gifts.filter(g => g.ownerId === id)).toHaveLength(1);
            }
            expect(game.events.at(-1)?.type).toBe('SWAPPED');
        });

        it('persists the steal-back block across save/restore', () => {
            const { g1 } = setup();
            game.unwrapGift('p1', g1.id);
            game.stealGift('p2', g1.id);
            const restored = new GameLogic();
            restored.fromState(JSON.parse(JSON.stringify(game.toState())));
            expect(restored.lastSteal).toEqual({ giftId: g1.id, victimId: 'p1' });
            expect(() => restored.stealGift('p1', g1.id)).toThrow();
        });
    });

    describe('gift privacy', () => {
        it('hides wrapped gift contents from everyone except the giver until the game ends', () => {
            game.addPlayer('p1', 'Player 1');
            game.addPlayer('p2', 'Player 2');
            const g1 = game.addGift('Secret lamp', 'p1');
            game.addGift('Secret fish', 'p2');

            const forP2 = game.getState('p2');
            expect(forP2.gifts.find(g => g.id === g1.id)).toBeUndefined(); // lobby: no real ID for others' gifts
            expect(forP2.gifts.filter(g => g.submittedById === null).map(g => g.description)).toEqual(['']);
            expect(forP2.gifts.find(g => g.submittedById === 'p2')?.description).toBe('Secret fish');
            expect(game.getState(null).gifts.every(g => g.description === '')).toBe(true);
            // Redaction must not touch the real data.
            expect(g1.description).toBe('Secret lamp');

            game.startGame(['p1', 'p2']);
            game.unwrapGift('p1', g1.id);
            expect(game.getState('p2').gifts.find(g => g.id === g1.id)?.description).toBe('Secret lamp');

            game.forceEndGame('p1');
            expect(game.getState(null).gifts.map(g => g.description).sort()).toEqual(['Secret fish', 'Secret lamp']);
        });
    });
    describe('robustness', () => {
        it('dedupes and completes a custom turn order', () => {
            game.addPlayer('p1', 'P1');
            game.addPlayer('p2', 'P2');
            game.addPlayer('p3', 'P3');
            game.addGift('G1', 'p1');
            game.startGame(['p2', 'p2', 'ghost', 42 as any, 'p1'], undefined, true);
            expect(game.turnOrder).toEqual(['p2', 'p1', 'p3']);
            expect(game.activePlayerId).toBe('p2');
        });

        it('does not strand a robbed player when there is nothing else to take (short-handed game)', () => {
            // Force-started with 1 gift for 2 players.
            game.addPlayer('p1', 'P1');
            game.addPlayer('p2', 'P2');
            const g1 = game.addGift('G1', 'p1');
            game.stealsPerGift = 3;
            game.startGame(['p1', 'p2'], 'p1', true);
            game.unwrapGift('p1', g1.id);
            expect(game.activePlayerId).toBe('p2');
            game.stealGift('p2', g1.id);
            // p1 has no wrapped gift to open, so the steal-back block is waived.
            expect(game.activePlayerId).toBe('p1');
            expect(game.isStealable('p1', g1)).toBe(true);
            game.stealGift('p1', g1.id);
            game.stealGift('p2', g1.id);
            // Gift is now locked (3 steals) and nobody can move: the game ends instead of freezing.
            expect(g1.stealsLeft).toBe(0);
            expect(game.status).toBe('ENDED');
            expect(game.activePlayerId).toBeNull();
        });

        it('skips a player who has nothing to unwrap or steal', () => {
            game.addPlayer('p1', 'P1');
            game.addPlayer('p2', 'P2');
            game.addPlayer('p3', 'P3');
            const g1 = game.addGift('G1', 'p1');
            game.startGame(['p1', 'p2', 'p3'], 'p1', true);
            g1.stealsLeft = 0; // locked
            game.unwrapGift('p1', g1.id);
            // p2 and p3 have no possible move, so play goes straight to p1's final choice.
            expect(game.status).toBe('FINAL_STEAL');
            expect(game.activePlayerId).toBe('p1');
        });

        it('does not tell players who brought other gifts, and shuffles the pile at start', () => {
            game.addPlayer('p1', 'P1');
            game.addPlayer('p2', 'P2');
            for (let i = 0; i < 12; i++) game.addGift(`Extra ${i}`);
            const mine = game.addGift('Mine', 'p1');
            game.addGift('Theirs', 'p2');
            const before = game.gifts.map(g => g.id);
            game.startGame(['p1', 'p2']);
            expect(game.gifts.map(g => g.id).sort()).toEqual([...before].sort());
            expect(game.gifts.map(g => g.id)).not.toEqual(before); // 14 gifts: same order is ~1 in 87 billion

            const view = game.getState('p1');
            expect(view.gifts.filter(g => g.submittedById !== null).map(g => g.id)).toEqual([mine.id]);
            expect(view.players.every(p => p.hasGift)).toBe(true);
        });

        it('names who brought each gift at the end, or once it is opened when the host turns that on', () => {
            game.addPlayer('p1', 'P1');
            game.addPlayer('p2', 'P2');
            game.addGift('Lamp', 'p1');
            game.addGift('Fish', 'p2');
            game.startGame(['p1', 'p2']);
            const first = game.activePlayerId!;
            const target = game.gifts.find(g => g.submittedById !== first)!;
            game.unwrapGift(first, target.id);
            const other = first === 'p1' ? 'p2' : 'p1';
            const giverOf = (viewer: string, opts = {}) => game.getState(viewer, opts).gifts.find(g => g.id === target.id)!.submittedById;
            // By default the opened gift's giver stays secret from everyone else.
            expect(giverOf(first)).toBeNull();
            // With the host setting on, it's named once opened, but wrapped gifts still aren't.
            expect(giverOf(first, { giversOnOpen: true })).toBe(other);
            const wrapped = game.getState(other, { giversOnOpen: true }).gifts.find(g => !g.isUnwrapped)!;
            expect(wrapped.submittedById).toBeNull();
            // At the end, everyone sees every giver.
            game.forceEndGame('p1');
            expect(game.getState(other).gifts.map(g => g.submittedById).sort()).toEqual(['p1', 'p2']);
            expect(game.getState(null).gifts.map(g => g.submittedById).sort()).toEqual(['p1', 'p2']);
        });
    });
    describe('text cleaning', () => {
        it('strips invisible and direction-changing characters from names', () => {
            game.addPlayer('p1', 'Ali\u200bce\u202e \ufeff');
            expect(game.players.get('p1')?.name).toBe('Alice');
        });

        it('never cuts an emoji in half when clamping length', () => {
            game.addPlayer('p1', '🎁'.repeat(40));
            const name = game.players.get('p1')!.name;
            expect(Array.from(name)).toHaveLength(24);
            expect(name).toBe('🎁'.repeat(24));
        });

        it('rejects gift descriptions that are not text', () => {
            game.addPlayer('p1', 'P1');
            expect(() => game.addGift({ evil: true } as any, 'p1')).toThrow(/cannot be empty/);
            expect(() => game.addGift(12345 as any, 'p1')).toThrow(/cannot be empty/);
        });
    });
    it('force-starting with no gifts ends the game instead of leaving a player stuck', () => {
        game.addPlayer('p1', 'P1');
        game.addPlayer('p2', 'P2');
        game.startGame(['p1', 'p2'], 'p1', true);
        expect(game.status).toBe('ENDED');
        expect(game.activePlayerId).toBeNull();
    });
});
