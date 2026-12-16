import { describe, it, expect } from 'vitest';
import { GameLogic } from '../worker/gameLogic';

// The game-rule Quint specs, replayed through the real code. A spec is a model of the rules written
// by hand; its invariants only say the model is right. This checks the code is the model: every run
// scripts/spec-traces.mjs wrote (npm run spec) is played through GameLogic a step at a time, and after
// every step the gifts, steals, whose turn and the rest must match the spec's state. Both ways: before
// each step, what every player may open, steal or swap for in the code must be exactly what the spec
// allowed then (so a move the code allows and the spec forbids fails too, not only the reverse).
//
// A failure names the run (its seed is in the file name: `quint run ... --seed <n> --mbt --out-itf`
// writes it again) and the step.

type Itf = { states: Record<string, unknown>[] };
const files = import.meta.glob('../spec/traces/*/*.itf.json', { eager: true, import: 'default' }) as Record<string, Itf>;
const runsOf = (spec: string) => Object.entries(files).filter(([path]) => path.includes(`/traces/${spec}/`));

/** ITF values as plain JS: numbers, Maps, Sets, arrays and records. */
function decode(v: unknown): any {
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if ('#bigint' in o) return Number(o['#bigint']);
        if ('#map' in o) return new Map((o['#map'] as unknown[][]).map(([k, x]) => [decode(k), decode(x)]));
        if ('#set' in o) return new Set((o['#set'] as unknown[]).map(decode));
        if ('#tup' in o) return (o['#tup'] as unknown[]).map(decode);
        return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]));
    }
    return v;
}
type State = Record<string, any>;
const states = (run: Itf): State[] => run.states.map(decode);
/** The gift the step picked (its nondet `g`). */
const picked = (s: State): number | undefined => s['mbt::nondetPicks']?.g?.tag === 'Some' ? s['mbt::nondetPicks'].g.value : undefined;
const sorted = (xs: Iterable<number>) => [...xs].sort((a, b) => a - b);

/** Spec gift numbers <-> the code's gift IDs, and the gifts in the code. */
function giftsOf(game: GameLogic, ids: Map<number, string>) {
    const gift = (n: number) => game.gifts.find(g => g.id === ids.get(n))!;
    const numbers = [...ids.keys()];
    return { gift, numbers, which: (pred: (n: number) => boolean) => sorted(numbers.filter(pred)) };
}

function newGame(players: string[]) {
    const game = new GameLogic();
    let n = 0;
    game.generateId = () => `id${++n}`;
    for (const p of players) game.addPlayer(p, p);
    return game;
}

