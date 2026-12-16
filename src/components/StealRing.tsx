import { STEALS_PER_GIFT } from '../../shared/protocol';

/**
 * The ring round an opened gift's bubble: one arc per steal it has left. Each steal empties an arc;
 * once they're all gone the ring turns red (the gift is locked with its owner). While you're about
 * to steal it, the arc your steal would use pulses.
 */
export const StealRing = ({ left, selected, next, total = STEALS_PER_GIFT, outside = false }: { left: number; selected: boolean; next: boolean; /** The game's steal limit: one arc each. */ total?: number; /** Round the outside of the bubble, clear of the photo in it (not over its edge). */ outside?: boolean }) => {
    const r = 16;
    const c = 2 * Math.PI * r;
    const gap = 3.2;
    const arcs = Math.max(1, Math.round(total));
    const seg = c / arcs - gap;
    const locked = left <= 0;
    return (
        <svg data-testid="steal-ring" data-steals-left={Math.max(0, left)} data-steals-total={arcs} viewBox="0 0 36 36" className={`absolute ${outside ? "-inset-1.5 w-[calc(100%+0.75rem)] h-[calc(100%+0.75rem)]" : "inset-0 w-full h-full"} pointer-events-none overflow-visible`} aria-hidden>
            {Array.from({ length: arcs }, (_, i) => {
                const full = i < left;
                // Used-up steals stay visible (a mid grey, not a faint beige on the white bubble).
                const color = locked ? "#ef4444" : !full ? "#a59a8b" : selected ? "#d4a017" : "#2b2118";
                return (
                    <circle
                        key={i}
                        cx="18" cy="18" r={r}
                        fill="none"
                        stroke={color}
                        strokeWidth={full || locked ? 4 : 2.5}
                        strokeLinecap="round"
                        strokeDasharray={locked ? undefined : `${seg} ${c - seg}`}
                        transform={`rotate(${-90 + (i * 360) / arcs + ((gap / 2) / c) * 360} 18 18)`}
                        className={next && i === left - 1 ? "animate-pulse" : undefined}
                    />
                );
            })}
        </svg>
    );
};
