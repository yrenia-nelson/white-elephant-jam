import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UnwrapReveal } from '../components/UnwrapReveal';
import { StealReveal } from '../components/StealReveal';
import { giftLookAt, REVEAL_STAGES } from '../components/giftLook';
import { STEAL_STAGES } from '../components/stealBeats';
import { playerColor } from '../components/playerColor';
import { ThemeToggle } from '../components/ThemeToggle';
import { TableBackdrop } from './TableBackdrop';
import { TableLab, type LabCommand } from './TableLab';
import { FigureGallery, type GallerySettings } from './FigureGallery';
import { DEMO_SEAT_OPTIONS } from '../../shared/protocol';
import { WrapGallery, type GallerySpec } from './WrapGallery';
import { Unwrap3DReveal } from '../components/Unwrap3DReveal';
import { loadUnwrapScene, prepareUnwrap3D } from '../components/unwrap3d/prepare';
import { CROWDS, GETAWAYS, REACTIONS, stealFlair, type Crowd, type Getaway, type Kicker, type Reaction, type StealFlair } from '../../shared/stealFlair';

void loadUnwrapScene();
import { WRAP_SHAPES, WRAP_SIZES, SIZE_LABELS, SHAPE_LABELS, type WrapShape, type WrapSize } from '../../shared/wrap';
import { UNWRAP_REVEAL_MS, type Gift } from '../../shared/protocol';
import { scriptedRip } from './scriptedRip';

/**
 * Dev test room (dev server only, at /dev): plays the gift-opening and steal screens on their own,
 * with made-up gifts and people, so they can be worked on without playing a game to reach them.
 * Vite's hot reload swaps a component in place; Replay starts it over.
 */

// Sample photos: any https image works (it goes through /img, like a shop's photo).
const GIFTS: { label: string; description: string; icon?: string; photo?: string }[] = [
    { label: "Emoji: short name", description: "A yodeling pickle" },
    { label: "Emoji: long name", description: "Deluxe 12-piece stainless steel barbecue tool set with carrying case and a bottle opener" },
    { label: "Emoji: picked icon", description: "Mystery box", icon: "🎲" },
    { label: "Photo: wide", description: "Waffle maker", photo: "https://picsum.photos/id/292/900/450" },
    { label: "Photo: tall", description: "Tall lava lamp", photo: "https://picsum.photos/id/1080/450/900" },
    { label: "Photo: square", description: "Fancy candle", photo: "https://picsum.photos/id/431/600/600" },
    { label: "Photo: broken link", description: "A photo that won't load", photo: "https://example.invalid/nope.jpg" },
];

const FRAMES = {
    window: { label: "Fill the stage", w: 0, h: 0 },
    desktop: { label: "Desktop 1280×800", w: 1280, h: 800 },
    tablet: { label: "Tablet 768×1024", w: 768, h: 1024 },
    phone: { label: "Phone 390×844", w: 390, h: 844 },
    small: { label: "Small phone 320×568", w: 320, h: 568 },
} as const;
type FrameKey = keyof typeof FRAMES;

const MONO = { fontFamily: '"SF Mono", "Cascadia Mono", Menlo, Consolas, ui-monospace, monospace' };
const KEY = 'white_elephant_devroom';

