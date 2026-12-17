import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Shirt, Shuffle, X } from 'lucide-react';
import { closedByAny, useModalDialog } from './useModalDialog';
import { HAT_COLORS, SCARF_COLORS, figureLook, withPick, type FigureAccessory, type FigureFace, type FigureHat, type FigureLook, type PlayerLook } from './table3d/figureLook';
import { lookKey, sanitizeLook } from '../../shared/look';
import type { GameAction } from '../context/GameContext';

const HAT_CHOICES: Array<[FigureHat, string]> = [
    ['none', 'No hat'], ['santa', 'Santa hat'], ['beanie', 'Beanie'], ['crown', 'Crown'], ['antlers', 'Antlers'],
    ['party', 'Party hat'], ['topHat', 'Top hat'], ['cap', 'Cap'], ['ears', 'Ears'], ['bow', 'Bow'],
];
/** Hats drawn in the hat colour (a Santa hat is always red, antlers brown, ears your colour). */
const COLORED_HATS: FigureHat[] = ['beanie', 'crown', 'party', 'topHat', 'cap', 'bow'];
const EXTRA_CHOICES: Array<[FigureAccessory, string]> = [['none', 'Nothing'], ['glasses', 'Glasses'], ['bowtie', 'Bow tie'], ['earmuffs', 'Earmuffs']];
const FACE_CHOICES: Array<[FigureFace, string]> = [['plain', 'Plain'], ['blush', 'Rosy cheeks'], ['freckles', 'Freckles'], ['brows', 'Bold brows'], ['mustache', 'Mustache']];
const COLOR_NAMES: Record<string, string> = {
    '#c0392b': 'Red', '#1e8449': 'Green', '#f4c542': 'Gold', '#f2f2f2': 'White', '#2c3e8f': 'Blue', '#8e44ad': 'Purple', '#2b2118': 'Black', '#e67e22': 'Orange',
    '#d63031': 'Red', '#00a86b': 'Green', '#f9ca24': 'Yellow', '#fdfdfd': 'White', '#3867d6': 'Blue', '#e84393': 'Pink', '#6d4c41': 'Brown',
};

/**
 * Pick your figure's look at the table: a hat and its colour, a scarf, a little extra. Each pick goes to
 * everyone straight away (the table redraws you); "Surprise me" goes back to the look the game picked.
 */
