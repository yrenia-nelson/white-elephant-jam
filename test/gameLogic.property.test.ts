import { describe, it, expect, afterEach, vi } from 'vitest';
import fc from 'fast-check';
import { GameLogic, type Gift } from '../worker/gameLogic';
import { STEALS_PER_GIFT } from '../shared/protocol';

// Property tests on the real rules: thousands of random games, played through GameLogic itself
// (no model of it), checking after every step that the game stays fair and finishes.
//
// The steal-back rule, as the code has it (GameLogic.isStealable / stealGift): whoever was just
// robbed can't take that same gift straight back on their next move (lastSteal = {giftId, victimId}).
// Opening a gift clears it; sending someone to the back of the line keeps it. The only exception:
// when the robbed player has no other move at all (no wrapped gift, nothing else stealable), the
// block is waived so the game can't freeze.

const S = STEALS_PER_GIFT;

/** A seeded Math.random, so a failing game replays (and shrinks) the same way every time. */
function seedRandom(seed: number) {
    let a = seed >>> 0;
    vi.spyOn(Math, 'random').mockImplementation(() => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    });
}

afterEach(() => { vi.restoreAllMocks(); });

/** A cheap assert for the hot loop (expect() is slow over millions of checks). */
function must(cond: unknown, message: string): asserts cond {
    if (!cond) {
        const e = new Error(message);
        e.name = 'AssertionError';
        throw e;
    }
}

const KINDS = [
    ['join', 4], ['leave', 1], ['remove', 1], ['addGift', 5], ['updateGift', 1], ['removeGift', 1],
    ['hostPlays', 1], ['coAdmin', 1], ['start', 3], ['late', 1],
    ['open', 6], ['steal', 4], ['grab', 6], ['stealBack', 2], ['option', 4], ['play', 3], ['pass', 2], ['auto', 2],
    ['defer', 1], ['forceNext', 1], ['forceEnd', 1], ['undo', 2], ['shake', 1],
] as const;
type Kind = typeof KINDS[number][0];
type Step = { k: Kind; a: number; b: number; f: boolean };

const stepArb: fc.Arbitrary<Step> = fc.record({
    k: fc.oneof(...KINDS.map(([k, weight]) => ({ arbitrary: fc.constant(k as Kind), weight }))),
    a: fc.nat(20),
    b: fc.nat(20),
    f: fc.boolean(),
});

/** What the test remembers about the game, beside the game itself (rolled back along with an undo). */
type Book = {
    /** Successful steals per gift id, counted from ownership changes. */
    steals: Record<string, number>;
    /** The latest steal: who was robbed of which gift, and whether they had any other move. */
    justRobbed: { giftId: string; victimId: string; noOtherMove: boolean } | null;
    /** Moves made since the start (opens, steals, swaps, keeps). */
    moves: number;
    forceEnded: boolean;
};

class Harness {
    game = new GameLogic();
    nextId = 0;
    nextPlayer = 0;
    /** Every gift that should be in the game right now (added, not taken back). */
    expected = new Set<string>();
    /** Unique secrets per gift, to look for in what each viewer is sent. */
    secrets = new Map<string, string[]>();
    book: Book = { steals: {}, justRobbed: null, moves: 0, forceEnded: false };
    /** One level of undo, like GameState.withUndo: set by moves that change the game. */
    undo: { snapshot: ReturnType<GameLogic['moveState']>; book: Book } | null = null;
    log: string[] = [];

    constructor() {
        let n = 0;
        this.game.generateId = () => `id${++n}x`;
    }

    ids() { return [...this.game.players.keys()]; }
    pick<T>(items: T[], i: number): T | undefined { return items.length ? items[i % items.length] : undefined; }

    /** GameState.withUndo: run a move, and remember how to take it back if it changed anything. */
    withUndo(move: () => void) {
        const snapshot = this.game.moveState();
        const book = structuredClone(this.book);
        const before = JSON.stringify(snapshot);
        move();
        if (JSON.stringify(this.game.moveState()) !== before) this.undo = { snapshot, book };
    }

