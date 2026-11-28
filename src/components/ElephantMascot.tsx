import { useId } from "react";

const OUTLINE = "#3b0a10";
const SKIN = "#f1f2f9";
const SKIN_SHADE = "#dfe2f0";
const PINK = "#ff9ebd";

const TRUNK_FILL = "M88 82 C88 100 90 112 98 118 C104 122 114 121 119 115 C121 111 118 107 114 109 C110 111 108 107 109 101 C110 95 112 89 112 82 Z";
// The outline starts below the eyes so the trunk blends into the face.
const TRUNK_LINE = "M88.3 93 C88.8 104 91.5 113 98 118 C104 122 114 121 119 115 C121 111 118 107 114 109 C110 111 108 107 109 101 C109.6 97 110.4 95 111 92";

/** The White Elephant Jam mascot: a jelly-bean elephant that holds a gift. Decorative. */
export const ElephantMascot = ({ className = "" }: { className?: string }) => {
    const trunkGradient = `ej-trunk-${useId().replace(/:/g, "")}`;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 200 210"
            aria-hidden
            focusable="false"
            className={className}
            stroke={OUTLINE}
            strokeWidth={6}
            strokeLinejoin="round"
            strokeLinecap="round"
        >
            <defs>
                <linearGradient id={trunkGradient} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={SKIN} />
                    <stop offset="1" stopColor={SKIN_SHADE} />
                </linearGradient>
            </defs>
            {/* feet */}
            <ellipse cx="82" cy="192" rx="18" ry="11" fill="#d6d9e8" />
            <ellipse cx="118" cy="192" rx="18" ry="11" fill="#d6d9e8" />
            {/* ears */}
            <g transform="rotate(-14 50 82)">
                <ellipse cx="50" cy="82" rx="30" ry="38" fill={SKIN_SHADE} />
                <ellipse cx="54" cy="84" rx="17" ry="24" fill={PINK} stroke="none" />
            </g>
            <g transform="rotate(14 150 82)">
                <ellipse cx="150" cy="82" rx="30" ry="38" fill={SKIN_SHADE} />
                <ellipse cx="146" cy="84" rx="17" ry="24" fill={PINK} stroke="none" />
            </g>
            {/* jelly-bean body */}
            <rect x="58" y="26" width="84" height="164" rx="42" fill={SKIN} />
            <path d="M74 52 Q80 38 96 36" fill="none" stroke="#fff" strokeWidth={7} />
            {/* face */}
            <ellipse cx="84" cy="74" rx="7" ry="9" fill={OUTLINE} stroke="none" />
            <ellipse cx="116" cy="74" rx="7" ry="9" fill={OUTLINE} stroke="none" />
            <circle cx="86.5" cy="70.5" r="2.8" fill="#fff" stroke="none" />
            <circle cx="118.5" cy="70.5" r="2.8" fill="#fff" stroke="none" />
            <ellipse cx="72" cy="92" rx="8" ry="5" fill={PINK} stroke="none" />
            <ellipse cx="128" cy="92" rx="8" ry="5" fill={PINK} stroke="none" />
            <g transform="translate(0 -2)">
                <path d={TRUNK_FILL} fill={`url(#${trunkGradient})`} stroke="none" />
                <path d={TRUNK_LINE} fill="none" />
                <path d="M93 104 q6 2.2 13 0" fill="none" strokeWidth={3.5} />
            </g>
            {/* the gift it holds */}
            <g transform="rotate(-5 100 150) translate(0 8)">
                <rect x="70" y="128" width="60" height="44" rx="7" fill="#e8343b" />
                <rect x="94" y="128" width="12" height="44" fill="#f8b229" strokeWidth={4} />
                <path d="M100 128 C88 112 74 118 82 126 C86 130 94 129 100 128 Z" fill="#22a55a" strokeWidth={5} />
                <path d="M100 128 C112 112 126 118 118 126 C114 130 106 129 100 128 Z" fill="#22a55a" strokeWidth={5} />
                <circle cx="100" cy="128" r="5" fill="#f8b229" strokeWidth={4} />
            </g>
            {/* hands */}
            <ellipse cx="66" cy="158" rx="11" ry="13" fill={SKIN} />
            <ellipse cx="134" cy="158" rx="11" ry="13" fill={SKIN} />
        </svg>
    );
};
