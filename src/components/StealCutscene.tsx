import { useEffect, useRef, useState } from 'react';
import type { PlayerLook } from '../../shared/look';
import { CROWD_DELAY, CUT, crowdAt, crowdMix, crowdSpots, cutsceneAt, type CutTug } from './cutsceneBeats';
import { STEAL_REVEAL_LOCKED_MS } from './stealBeats';
import type { StealFlair } from '../../shared/stealFlair';

/** Pixels per world unit: a figure stands ~90 to 120 px, under the gift's bubble (at the top of the stage). */
const PPU = 50;
/** The feet stand this far up from the stage's bottom edge. */
const FOOT_PX = 6;
/** Half the shocked "!" at its biggest (64 px wide, popping to 1.35 times that), and a little more. */
const MARK_HALF_PX = 48;
/** How far down the camera looks (a little, to see the figures in the round). */
const TILT = 0.16;
/** The onlookers' back row: this far behind the two at the front, and this big next to them. */
const CROWD_Z = -3.5, CROWD_SCALE = 0.62;
/** Their colours, shaded a little (they're in the back, out of the spotlight). */
const SHADE = 0.72;

export type CutPerson = { id?: string; color?: string; /** What they picked for their figure, if anything. */ look?: PlayerLook };

/**
 * The steal splash's two figures, in 3D (cutsceneBeats.ts says what they do when): drawn over the
 * splash's stage, the one robbed under the gift's bubble on the left, the thief on the right. `reachPx`
 * is how far either side of the middle the bubble sits (the splash's REACH). Seekable: `fromMs` is
 * where (in the splash's own time, at speed 1) it starts, and `speed` how fast it plays.
 * three.js loads on demand; `onFail` says when it can't be drawn (no WebGL), for a flat stand-in.
 * `clock`: a tug of war by hand, which holds it: where it's up to (the splash's ms), and the tug.
 */
