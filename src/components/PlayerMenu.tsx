import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export type PlayerMenuItem = {
    label: string;
    onSelect: () => void;
    testId?: string;
    /** Destructive (e.g. removing someone): shown in red. */
    danger?: boolean;
};

/**
 * One "⋯" button per player row, holding that row's actions (co-host, personal link, remove, mark
 * away), so rows stay readable instead of each carrying a strip of buttons. The menu floats above
 * the page, so a scrolling list can't clip it, and opens upward when there's no room below.
 */
export const PlayerMenu = ({ name, items, disabled = false }: { name: string; items: PlayerMenuItem[]; disabled?: boolean }) => {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    // Where the menu floats: in the page, or inside a modal dialog it sits in (the phone drawer),
    // since everything outside an open modal is inert.
    const [host, setHost] = useState<HTMLElement | null>(null);

    // Keep the floating menu attached to its button while it's open, whatever moves (the page scrolling,
    // rows re-laying out as players join). It closes only if its button leaves the screen.
    useLayoutEffect(() => {
        if (!open) return;
        setHost(buttonRef.current?.closest('dialog') ?? document.body);
        let raf = 0;
        const place = () => {
            const el = buttonRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            if (r.bottom < 0 || r.top > window.innerHeight) {
                setOpen(false);
                return;
            }
            const right = Math.max(8, window.innerWidth - r.right);
            const below = window.innerHeight - r.bottom >= 44 * items.length + 24;
            const next = below ? { top: Math.round(r.bottom + 4), right: Math.round(right) } : { bottom: Math.round(window.innerHeight - r.top + 4), right: Math.round(right) };
            setPos(prev => (prev && prev.top === next.top && prev.bottom === next.bottom && prev.right === next.right ? prev : next));
            raf = requestAnimationFrame(place);
        };
        place();
        return () => cancelAnimationFrame(raf);
    }, [open, items.length]);

    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        const onPointer = (e: PointerEvent) => {
            const t = e.target as Node;
            if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) close();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
                // Used here: a drawer the menu sits in stays open.
                e.preventDefault();
                close();
                buttonRef.current?.focus();
            }
        };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    // Keyboard users land on the first item once the menu is shown.
    const menuShown = open && !!pos;
    useEffect(() => {
        if (menuShown) menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    }, [menuShown]);

    if (items.length === 0) return null;
    return (
        <>
            <button
                ref={buttonRef}
                type="button"
                data-testid="player-menu"
                aria-label={`Options for ${name}`}
                aria-haspopup="menu"
                aria-expanded={open}
                disabled={disabled}
                onClick={() => setOpen(v => !v)}
                className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:opacity-40 ${open ? "bg-gray-100 text-gray-800" : ""}`}
            >
                <MoreHorizontal className="w-5 h-5" aria-hidden />
            </button>
            {open && pos && host && createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    aria-label={`Options for ${name}`}
                    className="fixed z-[100] min-w-[12rem] rounded-xl border border-gray-200 bg-paper py-1 shadow-xl"
                    style={pos}
                    onKeyDown={e => {
                        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                        e.preventDefault();
                        const all = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
                        const at = all.indexOf(document.activeElement as HTMLButtonElement);
                        all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
                    }}
                >
                    {items.map(item => (
                        <button
                            key={item.label}
                            type="button"
                            role="menuitem"
                            data-testid={item.testId}
                            onClick={() => {
                                setOpen(false);
                                // Focus back on ⋯ first: a dialog the item opens (a personal link, a new name) returns it there.
                                buttonRef.current?.focus({ preventScroll: true });
                                item.onSelect();
                            }}
                            className={`block w-full text-left px-3 py-2 text-base font-semibold hover:bg-gray-50 focus:bg-gray-50 ${item.danger ? "text-festive-red" : "text-gray-700"}`}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>,
                host,
            )}
        </>
    );
};
