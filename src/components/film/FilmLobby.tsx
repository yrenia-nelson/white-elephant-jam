import { useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Gift, MousePointer2 } from 'lucide-react';
import { PersonAvatar } from '../PersonAvatar';
import { playerColor } from '../playerColor';
import { ProductLinkField } from '../ProductLink';
import { CAST, HOST, PROPS, type FilmTable } from './script';
import { along, drift, type Pt } from './filmCursor';
import { SHAPE_LABELS, SIZE_LABELS, SOUND_LABELS, soundOf } from '../../../shared/wrap';

/** The lobby as seen by the host, who adds the cast iron skillet by pasting its shop link. */
const MINE = PROPS.find(p => p.from === HOST)!;
const SHOP_LINK = 'https://www.amazon.com/dp/B00006JSUA';
const GIFT_NAME = 'Cast iron skillet';
/** What the shop's listing says about it, as the gift form reads it out ("Wrapped as a heavy shoebox · flat · thuds"). */
const WRAPPED = `heavy ${SIZE_LABELS[MINE.wrap.size].toLowerCase()} · ${SHAPE_LABELS[MINE.wrap.shape].toLowerCase()} · ${SOUND_LABELS[soundOf(MINE.wrap)].toLowerCase()}`;
/**
 * The host's gift, in ms into the narrator's gift line: the link is pasted (all at once, as you'd paste
 * it from the shop's page; a "⌘V" flashes by the field), the shop is looked up, the
 * name, photo and wrapping come in, and Add to Pile is pressed (the script adds the gift at ADD).
 */
const PASTE = 2400, LOOKING = 2500, FOUND = 4000, ADD = 9000;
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

type Spot = 'rest' | 'copy' | 'link' | 'add' | 'start';
/** The host's cursor: where it is at each moment (it travels between spots, and clicks some). */
type Key = { t: number; at: Spot; click?: boolean };
const keysFor = (cues: Array<{ at: number; text: string }>, end: number): Key[] => {
    const cue = (words: string) => cues.find(c => c.text.includes(words))?.at ?? -1;
    const invite = cue('invite link');
    const gift = cue('adds their gift');
    const keys: Key[] = [
        { t: 0, at: 'rest' },
        { t: invite + 200, at: 'rest' }, { t: invite + 1100, at: 'copy', click: true }, { t: invite + 1500, at: 'copy' }, { t: invite + 2400, at: 'rest' },
        { t: gift, at: 'rest' }, { t: gift + PASTE - 700, at: 'link', click: true }, { t: gift + ADD - 1100, at: 'link' }, { t: gift + ADD - 450, at: 'add', click: true }, { t: gift + ADD, at: 'add' }, { t: gift + ADD + 1200, at: 'rest' },
        { t: end - 2000, at: 'rest' }, { t: end - 950, at: 'start', click: true },
    ];
    return keys.filter(k => k.t >= 0).sort((a, b) => a.t - b.t);
};

/**
 * The film's lobby: a small copy of the game's lobby screen (its header, invite link, start button,
 * gift form and player list). The cast joins and adds gifts; the view scrolls to whatever the
 * narrator is talking about, and the host pastes a shop link for their gift.
 */