export function StealCutscene({ thief, victim, onlookers = [], reachPx, fromMs, speed, reduced, onReady, onFail, clock, flair }: {
    thief: CutPerson; victim: CutPerson; reachPx: number; fromMs: number; speed: number; reduced: boolean;
    /** Up to three others at the table, watching from the back row (and doing the steal's crowd thing). */
    onlookers?: CutPerson[];
    onReady: () => void; onFail: () => void;
    clock?: { current: (() => { ms: number; tug?: CutTug }) | null };
    /** How this steal goes (stealFlair.ts). */
    flair?: StealFlair;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const markRef = useRef<HTMLDivElement>(null);
    /** The onlookers' own little "!"s, when they gasp. */
    const crowdMarks = useRef<(HTMLDivElement | null)[]>([]);
    // Its clock starts with the splash (not once three.js has loaded), so it keeps step with the gift and the sounds.
    const [t0] = useState(() => performance.now());
    const cb = useRef({ onReady, onFail });
    useEffect(() => { cb.current = { onReady, onFail }; });
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let alive = true;
        let stop = () => undefined as void;
        void Promise.all([import('three'), import('./table3d/pawn'), import('./table3d/figureLook'), import('./table3d/shockMarks'), import('./gpuBudget')]).then(([THREE, pawn, looks, marks, gpu]) => {
            if (!alive) return;
            let renderer: InstanceType<typeof THREE.WebGLRenderer>;
            try {
                renderer = new THREE.WebGLRenderer({ canvas, antialias: gpu.antialias(), alpha: true, powerPreference: 'low-power' });
            } catch {
                cb.current.onFail();
                return;
            }
            // Let the browser have its WebGL context back when it goes (dispose() alone keeps it till it's
            // collected: a few steals' worth pile up, and past the browser's limit it drops the oldest, the
            // table's). Set now, so it's given back even if building the figures below throws.
            let ro: ResizeObserver | null = null;
            const scene = new THREE.Scene();
            const kit = pawn.simpleKit();
            stop = () => {
                renderer.setAnimationLoop(null);
                ro?.disconnect();
                pawn.disposeFigureScene(scene, kit);
                renderer.dispose();
                renderer.forceContextLoss();
            };
            renderer.setPixelRatio(gpu.pixelRatio());
            scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
            const sun = new THREE.DirectionalLight('#ffffff', 1.9);
            sun.position.set(-3, 8, 7);
            scene.add(sun);
            const build = (p: CutPerson, fallbackId: string) => {
                const f = pawn.buildFigure(kit, p.color ?? '#4b5563', looks.figureLook(p.id ?? fallbackId, p.look), true, true);
                scene.add(f.facing);
                // A soft shadow on the floor under each.
                const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
                shadow.rotation.x = -Math.PI / 2;
                shadow.position.y = 0.005;
                scene.add(shadow);
                return { f, shadow };
            };
            const T = build(thief, 'thief'), V = build(victim, 'victim');
            // The onlookers, in the back row: smaller, behind, and holding whatever the crowd's up to.
            const reach = reachPx / PPU;
            const spots = crowdSpots(Math.min(3, onlookers.length));
            const crowd = spots.map((at, i) => {
                const shade = new THREE.Color(onlookers[i].color ?? '#4b5563').multiplyScalar(SHADE);
                const o = build({ ...onlookers[i], color: `#${shade.getHexString()}` }, `onlooker-${i}`);
                o.f.facing.scale.setScalar(CROWD_SCALE);
                o.f.facing.position.set(at * reach, 0, CROWD_Z);
                o.shadow.scale.setScalar(CROWD_SCALE);
                o.shadow.position.set(at * reach, 0.005, CROWD_Z);
                const top = looks.figureTop(o.f.look);
                // A tub of popcorn at the chest.
                const tub = new THREE.Group();
                const red = new THREE.MeshLambertMaterial({ color: '#e23b3b' }), white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
                tub.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.15, 0.38, 14), red));
                const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.222, 0.19, 0.12, 14), white);
                stripe.position.y = 0.04;
                tub.add(stripe);
                const corn = new THREE.MeshLambertMaterial({ color: '#fff3c4' });
                for (let k = 0; k < 8; k++) {
                    const c = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), corn);
                    c.position.set(Math.cos(k * 0.8) * 0.12 * (k % 3) / 2, 0.21 + (k % 2) * 0.04, Math.sin(k * 0.8) * 0.12 * (k % 3) / 2);
                    tub.add(c);
                }
                tub.position.set(0, top * 0.45, 0.45);
                // A phone held up, and its flash.
                const phone = new THREE.Group();
                phone.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.38, 0.04), new THREE.MeshLambertMaterial({ color: '#222831' })));
                const flash = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
                flash.position.z = 0.1;
                phone.add(flash);
                phone.position.set(0, top * 0.82, 0.55);
                o.f.rig.add(tub, phone);
                return { ...o, at: at * reach, tub, phone, flash };
            });
            // The one robbed, shocked: a "!" pops out of the top of their head as they notice, and stays
            // (quivering) until it's gone. Drawn over the page (ShockMark), not in 3D: the gift's bubble is
            // right over their head, and it goes in front of that.
            const headTop = new THREE.Vector3();
            // A little clear of the head (about 16 px), as if it sprang out of it: straight up from the
            // middle of their head, wherever that is (standing, or flat on the floor once they've toppled).
            const aboveHead = looks.figureTop(V.f.look) + 0.32 - (looks.PAWN.neckY * V.f.look.height + looks.PAWN.headUp);
            let shockAt: number | null = null;
            // And tears well up in their eyes and run down their face (on it, in 3D).
            const tears = marks.buildTears(kit.assets, V.f.face);
            const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
            // Where the "!" can go, side to side (px, on the canvas): inside the splash, which clips (on a
            // phone, the one robbed goes flying off the edge of it).
            let markMin = -Infinity, markMax = Infinity;
            const fit = () => {
                const w = canvas.clientWidth, h = canvas.clientHeight;
                if (!w || !h) return;
                const clip = canvas.closest<HTMLElement>('[data-testid="steal-reveal"]')?.getBoundingClientRect();
                const at = canvas.getBoundingClientRect();
                // (Half the mark at its biggest, and a little more.)
                if (clip) { markMin = clip.left - at.left + MARK_HALF_PX; markMax = clip.right - at.left - MARK_HALF_PX; }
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
            ro = new ResizeObserver(fit);
            ro.observe(canvas);
            const draw = () => {
                // (In development, window.__cutsceneAt holds it at that moment, for screenshots.)
                const frozen = import.meta.env.DEV ? (window as { __cutsceneAt?: number }).__cutsceneAt : undefined;
                const held = clock?.current?.();
                const ms = reduced ? 0 : frozen ?? held?.ms ?? fromMs + (performance.now() - t0) * speed;
                const frame = cutsceneAt(ms, reach, 1.0, reduced, frozen === undefined ? held?.tug : undefined, flair);
                for (const [who, at] of [[T, frame.thief], [V, frame.victim]] as const) {
                    who.f.facing.position.x = at.x;
                    pawn.poseFigure(who.f, at.pose, at.yaw);
                    pawn.placeHands(who.f, at.hands, at.reach);
                    who.shadow.position.x = at.x;
                    who.shadow.scale.setScalar(1 / (1 + Math.max(0, at.pose.y) * 0.8));
                }
                for (const [i, o] of crowd.entries()) {
                    const kind = crowdMix(flair?.crowd ?? 'gasp', i);
                    const c = crowdAt(ms, kind, o.at, i, reduced);
                    pawn.poseFigure(o.f, c.pose, c.yaw);
                    pawn.placeHands(o.f, c.hands, c.reach);
                    // Hands together for a clap.
                    if (c.clap > 0) for (const h of o.f.hands) h.position.x *= 1 - 0.8 * c.clap;
                    o.tub.visible = c.prop === 'popcorn';
                    o.phone.visible = c.prop === 'phone';
                    (o.flash.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity = c.flash;
                    o.flash.scale.setScalar(0.5 + c.flash * 1.4);
                    // A gasp: a little "!" over each of them too.
                    const el = crowdMarks.current[i];
                    if (el) {
                        const gasp = !reduced && kind === 'gasp' ? ms - CUT.yank - CROWD_DELAY[i % CROWD_DELAY.length] : -1;
                        if (gasp >= 0 && gasp < 1100) {
                            o.f.neck.updateWorldMatrix(true, false);
                            headTop.set(0, looks.PAWN.headUp + 0.9, 0);
                            o.f.neck.localToWorld(headTop);
                            headTop.project(camera);
                            shockMarkPose(el, ((headTop.x + 1) / 2) * canvas.clientWidth, ((1 - headTop.y) / 2) * canvas.clientHeight, gasp, Math.min(1, Math.max(0, 1 - (gasp - 800) / 300)), 0.5);
                        } else el.style.opacity = '0';
                    }
                }
                const mark = markRef.current;
                const shown = !reduced && ms >= CUT.notice && ms < CUT.yank + 1100;
                if (mark) {
                    if (shown) {
                        shockAt ??= performance.now();
                        // Where the top of their head is on the page (it follows them as they go flying).
                        V.f.neck.updateWorldMatrix(true, false);
                        headTop.set(0, looks.PAWN.headUp, 0);
                        V.f.neck.localToWorld(headTop);
                        headTop.y += aboveHead;
                        headTop.project(camera);
                        const x = Math.min(markMax, Math.max(markMin, ((headTop.x + 1) / 2) * canvas.clientWidth)), y = ((1 - headTop.y) / 2) * canvas.clientHeight;
                        shockMarkPose(mark, x, y, performance.now() - shockAt, Math.min(1, Math.max(0, 1 - (ms - CUT.yank - 700) / 400)));
                    } else mark.style.opacity = '0';
                }
                marks.tearsPose(tears, shown && shockAt !== null ? performance.now() - shockAt : 0, shown ? Math.min(1, Math.max(0, 1 - (ms - CUT.yank - 700) / 400)) : 0);
                renderer.render(scene, camera);
                // Where it's up to, for tests and the dev room (only in development: a write a frame).
                if (import.meta.env.DEV) canvas.dataset.ms = String(Math.round(ms));
                return ms;
            };
            draw();
            // Who's in the back row, doing what (for tests).
            canvas.dataset.crowd = crowd.map((_, i) => crowdMix(flair?.crowd ?? 'gasp', i)).join(' ');
            canvas.dataset.ready = 'true';
            cb.current.onReady();
            // A still for reduced motion; otherwise it plays to the end of the splash, then holds. (Stopped
            // after the frame: three.js asks for the next one once the callback returns, so stopping it from
            // inside would leave it running.) A frame that throws: the flat figures instead.
            let held = false;
            const hold = () => { held = true; queueMicrotask(() => renderer.setAnimationLoop(null)); };
            if (!reduced) renderer.setAnimationLoop(() => {
                if (held) return;
                try {
                    if (draw() > STEAL_REVEAL_LOCKED_MS) hold();
                } catch (e) {
                    console.error('steal cutscene frame', e);
                    hold();
                    if (alive) cb.current.onFail();
                }
            });
        }).catch(() => alive && cb.current.onFail());
        return () => { alive = false; stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per splash (the caller keys it)
    }, []);
    return (
        <>
            <canvas ref={ref} data-testid="steal-cutscene" aria-hidden className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[min(100vw,56rem)] h-full pointer-events-none" />
            {/* Over the canvas exactly (and over the gift's bubble): the shocked "!". */}
            <div aria-hidden className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[min(100vw,56rem)] h-full pointer-events-none z-20">
                <ShockMark ref={markRef} />
                {onlookers.slice(0, 3).map((_, i) => <ShockMark key={i} ref={el => { crowdMarks.current[i] = el; }} testId="steal-crowd-shock" />)}
            </div>
        </>
    );
}