describe('spec/ownGift.qnt, replayed through GameLogic (the forward pass)', () => {
    const runs = runsOf('ownGift');
    const ORDER = ['ann', 'bob', 'cat'];
    const NONE = '';

    function setUp(s0: State) {
        const game = newGame(ORDER);
        const ids = new Map<number, string>();
        // One each, or one brought by someone who isn't playing ("out": nobody's gift here, and someone
        // at the table brought none, so it's force-started).
        for (const [n, by] of [...(s0.brought as Map<number, string>)].sort(([a], [b]) => a - b)) {
            ids.set(n, game.addGift(`Gift ${n}`, by === 'out' ? undefined : by).id);
        }
        game.setStealsPerGift(s0.stealsLeft.get(1), 'ann');
        if (s0.never) game.setNoOwnGift(true, 'ann');
        game.startGame(ORDER, 'ann', true);
        return { game, ids, ...giftsOf(game, ids) };
    }

    it('has runs to replay (npm run spec writes them), and they reach the cases that matter', () => {
        expect(runs.length, 'no runs in spec/traces/ownGift: run npm run spec first').toBeGreaterThan(50);
        const all = runs.flatMap(([, r]) => states(r));
        const seen = (pred: (s: State) => boolean) => all.some(pred);
        expect(seen(s => s.never)).toBe(true);
        expect(seen(s => !s.never)).toBe(true);
        expect(seen(s => [...s.brought.values()].includes('out'))).toBe(true);
        expect(seen(s => s['mbt::actionTaken'] === 'steal')).toBe(true);
        // With "never your own", someone had to open their own (nothing else to do).
        expect(seen(s => s.never && s.moved.kind === 'unwrap' && s.brought.get(s.moved.gift) === s.moved.who)).toBe(true);
        expect(seen(s => s.status === 'DONE')).toBe(true);
    });

    for (const [path, run] of runs) {
        const name = path.split('/').pop()!;
        it(`plays ${name} the same`, () => {
            const ss = states(run);
            const { game, ids, gift, which } = setUp(ss[0]);
            const check = (s: State, step: number) => {
                const at = `${name}, step ${step}`;
                for (const [n, owner] of s.owner as Map<number, string>) {
                    expect(gift(n).ownerId ?? NONE, `${at}: who holds gift ${n}`).toBe(owner);
                    expect(gift(n).isUnwrapped, `${at}: gift ${n} open`).toBe(owner !== NONE);
                    expect(gift(n).stealsLeft, `${at}: gift ${n}'s steals left`).toBe(s.stealsLeft.get(n));
                }
                if (s.status === 'PLAYING') {
                    expect(game.status, `${at}: status`).toBe('PLAYING');
                    expect(game.activePlayerId, `${at}: whose turn`).toBe(s.active);
                    expect(game.currentPlayerIndex, `${at}: the turn order's place`).toBe(s.cur);
                    const ls = s.lastSteal.gift === 0 ? null : { giftId: ids.get(s.lastSteal.gift), victimId: s.lastSteal.victim };
                    expect(game.lastSteal, `${at}: the steal-back block`).toEqual(ls);
                } else {
                    // Done: on to the last word (or the way back), or over. (spec/boomerang.qnt from there.)
                    expect(game.status, `${at}: status`).not.toBe('PLAYING');
                }
            };
            check(ss[0], 0);
            for (let i = 1; i < ss.length; i++) {
                const before = ss[i - 1], s = ss[i];
                if (before.status === 'PLAYING') {
                    for (const p of ORDER) {
                        expect(which(n => game.canUnwrap(p, gift(n))), `${name}, before step ${i}: what ${p} may open`).toEqual(sorted(s.openBefore.get(p)));
                        expect(which(n => game.isStealable(p, gift(n))), `${name}, before step ${i}: what ${p} may steal`).toEqual(sorted(s.stealBefore.get(p)));
                    }
                }
                const move = s['mbt::actionTaken'];
                const who = before.active, g = picked(s);
                if (move === 'unwrap') game.unwrapGift(who, ids.get(g!)!);
                else if (move === 'steal') game.stealGift(who, ids.get(g!)!);
                else expect(move).toBe('done');
                check(s, i);
            }
        });
    }
});

