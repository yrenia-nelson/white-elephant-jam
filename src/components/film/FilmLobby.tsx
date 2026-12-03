import { useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Gift, MousePointer2 } from 'lucide-react';
import { PersonAvatar } from '../PersonAvatar';
import { playerColor } from '../playerColor';
import { ProductLinkField } from '../ProductLink';
import { CAST, HOST, PROPS, type FilmTable } from './script';
import { along, drift, type Pt } from './filmCursor';
import { ChevronDown } from 'lucide-react';
import { DEFAULT_WRAP, SHAPE_LABELS, SIZE_LABELS, SOUND_LABELS, WEIGHT_LABELS, soundOf, type Wrap } from '../../../shared/wrap';

/** The lobby as seen by the host, who adds the cast iron skillet by pasting its shop link. */
const MINE = PROPS.find(p => p.from === HOST)!;
const SHOP_LINK = 'https://www.amazon.com/dp/B00006JSUA';
const GIFT_NAME = 'Cast iron skillet';
/** A made-up game ID in the real format (7 lowercase letters and digits). */
const GAME_ID = 'k7m2qx9';
const SHOP_WRAP: Wrap = { ...DEFAULT_WRAP, ...MINE.wrap };
/** Read as the gift form reads it: "heavy shoebox · flat · thuds". */
const WEIGHT_WORDS = { light: 'light', medium: 'medium-weight', heavy: 'heavy' } as const;
const wrapped = (w: Wrap) => `${WEIGHT_WORDS[w.weight]} ${SIZE_LABELS[w.size].toLowerCase()} · ${SHAPE_LABELS[w.shape].toLowerCase()} · ${SOUND_LABELS[soundOf(w)].toLowerCase()}`;
/** What the host types when showing the gift without a link. */
const MANUAL_NAME = 'A very nice pan';

/**
 * The host's gift, over three narrator lines (times in ms into each):
 * - the gift line: the shop link is pasted (all at once, a "⌘V" by the field), looked up, and the
 *   name, photo and wrapping come in from the shop;
 * - the "link is optional" line: the link is cleared, a name typed by hand, and the wrapping opened
 *   and changed (shape, weight, then the sound it makes: a pan and its lid rattle);
 * - the "nobody else can see it" line: the shop link goes back in, and Add to Pile (the script adds
 *   the gift at READD + 300), so the game plays with the skillet.
 */
const PASTE = 2400, LOOKING = 2500, FOUND = 4000;
const CLEAR = 900, NAME_FROM = 1700, NAME_TO = 2900, CHANGE = 3300, SIZE_AT = 3800, SHAPE_AT = 4300, WEIGHT_AT = 4900, SOUND_AT = 5600, DONE = 7000;
const REPASTE = 500, REFOUND = 1300, READD = 2300;

type Form = { link: string; status: 'none' | 'looking' | 'found'; name: string; wrap: Wrap | null; fromShop: boolean; editing: boolean; pasting: boolean; adding: boolean };
const EMPTY: Form = { link: '', status: 'none', name: '', wrap: null, fromShop: false, editing: false, pasting: false, adding: false };
const SHOP: Form = { ...EMPTY, link: SHOP_LINK, status: 'found', name: GIFT_NAME, wrap: SHOP_WRAP, fromShop: true };
const manualWrap = (into: number): Wrap => ({ ...DEFAULT_WRAP, ...(into >= SHAPE_AT ? { shape: 'flat' } : {}), ...(into >= WEIGHT_AT ? { weight: 'heavy' } : {}), ...(into >= SOUND_AT ? { sound: 'rattle' } : {}) });
const MANUAL: Form = { ...EMPTY, name: MANUAL_NAME, wrap: manualWrap(Infinity) };

