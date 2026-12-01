import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { INFO_PATHS } from './InfoPages';

// The film (and its 3D table) only loads when someone asks to watch it.
const OrientationFilm = lazy(() => import('./film/OrientationFilm').then(m => ({ default: m.OrientationFilm })));

/** "What is it?": the film's quick look at a whole game, about 30 seconds, before the full walkthrough. */
const TEASER_CHAPTER = 1;

/**
 * A button that opens the orientation film in a dialog, playing straight away from its quick look at a
 * whole game (the click that opens it lets the browser play its sound). Closing it stops the film.
 */
export const WatchFilmButton = ({ className, testId, children }: { className?: string; testId?: string; children: ReactNode }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        const dialog = ref.current;
        if (!open || !dialog) return;
        dialog.showModal();
        // Where the browser can't close it with a click outside (no `closedby`), do that here: a press
        // and a release both outside the dialog's box.
        if ('closedBy' in HTMLDialogElement.prototype) return;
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
    }, [open]);

    return (
        <>
            <button type="button" data-testid={testId} className={className} onClick={() => setOpen(true)}>
                {children}
            </button>
            {open && (
                <dialog
                    ref={ref}
                    {...({ closedby: 'any' } as object)}
                    aria-labelledby={titleId}
                    data-testid="film-dialog"
                    // Closing (the X, Esc, the back gesture, a click outside) unmounts the film, which stops its sound.
                    onClose={() => setOpen(false)}
                    className="m-auto w-[min(94vw,56rem)] max-h-[94dvh] overflow-y-auto overscroll-contain rounded-3xl border-2 border-outline bg-paper p-4 sm:p-6 text-left text-gray-900 shadow-2xl backdrop:bg-black/60 backdrop:overflow-hidden backdrop:overscroll-contain"
                >
                    <div className="flex items-start justify-between gap-3 mb-3">
                        <h1 id={titleId} className="text-xl sm:text-2xl font-extrabold text-festive-red-dark">How White Elephant Jam works</h1>
                        <form method="dialog">
                            <button type="submit" aria-label="Close" data-testid="film-dialog-close" className="rounded-full p-2 text-gray-600 hover:bg-black/5" autoFocus>
                                <X className="w-5 h-5" aria-hidden />
                            </button>
                        </form>
                    </div>
                    <Suspense fallback={<p className="py-24 text-center text-sm text-gray-500">Loading the film…</p>}>
                        <OrientationFilm autoplay startChapter={TEASER_CHAPTER} />
                    </Suspense>
                    <p className="mt-3 text-xs text-gray-500">
                        It starts with a quick look at a whole game; the rest walks through each step. The{' '}
                        <a href={INFO_PATHS.howToPlay} className="font-bold text-festive-red underline underline-offset-2">How to Play</a> page has the written rules too.
                    </p>
                </dialog>
            )}
        </>
    );
};
