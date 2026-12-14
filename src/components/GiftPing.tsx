import { ArrowRight, ChevronDown, Megaphone } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PITCHES, type Gift, type PitchId } from '../../shared/protocol';
import { displayGiftText } from '../../shared/text';
import { giftEmoji } from './giftLook';

/** Separate from the view controls so it also fits beside a long gift name on a phone. */
export function GiftPing({ gift, sent, send }: { gift: Gift; sent: boolean; send: (pitch: PitchId) => void }) {
    const [open, setOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        const dismiss = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false); };
        const escape = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopImmediatePropagation();
            setOpen(false);
            toggle.current?.focus();
        };
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', escape, true);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', escape, true);
        };
    }, [open]);
    const name = displayGiftText(gift.description);
    return (
        <div className="mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-gray-200 bg-paper p-1.5 pl-3 text-sm shadow-sm">
            <span aria-hidden className="text-xl">{giftEmoji(gift)}</span>
            <div className="min-w-0 flex-1 text-gray-800">
                <div className="text-xs text-gray-600">In your hand</div>
                <div className="truncate font-bold">{name}</div>
            </div>
            {sent ? <span className="px-3 font-bold text-gray-600">Ping sent</span> : (
                <div ref={menu} className="relative flex rounded-full bg-festive-gold font-bold text-on-gold shadow-sm">
                    <button type="button" data-testid="ping-button" title={`Ping ${name} · ${PITCHES[0].line}`}
                        onClick={() => send(PITCHES[0].id)} className="flex h-11 items-center gap-1.5 rounded-l-full pl-4 pr-2 hover:bg-black/5">
                        <Megaphone size={17} aria-hidden /> Ping
                    </button>
                    <button type="button" ref={toggle} aria-label="Choose a pitch" aria-expanded={open}
                        onClick={() => setOpen(v => !v)} className="grid size-11 place-items-center rounded-r-full border-l border-black/15 hover:bg-black/5">
                        <ChevronDown size={18} aria-hidden />
                    </button>
                    {open && (
                        <div role="group" aria-label="Ping with a pitch" className="absolute bottom-full right-0 z-40 mb-2 w-max rounded-xl bg-paper p-1.5 text-gray-800 shadow-xl ring-1 ring-black/10">
                            {PITCHES.map(p => (
                                <button type="button" key={p.id} className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-gray-100"
                                    onClick={() => { setOpen(false); send(p.id); }}>{p.line}</button>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

type Spot = { x: number; y: number; behind: boolean };
export type TagTarget = {
    key: string; at: Spot; color: string; text: string; kind: 'point' | 'ping'; allowArrow: boolean;
};

/** Table coordinates, clipped to the part of the table visible on the page. */
export function TableTags({ targets }: { targets: TagTarget[] }) {
    const layer = useRef<HTMLDivElement>(null);
    const [bounds, setBounds] = useState({ w: 0, top: 0, bottom: 0, controls: 0, feedX: 0, feedY: 0 });
    useLayoutEffect(() => {
        const el = layer.current!;
        const feed = el.parentElement?.querySelector('[data-table-feed]');
        const measure = () => {
            const r = el.getBoundingClientRect();
            const header = document.querySelector('header')?.getBoundingClientRect();
            const top = Math.max(0, (header?.bottom ?? 0) - r.top);
            const bottom = Math.min(r.height, window.innerHeight - r.top);
            const moves = feed?.getBoundingClientRect();
            setBounds({
                w: r.width, top, bottom, controls: r.height - 50,
                feedX: moves ? moves.left - r.left : Infinity, feedY: moves ? moves.top - r.top : Infinity,
            });
        };
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        if (feed) observer.observe(feed);
        window.addEventListener('scroll', measure, true);
        window.addEventListener('resize', measure);
        return () => {
            observer.disconnect();
            window.removeEventListener('scroll', measure, true);
            window.removeEventListener('resize', measure);
        };
    }, []);

    const { w, top, bottom, controls, feedX, feedY } = bounds;
    const h = bottom - top;
    const mid = top + h / 2;
    const occupied: { x: number; y: number }[] = [];
    return (
        <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 z-[27]">
            {w > 0 && h > 0 && targets.map(({ key, at, color, text, kind, allowArrow }) => {
                const arrow = at.behind || at.x <= 0 || at.x >= w || at.y <= top || at.y >= bottom;
                if (arrow ? !allowArrow : kind === 'point') return null;
                // Intersect the ray with the visible table. Projection flips behind the camera.
                const dx = (at.x - w / 2) * (at.behind ? -1 : 1);
                const dy = (at.y - mid) * (at.behind ? -1 : 1);
                const angle = Math.atan2(dy, dx);
                const k = 1 / Math.max(Math.abs(2 * dx / w), Math.abs(2 * dy / h), 1);
                const x = arrow ? w / 2 + dx * k : at.x;
                const y = arrow ? mid + dy * k : at.y + (at.y < top + 72 ? 54 : -54);
                // Leave the bottom controls, the feed on wide tables and earlier pitches clear.
                const last = Math.min(bottom, controls, x + 116 >= feedX ? feedY : Infinity) - 26;
                const first = top + 26;
                const ideal = Math.max(first, Math.min(last, y));
                const row = [0, -52, 52, -104, 104].map(d => ideal + d).find(cy =>
                    cy >= first && cy <= last && occupied.every(p => Math.abs(p.x - x) >= 230 || Math.abs(p.y - cy) >= 50)) ?? ideal;
                occupied.push({ x, y: row });
                // Clamp against the label's own width so even a short name hugs the edge.
                const shift = `clamp(${6 - x}px, -50%, calc(${w - 6 - x}px - 100%))`;
                return (
                    <div key={key} data-testid={arrow ? `${kind}-arrow` : 'ping-tag'}
                        className="absolute flex w-max max-w-[min(14rem,calc(100%-12px))] items-center gap-1.5 rounded-2xl border-[3px] px-2.5 py-1 text-center text-xs font-bold leading-tight shadow-lg [overflow-wrap:anywhere]"
                        style={{ left: x, top: row, transform: `translate(${shift}, -50%)`, background: '#201d26', color: 'white', borderColor: color, flexDirection: dx > 0 ? 'row-reverse' : 'row' }}>
                        {arrow && <ArrowRight aria-hidden className="size-5 shrink-0" strokeWidth={3} style={{ color, transform: `rotate(${angle}rad)` }} />}
                        {text}
                    </div>
                );
            })}
        </div>
    );
}
