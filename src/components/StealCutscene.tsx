import { useEffect, useRef, useState } from 'react';
import { CUT, cutsceneAt, type CutTug } from './cutsceneBeats';
import { STEAL_REVEAL_LOCKED_MS } from './stealBeats';

/** Pixels per world unit: a figure stands ~90 to 120 px, under the gift's bubble (at the top of the stage). */
const PPU = 50;
/** The feet stand this far up from the stage's bottom edge. */
const FOOT_PX = 6;
/** How far down the camera looks (a little, to see the figures in the round). */
const TILT = 0.16;

export type CutPerson = { id?: string; color?: string };

/**
 * The steal splash's two figures, in 3D (cutsceneBeats.ts says what they do when): drawn over the
 * splash's stage, the one robbed under the gift's bubble on the left, the thief on the right. `reachPx`
 * is how far either side of the middle the bubble sits (the splash's REACH). Seekable: `fromMs` is
 * where (in the splash's own time, at speed 1) it starts, and `speed` how fast it plays.
 * three.js loads on demand; `onFail` says when it can't be drawn (no WebGL), for a flat stand-in.
 * `clock`: a tug of war by hand, which holds it: where it's up to (the splash's ms), and the tug.
 */
export function StealCutscene({ thief, victim, reachPx, fromMs, speed, reduced, onReady, onFail, clock }: {
    thief: CutPerson; victim: CutPerson; reachPx: number; fromMs: number; speed: number; reduced: boolean;
    onReady: () => void; onFail: () => void;
    clock?: { current: (() => { ms: number; tug?: CutTug }) | null };
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    // Its clock starts with the splash (not once three.js has loaded), so it keeps step with the gift and the sounds.
    const [t0] = useState(() => performance.now());
    const cb = useRef({ onReady, onFail });
    useEffect(() => { cb.current = { onReady, onFail }; });
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let alive = true;
        let stop = () => undefined as void;
        void Promise.all([import('three'), import('./table3d/pawn'), import('./table3d/figureLook'), import('./table3d/shockMarks')]).then(([THREE, pawn, looks, shocks]) => {
            if (!alive) return;
            let renderer: InstanceType<typeof THREE.WebGLRenderer>;
            try {
                renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
            } catch {
                cb.current.onFail();
                return;
            }
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            const scene = new THREE.Scene();
            scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
            const sun = new THREE.DirectionalLight('#ffffff', 1.9);
            sun.position.set(-3, 8, 7);
            scene.add(sun);
            const kit = pawn.simpleKit();
            const build = (p: CutPerson, fallbackId: string) => {
                const f = pawn.buildFigure(kit, p.color ?? '#4b5563', looks.figureLook(p.id ?? fallbackId), true, true);
                scene.add(f.facing);
                // A soft shadow on the floor under each.
                const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
                shadow.rotation.x = -Math.PI / 2;
                shadow.position.y = 0.005;
                scene.add(shadow);
                return { f, shadow };
            };
            const T = build(thief, 'thief'), V = build(victim, 'victim');
            // The one robbed, shocked: a "!" pops up by their head (the gift's over it) as they notice, and stays
            // (quivering) until it's gone.
            const shock = shocks.buildShock(looks.figureTop(V.f.look), -0.8);
            V.f.rig.add(shock.group);
            let shockAt: number | null = null;
            const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
            const fit = () => {
                const w = canvas.clientWidth, h = canvas.clientHeight;
                if (!w || !h) return;
                renderer.setSize(w, h, false);
                const hw = w / 2 / PPU, hh = h / 2 / PPU;
                camera.left = -hw; camera.right = hw; camera.top = hh; camera.bottom = -hh;
                camera.updateProjectionMatrix();
                // The middle of the picture, so the feet stand just above its bottom edge.
                const y0 = (h / 2 - FOOT_PX) / (PPU * Math.cos(TILT));
                camera.position.set(0, y0 + 20 * Math.sin(TILT), 20 * Math.cos(TILT));
                camera.lookAt(0, y0, 0);
            };
            fit();
            const ro = new ResizeObserver(fit);
            ro.observe(canvas);
            const reach = reachPx / PPU;
            const draw = () => {
                // (In development, window.__cutsceneAt holds it at that moment, for screenshots.)
                const frozen = import.meta.env.DEV ? (window as { __cutsceneAt?: number }).__cutsceneAt : undefined;
                const held = clock?.current?.();
                const ms = reduced ? 0 : frozen ?? held?.ms ?? fromMs + (performance.now() - t0) * speed;
                const frame = cutsceneAt(ms, reach, 1.0, reduced, frozen === undefined ? held?.tug : undefined);
                for (const [who, at] of [[T, frame.thief], [V, frame.victim]] as const) {
                    who.f.facing.position.x = at.x;
                    pawn.poseFigure(who.f, at.pose, at.yaw);
                    pawn.placeHands(who.f, at.hands, at.reach);
                    who.shadow.position.x = at.x;
                    who.shadow.scale.setScalar(1 / (1 + Math.max(0, at.pose.y) * 0.8));
                }
                const shown = !reduced && ms >= CUT.notice && ms < CUT.yank + 1100;
                shock.group.visible = shown;
                if (shown) {
                    shockAt ??= performance.now();
                    shocks.shockPose(shock, performance.now() - shockAt, Math.min(1, Math.max(0, 1 - (ms - CUT.yank - 700) / 400)));
                    shocks.shockFace(shock, camera);
                }
                renderer.render(scene, camera);
                // Where it's up to, for tests and the dev room (only in development: a write a frame).
                if (import.meta.env.DEV) canvas.dataset.ms = String(Math.round(ms));
                return ms;
            };
            draw();
            canvas.dataset.ready = 'true';
            cb.current.onReady();
            // A still for reduced motion; otherwise it plays to the end of the splash, then holds.
            if (!reduced) renderer.setAnimationLoop(() => { if (draw() > STEAL_REVEAL_LOCKED_MS) renderer.setAnimationLoop(null); });
            stop = () => { renderer.setAnimationLoop(null); ro.disconnect(); renderer.dispose(); };
        }).catch(() => alive && cb.current.onFail());
        return () => { alive = false; stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per splash (the caller keys it)
    }, []);
    return <canvas ref={ref} data-testid="steal-cutscene" aria-hidden className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[min(100vw,56rem)] h-full pointer-events-none" />;
}
