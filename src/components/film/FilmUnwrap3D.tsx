import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { Gift } from '../../../shared/protocol';
import { SIZE_SCALE, type GiftLook } from '../giftLook';
import { seedOf, unwrapSceneNow } from '../unwrap3d/prepare';
import { OPEN } from '../unwrap3d/timeline';
import { unwrapLook } from '../unwrap3d/look';
import { guessQuality } from '../unwrap3d/recipe';

/**
 * The game's 3D unwrap, drawn on the film's clock: `at` is how far into the reveal it is (ms at normal
 * speed), so it pauses, scrubs and replays with the film. It covers the frame (not the window) and
 * flies the gift from low in the frame to the 2D reveal's spot, where the flat art would be. Laid out
 * like the reveal, as if the frame were a window, then shrunk by `fit` with it, so the gift is the
 * same size beside the reveal as in a game.
 * `onFail`: no WebGL here, so the 2D art should come back.
 */
export function FilmUnwrap3D({ gift, look, at, fit, onFail }: { gift: Gift; look: GiftLook; at: number; fit: number; onFail: () => void }) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const [scene, setScene] = useState<ReturnType<NonNullable<ReturnType<typeof unwrapSceneNow>>['createUnwrap3D']> | null>(null);
    const reduced = !!useReducedMotion();

    useEffect(() => {
        const host = hostRef.current;
        const mod = unwrapSceneNow();
        if (!host || !mod || reduced) return;
        let s: ReturnType<typeof mod.createUnwrap3D>;
        try {
            s = mod.createUnwrap3D({
                ...unwrapLook(gift, look),
                size: SIZE_SCALE[gift.wrap?.size ?? 'shoebox'],
                tear: 'cloth',
                seed: seedOf(gift.id),
                quality: guessQuality(),
            });
        } catch (e) {
            console.warn('3D unwrap unavailable in the film, using the 2D reveal', e);
            queueMicrotask(onFail);
            return;
        }
        host.appendChild(s.canvas);
        const fit = () => s.resize(host.clientWidth, host.clientHeight);
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(host);
        setScene(s);
        return () => {
            ro.disconnect();
            s.dispose();
            // (Only if it's still here: a newer unwrap may have it now.)
            if (s.canvas.parentNode === host) s.canvas.remove();
            setScene(null);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
    }, []);

    // Draw the film's moment every frame (so a paused frame shows too, once the shaders are ready, and
    // follows a resize); once the box has dropped away, what's inside is all 2D.
    const done = at >= OPEN + 1200;
    useEffect(() => {
        const host = hostRef.current;
        if (!scene || !host || done) return;
        let raf = 0;
        const frame = () => {
            // On screen the layer is shrunk by fit; the scene works in its own (unshrunk) pixels.
            const box = host.getBoundingClientRect();
            const k = host.clientWidth / Math.max(1, box.width);
            const w = host.clientWidth, h = host.clientHeight;
            const spot = host.parentElement?.querySelector('[data-testid="unwrap-reveal-spot"]')?.getBoundingClientRect();
            const to = spot && spot.width
                ? { x: (spot.left - box.left + spot.width / 2) * k, y: (spot.top - box.top + spot.height * 0.55) * k, size: Math.min(spot.width, spot.height) * k }
                : { x: w / 2, y: h / 2 };
            scene.renderAt(Math.max(0, at), { x: w / 2, y: h * 0.85 }, to);
            raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
        return () => cancelAnimationFrame(raf);
    }, [scene, done, at]);

    return (
        <div
            ref={hostRef}
            aria-hidden
            data-testid="film-unwrap3d"
            className={`absolute left-0 top-0 origin-top-left z-[91] pointer-events-none ${done ? 'invisible' : ''}`}
            style={{ width: `${100 / fit}%`, height: `${100 / fit}%`, transform: `scale(${fit})` }}
        />
    );
}
