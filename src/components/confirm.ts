/**
 * Questions asked on the page instead of the browser's confirm() and prompt() pop-ups (a blocked pop-up
 * answers "no" without asking, and they look out of place on phones). `askConfirm` and `askText` work
 * from anywhere; the one <ConfirmHost /> in the app (ConfirmDialog.tsx) shows them, one at a time.
 */
type Question = {
    title: string;
    /** More detail under the title. Blank lines split it into paragraphs. */
    message?: string;
    confirmLabel: string;
    cancelLabel?: string;
    /** Something that can't be taken back: Cancel gets the focus, and the button is red. */
    danger?: boolean;
    /** Links to show under the message, each with a Copy button (the way back to a game, say). */
    links?: ShownLink[];
};
export type ShownLink = { label: string; url: string; testId: string; note?: string };
type TextQuestion = Question & { label: string; initial?: string; maxLength?: number };
export type Pending = (Question & { kind: 'confirm'; resolve: (ok: boolean) => void })
    | (TextQuestion & { kind: 'text'; resolve: (text: string | null) => void });

let show: ((q: Pending) => void) | null = null;
/** The one <ConfirmHost /> says it's there (or gone). */
export function setAsker(fn: ((q: Pending) => void) | null) { show = fn; }
const plain = (q: Question) => [q.title, q.message].filter(Boolean).join("\n\n");

/** Yes or no, on the page. Where the page can't show it (no host), the browser's own confirm(). */
export function askConfirm(q: Question): Promise<boolean> {
    if (!show) return Promise.resolve(window.confirm(plain(q)));
    const open = show;
    return new Promise(resolve => open({ ...q, kind: 'confirm', resolve }));
}

/** A line of text (null when cancelled), on the page. Where the page can't show it, prompt(). */
export function askText(q: TextQuestion): Promise<string | null> {
    if (!show) return Promise.resolve(window.prompt(plain(q), q.initial ?? ""));
    const open = show;
    return new Promise(resolve => open({ ...q, kind: 'text', resolve }));
}

