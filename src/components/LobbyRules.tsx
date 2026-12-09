import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { STEALS_PER_GIFT } from '../../shared/protocol';
import { INFO_PATHS } from './infoPaths';
import { WatchFilmButton } from './FilmDialog';
import { boomerangRules } from './boomerangMode';

/** Remembers that you folded it away (the old key is from when closing it hid it for good). */
const CLOSED_KEY = 'white_elephant_lobby_rules_closed';
const OLD_HIDDEN_KEY = 'white_elephant_lobby_rules_hidden';

/** The rules, short, while everyone waits in the lobby. It folds away, and opens again with one click. */
const shortRules = (stealsPerGift: number, boomerang = false, noOwnGift = false): Array<[string, string]> => [
    ["Take turns", "Open a wrapped gift, or steal one that's already open."],
    ["Robbed?", "You go again right away. You can't take that gift straight back."],
    ["Locked", stealsPerGift === 1 ? "After 1 steal, a gift stays where it is." : `After ${stealsPerGift} steals, a gift stays where it is.`],
    // Boomerang mode: the way back takes the place of the first player's last word (they get it at its end).
    ...(boomerang ? boomerangRules() : [["Last word", "At the end, the first player can swap once, or keep their gift."] as [string, string]]),
    ...(noOwnGift ? [["Not your own", "Nobody opens, steals or swaps for the gift they brought."] as [string, string]] : []),
];

export const LobbyRules = ({ stealsPerGift = STEALS_PER_GIFT, boomerang = false, noOwnGift = false }: { stealsPerGift?: number; boomerang?: boolean; noOwnGift?: boolean }) => {
    const [open, setOpen] = useState(() => {
        try { return localStorage.getItem(CLOSED_KEY) !== '1' && localStorage.getItem(OLD_HIDDEN_KEY) !== '1'; } catch { return true; }
    });
    const onToggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
        const now = e.currentTarget.open;
        if (now === open) return;
        setOpen(now);
        try {
            if (now) localStorage.removeItem(CLOSED_KEY); else localStorage.setItem(CLOSED_KEY, '1');
            localStorage.removeItem(OLD_HIDDEN_KEY);
        } catch { /* private mode */ }
    };
    return (
        <details data-testid="lobby-rules" open={open} onToggle={onToggle} className="group rounded-2xl bg-festive-gold/10 ring-1 ring-festive-gold/40">
            {/* No heading inside summary: screen readers expose summary as a button and drop it. */}
            <summary data-testid="lobby-rules-toggle" className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-1.5 px-4 py-3 cursor-pointer select-none font-bold text-gray-900 rounded-2xl hover:bg-black/5">
                <ChevronRight className="w-4 h-4 shrink-0 text-festive-red transition-transform motion-reduce:transition-none group-open:rotate-90" aria-hidden />
                How it works
            </summary>
            <div className="px-4 pb-4">
                <ol className="space-y-1.5 text-sm text-gray-700">
                    {shortRules(stealsPerGift, boomerang, noOwnGift).map(([title, body], i) => (
                        <li key={title} className="flex gap-2">
                            <span className="w-5 h-5 shrink-0 mt-px rounded-full bg-festive-red text-white text-xs font-bold flex items-center justify-center" aria-hidden>{i + 1}</span>
                            <p><span className="font-bold text-gray-900">{title}</span> {body}</p>
                        </li>
                    ))}
                </ol>
                <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-base">
                    <WatchFilmButton testId="lobby-watch-film" className="py-2 -my-2 font-bold text-festive-red underline underline-offset-2">
                        New here? Watch how it works
                    </WatchFilmButton>
                    <a href={INFO_PATHS.howToPlay} target="_blank" rel="noopener" className="py-2 -my-2 font-bold text-festive-red underline underline-offset-2">
                        Full rules
                    </a>
                </p>
            </div>
        </details>
    );
};