export function LookPicker({ player, color, sendAction, onClose }: {
    player: { id: string; name: string; look?: PlayerLook };
    /** Their player colour (the body). */
    color: string;
    sendAction: (action: GameAction) => void;
    onClose: () => void;
}) {
    const ref = useModalDialog();
    // What's picked here, ahead of the server's answer (which then agrees).
    // (Until the server's look changes: then it's the server's again.)
    const serverKey = lookKey(player.look);
    const [mine, setMine] = useState<{ over: string; look: PlayerLook | null } | null>(null);
    const draft = mine && mine.over === serverKey ? mine.look : player.look ?? null;
    const shown = figureLook(player.id, draft);
    const send = (look: PlayerLook | null) => {
        const clean = sanitizeLook(look);
        setMine({ over: serverKey, look: clean });
        sendAction({ type: 'SET_LOOK', look: clean });
    };
    const pick = (p: PlayerLook) => send(withPick(player.id, draft, p));

    const chip = (selected: boolean, label: string, onClick: () => void, testId: string, extra?: React.ReactNode) => (
        <button
            key={testId}
            type="button"
            aria-pressed={selected}
            data-testid={testId}
            onClick={onClick}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold ${selected ? 'border-festive-red bg-festive-red/10 text-festive-red-dark' : 'border-gray-200 bg-paper text-gray-700 hover:border-gray-400'}`}
        >
            {extra}{label}
        </button>
    );
    const swatch = (selected: boolean, value: string, onClick: () => void, testId: string) => (
        <button
            key={testId}
            type="button"
            aria-pressed={selected}
            aria-label={COLOR_NAMES[value] ?? value}
            title={COLOR_NAMES[value] ?? value}
            data-testid={testId}
            onClick={onClick}
            className={`w-8 h-8 rounded-full border-2 ${selected ? 'border-festive-red ring-2 ring-festive-red/40' : 'border-gray-300'}`}
            style={{ background: value }}
        />
    );

    return (
        <dialog
            ref={ref}
            {...closedByAny}
            aria-labelledby="look-picker-title"
            data-testid="look-picker"
            onClose={onClose}
            className="m-auto w-[min(94vw,34rem)] max-h-[92dvh] overflow-y-auto overscroll-contain bg-paper rounded-2xl shadow-2xl p-0 text-left text-gray-900 backdrop:bg-black/40"
        >
            <motion.div initial={{ opacity: 0, scale: 0.94, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 26 }} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <h1 id="look-picker-title" className="font-display font-bold text-lg flex items-center gap-2">
                        <Shirt className="w-5 h-5 text-festive-green" aria-hidden />
                        Your look at the table
                    </h1>
                    <form method="dialog"><button type="submit" aria-label="Close" className="-m-1 w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100">
                        <X className="w-5 h-5" />
                    </button></form>
                </div>
                <div className="flex gap-4 items-start">
                    <FigurePreview look={shown} color={color} />
                    <p className="text-sm text-gray-600">Everyone sees your figure dressed like this round the table. You can change it any time, in the game too.</p>
                </div>

                <fieldset>
                    <legend className="text-sm font-bold text-gray-700 mb-1.5">Hat</legend>
                    <div className="flex flex-wrap gap-1.5">
                        {HAT_CHOICES.map(([hat, label]) => chip(shown.hat === hat, label, () => pick({ hat }), `look-hat-${hat}`))}
                    </div>
                </fieldset>
                {COLORED_HATS.includes(shown.hat) && (
                    <fieldset>
                        <legend className="text-sm font-bold text-gray-700 mb-1.5">{shown.hat === 'crown' ? 'Jewel colour' : 'Hat colour'}</legend>
                        <div className="flex flex-wrap gap-2">
                            {HAT_COLORS.map(c => swatch(shown.hatColor === c, c, () => pick({ hatColor: c }), `look-hat-color-${c.slice(1)}`))}
                        </div>
                    </fieldset>
                )}
                <fieldset>
                    <legend className="text-sm font-bold text-gray-700 mb-1.5">Scarf</legend>
                    <div className="flex flex-wrap items-center gap-2">
                        {chip(!shown.scarf, 'No scarf', () => pick({ scarf: 'none' }), 'look-scarf-none')}
                        {SCARF_COLORS.map(c => swatch(shown.scarf === c, c, () => pick({ scarf: c }), `look-scarf-${c.slice(1)}`))}
                    </div>
                </fieldset>
                <fieldset>
                    <legend className="text-sm font-bold text-gray-700 mb-1.5">Extra</legend>
                    <div className="flex flex-wrap gap-1.5">
                        {EXTRA_CHOICES.map(([accessory, label]) => chip(shown.accessory === accessory, label, () => pick({ accessory }), `look-extra-${accessory}`))}
                    </div>
                </fieldset>
                <fieldset>
                    <legend className="text-sm font-bold text-gray-700 mb-1.5">Face</legend>
                    <div className="flex flex-wrap gap-1.5">
                        {FACE_CHOICES.map(([face, label]) => chip(shown.face === face, label, () => pick({ face }), `look-face-${face}`))}
                    </div>
                </fieldset>

                <div className="flex items-center justify-between gap-3 pt-1">
                    <button type="button" data-testid="look-surprise" onClick={() => send(null)} disabled={!draft} className="flex items-center gap-1.5 text-base font-bold text-gray-600 hover:text-festive-red disabled:opacity-40">
                        <Shuffle className="w-4 h-4" aria-hidden />
                        Surprise me
                    </button>
                    <form method="dialog"><button type="submit" data-autofocus data-testid="look-done" className="text-base font-bold px-4 py-2 rounded-xl bg-ink text-white hover:bg-ink-hover">
                        Done
                    </button></form>
                </div>
            </motion.div>
        </dialog>
    );
}

/**
 * The figure as picked, in a small 3D view (the same drawing as the table's). Drawn again only when the
 * look changes (no animation loop), and its WebGL context goes back as the dialog closes.
 */
function FigurePreview({ look, color }: { look: FigureLook; color: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const draw = useRef<((look: FigureLook) => void) | null>(null);
    const latest = useRef(look);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        let alive = true;
        let stop = () => undefined as void;
        void Promise.all([import('three'), import('./table3d/pawn'), import('./gpuBudget')]).then(([THREE, pawn, gpu]) => {
            if (!alive) return;
            let renderer: InstanceType<typeof THREE.WebGLRenderer>;
            try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { return; }
            renderer.setPixelRatio(gpu.pixelRatio());
            renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
            const camera = new THREE.PerspectiveCamera(30, canvas.clientWidth / Math.max(1, canvas.clientHeight), 0.1, 50);
            camera.position.set(0, 1.8, 4.9);
            camera.lookAt(0, 1.15, 0);
            // A fresh little scene for each look (one figure: cheap), the last one given back first.
            let last: { scene: InstanceType<typeof THREE.Scene>; kit: ReturnType<typeof pawn.simpleKit> } | null = null;
            const clear = () => { if (last) pawn.disposeFigureScene(last.scene, last.kit); last = null; };
            draw.current = (l: FigureLook) => {
                clear();
                const scene = new THREE.Scene();
                scene.add(new THREE.HemisphereLight('#fffaf0', '#d6d4ec', 1.7));
                const sun = new THREE.DirectionalLight('#ffffff', 1.9);
                sun.position.set(-3, 8, 7);
                scene.add(sun);
                const kit = pawn.simpleKit();
                const figure = pawn.buildFigure(kit, color, l);
                figure.facing.rotation.y = -0.35;
                scene.add(figure.facing);
                renderer.render(scene, camera);
                last = { scene, kit };
                canvas.dataset.look = `${l.hat}|${l.hatColor}|${l.scarf ?? ''}|${l.accessory}|${l.face}`;
            };
            draw.current(latest.current);
            stop = () => { draw.current = null; clear(); renderer.dispose(); renderer.forceContextLoss(); };
        });
        return () => { alive = false; stop(); };
    }, [color]);
    const key = `${look.hat}|${look.hatColor}|${look.scarf ?? ''}|${look.accessory}|${look.face}`;
    useEffect(() => { latest.current = look; draw.current?.(look); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- drawn again when the look's key changes
    return <canvas ref={ref} data-testid="look-preview" aria-hidden className="shrink-0 w-28 h-36 rounded-xl bg-[#cfe0c3]" />;
}
