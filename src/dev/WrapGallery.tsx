import { useEffect, useMemo, useRef, useState } from 'react';
import type { SceneGift, TableScene } from '../components/table3d/scene';
import { SIZE_K } from '../components/table3d/layout';
import { sceneInside, sceneLook } from '../components/table3d/sceneGift';
import { PAPER_COUNT, SACKS, giftLookAt } from '../components/giftLook';
import {
    AUTO_SHAPES, PICK_SHAPES, SACK_SIZES, WRAP_SHAPES, WRAP_SIZES, guessInside, guessWrap, shapeLabel, sizeLabel, wrapHintFrom,
    type VisibleWrap, type WrapShape, type WrapSize,
} from '../../shared/wrap';
import { dimsOf } from '../../shared/wrapDims';

/**
 * The dev room's gallery of wrappings: tables of every size and shape, wrapped and opened, every
 * paper and paper sack, the shapes only our guess makes, what can be inside, and how each gift is
 * stretched a little. Each table is the game's own 3D table. Tap a gift to watch it unwrap.
 */
export type GallerySpec = { id: string; wrap: VisibleWrap; look: number; opened: boolean; label: string };

type Section = { title: string; note: string; rows: { label: string; cells: (GallerySpec | null)[] }[] };

const W = (size: WrapSize, shape: WrapShape, extra: Partial<VisibleWrap> = {}): VisibleWrap => ({ size, shape, ...extra });
const can = (size: WrapSize, shape: WrapShape) => shape !== 'sack' || (SACK_SIZES as readonly string[]).includes(size);

function sections(): Section[] {
    const grid = (opened: boolean): Section['rows'] => WRAP_SHAPES.map(shape => ({
        label: `${shapeLabel(shape)}${(AUTO_SHAPES as readonly string[]).includes(shape) ? ' (auto only)' : ''}`,
        cells: WRAP_SIZES.map((size, i) => can(size, shape)
            ? { id: `grid-${shape}-${size}`, wrap: W(size, shape), look: WRAP_SHAPES.indexOf(shape) * 4 + i, opened, label: sizeLabel(size) }
            : null),
    }));
    const papers = Array.from({ length: PAPER_COUNT }, (_, i) => i);
    const sackLooks = Array.from({ length: SACKS.length }, (_, i) => i);
    // A shop link: a kayak (long, huge box), a stand mixer (tall, in a big box), a phone case (a pocket box in a shoebox).
    const kayak = wrapHintFrom({ dimsIn: [140, 30, 14], weightLb: 40 });
    const mixer = wrapHintFrom({ dimsIn: [14, 9, 17], weightLb: 22 });
    const inside: GallerySpec[] = [
        { id: 'in-kayak', wrap: W('huge', 'longbox', { inside: kayak.inside }), look: 3, opened: false, label: 'Link: kayak' },
        { id: 'in-mixer', wrap: W('big', 'tallbox', { inside: mixer.inside }), look: 4, opened: false, label: 'Link: stand mixer' },
        { id: 'in-case', wrap: W('shoebox', 'box', { inside: { size: 'pocket', shape: 'flat' } }), look: 5, opened: false, label: 'Link: phone case' },
        { id: 'in-card-bag', wrap: W('shoebox', 'bag', { inside: guessInside('gift card', { size: 'shoebox', shape: 'bag' }) }), look: 6, opened: false, label: 'Gift card in a bag' },
        { id: 'in-card-sack', wrap: W('pocket', 'sack', { inside: guessInside('gift card', { size: 'pocket', shape: 'sack' }) }), look: 7, opened: false, label: 'Gift card in a sack' },
        { id: 'in-socks-sack', wrap: W('shoebox', 'sack'), look: 8, opened: false, label: 'Socks in a sack' },
        { id: 'in-nested', wrap: W('huge', 'box', { nested: true }), look: 9, opened: false, label: 'Box in a box' },
        { id: 'in-lumpy-link', wrap: W('big', 'lumpy', { inside: { size: 'shoebox', shape: 'box' } }), look: 10, opened: false, label: 'Lumpy, boxed inside' },
    ];
    const ai = ['kayak', 'stand mixer', 'floor lamp', 'air fryer', 'fancy hat', 'fishing rod', 'cake tin', 'thermos'].map((d, i) => {
        const w = guessWrap(d).wrap;
        return { id: `ai-${i}`, wrap: W(w.size, w.shape), look: 20 + i, opened: false, label: `“${d}”` };
    });
    return [
        { title: 'Every size and shape, wrapped', note: 'Rows: shapes (the last three only our guess makes). Columns: pocket, shoebox, big, huge. A paper sack only comes pocket or shoebox.', rows: grid(false) },
        { title: 'Every size and shape, opened', note: 'With nothing else inside, the inside follows the outside: lids off, the paper torn away.', rows: grid(true) },
        {
            title: 'Papers and paper sacks', note: 'Wrapped boxes in each paper; sacks in kraft, white and toned-down colors, with a staple, tape or clothespin and a sticker, stamp or doodle.',
            rows: [
                { label: 'Papers', cells: papers.map(i => ({ id: `paper-${i}`, wrap: W('shoebox', 'box'), look: i, opened: false, label: `#${i}` })) },
                { label: 'Sacks', cells: sackLooks.map(i => ({ id: `sack-${i}`, wrap: W('shoebox', 'sack'), look: i, opened: false, label: `#${i}` })) },
                { label: 'Sacks, opened', cells: sackLooks.map(i => ({ id: `sackopen-${i}`, wrap: W('pocket', 'sack'), look: i, opened: true, label: `#${i}` })) },
            ],
        },
        {
            title: 'Inside differs from outside', note: 'Top: on the pile. Bottom: opened. The product’s own box (from a link), a little box in a bag or sack, box-in-a-box.',
            rows: [
                { label: 'Wrapped', cells: inside },
                { label: 'Opened', cells: inside.map(s => ({ ...s, id: `${s.id}-open`, opened: true })) },
            ],
        },
        {
            title: 'Auto shapes and proportions', note: 'Our guess from a name (the AI learns the same words). Below: one shoebox, eight gifts: each is stretched a little by its ID.',
            rows: [
                { label: 'From the name', cells: ai },
                { label: 'Same wrap, own stretch', cells: Array.from({ length: 8 }, (_, i) => ({ id: `jitter-${i * 7919}`, wrap: W('shoebox', 'box'), look: 1, opened: false, label: `id ${i}` })) },
                { label: 'Proportions', cells: (['box', 'flat', 'longbox', 'tallbox', 'round', 'tube'] as const).map((sh, i) => ({ id: `prop-${sh}`, wrap: W('big', sh), look: 30 + i, opened: false, label: shapeLabel(sh) })) },
            ],
        },
    ];
}

