import { useState } from 'react';
import { X } from 'lucide-react';
import { STEALS_PER_GIFT } from '../../shared/protocol';
import { INFO_PATHS } from './InfoPages';

const HIDDEN_KEY = 'white_elephant_lobby_rules_hidden';

/** The rules, short, while everyone waits in the lobby. Closing it keeps it closed on this browser. */
const SHORT_RULES: Array<[string, string]> = [
    ["Take turns", "Open a wrapped gift, or steal one that's already open."],
    ["Robbed?", "You go again right away. You can't take that gift straight back."],
    ["Locked", `After ${STEALS_PER_GIFT} steals, a gift stays where it is.`],
    ["Last word", "At the end, the first player can swap once, or keep their gift."],
];

export const LobbyRules = () => {
    const [hidden, setHidden] = useState(() => {
        try { return localStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; }
    });
    if (hidden) return null;
    const hide = () => {
        setHidden(true);
        try { localStorage.setItem(HIDDEN_KEY, '1'); } catch { /* private mode */ }
    };
    return (
        <section data-testid="lobby-rules" aria-labelledby="lobby-rules-title" className="relative rounded-2xl bg-festive-gold/10 ring-1 ring-festive-gold/40 p-4 pr-10">
            <h3 id="lobby-rules-title" className="font-bold text-gray-900 mb-2">How it works</h3>
            <ol className="space-y-1.5 text-sm text-gray-700">
                {SHORT_RULES.map(([title, body], i) => (
                    <li key={title} className="flex gap-2">
                        <span className="w-5 h-5 shrink-0 mt-px rounded-full bg-festive-red text-white text-[11px] font-bold flex items-center justify-center" aria-hidden>{i + 1}</span>
                        <p><span className="font-bold text-gray-900">{title}</span> {body}</p>
                    </li>
                ))}
            </ol>
            <a href={INFO_PATHS.howToPlay} target="_blank" rel="noopener" className="inline-block mt-3 text-sm font-bold text-festive-red underline underline-offset-2">
                Full rules and a short film
            </a>
            <button type="button" onClick={hide} data-testid="lobby-rules-hide" aria-label="Hide how it works" className="absolute top-2 right-2 p-1.5 rounded-full text-gray-500 hover:bg-black/5">
                <X className="w-4 h-4" aria-hidden />
            </button>
        </section>
    );
};
