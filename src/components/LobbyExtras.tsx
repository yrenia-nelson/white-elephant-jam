import { useEffect, useRef, useState } from 'react';
import { MAX_BUDGET_LEN, MAX_GIFT_DESC_LEN, MAX_NOTES_LEN, MAX_PLAYER_NAME_LEN, sanitizeGiftDescription, sanitizePlayerName } from '../../shared/text';
import { STEALS_PER_GIFT, STEALS_PER_GIFT_OPTIONS, stealsPerGiftOf, type DetailsField, type GameState } from '../../shared/protocol';
import { useServerClock } from './useServerClock';
import { TopicEditor } from './TopicBanner';
import { IconPicker } from './IconPicker';
import { WrapPicker } from './WrapPicker';
import type { Wrap } from '../../shared/wrap';
import type { GameAction } from '../context/GameContext';
import { BOOMERANG } from './boomerangMode';
import { GameModeNote, GameModeSwitch, OwnGiftNote, OwnGiftSwitch } from './GameModeSwitch';

const SYNC_DELAY_MS = 300;
const FIELD_LABELS: Record<DetailsField, string> = { budget: "Budget", notes: "How gifts get handed over", topic: "Topic" };
const stealsWord = (n: number) => `${n} steal${n === 1 ? "" : "s"}`;

/**
 * Hosts pick how many steals a gift can take before it locks (lobby only: the server refuses it later).
 * Everyone else sees the number in "How it works" (and here, when it isn't the usual one).
 */
const StealLimitSelect = ({ gameState, disabled, sendAction }: { gameState: GameState; disabled: boolean; sendAction: (action: GameAction) => void }) => {
    const value = stealsPerGiftOf(gameState);
    const locked = gameState.status !== "LOBBY";
    return (
        <label className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center text-sm font-bold text-gray-600">
            Gifts lock after
            <select
                data-testid="steals-per-gift"
                className="rounded-lg border border-gray-200 bg-paper px-2 py-1 text-base font-bold text-gray-700"
                value={value}
                disabled={disabled || locked}
                onChange={e => sendAction({ type: "SET_STEALS_PER_GIFT", steals: Number(e.target.value) })}
            >
                {STEALS_PER_GIFT_OPTIONS.map(n => (
                    <option key={n} value={n}>{stealsWord(n)}{n === STEALS_PER_GIFT ? " (usual)" : ""}</option>
                ))}
            </select>
            <span className="basis-full text-xs font-normal leading-snug text-gray-500">
                {locked ? "Set before the game started." : "Fewer steals: a quicker game. More: more chaos. You can change this until the game starts."}
            </span>
        </label>
    );
};

/**
 * How the game plays, picked by a host in the lobby (the server refuses it later): the standard game or
 * boomerang mode (after everyone's turn, play comes back the other way and everyone gets one more move),
 * and how many steals lock a gift. Everyone else sees them in "How it works" and Game details.
 */
export const GameRulesSettings = ({ gameState, disabled, sendAction }: { gameState: GameState; disabled: boolean; sendAction: (action: GameAction) => void }) => {
    const locked = gameState.status !== "LOBBY";
    const boomerang = !!gameState.boomerang;
    return (
        <div className="flex flex-col items-center gap-2" data-testid="game-rules-settings">
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-gray-600">
                <span>Game</span>
                <GameModeSwitch
                    boomerang={boomerang}
                    onPick={on => sendAction({ type: "SET_BOOMERANG", on })}
                    disabled={disabled || locked}
                    label="Which game you'll play"
                    testIdPrefix="game-mode"
                />
            </div>
            <GameModeNote boomerang={boomerang} testId="game-mode-note" className="max-w-sm text-center" />
            <div className="flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-gray-600">
                <span>Your own gift</span>
                <OwnGiftSwitch
                    never={!!gameState.noOwnGift}
                    onPick={on => sendAction({ type: "SET_NO_OWN_GIFT", on })}
                    disabled={disabled || locked}
                    label="Can players end up with the gift they brought?"
                    testIdPrefix="own-gift"
                />
            </div>
            <OwnGiftNote never={!!gameState.noOwnGift} testId="own-gift-note" className="max-w-sm text-center" />
            <StealLimitSelect gameState={gameState} disabled={disabled} sendAction={sendAction} />
        </div>
    );
};

/**
 * The real-world side of the exchange: budget, how gifts get handed over, and the topic (shown to
 * everyone as a banner, see TopicBanner). Hosts edit it live:
 * each field syncs as they type, and other hosts see who is typing where ("Ann is editing…").
 * Everyone else sees it read-only (also in "How it works" and on the results screen).
 */
