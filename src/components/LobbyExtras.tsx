import { useState } from 'react';
import { UserPlus, Wallet } from 'lucide-react';
import { MAX_BUDGET_LEN, MAX_GIFT_DESC_LEN, MAX_NOTES_LEN, MAX_PLAYER_NAME_LEN, sanitizeBudget, sanitizeGiftDescription, sanitizeNotes, sanitizePlayerName } from '../../shared/text';
import type { GameDetails } from '../../shared/protocol';
import type { GameAction } from '../context/GameContext';

/**
 * The real-world side of the exchange: budget and how gifts get handed over. Hosts edit it;
 * everyone else sees it (also in "How it works" and on the results screen).
 */
export const GiftDetailsCard = ({ details, canManage, disabled, sendAction }: {
    details: GameDetails | undefined;
    canManage: boolean;
    disabled: boolean;
    sendAction: (action: GameAction) => void;
}) => {
    const saved = details ?? { budget: "", notes: "" };
    const [budget, setBudget] = useState(saved.budget);
    const [notes, setNotes] = useState(saved.notes);
    const changed = sanitizeBudget(budget) !== saved.budget || sanitizeNotes(notes) !== saved.notes;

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

    return (
        <div className="card-festive space-y-3" data-testid="gift-details">
            <h3 className="font-bold text-lg flex items-center gap-2"><Wallet className="w-5 h-5 text-festive-green" />Gift details</h3>
            <p className="text-xs text-gray-500">Everyone sees these, in the lobby, under "How it works" and on the results screen.</p>
            <label className="block text-xs font-bold text-gray-600">
                Budget
                <input
                    className="input-field mt-1"
                    value={budget}
                    maxLength={MAX_BUDGET_LEN}
                    placeholder="e.g. $25"
                    disabled={disabled}
                    onChange={e => setBudget(e.target.value)}
                    data-testid="details-budget"
                />
            </label>
            <label className="block text-xs font-bold text-gray-600">
                How gifts get handed over
                <textarea
                    className="input-field mt-1 min-h-[72px] resize-y"
                    value={notes}
                    maxLength={MAX_NOTES_LEN}
                    placeholder="e.g. Bring yours wrapped to the office party on Dec 18. Remote folks: ship to whoever ends up with it."
                    disabled={disabled}
                    onChange={e => setNotes(e.target.value)}
                    data-testid="details-notes"
                />
            </label>
            <button
                type="button"
                className="btn-secondary w-full"
                disabled={disabled || !changed}
                onClick={() => sendAction({ type: "SET_DETAILS", budget, notes })}
                data-testid="details-save"
            >
                {changed ? "Save details" : "Saved"}
            </button>
        </div>
    );
};

/** Hosts add people by name and get a personal link to send them (they never type a name). */
export const AddSeatForm = ({ disabled, sendAction }: { disabled: boolean; sendAction: (action: GameAction) => void }) => {
    const [open, setOpen] = useState(false);
    const [name, setName] = useState("");
    const [gift, setGift] = useState("");
    const safe = sanitizePlayerName(name);
    const submit = () => {
        if (!safe || disabled) return;
        sendAction({ type: "ADD_SEAT", name: safe, gift: sanitizeGiftDescription(gift) });
        setName("");
        setGift("");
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
                Add someone yourself
            </button>
        );
    }
    return (
        <div className="mt-4 pt-4 border-t border-gray-100 space-y-2" data-testid="add-seat">
            <p className="text-xs text-gray-500">
                Add someone yourself and send them their personal link: they open it and they're in, no name to type.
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
                    disabled={disabled || !safe}
                    onClick={submit}
                    data-testid="add-seat-submit"
                >
                    <UserPlus className="w-4 h-4" />
                    Add
                </button>
            </div>
            <input
                className="input-field w-full"
                value={gift}
                maxLength={MAX_GIFT_DESC_LEN}
                placeholder="Their gift (optional, they can change it)"
                aria-label="Their gift (optional)"
                disabled={disabled}
                onChange={e => setGift(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
                data-testid="add-seat-gift"
            />
        </div>
    );
};
