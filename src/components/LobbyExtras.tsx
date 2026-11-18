import { useEffect, useRef, useState } from 'react';
import { UserPlus, Wallet } from 'lucide-react';
import { MAX_BUDGET_LEN, MAX_GIFT_DESC_LEN, MAX_NOTES_LEN, MAX_PLAYER_NAME_LEN, sanitizeGiftDescription, sanitizePlayerName } from '../../shared/text';
import type { DetailsField, GameState } from '../../shared/protocol';
import { useServerClock } from './useServerClock';
import { IconPicker } from './IconPicker';
import { WrapPicker } from './WrapPicker';
import type { Wrap } from '../../shared/wrap';
import type { GameAction } from '../context/GameContext';

const SYNC_DELAY_MS = 300;
const FIELD_LABELS: Record<DetailsField, string> = { budget: "Budget", notes: "How gifts get handed over" };

/**
 * The real-world side of the exchange: budget and how gifts get handed over. Hosts edit it live:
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
    const saved = gameState.details ?? { budget: "", notes: "" };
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
        if (!saved.budget && !saved.notes) return null;
        return (
            <div className="card-festive space-y-2" data-testid="gift-details">
                <h3 className="font-bold text-lg flex items-center gap-2"><Wallet className="w-5 h-5 text-festive-green" />Gift details</h3>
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
        <div className="card-festive space-y-3" data-testid="gift-details">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-lg flex items-center gap-2"><Wallet className="w-5 h-5 text-festive-green" />Gift details</h3>
                <span data-testid="details-status" className="text-[11px] font-semibold text-gray-400">{pending ? "Saving…" : "Saved"}</span>
            </div>
            <p className="text-xs text-gray-500">Changes save as you type. Everyone sees these in the lobby, under "How it works" and on the results screen.</p>
            <label className="block text-xs font-bold text-gray-600">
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
            <label className="block text-xs font-bold text-gray-600">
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
    };
    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                data-testid="add-seat-open"
                className="mt-3 w-full flex items-center justify-center gap-1.5 text-xs font-bold text-gray-600 hover:text-festive-green py-1"
            >
                <UserPlus className="w-4 h-4" />
                {late ? "Add a late arrival" : "Add someone yourself"}
            </button>
        );
    }
    return (
        <div className="mt-4 pt-4 border-t border-gray-100 space-y-2" data-testid="add-seat">
            <p className="text-xs text-gray-500">
                {late
                    ? "Someone arrived late? Add them with the gift they brought: they go after everyone already in line. Then send them their personal link."
                    : "Add someone yourself and send them their personal link: they open it and they're in, no name to type."}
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
                    data-testid="add-seat-name"
                />
                <button
                    type="button"
                    className="btn-secondary shrink-0"
                    disabled={disabled || !ready}
                    onClick={submit}
                    data-testid="add-seat-submit"
                >
                    <UserPlus className="w-4 h-4" />
                    Add
                </button>
            </div>
            <IconPicker description={gift} value={icon} onChange={setIcon} disabled={disabled}>
            <input
                    className="input-field w-full"
                    value={gift}
                    maxLength={MAX_GIFT_DESC_LEN}
                    placeholder={late ? "The gift they brought" : "Their gift (optional, they can change it)"}
                    aria-label={late ? "The gift they brought" : "Their gift (optional)"}
                    disabled={disabled}
                    onChange={e => setGift(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
                    data-testid="add-seat-gift"
                />
            </IconPicker>
            {gift.trim() && <WrapPicker description={gift} value={wrap} onChange={setWrap} disabled={disabled} />}
        </div>
    );
};
