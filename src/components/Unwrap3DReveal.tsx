import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { UnwrapReveal } from './UnwrapReveal';
import { SIZE_SCALE } from './giftLook';
import { unwrapLook } from './unwrap3d/look';
import type { ScreenPoint } from './unwrap3d/scene';
import { guessQuality, type ClothQuality } from './unwrap3d/recipe';
import { seedOf, unwrapSceneNow } from './unwrap3d/prepare';
import { LID, OPEN, PAPER } from './unwrap3d/timeline';
import { RIP, ripAuto, ripRevealMs, ripStart, ripStep, ripTear } from './unwrap3d/rip';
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
};



/**
 * The unwrap in 3D. The 2D reveal still runs the show (the dimmed table, the banner, the
 * sound, what's inside, Skip); this leaves out its flat box art and draws the gift in 3D over it,
 * where the art would be. Reduced motion, the 3D scene not downloaded yet, or no WebGL: the 2D reveal as is.
 */
export function Unwrap3DReveal({ from, tear = 'cloth', tearSeed, quality, workerDelayMs, rip = false, ...props }: Props) {
    const reduced = !!useReducedMotion();
    const [failed, setFailed] = useState(false);
    // Decided once, as it starts: 3D only if the scene has already downloaded (never swapped mid-reveal).
    const [sceneMod] = useState(unwrapSceneNow);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const use3D = !!sceneMod && !reduced && !failed;
    const { gift, look, speed = 1, startAtMs = 0, sound = true } = props;
    // Ripping it yourself: decided once, as it starts (only for paper that tears).
    const [tearCues] = useState(() => unwrapSoundPlan(unwrapSoundGift(gift.wrap, look.sack.closure)).filter(c => c.at * 1000 >= PAPER && c.at * 1000 < LID));
    const [ripping] = useState(() => rip && use3D && tearCues.some(c => c.cue === 'tear'));
    const [mountedAt] = useState(() => performance.now());
    const ripRef = useRef(ripStart());
    const [ripPhase, setRipPhase] = useState<'before' | 'holding' | 'done'>('before');
    const [ripDoneAt, setRipDoneAt] = useState<number | null>(null);
    // No 3D after all: the rest goes on as if it hadn't been held.
    useEffect(() => {
        if (ripping && failed && ripDoneAt === null) queueMicrotask(() => { setRipDoneAt(mountedAt + (LID - startAtMs * speed) / speed); setRipPhase('done'); });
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
            });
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
        let sounded = false;
        const st = ripRef.current;
        const frame = (now: number) => {
            // The reveal's own clock, at normal speed (startAtMs is in sped-up ms, as for the 2D reveal).
            let ms = (startAtMs + (now - t0)) * speed;
            if (ripping) {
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
            canvas.remove();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
    }, [use3D]);

    // Tearing at it: a drag tears as far as it goes, a tap a strip.
    const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
    const tearAt = (amount: number) => {
        ripTear(ripRef.current, amount, performance.now());
    };
    return (
        <>
            <UnwrapReveal {...props} art={!use3D} holdForRip={ripping} ripDoneAt={ripDoneAt} />
            {use3D && (
                <div ref={hostRef} aria-hidden data-testid="unwrap-3d" data-rip={ripping ? '0.00' : undefined} className="pointer-events-none fixed inset-0 z-[91]" />
            )}
            {ripping && ripPhase === 'holding' && (
                <div
                    data-testid="unwrap-rip"
                    className="fixed inset-0 z-[92] touch-none cursor-grab active:cursor-grabbing select-none"
                    onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, moved: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (!d) return;
                        const step = Math.hypot(e.clientX - d.x, e.clientY - d.y);
                        d.x = e.clientX; d.y = e.clientY; d.moved += step;
                        tearAt(step / RIP.dragPx);
                    }}
                    onPointerUp={() => {
                        if (drag.current && drag.current.moved < 10) tearAt(RIP.tap);
                        drag.current = null;
                    }}
                    onPointerCancel={() => { drag.current = null; }}
                >
                    <div className="absolute inset-x-0 bottom-[3vh] flex flex-col items-center gap-2 pointer-events-none">
                        <p className="text-white text-2xl font-black drop-shadow-lg motion-safe:animate-bounce">Rip it open!</p>
                        <p className="text-white/80 text-sm">Drag across the paper, or tap it</p>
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