    apply(step: Step) {
        const g = this.game;
        const ids = this.ids();
        const p = this.pick(ids, step.a);
        const q = this.pick(ids, step.b);
        const gift = this.pick(g.gifts, step.b);
        switch (step.k) {
            case 'join':
                if (g.status !== 'LOBBY' || ids.length >= 8) return;
                g.addPlayer(`p${this.nextPlayer}`, `Name${this.nextPlayer++}`);
                return;
            case 'leave':
                if (!p) return;
                this.dropGiftsOf(p, () => g.leaveLobby(p));
                return;
            case 'remove':
                if (!p || !q) return;
                this.dropGiftsOf(q, () => g.removePlayer(p, q));
                return;
            case 'addGift': {
                if (!p) return;
                const n = this.nextId++;
                const secrets = [`zzdesc${n}zz`];
                const product = step.f ? { link: `https://shop.example/zzlink${n}zz`, photo: `https://shop.example/zzphoto${n}zz.jpg` } : undefined;
                if (product) secrets.push(`zzlink${n}zz`, `zzphoto${n}zz`);
                const added = g.addGift(`a gift ${secrets[0]}`, p, step.b % 2 ? '🧸' : undefined, undefined, product);
                this.expected.add(added.id);
                this.secrets.set(added.id, secrets);
                return;
            }
            case 'updateGift': {
                if (!p) return;
                const mine = g.gifts.find(x => x.submittedById === p);
                if (!mine) return;
                const n = this.nextId++;
                g.updateGift(mine.id, `changed zzdesc${n}zz`, p);
                this.secrets.get(mine.id)!.push(`zzdesc${n}zz`);
                return;
            }
            case 'removeGift': {
                if (!p) return;
                const mine = g.gifts.find(x => x.submittedById === p);
                if (!mine) return;
                g.removeGift(mine.id, p);
                this.expected.delete(mine.id);
                return;
            }
            case 'hostPlays':
                if (!g.adminId) return;
                this.dropGiftsOf(g.adminId, () => g.setHostPlays(g.adminId!, step.f), !step.f);
                return;
            case 'coAdmin':
                if (!g.adminId || !q) return;
                g.setCoAdmin(g.adminId, q, step.f);
                return;
            case 'start': {
                if (!p) return;
                // Sometimes a custom order (with junk in it), sometimes forced (fewer gifts than players).
                const order = step.b % 3 === 0 ? undefined : [...ids].reverse().concat(['nobody', ids[0] ?? '']);
                const startedBefore = g.status;
                g.startGame(order, step.b % 4 === 1 ? undefined : p, step.f && step.b % 5 === 0);
                if (startedBefore === 'LOBBY' && g.status !== 'LOBBY') {
                    this.undo = null;
                    // The game may end at once (nobody can move) or begin.
                }
                return;
            }
            case 'late': {
                if (g.status !== 'PLAYING' || ids.length >= 10) return;
                const id = `p${this.nextPlayer}`;
                const n = this.nextId++;
                g.addLatePlayer(id, `Late${this.nextPlayer++}`, `late gift zzdesc${n}zz`);
                const added = g.gifts.at(-1)!;
                this.expected.add(added.id);
                this.secrets.set(added.id, [`zzdesc${n}zz`]);
                // GameState's ADD_SEAT leaves the undo slot alone, so an undo right after a late
                // arrival drops their gift (see the regression test below). Until that's settled,
                // the harness forgets the undo here so the other rules keep getting explored.
                this.undo = null;
                return;
            }
            case 'open': {
                const actor = step.f ? g.activePlayerId : p;
                if (!actor || !gift) return;
                this.withUndo(() => g.unwrapGift(actor, gift.id));
                return;
            }
            case 'steal': {
                const actor = step.f ? g.activePlayerId : p;
                if (!actor || !gift) return;
                this.withUndo(() => g.stealGift(actor, gift.id));
                return;
            }
            case 'grab': {
                // The active player steals something they're allowed to (the common real move).
                const actor = g.activePlayerId;
                const target = this.pick(g.gifts.filter(x => actor && g.isStealable(actor, x)), step.b);
                if (actor && target) this.withUndo(() => g.stealGift(actor, target.id));
                return;
            }
            case 'stealBack': {
                // Someone just robbed tries to take that gift straight back.
                const actor = g.activePlayerId;
                if (actor && g.lastSteal) this.withUndo(() => g.stealGift(actor, g.lastSteal!.giftId));
                return;
            }
            case 'option': {
                const options = g.moveOptions();
                const o = this.pick(options, step.b);
                if (o) this.withUndo(() => { must(g.applyMoveOption(o.id), 'a listed move option was refused'); });
                return;
            }
            case 'play':
                // A timed-out turn, or a host's "pick for them".
                this.withUndo(() => g.playForActivePlayer());
                return;
            case 'pass':
                if (g.activePlayerId) this.withUndo(() => g.passFinalSteal(step.f ? g.activePlayerId! : p!));
                return;
            case 'auto':
                // A disconnect (marked away) or coming back; GameState then plays for away players.
                if (!p || !q) return;
                g.setAutoPlay(p, step.f ? q : p, step.f, step.b % 2 === 0);
                if (g.activePlayerId && g.players.get(g.activePlayerId)?.autoPlay) this.withUndo(() => g.playForActivePlayer());
                return;
            case 'defer':
                if (!p) return;
                this.withUndo(() => g.deferTurn(p, step.f));
                return;
            case 'forceNext':
                if (!p) return;
                this.withUndo(() => g.forceAdvanceTurn(p));
                return;
            case 'forceEnd':
                if (!p || step.b % 3) return; // rare: most games should play out
                this.withUndo(() => {
                    const was = g.status;
                    g.forceEndGame(p);
                    if (was !== 'ENDED' && g.status === 'ENDED') this.book.forceEnded = true;
                });
                return;
            case 'undo': {
                if (!this.undo) return;
                const { snapshot, book } = this.undo;
                this.undo = null;
                g.restoreMoveState(snapshot);
                this.book = book;
                return;
            }
            case 'shake':
                if (p && gift) g.shakeGift(p, gift.id);
                return;
        }
    }

