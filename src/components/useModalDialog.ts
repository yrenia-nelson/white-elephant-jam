import { useEffect, useRef } from 'react';

/**
 * A native modal <dialog>, shown while it's mounted: the browser keeps focus inside it, makes the page
 * behind it inert, closes it on Escape or the back gesture, and puts focus back where it was when it
 * closes. Render it only while open, with `onClose` saying it's closed (close it with `close()` or a
 * `<form method="dialog">` button, so focus goes back). With `lightDismiss`, a click outside closes it too:
 * `closedby="any"`, and the same by hand where the browser doesn't know `closedby` yet (Safari).
 */
export function useModalDialog(lightDismiss = true) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (!dialog.open) dialog.showModal();
        // The control to start on (React's autoFocus doesn't write the `autofocus` attribute that
        // showModal() looks for): mark it with data-autofocus.
        dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
        if (!lightDismiss || 'closedBy' in HTMLDialogElement.prototype) return;
        // A press and a release both outside the dialog's box (not a text selection that ends there).
        const outside = (e: PointerEvent) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let pressedOutside = false;
        const down = (e: PointerEvent) => { pressedOutside = outside(e); };
        const up = (e: PointerEvent) => { if (pressedOutside && outside(e)) dialog.close(); };
        dialog.addEventListener('pointerdown', down);
        dialog.addEventListener('pointerup', up);
        return () => {
            dialog.removeEventListener('pointerdown', down);
            dialog.removeEventListener('pointerup', up);
        };
    }, [lightDismiss]);
    return ref;
}

/** Spread onto a <dialog> for click-outside-to-close (React doesn't know the attribute yet). */
export const closedByAny = { closedby: 'any' } as object;