const GAP = 0.45, MARGIN = 0.8;
/** How much room a cell needs (its size and shape, wrapped or opened). */
const cellWidth = (s: GallerySpec | null) => {
    if (!s) return 1;
    const d = dimsOf(s.wrap.shape), k = SIZE_K[s.wrap.size];
    return Math.max(d.w, d.d) * k * 1.08 * (s.opened ? 1.6 : 1) + GAP;
};
/** Depth on the table, plus some for its height (seen from above at an angle, a tall gift covers the row behind it). */
const cellDepth = (s: GallerySpec | null) => {
    if (!s) return 1;
    const d = dimsOf(s.wrap.shape), k = SIZE_K[s.wrap.size];
    return Math.max(d.d * k * (s.opened ? 1.7 : 1.1), 0.9) + d.bodyH * k * 0.45 + GAP;
};

type Placed = { spec: GallerySpec; x: number; z: number };
function layout(section: Section) {
    const cols = Math.max(...section.rows.map(r => r.cells.length));
    const colW = Array.from({ length: cols }, (_, c) => Math.max(...section.rows.map(r => cellWidth(r.cells[c] ?? null))));
    const rowD = section.rows.map(r => Math.max(...r.cells.map(cellDepth)) + 0.35);
    const totalW = colW.reduce((a, b) => a + b, 0), totalD = rowD.reduce((a, b) => a + b, 0);
    const placed: Placed[] = [];
    const rowLabels: { label: string; z: number }[] = [];
    let z = -totalD / 2;
    section.rows.forEach((row, r) => {
        const cz = z + rowD[r] / 2;
        rowLabels.push({ label: row.label, z: cz });
        let x = -totalW / 2;
        row.cells.forEach((cell, c) => {
            if (cell) placed.push({ spec: cell, x: x + colW[c] / 2, z: cz });
            x += colW[c];
        });
        z += rowD[r];
    });
    return { placed, rowLabels, hw: totalW / 2 + MARGIN, hd: totalD / 2 + MARGIN };
}

