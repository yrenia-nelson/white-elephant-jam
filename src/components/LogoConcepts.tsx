import type { CSSProperties } from 'react';
import { motion } from 'framer-motion';

// Logo concepts (drafts to pick from). Our own shapes and colors; bubbly type in the spirit of
// party games. Shown on the start page with ?logo=a, ?logo=b or ?logo=c.

const INK = '#3b0a0a';
const CANDY = ['#e8343a', '#f8b229', '#22a05a', '#3aa0e8', '#ff7aa2'];

const bubble = (font: string, color: string, stroke: number, drop: number): CSSProperties => ({
    fontFamily: font,
    color,
    WebkitTextStroke: `${stroke}px ${INK}`,
    paintOrder: 'stroke fill',
    textShadow: `0 ${drop}px 0 ${INK}`,
    lineHeight: 1,
});

/** A squishy gift with a face: our mascot. */
export const GiftBuddy = ({ size = 96, className = '' }: { size?: number; className?: string }) => (
    <svg viewBox="0 0 120 120" width={size} height={size} className={className} aria-hidden>
        <g stroke={INK} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
            {/* bow */}
            <path d="M60 34 C44 10 22 16 30 32 C35 42 50 40 60 34 Z" fill="#22a05a" />
            <path d="M60 34 C76 10 98 16 90 32 C85 42 70 40 60 34 Z" fill="#22a05a" />
            {/* body */}
            <path d="M22 50 Q20 104 30 108 Q60 116 90 108 Q100 104 98 50 Z" fill="#e8343a" />
            {/* lid */}
            <path d="M14 40 Q60 30 106 40 Q110 52 104 56 Q60 62 16 56 Q10 52 14 40 Z" fill="#ff5a5f" />
            {/* ribbon */}
            <path d="M54 36 L66 36 L66 57 L54 57 Z" fill="#f8b229" />
            <path d="M24 98 Q60 104 96 98 L96 106 Q60 113 24 106 Z" fill="#f8b229" />
            <circle cx="60" cy="34" r="7" fill="#f8b229" />
        </g>
        {/* face */}
        <ellipse cx="40" cy="78" rx="7" ry="9" fill="#fff" stroke={INK} strokeWidth="3" />
        <ellipse cx="80" cy="78" rx="7" ry="9" fill="#fff" stroke={INK} strokeWidth="3" />
        <circle cx="41.5" cy="80" r="3.6" fill={INK} />
        <circle cx="81.5" cy="80" r="3.6" fill={INK} />
        <ellipse cx="32" cy="93" rx="5" ry="3" fill="#ffb3c1" />
        <ellipse cx="88" cy="93" rx="5" ry="3" fill="#ffb3c1" />
        <path d="M51 94 Q60 102 69 94" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />
    </svg>
);

const Bouncy = ({ text, font, size, stroke, drop, colors, tilt = 6, delay = 0 }: {
    text: string; font: string; size: number; stroke: number; drop: number; colors: string[]; tilt?: number; delay?: number;
}) => (
    <span className="inline-flex flex-wrap justify-center" aria-hidden>
        {[...text].map((ch, i) => (
            ch === ' ' ? <span key={i} style={{ width: size * 0.3 }} /> :
            <motion.span
                key={i}
                className="inline-block"
                style={{ ...bubble(font, colors[i % colors.length], stroke, drop), fontSize: size, rotate: (i % 2 ? 1 : -1) * tilt * (0.5 + ((i * 7) % 5) / 8), y: (i % 3 - 1) * size * 0.05 }}
                initial={{ y: -size, opacity: 0 }}
                animate={{ y: (i % 3 - 1) * size * 0.05, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 12, delay: delay + i * 0.04 }}
            >{ch}</motion.span>
        ))}
    </span>
);

/** A: every letter bounces in, in candy colors, with the gift buddy on top. */
const ConceptA = () => (
    <div className="flex flex-col items-center">
        <motion.div animate={{ y: [0, -6, 0], rotate: [-4, 3, -4] }} transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}>
            <GiftBuddy size={92} />
        </motion.div>
        <h1 className="mt-2 flex flex-col items-center gap-1" aria-label="White Elephant Jam">
            <Bouncy text="WHITE ELEPHANT" font="Fredoka" size={34} stroke={7} drop={4} colors={CANDY} tilt={7} />
            <Bouncy text="JAM" font="Fredoka" size={72} stroke={11} drop={7} colors={['#f8b229', '#ff7aa2', '#3aa0e8']} tilt={8} delay={0.5} />
        </h1>
    </div>
);

