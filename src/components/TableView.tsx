import { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { Lock, Vibrate } from 'lucide-react';
import type { GameState, Gift } from '../../shared/protocol';
import { SHAPE_LABELS, SIZE_LABELS, WRAP_SIZES } from '../../shared/wrap';
import { displayGiftText } from '../../shared/text';
import { WrappedGiftArt } from './GiftArt';
import { SIZE_SCALE, giftEmoji, type GiftLook } from './giftLook';

export type StealCheck = { can: boolean; why: string };

type Props = {
    gameState: GameState;
    playerId: string | null;
    lookOf: (giftId: string) => GiftLook;
    isMyTurn: boolean;
    actionsDisabled: boolean;
    stealCheck: (gift: Gift) => StealCheck;
    onUnwrap: (giftId: string) => void;
    onSteal: (giftId: string) => void;
    onShake: (giftId: string) => void;
    shakes: Record<string, number>;
    shakeFeel: { giftId: string; line: string; key: number } | null;
};

/** The table, in % of the scene: an octagon seen at an angle. */
const TABLE = { cx: 50, cy: 50, rx: 36, ry: 32 };
const GOLDEN_ANGLE = 2.39996;
const LIGHT_COLORS = ["#ff5a5f", "#f8b229", "#4ade80", "#60a5fa", "#f472b6"];
/** Each player's color around the table. */
const SEAT_COLORS = ["#d42426", "#1d4e89", "#165b33", "#6b2d8f", "#c25e1c", "#0f7c80", "#b8336a", "#4b5563"];

/** Wrapped gifts heaped in the middle of the table: small ones on top, so the heap reads as a mound. */
function pileLayout(gifts: Gift[]) {
    const sizeRank = (g: Gift) => WRAP_SIZES.indexOf(g.wrap?.size ?? "shoebox");
    // Smallest first: they go in the middle and highest; big ones spread around the base.
    const order = [...gifts].sort((a, b) => sizeRank(a) - sizeRank(b) || a.id.localeCompare(b.id));
    const n = order.length;
    const maxR = n <= 1 ? 0 : Math.min(1, 0.35 + n * 0.03);
    const mound = Math.min(12, 2 + n * 0.6);
    return order.map((gift, i) => {
        const r = n <= 1 ? 0 : Math.sqrt((i + 0.5) / n) * maxR;
        const a = i * GOLDEN_ANGLE;
        const x = TABLE.cx + Math.cos(a) * r * TABLE.rx * 0.5;
        const y = TABLE.cy + Math.sin(a) * r * TABLE.ry * 0.45 - (1 - r / (maxR || 1)) * mound;
        return { gift, x, y };
    }).sort((p, q) => p.y - q.y); // back to front
}

/**
 * Like the room at a real party: the wrapped pile in the middle of the table, everyone around it in
 * turn order (you at the front), and each opened gift on the table in front of whoever holds it.
 * Tap a gift to see what you can do with it.
 */
export const TableView = ({ gameState, playerId, lookOf, isMyTurn, actionsDisabled, stealCheck, onUnwrap, onSteal, onShake, shakes, shakeFeel }: Props) => {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const isFinal = gameState.status === "FINAL_STEAL";
    const order = gameState.turnOrder.length ? gameState.turnOrder : gameState.players.map(p => p.id);
    const me = Math.max(0, order.indexOf(playerId ?? ""));
    const n = order.length;
    const dense = n > 12;
    const seats = order.map((id, i) => {
        // You sit at the front (bottom), everyone else around the table in turn order.
        const angle = Math.PI / 2 + ((i - me) / n) * Math.PI * 2;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        return {
            player: gameState.players.find(p => p.id === id),
            chip: { x: TABLE.cx + cos * TABLE.rx * 1.1, y: TABLE.cy + sin * TABLE.ry * 1.36 },
            spot: { x: TABLE.cx + cos * TABLE.rx * 0.8, y: TABLE.cy + sin * TABLE.ry * 0.74 },
        };
    });
    const pile = pileLayout(gameState.gifts.filter(g => !g.isUnwrapped && !g.ownerId));
    const selected = gameState.gifts.find(g => g.id === selectedId) ?? null;
    const select = (id: string) => setSelectedId(cur => (cur === id ? null : id));

    // The octagonal tabletop, its tablecloth drape (hanging in scallops at the front) and the rug beneath.
    const oct = Array.from({ length: 8 }, (_, k) => {
        const a = Math.PI / 8 + (k / 8) * Math.PI * 2;
        return [TABLE.cx + Math.cos(a) * TABLE.rx, TABLE.cy + Math.sin(a) * TABLE.ry] as const;
    });
    const top = oct.map(([x, y]) => `${x},${y}`).join(" ");
    const front = oct.filter(([, y]) => y >= TABLE.cy - 0.01).sort((a, b) => a[0] - b[0]);
    const DRAPE = 5;
    const drape = [...front.map(([x, y]) => `${x},${y}`), ...[...front].reverse().map(([x, y]) => `${x},${y + DRAPE}`)].join(" ");
    const hemLine = front.map(([x, y]) => `${x},${y + DRAPE - 0.5}`).join(" ");
    // String lights: two swags across the top of the room.
    const BULBS = 15;
    const bulbs = Array.from({ length: BULBS }, (_, k) => {
        const x = 3 + (k / (BULBS - 1)) * 94;
        return { x, y: 2.5 + 7 * Math.sin(Math.PI * ((x / 50) % 1)), color: LIGHT_COLORS[k % LIGHT_COLORS.length], delay: (k * 0.37) % 2 };
    });
    const wire = Array.from({ length: 41 }, (_, k) => {
        const x = 3 + (k / 40) * 94;
        return `${x},${2.5 + 7 * Math.sin(Math.PI * ((x / 50) % 1)) - 1.2}`;
    }).join(" ");

    return (
        <div data-testid="table-view" className="space-y-3">
            <LayoutGroup id="table">
                <div
                    className="relative w-full aspect-square sm:aspect-[16/10] select-none rounded-3xl overflow-hidden shadow-inner [--pile:6rem] sm:[--pile:10rem]"
                    style={{ background: "radial-gradient(ellipse at 50% 55%, #6b3a2a 0%, #3a1d2b 55%, #1f1020 100%)" }}
                    onClick={() => setSelectedId(null)}
                >
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden>
                        <defs>
                            <pattern id="cloth" width="8" height="8" patternUnits="userSpaceOnUse">
                                <rect width="8" height="8" fill="#b3141b" />
                                <rect y="3" width="8" height="2" fill="#ffffff" opacity="0.12" />
                                <rect x="3" width="2" height="8" fill="#ffffff" opacity="0.12" />
                                <rect y="3.7" width="8" height="0.5" fill="#165b33" opacity="0.5" />
                                <rect x="3.7" width="0.5" height="8" fill="#165b33" opacity="0.5" />
                            </pattern>
                            <radialGradient id="lamp" cx="50%" cy="45%" r="55%">
                                <stop offset="0%" stopColor="#ffe3a3" stopOpacity="0.55" />
                                <stop offset="100%" stopColor="#ffe3a3" stopOpacity="0" />
                            </radialGradient>
                        </defs>
                        {/* rug */}
                        <ellipse cx={TABLE.cx} cy={TABLE.cy + 5} rx={TABLE.rx * 1.3} ry={TABLE.ry * 1.42} fill="#165b33" />
                        <ellipse cx={TABLE.cx} cy={TABLE.cy + 5} rx={TABLE.rx * 1.3 - 2} ry={TABLE.ry * 1.42 - 2} fill="none" stroke="#f8b229" strokeWidth="0.7" strokeDasharray="2 1.4" />
                        {/* table shadow, tablecloth drape and top */}
                        <ellipse cx={TABLE.cx} cy={TABLE.cy + DRAPE + 4} rx={TABLE.rx * 0.98} ry={TABLE.ry * 0.7} fill="black" opacity="0.35" />
                        <polygon points={drape} fill="url(#cloth)" />
                        <polygon points={drape} fill="black" opacity="0.3" />
                        <polyline points={hemLine} fill="none" stroke="#f8b229" strokeWidth="0.8" />
                        <polygon points={top} fill="url(#cloth)" />
                        <polygon points={top} fill="url(#lamp)" />
                        <polygon points={top} fill="none" stroke="#f8b229" strokeWidth="0.8" />
                        {/* string light wire */}
                        <polyline points={wire} fill="none" stroke="#1a0f0a" strokeWidth="0.35" />
                    </svg>

                    {/* the bulbs (HTML so they stay round at any aspect ratio) */}
                    {bulbs.map((b, k) => (
                        <span
                            key={k}
                            aria-hidden
                            className="absolute w-2 h-3 sm:w-2.5 sm:h-3.5 -translate-x-1/2 rounded-full animate-twinkle"
                            style={{ left: `${b.x}%`, top: `${b.y}%`, background: b.color, boxShadow: `0 0 10px 3px ${b.color}99`, animationDelay: `${b.delay}s` }}
                        />
                    ))}

                    {/* Seats around the table */}
                    {seats.map(({ player, chip }, k) => {
                        if (!player) return null;
                        const active = player.id === gameState.activePlayerId;
                        const color = SEAT_COLORS[(order.indexOf(player.id) + SEAT_COLORS.length) % SEAT_COLORS.length] ?? SEAT_COLORS[k % SEAT_COLORS.length];
                        return (
                            <div
                                key={player.id}
                                data-testid="table-seat"
                                data-player-name={player.name}
                                className="absolute -translate-x-1/2 -translate-y-1/2 z-30 flex flex-col items-center"
                                style={{ left: `${chip.x}%`, top: `${chip.y}%` }}
                            >
                                <motion.span
                                    animate={active ? { y: [0, -4, 0] } : { y: 0 }}
                                    transition={active ? { duration: 1.1, repeat: Infinity, ease: "easeInOut" } : {}}
                                    className={`${dense ? "w-6 h-6 text-[10px]" : "w-8 h-8 sm:w-10 sm:h-10 text-sm"} rounded-xl flex items-center justify-center font-black text-white border-2 shadow-lg ${active ? "border-festive-gold ring-4 ring-festive-gold/50" : "border-white/80"}`}
                                    style={{ background: color, boxShadow: active ? "0 0 18px 4px rgba(248,178,41,0.6)" : undefined }}
                                >
                                    {player.name.slice(0, 1).toUpperCase()}
                                </motion.span>
                                {!dense && (
                                    <span className={`mt-1 rounded-full px-1.5 py-0.5 text-[10px] sm:text-[11px] font-bold max-w-[5.5rem] truncate ${active ? "bg-festive-gold text-gray-900" : "bg-black/45 text-white"}`}>
                                        {player.id === playerId ? "You" : player.name}
                                    </span>
                                )}
                            </div>
                        );
                    })}

                    {/* Opened gifts, in front of whoever holds them */}
                    {seats.map(({ player, spot }) => {
                        const gift = player && gameState.gifts.find(g => g.ownerId === player.id && g.isUnwrapped);
                        if (!gift || !player) return null;
                        const look = lookOf(gift.id);
                        const locked = gift.stealsLeft <= 0;
                        return (
                            <motion.button
                                key={gift.id}
                                layoutId={`table-${gift.id}`}
                                type="button"
                                data-testid="table-opened-gift"
                                data-gift-id={gift.id}
                                aria-label={`${player.id === playerId ? "Your" : `${player.name}'s`} gift: ${displayGiftText(gift.description)}${locked ? " (locked)" : ""}`}
                                aria-pressed={selectedId === gift.id}
                                onClick={e => { e.stopPropagation(); select(gift.id); }}
                                transition={{ type: "spring", stiffness: 160, damping: 20 }}
                                className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 rounded-xl shadow-lg border-2 flex flex-col items-center justify-center ${dense ? "w-9 h-9" : "w-11 h-11 sm:w-14 sm:h-14"} ${selectedId === gift.id ? "border-festive-gold ring-4 ring-festive-gold/40" : "border-white"}`}
                                style={{ left: `${spot.x}%`, top: `${spot.y}%`, background: `linear-gradient(160deg, #ffffff 0%, #ffffff 55%, ${look.paper.bg} 56%)` }}
                            >
                                <span className={dense ? "text-lg" : "text-2xl sm:text-3xl"} aria-hidden>{giftEmoji(gift)}</span>
                                {locked && <Lock className="absolute -top-1.5 -right-1.5 w-4 h-4 p-0.5 rounded-full bg-red-500 text-white" aria-hidden />}
                            </motion.button>
                        );
                    })}

                    {/* The wrapped pile */}
                    {pile.map(({ gift, x, y }, i) => (
                        <motion.button
                            key={gift.id}
                            layoutId={`table-${gift.id}`}
                            type="button"
                            data-testid="table-wrapped-gift"
                            data-gift-id={gift.id}
                            aria-label={`Wrapped gift${gift.wrap ? `: ${SIZE_LABELS[gift.wrap.size].toLowerCase()}, ${SHAPE_LABELS[gift.wrap.shape].toLowerCase()}` : ""}`}
                            aria-pressed={selectedId === gift.id}
                            onClick={e => { e.stopPropagation(); select(gift.id); }}
                            transition={{ type: "spring", stiffness: 160, damping: 20 }}
                            // Sized to the gift (a pocket gift is a small target), and only its drawn shape takes taps,
                            // so one gift's see-through corners never cover the gift behind it.
                            className="absolute -translate-x-1/2 -translate-y-[85%] pointer-events-none [&_svg_*]:[pointer-events:visiblePainted]"
                            style={{ left: `${x}%`, top: `${y}%`, zIndex: 10 + i, width: `calc(var(--pile) * ${SIZE_SCALE[gift.wrap?.size ?? "shoebox"]})`, height: `calc(var(--pile) * ${SIZE_SCALE[gift.wrap?.size ?? "shoebox"]})` }}
                        >
                            <motion.div
                                key={shakes[gift.id] ?? 0}
                                initial={false}
                                animate={shakes[gift.id] ? { rotate: [0, -12, 11, -9, 7, -4, 0], x: [0, -3, 3, -2, 2, 0, 0] } : { rotate: 0 }}
                                transition={{ duration: 0.6 }}
                                className="w-full h-full"
                                style={selectedId === gift.id ? { filter: "drop-shadow(0 0 6px #f8b229) drop-shadow(0 0 14px rgba(248,178,41,0.8))" } : undefined}
                            >
                                <WrappedGiftArt look={lookOf(gift.id)} wrap={gift.wrap} className="w-full h-full" fit />
                            </motion.div>
                        </motion.button>
                    ))}

                    {pile.length === 0 && (
                        <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-xs font-bold text-white/90 bg-black/30 rounded-full px-3 py-1">The pile is empty.</p>
                    )}
                </div>
            </LayoutGroup>

            {/* What you can do with the gift you tapped */}
            <div className="min-h-[3.25rem]" aria-live="polite">
                <AnimatePresence mode="wait">
                    {selected ? (
                        <motion.div
                            key={selected.id}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            data-testid="table-actions"
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-2 shadow-sm"
                        >
                            {selected.isUnwrapped ? (
                                <OpenedActions gift={selected} gameState={gameState} playerId={playerId} check={stealCheck(selected)} isFinal={isFinal} onSteal={() => { onSteal(selected.id); setSelectedId(null); }} />
                            ) : (
                                <>
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-gray-800">
                                            {selected.wrap ? `${SIZE_LABELS[selected.wrap.size]} · ${SHAPE_LABELS[selected.wrap.shape]}` : "Wrapped gift"}
                                        </p>
                                        <p className="text-xs text-gray-500" data-testid="table-feel">
                                            {shakeFeel?.giftId === selected.id ? shakeFeel.line : "Shake it to feel how heavy it is."}
                                        </p>
                                    </div>
                                    <div className="flex gap-2">
                                        <button type="button" data-testid="table-shake" disabled={actionsDisabled} onClick={() => onShake(selected.id)} className="btn-secondary !py-1.5 !px-3 text-xs">
                                            <Vibrate className="w-4 h-4" /> Shake
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="table-unwrap"
                                            disabled={!isMyTurn || isFinal || actionsDisabled}
                                            onClick={() => { onUnwrap(selected.id); setSelectedId(null); }}
                                            className="btn-primary !py-1.5 !px-3 text-xs disabled:opacity-50"
                                        >
                                            {isMyTurn && !isFinal ? "Unwrap" : isFinal ? "Final turn" : "Not your turn"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </motion.div>
                    ) : (
                        <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center text-xs text-gray-500 py-3">
                            {isMyTurn
                                ? isFinal ? "Your final choice: tap someone's gift to swap, or keep yours." : "Your turn: tap a gift in the pile to unwrap it, or someone's gift to steal it."
                                : "Tap any gift for a closer look. Shake the wrapped ones."}
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
};

function OpenedActions({ gift, gameState, playerId, check, isFinal, onSteal }: {
    gift: Gift; gameState: GameState; playerId: string | null; check: StealCheck; isFinal: boolean; onSteal: () => void;
}) {
    const owner = gameState.players.find(p => p.id === gift.ownerId);
    return (
        <>
            <div className="min-w-0 flex items-center gap-2">
                <span className="text-2xl" aria-hidden>{giftEmoji(gift)}</span>
                <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-800 break-words [overflow-wrap:anywhere]">{displayGiftText(gift.description)}</p>
                    <p className="text-xs text-gray-500">
                        {owner?.id === playerId ? "Yours" : `${owner?.name ?? "Someone"}'s`} · {gift.stealsLeft > 0 ? `${gift.stealsLeft} steals left` : "locked"}
                    </p>
                </div>
            </div>
            <button type="button" data-testid="table-steal" disabled={!check.can} onClick={onSteal} className="btn-primary !py-1.5 !px-3 text-xs disabled:opacity-50">
                {check.can ? (isFinal ? "Swap" : "Steal") : check.why}
            </button>
        </>
    );
}
