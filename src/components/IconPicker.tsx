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

    const aiSuggestionFor = (d: string) => {
        const icon = aiIcons[aiIconKey(d)];
        return icon && icon !== MYSTERY_ICON ? icon : undefined;
    };
    const labelOf = (emoji: string) => curatedLabel(emoji) ?? index?.find(e => e.emoji === emoji)?.label ?? "";
    const guess = guessGiftIcon(description);
    const selected = value || guess;
    const suggestions = [...new Set([
        ...suggestGiftIcons(description),
        ...(index ? emojiForDescription(index, description) : []),
        ...(aiSuggestionFor(description) ? [aiSuggestionFor(description)!] : []),
    ])].filter(e => e !== selected).slice(0, 5);
    const typedEmoji = isSingleEmoji(query) ? query.trim() : null;
    // Nothing from our rules or the emoji names: ask the model (once the giver stops typing).
    const nameMatch = index ? emojiForDescription(index, description, 1)[0] : undefined;
    const needsAi = !value && guess === MYSTERY_ICON && !!index && !nameMatch && description.trim().length >= 4;
    const requestRef = useRef(requestAiIcon);
    useEffect(() => {
        requestRef.current = requestAiIcon;
    });
    useEffect(() => {
        if (!needsAi) return;
        const t = window.setTimeout(() => requestRef.current(description), 900);
        return () => window.clearTimeout(t);
    }, [needsAi, description]);
    const aiIcon = aiIcons[aiIconKey(description)];
    const aiSuggestion = needsAi && aiIcon && aiIcon !== MYSTERY_ICON ? aiIcon : undefined;
    const results = query.trim() && index ? searchEmoji(index, query).map(e => e.emoji) : null;
    const hasText = description.trim().length > 0;

    const pick = (emoji: string) => {
        onChange(emoji === guess && !value ? "" : emoji);
        setOpen(false);
        setQuery("");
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
                    type="button"
                    data-testid="icon-change"
                    aria-label={`Gift icon: ${labelOf(selected) || selected}. Change it`}
                    aria-expanded={open}
                    disabled={disabled}
                    onClick={() => setOpen(v => !v)}
                    className={`shrink-0 w-14 rounded-xl border-2 text-3xl flex items-center justify-center transition-colors ${open ? "border-festive-gold bg-festive-gold/10" : "border-gray-200 bg-white hover:border-festive-gold/60"} disabled:opacity-50`}
                >
                    <span data-testid="icon-current">{selected}</span>
                </button>
                <div className="flex-1 min-w-0">{children}</div>
            </div>

            {hasText && !open && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-1 text-xs text-gray-500">
                    <span>
                        <span className="font-semibold text-gray-700">{labelOf(selected) || "Your icon"}</span>
                        {!value ? " · our guess" : ""} · shown when it's opened
                    </span>
                    {aiSuggestion && (
                        <button
                            type="button"
                            data-testid="icon-ai-suggestion"
                            disabled={disabled}
                            onClick={() => pick(aiSuggestion)}
                            title="Suggested by AI from your description"
                            className="inline-flex items-center gap-1 rounded-lg border border-festive-gold/50 bg-white px-2 py-0.5 font-bold text-gray-700 hover:bg-festive-gold/10"
                        >
                            ✨ Use {aiSuggestion}?
                        </button>
                    )}
                    {!aiSuggestion && suggestions.length > 0 && (
                        <span className="flex items-center gap-0.5" data-testid="icon-suggestions">
                            <span className="text-gray-400">or</span>
                            {suggestions.slice(0, 3).map(e => iconButton(e, "sm"))}
                        </span>
                    )}
                </div>
            )}

            <AnimatePresence initial={false}>
                {open && (
                    <motion.div
                        key="panel"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.15 }}
                        className="rounded-2xl border border-gray-200 bg-white shadow-lg p-2 space-y-2"
                        data-testid="icon-panel"
                    >
                        <div className="flex items-center gap-2">
                            <label className="flex-1 min-w-0 flex items-center gap-2 rounded-xl bg-gray-50 px-2.5">
                                <Search className="w-4 h-4 text-gray-400 shrink-0" />
                                <input
                                    ref={searchRef}
                                    data-testid="icon-search"
                                    className="flex-1 min-w-0 py-2 text-sm outline-none bg-transparent"
                                    placeholder="Search any emoji…"
                                    value={query}
                                    onChange={e => setQuery(e.target.value)}
                                    aria-label="Search icons"
                                />
                            </label>
                            <button type="button" onClick={() => { setOpen(false); setQuery(""); }} aria-label="Close" className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100">
                                <X className="w-4 h-4" />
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
                                        : <p className="col-span-full text-xs text-gray-400 py-1">No match. Try another word, or paste any emoji.</p>}
                                </div>
                            ) : (
                                <>
                                    {suggestions.length > 0 && (
                                        <div>
                                            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400 px-1 mb-0.5">Suggested</p>
                                            <div role="radiogroup" aria-label="Suggested icons" className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                                                {[...suggestions, ...(selected === MYSTERY_ICON ? [] : [MYSTERY_ICON])].map(e => iconButton(e))}
                                            </div>
                                        </div>
                                    )}
                                    <div>
                                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400 px-1 mb-0.5">Quick picks</p>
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