type Settings = {
    /**
     * What's on the stage. To add a scene: a key here and in SCREENS, its controls in the panel, and
     * what the frame plays for it in Embedded (a scene that needs a game uses TableLab's sandbox game).
     */
    screen: 'unwrap' | 'steal' | 'gallery' | 'table' | 'figures';
    gift: number;
    customDescription: string;
    customPhoto: string;
    size: WrapSize;
    shape: WrapShape;
    /** What's inside, when it isn't the wrapping's own box ('' : the same). */
    insideSize: WrapSize;
    insideShape: WrapShape | '';
    /** Box-in-a-box. */
    nested: boolean;
    /** The reveal was opened from the gallery (so it offers a way back). */
    fromGallery: boolean;
    look: number;
    me: 'opener' | 'watcher';
    giver: 'none' | 'someone' | 'me';
    stealMe: 'thief' | 'victim' | 'watcher';
    /** The snatch by hand: as the thief you rip it away; otherwise it holds a moment, then goes on. */
    stealTug: boolean;
    stealsLeft: number;
    stealsPerGift: number;
    /** A steal's look (stealFlair.ts): each '' is dealt (a new one each replay), else pinned. */
    stealGetaway: Getaway | '';
    stealReaction: Reaction | '';
    stealCrowd: Crowd | '';
    stealKicker: Kicker | '';
    stealHeat: number;
    stealGag: 'juggle' | '';
    stealDance: boolean;
    speed: number;
    startAt: number;
    sound: boolean;
    frame: FrameKey;
    loop: boolean;
    /** What's behind the reveal: a game table (as in a game) or a plain page. */
    backdrop: 'table' | 'plain';
    /** The 3D unwrap prototype (boxes and flat boxes so far). */
    unwrap3d: boolean;
    /** The opener rips the paper off themselves (3D only): the reveal holds at the paper beat for it. */
    rip: boolean;
    /** Watching someone else rip it open (a scripted opener: scriptedRip). */
    ripWatch: boolean;
    tear: 'peel' | 'shatter' | 'cloth';
    /** Which way the wrapping comes apart (0: the plain way). */
    tearSeed: number;
    /** The paper's detail: as the device would pick, or forced fine or coarse. */
    quality: 'auto' | 'high' | 'low';
    /** Pretend to be a slow device: the worker answers this much later (ms). */
    workerDelay: number;
    /** The table lab: how many people, how many gifts opened already, and whether you sit at it. */
    labPlayers: number;
    labOpened: number;
    labSeat: 'player' | 'watcher';
    /** The figure gallery: how many, whose (an id prefix), and what they act out. */
    figCount: number;
    figPrefix: string;
    figEmote: GallerySettings['emote'];
};
const DEFAULTS: Settings = {
    screen: 'unwrap', gift: 0, customDescription: '', customPhoto: '', size: 'shoebox', shape: 'box', insideSize: 'pocket', insideShape: '', nested: false, fromGallery: false, look: 0,
    me: 'watcher', giver: 'none', stealMe: 'watcher', stealTug: false, stealsLeft: 2, stealsPerGift: 3,
    stealGetaway: '', stealReaction: '', stealCrowd: '', stealKicker: '', stealHeat: 0, stealGag: '', stealDance: false,
    speed: 1, startAt: 0, sound: false, frame: 'window', loop: false, backdrop: 'table', unwrap3d: true, rip: false, ripWatch: false, tear: 'cloth', tearSeed: 1, quality: 'auto', workerDelay: 0,
    labPlayers: 16, labOpened: 6, labSeat: 'player',
    figCount: 24, figPrefix: 'p', figEmote: 'none',
};
/** The stage's scenes, in the order of the panel's tabs. */
const SCREENS: Array<{ key: Settings['screen']; label: string }> = [
    { key: 'unwrap', label: 'Gift opens' },
    { key: 'steal', label: 'Steal' },
    { key: 'gallery', label: 'Wrappings' },
    { key: 'table', label: 'Table' },
    { key: 'figures', label: 'Figures' },
];
function loadSettings(): Settings {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
}

/** The wrapping these settings describe (as the server would show it once opened). */
const devWrap = (s: Settings) => ({
    size: s.size, shape: s.shape,
    ...(s.insideShape ? { inside: { size: s.insideSize, shape: s.insideShape } } : {}),
    ...(s.nested ? { nested: true as const } : {}),
});

/** The look the panel pins on a steal (what's left '' is dealt). */
function devPin(s: Settings): Partial<StealFlair> {
    return {
        ...(s.stealGetaway ? { getaway: s.stealGetaway } : {}),
        ...(s.stealReaction ? { reaction: s.stealReaction } : {}),
        ...(s.stealCrowd ? { crowd: s.stealCrowd } : {}),
        ...(s.stealKicker ? { kickers: [s.stealKicker] } : {}),
        ...(s.stealHeat ? { heat: Math.max(0, Math.min(3, s.stealHeat)) as StealFlair['heat'] } : {}),
        ...(s.stealGag ? { gag: s.stealGag } : {}),
        ...(s.stealDance ? { dance: true } : {}),
    };
}

