import { STEALS_PER_GIFT } from '../../shared/protocol';

/**
 * The ring round an opened gift's bubble: one arc per steal it has left. Each steal empties an arc;
 * once they're all gone the ring turns red (the gift is locked with its owner). While you're about
 * to steal it, the arc your steal would use pulses.
 */
export const StealRing = ({ left, selected, next }: { left: number; selected: boolean; next: boolean }) => {
    const r = 16;
    const c = 2 * Math.PI * r;
    const gap = 3.2;
    const seg = c / STEALS_PER_GIFT - gap;
    const locked = left <= 0;
    return (
        <svg data-testid="steal-ring" data-steals-left={Math.max(0, left)} viewBox="0 0 36 36" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible" aria-hidden>
            {Array.from({ length: STEALS_PER_GIFT }, (_, i) => {
                const full = i < left;
                const color = locked ? "#ef4444" : !full ? "#d6cfc4" : selected ? "#d4a017" : "#2b2118";
                return (
                    <circle
                        key={i}
                        cx="18" cy="18" r={r}
                        fill="none"
                        stroke={color}
                        strokeWidth={full || locked ? 3 : 2}
                        strokeLinecap="round"
                        strokeDasharray={locked ? undefined : `${seg} ${c - seg}`}
                        transform={`rotate(${-90 + (i * 360) / STEALS_PER_GIFT + ((gap / 2) / c) * 360} 18 18)`}
                        className={next && i === left - 1 ? "animate-pulse" : undefined}
                    />
                );
            })}
        </svg>
    );
};
