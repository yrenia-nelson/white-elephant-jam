import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { Gift } from '../../shared/protocol';
import { UnwrapReveal } from './UnwrapReveal';
import { SIZE_SCALE } from './giftLook';
import type { ScreenPoint } from './unwrap3d/scene';
import { guessQuality, type ClothQuality } from './unwrap3d/recipe';
import { seedOf, unwrapSceneNow } from './unwrap3d/prepare';
import { OPEN } from './unwrap3d/timeline';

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
};


/** Shapes the 3D unwrap can do (all of them now; peeling and shattering are for boxes only). */
const UNWRAP_3D_SHAPES = ['box', 'flat', 'tube', 'bag', 'lumpy'] as const;
const can3D = (gift: Gift) => (UNWRAP_3D_SHAPES as readonly string[]).includes(gift.wrap?.shape ?? 'box');

/**
 * The unwrap in 3D. The 2D reveal still runs the show (the dimmed table, the banner, the
 * sound, what's inside, Skip); this leaves out its flat box art and draws the gift in 3D over it,
 * where the art would be. Reduced motion, the 3D scene not downloaded yet, or no WebGL: the 2D reveal as is.
 */
export function Unwrap3DReveal({ from, tear = 'cloth', tearSeed, quality, workerDelayMs, ...props }: Props) {
    const reduced = !!useReducedMotion();
    const [failed, setFailed] = useState(false);
    // Decided once, as it starts: 3D only if the scene has already downloaded (never swapped mid-reveal).
    const [sceneMod] = useState(unwrapSceneNow);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const use3D = !!sceneMod && !reduced && !failed && can3D(props.gift);
    const { gift, look, speed = 1, startAtMs = 0 } = props;

    useEffect(() => {
        const host = hostRef.current;
        if (!use3D || !host || !sceneMod) return;
        let scene: ReturnType<typeof sceneMod.createUnwrap3D>;
        try {
            scene = sceneMod.createUnwrap3D({
                shape: gift.wrap?.shape ?? 'box',
                paper: look.paper.bg,
                ribbon: look.paper.ribbon,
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
        const frame = (now: number) => {
            // The reveal's own clock, at normal speed (startAtMs is in sped-up ms, as for the 2D reveal).
            const ms = (startAtMs + (now - t0)) * speed;
            const spot = document.querySelector('[data-testid="unwrap-reveal-spot"]')?.getBoundingClientRect();
            const to = spot ? { x: spot.left + spot.width / 2, y: spot.top + spot.height * 0.55 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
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

    return (
        <>
            <UnwrapReveal {...props} art={!use3D} />
            {use3D && (
                <div ref={hostRef} aria-hidden className="pointer-events-none fixed inset-0 z-[91]" />
            )}
        </>
    );
}


