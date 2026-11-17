import { useId } from 'react';
import type { GiftLook, PatternKind } from './giftLook';

function PatternDef({ id, kind, fg }: { id: string; kind: PatternKind; fg: string }) {
    switch (kind) {
        case 'stripes':
            return (
                <pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="4" height="10" fill={fg} />
                </pattern>
            );
        case 'dots':
            return (
                <pattern id={id} width="10" height="10" patternUnits="userSpaceOnUse">
                    <circle cx="5" cy="5" r="2" fill={fg} />
                </pattern>
            );
        case 'stars':
            return (
                <pattern id={id} width="16" height="16" patternUnits="userSpaceOnUse">
                    <path d="M8 2l1.6 3.6 3.9.4-2.9 2.6.9 3.8L8 10.4 4.5 12.4l.9-3.8L2.5 6l3.9-.4z" fill={fg} />
                </pattern>
            );
        case 'zigzag':
            return (
                <pattern id={id} width="12" height="8" patternUnits="userSpaceOnUse">
                    <path d="M0 6 L3 2 L6 6 L9 2 L12 6" stroke={fg} strokeWidth="1.6" fill="none" />
                </pattern>
            );
        case 'plaid':
            return (
                <pattern id={id} width="14" height="14" patternUnits="userSpaceOnUse">
                    <rect x="0" y="5" width="14" height="3" fill={fg} opacity="0.7" />
                    <rect x="5" y="0" width="3" height="14" fill={fg} opacity="0.7" />
                </pattern>
            );
        case 'confetti':
            return (
                <pattern id={id} width="18" height="18" patternUnits="userSpaceOnUse">
                    <rect x="2" y="3" width="4" height="2" fill={fg} transform="rotate(20 4 4)" />
                    <rect x="11" y="10" width="4" height="2" fill={fg} transform="rotate(-30 13 11)" />
                    <circle cx="13" cy="4" r="1.3" fill={fg} />
                    <circle cx="5" cy="13" r="1.3" fill={fg} />
                </pattern>
            );
    }
}

/** A wrapped present drawn with this gift's own paper, ribbon and box shape. */
export const WrappedGiftArt = ({ look, className = "w-24 h-24" }: { look: GiftLook; className?: string }) => {
    const uid = useId().replace(/:/g, '');
    const { paper, pattern, shape } = look;
    const [x, y, w, hgt] = shape;
    const cx = x + w / 2;
    const lidH = 10;
    return (
        <svg viewBox="0 0 100 100" className={`${className} drop-shadow-md`} aria-hidden data-testid="gift-art">
            <defs>
                <PatternDef id={`p${uid}`} kind={pattern} fg={paper.fg} />
            </defs>
            {/* box */}
            <rect x={x} y={y} width={w} height={hgt} rx="3" fill={paper.bg} />
            <rect x={x} y={y} width={w} height={hgt} rx="3" fill={`url(#p${uid})`} />
            {/* lid */}
            <rect x={x - 4} y={y - lidH} width={w + 8} height={lidH + 2} rx="3" fill={paper.bg} />
            <rect x={x - 4} y={y - lidH} width={w + 8} height={lidH + 2} rx="3" fill={`url(#p${uid})`} />
            <rect x={x - 4} y={y - lidH} width={w + 8} height={lidH + 2} rx="3" fill="black" opacity="0.08" />
            {/* ribbon */}
            <rect x={cx - 4} y={y - lidH} width="8" height={hgt + lidH} fill={paper.ribbon} />
            <rect x={x} y={y + hgt / 2 - 3} width={w} height="6" fill={paper.ribbon} opacity="0.9" />
            {/* bow */}
            <path d={`M${cx} ${y - lidH} C ${cx - 18} ${y - lidH - 18}, ${cx - 22} ${y - lidH + 2}, ${cx} ${y - lidH}`} fill={paper.ribbon} />
            <path d={`M${cx} ${y - lidH} C ${cx + 18} ${y - lidH - 18}, ${cx + 22} ${y - lidH + 2}, ${cx} ${y - lidH}`} fill={paper.ribbon} />
            <circle cx={cx} cy={y - lidH} r="3.2" fill={paper.ribbon} stroke="black" strokeOpacity="0.15" />
        </svg>
    );
};

/** A strip of the gift's wrapping paper (kept on opened gifts so you can still tell "the blue striped one"). */
export const PaperStrip = ({ look, className = "" }: { look: GiftLook; className?: string }) => {
    const uid = useId().replace(/:/g, '');
    const { paper, pattern } = look;
    return (
        <svg className={className} preserveAspectRatio="none" aria-hidden>
            <defs><PatternDef id={`s${uid}`} kind={pattern} fg={paper.fg} /></defs>
            <rect width="100%" height="100%" fill={paper.bg} />
            <rect width="100%" height="100%" fill={`url(#s${uid})`} />
        </svg>
    );
};
