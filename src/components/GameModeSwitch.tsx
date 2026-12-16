import { useId } from 'react';

/** What each game means, in one line: under the switch on the front page (the demos) and in the lobby (the host's game). */
const GAME_MODE_NOTES: ReadonlyArray<readonly [boolean, string]> = [
    [false, "Everyone takes one turn. At the end of the game, the first player gets one last swap with anyone, then it's over."],
    [true, "After everyone's turn, play comes back the other way: one more move each, Steal or Keep (whoever's robbed goes next), and the first player has the final word."],
];

/** One of a pill switch's two choices. `lit` is the checked colors (Tailwind peer-checked classes). */
type PillOption = { on: boolean; suffix: string; text: string; icon?: string | null; lit: string };

/** Two choices, one lit: a radio group drawn as a pill switch. Each choice is `${testIdPrefix}-${suffix}`. */
export const PillSwitch = ({ value, options, onPick, disabled = false, label, testIdPrefix }: {
    value: boolean;
    options: readonly [PillOption, PillOption];
    onPick: (on: boolean) => void;
    disabled?: boolean;
    /** The group's accessible name. */
    label: string;
    testIdPrefix: string;
}) => {
    const name = useId();
    return (
        <div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} className="inline-flex rounded-full border border-gray-200 bg-gray-100 p-0.5">
            {options.map(o => (
                <label key={o.suffix} className={`relative ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                    <input
                        type="radio"
                        name={name}
                        data-testid={`${testIdPrefix}-${o.suffix}`}
                        className="peer sr-only"
                        checked={value === o.on}
                        disabled={disabled}
                        onChange={() => onPick(o.on)}
                    />
                    <span className={`flex items-center gap-1 rounded-full px-3 py-1 font-bold transition-colors text-gray-600 ${disabled ? "" : "hover:text-gray-900"} peer-focus-visible:ring-2 peer-focus-visible:ring-festive-gold ${o.lit}`}>
                        {o.icon && <span aria-hidden>{o.icon}</span>}{o.text}
                    </span>
                </label>
            ))}
        </div>
    );
};

const PLAIN_LIT = "peer-checked:bg-paper peer-checked:text-gray-800 peer-checked:shadow-sm";

/** The standard game or boomerang mode. The choices are `${testIdPrefix}-standard` and `${testIdPrefix}-boomerang`. */
export const GameModeSwitch = ({ boomerang, ...rest }: {
    boomerang: boolean;
    onPick: (boomerang: boolean) => void;
    disabled?: boolean;
    label: string;
    testIdPrefix: string;
}) => (
    <PillSwitch value={boomerang} options={[
        { on: false, suffix: "standard", text: "Standard", lit: PLAIN_LIT },
        { on: true, suffix: "boomerang", text: "Boomerang", icon: "🪃", lit: "peer-checked:bg-violet-100 peer-checked:text-violet-800 peer-checked:shadow-sm" },
    ]} {...rest} />
);

/** What each own-gift rule means, in one line. */
const OWN_GIFT_NOTES: ReadonlyArray<readonly [boolean, string]> = [
    [false, "You may open or take back the gift you brought, but a swap never hands it back to you."],
    [true, "Nobody opens, steals or swaps for the gift they brought (unless it's the only move left)."],
];

/** The own-gift rule (GameLogic.noOwnGift). The choices are `${testIdPrefix}-allowed` and `${testIdPrefix}-never`. */
export const OwnGiftSwitch = ({ never, ...rest }: {
    never: boolean;
    onPick: (never: boolean) => void;
    disabled?: boolean;
    label: string;
    testIdPrefix: string;
}) => (
    <PillSwitch value={never} options={[
        { on: false, suffix: "allowed", text: "Can take back", lit: PLAIN_LIT },
        { on: true, suffix: "never", text: "Never", lit: "peer-checked:bg-emerald-100 peer-checked:text-emerald-800 peer-checked:shadow-sm" },
    ]} {...rest} />
);

/** Two lines in the same spot (the hidden one keeps its room), so switching never moves what's below. */
const SwitchNote = ({ notes, value, testId, className }: { notes: ReadonlyArray<readonly [boolean, string]>; value: boolean; testId: string; className: string }) => (
    <p className={`grid text-xs leading-snug text-gray-500 ${className}`} data-testid={testId} aria-live="polite">
        {notes.map(([on, text]) => (
            <span key={String(on)} className={`[grid-area:1/1] ${value === on ? "" : "invisible"}`} aria-hidden={value !== on}>{text}</span>
        ))}
    </p>
);

/** The picked own-gift rule's line. */
export const OwnGiftNote = ({ never, testId, className = "" }: { never: boolean; testId: string; className?: string }) => (
    <SwitchNote notes={OWN_GIFT_NOTES} value={never} testId={testId} className={className} />
);

/** The picked game's line. Both lines sit in the same spot (the hidden one keeps its room), so switching never moves what's below. */
export const GameModeNote = ({ boomerang, testId, className = "" }: { boomerang: boolean; testId: string; className?: string }) => (
    <SwitchNote notes={GAME_MODE_NOTES} value={boomerang} testId={testId} className={className} />
);
