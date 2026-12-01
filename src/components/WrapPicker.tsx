import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';
import { aiIconKey } from '../../shared/aiIcon';
import {
    DEFAULT_WRAP, SHAPE_LABELS, SIZE_LABELS, SOUND_LABELS, WEIGHT_LABELS, WRAP_SHAPES, WRAP_SIZES, WRAP_SOUNDS, WRAP_WEIGHTS,
    guessWrap, sameWrap, soundOf, type Wrap, type WrapHint,
} from '../../shared/wrap';

/**
 * How the giver wraps their gift: size and shape (everyone sees them on the pile), and weight and
 * sound (felt and heard by shaking it). Our guess is filled in and follows the description until the giver changes something;
 * a tiny gift in a huge box is fair game. With a shop link, the product's real size and weight (from
 * the shop's listing) beat our guess from the name.
 */
const WEIGHT_WORDS = { light: "light", medium: "medium-weight", heavy: "heavy" } as const;

export const WrapPicker = ({ description, value, onChange, disabled = false, shopHint }: {
    description: string;
    /** What the shop's listing says (size, shape, weight), when the gift has a link. */
    shopHint?: WrapHint;
    value: Wrap | null;
    onChange: (wrap: Wrap) => void;
    disabled?: boolean;
}) => {
    const { aiWraps, requestAiWrap } = useGame();
    const rule = guessWrap(description);
    // Even when the shop says how big and heavy it is, only the name says what it sounds like.
    const needsAi = !rule.known && description.trim().length >= 4;
    const ai = needsAi ? aiWraps[aiIconKey(description)] ?? undefined : undefined;
    const base = rule.known ? rule.wrap : ai ?? DEFAULT_WRAP;
    const { size, shape, weight } = { ...base, ...shopHint };
    const sound = soundOf(base);
    const guess = useMemo<Wrap>(() => ({ size, shape, weight, sound }), [size, shape, weight, sound]);

    const requestRef = useRef(requestAiWrap);
    useEffect(() => {
        requestRef.current = requestAiWrap;
    });
    useEffect(() => {
        if (!needsAi) return;
        const t = window.setTimeout(() => requestRef.current(description), 900);
        return () => window.clearTimeout(t);
    }, [needsAi, description]);

    const [ownPick, setOwnPick] = useState(false);
    if (ownPick && !description.trim() && !value) setOwnPick(false);
    // A gift that's already saved keeps its wrapping until its description changes.
    const keepForRef = useRef<string | null>(value ? description : null);
    useEffect(() => {
        if (ownPick || !description.trim()) return;
        if (keepForRef.current === description) return;
        keepForRef.current = null;
        if (!sameWrap(value ?? undefined, guess)) onChange(guess);
    }, [ownPick, description, guess, value, onChange]);

    const current = value ?? guess;
    const [editing, setEditing] = useState(false);
    const set = (patch: Partial<Wrap>) => {
        setOwnPick(true);
        onChange({ ...current, ...patch });
    };
    const select = "rounded-lg border border-gray-200 bg-paper px-2 py-1.5 text-sm font-semibold text-gray-700 disabled:opacity-50 min-w-0 w-full";
    // Read as a phrase: "a heavy shoebox · tube or bottle".
    const summary = `${WEIGHT_WORDS[current.weight]} ${SIZE_LABELS[current.size].toLowerCase()} · ${SHAPE_LABELS[current.shape].toLowerCase()} · ${SOUND_LABELS[soundOf(current)].toLowerCase()}`;

    return (
        <div data-testid="wrap-picker" className="text-xs text-gray-500 pl-1">
            {!editing ? (
                <p className="flex flex-wrap items-baseline gap-x-1.5">
                    <span>Wrapped as <span className="font-semibold text-gray-700" data-testid="wrap-summary">{summary}</span></span>
                    {shopHint && sameWrap(current, guess) && <span data-testid="wrap-from-shop">(sized from the shop's listing)</span>}
                    <button
                        type="button"
                        data-testid="wrap-change"
                        disabled={disabled}
                        onClick={() => setEditing(true)}
                        title="Everyone sees the size and shape on the pile. Players shake the gift to feel the weight and hear the sound."
                        className="font-bold text-festive-red underline underline-offset-2 disabled:opacity-50"
                    >
                        Change
                    </button>
                </p>
            ) : (
                <div className="space-y-1.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        <select aria-label="Wrapping size" data-testid="wrap-size" className={select} disabled={disabled} value={current.size} onChange={e => set({ size: e.target.value as Wrap["size"] })}>
                            {WRAP_SIZES.map(s => <option key={s} value={s}>{SIZE_LABELS[s]}</option>)}
                        </select>
                        <select aria-label="Wrapping shape" data-testid="wrap-shape" className={select} disabled={disabled} value={current.shape} onChange={e => set({ shape: e.target.value as Wrap["shape"] })}>
                            {WRAP_SHAPES.map(s => <option key={s} value={s}>{SHAPE_LABELS[s]}</option>)}
                        </select>
                        <select aria-label="How heavy it feels" data-testid="wrap-weight" className={select} disabled={disabled} value={current.weight} onChange={e => set({ weight: e.target.value as Wrap["weight"] })}>
                            {WRAP_WEIGHTS.map(w => <option key={w} value={w}>{WEIGHT_LABELS[w]}</option>)}
                        </select>
                        <select aria-label="What it sounds like shaken" data-testid="wrap-sound" className={select} disabled={disabled} value={soundOf(current)} onChange={e => set({ sound: e.target.value as NonNullable<Wrap["sound"]> })}>
                            {WRAP_SOUNDS.map(s => <option key={s} value={s}>{SOUND_LABELS[s]}</option>)}
                        </select>
                    </div>
                    <p className="flex flex-wrap items-baseline gap-x-1.5">
                        <span>Everyone sees the size and shape. Players shake the gift to feel the weight and hear the sound.</span>
                        <button type="button" onClick={() => setEditing(false)} className="font-bold text-gray-700 underline underline-offset-2">Done</button>
                    </p>
                </div>
            )}
        </div>
    );
};