/** The host's gift form at this moment: `line` is which of the three lines is being said (or before/after them). */
function formAt(line: 'before' | 'gift' | 'optional' | 'nobody' | 'after', into: number, added: boolean): Form {
    if (added || line === 'after') return SHOP;
    if (line === 'gift') {
        const pasting = into >= PASTE - 250 && into < PASTE + 650;
        if (into < PASTE) return { ...EMPTY, pasting };
        return into < FOUND ? { ...EMPTY, link: SHOP_LINK, status: into >= LOOKING ? 'looking' : 'none', pasting } : { ...SHOP, pasting };
    }
    if (line === 'optional') {
        if (into < CLEAR) return SHOP;
        const typed = MANUAL_NAME.slice(0, Math.max(0, Math.floor(((into - NAME_FROM) / (NAME_TO - NAME_FROM)) * MANUAL_NAME.length)));
        return { ...EMPTY, name: typed, wrap: typed ? manualWrap(into) : null, editing: into >= CHANGE && into < DONE };
    }
    if (line === 'nobody') {
        const pasting = into >= REPASTE - 250 && into < REPASTE + 650;
        if (into < REPASTE) return { ...MANUAL, pasting };
        if (into < REFOUND) return { ...MANUAL, link: SHOP_LINK, status: 'looking', pasting };
        return { ...SHOP, pasting, adding: into >= READD - 50 && into < READD + 300 };
    }
    return EMPTY;
}
/** The width the small lobby is laid out at (like a laptop window), before it's scaled to the film. */
const PAGE_W = 760;
/** A phone's frame: the lobby in one column (as the game lays it out on a phone), so it isn't shrunk to nothing. */
const NARROW_W = 380;
const NARROW_BELOW = 480;

/** Which narrator line of the lobby chapter is being said (by the captions' start times), and how far into it. */
const lineOf = (local: number, cues: Array<{ at: number }>) => {
    let i = -1;
    while (i + 1 < cues.length && cues[i + 1].at <= local) i++;
    return { i, into: i < 0 ? local : local - cues[i].at };
};

type Spot = 'rest' | 'copy' | 'link' | 'clear' | 'name' | 'change' | 'size' | 'shape' | 'weight' | 'sound' | 'done' | 'add' | 'start';
/** The host's cursor: where it is at each moment (it travels between spots, and clicks some). */
type Key = { t: number; at: Spot; click?: boolean };
const keysFor = (cues: Array<{ at: number; text: string }>, end: number): Key[] => {
    const cue = (words: string) => cues.find(c => c.text.includes(words))?.at ?? -1;
    const invite = cue('invite link');
    const gift = cue('adds their gift');
    const opt = cue('link is optional');
    const nob = cue('Nobody else can see');
    const keys: Key[] = [
        { t: 0, at: 'rest' },
        { t: invite + 200, at: 'rest' }, { t: invite + 1100, at: 'copy', click: true }, { t: invite + 1500, at: 'copy' }, { t: invite + 2400, at: 'rest' },
        // Paste the shop link.
        { t: gift, at: 'rest' }, { t: gift + PASTE - 700, at: 'link', click: true },
        // Clear it, type a name, open the wrapping and change the shape, weight and sound.
        { t: opt + 200, at: 'link' }, { t: opt + CLEAR, at: 'clear', click: true }, { t: opt + CLEAR + 300, at: 'clear' },
        { t: opt + NAME_FROM - 300, at: 'name', click: true }, { t: opt + NAME_TO + 100, at: 'name' },
        { t: opt + CHANGE, at: 'change', click: true }, { t: opt + CHANGE + 200, at: 'change' }, { t: opt + SIZE_AT, at: 'size' },
        { t: opt + SHAPE_AT, at: 'shape', click: true }, { t: opt + SHAPE_AT + 300, at: 'shape' },
        { t: opt + WEIGHT_AT, at: 'weight', click: true }, { t: opt + WEIGHT_AT + 300, at: 'weight' },
        { t: opt + SOUND_AT, at: 'sound', click: true }, { t: opt + SOUND_AT + 300, at: 'sound' },
        { t: opt + DONE, at: 'done', click: true }, { t: opt + DONE + 300, at: 'done' },
        // The shop link back in, and add it.
        { t: nob + REPASTE - 600, at: 'link', click: true }, { t: nob + REPASTE + 300, at: 'link' },
        { t: nob + READD, at: 'add', click: true }, { t: nob + READD + 300, at: 'add' }, { t: nob + READD + 1500, at: 'rest' },
        // The host's own I'm ready, as the countdown's five seconds before the end (the script readies them then).
        { t: end - 6300, at: 'rest' }, { t: end - 5150, at: 'start', click: true }, { t: end - 4700, at: 'start' }, { t: end - 3400, at: 'rest' },
    ];
    return keys.filter(k => k.t >= 0).sort((a, b) => a.t - b.t);
};

