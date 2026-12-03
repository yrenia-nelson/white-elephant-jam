import { useEffect, useMemo, useRef, useState } from 'react';
import { useGame } from '../context/GameContext';
import { aiIconKey } from '../../shared/aiIcon';
import {
    DEFAULT_WRAP, PICK_SHAPES, SACK_SIZES, SHAPE_LABELS, SIZE_LABELS, SOUND_LABELS, WEIGHT_LABELS, WRAP_SIZES, WRAP_SOUNDS, WRAP_WEIGHTS,
    asIouCard, guessInside, guessWrap, sameWrap, shapeWord, soundOf, tooBigToBring, type Wrap, type WrapHint, type WrapShape, type WrapSize,
} from '../../shared/wrap';

/**
 * How the giver wraps their gift: size and shape (everyone sees them on the pile), and weight and
 * sound (felt and heard by shaking it). Our guess is filled in and follows the description until the giver changes something;
 * a tiny gift in a huge box is fair game. With a shop link, the product's real size and weight (from
 * the shop's listing) beat our guess from the name.
 */
const WEIGHT_WORDS = { light: "light", medium: "medium-weight", heavy: "heavy" } as const;
const isSackSize = (size: WrapSize) => (SACK_SIZES as readonly string[]).includes(size);
/** A paper sack is for small gifts: a bigger one goes in a gift bag. */
const fitShape = (shape: WrapShape, size: WrapSize): WrapShape => (shape === 'sack' && !isSackSize(size) ? 'bag' : shape);
const smallest = (a: WrapSize, b: WrapSize) => (WRAP_SIZES.indexOf(a) <= WRAP_SIZES.indexOf(b) ? a : b);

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
    // Big things come in boxes of all shapes (a kayak's long, a stand mixer's tall): ask the AI what
    // shape, even with a shop link (its measurements, when clear about the shape, still win).
    const bigGift = ['big', 'huge'].includes(shopHint?.size ?? rule.wrap.size);
    // Even when the shop says how big and heavy it is, only the name says what it sounds like.
    const needsAi = (!rule.known || bigGift) && description.trim().length >= 4;
    const ai = needsAi ? aiWraps[aiIconKey(description)] ?? undefined : undefined;
    const base = rule.known ? rule.wrap : ai ?? DEFAULT_WRAP;
    const size = shopHint?.size ?? base.size, weight = shopHint?.weight ?? base.weight;
    const rawShape = shopHint?.shape ?? (bigGift && ai ? ai.shape : base.shape);
    const shape = fitShape(rawShape, size);
    const sound = soundOf(base);
    const insideSize = shopHint?.inside?.size, insideShape = shopHint?.inside?.shape;
    const guess = useMemo<Wrap>(() => {
        const inside = insideSize && insideShape ? { size: smallest(insideSize, size), shape: insideShape } : guessInside(description, { size, shape });
        const wrap: Wrap = { size, shape, weight, sound, ...(inside ? { inside } : {}) };
        // Far too big to bring (a kayak): it goes on the pile as an IOU card, the real thing inside.
        return tooBigToBring(wrap) ? asIouCard(wrap) : wrap;
    }, [size, shape, weight, sound, insideSize, insideShape, description]);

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
    // "Auto" while it's our guess (box-in-a-box aside: that's a toggle of its own).
    const isAuto = sameWrap(current, { ...guess, ...(current.nested ? { nested: true } : {}) });
    const [editing, setEditing] = useState(false);
    const set = (patch: Partial<Wrap>) => {
        setOwnPick(true);
        const next: Wrap = { ...current, ...patch };
        next.shape = fitShape(next.shape, next.size);
        // An IOU card made bigger: they're bringing the real thing after all.
        if (next.shape === 'card' && next.size !== 'pocket') next.shape = current.inside?.shape ?? 'box';
        // What's inside follows: the product's box from the shop, or a little box in a bag (our guess).
        const inside = next.shape === 'card' ? current.inside ?? guess.inside
            : guess.inside && shopHint?.inside && guess.shape !== 'card' ? { ...guess.inside, size: smallest(guess.inside.size, next.size) } : guessInside(description, next);
        if (inside) next.inside = inside;
        else delete next.inside;
        if (next.size === 'pocket') delete next.nested;
        onChange(next);
    };
    const backToAuto = () => {
        setOwnPick(false);
        onChange({ ...guess, ...(current.nested && guess.size !== 'pocket' ? { nested: true as const } : {}) });
    };
    const select = "rounded-lg border border-gray-200 bg-paper px-2 py-1.5 text-sm font-semibold text-gray-700 disabled:opacity-50 min-w-0 w-full";
    // Read as a phrase: "a heavy shoebox · tube or bottle".
    const summary = `${WEIGHT_WORDS[current.weight]} ${SIZE_LABELS[current.size].toLowerCase()} · ${shapeWord(current.shape)} · ${SOUND_LABELS[soundOf(current)].toLowerCase()}${current.nested ? ' · box in a box' : ''}`;
    // The shapes to pick from: ours, plus whatever shape it has now (one only our guess makes, say).
    const shapes: WrapShape[] = (PICK_SHAPES as readonly WrapShape[]).includes(current.shape) ? [...PICK_SHAPES] : [...PICK_SHAPES, current.shape];

    return (
        <div data-testid="wrap-picker" className="text-xs text-gray-500 pl-1">
            {current.shape === 'card' && (
                <p data-testid="wrap-iou" className="mb-1 rounded-md bg-amber-50 px-2 py-1 text-amber-900">
                    🎟️ This looks huge{current.inside ? ` (a ${SIZE_LABELS[current.inside.size].toLowerCase()} ${shapeWord(current.inside.shape)})` : ''}, so it goes on the pile as an <b>IOU card</b>: whoever opens it finds a card, and the real thing comes later.
                </p>
            )}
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
                        <select aria-label="Wrapping shape" data-testid="wrap-shape" className={select} disabled={disabled} value={isAuto ? 'auto' : current.shape}
                            onChange={e => (e.target.value === 'auto' ? backToAuto() : set({ shape: e.target.value as Wrap["shape"] }))}>
                            <option value="auto">Auto: {shapeWord(guess.shape)}</option>
                            {shapes.map(s => (
                                <option key={s} value={s} disabled={s === 'sack' && !isSackSize(current.size)}>
                                    {SHAPE_LABELS[s]}{s === 'sack' && !isSackSize(current.size) ? ' (small gifts only)' : ''}
                                </option>
                            ))}
                        </select>
                        <select aria-label="How heavy it feels" data-testid="wrap-weight" className={select} disabled={disabled} value={current.weight} onChange={e => set({ weight: e.target.value as Wrap["weight"] })}>
                            {WRAP_WEIGHTS.map(w => <option key={w} value={w}>{WEIGHT_LABELS[w]}</option>)}
                        </select>
                        <select aria-label="What it sounds like shaken" data-testid="wrap-sound" className={select} disabled={disabled} value={soundOf(current)} onChange={e => set({ sound: e.target.value as NonNullable<Wrap["sound"]> })}>
                            {WRAP_SOUNDS.map(s => <option key={s} value={s}>{SOUND_LABELS[s]}</option>)}
                        </select>
                    </div>
                    <label className="flex items-center gap-1.5" title="They unwrap a big box and find a small one inside.">
                        <input type="checkbox" data-testid="wrap-nested" disabled={disabled || current.size === 'pocket'} checked={!!current.nested}
                            onChange={e => set(e.target.checked ? { nested: true } : { nested: undefined })} />
                        <span>Box in a box: they unwrap it and find a small box inside</span>
                    </label>
                    <p className="flex flex-wrap items-baseline gap-x-1.5">
                        <span>Everyone sees the size and shape. Players shake the gift to feel the weight and hear the sound.</span>
                        <button type="button" onClick={() => setEditing(false)} className="font-bold text-gray-700 underline underline-offset-2">Done</button>
                    </p>
                </div>
            )}
        </div>
    );
};
