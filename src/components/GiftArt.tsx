import { useId } from 'react';
import { SIZE_SCALE, type GiftLook, type PatternKind } from './giftLook';
import { knownShape, type VisibleWrap, type WrapShape } from '../../shared/wrap';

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

type Pt = [number, number];
type Ring = { z: number; s: number };

/** The floor every gift stands on (in the 100x100 view), so a pocket gift looks small next to a huge one. */
const FLOOR_Y = 95;
const COS30 = 0.866;

/** A seeded number in [0, 1) (same gift, same lumps). */
const seeded = (seed: number, i: number) => {
    const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    return x - Math.floor(x);
};

/** Footprint (a polygon around 0,0), how it rises (rings), and an optional neck, for each shape. */
function geometry(shape: WrapShape, variant: number): { base: Pt[]; rings: Ring[]; neck?: { base: Pt[]; z0: number; z1: number } } {
    const rect = (w: number, d: number): Pt[] => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
    const ngon = (n: number, r: number, wobble = 0, seed = 0): Pt[] => Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + Math.PI / 12;
        const rr = r * (1 - wobble / 2 + wobble * seeded(seed + 1, i));
        return [Math.cos(a) * rr, Math.sin(a) * rr];
    });
    switch (shape) {
        case "flat": {
            const [w, d] = [[46, 34], [40, 40], [50, 30], [42, 32]][variant % 4];
            return { base: rect(w, d), rings: [{ z: 0, s: 1 }, { z: 9, s: 1 }] };
        }
        case "tube":
            return {
                base: ngon(6, 14),
                rings: [{ z: 0, s: 1 }, { z: [40, 34, 44, 38][variant % 4], s: 1 }],
                neck: { base: ngon(6, 6), z0: 0, z1: 11 },
            };
        case "bag":
            return { base: rect(32, 18), rings: [{ z: 0, s: 1 }, { z: 36, s: 1.06 }] };
        case "sack":
            return { base: rect(26, 17), rings: [{ z: 0, s: 1 }, { z: 40, s: 1 }] };
        case "card":
            return { base: rect(44, 30), rings: [{ z: 0, s: 1 }, { z: 3, s: 1 }] };
        case "longbox":
            return { base: rect(60, 22), rings: [{ z: 0, s: 1 }, { z: 15, s: 1 }] };
        case "poster":
            // A poster tube on its side: long and low.
            return { base: rect(64, 15), rings: [{ z: 0, s: 1 }, { z: 15, s: 1 }] };
        case "tallbox":
            return { base: rect(26, 26), rings: [{ z: 0, s: 1 }, { z: 50, s: 1 }] };
        case "round":
            return { base: ngon(10, 21), rings: [{ z: 0, s: 1 }, { z: 22, s: 1 }] };
        case "lumpy": {
            const base = ngon(7, 22, 0.35, variant);
            return { base, rings: [{ z: 0, s: 0.78 }, { z: 9, s: 1 }, { z: 21, s: 0.9 }, { z: 30, s: 0.5 }] };
        }
        default: {
            const [w, d, h] = [[38, 30, 30], [30, 30, 40], [46, 32, 22], [34, 34, 34]][variant % 4];
            return { base: rect(w, d), rings: [{ z: 0, s: 1 }, { z: h, s: 1 }] };
        }
    }
}

/**
 * A wrapped present, drawn chunky and flat-shaded at an angle: its own paper and ribbon, in the shape
 * and size the giver wrapped it in. Without a wrap (nobody's said), a shoebox.
 */