/**
 * The film's lobby: a small copy of the game's lobby screen (its header, invite link, start button,
 * gift form and player list). The cast joins and adds gifts; the view scrolls to whatever the
 * narrator is talking about, and the host pastes a shop link for their gift.
 */
export const FilmLobby = ({ table, local, cues, end }: { table: FilmTable; local: number; cues: Array<{ at: number; text: string }>; end: number }) => {
    const boxRef = useRef<HTMLDivElement>(null);
    const giftRef = useRef<HTMLElement>(null);
    const playersRef = useRef<HTMLElement>(null);
    const pageRef = useRef<HTMLDivElement>(null);
    const spots = useRef<Partial<Record<Spot, HTMLElement | null>>>({});
    const [fit, setFit] = useState<{ scale: number; narrow: boolean; giftTop: number; playersTop: number; at: Partial<Record<Spot, Pt>> }>({ scale: 1, narrow: false, giftTop: 0, playersTop: 0, at: {} });
    const pageW = fit.narrow ? NARROW_W : PAGE_W;
    const { i, into } = lineOf(local, cues);
    const lineIdx = (words: string) => cues.findIndex(c => c.text.includes(words));
    const [gi, oi, ni] = [lineIdx('adds their gift'), lineIdx('link is optional'), lineIdx('Nobody else can see')];
    const formLine = i < 0 || i < gi ? 'before' : i === gi ? 'gift' : i === oi ? 'optional' : i === ni ? 'nobody' : 'after';
    const form = formAt(formLine, into, table.giftsIn.includes(HOST));
    const hasWrap = !!form.wrap;
    useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        const measure = () => {
            const narrow = box.clientWidth < NARROW_BELOW;
            const scale = box.clientWidth / (narrow ? NARROW_W : PAGE_W);
            // Each spot's place on the page (unscaled, unscrolled): where the host's cursor goes.
            const page = pageRef.current?.getBoundingClientRect();
            const s = pageRef.current ? page!.width / pageRef.current.offsetWidth : scale;
            const at: Partial<Record<Spot, Pt>> = {};
            for (const [k, el] of Object.entries(spots.current)) {
                if (!el || !page) continue;
                // The link's spot is its text box; its clear button sits at the box's right end.
                const r = (k === 'link' ? el.querySelector('input') ?? el : el).getBoundingClientRect();
                at[k as Spot] = { x: (r.left - page.left) / s + Math.min(r.width / s / 2, 60), y: (r.top - page.top) / s + r.height / s / 2 };
                if (k === 'link') at.clear = { x: (r.right - page.left) / s - 18, y: at.link!.y };
            }
            setFit({ scale, narrow, giftTop: giftRef.current?.offsetTop ?? 0, playersTop: playersRef.current?.offsetTop ?? 0, at });
        };
        measure();
        // A switch to one column lays out after this: measure again once it has.
        const again = window.setTimeout(measure, 60);
        const ro = new ResizeObserver(measure);
        ro.observe(box);
        return () => { ro.disconnect(); window.clearTimeout(again); };
    }, [fit.narrow, form.editing, hasWrap]);

    const joined = CAST.filter(c => table.seated.includes(c.id));
    const giftsIn = joined.length >= 2 && joined.every(c => table.giftsIn.includes(c.id));
    // As in a real game: everyone but the host presses I'm ready (the host's Start is theirs).
    // As in a real game: everyone presses I'm ready, the host too, and then the game starts by itself
    // after a short countdown (here it runs out as the lobby section ends).
    const isReady = (id: string) => table.readyIn.includes(id as never);
    const hostReady = isReady(HOST);
    const others = joined.filter(c => c.id !== HOST && !isReady(c.id));
    const ready = giftsIn && joined.every(c => isReady(c.id));
    const startsIn = ready ? Math.max(1, Math.min(5, Math.ceil((end - local) / 1000))) : null;
    const lobbyStatus = !giftsIn || ready || !table.giftsIn.includes(HOST) ? null
        : !hostReady ? (others.length === 0 ? "Everyone else is ready. Press I'm ready and the game starts." : "Your gift is in. Press I'm ready once it's final.")
            : `You're ready. Waiting for ${others.map(c => c.name).join(', ')} to be ready.`;
    const mineIn = table.giftsIn.includes(HOST);

    // While the narrator talks about the gift (three lines), the view is down at the gift form.
    const inviteLine = cues.findIndex(c => c.text.includes('invite link'));
    const onGift = formLine === 'gift' || formLine === 'optional' || formLine === 'nobody';
    // In one column the player list is under the start button: go down to it while people join and ready up.
    const onPeople = i >= 0 && !onGift && (cues[i].text.includes('ready') || (i === inviteLine && into > 1800));
    const scrollY = onGift ? Math.max(0, fit.giftTop - 24) : fit.narrow && onPeople ? Math.max(0, fit.playersTop - 150) : 0;
    const copied = i === inviteLine && into > 1100;

    // The host's own cursor: travels between spots, clicks a few of them.
    const keys = keysFor(cues, end);
    let k = 0;
    while (k + 1 < keys.length && keys[k + 1].t <= local) k++;
    const from = keys[k], to = keys[k + 1];
    const pt = (s: Spot): Pt => fit.at[s] ?? fit.at.rest ?? { x: pageW / 2, y: 200 };
    const cursor: Pt = !to || from.at === to.at
        ? drift(pt(from.at), local, 2)
        : along(drift(pt(from.at), from.t, 2), pt(to.at), (local - from.t) / (to.t - from.t), k);
    const clicking = keys.some(x => x.click && local >= x.t && local < x.t + 250);

    return (
        <div ref={boxRef} className="absolute inset-0 overflow-hidden bg-cream" data-testid="film-lobby" inert>
            <div
                ref={pageRef}
                className="relative origin-top-left transition-transform duration-700 ease-in-out"
                style={{ width: pageW, transform: `scale(${fit.scale}) translateY(${-scrollY}px)` }}
            >
                {/* The host's own mouse pointer. */}
                <MousePointer2
                    data-testid="film-lobby-cursor"
                    data-click={clicking}
                    className={`absolute z-10 w-7 h-7 drop-shadow transition-transform duration-100 ${clicking ? 'scale-75' : ''}`}
                    style={{ left: cursor.x, top: cursor.y, color: 'white', fill: '#1f1813' }}
                    aria-hidden
                />
                <div className={fit.narrow ? 'px-3 pt-12 pb-10' : 'px-6 pt-14 pb-10'}>
                    <div className={`rounded-3xl border-2 border-outline bg-paper grid ${fit.narrow ? 'p-4 grid-cols-1 gap-y-5' : 'p-7 grid-cols-[minmax(0,1fr)_15rem] items-start'}`}>
                        <header className={`${fit.narrow ? 'order-0' : 'col-span-full mb-6'} flex items-baseline gap-3 pb-3 border-b-2 border-festive-red/15`}>
                            <p className="text-3xl font-extrabold text-festive-red">Game Lobby</p>
                            <span className="text-sm font-bold text-gray-500" data-testid="film-lobby-count">
                                {joined.length} {joined.length === 1 ? 'player' : 'players'}
                            </span>
                        </header>

                        {/* One column: this column's two parts go either side of the player list. */}
                        <div className={fit.narrow ? 'contents' : 'col-start-1 space-y-6 min-w-0 border-r border-gray-200 pr-7'}>
                            <section className="space-y-4 order-1">
                                <div>
                                    <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Invite Link</p>
                                    <div className="flex items-center justify-between gap-3 border-b border-gray-200 pb-2">
                                        {/* As the game shows it: the full link, and the game's ID (7 letters and digits) under it. */}
                                        <span className="flex-1 min-w-0">
                                            <span className="block truncate font-mono text-sm text-gray-800" data-testid="film-lobby-invite">https://whiteelephantjam.com/?game={GAME_ID}</span>
                                            <span className="block text-[10px] font-bold text-gray-500 uppercase mt-0.5">Game ID: <span className="font-mono normal-case">{GAME_ID}</span></span>
                                        </span>
                                        <span className={`shrink-0 text-xs font-bold ${copied ? 'text-green-600' : 'text-amber-700'}`} ref={el => { spots.current.copy = el; }}>{copied ? 'Copied' : 'Copy'}</span>
                                    </div>
                                </div>
                                {/* The game's own I'm ready button (no Start button: the game starts once everyone is ready). */}
                                <div
                                    ref={el => { spots.current.start = el; }}
                                    data-testid="film-lobby-ready-button"
                                    data-ready={hostReady}
                                    className={`w-full py-4 rounded-2xl font-bold text-xl flex items-center justify-center gap-3 transition-all duration-300 ${!table.giftsIn.includes(HOST)
                                        ? 'bg-gray-200 text-gray-400'
                                        : hostReady ? 'bg-festive-green/15 text-festive-green ring-2 ring-festive-green' : 'bg-festive-green text-white shadow-xl'}`}
                                >
                                    {hostReady ? <><Check className="w-6 h-6" aria-hidden /> Ready</> : table.giftsIn.includes(HOST) ? "I'm ready" : 'Add your gift first'}
                                </div>
                                {startsIn !== null && (
                                    <p data-testid="film-lobby-countdown" className="text-center font-bold text-lg text-festive-green">
                                        Everyone's ready! The game starts in {startsIn} {startsIn === 1 ? 'second' : 'seconds'}.
                                    </p>
                                )}
                                {/* As in the game: Ready again un-readies (and stops the countdown). */}
                                {hostReady && (
                                    <p className="text-xs text-center text-gray-500" data-testid="film-lobby-unready">
                                        {startsIn !== null ? 'Not yet? Press Ready again to stop the countdown.' : 'Changed your mind? Press it again.'}
                                    </p>
                                )}
                                {lobbyStatus && <p className="text-sm text-center text-festive-red font-medium" data-testid="film-lobby-status">{lobbyStatus}</p>}
                            </section>

                            <section ref={giftRef} className="order-3">
                                <p className="font-bold text-xl mb-4 flex items-center gap-2">
                                    <Gift className="w-5 h-5 text-festive-red" aria-hidden /> Add Your Gift
                                </p>
                                <div className="space-y-3">
                                    {/* As in the game: the shop link first, and it fills in the name, the photo and the wrapping. */}
                                    <div ref={el => { spots.current.link = el; }} className="relative">
                                        <ProductLinkField link={form.link} onChange={() => undefined} photo={MINE.photo} status={form.status} disabled={false} />
                                        {/* The paste itself: the keys, for a moment, by the field. */}
                                        <AnimatePresence>
                                            {form.pasting && (
                                                <motion.span
                                                    data-testid="film-lobby-paste"
                                                    initial={{ opacity: 0, y: 6, scale: 0.8 }}
                                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                                    exit={{ opacity: 0, y: -6 }}
                                                    className="absolute right-2 top-0 rounded-md bg-gray-900 px-2 py-0.5 text-xs font-bold text-white shadow"
                                                >
                                                    ⌘V
                                                </motion.span>
                                            )}
                                        </AnimatePresence>
                                    </div>
                                    <p className="text-xs font-bold text-gray-600">{form.link ? 'Name it (change it if you like)' : 'Or just type what it is'}</p>
                                    <div ref={el => { spots.current.name = el; }} className="input-field text-sm min-h-[2.75rem] flex items-center" data-testid="film-lobby-name">
                                        {form.name || <span className="text-gray-400">e.g. A mystery cactus</span>}
                                    </div>
                                    {/* The wrapping, as the game's wrap picker shows it: a summary, or (after Change) a pick for each part. */}
                                    <div className={`relative text-xs text-gray-500 pl-1 ${form.wrap ? '' : 'invisible'}`} data-testid="film-lobby-wrap">
                                        <p className={form.editing ? 'invisible' : ''}>
                                            Wrapped as <span className="font-semibold text-gray-700">{form.wrap ? wrapped(form.wrap) : ''}</span>
                                            {form.fromShop && " (sized from the shop's listing)"}{' '}
                                            <span ref={el => { spots.current.change = el; }} className="font-bold text-festive-red underline underline-offset-2">Change</span>
                                        </p>
                                        <div className={`space-y-1.5 ${form.editing ? '' : 'invisible absolute inset-x-0 top-0'}`} data-testid="film-lobby-wrap-editor" data-open={form.editing}>
                                            <div className="grid grid-cols-2 gap-1.5">
                                                {([
                                                    ['size', SIZE_LABELS[(form.wrap ?? DEFAULT_WRAP).size]],
                                                    ['shape', SHAPE_LABELS[(form.wrap ?? DEFAULT_WRAP).shape]],
                                                    ['weight', WEIGHT_LABELS[(form.wrap ?? DEFAULT_WRAP).weight]],
                                                    ['sound', SOUND_LABELS[soundOf(form.wrap ?? DEFAULT_WRAP)]],
                                                ] as const).map(([k, label]) => (
                                                    <span
                                                        key={k}
                                                        ref={el => { spots.current[k] = el; }}
                                                        className="flex items-center justify-between gap-1 rounded-lg border border-gray-200 bg-paper px-2 py-1.5 text-sm font-semibold text-gray-700 min-w-0"
                                                    >
                                                        <span className="truncate">{label}</span>
                                                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden />
                                                    </span>
                                                ))}
                                            </div>
                                            <p>
                                                Everyone sees the size and shape. Players shake the gift to feel the weight and hear the sound.{' '}
                                                <span ref={el => { spots.current.done = el; }} className="font-bold text-gray-700 underline underline-offset-2">Done</span>
                                            </p>
                                        </div>
                                    </div>
                                    <div ref={el => { spots.current.add = el; }} className={`btn-secondary w-full text-center transition-transform ${form.adding ? 'scale-95' : ''}`}>
                                        {mineIn ? 'Save Changes' : 'Add to Pile'}
                                    </div>
                                    {mineIn && <p className="text-xs text-center text-festive-green font-semibold">Gift submitted. You can edit or retract it until the game starts.</p>}
                                    <div className="space-y-1.5">
                                        <div className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden>
                                            <div
                                                className={`h-full rounded-full transition-all duration-500 ${ready ? 'bg-festive-green' : 'bg-festive-gold'}`}
                                                style={{ width: `${joined.length ? Math.min(100, (table.giftsIn.length / joined.length) * 100) : 0}%` }}
                                            />
                                        </div>
                                        <p className="text-xs text-center text-gray-500" data-testid="film-lobby-gifts">
                                            {table.giftsIn.length} / {joined.length} gifts ready
                                        </p>
                                    </div>
                                </div>
                            </section>
                        </div>

                        <section ref={playersRef} className={fit.narrow ? 'order-2 min-w-0' : 'col-start-2 min-w-0 pl-5'}>
                            <p className="text-xl font-bold mb-2" ref={el => { spots.current.rest = el; }}>Players</p>
                            <div className="divide-y divide-gray-100">
                                <AnimatePresence initial={false}>
                                    {joined.map(c => (
                                        <motion.div
                                            key={c.id}
                                            layout
                                            initial={{ opacity: 0, x: -30, scale: 0.9 }}
                                            animate={{ opacity: 1, x: 0, scale: 1 }}
                                            transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                                            className={`flex items-center gap-3 px-3 py-3 ${c.id === HOST ? 'bg-festive-gold/10 rounded-lg' : ''}`}
                                            data-testid="film-lobby-player"
                                        >
                                            <PersonAvatar color={playerColor(CAST.findIndex(x => x.id === c.id))} className="w-10 h-10 rounded-full shrink-0" />
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className={`truncate font-semibold ${c.id === HOST ? 'text-festive-red-dark' : 'text-gray-700'}`}>
                                                        {c.name} {c.id === HOST && '(You)'}
                                                    </span>
                                                    {c.id === HOST && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-festive-red/10 text-festive-red-dark font-bold uppercase">Host</span>}
                                                    <AnimatePresence>
                                                        {isReady(c.id) && (
                                                            <motion.span
                                                                data-testid="film-lobby-ready"
                                                                initial={{ scale: 0.4, opacity: 0 }}
                                                                animate={{ scale: 1, opacity: 1 }}
                                                                transition={{ type: 'spring', stiffness: 420, damping: 18 }}
                                                                className="text-[10px] px-1.5 py-0.5 rounded-full bg-festive-green/10 text-festive-green font-bold uppercase"
                                                            >
                                                                Ready
                                                            </motion.span>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                                <p className="text-xs text-gray-500">{!table.giftsIn.includes(c.id) ? 'No gift yet' : isReady(c.id) ? '' : 'Not ready'}</p>
                                            </div>
                                        </motion.div>
                                    ))}
                                </AnimatePresence>
                            </div>
                        </section>
                    </div>
                </div>
            </div>
        </div>
    );
};