    /** Runs a lobby action that may take `playerId`'s gift with it. */
    private dropGiftsOf(playerId: string, act: () => void, expectDrop = true) {
        act();
        if (!expectDrop) return;
        const still = new Set(this.game.gifts.map(x => x.id));
        for (const id of [...this.expected]) if (!still.has(id) && this.game.status === 'LOBBY') {
            // Only that player's gift may go.
            this.expected.delete(id);
            must(this.wasSubmittedBy(id, playerId), `gift ${id} vanished with ${playerId}`);
        }
    }
    private submitters = new Map<string, string | null>();
    private wasSubmittedBy(giftId: string, playerId: string) { return this.submitters.get(giftId) === playerId; }

    /** Runs one step and checks every invariant afterwards. */
    step(step: Step) {
        const g = this.game;
        const fingerprint = () => JSON.stringify({ ...g.toState(), events: [g.events.length, g.events.at(-1)?.id] });
        const before = fingerprint();
        const pre = structuredClone(g.gifts);
        const preStatus = g.status;
        for (const x of g.gifts) this.submitters.set(x.id, x.submittedById);
        let threw: unknown = null;
        try {
            this.apply(step);
        } catch (e) {
            threw = e;
        }
        this.log.push(`${step.k}(${step.a},${step.b},${step.f})${threw ? ' threw' : ''} -> ${g.status} active=${g.activePlayerId}`);
        // A refused action changes nothing (no half-done moves).
        if (threw) {
            if (!(threw instanceof Error) || threw.name === 'AssertionError') throw threw;
            must(fingerprint() === before, `${step.k} threw "${(threw as Error).message}" but changed the game`);
            return;
        }
        // (An undo puts back an earlier position; its book comes back with it.)
        if (step.k !== 'undo' && (preStatus !== 'LOBBY' || g.status !== 'LOBBY')) this.noteMoves(pre, preStatus);
        this.check();
    }

