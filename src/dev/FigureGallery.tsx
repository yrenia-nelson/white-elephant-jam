import { useEffect, useRef } from 'react';
import { playerColor } from '../components/playerColor';
import { figureLook } from '../components/table3d/figureLook';
import { LAB_NAMES, labPlayerId } from './labGame';

export type GallerySettings = {
    count: number;
    /** Ids are `${prefix}0`, `${prefix}1`, … ('p' matches the table lab's people). */
    prefix: string;
    /** Something for them all to act out, on a loop (none: standing still, blinking). */
    emote: 'none' | 'cheer' | 'robbed' | 'gasp' | 'turn' | 'sneak';
};

/**
 * The dev room's character gallery: many players' figures side by side, on the light rug and on the
 * dark one, each the way every screen draws them (pawn.ts, from figureLook.ts). For judging variety:
 * whether a table of 24 reads as 24 people, and how hats and scarves look in either theme.
 */
export function FigureGallery({ s }: { s: GallerySettings }) {
    return (
        <div className="min-h-screen grid grid-rows-2 lg:grid-rows-1 lg:grid-cols-2" data-testid="figure-gallery">
            <Panel s={s} dark={false} />
            <Panel s={s} dark />
        </div>
    );
}

function Panel({ s, dark }: { s: GallerySettings; dark: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const ids = Array.from({ length: s.count }, (_, i) => (s.prefix === 'p' ? labPlayerId(i) : `${s.prefix}${i}`));
    const key = `${s.count}|${s.prefix}|${s.emote}`;
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let stop = () => undefined as void;
        let alive = true;
        void Promise.all([import('three'), import('../components/table3d/pawn'), import('../components/table3d/emotes')]).then(([THREE, pawn, emotes]) => {
            if (!alive) return;
            const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            const scene = new THREE.Scene();
            scene.background = new THREE.Color(dark ? '#334530' : '#cfe0c3');
            scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
            const sun = new THREE.DirectionalLight('#ffffff', 1.9);
            sun.position.set(-4, 10, 6);
            scene.add(sun);
            const kit = pawn.simpleKit();
            const cols = Math.ceil(Math.sqrt(ids.length * 1.6));
            const rows = Math.ceil(ids.length / cols);
            const gap = 1.35;
            const figures = ids.map((id, i) => {
                const f = pawn.buildFigure(kit, playerColor(i), figureLook(id));
                const c = i % cols, r = Math.floor(i / cols);
                f.facing.position.set((c - (cols - 1) / 2) * gap, (rows - 1 - r) * 2.3, 0);
                f.facing.rotation.y = -0.35;
                scene.add(f.facing);
                return f;
            });
            const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
            const fit = () => {
                const w = canvas.clientWidth, h = canvas.clientHeight;
                renderer.setSize(w, h, false);
                camera.aspect = w / h;
                // Rows stand one above the other (a class photo), seen from a little above.
                const span = Math.max((cols * gap) / camera.aspect, rows * 2.3) + 0.6;
                const dist = span / (2 * Math.tan((camera.fov * Math.PI) / 360));
                const midY = ((rows - 1) * 2.3) / 2 + 0.9;
                camera.position.set(0, midY + dist * 0.25, dist);
                camera.lookAt(0, midY, 0);
                camera.updateProjectionMatrix();
            };
            fit();
            const ro = new ResizeObserver(fit);
            ro.observe(canvas);
            const t0 = performance.now();
            renderer.setAnimationLoop(t => {
                figures.forEach((f, i) => {
                    // Each on its own clock, so the gallery shows the move at every point at once.
                    const kind = s.emote === 'none' ? null : s.emote;
                    const run = kind ? ((t - t0 + i * 137) % (emotes.EMOTES[kind].ms + 600)) / emotes.EMOTES[kind].ms : 0;
                    const blink = ((t + i * 911) % 3700) < 140 ? 0.1 : 1;
                    const pose = kind ? emotes.poseAt(kind, run) : { ...emotes.REST, eyes: blink };
                    pawn.poseFigure(f, pose, -0.35);
                });
                renderer.render(scene, camera);
            });
            canvas.dataset.ready = 'true';
            stop = () => { renderer.setAnimationLoop(null); ro.disconnect(); pawn.disposeFigureScene(scene, kit); renderer.dispose(); renderer.forceContextLoss(); };
        });
        return () => { alive = false; stop(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt when the settings change (key)
    }, [key, dark]);
    return (
        <div className={`relative ${dark ? 'bg-[#334530]' : 'bg-[#cfe0c3]'}`}>
            {/* A fresh canvas each time it's built again (the last one gave its WebGL context back). */}
            <canvas key={key} ref={ref} data-testid={`figure-gallery-${dark ? 'dark' : 'light'}`} className="absolute inset-0 w-full h-full" />
            <p className={`absolute left-2 top-1 text-[11px] font-mono ${dark ? 'text-white/80' : 'text-black/70'}`}>
                {dark ? 'Dark' : 'Light'} rug · {ids.length} figures ({LAB_NAMES[0]}… as in the table lab)
            </p>
        </div>
    );
}
