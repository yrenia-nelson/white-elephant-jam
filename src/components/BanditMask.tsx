import type { CSSProperties } from 'react';

/** A bandit's eye mask (the raccoon look), for steals. Drawn in currentColor like the other icons. */
export const BanditMask = ({ className, style }: { className?: string; style?: CSSProperties }) => (
    <svg viewBox="0 0 24 24" className={className} style={style} fill="currentColor" aria-hidden>
        {/* the knot and its tails, tied at the back */}
        <polygon points="3.2,9.6 0,6.4 0.8,11.8 0,17.2 3.2,14.4" />
        {/* the band, with big eye holes cut out so they still show at 14px */}
        <path
            fillRule="evenodd"
            d="M2.4 8.4 L7.4 5.6 L12 7.6 L16.6 5.6 L21.6 8.4 L21.2 15.4 L16.4 18.6 L12 16 L7.6 18.6 L2.8 15.4 Z
               M5.2 10 L10.2 10.4 L9.6 14 L6 14 Z
               M18.8 10 L13.8 10.4 L14.4 14 L18 14 Z"
        />
    </svg>
);
