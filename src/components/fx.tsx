import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { GameEvent } from '../../shared/protocol';

const CONFETTI_COLORS = ['#d42426', '#f8b229', '#165b33', '#ffffff', '#ff7aa2', '#5ec8ff'];

/** Deterministic pseudo-random in [0, 1) so renders stay pure. */
function rand(seed: number): number {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
}

type BurstProps = {
    /** Change this to fire a new burst. */
    burstKey: string | number;
    count?: number;
    /** Spread in px. */
    spread?: number;
};

/** Confetti that pops out of its (relative-positioned) parent. Purely decorative. */
export const ConfettiBurst = ({ burstKey, count = 28, spread = 180 }: BurstProps) => {
    const reduced = useReducedMotion();
    const seed = useMemo(() => String(burstKey).split('').reduce((a, c) => a + c.charCodeAt(0), 0), [burstKey]);
    if (reduced) return null;
    return (
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-visible z-20">
            {Array.from({ length: count }, (_, i) => {
                const angle = rand(seed + i) * Math.PI * 2;
                const dist = spread * (0.45 + rand(seed + i * 7) * 0.55);
                const size = 5 + rand(seed + i * 3) * 6;
                return (
                    <motion.span
                        key={`${burstKey}-${i}`}
                        className="absolute left-1/2 top-1/2 rounded-sm"
                        style={{
                            width: size,
                            height: size * (rand(seed + i * 5) > 0.5 ? 1 : 0.45),
                            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                        }}
                        initial={{ x: 0, y: 0, opacity: 1, scale: 0.4, rotate: 0 }}
                        animate={{
                            x: Math.cos(angle) * dist,
                            y: Math.sin(angle) * dist + 60,
                            opacity: 0,
                            scale: 1,
                            rotate: rand(seed + i * 11) * 720 - 360,
                        }}
                        transition={{ duration: 1.1 + rand(seed + i * 13) * 0.6, ease: [0.2, 0.7, 0.3, 1] }}
                    />
                );
            })}
        </div>
    );
};

/** Full-screen confetti rain (end of game). */
export const ConfettiRain = ({ count = 90 }: { count?: number }) => {
    const reduced = useReducedMotion();
    if (reduced) return null;
    return (
        <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden z-0">
            {Array.from({ length: count }, (_, i) => {
                const size = 6 + rand(i * 3) * 8;
                return (
                    <motion.span
                        key={i}
                        className="absolute top-0 rounded-sm"
                        style={{
                            left: `${rand(i) * 100}%`,
                            width: size,
                            height: size * 0.5,
                            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                        }}
                        initial={{ y: -40, rotate: 0, opacity: 1 }}
                        animate={{ y: '105vh', rotate: rand(i * 5) * 900, x: (rand(i * 7) - 0.5) * 160 }}
                        transition={{
                            duration: 3.5 + rand(i * 11) * 3,
                            delay: rand(i * 13) * 2.5,
                            repeat: 2,
                            ease: 'linear',
                        }}
                    />
                );
            })}
        </div>
    );
};

// Unwraps get their own big reveal, so they're not announced here too.
const TICKER_TYPES = new Set<GameEvent['type']>(['STARTED', 'FORCE_STARTED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL', 'DEMO_STARTED']);

const tickerStyle = (type: GameEvent['type']) =>
    type === 'STOLEN' || type === 'SWAPPED'
        ? 'bg-festive-red text-white'
        : type === 'UNWRAPPED'
            ? 'bg-festive-gold text-festive-red-dark'
            : 'bg-festive-green text-white';