export const GiftDetailsCard = ({ gameState, playerId, canManage, disabled, sendAction }: {
    gameState: GameState;
    playerId: string | null;
    canManage: boolean;
    disabled: boolean;
    sendAction: (action: GameAction) => void;
}) => {
    const saved = gameState.details ?? { budget: "", notes: "", topic: "" };
    const clock = useServerClock(gameState.serverNow);
    // While I'm in a field I see my own text; otherwise the field shows the live shared value.
    const [focused, setFocused] = useState<DetailsField | null>(null);
    const [draft, setDraft] = useState("");
    const [pending, setPending] = useState(false);
    const timer = useRef<number | null>(null);

    useEffect(() => () => {
        if (timer.current !== null) window.clearTimeout(timer.current);
    }, []);

    if (!canManage) {
        const steals = stealsPerGiftOf(gameState);
        const unusualSteals = steals !== STEALS_PER_GIFT;
        if (!saved.budget && !saved.notes && !unusualSteals && !gameState.boomerang && !gameState.noOwnGift) return null;
        return (
            <div className="section-flat space-y-2" data-testid="gift-details">
                <h3 className="font-bold text-lg flex items-center gap-2">Game details</h3>
                {unusualSteals && <p className="text-sm text-gray-700" data-testid="details-steals"><span className="font-bold">Steals:</span> gifts lock after {stealsWord(steals)}.</p>}
                {gameState.boomerang && <p className="text-sm text-gray-700" data-testid="details-boomerang"><span className="font-bold">🪃 {BOOMERANG.name}:</span> {BOOMERANG.oneLine}</p>}
                {gameState.noOwnGift && <p className="text-sm text-gray-700" data-testid="details-own-gift"><span className="font-bold">Your own gift:</span> nobody opens, steals or swaps for the gift they brought.</p>}
                {saved.budget && <p className="text-sm text-gray-700"><span className="font-bold">Budget:</span> {saved.budget}</p>}
                {saved.notes && <p className="text-sm text-gray-700 whitespace-pre-line"><span className="font-bold">Handing gifts over:</span> {saved.notes}</p>}
            </div>
        );
    }

    const send = (field: DetailsField, value: string | undefined, editing: boolean) =>
        sendAction(value === undefined ? { type: "EDIT_DETAILS", field, editing } : { type: "EDIT_DETAILS", field, value, editing });

    const flush = (field: DetailsField, value: string, editing: boolean) => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = null;
        setPending(false);
        send(field, value, editing);
    };

    const onFocus = (field: DetailsField) => {
        setFocused(field);
        setDraft(saved[field]);
        send(field, undefined, true);
    };
    const onChange = (field: DetailsField, value: string) => {
        setDraft(value);
        setPending(true);
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(field, value, true), SYNC_DELAY_MS);
    };
    const onBlur = (field: DetailsField) => {
        flush(field, draft, false);
        setFocused(null);
    };

    const otherEditor = (field: DetailsField) => {
        const e = gameState.detailsEditors?.[field];
        if (!e || e.playerId === playerId || (clock !== null && e.until <= clock)) return null;
        return gameState.players.find(p => p.id === e.playerId)?.name ?? "Another host";
    };

    const editingNote = (field: DetailsField) => {
        const name = otherEditor(field);
        return name ? (
            <span data-testid={`details-${field}-editor`} className="ml-2 inline-flex items-center gap-1 font-semibold text-sky-700">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                {name} is editing…
            </span>
        ) : null;
    };

    return (
        <div className="section-flat space-y-3" data-testid="gift-details">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-lg flex items-center gap-2">Game details</h3>
                <span data-testid="details-status" className="text-xs font-semibold text-gray-500">{pending ? "Saving…" : "Saved"}</span>
            </div>
            <p className="text-sm text-gray-500">Everyone sees these in the lobby, under "How it works" and on the results screen.</p>
            <label className="block text-sm font-bold text-gray-600">
                {FIELD_LABELS.budget}{editingNote("budget")}
                <input
                    className="input-field mt-1"
                    maxLength={MAX_BUDGET_LEN}
                    placeholder="e.g. $25"
                    value={focused === "budget" ? draft : saved.budget}
                    disabled={disabled}
                    onFocus={() => onFocus("budget")}
                    onBlur={() => onBlur("budget")}
                    onChange={e => onChange("budget", e.target.value)}
                    data-testid="details-budget"
                />
            </label>
            <label className="block text-sm font-bold text-gray-600">
                {FIELD_LABELS.notes}{editingNote("notes")}
                <textarea
                    className="input-field mt-1 min-h-[72px] resize-y"
                    maxLength={MAX_NOTES_LEN}
                    placeholder="e.g. Bring yours wrapped to the office party on Dec 18. Remote folks: ship to whoever ends up with it."
                    value={focused === "notes" ? draft : saved.notes}
                    disabled={disabled}
                    onFocus={() => onFocus("notes")}
                    onBlur={() => onBlur("notes")}
                    onChange={e => onChange("notes", e.target.value)}
                    data-testid="details-notes"
                />
            </label>
            <TopicEditor gameState={gameState} playerId={playerId} disabled={disabled} sendAction={sendAction} />
        </div>
    );
};