export const WrappedGiftArt = ({ look, wrap, className = "w-24 h-24", fit = false, layer = "all" }: {
    look: GiftLook;
    wrap?: VisibleWrap;
    className?: string;
    /** Fill the box whatever the size (the caller sizes the box instead, e.g. on the table). */
    fit?: boolean;
    /** Just the paper, or just the ribbon and bow (drawn to line up, so the reveal can take them off one at a time). */
    layer?: "all" | "paper" | "ribbon";
}) => {
    const paperOn = layer !== "ribbon", ribbonOn = layer !== "paper";
    const uid = useId().replace(/:/g, '');
    const { paper, pattern, variant } = look;
    const shape = knownShape(wrap?.shape);
    // A paper sack is plain kraft (or white, or a toned-down color): no pattern, no ribbon.
    const sack = shape === "sack", card = shape === "card";
    const bg = sack ? look.sack.bg : card ? "#fbf6ea" : paper.bg;
    const k = fit ? 1 : SIZE_SCALE[wrap?.size ?? "shoebox"];
    const geo = geometry(shape, variant);
    const base = geo.base.map(([x, y]): Pt => [x * k, y * k]);
    // Lowest point of the footprint sits on the floor.
    const cy = FLOOR_Y - Math.max(...base.map(([x, y]) => (x + y) / 2)) * Math.max(...geo.rings.map(r => r.s));
    const P = (x: number, y: number, z: number) => `${(50 + (x - y) * COS30).toFixed(1)},${(cy + (x + y) / 2 - z).toFixed(1)}`;
    const ring = (pts: Pt[], s: number, z: number) => pts.map(([x, y]) => P(x * s, y * s, z * k)).join(" ");
    const fills = (key: string, points: string, shade: number) => (
        <g key={key}>
            <polygon points={points} fill={bg} />
            {!sack && !card && <polygon points={points} fill={`url(#p${uid})`} />}
            <polygon points={points} fill={shade < 0 ? "white" : "black"} opacity={Math.abs(shade)} />
            <polygon points={points} fill="none" stroke="black" strokeOpacity="0.12" strokeWidth="0.6" strokeLinejoin="round" />
        </g>
    );
    /** Side faces between two rings that face us, back to front, then the top. */
    const stack = (pts: Pt[], rings: Ring[], keyPrefix: string, zOffset = 0) => {
        const out: React.ReactNode[] = [];
        for (let r = 0; r + 1 < rings.length; r++) {
            const lo = rings[r], hi = rings[r + 1];
            const faces = pts.map((a, i) => {
                const b = pts[(i + 1) % pts.length];
                const m = Math.atan2(a[1] + b[1], a[0] + b[0]); // outward, roughly
                return { a, b, m, depth: a[0] + a[1] + b[0] + b[1] };
            }).filter(f => Math.cos(f.m) + Math.sin(f.m) > 0.02).sort((p, q) => p.depth - q.depth);
            for (const [n, f] of faces.entries()) {
                const pointsStr = [
                    P(f.a[0] * lo.s, f.a[1] * lo.s, zOffset + lo.z * k), P(f.b[0] * lo.s, f.b[1] * lo.s, zOffset + lo.z * k),
                    P(f.b[0] * hi.s, f.b[1] * hi.s, zOffset + hi.z * k), P(f.a[0] * hi.s, f.a[1] * hi.s, zOffset + hi.z * k),
                ].join(" ");
                // Faces turned to the right are in shade; the slope of a lump catches a little light.
                const slope = hi.s < lo.s ? -0.06 : 0;
                out.push(fills(`${keyPrefix}${r}-${n}`, pointsStr, Math.max(0, 0.3 * Math.cos(f.m)) + slope));
            }
        }
        const top = rings[rings.length - 1];
        out.push(fills(`${keyPrefix}top`, pts.map(([x, y]) => P(x * top.s, y * top.s, zOffset + top.z * k)).join(" "), -0.16));
        return out;
    };

    const topZ = geo.rings[geo.rings.length - 1].z * k;
    const topS = geo.rings[geo.rings.length - 1].s;
    const xs = base.map(([x]) => x), ys = base.map(([, y]) => y);
    const [w2, d2] = [Math.max(...xs) * topS, Math.max(...ys) * topS];
    const r = 3.2 * k;
    const ribbon = paper.ribbon;
    const band = (points: string, key: string, shade = 0) => (
        <g key={key}>
            <polygon points={points} fill={ribbon} />
            {shade > 0 && <polygon points={points} fill="black" opacity={shade} />}
        </g>
    );

    let decorations: React.ReactNode = null;
    let bowAt: [number, number, number] = [0, 0, topZ];
    if (shape === "box" || shape === "flat" || shape === "longbox" || shape === "tallbox" || shape === "round" || shape === "poster") {
        decorations = [
            band(`${P(w2, -r, 0)} ${P(w2, r, 0)} ${P(w2, r, topZ)} ${P(w2, -r, topZ)}`, "rb1", 0.3),
            band(`${P(-r, d2, 0)} ${P(r, d2, 0)} ${P(r, d2, topZ)} ${P(-r, d2, topZ)}`, "rb2"),
            band(`${P(-w2, -r, topZ)} ${P(w2, -r, topZ)} ${P(w2, r, topZ)} ${P(-w2, r, topZ)}`, "rb3"),
            band(`${P(-r, -d2, topZ)} ${P(r, -d2, topZ)} ${P(r, d2, topZ)} ${P(-r, d2, topZ)}`, "rb4"),
        ];
    } else if (shape === "tube" && geo.neck) {
        const bandLo = topZ * 0.55, bandHi = topZ * 0.66;
        decorations = (
            <>
                {base.map((a, i) => {
                    const b = base[(i + 1) % base.length];
                    const m = Math.atan2(a[1] + b[1], a[0] + b[0]);
                    if (Math.cos(m) + Math.sin(m) <= 0.02) return null;
                    return band(`${P(a[0], a[1], bandLo)} ${P(b[0], b[1], bandLo)} ${P(b[0], b[1], bandHi)} ${P(a[0], a[1], bandHi)}`, `tb${i}`, Math.max(0, 0.3 * Math.cos(m)));
                })}
            </>
        );
        bowAt = [0, 0, topZ + 2 * k];
    } else if (shape === "bag") {
        // Handles and tissue paper poking out of the top.
        const hz = topZ + 14 * k;
        decorations = (
            <>
                <polyline points={`${P(-w2 * 0.45, 0, topZ)} ${P(-w2 * 0.3, 0, hz)} ${P(w2 * 0.3, 0, hz)} ${P(w2 * 0.45, 0, topZ)}`} fill="none" stroke={ribbon} strokeWidth={2.2 * k} strokeLinejoin="round" />
                <polygon points={`${P(-w2 * 0.6, 0, topZ)} ${P(-w2 * 0.15, 0, topZ + 12 * k)} ${P(w2 * 0.1, 0, topZ)}`} fill="white" opacity="0.95" />
                <polygon points={`${P(-w2 * 0.05, 0, topZ)} ${P(w2 * 0.35, 0, topZ + 10 * k)} ${P(w2 * 0.65, 0, topZ)}`} fill={paper.fg} />
            </>
        );
        bowAt = [w2 * 0.55, d2, topZ * 0.75];
    } else if (card) {
        // An envelope: its flap in the paper's color, sealed.
        const [sx, sy] = P(0, 0, topZ).split(",").map(Number);
        decorations = (
            <>
                <polygon points={`${P(-w2, -d2, topZ)} ${P(w2, -d2, topZ)} ${P(0, d2 * 0.2, topZ)}`} fill={paper.bg} />
                <circle cx={sx} cy={sy + 2 * k} r={3.2 * k} fill={paper.ribbon} />
            </>
        );
    } else if (sack) {
        // The top folded over toward you, and a sticker on the front.
        const fold = topZ - 8 * k;
        const [sx, sy] = P(w2 * 0.35, d2, topZ * 0.45).split(",").map(Number);
        decorations = (
            <>
                <polygon points={`${P(-w2, d2, fold)} ${P(w2, d2, fold)} ${P(w2, d2, topZ)} ${P(-w2, d2, topZ)}`} fill="white" opacity="0.25" />
                <polyline points={`${P(-w2, d2, fold)} ${P(w2, d2, fold)}`} stroke="black" strokeOpacity="0.25" strokeWidth={0.8} />
                <circle cx={sx} cy={sy} r={4 * k} fill={look.sack.accent} />
            </>
        );
    } else if (shape === "lumpy") {
        // Tied at the top, the way you'd wrap something with no box.
        bowAt = [0, 0, topZ];
    }

    const [bx, by] = P(...bowAt).split(",").map(Number);
    const b = 9 * Math.max(0.7, k);
    return (
        <svg viewBox="0 0 100 100" className={`${className} drop-shadow-md`} aria-hidden data-testid="gift-art" data-shape={shape} data-size={wrap?.size ?? "shoebox"}>
            <defs>
                <PatternDef id={`p${uid}`} kind={pattern} fg={paper.fg} />
            </defs>
            {/* shadow on the floor */}
            {paperOn && <polygon points={ring(base.map(([x, y]): Pt => [x / k, y / k]), k * 1.12 * Math.max(...geo.rings.map(r => r.s)), 0)} fill="black" opacity="0.12" />}
            {paperOn && stack(base, geo.rings, "body")}
            {/* a tube's cap is part of the paper, not the ribbon */}
            {paperOn && shape === "tube" && geo.neck && stack(geo.neck.base.map(([x, y]): Pt => [x * k, y * k]), [{ z: 0, s: 1 }, { z: geo.neck.z1, s: 1 }], "neck", topZ)}
            {ribbonOn && decorations}
            {/* a chunky bow */}
            {ribbonOn && !sack && !card && <>
            <polygon points={`${bx},${by} ${bx - b},${by - b * 0.85} ${bx - b * 1.1},${by + b * 0.15}`} fill={ribbon} />
            <polygon points={`${bx},${by} ${bx + b},${by - b * 0.85} ${bx + b * 1.1},${by + b * 0.15}`} fill={ribbon} />
            <polygon points={`${bx},${by} ${bx - b},${by - b * 0.85} ${bx - b * 0.55},${by - b * 0.3}`} fill="black" opacity="0.15" />
            <polygon points={`${bx},${by} ${bx + b * 1.1},${by + b * 0.15} ${bx + b * 0.5},${by + b * 0.05}`} fill="black" opacity="0.2" />
            <rect x={bx - 2.6} y={by - 2.6} width="5.2" height="5.2" fill={ribbon} stroke="black" strokeOpacity="0.2" strokeWidth="0.6" />
            </>}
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