/** B: a wobbly candy-stripe sticker; white letters with a thick outline; the buddy peeks over the edge. */
const ConceptB = () => (
    <div className="relative mx-auto w-[320px] max-w-full pt-10">
        <GiftBuddy size={78} className="absolute -top-1 -left-2 -rotate-12 z-10" />
        <motion.div
            className="relative"
            initial={{ scale: 0.6, rotate: -8 }}
            animate={{ scale: 1, rotate: -3 }}
            transition={{ type: 'spring', stiffness: 260, damping: 10 }}
        >
            <svg viewBox="0 0 320 170" className="absolute inset-0 w-full h-full" aria-hidden>
                <defs>
                    <pattern id="logo-stripes" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                        <rect width="22" height="22" fill="#ff5a5f" />
                        <rect width="11" height="22" fill="#e8343a" />
                    </pattern>
                </defs>
                <path d="M24 30 Q30 8 70 12 Q160 2 252 10 Q306 10 308 46 Q316 100 300 138 Q290 164 240 160 Q160 170 76 162 Q20 166 14 124 Q4 74 24 30 Z"
                    fill="url(#logo-stripes)" stroke={INK} strokeWidth="6" strokeLinejoin="round" />
                <path d="M36 38 Q44 22 76 24 Q160 16 248 22 Q290 24 292 52" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="6" strokeLinecap="round" />
            </svg>
            <h1 className="relative flex flex-col items-center py-7" aria-label="White Elephant Jam">
                <span aria-hidden style={{ ...bubble('"Lilita One"', '#fff', 7, 4), fontSize: 34, letterSpacing: 1 }}>WHITE ELEPHANT</span>
                <span aria-hidden className="-mt-1" style={{ ...bubble('"Lilita One"', '#f8b229', 10, 7), fontSize: 76 }}>JAM</span>
            </h1>
        </motion.div>
    </div>
);

/** C: the buddy is the logo; the name sits on a ribbon banner under it, and JAM! pops below. */
const ConceptC = () => (
    <div className="flex flex-col items-center">
        <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: [1, 1.06, 0.97, 1], y: [0, -8, 0] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        >
            <GiftBuddy size={120} />
        </motion.div>
        <h1 className="relative -mt-3 flex flex-col items-center" aria-label="White Elephant Jam">
            <svg viewBox="0 0 340 90" width="340" className="max-w-full" aria-hidden>
                <path d="M10 34 L40 30 L40 70 L10 74 L22 54 Z M330 34 L300 30 L300 70 L330 74 L318 54 Z" fill="#167a43" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
                <path d="M36 24 Q170 -2 304 24 L304 66 Q170 40 36 66 Z" fill="#22a05a" stroke={INK} strokeWidth="5" strokeLinejoin="round" />
                <path id="ribbon-text" d="M50 54 Q170 30 290 54" fill="none" />
                <text fontFamily="Luckiest Guy" fontSize="25" fill="#fff" stroke={INK} strokeWidth="5" paintOrder="stroke" textAnchor="middle" letterSpacing="1">
                    <textPath href="#ribbon-text" startOffset="50%">WHITE ELEPHANT</textPath>
                </text>
            </svg>
            <span className="-mt-2"><Bouncy text="JAM!" font='"Luckiest Guy"' size={70} stroke={10} drop={7} colors={['#f8b229', '#f8b229', '#f8b229', '#e8343a']} tilt={6} delay={0.3} /></span>
        </h1>
    </div>
);

export const LOGO_VARIANTS = ['a', 'b', 'c'] as const;
export type LogoVariant = typeof LOGO_VARIANTS[number];

export const LogoConcept = ({ variant }: { variant: LogoVariant }) =>
    variant === 'a' ? <ConceptA /> : variant === 'b' ? <ConceptB /> : <ConceptC />;
