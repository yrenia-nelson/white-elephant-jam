import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { GIFT_ICONS, MYSTERY_ICON, guessGiftIcon, suggestGiftIcons } from '../../shared/giftIcons';
import { emojiForDescription, isSingleEmoji, loadEmojiIndex, searchEmoji, type EmojiEntry } from './emojiIndex';
import { useGame } from '../context/GameContext';
import { aiIconKey } from '../../shared/aiIcon';

const curatedLabel = (emoji: string) => GIFT_ICONS.find(([e]) => e === emoji)?.[1];

/**
 * The gift's icon sits right on the description field, like a status emoji: [🎸] electric guitar strings.
 * Our guess is pre-selected; tapping the icon opens a compact panel (search every emoji, suggestions,
 * quick picks). The icon is shown to everyone once the gift is opened.
 */
export const IconPicker = ({ description, value, onChange, disabled = false, children }: {
    description: string;
    /** The giver's pick, or "" to use our guess. */
    value: string;
    onChange: (icon: string) => void;
    disabled?: boolean;
    /** The description input, laid out next to the icon button. */
    children: ReactNode;
}) => {
    const { aiIcons, requestAiIcon } = useGame();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const searchRef = useRef<HTMLInputElement>(null);
    const iconButtonRef = useRef<HTMLButtonElement>(null);
    // Every emoji, searchable: fetched (~90 KB, once) when there's something to suggest from.
    const [index, setIndex] = useState<EmojiEntry[] | null>(null);
    const wantIndex = open || description.trim().length >= 4;
    useEffect(() => {
        if (!wantIndex || index) return;
        let alive = true;
        loadEmojiIndex().then(i => { if (alive) setIndex(i); }).catch(() => undefined);
        return () => { alive = false; };
    }, [wantIndex, index]);
    useEffect(() => {
        if (open) searchRef.current?.focus({ preventScroll: true });
    }, [open]);

    const labelOf = (emoji: string) => curatedLabel(emoji) ?? index?.find(e => e.emoji === emoji)?.label ?? "";
    const ruleGuess = guessGiftIcon(description);
    const nameMatches = index ? emojiForDescription(index, description) : [];
    // Nothing from our rules or the emoji names: ask the model (once the giver stops typing).
    const needsAi = ruleGuess === MYSTERY_ICON && !!index && nameMatches.length === 0 && description.trim().length >= 4;
    // (Only ones in the emoji index: it leaves out emoji too new for many devices to show.)
    const aiChoices = needsAi ? (aiIcons[aiIconKey(description)] ?? []).filter(e => e !== MYSTERY_ICON && index!.some(x => x.emoji === e)) : [];
    // Best effort: our rule, else the emoji names, else the model's first pick, else the plain gift box.
    const guess = ruleGuess !== MYSTERY_ICON ? ruleGuess : nameMatches[0] ?? aiChoices[0] ?? MYSTERY_ICON;
    const guessByAi = guess !== MYSTERY_ICON && guess === aiChoices[0];
    const selected = value || guess;
    const suggestions = [...new Set([
        ...aiChoices,
        ...suggestGiftIcons(description),
        // Emoji whose names share a word are only worth offering when our rules didn't know the gift
        // ("bottle of wine" shouldn't suggest a baby bottle).
        ...(ruleGuess === MYSTERY_ICON ? nameMatches : []),
    ])].filter(e => e !== selected).slice(0, 5);
    const typedEmoji = isSingleEmoji(query) ? query.trim() : null;
    const requestRef = useRef(requestAiIcon);
    useEffect(() => {
        requestRef.current = requestAiIcon;
    });
    useEffect(() => {
        if (!needsAi) return;
        const t = window.setTimeout(() => requestRef.current(description), 900);
        return () => window.clearTimeout(t);
    }, [needsAi, description]);
    // The guess is worked out here, so hand it to the form: the gift is saved with what the giver saw.
    // Once the giver picks one themselves, it stays (until the form is cleared for the next gift).
    // A saved icon that isn't our rule's guess was the giver's pick (or the guess they saw): it stays, even
    // after a reload, instead of quietly turning back into the guess.
    const [ownPick, setOwnPick] = useState(() => !!value && value !== guessGiftIcon(description));
    const cleared = !description.trim() && !value;
    if (ownPick && cleared) setOwnPick(false);
    useEffect(() => {
        if (ownPick) return;
        const next = guess === ruleGuess ? "" : guess; // "" already means the rule's guess
        if (next !== value) onChange(next);
    }, [ownPick, guess, ruleGuess, value, onChange]);
    const results = query.trim() && index ? searchEmoji(index, query).map(e => e.emoji) : null;

    const pick = (emoji: string) => {
        setOwnPick(true);
        onChange(emoji === ruleGuess && guess === ruleGuess ? "" : emoji);
        setOpen(false);
        setQuery("");
        iconButtonRef.current?.focus({ preventScroll: true });
    };
    // Closing without a pick (the X, or Escape): back to the icon button, nothing else changes.
    const close = () => {
        setOpen(false);
        setQuery("");
        iconButtonRef.current?.focus({ preventScroll: true });
    };
    const iconButton = (emoji: string, size: "sm" | "md" = "md") => (
        <button
            key={emoji}
            type="button"
            role="radio"
            aria-checked={selected === emoji}
            aria-label={labelOf(emoji) || emoji}
            title={labelOf(emoji)}
            disabled={disabled}
            data-testid="icon-option"
            onClick={() => pick(emoji)}
            className={`${size === "sm" ? "w-8 h-8 text-lg" : "w-9 h-9 text-xl"} rounded-lg flex items-center justify-center transition-colors ${selected === emoji
                ? "bg-festive-gold/20 ring-2 ring-festive-gold"
                : "hover:bg-gray-100"
                } disabled:opacity-50`}
        >
            {emoji}
        </button>
    );

    return (
        <div data-testid="icon-picker" className="space-y-1.5">
            <div className="flex items-stretch gap-2">
                <button
                    ref={iconButtonRef}
                    type="button"
                    data-testid="icon-change"
                    aria-label={`Gift icon: ${labelOf(selected) || selected}${ownPick ? "" : guessByAi ? " (AI guess)" : " (our guess)"}. Everyone sees it when someone opens the gift. Change it`}
                    title="Everyone sees this icon when someone opens your gift. Tap it for other icons."
                    aria-expanded={open}
                    disabled={disabled}
                    onClick={() => setOpen(v => !v)}
                    className={`shrink-0 w-14 rounded-xl border-2 text-3xl flex items-center justify-center transition-colors ${open ? "border-festive-gold bg-festive-gold/10" : "border-gray-200 bg-paper hover:border-festive-gold/60"} disabled:opacity-50`}
                >
                    <span data-testid="icon-current">{selected}</span>
                </button>
                <div className="flex-1 min-w-0">{children}</div>
            </div>

            <AnimatePresence initial={false}>
                {open && (
                    <motion.div
                        key="panel"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.15 }}
                        className="rounded-2xl border border-gray-200 bg-paper shadow-lg p-2 space-y-2"
                        data-testid="icon-panel"
                        // Escape closes just this panel (not a form it sits in, like Add someone yourself).
                        onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}
                    >
                        <div className="flex items-center gap-2">
                            <label className="flex-1 min-w-0 flex items-center gap-2 rounded-xl bg-gray-50 px-2.5">
                                <Search className="w-4 h-4 text-gray-500 shrink-0" aria-hidden />
                                <input
                                    ref={searchRef}
                                    data-testid="icon-search"
                                    className="flex-1 min-w-0 py-2 text-sm bg-transparent"
                                    placeholder="Search any emoji…"
                                    value={query}
                                    onChange={e => setQuery(e.target.value)}
                                    aria-label="Search icons"
                                />
                            </label>
                            <button type="button" onClick={close} aria-label="Close" data-testid="icon-close" className="shrink-0 w-9 h-9 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100">
                                <X className="w-4 h-4" aria-hidden />
                            </button>
                        </div>

                        <div className="max-h-56 overflow-y-auto space-y-2 pr-0.5">
                            {typedEmoji ? (
                                <div role="radiogroup" aria-label="Your emoji" className="flex items-center gap-2">
                                    {iconButton(typedEmoji)}
                                    <span className="text-xs text-gray-500">Use the emoji you typed</span>
                                </div>
                            ) : results ? (
                                <div role="radiogroup" aria-label="Matching emoji" className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                                    {results.length
                                        ? results.map(e => iconButton(e))
                                        : <p className="col-span-full text-xs text-gray-500 py-1">No match. Try another word, or paste any emoji.</p>}
                                </div>
                            ) : (
                                <>
                                    {suggestions.length > 0 && (
                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 px-1 mb-0.5">Suggested</p>
                                            <div role="radiogroup" aria-label="Suggested icons" className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                                                {[...suggestions, ...(selected === MYSTERY_ICON ? [] : [MYSTERY_ICON])].map(e => iconButton(e))}
                                            </div>
                                        </div>
                                    )}
                                    <div>
                                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500 px-1 mb-0.5">Quick picks</p>
                                        <div role="radiogroup" aria-label="Quick picks" className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                                            {GIFT_ICONS.map(([emoji]) => iconButton(emoji))}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
};