export const FilmLobby = ({ table, local, cues, end, pressing }: { table: FilmTable; local: number; cues: Array<{ at: number; text: string }>; end: number; pressing: boolean }) => {
    const boxRef = useRef<HTMLDivElement>(null);
    const giftRef = useRef<HTMLElement>(null);
    const playersRef = useRef<HTMLElement>(null);
    const pageRef = useRef<HTMLDivElement>(null);
    const spots = useRef<Partial<Record<Spot, HTMLElement | null>>>({});
    const [fit, setFit] = useState<{ scale: number; narrow: boolean; giftTop: number; playersTop: number; at: Partial<Record<Spot, Pt>> }>({ scale: 1, narrow: false, giftTop: 0, playersTop: 0, at: {} });
    const pageW = fit.narrow ? NARROW_W : PAGE_W;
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
                const r = el.getBoundingClientRect();
                at[k as Spot] = { x: (r.left - page.left) / s + Math.min(r.width / s / 2, 60), y: (r.top - page.top) / s + r.height / s / 2 };
            }
            setFit({ scale, narrow, giftTop: giftRef.current?.offsetTop ?? 0, playersTop: playersRef.current?.offsetTop ?? 0, at });
        };
        measure();
        // A switch to one column lays out after this: measure again once it has.
        const again = window.setTimeout(measure, 60);
        const ro = new ResizeObserver(measure);
        ro.observe(box);
        return () => { ro.disconnect(); window.clearTimeout(again); };
    }, [fit.narrow]);

    const joined = CAST.filter(c => table.seated.includes(c.id));
    const giftsIn = joined.length >= 2 && joined.every(c => table.giftsIn.includes(c.id));
    // As in a real game: everyone but the host presses I'm ready (the host's Start is theirs).
    const isReady = (id: string) => id === HOST || table.readyIn.includes(id as never);
    const waitingOn = joined.filter(c => !isReady(c.id));
    const ready = giftsIn && waitingOn.length === 0;
    const startText = ready ? 'Start Game' : joined.length < 2 ? 'Need 2+ players' : !giftsIn ? 'Waiting on gifts' : 'Waiting for everyone to be ready';
    const lobbyStatus = giftsIn && waitingOn.length > 0 ? `Waiting for ${waitingOn.map(c => c.name).join(', ')} to be ready.` : null;
    const mineIn = table.giftsIn.includes(HOST);

    // The gift line (the 4th): scroll down to the gift form, type the shop link, the photo comes up.
    const { i, into } = lineOf(local, cues);
    const inviteLine = cues.findIndex(c => c.text.includes('invite link'));
    const onGift = i >= 0 && cues[i].text.includes('adds their gift');
    const typed = mineIn || (onGift && into >= PASTE) ? SHOP_LINK : '';
    const pasting = onGift && into >= PASTE - 250 && into < PASTE + 650;
    const status = mineIn || (onGift && into > FOUND) ? 'found' : onGift && into > LOOKING ? 'looking' : 'none';
    const name = status === 'found' ? GIFT_NAME : '';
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
                                        <span className="truncate font-mono text-sm text-gray-800">whiteelephantjam.com/?game=PICKLE</span>
                                        <span className={`shrink-0 text-xs font-bold ${copied ? 'text-green-600' : 'text-amber-700'}`} ref={el => { spots.current.copy = el; }}>{copied ? 'Copied' : 'Copy'}</span>
                                    </div>
                                </div>
                                <div
                                    ref={el => { spots.current.start = el; }}
                                    data-testid="film-lobby-start"
                                    data-ready={ready}
                                    className={`w-full py-4 rounded-2xl text-center font-bold text-xl transition-all duration-300 ${ready ? 'bg-festive-green text-white shadow-xl' : 'bg-gray-200 text-gray-400'} ${pressing ? 'scale-95 ring-4 ring-festive-gold' : ''}`}
                                >
                                    {startText}
                                </div>
                                {lobbyStatus && <p className="text-sm text-center text-festive-red font-medium" data-testid="film-lobby-status">{lobbyStatus}</p>}
                            </section>

                            <section ref={giftRef} className="order-3">
                                <p className="font-bold text-xl mb-4 flex items-center gap-2">
                                    <Gift className="w-5 h-5 text-festive-red" aria-hidden /> Add Your Gift
                                </p>
                                <div className="space-y-3">
                                    {/* As in the game: the shop link first, and it fills in the name, the photo and the wrapping. */}
                                    <div ref={el => { spots.current.link = el; }} className="relative">
                                        <ProductLinkField link={typed} onChange={() => undefined} photo={MINE.photo} status={status} disabled={false} />
                                        {/* The paste itself: the keys, for a moment, by the field. */}
                                        <AnimatePresence>
                                            {pasting && (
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
                                    <p className="text-xs font-bold text-gray-600">{typed ? 'Name it (change it if you like)' : 'Or just type what it is'}</p>
                                    <div className="input-field text-sm min-h-[2.75rem] flex items-center" data-testid="film-lobby-name">
                                        {name || <span className="text-gray-400">e.g. A mystery cactus</span>}
                                    </div>
                                    {name && (
                                        <p className="text-xs text-gray-500 pl-1" data-testid="film-lobby-wrap">
                                            Wrapped as <span className="font-semibold text-gray-700">{WRAPPED}</span> (sized from the shop's listing)
                                        </p>
                                    )}
                                    <div ref={el => { spots.current.add = el; }} className={`btn-secondary w-full text-center transition-transform ${onGift && into > ADD - 450 && into < ADD - 100 ? 'scale-95' : ''}`}>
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
                                                        {c.id !== HOST && isReady(c.id) && (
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
