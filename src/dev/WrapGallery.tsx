import { useEffect, useMemo, useRef, useState } from 'react';
import type { SceneGift, TableScene } from '../components/table3d/scene';
import { SIZE_K } from '../components/table3d/layout';
import { sceneInside, sceneLook } from '../components/table3d/sceneGift';
import { PAPER_COUNT, SACKS, SACK_CLOSURES, SACK_MARKS, giftLookAt, type GiftLook } from '../components/giftLook';
import {
    AUTO_SHAPES, PICK_SHAPES, asIouCard, autoWrap, shapeWord, SACK_SIZES, WRAP_SHAPES, WRAP_SIZES, guessInside, guessWrap, shapeLabel, sizeLabel, wrapHintFrom,
    type VisibleWrap, type WrapShape, type WrapSize,
} from '../../shared/wrap';
import { RIBBON_TIES, dimsOf, type RibbonTie } from '../../shared/wrapDims';

/**
 * The dev room's gallery of wrappings: tables of every size and shape, wrapped and opened, every
 * paper and paper sack, the shapes only our guess makes, what can be inside, and how each gift is
 * stretched a little. Each table is the game's own 3D table. Tap a gift to inspect it up close or watch it unwrap.
 */
export type GallerySpec = {
    id: string; wrap: VisibleWrap; look: number; opened: boolean; label: string;
    /** A sack's color, closure and mark chosen on their own (otherwise they come with the look). */
    sack?: Partial<GiftLook['sack']>;
    /** How the ribbon's tied, chosen (otherwise it comes from the ID, as in a game). */
    tie?: RibbonTie;
};
const lookOf = (spec: GallerySpec): GiftLook => {
    const look = giftLookAt(spec.look);
    return spec.sack ? { ...look, sack: { ...look.sack, ...spec.sack } } : look;
};

type Section = { title: string; note: string; rows: { label: string; cells: (GallerySpec | null)[] }[] };

