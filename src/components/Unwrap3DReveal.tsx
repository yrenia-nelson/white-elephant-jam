import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { UnwrapReveal } from './UnwrapReveal';
import { SIZE_SCALE } from './giftLook';
import { unwrapLook } from './unwrap3d/look';
import type { ScreenPoint, Unwrap3DScene } from './unwrap3d/scene';
import { guessQuality, type ClothQuality } from './unwrap3d/recipe';
import { seedOf, unwrapSceneNow } from './unwrap3d/prepare';
import { LID, OPEN, PAPER, UNTIE } from './unwrap3d/timeline';
import { RIP, ripAuto, ripBowMs, ripBowOff, ripBowStep, ripFollowStart, ripFollowSync, ripHeard, ripLiveStep, ripRevealMs, ripStart, ripStep, ripTear } from './unwrap3d/rip';
import { RIP_BURST, RIP_PER_SECOND, RIP_SEND_MS, takeToken, type RipShare } from '../../shared/protocol';
import { BOXY_SHAPES } from '../../shared/wrapDims';

/** Torn live (the others: a bag, a sack or an envelope, have no paper to tear). */
const LIVE_SHAPES = new Set<WrapShape>(['tube', 'round', 'lumpy', 'poster', ...BOXY_SHAPES]);
import { knownShape, type WrapShape } from '../../shared/wrap';
import { unwrapSoundGift, unwrapSoundPlan } from '../audio/unwrapSounds';
import * as sfx from '../audio/sfx';

type Props = Parameters<typeof UnwrapReveal>[0] & {
    /** Where the gift starts, on screen (on the table): it flies in from there. Default: low in the middle. */
    from?: ScreenPoint;
    /** How the paper comes off: peeled in flaps (default) or shattered into triangles. */
    tear?: 'peel' | 'shatter' | 'cloth';
    /** Which way it comes apart; by default each gift has its own (from its ID), the same for everyone. */
    tearSeed?: number;
    /** Coarser paper for slow devices; by default, guessed from the device. */
    quality?: ClothQuality;
    /** Testing: the worker answers this much later, like a slow device. */
    workerDelayMs?: number;
    /**
     * Yours to rip open (you're the one opening it): it holds at the paper beat and the paper comes off
     * as you tear at it, with a button to have it done for you (unwrap3d/rip.ts). Only in 3D, only for
     * wrappings that tear (not a bag tipped out, say), never with reduced motion.
     */
    rip?: boolean;
    /** Ripping it yourself: share how it's going (over presence), for everyone else's reveal to follow. */
    onRipShare?: (r: RipShare) => void;
    /**
     * Someone else opening it, who may rip it open themselves: what they share, as it comes. This reveal
     * holds at the paper and follows theirs (unwrap3d/rip.ts: RipFollow).
     */
    ripFeed?: (listener: (r: RipShare) => void) => () => void;
};



/**
 * The unwrap in 3D. The 2D reveal still runs the show (the dimmed table, the banner, the
 * sound, what's inside, Skip); this leaves out its flat box art and draws the gift in 3D over it,
 * where the art would be. Reduced motion, the 3D scene not downloaded yet, or no WebGL: the 2D reveal as is.
 */
