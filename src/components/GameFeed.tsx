import { AnimatePresence, motion } from 'framer-motion';
import type { GameEvent, GameEventType, GameState } from '../../shared/protocol';
import { displayGiftText } from '../../shared/text';
import { KINDS } from './logKinds';
import { playerColor } from './playerColor';
import { giftPhrase } from './stealBeats';

/** The moves the feed shows (the log has everything else). */
const FEED_TYPES = new Set<GameEventType>([
    'STARTED', 'FORCE_STARTED', 'UNWRAPPED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL',
    'TIMED_OUT', 'TURN_DEFERRED', 'FORCED_NEXT_TURN', 'UNDONE',
]);
/** How many of the latest moves stay up. */
export const GAME_FEED_MAX = 4;

/**
 * What a move said, with the gift named: worked out once, when the move is the newest one (the gift is
 * where that move put it), and remembered by event id. Moves from before the page loaded keep the
 * game's own words, since by now their gift may have moved on.
 */
const named = new Map<string, string>();
const plain = (m: string) => m.replace(/\.$/, '');

function lineFor(e: GameEvent, newest: boolean, state: GameState): string {
    const known = named.get(e.id);
    if (known) return known;
    if (!newest || !e.actorId) return plain(e.message);
    return namedLine(e, state) ?? plain(e.message);
}

function namedLine(e: GameEvent, state: GameState): string | null {
    const held = state.gifts.find(g => g.ownerId === e.actorId && g.isUnwrapped);
    const who = state.players.find(p => p.id === e.actorId)?.name;
    let line: string | null = null;
    if (held && who && e.type === 'UNWRAPPED') line = `${who} opened ${giftPhrase(displayGiftText(held.description))}`;
    if (held && who && e.type === 'STOLEN') {
        const from = /from (.+)\.$/.exec(e.message)?.[1];
        line = `${who} stole ${giftPhrase(displayGiftText(held.description))}${from ? ` from ${from}` : ''}`;
    }
    if (line) named.set(e.id, line);
    return line;
}

/** Your own moves read "You …" (and "from you"), as the turn order and the seats call you. */
function asYou(line: string, e: GameEvent, state: GameState, playerId: string | null | undefined): string {
    if (!playerId) return line;
    const me = state.players.find(p => p.id === playerId)?.name;
    if (!me) return line;
    let out = line;
    if (e.actorId === playerId && out.startsWith(`${me} `)) out = `You ${out.slice(me.length + 1)}`;
    if (out.endsWith(` from ${me}`)) out = `${out.slice(0, -me.length)}you`;
    return out;
}

/**
 * The game's activity feed, like a game HUD: the last few moves in the table's top-right corner, straight
 * on the picture (no box), newest on top and the older ones fainter. It stays up (the full log is beside
 * the table); a new move slides in at the top. On a phone the picture has no corner to spare (the far
 * seats' name tags sit there), so it's a plain list just under the table instead (older lines in a
 * lighter grey there, not faded: faded text on the page is too faint to read). `className` places it
 * from `sm` up.
 */
export const GameFeed = ({ gameState, playerId, className = '' }: { gameState: GameState; playerId?: string | null; className?: string }) => {
    const moves = (gameState.events ?? []).filter(e => FEED_TYPES.has(e.type)).slice(-GAME_FEED_MAX);
    const newestId = moves.at(-1)?.id;
    const items = moves.map(e => ({ e, text: asYou(lineFor(e, e.id === newestId, gameState), e, gameState, playerId) })).reverse();
    if (items.length === 0) return null;
    return (
        <ol data-testid="game-feed" aria-hidden className={`flex flex-col items-start sm:items-end gap-1 max-w-full sm:max-w-[60%] pointer-events-none ${className}`}>
            <AnimatePresence initial={false}>
                {items.map(({ e, text }, i) => {
                    const Icon = KINDS[e.type]?.icon;
                    const who = e.actorId ? gameState.players.findIndex(p => p.id === e.actorId) : -1;
                    return (
                        <motion.li
                            key={e.id}
                            data-testid="game-feed-item"
                            data-type={e.type}
                            layout
                            initial={{ opacity: 0, x: 24 }}
                            animate={{ opacity: Math.max(0.7, 1 - i * 0.15), x: 0 }}
                            exit={{ opacity: 0, transition: { duration: 0.3 } }}
                            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                            className={`flex max-w-full min-w-0 items-center gap-1.5 text-left sm:text-right text-sm font-bold max-sm:!opacity-100 ${i === 0 ? "text-gray-800" : "text-gray-600"} sm:text-white sm:[text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_8px_rgba(0,0,0,0.75),0_0_14px_rgba(0,0,0,0.45)]`}
                        >
                            <span className="min-w-0 truncate">{text}</span>
                            {Icon && <Icon className="w-4 h-4 shrink-0 sm:drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]" />}
                            {who >= 0 && <span aria-hidden className="w-2 h-2 rounded-full shrink-0 ring-1 ring-black/40" style={{ background: playerColor(who) }} />}
                        </motion.li>
                    );
                })}
            </AnimatePresence>
        </ol>
    );
};
