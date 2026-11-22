import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Gift as GiftIcon, Snowflake, Sparkles, Star } from 'lucide-react';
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

const DECOR_ICONS = [GiftIcon, Snowflake, Star, Sparkles];

/** Slowly drifting festive icons behind the page content. CSS-only animation (cheap). */
/**
 * Drifting snowflakes, stars and gifts behind a screen. Screens without cards should keep the
 * icons off their text: `gutter` puts them only in the outer strips (that share of the width on
 * each side), and `band` puts them only in the top strip (that share of the height).
 */
export const FloatingDecor = ({ count = 14, gutter, band, className = "" }: { count?: number; gutter?: number; band?: number; className?: string }) => (
    <div aria-hidden className={`pointer-events-none fixed inset-0 overflow-hidden -z-0 ${className}`}>
        {Array.from({ length: count }, (_, i) => {
            const Icon = DECOR_ICONS[i % DECOR_ICONS.length];
            const size = 18 + rand(i * 2) * 26;
            const x = rand(i);
            const left = gutter === undefined
                ? x * 100
                : (i % 2 ? 100 - gutter * 100 * x - 4 : gutter * 100 * x);
            const top = rand(i * 9) * (band ?? 1) * 100;
            return (
                <span
                    key={i}
                    className="absolute animate-drift text-festive-red/10 odd:text-festive-green/10"
                    style={{
                        left: `${left}%`,
                        top: `${top}%`,
                        animationDelay: `${-rand(i * 5) * 20}s`,
                        animationDuration: `${16 + rand(i * 7) * 14}s`,
                    }}
                >
                    <Icon style={{ width: size, height: size }} />
                </span>
            );
        })}
    </div>
);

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