const W = (size: WrapSize, shape: WrapShape, extra: Partial<VisibleWrap> = {}): VisibleWrap => ({ size, shape, ...extra });
const can = (size: WrapSize, shape: WrapShape) => (shape !== 'sack' || (SACK_SIZES as readonly string[]).includes(size)) && (shape !== 'card' || size === 'pocket');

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
    const kayakIou = asIouCard({ size: kayak.size ?? 'huge', shape: kayak.shape ?? 'longbox', weight: kayak.weight ?? 'heavy' });
    const mixer = wrapHintFrom({ dimsIn: [14, 9, 17], weightLb: 22 });
    const inside: GallerySpec[] = [
        { id: 'in-kayak', wrap: kayakIou, look: 3, opened: false, label: 'Link: kayak (IOU card)' },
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
    // Awkward gifts: from a shop link (its numbers are the thing laid out, not how it's wrapped) and from a name.
    const viaLink = (label: string, title: string, dimsIn: number[], weightLb?: number) => ({ label, w: autoWrap(label, wrapHintFrom({ dimsIn, weightLb }, title)) });
    const shapey = [
        viaLink('Link: poster 22 x 34 in', 'Trends International Attack on Titan - Key Art Wall Poster', [22.375, 34]),
        viaLink('Link: 2 x 3 ft flag', 'Welcome to My Crib Flag, 2x3 Feet Tapestry Funny Poster', [36, 24]),
        viaLink('Link: inflatable', 'Giant Inflatable Flamingo Pool Float', [72, 60, 40], 3.1),
        ...['vintage world map', 'mini poster', 'fleece throw blanket', 'weighted blanket', 'giant teddy bear', 'bean bag chair', 'pool noodle', 'cornhole set',
            'ugly christmas sweater', 'cutting board', 'cast iron skillet', 'wine glasses', 'jar of pickles', 'moving box gag', 'popcorn maker', 'framed print']
            .map(d => ({ label: `“${d}”`, w: autoWrap(d) })),
    ].map(({ label, w }, i): GallerySpec => ({ id: `shapey-${i}`, wrap: W(w.size, w.shape, w.inside ? { inside: w.inside } : {}), look: 40 + i, opened: false, label }));
    return [
        { title: 'Every size and shape, wrapped', note: 'Rows: shapes (the last five only our guess makes). Columns: pocket, shoebox, big, huge. A paper sack only comes pocket or shoebox.', rows: grid(false) },
        { title: 'Every size and shape, opened', note: 'With nothing else inside, the inside follows the outside: lids off, the paper torn away.', rows: grid(true) },
        {
            title: 'Papers, ribbons and paper sacks', note: 'Wrapped boxes in each paper; ribbons tied four ways (each gift gets one from its ID, crossed most often); sacks in bright colors (now and then plain kraft or white), with a staple, tape or clothespin and a sticker, stamp or doodle.',
            rows: [
                { label: 'Papers', cells: papers.map(i => ({ id: `paper-${i}`, wrap: W('shoebox', 'box'), look: i, opened: false, label: `#${i}` })) },
                ...RIBBON_TIES.map(tie => ({
                    label: TIE_LABELS[tie],
                    cells: (['box', 'flat', 'longbox', 'tallbox', 'round', 'tube', 'poster', 'lumpy'] as const).map((sh, i): GallerySpec => ({ id: `tie-${tie}-${sh}`, wrap: W('shoebox', sh), look: i + RIBBON_TIES.indexOf(tie) * 3, opened: false, label: shapeLabel(sh), tie })),
                })),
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
            title: 'Awkward gifts', note: 'Things that come rolled, folded or deflated, giant things and ordinary ones, as Auto wraps them from a shop link or a name.',
            rows: [
                { label: 'Wrapped', cells: shapey.slice(0, 10) },
                { label: 'Opened', cells: shapey.slice(0, 10).map(s => ({ ...s, id: `${s.id}-open`, opened: true })) },
                { label: 'More, wrapped', cells: shapey.slice(10) },
                { label: 'More, opened', cells: shapey.slice(10).map(s => ({ ...s, id: `${s.id}-open`, opened: true })) },
            ],
        },
        {
            title: 'Auto shapes and proportions', note: 'Our guess from a name (the AI learns the same words). Below: one shoebox, eight gifts: each is stretched a little by its ID.',
            rows: [
                { label: 'From the name', cells: ai },
                { label: 'Same wrap, own stretch', cells: Array.from({ length: 8 }, (_, i) => ({ id: `jitter-${i * 7919}`, wrap: W('shoebox', 'box'), look: 1, opened: false, label: `id ${i}` })) },
                { label: 'Proportions', cells: (['box', 'flat', 'longbox', 'tallbox', 'round', 'tube', 'poster'] as const).map((sh, i) => ({ id: `prop-${sh}`, wrap: W('big', sh), look: 30 + i, opened: false, label: shapeLabel(sh) })) },
            ],
        },
    ];
}

const TIE_LABELS: Record<RibbonTie, string> = { cross: 'Ribbon: crossed', band: 'Ribbon: once round', bow: 'Stick-on bow', curl: 'Curling ribbon' };
const GAP = 0.45, MARGIN = 0.8;
/** How much room a cell needs (its size and shape, wrapped or opened). */
const cellWidth = (s: GallerySpec | null) => {
    if (!s) return 1;
    const d = dimsOf(s.wrap.shape), k = SIZE_K[s.wrap.size];
    return Math.max(d.w, d.d) * k * 1.08 * (s.opened ? 1.6 : 1) + GAP;
};
/** Depth on the table (what it stands on, flaps and all). */
const cellDepth = (s: GallerySpec | null) => {
    if (!s) return 1;
    const d = dimsOf(s.wrap.shape), k = SIZE_K[s.wrap.size];
    return Math.max(d.d * k * (s.opened ? 1.7 : 1.1), 0.9);
};
/**
 * Room behind it for its height: seen from above at an angle (55 degrees), a gift covers the table behind
 * it for about 0.7 of how tall it stands (its bow or curls, or what floats over an opened one, included).
 * All of it goes behind: split either side, a tall gift stood on the labels of the row behind it.
 */
const cellBehind = (s: GallerySpec | null) => {
    if (!s) return 0;
    const d = dimsOf(s.wrap.shape), k = SIZE_K[s.wrap.size];
    return (d.bodyH * k + (s.opened ? 0.75 : 0.35 * k + 0.1)) * 0.7;
};
/** Room in front of a row for its labels. */
const LABEL_ROOM = 0.5;

type Placed = { spec: GallerySpec; x: number; z: number };
function layout(section: Section) {
    const cols = Math.max(...section.rows.map(r => r.cells.length));
    const colW = Array.from({ length: cols }, (_, c) => Math.max(...section.rows.map(r => cellWidth(r.cells[c] ?? null))));
    // Each row, back to front: room for its gifts' height, the gifts, their labels.
    const rowBehind = section.rows.map(r => Math.max(...r.cells.map(cellBehind)));
    const rowFoot = section.rows.map(r => Math.max(...r.cells.map(cellDepth)));
    const rowD = section.rows.map((_, r) => rowBehind[r] + rowFoot[r] + LABEL_ROOM);
    const totalW = colW.reduce((a, b) => a + b, 0), totalD = rowD.reduce((a, b) => a + b, 0);
    const placed: Placed[] = [];
    const rowLabels: { label: string; z: number }[] = [];
    let z = -totalD / 2;
    section.rows.forEach((row, r) => {
        const cz = z + rowBehind[r] + rowFoot[r] / 2;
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

/** A canvas key for each layout a gallery table is built from (it's built again when that changes). */
const canvasKeys = new WeakMap<object, number>();
let canvasSeq = 0;
const canvasKey = (lay: object) => {
    let k = canvasKeys.get(lay);
    if (k === undefined) canvasKeys.set(lay, (k = ++canvasSeq));
    return k;
};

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
                id: spec.id, state: spec.opened ? 'opened' : 'wrapped', ...sceneLook(spec, lookOf(spec)), ...(spec.tie ? { tie: spec.tie } : {}), k: SIZE_K[spec.wrap.size],
                ...(spec.opened ? { inside: sceneInside(spec.wrap) } : {}), x, y: 0, z, rotY: spec.opened ? 0 : 0.35,
            }));
            const label = () => {
                setLabels([
                    ...lay.placed.map(({ spec, x, z }) => {
                        // Just in front of it (the label hangs down from here, into the row's own room).
                        const p = scene.project(x, 0, z + cellDepth(spec) / 2 + 0.05);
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
            <p className="text-xs text-gray-500 mb-1">{section.note}</p>
            <div ref={boxRef} className="relative w-full rounded-lg overflow-hidden bg-film-room" style={{ aspectRatio: `${Math.min(2.6, Math.max(0.7, aspect * 0.95)).toFixed(2)}` }}>
                {/* A fresh canvas each time it's built again: a table gives its WebGL context back when it goes, and that canvas can't have another. */}
                <canvas key={canvasKey(lay)} ref={canvasRef} className="absolute inset-0 w-full h-full" />
                {labels.map(l => (
                    <span key={l.key} className={`absolute pointer-events-none -translate-x-1/2 whitespace-nowrap rounded bg-paper/85 px-1 text-[10px] text-gray-700 ${l.key.startsWith('row-') ? 'translate-x-0 font-bold' : ''}`} style={{ left: l.x, top: l.y }}>
                        {l.text}
                    </span>
                ))}
            </div>
        </section>
    );
}

type Filters = {
    sizes: WrapSize[]; shapes: WrapShape[]; state: 'wrapped' | 'opened' | 'both';
    paper: number; sackColor: number | 'auto'; closure: GiftLook['sack']['closure'] | 'auto'; mark: GiftLook['sack']['mark'] | 'auto';
    nested: boolean; inside: WrapShape | ''; insideSize: WrapSize;
};
const FILTERS: Filters = {
    sizes: [...WRAP_SIZES], shapes: ['box', 'sack', 'longbox', 'tallbox', 'round', 'poster'], state: 'both',
    paper: 0, sackColor: 'auto', closure: 'auto', mark: 'auto', nested: false, inside: '', insideSize: 'pocket',
};

/** The browse table: the sizes and shapes picked, wrapped and/or opened, with the paper, sack and inside picked. */
function browseSection(f: Filters): Section {
    const states = f.state === 'both' ? [false, true] : [f.state === 'opened'];
    const sack = {
        ...(f.sackColor === 'auto' ? {} : { bg: SACKS[f.sackColor].bg, accent: SACKS[f.sackColor].accent }),
        ...(f.closure === 'auto' ? {} : { closure: f.closure }), ...(f.mark === 'auto' ? {} : { mark: f.mark }),
    };
    const extra: Partial<VisibleWrap> = { ...(f.nested ? { nested: true } : {}) };
    const sizes = WRAP_SIZES.filter(z => f.sizes.includes(z)), shapes = WRAP_SHAPES.filter(x => f.shapes.includes(x));
    return {
        title: 'Browse', note: 'The sizes and shapes picked above.',
        rows: shapes.map(shape => ({
            label: shapeLabel(shape),
            cells: sizes.flatMap(size => states.map(opened => {
                if (!can(size, shape)) return null;
                const inside = f.inside ? { inside: { size: WRAP_SIZES.indexOf(f.insideSize) > WRAP_SIZES.indexOf(size) ? size : f.insideSize, shape: f.inside } } : {};
                const nested = f.nested && size !== 'pocket' ? extra : {};
                return { id: `browse-${shape}-${size}-${opened ? 'o' : 'w'}`, wrap: W(size, shape, { ...inside, ...nested }), look: f.paper, sack, opened, label: opened ? 'opened' : sizeLabel(size) };
            })),
        })),
    };
}

const chip = (on: boolean) => `rounded px-2 py-0.5 text-xs font-semibold ring-1 ${on ? 'bg-festive-green text-white ring-festive-green' : 'bg-paper text-gray-700 ring-gray-300 hover:bg-gray-100'}`;

function Browse({ onPick }: { onPick: (s: GallerySpec) => void }) {
    const [f, setF] = useState<Filters>(() => {
        try { return { ...FILTERS, ...JSON.parse(localStorage.getItem('white_elephant_gallery') ?? '{}') }; } catch { return FILTERS; }
    });
    useEffect(() => { try { localStorage.setItem('white_elephant_gallery', JSON.stringify(f)); } catch { /* fine */ } }, [f]);
    const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
    const section = useMemo(() => browseSection(f), [f]);
    const sel = 'rounded border border-gray-300 bg-paper px-1 py-0.5 text-xs';
    return (
        <div className="mb-6 rounded-lg bg-paper p-3 ring-1 ring-gray-200" data-testid="gallery-browse">
            <div className="flex flex-wrap items-center gap-1 mb-1.5">
                <span className="w-14 text-xs font-bold text-gray-600">Size</span>
                {WRAP_SIZES.map(z => <button key={z} type="button" className={chip(f.sizes.includes(z))} onClick={() => setF(p => ({ ...p, sizes: toggle(p.sizes, z) }))}>{sizeLabel(z)}</button>)}
            </div>
            <div className="flex flex-wrap items-center gap-1 mb-1.5">
                <span className="w-14 text-xs font-bold text-gray-600">Shape</span>
                {WRAP_SHAPES.map(x => (
                    <button key={x} type="button" data-testid={`browse-shape-${x}`} className={chip(f.shapes.includes(x))} onClick={() => setF(p => ({ ...p, shapes: toggle(p.shapes, x) }))}>
                        {shapeLabel(x)}{(AUTO_SHAPES as readonly string[]).includes(x) ? ' · auto' : ''}
                    </button>
                ))}
                <button type="button" className="text-xs underline text-gray-500" onClick={() => setF(p => ({ ...p, shapes: [...WRAP_SHAPES] }))}>all</button>
                <button type="button" className="text-xs underline text-gray-500" onClick={() => setF(p => ({ ...p, shapes: [...AUTO_SHAPES] }))}>auto only</button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-700">
                <span className="flex gap-1">
                    {(['wrapped', 'opened', 'both'] as const).map(v => <button key={v} type="button" className={chip(f.state === v)} onClick={() => setF(p => ({ ...p, state: v }))}>{v}</button>)}
                </span>
                <label>Paper <input type="range" min={0} max={PAPER_COUNT * 6 - 1} value={f.paper} onChange={e => setF(p => ({ ...p, paper: Number(e.target.value) }))} /> #{f.paper}</label>
                <label>Sack <select className={sel} value={f.sackColor} onChange={e => setF(p => ({ ...p, sackColor: e.target.value === 'auto' ? 'auto' : Number(e.target.value) }))}>
                    <option value="auto">with the paper</option>
                    {SACKS.map((c, i) => <option key={i} value={i} style={{ background: c.bg }}>color {i}</option>)}
                </select></label>
                <label>Closure <select className={sel} value={f.closure} onChange={e => setF(p => ({ ...p, closure: e.target.value as Filters['closure'] }))}>
                    <option value="auto">with the paper</option>{SACK_CLOSURES.map(c => <option key={c} value={c}>{c}</option>)}
                </select></label>
                <label>Mark <select className={sel} value={f.mark} onChange={e => setF(p => ({ ...p, mark: e.target.value as Filters['mark'] }))}>
                    <option value="auto">with the paper</option>{SACK_MARKS.map(c => <option key={c} value={c}>{c}</option>)}
                </select></label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={f.nested} onChange={e => setF(p => ({ ...p, nested: e.target.checked }))} /> Box in a box</label>
                <label>Inside <select className={sel} value={f.inside} onChange={e => setF(p => ({ ...p, inside: e.target.value as Filters['inside'] }))}>
                    <option value="">same as outside</option>{WRAP_SHAPES.map(x => <option key={x} value={x}>{shapeLabel(x)}</option>)}
                </select>
                {f.inside && <select className={sel} value={f.insideSize} onChange={e => setF(p => ({ ...p, insideSize: e.target.value as WrapSize }))}>
                    {WRAP_SIZES.map(z => <option key={z} value={z}>{sizeLabel(z)}</option>)}
                </select>}</label>
                <button type="button" className="underline text-gray-500" onClick={() => setF(FILTERS)}>reset</button>
            </div>
            {section.rows.length && section.rows[0].cells.length
                ? <div className="mt-2"><GalleryTable section={section} onPick={onPick} /></div>
                : <p className="mt-2 text-xs text-gray-500">Pick at least one size and one shape.</p>}
        </div>
    );
}

/** One gift up close, wrapped and opened: drag to turn the table, scroll or pinch to zoom. */
function Inspect({ spec, onClose, onUnwrap }: { spec: GallerySpec; onClose: () => void; onUnwrap: (s: GallerySpec) => void }) {
    const section = useMemo<Section>(() => ({
        title: `Inspect: ${spec.label}`, note: `${sizeLabel(spec.wrap.size)} ${shapeWord(spec.wrap.shape)}${spec.wrap.nested ? ', box in a box' : ''}${spec.wrap.inside ? `, ${sizeLabel(spec.wrap.inside.size).toLowerCase()} ${shapeWord(spec.wrap.inside.shape)} inside` : ''}. Drag to turn, scroll to zoom.`,
        rows: [{ label: '', cells: [{ ...spec, id: `${spec.id}-iw`, opened: false, label: 'Wrapped' }, { ...spec, id: `${spec.id}-io`, opened: true, label: 'Opened' }] }],
    }), [spec]);
    return (
        <div className="mb-6 rounded-lg bg-paper p-3 ring-2 ring-amber-400" data-testid="gallery-inspect">
            <div className="flex gap-2 mb-1">
                <button type="button" className={chip(false)} onClick={() => onUnwrap(spec)}>▶ Watch it unwrap</button>
                <button type="button" className={chip(false)} onClick={onClose}>Close</button>
            </div>
            <GalleryTable key={spec.id} section={section} onPick={() => undefined} />
        </div>
    );
}

export function WrapGallery({ onPick }: { onPick: (s: GallerySpec) => void }) {
    const all = useMemo(() => sections(), []);
    const [inspect, setInspect] = useState<GallerySpec | null>(null);
    const [tap, setTap] = useState<'inspect' | 'unwrap'>('inspect');
    const pick = (s: GallerySpec) => {
        if (tap === 'unwrap') { onPick(s); return; }
        setInspect(s);
        document.getElementById('gallery-top')?.scrollIntoView({ behavior: 'smooth' });
    };
    return (
        <div className="h-full overflow-y-auto p-4 bg-gray-50" data-testid="wrap-gallery">
            <div id="gallery-top" className="flex flex-wrap items-center gap-2 mb-3 text-xs text-gray-500">
                <span>The manual picker offers {PICK_SHAPES.length} shapes and {WRAP_SIZES.length} sizes; the auto guess adds {AUTO_SHAPES.join(', ')}. Drag a table to turn it, scroll to zoom.</span>
                <span className="flex items-center gap-1">Tap a gift to
                    <button type="button" data-testid="gallery-tap-inspect" className={chip(tap === 'inspect')} onClick={() => setTap('inspect')}>inspect it</button>
                    <button type="button" data-testid="gallery-tap-unwrap" className={chip(tap === 'unwrap')} onClick={() => setTap('unwrap')}>watch it unwrap</button>
                </span>
            </div>
            {inspect && <Inspect spec={inspect} onClose={() => setInspect(null)} onUnwrap={onPick} />}
            {/* The tables take the mouse wheel (to zoom), so jump between them from here. */}
            <nav className="sticky top-0 z-10 -mx-4 mb-3 flex flex-nowrap sm:flex-wrap overflow-x-auto gap-1 [&>button]:shrink-0 bg-gray-50/95 px-4 py-1">
                <button type="button" className={chip(false)} onClick={() => document.getElementById('gallery-top')?.scrollIntoView({ behavior: 'smooth' })}>Browse</button>
                {all.map(s => (
                    <button key={s.title} type="button" className={chip(false)}
                        onClick={() => document.getElementById(`gallery-${s.title.replace(/\W+/g, '-').toLowerCase()}`)?.scrollIntoView({ behavior: 'smooth' })}>
                        {s.title}
                    </button>
                ))}
            </nav>
            <Browse onPick={pick} />
            {all.map(s => <GalleryTable key={s.title} section={s} onPick={pick} />)}
        </div>
    );
}
