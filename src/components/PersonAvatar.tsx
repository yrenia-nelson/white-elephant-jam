/**
 * A plain person silhouette (head and shoulders) in the player's colour, on a light tint of it: no
 * names, faces, gender cues or skin tones. The caller sizes and shapes the box; the silhouette fills it.
 */
export const PersonAvatar = ({ color, className = "w-10 h-10 rounded-full", style }: { color: string; className?: string; style?: React.CSSProperties }) => (
    <span
        className={`relative block overflow-hidden shrink-0 ${className}`}
        style={{ background: `color-mix(in srgb, ${color} 16%, white)`, ...style }}
        aria-hidden
    >
        {/* A soft dark edge, so the light colours (yellow, aqua) still stand off their pale tint. */}
        <svg viewBox="0 0 40 40" className="absolute inset-0 w-full h-full" stroke="rgba(31, 24, 19, 0.35)" strokeWidth="1.25">
            <circle cx="20" cy="15.5" r="7.5" fill={color} />
            <path d="M5 42 C5 31 11.5 25.5 20 25.5 C28.5 25.5 35 31 35 42 Z" fill={color} />
        </svg>
    </span>
);
