import { useEffect, useRef, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { GameState } from '../../shared/protocol';
import { MAX_TOPIC_LEN } from '../../shared/text';
import { parseTopic, TOPIC_SERVICE_ICONS, type TopicService } from '../../shared/topic';
import type { GameAction } from '../context/GameContext';
import { useServerClock } from './useServerClock';

/** A call service's own icon (through this site, see worker/topicIcon.ts); its name if that fails. */
const ServiceIcon = ({ service }: { service: TopicService }) => {
    const [failed, setFailed] = useState(false);
    if (failed) {
        return <span data-testid="topic-service" className="mr-1 font-bold no-underline">{service}:</span>;
    }
    return (
        <img
            data-testid="topic-service"
            src={`/topic-icon/${TOPIC_SERVICE_ICONS[service]}`}
            alt={`${service}:`}
            width={16}
            height={16}
            onError={() => setFailed(true)}
            className="mr-1 inline-block w-4 h-4 align-[-3px] rounded-[3px]"
        />
    );
};

/** The topic as text, where https links show their real address (with the service's icon). */
export const TopicText = ({ topic }: { topic: string }) => (
    <>
        {parseTopic(topic).map((part, i) => part.kind === "text"
            ? <span key={i}>{part.text}</span>
            : (
                <a
                    key={i}
                    href={part.href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    title={part.service ? `Join on ${part.service}: ${part.href}` : part.href}
                    data-testid="topic-link"
                    className="inline font-bold text-sky-800 underline underline-offset-2 hover:text-sky-900"
                >
                    {part.service && <ServiceIcon service={part.service} />}
                    {part.label}
                </a>
            ))}
    </>
);

/**
 * A slim line under the header with the host's topic (e.g. where the call is). Nothing when it's
 * empty. It pulses once when the topic changes, after the host has finished typing.
 */
export const TopicBanner = ({ gameState, className = "", quiet = false }: {
    gameState: GameState;
    className?: string;
    /** A plain line of text instead of the boxed notice (the end screen, where nothing is happening anymore). */
    quiet?: boolean;
}) => {
    const topic = gameState.details?.topic ?? "";
    const editing = !!gameState.detailsEditors?.topic;
    const [pulse, setPulse] = useState(0);
    // The last topic everyone settled on; it moves (and the banner pulses) once nobody is typing.
    const [settled, setSettled] = useState(topic);
    if (!editing && topic !== settled) {
        setSettled(topic);
        if (topic) setPulse(pulse + 1);
    }

    if (!topic) return null;
    if (quiet) {
        return (
            <p data-testid="topic-banner" aria-label="Topic" className={`text-sm text-gray-500 [overflow-wrap:anywhere] ${className}`}>
                <TopicText topic={topic} />
            </p>
        );
    }
    return (
        <div
            key={pulse}
            data-testid="topic-banner"
            data-pulse={pulse}
            role="status"
            aria-label="Topic"
            className={`min-w-0 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-sm text-sky-900 ${pulse ? "motion-safe:animate-topic-pulse" : ""} ${className}`}
        >
            <MessageCircle className="w-4 h-4 mt-0.5 shrink-0 text-sky-700" aria-hidden />
            <p className="min-w-0 [overflow-wrap:anywhere]"><TopicText topic={topic} /></p>
        </div>
    );
};

/**
 * One live-synced Game details field: syncs as the host types, tells others who's typing, and
 * finishes the edit (one activity line) on blur, or when the field goes away mid-edit (e.g. the
 * Host tools menu closes).
 */
function useLiveDetailsField(field: "topic", saved: string, sendAction: (action: GameAction) => void) {
    const [focused, setFocused] = useState(false);
    const [draft, setDraft] = useState("");
    const [pending, setPending] = useState(false);
    const timer = useRef<number | null>(null);
    const live = useRef({ focused: false, draft: "", sendAction });
    useEffect(() => { live.current.sendAction = sendAction; }, [sendAction]);

    const send = (value: string | undefined, editing: boolean) =>
        live.current.sendAction(value === undefined ? { type: "EDIT_DETAILS", field, editing } : { type: "EDIT_DETAILS", field, value, editing });
    const flush = (value: string, editing: boolean) => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = null;
        setPending(false);
        send(value, editing);
    };

    useEffect(() => () => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        if (live.current.focused) {
            live.current.focused = false;
            live.current.sendAction({ type: "EDIT_DETAILS", field, value: live.current.draft, editing: false });
        }
    }, [field]);

    return {
        pending,
        inputProps: {
            value: focused ? draft : saved,
            onFocus: () => {
                live.current = { ...live.current, focused: true, draft: saved };
                setFocused(true);
                setDraft(saved);
                send(undefined, true);
            },
            onChange: (e: { target: { value: string } }) => {
                const value = e.target.value;
                live.current.draft = value;
                setDraft(value);
                setPending(true);
                if (timer.current !== null) window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => flush(value, true), 300);
            },
            onBlur: () => {
                if (!live.current.focused) return;
                live.current.focused = false;
                flush(live.current.draft, false);
                setFocused(false);
            },
        },
    };
}

/** Where hosts set the topic: Game details in the lobby, Host tools during the game. */
export const TopicEditor = ({ gameState, playerId, disabled, sendAction }: {
    gameState: GameState;
    playerId: string | null;
    disabled: boolean;
    sendAction: (action: GameAction) => void;
}) => {
    const saved = gameState.details?.topic ?? "";
    const { pending, inputProps } = useLiveDetailsField("topic", saved, sendAction);
    const clock = useServerClock(gameState.serverNow);
    const e = gameState.detailsEditors?.topic;
    const otherEditor = e && e.playerId !== playerId && (clock === null || e.until > clock)
        ? gameState.players.find(p => p.id === e.playerId)?.name ?? "Another host"
        : null;
    return (
        <label className="block w-full text-xs font-bold text-gray-600" data-testid="topic-editor">
            <span className="flex items-center justify-between gap-2">
                <span>
                    Topic
                    {otherEditor && (
                        <span data-testid="details-topic-editor" className="ml-2 inline-flex items-center gap-1 font-semibold text-sky-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                            {otherEditor} is editing…
                        </span>
                    )}
                </span>
                {pending && <span className="text-[11px] font-semibold text-gray-500">Saving…</span>}
            </span>
            <input
                className="input-field mt-1"
                maxLength={MAX_TOPIC_LEN}
                placeholder="e.g. Call's on Discord: https://discord.gg/…"
                disabled={disabled}
                data-testid="details-topic"
                {...inputProps}
            />
            <span className="mt-1 block font-normal text-gray-500">Everyone in the game can see this.</span>
        </label>
    );
};