    /** Works out what moved (from the gifts themselves) and checks the steal rules. */
    private noteMoves(pre: Gift[], preStatus: string) {
        const g = this.game;
        if (preStatus === 'LOBBY') { this.book.steals = {}; this.book.justRobbed = null; this.book.moves = 0; return; }
        const byId = new Map(pre.map(x => [x.id, x]));
        let opened = 0;
        const stolen: { gift: Gift; from: string; to: string }[] = [];
        for (const x of g.gifts) {
            const old = byId.get(x.id);
            if (!old) continue; // a late arrival's gift
            if (!old.isUnwrapped && x.isUnwrapped) opened++;
            if (old.isUnwrapped && old.ownerId !== x.ownerId) {
                if (x.stealsLeft === old.stealsLeft - 1) stolen.push({ gift: x, from: old.ownerId!, to: x.ownerId! });
                else {
                    // The only other way an opened gift changes hands: handed over in the final swap.
                    must(x.stealsLeft === old.stealsLeft, `gift ${x.id} changed hands without a steal`);
                    must(preStatus === 'FINAL_STEAL' && g.status === 'ENDED', `gift ${x.id} handed over outside the final swap`);
                }
            } else {
                must(x.stealsLeft === old.stealsLeft, `gift ${x.id} lost a steal without changing hands`);
            }
        }
        must(opened + stolen.length <= 1, 'more than one move in a step');
        const kept = preStatus === 'FINAL_STEAL' && g.status === 'ENDED' && opened + stolen.length === 0;
        if (opened) {
            this.book.moves++;
            this.book.justRobbed = null;
        }
        if (kept && !this.book.forceEnded) this.book.moves++;
        if (kept) this.book.justRobbed = null;
        for (const s of stolen) {
            this.book.moves++;
            this.book.steals[s.gift.id] = (this.book.steals[s.gift.id] ?? 0) + 1;
            const jr = this.book.justRobbed;
            if (jr && jr.giftId === s.gift.id && jr.victimId === s.to) {
                must(jr.noOtherMove, `${s.to} stole gift ${s.gift.id} straight back from ${s.from}`);
            }
            // Did the person just robbed have anything else they could do?
            const victim = s.from;
            const wrapped = g.gifts.some(x => !x.isUnwrapped && !x.ownerId);
            const other = g.gifts.some(x => x.id !== s.gift.id && x.isUnwrapped && x.ownerId && x.ownerId !== victim && x.stealsLeft > 0);
            this.book.justRobbed = g.status === 'ENDED' ? null : { giftId: s.gift.id, victimId: victim, noOtherMove: !wrapped && !other };
        }
    }