function GalleryTable({ section, onPick }: { section: Section; onPick: (s: GallerySpec) => void }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const sceneRef = useRef<TableScene | null>(null);
    const lay = useMemo(() => layout(section), [section]);
    const [labels, setLabels] = useState<{ key: string; x: number; y: number; text: string }[]>([]);
    const pickRef = useRef(onPick);
    useEffect(() => { pickRef.current = onPick; });

    useEffect(() => {
        let alive = true;
        let ro: ResizeObserver | null = null;
        void import('../components/table3d/scene').then(({ createTableScene }) => {
            const canvas = canvasRef.current, box = boxRef.current;
            if (!alive || !canvas || !box) return;
            const scene = createTableScene(canvas);
            sceneRef.current = scene;
            const gifts: SceneGift[] = lay.placed.map(({ spec, x, z }) => ({
                id: spec.id, state: spec.opened ? 'opened' : 'wrapped', ...sceneLook(spec, giftLookAt(spec.look)), k: SIZE_K[spec.wrap.size],
                ...(spec.opened ? { inside: sceneInside(spec.wrap) } : {}), x, y: 0, z, rotY: spec.opened ? 0 : 0.35,
            }));
            const label = () => {
                setLabels([
                    ...lay.placed.map(({ spec, x, z }) => {
                        const p = scene.project(x, 0, z + cellDepth(spec) / 2 - 0.25);
                        return { key: spec.id, x: p.x, y: p.y, text: spec.label };
                    }),
                    ...lay.rowLabels.map(r => {
                        const p = scene.project(-lay.hw + 0.05, 0, r.z);
                        return { key: `row-${r.label}`, x: p.x, y: p.y, text: r.label };
                    }),
                ]);
            };
            scene.setCanHandle(false);
            scene.setFaces(false);
            scene.setHandlers({
                onTap: hit => {
                    const spec = lay.placed.find(p => p.spec.id === hit?.giftId)?.spec;
                    if (spec) pickRef.current(spec);
                },
                onView: label,
            });
            const fit = () => {
                scene.resize(box.clientWidth, box.clientHeight);
                scene.update({ hw: lay.hw, hd: lay.hd, extentX: lay.hw, extentZ: lay.hd, gifts, seats: [], selectedId: null });
                label();
            };
            ro = new ResizeObserver(fit);
            ro.observe(box);
            fit();
            // The pile settles over the first moments: put the labels where it ends up.
            window.setTimeout(label, 600);
        });
        return () => {
            alive = false;
            ro?.disconnect();
            sceneRef.current?.dispose();
            sceneRef.current = null;
        };
    }, [lay]);

    const aspect = lay.hw / lay.hd;
    return (
        <section className="mb-6 scroll-mt-10" data-testid="gallery-table" id={`gallery-${section.title.replace(/\W+/g, '-').toLowerCase()}`}>
            <h2 className="font-bold text-gray-800">{section.title}</h2>
            <p className="text-xs text-gray-500 mb-1">{section.note} Tap a gift to watch it unwrap.</p>
            <div ref={boxRef} className="relative w-full rounded-lg overflow-hidden bg-[#cfe0c3]" style={{ aspectRatio: `${Math.min(2.6, Math.max(0.7, aspect * 0.95)).toFixed(2)}` }}>
                <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
                {labels.map(l => (
                    <span key={l.key} className={`absolute pointer-events-none -translate-x-1/2 whitespace-nowrap rounded bg-white/80 px-1 text-[10px] text-gray-700 ${l.key.startsWith('row-') ? 'translate-x-0 font-bold' : ''}`} style={{ left: l.x, top: l.y }}>
                        {l.text}
                    </span>
                ))}
            </div>
        </section>
    );
}

export function WrapGallery({ onPick }: { onPick: (s: GallerySpec) => void }) {
    const all = useMemo(() => sections(), []);
    return (
        <div className="h-full overflow-y-auto p-4 bg-gray-50" data-testid="wrap-gallery">
            <p className="text-xs text-gray-500 mb-3">
                The manual picker offers {PICK_SHAPES.length} shapes and {WRAP_SIZES.length} sizes; the auto guess adds {AUTO_SHAPES.join(', ')}.
            </p>
            {/* The tables take the mouse wheel (to zoom), so jump between them from here. */}
            <nav className="sticky top-0 z-10 -mx-4 mb-3 flex flex-wrap gap-1 bg-gray-50/95 px-4 py-1">
                {all.map(s => (
                    <button key={s.title} type="button" className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-gray-700 ring-1 ring-gray-300 hover:bg-gray-100"
                        onClick={() => document.getElementById(`gallery-${s.title.replace(/\W+/g, '-').toLowerCase()}`)?.scrollIntoView({ behavior: 'smooth' })}>
                        {s.title}
                    </button>
                ))}
            </nav>
            {all.map(s => <GalleryTable key={s.title} section={s} onPick={onPick} />)}
        </div>
    );
}
