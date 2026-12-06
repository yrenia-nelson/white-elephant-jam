import { useEffect, useId, useRef, useState } from 'react';
import { useModalDialog } from './useModalDialog';
import { setAsker, type Pending } from './confirm';

/**
 * Questions asked on the page instead of the browser's confirm() and prompt() pop-ups (a blocked pop-up
 * answers "no" without asking, and they look out of place on phones). `askConfirm` and `askText` work
 * from anywhere; the one <ConfirmHost /> in the app shows them, one at a time.
 */
export const ConfirmHost = () => {
    const [asked, setAsked] = useState<{ q: Pending; key: number } | null>(null);
    const current = useRef<Pending | null>(null);
    useEffect(() => {
        let n = 0;
        setAsker(q => {
            // A new question replaces one still open: that one counts as cancelled.
            const before = current.current;
            current.current = q;
            if (before) answer(before, false, "");
            setAsked({ q, key: ++n });
        });
        return () => setAsker(null);
    }, []);
    if (!asked) return null;
    return <Ask key={asked.key} q={asked.q} onAnswered={(ok, text) => {
        if (current.current !== asked.q) return;
        current.current = null;
        answer(asked.q, ok, text);
        setAsked(null);
    }} />;
};

function answer(q: Pending, ok: boolean, text: string) {
    if (q.kind === 'confirm') q.resolve(ok);
    else q.resolve(ok ? text : null);
}

const Ask = ({ q, onAnswered }: { q: Pending; onAnswered: (ok: boolean, text: string) => void }) => {
    const ref = useModalDialog(false);
    const titleId = useId();
    const [text, setText] = useState(q.kind === 'text' ? q.initial ?? "" : "");
    const paragraphs = (q.message ?? "").split(/\n\s*\n/).filter(Boolean);
    return (
        <dialog
            ref={ref}
            aria-labelledby={titleId}
            data-testid="confirm-dialog"
            onClose={() => {
                const ok = ref.current?.returnValue === "ok";
                if (ref.current) ref.current.returnValue = "";
                onAnswered(ok, text);
            }}
            className="m-auto w-[min(92vw,28rem)] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-2xl bg-paper p-5 text-left text-gray-900 shadow-2xl backdrop:bg-black/40 backdrop:overflow-hidden backdrop:overscroll-contain"
        >
            <form method="dialog" className="space-y-3">
                <h1 id={titleId} className="font-display font-bold text-lg text-gray-900">{q.title}</h1>
                {paragraphs.map((p, i) => <p key={i} className="text-sm text-gray-700 whitespace-pre-line [overflow-wrap:anywhere]">{p}</p>)}
                {q.kind === 'text' && (
                    <label className="block text-sm font-bold text-gray-600">
                        {q.label}
                        <input
                            data-testid="confirm-input"
                            className="input-field mt-1"
                            value={text}
                            maxLength={q.maxLength}
                            data-autofocus
                            onFocus={e => e.currentTarget.select()}
                            onChange={e => setText(e.target.value)}
                            onKeyDown={e => {
                                if (e.key !== 'Enter') return;
                                e.preventDefault();
                                ref.current?.close("ok");
                            }}
                        />
                    </label>
                )}
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button type="submit" value="cancel" data-testid="confirm-cancel" data-autofocus={q.kind === 'confirm' && q.danger ? true : undefined} className="rounded-xl px-4 py-2 text-base font-bold border border-gray-300 text-gray-700 bg-paper hover:bg-gray-50">
                        {q.cancelLabel ?? "Cancel"}
                    </button>
                    <button
                        type="submit"
                        value="ok"
                        data-testid="confirm-ok"
                        data-autofocus={q.kind === 'confirm' && !q.danger ? true : undefined}
                        className={q.danger
                            ? "rounded-xl px-4 py-2 text-base font-bold text-white bg-festive-red hover:bg-festive-red-dark"
                            : "btn-primary !py-2 !px-4 text-base"}
                    >
                        {q.confirmLabel}
                    </button>
                </div>
            </form>
        </dialog>
    );
};