    check() {
        const g = this.game;
        // Gift ids are unique, and no gift appears or disappears.
        const ids = g.gifts.map(x => x.id);
        must(new Set(ids).size === ids.length, 'duplicate gift ids');
        if (ids.length !== this.expected.size || ids.some(id => !this.expected.has(id))) expect([...ids].sort(), 'gifts lost or duplicated').toEqual([...this.expected].sort());

        // Each player holds at most one gift; only players hold gifts, and only opened ones.
        const held = new Map<string, number>();
        for (const x of g.gifts) {
            must(x.stealsLeft >= 0 && x.stealsLeft <= S, `gift ${x.id} has ${x.stealsLeft} steals left`);
            must(!!x.ownerId === x.isUnwrapped, `gift ${x.id}: opened and owned must go together`);
            if (x.ownerId) {
                must(g.players.has(x.ownerId), `gift ${x.id} held by a player who isn't here`);
                held.set(x.ownerId, (held.get(x.ownerId) ?? 0) + 1);
            }
            // No gift is stolen more than STEALS_PER_GIFT times.
            const steals = this.book.steals[x.id] ?? 0;
            must(steals <= S, `gift ${x.id} stolen ${steals} times`);
            if (g.status !== 'LOBBY') must(S - x.stealsLeft === steals, `gift ${x.id}: ${steals} steals seen, but ${x.stealsLeft} left`);
        }
        for (const [pid, n] of held) must(n === 1, `${pid} holds ${n} gifts`);

        if (g.status === 'PLAYING' || g.status === 'FINAL_STEAL') {
            // Someone is always up, and they can always do something: the game never freezes.
            const active = g.activePlayerId;
            must(active !== null && g.players.has(active), `${g.status} with nobody's turn`);
            if (g.status === 'PLAYING') {
                must(!held.get(active!), 'the player up already holds a gift');
                must(g.hasLegalMove(active!), 'the player up has no legal move');
            } else {
                must(held.get(active!) === 1, 'the final turn needs a gift to keep or swap');
            }
            // Every game ends within a bounded number of moves.
            must(this.book.moves <= this.bound(), `${this.book.moves} moves, over the bound of ${this.bound()}`);
        }

        if (g.status === 'ENDED' && !this.book.forceEnded) {
            // A game that played out: nothing is left on the pile, and if there was a gift for
            // everyone, everyone who plays holds exactly one.
            must(g.gifts.every(x => x.isUnwrapped), 'a gift was left wrapped at the end');
            const gifters = g.gifterIds();
            if (g.gifts.length >= gifters.length) {
                for (const pid of gifters) must(held.get(pid) === 1, `${pid} finished without a gift`);
            }
        }

        this.checkPrivacy();
    }

    bound() { return this.game.gifts.length * (1 + S) + 1; }

    /** Unopened gift details never reach anyone but the person who brought them, until the end. */
    private checkPrivacy() {
        const g = this.game;
        if (g.status === 'ENDED') return;
        const views: [string | null, { giversOnOpen?: boolean }][] = [[null, {}], [null, { giversOnOpen: true }], ...this.ids().map(id => [id, {}] as [string, { giversOnOpen?: boolean }])];
        for (const [viewer, opts] of views) {
            {
                const state = g.getState(viewer, opts);
                // Events never change once logged, so only the newest few can hold anything new.
                const json = JSON.stringify({ ...state, events: state.events.slice(-4) });
                g.gifts.forEach((x, i) => {
                    if (x.isUnwrapped || x.submittedById === viewer) return;
                    for (const secret of this.secrets.get(x.id) ?? []) {
                        must(!json.includes(secret), `${viewer ?? 'a watcher'} can see ${secret}`);
                    }
                    const seen = state.gifts[i];
                    const who = viewer ?? 'a watcher';
                    must(seen.description === '' && seen.icon === undefined && seen.link === undefined && seen.photo === undefined, `${who} can see inside wrapped gift ${x.id}`);
                    must(seen.submittedById === null, `${who} can see who brought a wrapped gift`);
                    if (seen.wrap) must(Object.keys(seen.wrap).sort().join() === 'shape,size', `${who} can see how wrapped gift ${x.id} weighs or sounds`);
                    if (g.status === 'LOBBY') {
                        must(seen.wrap === undefined, `${who} can see a wrapping in the lobby`);
                        must(!json.includes(`"${x.id}"`), `${who} sees a real gift id in the lobby`);
                    }
                });
            }
        }
    }

    /** Plays the game out (as if everyone were on auto-play): it must end, and soon. */
    finish() {
        const g = this.game;
        let guard = this.bound() + 2;
        while (g.status === 'PLAYING' || g.status === 'FINAL_STEAL') {
            must(guard-- > 0, 'the game did not end within its move bound');
            const before = JSON.stringify(g.moveState());
            this.step({ k: 'play', a: 0, b: 0, f: false });
            must(JSON.stringify(g.moveState()) !== before, 'playing for the active player did nothing');
        }
    }
}