export function Unwrap3DReveal({ from, tear = 'cloth', tearSeed, quality, workerDelayMs, rip = false, onRipShare, ripFeed, ...props }: Props) {
    const reduced = !!useReducedMotion();
    const [failed, setFailed] = useState(false);
    // Decided once, as it starts: 3D only if the scene has already downloaded (never swapped mid-reveal).
    const [sceneMod] = useState(unwrapSceneNow);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const use3D = !!sceneMod && !reduced && !failed;
    const { gift, look, speed = 1, startAtMs = 0, sound = true } = props;
    // Ripping it yourself: decided once, as it starts (only for paper that tears).
    const [tearCues] = useState(() => unwrapSoundPlan(unwrapSoundGift(gift.wrap, look.sack.closure)).filter(c => c.at * 1000 >= PAPER && c.at * 1000 < LID));
    const [ripping] = useState(() => (rip || !!ripFeed) && use3D && tearCues.some(c => c.cue === 'tear'));
    // Watching someone else rip it: held and following, with no way to tear at it yourself.
    const following = ripping && !rip;
    const followRef = useRef(ripFollowStart());
    const [heard, setHeard] = useState(false);
    const shareRef = useRef(onRipShare);
    useEffect(() => { shareRef.current = onRipShare; });
    // Listened to from the start, once (the feed is the same for the whole reveal: its gift and opener).
    const [feed] = useState(() => ripFeed);
    useEffect(() => {
        if (!following || !feed) return;
        return feed(r => { ripHeard(followRef.current, r, performance.now()); setHeard(true); });
    }, [following, feed]);
    // Paper (a box's, or round a tube, hatbox, lump or poster tube) is torn live, where you pull at it
    // (liveCloth.ts); without workers, it's a scrub of the reveal. Decided once, as it starts.
    const [live] = useState(() => ripping && tear === 'cloth' && LIVE_SHAPES.has(knownShape(gift.wrap?.shape)) && typeof Worker !== 'undefined');
    const [mountedAt] = useState(() => performance.now());
    // The bow first (pulled off by hand), then the paper. A gift bag has no bow.
    const [bowFirst] = useState(() => ripping && knownShape(gift.wrap?.shape) !== 'bag');
    const ripRef = useRef(ripStart(live, bowFirst));
    const sceneRef = useRef<Unwrap3DScene | null>(null);
    const [ripPhase, setRipPhase] = useState<'before' | 'bow' | 'holding' | 'done'>('before');
    const [ripDoneAt, setRipDoneAt] = useState<number | null>(null);
    const [bowOffAt, setBowOffAt] = useState<number | null>(null);
    // No 3D after all: the rest goes on as if it hadn't been held.
    useEffect(() => {
        if (ripping && failed && ripDoneAt === null) queueMicrotask(() => {
            setBowOffAt(mountedAt + (UNTIE - startAtMs * speed) / speed);
            setRipDoneAt(mountedAt + (LID - startAtMs * speed) / speed);
            setRipPhase('done');
        });
    }, [ripping, failed, ripDoneAt, mountedAt, startAtMs, speed]);

    useEffect(() => {
        const host = hostRef.current;
        if (!use3D || !host || !sceneMod) return;
        let scene: ReturnType<typeof sceneMod.createUnwrap3D>;
        try {
            scene = sceneMod.createUnwrap3D({
                ...unwrapLook(gift, look),
                size: SIZE_SCALE[gift.wrap?.size ?? 'shoebox'],
                tear,
                seed: tearSeed ?? seedOf(gift.id),
                quality: quality ?? guessQuality(),
                workerDelayMs,
                live,
            });
            sceneRef.current = scene;
        } catch (e) {
            // No WebGL here: the 2D reveal will do.
            console.warn('3D unwrap unavailable, using the 2D reveal', e);
            queueMicrotask(() => setFailed(true));
            return;
        }
        // The canvas every unwrap shares: on the page while this one plays.
        const canvas = scene.canvas;
        host.appendChild(canvas);
        const fit = () => scene.resize(window.innerWidth, window.innerHeight);
        fit();
        window.addEventListener('resize', fit);
        const start = from ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.85 };
        const t0 = performance.now();
        let raf = 0;
        let last = t0;
        let sounded = false, tornSeen = 0, bowNoted = false;
        const st = ripRef.current;
        const f = followRef.current;
        // Sharing your rip: once as you get to the paper, as it goes (a few times a second, or once a
        // second if nothing's changed), and once it's all off. Never more than the server would pass on.
        const bucket = { tokens: RIP_BURST, updatedAt: t0 };
        let sentHold = false, sentDone = false, sentBowOff = false, sharedAt = 0, sharedKey = '';
        const share = (now: number) => {
            const send = shareRef.current;
            if (!send || following || sentDone) return;
            const out = (r: RipShare) => takeToken(bucket, now, RIP_BURST, RIP_PER_SECOND) && (send(r), true);
            // At the bow: how far it's pulled (as for the paper, a few times a second or once a second).
            if (st.bowHeldAt !== null && st.bowOffAt === null) {
                if (now - sharedAt < RIP_SEND_MS) return;
                const to = scene.bow.pulled();
                const key = JSON.stringify(['bow', to]);
                if (key === sharedKey && now - sharedAt < 1000) return;
                if (out(to ? { s: 'bow', pr: 0, to } : { s: 'bow', pr: 0 })) { sharedKey = key; sharedAt = now; }
                return;
            }
            // Off: say so at once (anything past the bow), so theirs goes on now, not at the paper.
            if (st.bowOffAt !== null && !sentBowOff && st.heldAt === null) { sentBowOff = out({ s: 'tear', pr: 0 }); return; }
            if (st.heldAt === null) return;
            if (!sentHold) { sentHold = out({ s: 'hold', pr: 0 }); return; }
            if (st.doneAt !== null) { sentDone = out({ s: 'done', pr: 1 }); return; }
            if (now - sharedAt < RIP_SEND_MS) return;
            const pr = Math.round(st.progress * 100) / 100;
            const held = scene.live?.held() ?? null;
            const key = JSON.stringify([pr, held]);
            if (key === sharedKey && now - sharedAt < 1000) return;
            if (out({ s: 'tear', pr, ...(held ?? {}) })) { sharedKey = key; sharedAt = now; }
        };
        const frame = (now: number) => {
            // The reveal's own clock, at normal speed (startAtMs is in sped-up ms, as for the 2D reveal).
            let ms = (startAtMs + (now - t0)) * speed;
            if (following) ripFollowSync(st, f, now);
            if (ripping && st.bow) {
                const wasHeld = st.bowHeldAt !== null;
                if (following && st.bowOffAt === null) scene.bow.follow(f.bowTo);
                // Pulled right off (or tapped): it's off.
                if (scene.bow.popped && !following) ripBowOff(st, now);
                ripBowStep(st, ms, now);
                if (!wasHeld && st.bowHeldAt !== null && st.bowOffAt === null) setRipPhase('bow');
                if (st.bowOffAt !== null && !bowNoted) { bowNoted = true; setBowOffAt(st.bowOffAt); setRipPhase(p => (p === 'bow' ? 'before' : p)); }
                ms = ripBowMs(st, ms, speed);
            }
            if (ripping && live) {
                const wasHeld = st.heldAt !== null, wasDone = st.doneAt !== null;
                // Following: their hand on the paper is yours (until it's finished).
                if (following && !st.auto) scene.live?.follow(f.at, f.to);
                const info = scene.live?.info;
                // Never got going (no worker after all): as if it were finished for you at once.
                const failed = !scene.live || !!info?.failed;
                const tore = (info?.torn ?? 0) - tornSeen;
                tornSeen = info?.torn ?? 0;
                if (ripLiveStep(st, ms, now, info?.progress ?? 0, tore, failed || !!info?.done, following) && sound) {
                    sfx.unwrapCeremony(sounded ? [{ cue: 'tear', at: 0 }] : tearCues.map(c => ({ ...c, at: c.at - PAPER / 1000 })), 1);
                    sounded = true;
                }
                if (st.auto) scene.live?.finish();
                if (!wasHeld && st.heldAt !== null) setRipPhase('holding');
                if (!wasDone && st.doneAt !== null) { setRipDoneAt(st.doneAt); setRipPhase('done'); }
                ms = ripRevealMs(st, ms, now, speed);
                host.dataset.rip = st.progress.toFixed(2);
            } else if (ripping) {
                const wasHeld = st.heldAt !== null, wasDone = st.doneAt !== null;
                const sounds = ripStep(st, ms, now, now - last);
                if (sounds && sound) {
                    // The first tear brings the paper beat's own sounds; then a rip each time more comes off.
                    sfx.unwrapCeremony(sounded ? [{ cue: 'tear', at: 0 }] : tearCues.map(c => ({ ...c, at: c.at - PAPER / 1000 })), 1);
                    sounded = true;
                }
                if (!wasHeld && st.heldAt !== null) setRipPhase('holding');
                if (!wasDone && st.doneAt !== null) { setRipDoneAt(st.doneAt); setRipPhase('done'); }
                ms = ripRevealMs(st, ms, now, speed);
                host.dataset.rip = st.progress.toFixed(2);
            }
            if (ripping) {
                share(now);
                // Where the reveal's drawn (ms at normal speed), for tests.
                host.dataset.ms = String(Math.round(ms));
                host.dataset.following = following && f.said ? 'true' : 'false';
            }
            last = now;
            const spot = document.querySelector('[data-testid="unwrap-reveal-spot"]')?.getBoundingClientRect();
            const to = spot ? { x: spot.left + spot.width / 2, y: spot.top + spot.height * 0.55, size: Math.min(spot.width, spot.height) } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
            scene.renderAt(ms, start, to);
            // Once the box has dropped away, what's inside is all 2D: stop drawing.
            if (ms < OPEN + 1200) raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', fit);
            scene.dispose();
            sceneRef.current = null;
            canvas.remove();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
    }, [use3D]);

    // Tearing at it: a drag tears as far as it goes, a tap a strip. Live: grab the paper and pull.
    const drag = useRef<{ x: number; y: number; moved: number; held?: boolean } | null>(null);
    const tearAt = (amount: number) => {
        ripTear(ripRef.current, amount, performance.now());
    };
    return (
        <>
            <UnwrapReveal {...props} art={!use3D} holdForRip={ripping} ripDoneAt={ripDoneAt} holdForBow={bowFirst} bowOffAt={bowOffAt} />
            {use3D && (
                <div ref={hostRef} aria-hidden data-testid="unwrap-3d" data-rip={ripping ? '0.00' : undefined} className="pointer-events-none fixed inset-0 z-[91]" />
            )}
            {following && heard && (ripPhase === 'holding' || ripPhase === 'bow') && (
                // Watching them at it: who's ripping it (no tearing at it yourself).
                <p data-testid="unwrap-rip-watch" className="pointer-events-none fixed inset-x-0 bottom-[6vh] z-[92] text-center text-white text-xl font-black drop-shadow-lg">
                    {props.ownerName} is ripping it open!
                </p>
            )}
            {ripping && !following && (ripPhase === 'holding' || ripPhase === 'bow') && (
                <div
                    data-testid="unwrap-rip"
                    className="fixed inset-0 z-[92] touch-none cursor-grab active:cursor-grabbing select-none"
                    data-live={live ? 'true' : undefined}
                    data-phase={ripPhase === 'bow' ? 'bow' : 'paper'}
                    onPointerDown={e => {
                        const atBow = ripPhase === 'bow';
                        const held = atBow ? !!sceneRef.current?.bow.grab(e.clientX, e.clientY) : live ? !!sceneRef.current?.live?.grab(e.clientX, e.clientY) : undefined;
                        drag.current = { x: e.clientX, y: e.clientY, moved: 0, held };
                        if (held) e.currentTarget.dataset.holding = 'true';
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                    }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (!d) return;
                        const step = Math.hypot(e.clientX - d.x, e.clientY - d.y);
                        d.x = e.clientX; d.y = e.clientY; d.moved += step;
                        if (ripPhase === 'bow') {
                            if (!d.held) return;
                            sceneRef.current?.bow.drag(e.clientX, e.clientY);
                            ripRef.current.lastTear = performance.now();
                        } else if (live) {
                            if (!d.held) return;
                            sceneRef.current?.live?.drag(e.clientX, e.clientY);
                            // Still at it: not idle (whether or not it's torn yet).
                            tearAt(1e-6);
                        } else tearAt(step / RIP.dragPx);
                    }}
                    onPointerUp={e => {
                        if (ripPhase === 'bow') {
                            sceneRef.current?.bow.release();
                            // A tap on the bow: it's off.
                            if (drag.current?.held && drag.current.moved < 10) ripBowOff(ripRef.current, performance.now());
                        } else if (live) sceneRef.current?.live?.release();
                        else if (drag.current && drag.current.moved < 10) tearAt(RIP.tap);
                        delete e.currentTarget.dataset.holding;
                        drag.current = null;
                    }}
                    onPointerCancel={e => { sceneRef.current?.live?.release(); sceneRef.current?.bow.release(); delete e.currentTarget.dataset.holding; drag.current = null; }}
                >
                    <div className="absolute inset-x-0 bottom-[3vh] flex flex-col items-center gap-2 pointer-events-none">
                        <p className="text-white text-2xl font-black drop-shadow-lg motion-safe:animate-bounce">{ripPhase === 'bow' ? 'Pull the bow off!' : 'Rip it open!'}</p>
                        <p className="text-white/80 text-sm">{ripPhase === 'bow' ? 'Grab it and yank, or tap it' : live ? 'Grab the paper and pull' : 'Drag across the paper, or tap it'}</p>
                        <button
                            type="button"
                            data-testid="unwrap-rip-auto"
                            autoFocus
                            // Its own colors: it sits on the dark stage in either theme.
                            className="pointer-events-auto rounded-full px-4 py-1.5 text-sm font-bold shadow-lg"
                            style={{ background: '#fffdf7', color: '#1f2937' }}
                            onPointerDown={e => e.stopPropagation()}
                            onClick={() => ripAuto(ripRef.current)}
                        >
                            Open it for me
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}


