import { useEffect, useRef, type RefObject } from 'react';
import type { GiftPose } from '../../../shared/protocol';
import type { BotThought } from '../../context/GameContext';
import type { TableScene } from './scene';
import { BOT_CURSOR_STEP_MS, idleBeat, planBeat, rock, sampleBeat, type Beat, type Vec3 } from './botCursor';

type Run = {
    playerId: string;
    beat: Beat;
    p: Vec3;
    tapped: boolean;
    /** The gift it has picked up to shake, and where it was resting (it goes back exactly there). */
    held: { giftId: string; base: GiftPose } | null;
    /** Its turn is over: the pointer heads home and is gone at this time. */
    goneAt: number | null;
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
    /** Where a player sits, on the table in front of them. */
    homeOf: (playerId: string) => Vec3 | null;
    /** Puts the pointer somewhere (null: takes it away). */
    show: (playerId: string, at: { p: Vec3; holding: boolean } | null) => void;
    tap: (playerId: string, p: Vec3) => void;
}) {
    /** The bot whose turn it is, and any whose turn just ended (heading home). */
    const runs = useRef(new Map<string, Run>());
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
                latest.current.tap(r.playerId, r.p);
            }
            letGo(r);
            const home = latest.current.homeOf(r.playerId) ?? r.p;
            r.beat = planBeat({ now, from: r.p, target: home, giftId: null, windowMs: 1400, random: Math.random });
            r.goneAt = now + 1100;
        }
        const id = opts.activeBotId;
        if (id && (!runs.current.has(id) || runs.current.get(id)!.goneAt !== null)) {
            const home = latest.current.homeOf(id);
            if (home) {
                // It comes in from just behind its seat, toward the table (or from wherever it was).
                const from: Vec3 = runs.current.get(id)?.p ?? [home[0] * 1.08, home[1], home[2] * 1.08];
                runs.current.set(id, { playerId: id, beat: idleBeat(now, from, home, Math.random), p: from, tapped: false, held: null, goneAt: null });
            }
        }
    }, [opts.activeBotId, opts.ready]);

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
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per thought
    }, [opts.botThought?.key]);

    // ~12 times a second, like a real player's pointer.
    useEffect(() => {
        const step = () => {
            const now = performance.now();
            for (const r of [...runs.current.values()]) stepRun(r, now);
        };
        const stepRun = (r: Run, now: number) => {
            const { sceneRef, show, tap } = latest.current;
            if (r.goneAt !== null && now >= r.goneAt) {
                show(r.playerId, null);
                runs.current.delete(r.playerId);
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
                tap(r.playerId, s.p);
            }
        };
        const t = window.setInterval(step, BOT_CURSOR_STEP_MS);
        return () => window.clearInterval(t);
    }, []);

    // Gone with the table.
    useEffect(() => () => {
        for (const r of runs.current.values()) letGo(r);
        runs.current.clear();
    }, []);
}