/**
 * The shocked mark: a big gold "!" with a dark edge and a burst of spiky lines round it, standing on
 * the top of someone's head (its foot at the point `shockMarkPose` puts it). (Their tears are in 3D, on their face.)
 */
function ShockMark({ ref, testId = 'steal-shock' }: { ref: React.Ref<HTMLDivElement>; testId?: string }) {
    return (
        <div ref={ref} data-testid={testId} className="absolute left-0 top-0 w-16 h-[4.5rem] origin-bottom" style={{ opacity: 0 }}>
            <svg viewBox="0 0 64 72" className="w-full h-full overflow-visible">
                {/* The burst: spiky lines fanned out over the top. */}
                <g data-burst stroke="#1f1813" strokeWidth="4" strokeLinecap="round">
                    {[-70, -42, -14, 14, 42, 70].map(a => {
                        const r = (a * Math.PI) / 180;
                        const sx = 32 + Math.sin(r) * 26, sy = 34 - Math.cos(r) * 30;
                        return <line key={a} x1={sx} y1={sy} x2={32 + Math.sin(r) * 36} y2={34 - Math.cos(r) * 40} />;
                    })}
                </g>
                {/* The "!": gold over a dark edge. */}
                <g stroke="#1f1813" strokeWidth="4" strokeLinejoin="round" fill="#ffd23f">
                    <path d="M25 8 H39 L36 46 H28 Z" />
                    <circle cx="32" cy="59" r="7" />
                </g>
            </svg>
        </div>
    );
}

/** Puts it (`x`, `y`: the top of the head, in px), `ms` after it popped (`fade` 1 to 0 takes it away), `size` times as big. */
function shockMarkPose(el: HTMLElement, x: number, y: number, ms: number, fade: number, size = 1) {
    // Pops up out of the head, overshoots, settles; then quivers.
    const k = Math.min(1, ms / 220);
    const pop = k < 1 ? 1.35 * Math.sin((k * Math.PI) / 2) : 1 + 0.1 * Math.max(0, 1 - (ms - 220) / 300);
    const rise = (1 - Math.min(1, ms / 220)) * 10;
    const quiver = Math.sin(ms / 45) * 5 * Math.min(1, ms / 300);
    el.style.opacity = String(fade);
    el.style.transform = `translate(${x}px, ${y + rise}px) translate(-50%, -100%) scale(${Math.max(0.01, size * pop * (0.6 + 0.4 * fade))}) rotate(${quiver}deg)`;
    const burst = el.querySelector<SVGGElement>('[data-burst]');
    if (burst) burst.style.opacity = String(0.55 + 0.45 * Math.abs(Math.sin(ms / 95)));
}
