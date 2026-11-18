import { useEffect, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';
import { aiIconKey } from '../../shared/aiIcon';
import {
    DEFAULT_WRAP, SHAPE_LABELS, SIZE_LABELS, WEIGHT_LABELS, WRAP_SHAPES, WRAP_SIZES, WRAP_WEIGHTS,
    guessWrap, sameWrap, type Wrap,
} from '../../shared/wrap';
import { WrappedGiftArt } from './GiftArt';
import { giftLookAt } from './giftLook';

/**
 * How the giver wraps their gift: size and shape (everyone sees them on the pile) and weight (felt by
 * shaking it). Our guess is filled in and follows the description until the giver changes something;
 * a tiny gift in a huge box is fair game.
 */
export const WrapPicker = ({ description, value, onChange, disabled = false }: {
    description: string;
    value: Wrap | null;
    onChange: (wrap: Wrap) => void;
    disabled?: boolean;
}) => {
    const { aiWraps, requestAiWrap } = useGame();
    const rule = guessWrap(description);
    const needsAi = !rule.known && description.trim().length >= 4;
    const ai = needsAi ? aiWraps[aiIconKey(description)] ?? undefined : undefined;
    const guess = rule.known ? rule.wrap : ai ?? DEFAULT_WRAP;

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
    const set = (patch: Partial<Wrap>) => {
        setOwnPick(true);
        onChange({ ...current, ...patch });
    };
    const select = "rounded-lg border border-gray-200 bg-white px-1.5 py-1 text-xs font-semibold text-gray-700 disabled:opacity-50 min-w-0";

    return (
        <div data-testid="wrap-picker" className="flex items-center gap-2 rounded-xl bg-gray-50 px-2 py-1.5">
            <WrappedGiftArt look={giftLookAt(3)} wrap={current} className="w-11 h-11 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-gray-500 mr-0.5">Wrapped as</span>
                    <select aria-label="Wrapping size" data-testid="wrap-size" className={select} disabled={disabled} value={current.size} onChange={e => set({ size: e.target.value as Wrap["size"] })}>
                        {WRAP_SIZES.map(s => <option key={s} value={s}>{SIZE_LABELS[s]}</option>)}
                    </select>
                    <select aria-label="Wrapping shape" data-testid="wrap-shape" className={select} disabled={disabled} value={current.shape} onChange={e => set({ shape: e.target.value as Wrap["shape"] })}>
                        {WRAP_SHAPES.map(s => <option key={s} value={s}>{SHAPE_LABELS[s]}</option>)}
                    </select>
                    <select aria-label="How heavy it feels" data-testid="wrap-weight" className={select} disabled={disabled} value={current.weight} onChange={e => set({ weight: e.target.value as Wrap["weight"] })}>
                        {WRAP_WEIGHTS.map(w => <option key={w} value={w}>{WEIGHT_LABELS[w]}</option>)}
                    </select>
                </div>
                <p className="text-[10px] text-gray-500 leading-snug">
                    {!ownPick && description.trim() ? "Our guess. " : ""}Everyone sees the size and shape; they shake it to feel the weight.
                </p>
            </div>
        </div>
    );
};