describe("spec/boomerang.qnt, replayed through GameLogic (the way back)", () => {
    const runs = runsOf('boomerang');
    const ORDER = ['ann', 'bob', 'cat', 'dan'];
    const NONE = '';

    // The spec starts where the forward pass ends: every gift open, gift n with ORDER[n-1], any steals
    // left. That's put in place directly, then the real advanceTurn() starts the way back from it.
    function setUp(s0: State) {
        const game = newGame(ORDER);
        const ids = new Map<number, string>();
        for (const [n, by] of [...(s0.brought as Map<number, string>)].sort(([a], [b]) => a - b)) {
            ids.set(n, game.addGift(`Gift ${n}`, by).id);
        }
        game.setBoomerang(true, 'ann');
        if (s0.never) game.setNoOwnGift(true, 'ann');
        game.startGame(ORDER, 'ann');
        const { gift } = giftsOf(game, ids);
        for (const [n, holder] of s0.owner as Map<number, string>) {
            Object.assign(gift(n), { ownerId: holder, isUnwrapped: true, stealsLeft: s0.stealsLeft.get(n) });
        }
        game.firstMoverId = 'ann';
        game.currentPlayerIndex = ORDER.length;
        game.lastSteal = null;
        game.advanceTurn();
        return { game, ids, ...giftsOf(game, ids) };
    }

    it('has runs to replay (npm run spec writes them), and they reach the cases that matter', () => {
        expect(runs.length, 'no runs in spec/traces/boomerang: run npm run spec first').toBeGreaterThan(50);
        const all = runs.flatMap(([, r]) => states(r));
        const seen = (pred: (s: State) => boolean) => all.some(pred);
        expect(seen(s => s.never)).toBe(true);
        expect(seen(s => !s.never)).toBe(true);
        expect(seen(s => s['mbt::actionTaken'] === 'steal')).toBe(true);
        expect(seen(s => s['mbt::actionTaken'] === 'keep')).toBe(true);
        // A robbed player answered a steal, out of turn.
        expect(seen(s => s.answering)).toBe(true);
        // Player 1's last-word steal ended it, and someone who answered a steal had their own turn skipped.
        expect(seen(s => s.status === 'ENDED' && s.taken.who === 'ann' && s.taken.gift !== 0)).toBe(true);
        expect(seen(s => s.status === 'ENDED' && [...s.answered].some((p: string) => p !== 'ann' && !s.log.some((m: State) => m.sched && m.who === p)))).toBe(true);
        // Nobody had a steal to make, and some were passed over.
        const sched = (s: State) => s.log.filter((m: State) => m.sched).length;
        expect(seen(s => s.status === 'ENDED' && s.log.length === 0)).toBe(true);
        expect(seen(s => s.status === 'ENDED' && sched(s) > 0 && sched(s) < 4)).toBe(true);
        // Without "never your own", a steal got someone back the gift they brought.
        expect(seen(s => !s.never && s.taken.gift !== 0 && s.brought.get(s.taken.gift) === s.taken.who)).toBe(true);
    });

    for (const [path, run] of runs) {
        const name = path.split('/').pop()!;
        it(`plays ${name} the same`, () => {
            const ss = states(run);
            const { game, ids, gift, which } = setUp(ss[0]);
            const check = (s: State, step: number) => {
                const at = `${name}, step ${step}`;
                for (const [n, owner] of s.owner as Map<number, string>) {
                    expect(gift(n).ownerId, `${at}: who holds gift ${n}`).toBe(owner);
                    expect(gift(n).stealsLeft, `${at}: gift ${n}'s steals left`).toBe(s.stealsLeft.get(n));
                }
                expect(game.status, `${at}: status`).toBe(s.status);
                expect(game.activePlayerId ?? NONE, `${at}: whose turn`).toBe(s.active);
                expect(game.reversePass?.index, `${at}: the way back's place`).toBe(s.index);
                expect(game.reversePass?.order, `${at}: the way back's order`).toEqual(['dan', 'cat', 'bob', 'ann']);
                // The steal-back block: who can't take which gift straight back.
                const block = game.lastSteal ? { gift: [...ids].find(([, x]) => x === game.lastSteal!.giftId)![0], victim: game.lastSteal.victimId } : { gift: 0, victim: NONE };
                expect(block, `${at}: the steal-back block`).toEqual(s.block);
                expect(game.reversePass?.answering, `${at}: answering a steal`).toBe(s.answering);
                expect([...(game.reversePass?.answered ?? [])].sort(), `${at}: who answered a steal`).toEqual([...s.answered].sort());
            };
            check(ss[0], 0);
            for (let i = 1; i < ss.length; i++) {
                const before = ss[i - 1], s = ss[i];
                if (before.status === 'FINAL_STEAL') {
                    for (const p of ORDER) {
                        expect(which(n => game.isStealable(p, gift(n))), `${name}, before step ${i}: what ${p} may steal`).toEqual(sorted(s.ableBefore.get(p)));
                    }
                }
                const move = s['mbt::actionTaken'];
                const who = before.active, g = picked(s);
                if (move === 'steal') game.stealGift(who, ids.get(g!)!);
                else if (move === 'keep') game.passFinalSteal(who);
                else expect(move).toBe('done');
                check(s, i);
            }
        });
    }
});
