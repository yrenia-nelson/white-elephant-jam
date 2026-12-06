import { useRef, useState, type ReactNode } from 'react';
import { closedByAny, useModalDialog } from './useModalDialog';
import { askConfirm } from './confirm';
import { motion } from 'framer-motion';
import { CheckCircle2, Copy, KeyRound, RefreshCw, X } from 'lucide-react';
import { useGame } from '../context/GameContext';

/**
 * Shows a personal link: opening it signs in as that player on any device, no name needed.
 * The link is the identity, so a new one can be made at any time (the old one stops working).
 */
export const SeatLinkDialog = () => {
    const { gameState, playerId, seatLink, requestSeatLink, clearSeatLink } = useGame();
    const [copied, setCopied] = useState<string | null>(null);
    const [copyFailed, setCopyFailed] = useState<string | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    if (!seatLink || !gameState) return null;
    const isMe = seatLink.playerId === playerId;
    const name = gameState.players.find(p => p.id === seatLink.playerId)?.name ?? "this player";

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(seatLink.url);
            setCopied(seatLink.url);
            setCopyFailed(null);
        } catch {
            // Clipboard blocked: say so, and select the text so it can be copied by hand.
            setCopyFailed(seatLink.url);
            inputRef.current?.focus();
            inputRef.current?.select();
        }
    };

    const regenerate = async () => {
        const ok = await askConfirm(isMe
            ? { title: "Make a new personal link?", message: "The old one stops working.", confirmLabel: "Make a new link" }
            : { title: `Make a new link for ${name}?`, message: "The old one stops working, and any device using it is signed out.", confirmLabel: "Make a new link" });
        if (ok) requestSeatLink(seatLink.playerId, true);
    };

    return (
        <Shell onClosed={clearSeatLink}>
                <div className="flex items-start justify-between gap-3">
                    <h1 id="seat-link-title" className="font-display font-bold text-lg text-gray-900 flex items-center gap-2">
                        <KeyRound className="w-5 h-5 text-festive-gold" />
                        {isMe ? "Your personal link" : `${name}'s personal link`}
                    </h1>
                    <form method="dialog"><button type="submit" aria-label="Close" className="-m-1 shrink-0 w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100">
                        <X className="w-5 h-5" />
                    </button></form>
                </div>
                <p className="text-sm text-gray-600">
                    {isMe
                        ? "Open this link on any phone or computer to play as you. You do not need to type a name."
                        : `Send this link to ${name}. ${name} can open it on any device and play without typing a name.`}
                    {" "}Anyone with the link can play as {isMe ? "you" : name}, so keep it private.
                </p>
                <div className="flex items-center gap-2 bg-gray-50 rounded-xl p-2">
                    <input
                        ref={inputRef}
                        data-testid="seat-link-value"
                        readOnly
                        value={seatLink.url}
                        aria-label="Personal link"
                        onFocus={e => e.currentTarget.select()}
                        className="flex-1 min-w-0 bg-transparent font-mono text-sm text-gray-700"
                    />
                    <button
                        type="button"
                        onClick={copy}
                        data-testid="seat-link-copy"
                        data-autofocus
                        className="shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-2 text-base font-bold text-amber-800 hover:bg-paper hover:shadow-sm"
                    >
                        {copied === seatLink.url ? <CheckCircle2 className="w-4 h-4 text-green-700" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />}
                        {copied === seatLink.url ? "Copied" : "Copy"}
                    </button>
                </div>
                {copyFailed === seatLink.url && (
                    <p role="status" data-testid="seat-link-copy-failed" className="-mt-2 text-sm font-semibold text-festive-red">
                        Could not copy automatically. The link is selected: copy it by hand.
                    </p>
                )}
                <div className="flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={regenerate}
                        data-testid="seat-link-regenerate"
                        className="flex items-center gap-1.5 text-base font-bold text-gray-600 hover:text-festive-red"
                    >
                        <RefreshCw className="w-4 h-4" />
                        Make a new link
                    </button>
                    <form method="dialog"><button type="submit" className="text-base font-bold px-4 py-2 rounded-xl bg-ink text-white hover:bg-ink-hover">
                        Done
                    </button></form>
                </div>
        </Shell>
    );
};

/**
 * A native modal dialog: Escape (only the top dialog: a drawer it was opened from stays), the back
 * gesture or a click outside closes it, and focus goes back where it was. It springs in.
 */
const Shell = ({ onClosed, children }: { onClosed: () => void; children: ReactNode }) => {
    const ref = useModalDialog();
    return (
        <dialog
            ref={ref}
            {...closedByAny}
            aria-labelledby="seat-link-title"
            data-testid="seat-link-dialog"
            onClose={onClosed}
            className="m-auto w-[min(92vw,28rem)] max-h-[90dvh] overflow-y-auto overscroll-contain bg-paper rounded-2xl shadow-2xl p-0 text-left text-gray-900 backdrop:bg-black/40 backdrop:overflow-hidden backdrop:overscroll-contain"
        >
            <motion.div
                initial={{ opacity: 0, scale: 0.92, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 26 }}
                className="p-5 space-y-4"
            >
                {children}
            </motion.div>
        </dialog>
    );
};
