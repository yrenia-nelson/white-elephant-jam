import { useEffect, useRef, type RefObject } from 'react';
import type { GiftPose } from '../../../shared/protocol';
import type { BotThought } from '../../context/GameContext';
import type { TableScene } from './scene';
import { THEFT_MS } from './theft';
import { BOT_CURSOR_STEP_MS, fidget, idleBeat, planBeat, rock, sampleBeat, tapOnlyFidget, type Beat, type FidgetTap, type Vec3 } from './botCursor';

/** A waiting bot: where its pointer is (null: resting, none shown), when it picks again, and a tap it has planned. */
type Waiting = { beat: Beat | null; p: Vec3 | null; nextAt: number; tapped: boolean; tap: FidgetTap['tap'] };

type Run = {
    playerId: string;
    beat: Beat;
    p: Vec3;
    tapped: boolean;
    /** The gift it has picked up to shake, and where it was resting (it goes back exactly there). */
    held: { giftId: string; base: GiftPose } | null;
    /** The gift it's going to shake is heavy: it strains at it as it picks it up. */
    heavy?: boolean;
    /** Its turn is over: the pointer heads home and is gone at this time. */
    goneAt: number | null;
    /** What its latest thought is about, and whether that ends in a steal (or a swap). */
    thought?: { giftId: string | null; steal: boolean };
    /**
     * It stole: its hand keeps hold of the gift while its figure runs over (going to its pointer, as a
     * person's does), then rides along with it back to its seat, and lets go.
     */
    steal?: { giftId: string; t0: number };
};

type Looker = { sceneRef: RefObject<TableScene | null>; tap: (playerId: string, p: Vec3) => void };
/**
 * Where a bot's pointer is, its head looks (as a real player's hover does on everyone else's screen):
 * at the gift under it, or loosely toward the point; a tap is a glance.
 */
const lookAt = (o: Looker, playerId: string, kind: 'move' | 'tap', p: Vec3) => {
    o.sceneRef.current?.remote(playerId, { kind, pointer: 'mouse', p });
};
const tapAt = (o: Looker, playerId: string, p: Vec3) => {
    lookAt(o, playerId, 'tap', p);
    o.tap(playerId, p);
};

/**
 * Drives a demo bot's pointer on this screen (see botCursor.ts): idling at its seat when its turn
 * starts, reaching for each gift it thinks about, shaking some, tapping to make its move, then heading
 * home and fading away when its turn is over.
 */
