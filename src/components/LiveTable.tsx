import { lazy, Suspense, useEffect, useRef, useState } from 'react';

// The film's own game, on the real table (and its three.js) only once the page is up and the table is near the screen.
const OrientationFilm = lazy(() => import('./film/OrientationFilm').then(m => ({ default: m.OrientationFilm })));

/**
 * The front page's live table: a game playing beside the form, silent and round and round (the
 * orientation film's game, without its narrator). Decorative: the words around it say what it is.
 */
export const LiveTable = ({ className = '' }: { className?: string }) => {
    const boxRef = useRef<HTMLDivElement>(null);
    const [go, setGo] = useState(false);

    // Start once it's near the screen (it's below the fold when the window is short), and the page has had its first quiet moment.
    useEffect(() => {
        const el = boxRef.current;
        if (!el) return;
        let idle: number | ReturnType<typeof setTimeout> = 0;
        const io = new IntersectionObserver(([e]) => {
            if (!e.isIntersecting) return;
            io.disconnect();
            const start = () => setGo(true);
            idle = typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 600);
        }, { rootMargin: '200px' });
        io.observe(el);
        return () => {
            io.disconnect();
            if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle as number); else clearTimeout(idle);
        };
    }, []);

    return (
        <div
            ref={boxRef}
            data-testid="live-table-box"
            className={`relative aspect-[4/3] sm:aspect-[16/10] overflow-hidden rounded-3xl border-[3px] border-outline bg-film-room shadow-[6px_6px_0_var(--color-outline-drop)] ${className}`}
        >
            {go && (
                <Suspense fallback={null}>
                    <OrientationFilm ambient />
                </Suspense>
            )}
        </div>
    );
};
