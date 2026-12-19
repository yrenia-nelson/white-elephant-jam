import { STEALS_PER_GIFT } from '../../shared/protocol';

/**
 * The life bar round an opened gift's photo: a rounded square (the photos are square), in bright green
 * blocks, one per steal it has left, each with an ink edge so it shows on the table top, the rug and in
 * dark mode alike. Each steal empties a block to a mid grey; once they're all gone the bar turns red
 * (the gift is locked with its owner). While you're about to steal it, the block your steal would use pulses.
 */
export const StealRing = ({ left, next, total = STEALS_PER_GIFT }: { left: number; next: boolean; /** The game's steal limit: one block each. */ total?: number }) => {
    // Round the outside of the photo (its box is 0..36), clear of it: the ink outline's inner edge
    // just meets the photo's.
    const o = 4;
    const lo = -o, hi = 36 + o, w = hi - lo;
    const rx = 11;
    // Starts top-middle and runs clockwise, so the first steal is the block from 12 o'clock.
    const d = `M18 ${lo} H${hi - rx} A${rx} ${rx} 0 0 1 ${hi} ${lo + rx} V${hi - rx} A${rx} ${rx} 0 0 1 ${hi - rx} ${hi} `
        + `H${lo + rx} A${rx} ${rx} 0 0 1 ${lo} ${hi - rx} V${lo + rx} A${rx} ${rx} 0 0 1 ${lo + rx} ${lo} Z`;
    const len = 4 * (w - 2 * rx) + 2 * Math.PI * rx;
    const arcs = Math.max(1, Math.round(total));
    // Blocks like a game's life bar: square ends, split by a thin ink line (their outlines meet in the gap).
    const gap = 2.4;
    const seg = len / arcs - gap;
    /** How far the ink outline reaches past a block's ends (path units). */
    const EDGE = 1.3;
    const locked = left <= 0;
    const dash = (from: number, length: number) => locked ? {} : { strokeDasharray: `${length} ${len - length}`, strokeDashoffset: -from };
    return (
        <svg data-testid="steal-ring" data-steals-left={Math.max(0, left)} data-steals-total={arcs} viewBox="0 0 36 36" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible" aria-hidden>
            {Array.from({ length: arcs }, (_, i) => {
                const full = i < left;
                // Used-up steals stay visible (a mid grey, not a faint beige on the white photo).
                const color = locked ? "#ef4444" : !full ? "#a59a8b" : "#22c55e";
                const width = full || locked ? 4.5 : 3;
                const from = (i * len) / arcs + gap / 2;
                return (
                    <g key={i} className={next && i === left - 1 ? "animate-pulse" : undefined}>
                        {/* The ink outline: a touch longer and wider than the block, under it. */}
                        {(full || locked) && (
                            <path d={d} fill="none" stroke="#2b2118" strokeWidth={width + 2.6} strokeLinejoin="round" {...dash(from - EDGE, seg + 2 * EDGE)} />
                        )}
                        <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinejoin="round" {...dash(from, seg)} />
                    </g>
                );
            })}
        </svg>
    );
};