/** Hosts add people by name and get a personal link to send them (they never type a name). */
export const AddSeatForm = ({ disabled, sendAction, late = false }: { disabled: boolean; sendAction: (action: GameAction) => void; late?: boolean }) => {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [gift, setGift] = useState("");
    const [icon, setIcon] = useState("");
    const [wrap, setWrap] = useState<Wrap | null>(null);
    const nameRef = useRef<HTMLInputElement>(null);
    const safe = sanitizePlayerName(name);
    // A late arrival has to bring a gift (there's one per player in the pile).
    const ready = !!safe && (!late || !!sanitizeGiftDescription(gift));
    const submit = () => {
        if (!ready || disabled) return;
        sendAction({ type: "ADD_SEAT", name: safe, gift: sanitizeGiftDescription(gift), icon, wrap });
        setName("");
        setGift("");
        setIcon("");
        setWrap(null);
        // Ready for the next person (their link pops up next, and closing it comes back here).
        nameRef.current?.focus();
    };
    // Changed their mind: close the form and forget what was typed (focus goes back to the button).
    const [closedByCancel, setClosedByCancel] = useState(false);
    const cancel = () => {
        setName("");
        setGift("");
        setIcon("");
        setWrap(null);
        setClosedByCancel(true);
        setOpen(false);
    };
    const escToCancel = (e: React.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                autoFocus={closedByCancel}
                data-testid="add-seat-open"
                className="mt-3 w-full flex items-center justify-center gap-1.5 text-base font-bold text-gray-600 hover:text-festive-green py-2"
            >
                {late ? "Add a late arrival" : "Add someone yourself"}
            </button>
        );
    }
    return (
        <div className="mt-4 pt-4 border-t border-gray-100 space-y-2" data-testid="add-seat" onKeyDown={escToCancel}>
            <p className="text-sm text-gray-500">
                {late
                    ? "Did someone arrive late? Add them with the gift that they brought. They play after everyone already in line. Then send them their personal link."
                    : "Add a player yourself, then send them their personal link. When they open it, they join without typing a name."}
            </p>
            <div className="flex gap-2">
                <input
                    className="input-field flex-1 min-w-0"
                    value={name}
                    maxLength={MAX_PLAYER_NAME_LEN}
                    placeholder="Their name"
                    aria-label="Name of the person to add"
                    disabled={disabled}
                    onChange={e => setName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
                    autoFocus
                    ref={nameRef}
                    data-testid="add-seat-name"
                />
                <button
                    type="button"
                    className="btn-secondary shrink-0"
                    disabled={disabled || !ready}
                    onClick={submit}
                    data-testid="add-seat-submit"
                >
                    Add
                </button>
            </div>
            <IconPicker description={gift} value={icon} onChange={setIcon} disabled={disabled}>
            <input
                    className="input-field w-full"
                    value={gift}
                    maxLength={MAX_GIFT_DESC_LEN}
                    placeholder={late ? "The gift they brought" : "Their gift (optional)"}
                    aria-label={late ? "The gift they brought" : "Their gift (optional)"}
                    disabled={disabled}
                    onChange={e => setGift(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
                    data-testid="add-seat-gift"
                />
            </IconPicker>
            {gift.trim() && <WrapPicker description={gift} value={wrap} onChange={setWrap} disabled={disabled} />}
            <div className="flex justify-end">
                <button type="button" onClick={cancel} data-testid="add-seat-cancel" className="text-base font-bold text-gray-500 hover:text-gray-700 px-3 py-2">
                    Cancel
                </button>
            </div>
        </div>
    );
};