export function useBotCursor(opts: {
    sceneRef: RefObject<TableScene | null>;
    ready: boolean;
    /** The bot whose turn it is (null: it's a person's turn, or nobody's). */
    activeBotId: string | null;
    botThought: BotThought | null;
    /** The bots waiting their turn: their pointers fidget (see fidget in botCursor.ts). */
    waitingBotIds: string[];
    /**
     * Whether this table shares plain pointer hovering (see hoverShared in shared/protocol.ts). At a
     * bigger table a waiting bot shows only its taps, as a real player there would; the bot whose
     * turn it is still shows its pointer in full.
     */
    hoverShared?: boolean;
    /** Where the gifts on the table are (for a waiting bot to drift over). */
    giftSpots: () => Vec3[];
    /** Where a player sits, on the table in front of them. */
    homeOf: (playerId: string) => Vec3 | null;
    /** Puts the pointer somewhere (null: takes it away). */
    show: (playerId: string, at: { p: Vec3; holding: boolean } | null) => void;
    /** After each step's pointers are put: draw them all at once (a big table has many). */
    flush?: () => void;
    tap: (playerId: string, p: Vec3) => void;
}) {
    /** The bot whose turn it is, and any whose turn just ended (heading home). */
    const runs = useRef(new Map<string, Run>());
    /** The bots waiting their turn: where each pointer is (null: resting, none shown), and when it picks again. */
    const waiting = useRef(new Map<string, Waiting>());
    const latest = useRef(opts);
    useEffect(() => {
        latest.current = opts;
    });

    // Puts a gift it was shaking back where it was.
    const letGo = (r: Run) => {
        if (!r.held) return;
        latest.current.sceneRef.current?.remote(r.playerId, { kind: 'drop', pointer: 'mouse', p: r.p, giftId: r.held.giftId, poses: [{ ...r.held.base, rest: true }] });
        r.held = null;
    };

    // A bot's turn starts (or ends).
    useEffect(() => {
        if (!opts.ready) return;
        const now = performance.now();
        for (const r of runs.current.values()) {
            if (r.playerId === opts.activeBotId || r.goneAt !== null) continue;
            // Its move came in before the tap it planned (a slow device, or a quick move): tap now,
            // where its hand is, so the move still looks like it made it.
            if (r.beat.tapAt !== null && !r.tapped) {
                r.tapped = true;
                tapAt(latest.current, r.playerId, r.p);
            }
            letGo(r);
            if (r.thought?.steal && r.thought.giftId && latest.current.sceneRef.current?.worldOf(r.thought.giftId)) {
                r.steal = { giftId: r.thought.giftId, t0: now };
                r.goneAt = now + THEFT_MS + 450;
                continue;
            }
            const home = latest.current.homeOf(r.playerId) ?? r.p;
            r.beat = planBeat({ now, from: r.p, target: home, giftId: null, windowMs: 1400, random: Math.random });
            r.goneAt = now + 1100;
        }
        const id = opts.activeBotId;
        if (id && (!runs.current.has(id) || runs.current.get(id)!.goneAt !== null)) {
            const home = latest.current.homeOf(id);
            if (home) {
                // It comes in from just behind its seat, toward the table (or from wherever it was).
                const from: Vec3 = runs.current.get(id)?.p ?? waiting.current.get(id)?.p ?? [home[0] * 1.08, home[1], home[2] * 1.08];
                waiting.current.delete(id);
                runs.current.set(id, { playerId: id, beat: idleBeat(now, from, home, Math.random), p: from, tapped: false, held: null, goneAt: null });
            }
        }
    }, [opts.activeBotId, opts.ready]);

    // The bots waiting their turn (a bot that just moved joins them once its pointer has gone home).
    const waitingKey = opts.ready ? opts.waitingBotIds.join(',') : '';
    useEffect(() => {
        const ids = new Set(waitingKey ? waitingKey.split(',') : []);
        for (const [id, w] of waiting.current) {
            if (ids.has(id)) continue;
            waiting.current.delete(id);
            if (w.p && !runs.current.has(id)) latest.current.show(id, null);
        }
        latest.current.flush?.();
        const now = performance.now();
        // Each starts resting, and comes in at its own moment.
        for (const id of ids) if (!waiting.current.has(id)) waiting.current.set(id, { beat: null, p: null, nextAt: now + 500 + Math.random() * 3500, tapped: false, tap: null });
    }, [waitingKey]);

    // It thinks about a gift: its hand goes there.
    useEffect(() => {
        const thought = opts.botThought;
        const r = thought ? runs.current.get(thought.playerId) : undefined;
        if (!thought || !r || r.goneAt !== null) return;
        letGo(r);
        const scene = latest.current.sceneRef.current;
        const target = thought.giftId ? scene?.worldOf(thought.giftId) ?? null : null;
        // A gift with others on it or pressed against it only gets looked at (lifting it would knock them).
        const shake = !!thought.shake && !!thought.giftId && !!scene?.clearToLift(thought.giftId);
        r.beat = planBeat({
            now: performance.now(), from: r.p, target, giftId: thought.giftId,
            windowMs: thought.nextMs, shake, act: thought.act, random: Math.random,
        });
        r.tapped = false;
        r.heavy = shake && !!thought.heavy;
        r.thought = { giftId: thought.giftId, steal: thought.act === 'steal' };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per thought
    }, [opts.botThought?.key]);

    // ~12 times a second, like a real player's pointer.
    useEffect(() => {
        const step = () => {
            const now = performance.now();
            for (const r of [...runs.current.values()]) stepRun(r, now);
            for (const [id, w] of waiting.current) stepWaiting(id, w, now);
            latest.current.flush?.();
        };
        const stepWaiting = (id: string, w: Waiting, now: number) => {
            // Its own pointer is still heading home from its turn.
            if (runs.current.has(id)) return;
            const { homeOf, giftSpots, show, hoverShared = true } = latest.current;
            if (!hoverShared) {
                // A big table: no pointer, only a tap now and then.
                if (w.p) show(id, null);
                w.p = null;
                w.beat = null;
                if (now >= w.nextAt) {
                    const next = tapOnlyFidget({ now, gifts: giftSpots(), random: Math.random });
                    w.tap = next.tap;
                    w.nextAt = next.nextAt;
                    w.tapped = false;
                }
                if (w.tap && !w.tapped && now >= w.tap.time) {
                    w.tapped = true;
                    tapAt(latest.current, id, w.tap.at);
                }
                return;
            }
            if (now >= w.nextAt) {
                const home = homeOf(id);
                if (!home) return;
                const next = fidget({ now, from: w.p, home, gifts: giftSpots(), random: Math.random });
                w.beat = next.beat;
                w.nextAt = next.nextAt;
                w.tapped = false;
            }
            if (!w.beat) {
                if (w.p) show(id, null);
                w.p = null;
                return;
            }
            w.p = sampleBeat(w.beat, now).p;
            show(id, { p: w.p, holding: false });
            if (w.beat.tapAt !== null && !w.tapped && now >= w.beat.tapAt) {
                w.tapped = true;
                tapAt(latest.current, id, w.p);
            } else lookAt(latest.current, id, 'move', w.p);
        };
        const stepRun = (r: Run, now: number) => {
            const { sceneRef, show } = latest.current;
            if (r.goneAt !== null && now >= r.goneAt) {
                show(r.playerId, null);
                runs.current.delete(r.playerId);
                return;
            }
            if (r.steal) {
                // Holding on to what it stole: over it where it lay, then carried along with it.
                const at = sceneRef.current?.worldOf(r.steal.giftId) ?? r.p;
                r.p = at;
                show(r.playerId, { p: at, holding: now - r.steal.t0 < THEFT_MS });
                return;
            }
            const s = sampleBeat(r.beat, now);
            r.p = s.p;
            const w = r.beat.wiggle;
            const scene = sceneRef.current;
            if (w && scene && now >= w.start && now < w.end) {
                if (!r.held) {
                    const base = scene.poseOf(w.giftId);
                    if (base) {
                        r.held = { giftId: w.giftId, base };
                        scene.remote(r.playerId, { kind: 'grab', pointer: 'mouse', p: s.p, giftId: w.giftId });
                        if (r.heavy) scene.strain(r.playerId);
                    }
                }
                if (r.held) {
                    // The gift goes where the hand does (lifted a little), and rocks as it's shaken.
                    const target = r.beat.segments.find(seg => seg.kind === 'wiggle')?.at ?? s.p;
                    const b = r.held.base;
                    const pose: GiftPose = {
                        id: b.id,
                        p: [b.p[0] + (s.p[0] - target[0]), b.p[1] + (s.p[1] - target[1]), b.p[2] + (s.p[2] - target[2])],
                        q: rock(b.q, s.tilt),
                    };
                    scene.remote(r.playerId, { kind: 'hold', pointer: 'mouse', p: s.p, giftId: b.id, poses: [pose] });
                }
            } else if (r.held) letGo(r);
            show(r.playerId, { p: s.p, holding: !!r.held });
            if (r.beat.tapAt !== null && !r.tapped && now >= r.beat.tapAt) {
                r.tapped = true;
                tapAt(latest.current, r.playerId, s.p);
            } else if (!r.held) lookAt(latest.current, r.playerId, 'move', s.p);
        };
        const t = window.setInterval(step, BOT_CURSOR_STEP_MS);
        return () => window.clearInterval(t);
    }, []);

    // Gone with the table.
    useEffect(() => () => {
        for (const r of runs.current.values()) letGo(r);
        runs.current.clear();
        waiting.current.clear();
    }, []);
}