/** A short-lived toast announcing the latest big moment ("Bob stole from Alice."). */
export const EventTicker = ({ events }: { events: GameEvent[] }) => {
    const latest = [...events].reverse().find(e => TICKER_TYPES.has(e.type));
    const [shownId, setShownId] = useState<string | null>(null);
    const [hiddenId, setHiddenId] = useState<string | null>(latest?.id ?? null);

    // Don't replay whatever was latest when the board first mounted.
    if (latest && latest.id !== shownId && latest.id !== hiddenId) {
        setShownId(latest.id);
    }

    useEffect(() => {
        if (!shownId) return;
        const t = window.setTimeout(() => setHiddenId(shownId), 2600);
        return () => window.clearTimeout(t);
    }, [shownId]);

    const visible = latest && shownId === latest.id && hiddenId !== latest.id ? latest : null;

    return (
        // Bottom of the screen (above the phone Activity button), so it never covers the turn, the countdown or a vote.
        <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-24 lg:bottom-8 z-[60] flex justify-center px-4">
            <AnimatePresence>
                {visible && (
                    <motion.div
                        key={visible.id}
                        initial={{ opacity: 0, y: 24, scale: 0.8, rotate: -2 }}
                        animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                        exit={{ opacity: 0, y: 16, scale: 0.9 }}
                        transition={{ type: 'spring', stiffness: 380, damping: 22 }}
                        className={`rounded-2xl px-5 py-2.5 font-display font-black text-base md:text-lg shadow-2xl ${tickerStyle(visible.type)}`}
                    >
                        {visible.message}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};

/*
 * One tile of the party pattern: soft diagonal candy stripes with a gift box, a bow, a candy
 * cane and a snowflake on top. Our own motifs, drawn as plain shapes. The tile repeats with no
 * seams: each stripe is a line x + y = c, so a shift of one tile lands on another stripe.
 */
const PATTERN_TILE = 240;
const patternSvg = (() => {
    const T = PATTERN_TILE;
    const step = T / 6;
    const stripes = Array.from({ length: 13 }, (_, i) => {
        const c = i * step;
        return `<path d="M${c + 40} -40 L-40 ${c + 40}" stroke="${i % 2 ? '#165b33' : '#d42426'}" stroke-opacity="0.035" stroke-width="${step / 2}"/>`;
    }).join('');
    const gift = `<g transform="translate(60 62) rotate(-10)">
        <rect x="-20" y="-16" width="40" height="34" rx="5" fill="#d42426"/>
        <rect x="-23" y="-22" width="46" height="10" rx="3" fill="#b81d20"/>
        <rect x="-4" y="-22" width="8" height="40" fill="#f8b229"/>
        <path d="M0 -22 C-12 -36 -22 -26 -10 -22 Z M0 -22 C12 -36 22 -26 10 -22 Z" fill="#f8b229"/>
    </g>`;
    const bow = `<g transform="translate(182 72) rotate(12)" fill="#165b33">
        <path d="M0 0 C-10 -18 -30 -18 -26 -2 C-24 8 -10 6 0 0 Z"/>
        <path d="M0 0 C10 -18 30 -18 26 -2 C24 8 10 6 0 0 Z"/>
        <path d="M-3 2 L-12 22 L-6 20 L-3 26 Z M3 2 L12 22 L6 20 L3 26 Z"/>
        <circle r="5"/>
    </g>`;
    const cane = `<g transform="translate(70 182) rotate(20)" fill="none" stroke-linecap="round">
        <path d="M0 24 L0 -10 A10 10 0 0 1 20 -10" stroke="#f8b229" stroke-width="9"/>
        <path d="M0 24 L0 -10 A10 10 0 0 1 20 -10" stroke="#d42426" stroke-width="9" stroke-dasharray="6 6"/>
    </g>`;
    const arm = `<path d="M0 0 L0 -20 M0 -12 L-6 -18 M0 -12 L6 -18"/>`;
    const flake = `<g transform="translate(184 184)" stroke="#2f7fbf" stroke-width="3.5" stroke-linecap="round" fill="none">
        ${[0, 60, 120, 180, 240, 300].map(a => `<g transform="rotate(${a})">${arm}</g>`).join('')}
    </g>`;
    const dots = `<g fill="#f8b229"><circle cx="122" cy="122" r="4"/><circle cx="8" cy="122" r="3"/><circle cx="122" cy="8" r="3"/></g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${T}" height="${T}" viewBox="0 0 ${T} ${T}">${stripes}<g opacity="0.11">${gift}${bow}${cane}${flake}${dots}</g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' '))}")`;
})();

/**
 * A playful pattern behind a whole screen that slides slowly on a diagonal. It is one oversized
 * layer moved with a transform, so the browser never repaints it: the GPU only shifts it. With
 * "reduce motion" on, it stays still. A soft wash in the middle keeps text easy to read.
 */
export const PatternBackdrop = ({ className = "" }: { className?: string }) => (
    <div aria-hidden className={`pointer-events-none fixed inset-0 overflow-hidden z-0 ${className}`}>
        <div
            className="absolute animate-pattern-slide motion-reduce:animate-none will-change-transform"
            style={{
                top: -PATTERN_TILE,
                left: -PATTERN_TILE,
                right: 0,
                bottom: 0,
                backgroundImage: patternSvg,
                backgroundSize: `${PATTERN_TILE}px ${PATTERN_TILE}px`,
            }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(255_255_255/0.85)_0%,rgb(255_255_255/0.55)_35%,transparent_75%)]" />
    </div>
);