/** Sets up a lobby that is likely to get going: a few players, most with a gift. */
const prelude = (n: number): Step[] => [
    ...Array.from({ length: n }, (_, i) => ({ k: 'join' as const, a: i, b: 0, f: false })),
    ...Array.from({ length: n }, (_, i) => ({ k: 'addGift' as const, a: i, b: i, f: i % 2 === 0 })),
];

function runGame(seed: number, steps: Step[], players = 0) {
    seedRandom(seed);
    const h = new Harness();
    try {
        for (const s of [...prelude(players), ...steps]) h.step(s);
        h.finish();
    } catch (e) {
        (e as Error).message += `\n  steps:\n    ${h.log.slice(-40).join('\n    ')}`;
        throw e;
    }
    return h;
}

describe('GameLogic properties (random games)', () => {
    it('keeps every invariant through fully random action sequences', () => {
        fc.assert(fc.property(fc.integer(), fc.array(stepArb, { maxLength: 120, size: 'max' }), (seed, steps) => {
            runGame(seed, steps);
        }), { numRuns: 1500 });
    }, 180_000);

    it('keeps every invariant in games that get going (2-7 players, gifts in)', () => {
        fc.assert(fc.property(fc.integer(), fc.integer({ min: 2, max: 7 }), fc.array(stepArb, { minLength: 20, maxLength: 150, size: 'max' }), (seed, n, steps) => {
            runGame(seed, [{ k: 'start', a: 0, b: 3, f: false }, ...steps], n);
        }), { numRuns: 2000 });
    }, 180_000);

    it('plays a long game to the end using only real moves', () => {
        // Only moves (no host tools): a clean game where every rule should hold tightest.
        const moveArb: fc.Arbitrary<Step> = fc.record({
            k: fc.constantFrom<Kind>('open', 'steal', 'grab', 'grab', 'grab', 'stealBack', 'option', 'pass'),
            a: fc.nat(20), b: fc.nat(20), f: fc.constant(true),
        });
        fc.assert(fc.property(fc.integer(), fc.integer({ min: 2, max: 8 }), fc.array(moveArb, { minLength: 30, maxLength: 200, size: 'max' }), (seed, n, steps) => {
            const h = runGame(seed, [{ k: 'start', a: 0, b: 3, f: false }, ...steps], n);
            expect(h.game.status).toBe('ENDED');
        }), { numRuns: 800 });
    }, 180_000);
});

describe('GameLogic regressions found by the property tests', () => {
    // Found by fast-check (shrunk): a move, then the host adds a late arrival, then the host undoes
    // that move. restoreMoveState puts back the gifts and turn order from before the late arrival,
    // so their gift vanishes and they're no longer in the turn order: they finish without a gift.
    // GameState's ADD_SEAT doesn't clear the one-level undo. Marked `fails` until the behaviour
    // is decided (e.g. clear the undo on a late arrival, or keep late gifts through an undo).
    it.fails('an undo after a late arrival keeps their gift and their turn', () => {
        const g = new GameLogic();
        g.addPlayer('a', 'Ann');
        g.addPlayer('b', 'Bob');
        g.addGift('mug', 'a');
        g.addGift('socks', 'b');
        g.startGame(['a', 'b'], 'a');
        const before = g.moveState(); // what GameState.withUndo keeps
        g.unwrapGift('a', g.gifts.find(x => !x.isUnwrapped)!.id);
        g.addLatePlayer('c', 'Cat', 'a candle'); // ADD_SEAT mid-game
        g.restoreMoveState(before); // UNDO
        expect(g.gifts.some(x => x.submittedById === 'c')).toBe(true);
        expect(g.turnOrder).toContain('c');
    });
});