/** One reveal, as these settings describe it (full window: in a frame, it runs inside an iframe). */
function Reveal({ s, run, onDone }: { s: Settings; run: number; onDone: () => void }) {
    const preset = GIFTS[s.gift] ?? GIFTS[0];
    const gift: Gift = useMemo<Gift>(() => ({
        id: `dev-${s.gift}`,
        description: s.customDescription.trim() || preset.description,
        icon: preset.icon,
        photo: s.customPhoto.trim() || preset.photo,
        submittedById: null, ownerId: 'opener', isUnwrapped: true, stealsLeft: s.stealsLeft,
        wrap: devWrap(s),
    }), [s, preset]);

    const done = onDone;
    const Unwrap = s.unwrap3d ? Unwrap3DReveal : UnwrapReveal;
    return s.screen === 'unwrap' ? (
        <Unwrap
            key={run}
            {...(s.unwrap3d ? { tear: s.tear, tearSeed: s.tearSeed, quality: s.quality === 'auto' ? undefined : s.quality, workerDelayMs: s.workerDelay, rip: s.rip, ...(s.ripWatch && !s.rip ? { ripFeed: scriptedRip(s.speed) } : {}) } : {})}
            contained={false}
            gift={gift}
            look={giftLookAt(s.look)}
            ownerName={s.me === 'opener' ? 'You' : 'Priya'}
            isMine={s.me === 'opener'}
            giverLine={s.giver === 'none' ? null : s.giver === 'me' ? 'You brought this one!' : 'From Sam'}
            onDone={done}
            speed={s.speed}
            sound={s.sound}
            startAtMs={s.startAt}
        />
    ) : (
        <StealReveal
            key={run}
            contained={false}
            gift={gift}
            thief={{ id: 'p1', name: 'Bea', isMe: s.stealMe === 'thief', color: playerColor(1) }}
            victim={{ id: 'p3', name: 'Ann', isMe: s.stealMe === 'victim', color: playerColor(3) }}
            onlookers={[{ id: 'p0', name: 'Cal', isMe: s.stealMe === 'watcher', color: playerColor(0) }, { id: 'p2', name: 'Dee', color: playerColor(2) }, { id: 'p4', name: 'Eli', color: playerColor(4) }]}
            stealsLeft={s.stealsLeft}
            stealsPerGift={s.stealsPerGift}
            onDone={done}
            speed={s.speed}
            sound={s.sound}
            startAtMs={s.startAt}
            // As the thief, you snatch it; otherwise there's no thief to follow, and it goes on by itself.
            tug={s.stealTug ? { me: s.stealMe === 'watcher' ? 'other' : s.stealMe, keeper: s.stealMe === 'thief' } : undefined}
            // Each replay deals the next look (whatever isn't pinned).
            flair={stealFlair({ giftId: gift.id, fromId: 'p3', n: run, seed: 1, heat: 1, pin: devPin(s) })}
        />
    );
}

/** Inside a frame's iframe: plays what the room's panel sends. */
function Embedded() {
    const [msg, setMsg] = useState<{ s: Settings; run: number } | null>(null);
    const [command, setCommand] = useState<{ c: LabCommand; n: number } | null>(null);
    const [loops, setLoops] = useState(0);
    useEffect(() => {
        const onMessage = (e: MessageEvent) => {
            if (e.origin === window.location.origin && e.data?.type === 'devroom-cmd') { setCommand({ c: e.data.c, n: e.data.n }); return; }
            if (e.origin !== window.location.origin || e.data?.type !== 'devroom') return;
            const st: Settings = e.data.s;
            // Work the unwrap out ahead (as a game would when the turn comes), so a replay is ready at once.
            if (st.screen === 'unwrap' && st.unwrap3d && st.tear === 'cloth' && !st.workerDelay) {
                prepareUnwrap3D({ id: `dev-${st.gift}`, wrap: devWrap(st) }, { tearSeed: st.tearSeed, quality: st.quality === 'auto' ? undefined : st.quality });
            }
            setMsg({ s: e.data.s, run: e.data.run });
        };
        // The room's shortcuts (R, H, Esc) listen on the parent page: pass them up when the frame has focus.
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
            if (e.key === 'r' || e.key === 'h' || e.key === 'Escape') window.parent.postMessage({ type: 'devroom-key', key: e.key }, window.location.origin);
        };
        window.addEventListener('message', onMessage);
        window.addEventListener('keydown', onKey);
        window.parent.postMessage({ type: 'devroom-ready' }, window.location.origin);
        return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey); };
    }, []);
    if (!msg) return null;
    if (msg.s.screen === 'figures') return <FigureGallery key={msg.run} s={{ count: msg.s.figCount, prefix: msg.s.figPrefix, emote: msg.s.figEmote }} />;
    if (msg.s.screen === 'table') {
        return <TableLab key={`${msg.s.labPlayers}|${msg.s.labOpened}|${msg.s.labSeat}|${msg.run}`} s={{ players: msg.s.labPlayers, opened: msg.s.labOpened, seat: msg.s.labSeat }} command={command} />;
    }
    return (
        <div className="min-h-screen bg-gray-50">
            {msg.s.backdrop !== 'plain' && <TableBackdrop />}
            <Reveal s={msg.s} run={msg.run * 1000 + loops} onDone={() => { if (msg.s.loop) window.setTimeout(() => setLoops(n => n + 1), 600); }} />
        </div>
    );
}

