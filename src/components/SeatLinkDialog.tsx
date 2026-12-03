import { useEffect, useRef, useState } from 'react';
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
    const copyRef = useRef<HTMLButtonElement>(null);

    // Escape closes this, and only this (it listens first, so a drawer it was opened from stays open).
    // Focus goes back where it was when the link opened, if that's still on the page.
    const open = !!seatLink;
    // (clearSeatLink is a new function each render: the effect runs once per opening, not per update.)
    const clearRef = useRef(clearSeatLink);
    useEffect(() => { clearRef.current = clearSeatLink; });
    useEffect(() => {
        if (!open) return;
        const before = document.activeElement as HTMLElement | null;
        copyRef.current?.focus({ preventScroll: true });
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            e.preventDefault();
            clearRef.current();
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            if (before?.isConnected) before.focus({ preventScroll: true });
        };
    }, [open]);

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

    const regenerate = () => {
        const ok = window.confirm(isMe
            ? "Make a new personal link? The old one stops working."
            : `Make a new link for ${name}? The old one stops working, and any device using it is signed out.`);
        if (ok) requestSeatLink(seatLink.playerId, true);
    };

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/40" onClick={clearSeatLink}>
            <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="seat-link-title"
                data-testid="seat-link-dialog"
                initial={{ opacity: 0, scale: 0.92, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 380, damping: 26 }}
                className="w-full max-w-md bg-paper rounded-2xl shadow-2xl p-5 space-y-4"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <h2 id="seat-link-title" className="font-display font-bold text-lg text-gray-900 flex items-center gap-2">
                        <KeyRound className="w-5 h-5 text-festive-gold" />
                        {isMe ? "Your personal link" : `${name}'s personal link`}
                    </h2>
                    <button type="button" onClick={clearSeatLink} aria-label="Close" className="-m-1 shrink-0 w-10 h-10 flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-700 hover:bg-gray-100">
                        <X className="w-5 h-5" />
                    </button>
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
                        className="flex-1 min-w-0 bg-transparent font-mono text-xs text-gray-700"
                    />
                    <button
                        type="button"
                        onClick={copy}
                        data-testid="seat-link-copy"
                        ref={copyRef}
                        className="shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-amber-800 hover:bg-paper hover:shadow-sm"
                    >
                        {copied === seatLink.url ? <CheckCircle2 className="w-4 h-4 text-green-700" aria-hidden /> : <Copy className="w-4 h-4" aria-hidden />}
                        {copied === seatLink.url ? "Copied" : "Copy"}
                    </button>
                </div>
                {copyFailed === seatLink.url && (
                    <p role="status" data-testid="seat-link-copy-failed" className="-mt-2 text-xs font-semibold text-festive-red">
                        Could not copy automatically. The link is selected: copy it by hand.
                    </p>
                )}
                <div className="flex items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={regenerate}
                        data-testid="seat-link-regenerate"
                        className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-festive-red"
                    >
                        <RefreshCw className="w-4 h-4" />
                        Make a new link
                    </button>
                    <button type="button" onClick={clearSeatLink} className="text-sm font-bold px-4 py-2 rounded-xl bg-ink text-white hover:bg-ink-hover">
                        Done
                    </button>
                </div>
            </motion.div>
        </div>
    );
};
