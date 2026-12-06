import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import * as sfx from '../audio/sfx';

/**
 * A spark riding the edge of a button's fill as its time runs out (a fuse burning down): put it inside a
 * `relative` button whose `--left` (0 to 1) says how far it's filled. It only shows once it's burning.
 */
export function FuseSpark() {
    return (
        <span
            aria-hidden
            data-testid="fuse-spark"
            className="pointer-events-none absolute top-1/2 w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full bg-[#fff7c2] motion-safe:animate-pulse"
            style={{
                left: 'calc(var(--left, 0) * 100%)',
                opacity: 'min(1, calc(var(--left, 0) * 40))',
                boxShadow: '0 0 6px 3px #ffb02e, 0 0 14px 6px rgba(255, 120, 30, 0.55)',
            }}
        />
    );
}

/** A quick "Got it!" when you do it yourself: `sting` is the words and a key (a new key plays it again). */
export type StingCue = { text: string; key: number };

/** The sting: big words that pop in and away (with a bright little sound), over the middle of the screen. */
export function Sting({ cue, sound = true }: { cue: StingCue | null; sound?: boolean }) {
    const reduced = !!useReducedMotion();
    // The key of the last one that's played out (it's gone once its time's up).
    const [gone, setGone] = useState<number | null>(null);
    const key = cue?.key ?? null;
    useEffect(() => {
        if (key === null) return;
        if (sound) sfx.sting();
        const t = window.setTimeout(() => setGone(key), 950);
        return () => window.clearTimeout(t);
        // Only a new cue plays it (not the sound setting changing).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    const shown = cue && cue.key !== gone ? cue : null;
    if (!shown) return null;
    return (
        <div className="pointer-events-none absolute inset-x-0 top-[30%] z-30 flex justify-center">
            <motion.p
                key={shown.key}
                data-testid="sting"
                className="font-display font-black text-5xl sm:text-6xl text-festive-gold [-webkit-text-stroke:3px_#1f1813] [paint-order:stroke_fill] drop-shadow-[0_6px_0_rgba(31,24,19,0.6)]"
                initial={reduced ? { opacity: 0 } : { scale: 0.2, rotate: -12, opacity: 0 }}
                animate={reduced ? { opacity: [0, 1, 1, 0] } : { scale: [0.2, 1.3, 1, 1.05], rotate: [-12, 4, -2, 0], opacity: [0, 1, 1, 0] }}
                transition={{ duration: 0.9, times: [0, 0.3, 0.75, 1], ease: 'easeOut' }}
            >
                {shown.text}
            </motion.p>
        </div>
    );
}