export default function DevRoom() {
    return new URLSearchParams(window.location.search).has('embed') ? <Embedded /> : <Room />;
}

function Room() {
    const [s, setS] = useState<Settings>(loadSettings);
    const [run, setRun] = useState(1);
    const [panelOpen, setPanelOpen] = useState(true);
    // Any change replays it from the top (or the chosen start).
    const update = (fn: (prev: Settings) => Settings) => { setS(fn); setRun(r => r + 1); };
    const set = <K extends keyof Settings>(k: K, v: Settings[K]) => update(prev => ({ ...prev, [k]: v }));
    useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* fine */ } }, [s]);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const send = useCallback(() => {
        frameRef.current?.contentWindow?.postMessage({ type: 'devroom', s, run }, window.location.origin);
    }, [s, run]);
    useEffect(() => { send(); }, [send]);
    // A move for the table lab (it isn't a setting: the table carries on from where it is).
    const commands = useRef(0);
    const cmd = (c: LabCommand) => frameRef.current?.contentWindow?.postMessage({ type: 'devroom-cmd', c, n: ++commands.current }, window.location.origin);
    useEffect(() => {
        const onReady = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data?.type === 'devroom-ready') send(); };
        window.addEventListener('message', onReady);
        return () => window.removeEventListener('message', onReady);
    }, [send]);
    const stageRef = useRef<HTMLDivElement>(null);
    const [stage, setStage] = useState({ w: 0, h: 0 });
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([e]) => setStage({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // R replays; H hides the panel; Escape goes back to the gallery, if that's where it came from.
    useEffect(() => {
        const act = (key: string) => {
            if (key === 'r') setRun(r => r + 1);
            if (key === 'h') setPanelOpen(v => !v);
            if (key === 'Escape') setS(p => (p.fromGallery && p.screen !== 'gallery' ? { ...p, screen: 'gallery', fromGallery: false } : p));
        };
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
            act(e.key);
        };
        // The same keys, pressed while the frame has focus (it passes them up).
        const onFrameKey = (e: MessageEvent) => { if (e.origin === window.location.origin && e.data?.type === 'devroom-key') act(e.data.key); };
        window.addEventListener('keydown', onKey);
        window.addEventListener('message', onFrameKey);
        return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('message', onFrameKey); };
    }, []);

    // A gift tapped in the gallery: watch it unwrap.
    const pick = (g: GallerySpec) => update(p => ({
        ...p, screen: 'unwrap', fromGallery: true, startAt: 0, size: g.wrap.size, shape: g.wrap.shape, look: g.look,
        insideShape: g.wrap.inside?.shape ?? '', insideSize: g.wrap.inside?.size ?? p.insideSize, nested: !!g.wrap.nested,
    }));
    const total = s.screen === 'unwrap' ? UNWRAP_REVEAL_MS : 5500;
    const marks = s.screen === 'unwrap'
        ? Object.entries(REVEAL_STAGES)
        : Object.entries(STEAL_STAGES);

    const frame = FRAMES[s.frame];
    const pad = 16;
    const shownW = frame.w || Math.max(0, stage.w);
    const shownH = frame.h || Math.max(0, stage.h);
    const scale = frame.w && stage.w > pad && stage.h > pad ? Math.min(1, (stage.w - pad) / frame.w, (stage.h - pad) / frame.h) : 1;
    const row = "flex items-center justify-between gap-2";
    const input = "bg-[#1d1d24] border border-[#3d3d47] px-1 py-0.5 text-[#e6e6e6] min-w-0";

    return (
        <div className="h-screen overflow-hidden bg-gray-100" data-testid="dev-room">
            {/* The stage: everything above the panel. The screen plays in a real page (an iframe), so
                vw, vh and media queries are the device's; a device bigger than the stage is scaled down. */}
            <div ref={stageRef} data-testid="dev-stage" className="relative flex items-center justify-center overflow-hidden" style={{ height: panelOpen ? '60vh' : 'calc(100vh - 26px)' }}>
                {s.screen === 'gallery' ? <div className="absolute inset-0"><WrapGallery onPick={pick} /></div> : <div style={{ width: shownW * scale, height: shownH * scale }} className="relative shrink-0">
                    <iframe
                        ref={frameRef}
                        data-testid="dev-frame"
                        title={`${frame.label} preview`}
                        src="/dev?embed"
                        className="absolute left-0 top-0 origin-top-left bg-paper shadow-xl ring-1 ring-gray-300"
                        style={{ width: shownW, height: shownH, transform: `scale(${scale})` }}
                    />
                </div>}
                {s.screen !== 'gallery' && s.fromGallery && (
                    <button type="button" data-testid="dev-back-to-gallery" onClick={() => update(p => ({ ...p, screen: 'gallery', fromGallery: false }))}
                        className="absolute left-2 top-2 z-10 rounded-full bg-[#294a7a] px-3 py-1 text-[12px] text-white shadow-lg hover:bg-[#4296fa]" style={MONO}>
                        ← Back to the wrappings (Esc)
                    </button>
                )}
                {s.screen !== 'gallery' && scale < 1 && <span className="absolute bottom-1 right-2 text-[11px] text-gray-500" style={MONO}>{shownW}×{shownH} shown at {Math.round(scale * 100)}%</span>}
            </div>

            {/* The controls: a debug panel docked along the bottom, above everything. */}
            <section
                aria-label="Dev test room controls"
                className={`fixed inset-x-0 bottom-0 z-[200] overflow-auto border-t-2 border-t-[#294a7a] ${panelOpen ? "h-[40vh]" : ""} text-[12px] leading-[1.5] border border-[#3d3d47] bg-[#15151a]/95 text-[#e6e6e6] shadow-xl`}
                style={MONO}
            >
                <div className="flex items-center gap-2 bg-[#294a7a] px-2 py-0.5 sticky top-0">
                    <button type="button" onClick={() => setPanelOpen(v => !v)} aria-expanded={panelOpen} className="flex-1 text-left">
                        {panelOpen ? '▼' : '▶'} Dev test room
                    </button>
                    <a href="/" className="hover:underline">exit</a>
                </div>
                {panelOpen && <div className="p-2 grid gap-x-4 gap-y-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 items-start">
                    <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                        {SCREENS.map(({ key: k, label }) => (
                            <button key={k} type="button" data-testid={`dev-screen-${k}`} aria-pressed={s.screen === k}
                                onClick={() => update(p => ({ ...p, screen: k, startAt: 0, fromGallery: false }))}
                                className={`flex-1 px-1 py-0.5 ${s.screen === k ? 'bg-[#4296fa]' : 'bg-[#294a7a] hover:bg-[#3a6aa8]'}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <button type="button" data-testid="dev-replay" onClick={() => setRun(r => r + 1)} className="w-full px-2 py-1 bg-[#294a7a] hover:bg-[#4296fa]">
                        ⟲ Replay (R)
                    </button>

                    {(s.screen === 'unwrap' || s.screen === 'steal') && <>
                    <p className="bg-[#26324a] px-1.5">▼ Gift</p>
                    <select data-testid="dev-gift" className={`${input} w-full`} value={s.gift} onChange={e => set('gift', Number(e.target.value))}>
                        {GIFTS.map((g, i) => <option key={g.label} value={i}>{g.label}</option>)}
                    </select>
                    <input className={`${input} w-full`} placeholder="Name (overrides the preset)" value={s.customDescription} onChange={e => set('customDescription', e.target.value)} />
                    <input className={`${input} w-full`} placeholder="Photo link, https://… (overrides)" value={s.customPhoto} onChange={e => set('customPhoto', e.target.value)} />
                    </>}
                    </div>

                    <div className="space-y-1.5">
                    {s.screen === 'table' ? <>
                        <p className="bg-[#26324a] px-1.5">▼ Table</p>
                        <label className={row}>People
                            <select data-testid="dev-lab-players" className={input} value={s.labPlayers} onChange={e => update(p => ({ ...p, labPlayers: Number(e.target.value), labOpened: Math.min(p.labOpened, Number(e.target.value)) }))}>
                                {DEMO_SEAT_OPTIONS.map(n => <option key={n} value={n}>{n}{n > 16 ? ' (hovering batched)' : n > 12 ? ' (big table)' : ''}</option>)}
                            </select>
                        </label>
                        <label className={row}>Opened at the start: {s.labOpened}
                            <input data-testid="dev-lab-opened" type="range" min={0} max={s.labPlayers} value={s.labOpened} onChange={e => set('labOpened', Number(e.target.value))} />
                        </label>
                        <label className={row}>You
                            <select data-testid="dev-lab-seat" className={input} value={s.labSeat} onChange={e => set('labSeat', e.target.value as Settings['labSeat'])}>
                                <option value="player">Sit at the table</option>
                                <option value="watcher">Watch</option>
                            </select>
                        </label>
                        <p className="bg-[#26324a] px-1.5">▼ Moves</p>
                        <div className="grid grid-cols-3 gap-1">
                            <button type="button" data-testid="dev-lab-steal-from-me" disabled={s.labSeat !== 'player'} onClick={() => cmd({ kind: 'steal', who: 'fromMe', pin: devPin(s) })} className="px-1 bg-[#5a2a2a] hover:bg-[#8a3a3a] disabled:opacity-40">Steal from me</button>
                            <button type="button" data-testid="dev-lab-steal-to-me" disabled={s.labSeat !== 'player'} onClick={() => cmd({ kind: 'steal', who: 'toMe', pin: devPin(s) })} className="px-1 bg-[#5a2a2a] hover:bg-[#8a3a3a] disabled:opacity-40">I steal</button>
                            <button type="button" data-testid="dev-lab-steal-others" onClick={() => cmd({ kind: 'steal', who: 'others', pin: devPin(s) })} className="px-1 bg-[#5a2a2a] hover:bg-[#8a3a3a]">Others steal</button>
                            <button type="button" data-testid="dev-lab-open-1" onClick={() => cmd({ kind: 'open', count: 1 })} className="px-1 bg-[#26324a] hover:bg-[#4296fa]">Open 1</button>
                            <button type="button" data-testid="dev-lab-open-5" onClick={() => cmd({ kind: 'open', count: 5 })} className="px-1 bg-[#26324a] hover:bg-[#4296fa]">Open 5</button>
                            <button type="button" data-testid="dev-lab-turn" onClick={() => cmd({ kind: 'turn' })} className="px-1 bg-[#26324a] hover:bg-[#4296fa]">Next turn</button>
                            <button type="button" data-testid="dev-lab-point" onClick={() => cmd({ kind: 'point' })} className="col-span-3 px-1 bg-[#26324a] hover:bg-[#4296fa]">Someone points at a gift</button>
                            <button type="button" data-testid="dev-lab-ping" onClick={() => cmd({ kind: 'ping' })} className="col-span-3 px-1 bg-[#26324a] hover:bg-[#4296fa]">Someone pings their gift</button>
                        </div>
                        <p className="text-[#a0a0b0]">// Replay (R) sets the table up again. Hold P (or long-press) on the table to point yourself.</p>
                    </> : s.screen === 'figures' ? <>
                        <p className="bg-[#26324a] px-1.5">▼ Figures</p>
                        <label className={row}>How many
                            <select data-testid="dev-fig-count" className={input} value={s.figCount} onChange={e => set('figCount', Number(e.target.value))}>
                                {[6, 12, 24, 48].map(n => <option key={n} value={n}>{n}</option>)}
                            </select>
                        </label>
                        <label className={row}>Whose
                            <span className="flex gap-1">
                                <input data-testid="dev-fig-prefix" className={`${input} w-20`} value={s.figPrefix} onChange={e => set('figPrefix', e.target.value)} />
                                <button type="button" data-testid="dev-fig-shuffle" onClick={() => set('figPrefix', Math.random().toString(36).slice(2, 7))} className="px-1.5 bg-[#26324a] hover:bg-[#4296fa]">Shuffle</button>
                            </span>
                        </label>
                        <label className={row}>Acting out
                            <select data-testid="dev-fig-emote" className={input} value={s.figEmote} onChange={e => set('figEmote', e.target.value as Settings['figEmote'])}>
                                {(['none', 'cheer', 'robbed', 'gasp', 'turn', 'sneak'] as const).map(k => <option key={k} value={k}>{k === 'none' ? 'Standing still' : k}</option>)}
                            </select>
                        </label>
                        <p className="text-[#a0a0b0]">// 'p' gives the table lab's people (p0 is you). Ids pick the look (figureLook.ts), so a player looks the same on every screen.</p>
                    </> : s.screen !== 'steal' ? <>
                        <p className="bg-[#26324a] px-1.5">▼ Wrapping</p>
                        <label className="flex items-center gap-1.5"><input type="checkbox" data-testid="dev-unwrap-3d" checked={s.unwrap3d} onChange={e => set('unwrap3d', e.target.checked)} /> 3D unwrap (prototype)</label>
                        {s.unwrap3d && <label className="flex items-center gap-1.5"><input type="checkbox" data-testid="dev-unwrap-rip" checked={s.rip} onChange={e => set('rip', e.target.checked)} /> Rip it yourself (as the opener)</label>}
                        {s.unwrap3d && <label className="flex items-center gap-1.5"><input type="checkbox" data-testid="dev-unwrap-rip-watch" checked={s.ripWatch} onChange={e => set('ripWatch', e.target.checked)} /> Watch someone rip it (scripted)</label>}
                        {s.unwrap3d && <label className={row}>Paper comes off
                            <select data-testid="dev-tear" className={input} value={s.tear} onChange={e => set('tear', e.target.value as Settings['tear'])}>
                                <option value="cloth">Rips like cloth (simulated)</option>
                                <option value="peel">Peels in flaps</option>
                                <option value="shatter">Shatters</option>
                            </select>
                        </label>}
                        {s.unwrap3d && s.tear === 'cloth' && <label className={row}>Tear #{s.tearSeed}{s.tearSeed === 0 ? ' (plain)' : ''}
                            <input data-testid="dev-tear-seed" type="range" min={0} max={40} value={s.tearSeed} onChange={e => set('tearSeed', Number(e.target.value))} />
                        </label>}
                        {s.unwrap3d && s.tear === 'cloth' && <>
                            <label className={row}>Paper detail
                                <select data-testid="dev-quality" className={input} value={s.quality} onChange={e => set('quality', e.target.value as Settings['quality'])}>
                                    <option value="auto">As this device picks</option>
                                    <option value="high">Fine</option>
                                    <option value="low">Coarse (slow devices)</option>
                                </select>
                            </label>
                            <label className={row}>Slow device test
                                <select data-testid="dev-worker-delay" className={input} value={s.workerDelay} onChange={e => set('workerDelay', Number(e.target.value))}>
                                    <option value={0}>Off</option>
                                    <option value={800}>Results 0.8 s late</option>
                                    <option value={1800}>Results 1.8 s late</option>
                                    <option value={3000}>Results 3 s late</option>
                                </select>
                            </label>
                        </>}
                        {s.unwrap3d && s.tear !== 'cloth' && !['box', 'flat'].includes(s.shape) && <p className="text-[#e0b060]">// Peeling and shattering are for boxes: this one comes off as cloth.</p>}
                        <label className={row}>Size
                            <select className={input} value={s.size} onChange={e => set('size', e.target.value as WrapSize)}>
                                {WRAP_SIZES.map(k => <option key={k} value={k}>{SIZE_LABELS[k]}</option>)}
                            </select>
                        </label>
                        <label className={row}>Shape
                            <select data-testid="dev-shape" className={input} value={s.shape} onChange={e => set('shape', e.target.value as WrapShape)}>
                                {WRAP_SHAPES.map(k => <option key={k} value={k}>{SHAPE_LABELS[k]}</option>)}
                            </select>
                        </label>
                        <label className={row}>Inside
                            <select data-testid="dev-inside" className={input} value={s.insideShape} onChange={e => set('insideShape', e.target.value as Settings['insideShape'])}>
                                <option value="">Same as outside</option>
                                {WRAP_SHAPES.map(k => <option key={k} value={k}>{SHAPE_LABELS[k]}</option>)}
                            </select>
                            {s.insideShape && <select className={input} value={s.insideSize} onChange={e => set('insideSize', e.target.value as WrapSize)}>
                                {WRAP_SIZES.map(k => <option key={k} value={k}>{SIZE_LABELS[k]}</option>)}
                            </select>}
                        </label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" checked={s.nested} onChange={e => set('nested', e.target.checked)} /> Box in a box</label>
                        <label className={row}>Paper #{s.look}
                            <input type="range" min={0} max={Math.max(47, s.look)} value={s.look} onChange={e => set('look', Number(e.target.value))} />
                        </label>
                        <p className="bg-[#26324a] px-1.5">▼ People</p>
                        <label className={row}>Opened by
                            <select className={input} value={s.me} onChange={e => set('me', e.target.value as Settings['me'])}>
                                <option value="watcher">Priya (you watch)</option>
                                <option value="opener">You</option>
                            </select>
                        </label>
                        <label className={row}>Giver named
                            <select className={input} value={s.giver} onChange={e => set('giver', e.target.value as Settings['giver'])}>
                                <option value="none">No</option>
                                <option value="someone">From Sam</option>
                                <option value="me">You brought it</option>
                            </select>
                        </label>
                    </> : <>
                        <p className="bg-[#26324a] px-1.5">▼ Steal</p>
                        <label className={row}>You are
                            <select data-testid="dev-steal-me" className={input} value={s.stealMe} onChange={e => set('stealMe', e.target.value as Settings['stealMe'])}>
                                <option value="watcher">Watching</option>
                                <option value="thief">The thief (Bea)</option>
                                <option value="victim">Robbed (Ann)</option>
                            </select>
                        </label>
                        <label className="flex items-center gap-1.5"><input type="checkbox" data-testid="dev-steal-tug" checked={s.stealTug} onChange={e => set('stealTug', e.target.checked)} /> Snatch it by hand</label>
                        <label className={row}>Steals left after
                            <input type="number" className={`${input} w-14`} min={0} max={s.stealsPerGift} value={s.stealsLeft} onChange={e => set('stealsLeft', Number(e.target.value))} />
                        </label>
                        <label className={row}>Steal limit
                            <input type="number" className={`${input} w-14`} min={1} max={9} value={s.stealsPerGift} onChange={e => set('stealsPerGift', Number(e.target.value))} />
                        </label>
                    </>}
                    </div>

                    {(s.screen === 'steal' || s.screen === 'table') && <div className="space-y-1.5" data-testid="dev-steal-look">
                    <p className="bg-[#26324a] px-1.5">▼ Steal look (blank: dealt)</p>
                    {([
                        ['stealGetaway', 'Getaway', GETAWAYS], ['stealReaction', 'Robbed', REACTIONS], ['stealCrowd', 'Crowd', CROWDS],
                        ['stealKicker', 'Kicker', ['revenge', 'fresh', 'host', 'hot', 'locks']], ['stealGag', 'Gift gag', ['juggle']],
                    ] as const).map(([key, label, values]) => (
                        <label key={key} className={row}>{label}
                            <select data-testid={`dev-${key}`} className={input} value={s[key]} onChange={e => set(key, e.target.value as never)}>
                                <option value="">Dealt</option>
                                {values.map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                        </label>
                    ))}
                    <label className={row}>Heat
                        <input type="number" data-testid="dev-stealHeat" className={`${input} w-14`} min={0} max={3} value={s.stealHeat} onChange={e => set('stealHeat', Number(e.target.value))} />
                    </label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={s.stealDance} onChange={e => set('stealDance', e.target.checked)} /> Victory dance</label>
                    </div>}
                    {(s.screen === 'unwrap' || s.screen === 'steal') && <div className="space-y-1.5">
                    <p className="bg-[#26324a] px-1.5">▼ Playback</p>
                    <label className={row}>Speed
                        <select className={input} value={s.speed} onChange={e => set('speed', Number(e.target.value))}>
                            {[0.1, 0.25, 0.5, 1, 2].map(v => <option key={v} value={v}>{v}×</option>)}
                        </select>
                    </label>
                    <label className="block">Start at {s.startAt} ms
                        <input data-testid="dev-start" type="range" className="w-full" min={0} max={total} step={50} value={s.startAt} onChange={e => set('startAt', Number(e.target.value))} />
                    </label>
                    <div className="flex flex-wrap gap-1">
                        {marks.map(([name, ms]) => (
                            <button key={name} type="button" onClick={() => set('startAt', Number(ms))} className="px-1.5 bg-[#26324a] hover:bg-[#4296fa]">
                                {name} {ms}
                            </button>
                        ))}
                        <button type="button" onClick={() => set('startAt', 0)} className="px-1.5 bg-[#26324a] hover:bg-[#4296fa]">0</button>
                    </div>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={s.sound} onChange={e => set('sound', e.target.checked)} /> Sound (from the start only)</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" checked={s.loop} onChange={e => set('loop', e.target.checked)} /> Loop</label>
                    </div>}

                    <div className="space-y-1.5">
                    <p className="bg-[#26324a] px-1.5">▼ Screen</p>
                    <select data-testid="dev-frame-size" className={`${input} w-full`} value={s.frame} onChange={e => set('frame', e.target.value as FrameKey)}>
                        {Object.entries(FRAMES).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                    </select>
                    <label className="flex items-center gap-1.5"><input type="checkbox" data-testid="dev-backdrop" checked={s.backdrop !== 'plain'} onChange={e => set('backdrop', e.target.checked ? 'table' : 'plain')} /> Game table behind it</label>
                    <div className={row}>Theme <ThemeToggle quiet /></div>
                    <p className="text-[#a0a0b0]">// Reduced motion: use your OS setting, or DevTools › Rendering › prefers-reduced-motion.</p>
                    <button type="button" onClick={() => update(() => DEFAULTS)} className="px-2 py-0.5 bg-[#3a2a2a] hover:bg-[#6a3a3a]">Reset settings</button>
                    </div>
                </div>}
            </section>
        </div>
    );
}
