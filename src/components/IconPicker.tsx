import { GIFT_ICONS, guessGiftIcon } from '../../shared/giftIcons';

/**
 * The giver picks the icon everyone sees once their gift is opened. Our guess from the description
 * is pre-selected until they choose one themselves ("" = go with the guess).
 */
export const IconPicker = ({ description, value, onChange, disabled = false }: {
    description: string;
    /** The giver's pick, or "" to use our guess. */
    value: string;
    onChange: (icon: string) => void;
    disabled?: boolean;
}) => {
    const guess = guessGiftIcon(description);
    const selected = value || guess;
    const label = GIFT_ICONS.find(([e]) => e === selected)?.[1] ?? "";
    return (
        <div data-testid="icon-picker">
            <p className="text-xs font-bold text-gray-600 mb-1.5">
                Icon <span className="font-normal text-gray-500">(shown when it's opened): {selected} {label}{!value && description.trim() ? " · our guess" : ""}</span>
            </p>
            <div role="radiogroup" aria-label="Gift icon" className="flex flex-wrap gap-1">
                {GIFT_ICONS.map(([emoji, name]) => (
                    <button
                        key={emoji}
                        type="button"
                        role="radio"
                        aria-checked={selected === emoji}
                        aria-label={name}
                        title={name}
                        disabled={disabled}
                        data-testid="icon-option"
                        onClick={() => onChange(emoji === guess && !value ? "" : emoji)}
                        className={`w-9 h-9 rounded-lg text-xl flex items-center justify-center border transition-colors ${selected === emoji
                            ? "border-festive-gold bg-festive-gold/15 ring-2 ring-festive-gold/40"
                            : "border-gray-200 bg-white hover:bg-gray-50"
                            } disabled:opacity-50`}
                    >
                        {emoji}
                    </button>
                ))}
            </div>
        </div>
    );
};
