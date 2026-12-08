import { useId } from 'react';

/** What each game means, in one line: under the switch on the front page (the demos) and in the lobby (the host's game). */
const GAME_MODE_NOTES: ReadonlyArray<readonly [boolean, string]> = [
    [false, "Everyone takes one turn. At the end of the game, the first player gets one last swap with anyone, then it's over."],
    [true, "After everyone's turn, play comes back the other way: one more move each, Swap ⇄ or Keep, and the first player has the final word."],
];

/**
 * The standard game or boomerang mode: two choices, one lit (a radio group drawn as a pill switch).
 * `testIdPrefix` names the two choices `${prefix}-standard` and `${prefix}-boomerang`.
 */
export const GameModeSwitch = ({ boomerang, onPick, disabled = false, label, testIdPrefix }: {
    boomerang: boolean;
    onPick: (boomerang: boolean) => void;
    disabled?: boolean;
    /** The group's accessible name. */
    label: string;
    testIdPrefix: string;
}) => {
    const name = useId();
    return (
        <div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} className="inline-flex rounded-full border border-gray-200 bg-gray-100 p-0.5">
            {([
                { on: false, suffix: "standard", text: "Standard", icon: null },
                { on: true, suffix: "boomerang", text: "Boomerang", icon: "🪃" },
            ] as const).map(o => (
                <label key={o.suffix} className={`relative ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                    <input
                        type="radio"
                        name={name}
                        data-testid={`${testIdPrefix}-${o.suffix}`}
                        className="peer sr-only"
                        checked={boomerang === o.on}
                        disabled={disabled}
                        onChange={() => onPick(o.on)}
                    />
                    <span className={`flex items-center gap-1 rounded-full px-3 py-1 font-bold transition-colors text-gray-600 ${disabled ? "" : "hover:text-gray-900"} peer-focus-visible:ring-2 peer-focus-visible:ring-festive-gold ${o.on ? "peer-checked:bg-violet-100 peer-checked:text-violet-800 peer-checked:shadow-sm" : "peer-checked:bg-paper peer-checked:text-gray-800 peer-checked:shadow-sm"}`}>
                        {o.icon && <span aria-hidden>{o.icon}</span>}{o.text}
                    </span>
                </label>
            ))}
        </div>
    );
};

/** The picked game's line. Both lines sit in the same spot (the hidden one keeps its room), so switching never moves what's below. */
export const GameModeNote = ({ boomerang, testId, className = "" }: { boomerang: boolean; testId: string; className?: string }) => (
    <p className={`grid text-xs leading-snug text-gray-500 ${className}`} data-testid={testId} aria-live="polite">
        {GAME_MODE_NOTES.map(([on, text]) => (
            <span key={String(on)} className={`[grid-area:1/1] ${boomerang === on ? "" : "invisible"}`} aria-hidden={boomerang !== on}>{text}</span>
        ))}
    </p>
);
