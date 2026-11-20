import { useId, type CSSProperties } from 'react';

/**
 * The cartoon burglar (beanie, eye mask, striped shirt), the icon for a steal. One solid color
 * (currentColor) like the other icons and the player avatars: no face or skin, just the look.
 * `withSack` slings the loot over its shoulder, for the bigger pop-up on the table; the log uses the
 * plain bust, which stays readable at 14px.
 */
export const Burglar = ({ className, style, withSack = false }: { className?: string; style?: CSSProperties; withSack?: boolean }) => {
    const mask = useId();
    // With the sack, the figure shifts left to make room for it.
    const x = withSack ? -1.2 : 0;
    return (
        <svg viewBox="0 0 24 24" className={className} style={style} fill="currentColor" aria-hidden>
            <defs>
                <mask id={mask}>
                    <rect width="24" height="24" fill="#fff" />
                    {/* eye holes in the mask, and the shirt's stripes */}
                    <ellipse cx={9.6 + x} cy="10.6" rx="1.35" ry="1.05" fill="#000" />
                    <ellipse cx={14.4 + x} cy="10.6" rx="1.35" ry="1.05" fill="#000" />
                    <rect x="0" y="18" width={withSack ? 17 : 24} height="1.5" fill="#000" />
                    <rect x="0" y="21.2" width={withSack ? 17 : 24} height="1.5" fill="#000" />
                </mask>
            </defs>
            <g mask={`url(#${mask})`}>
                <g transform={`translate(${x} 0)`}>
                    {/* beanie, with its folded cuff */}
                    <path d="M6.6 8.2C6.6 4.6 9 2.4 12 2.4s5.4 2.2 5.4 5.8z" />
                    <rect x="6" y="7.4" width="12" height="1.9" rx=".6" />
                    {/* the eye mask */}
                    <path d="M6.3 9.4h11.4v2.9c-1.6.7-3.6.9-5.7.9s-4.1-.2-5.7-.9z" />
                    {/* chin */}
                    <path d="M7.1 13.1c1.3.5 3 .7 4.9.7s3.6-.2 4.9-.7c-.4 2.2-2.4 3.6-4.9 3.6s-4.5-1.4-4.9-3.6z" />
                    {/* shoulders, in the striped shirt */}
                    <path d="M3 24c0-3.9 2.9-6.6 6.2-7.1h5.6c3.3.5 6.2 3.2 6.2 7.1z" />
                </g>
                {withSack && (
                    // the loot, slung over the shoulder
                    <path d="M17.6 10.6c2.8.2 5.2 2.4 5.2 5.4 0 2.6-1.8 4-3.9 4-1.3 0-2.6-.8-3.4-2.1l1.4-3.6c.4-1.9 1-3 1.8-3.4z" />
                )}
            </g>
        </svg>
    );
};
