import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { knownShape } from '../../../shared/wrap';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeftRight, Check, ChevronDown, Gift, Hand, Link2, Lock, MousePointer2, PackageOpen, Pause, Play, RotateCcw, UserPlus, Vibrate } from 'lucide-react';
import { Burglar } from '../Burglar';
import { layoutTable, SIZE_K } from '../table3d/layout';
import type { SceneModel, TableScene } from '../table3d/scene';
import { giftLookAt } from '../giftLook';
import { sceneInside, sceneLook } from '../table3d/sceneGift';
import type { Gift as GiftState } from '../../../shared/protocol';
import { playerColor } from '../playerColor';
import { ProductPhoto } from '../ProductLink';
import { StealRing } from '../StealRing';
import { LockBadge } from '../LockBadge';
import { SoundToggle } from '../../audio/SoundToggle';
import * as sfx from '../../audio/sfx';
import { createFilmSound, type FilmSound } from './narration';
import { FilmLobby } from './FilmLobby';
import { UnwrapReveal } from '../UnwrapReveal';
import { StealReveal } from '../StealReveal';
import { BoomerangBanner } from '../boomerang';
import { BOOMERANG_MOMENT_MS } from '../../../shared/protocol';
import { revealAt } from './filmReveals';
import { FilmUnwrap3D } from './FilmUnwrap3D';
import { canFilm3D } from './film3d';
import { loadUnwrapScene, prepareWrappedGifts } from '../unwrap3d/prepare';
import { feedAt, type FeedKind } from './filmFeed';
import { giftPhrase } from '../stealBeats';
import { along, cursorPhase, drift, type Pt } from './filmCursor';
import { BEATS, CAST, CHAPTERS, CHAPTER_STARTS, FILM_MS, PROPS, captionAt, chapterAt, chapterSlug, clock, filmFlair, tableAt } from './script';
import { INFO_PATHS } from '../infoPaths';
import { figureLook, nameTagY } from '../table3d/figureLook';

const FLOOR = -0.9;
const ORDER = CAST.map(c => c.id);
/** The camera sits behind C, so A (the star) faces it from across the table. */
const VIEWER = 'c';

type Overlay = { seats: Array<{ id: string; x: number; y: number }>; items: Array<{ id: string; x: number; y: number }>; mine: { x: number; y: number } | null };
/** The gift the viewer (C) brought: pointed out on the pile, since each gifter knows their own. */
const MINE = PROPS.find(p => p.from === VIEWER)!.id;
/** The reveals clear themselves on the film's clock, not their own. */
const noop = () => undefined;
/** The feed's little icon for each kind of event. */
const FEED_ICON: Record<FeedKind, (p: { className?: string }) => React.ReactNode> = {
    join: p => <UserPlus {...p} aria-hidden />,
    gift: p => <Gift {...p} aria-hidden />,
    ready: p => <Check {...p} aria-hidden />,
    start: p => <Play {...p} aria-hidden />,
    keep: p => <Check {...p} aria-hidden />,
    turn: p => <ChevronDown {...p} aria-hidden />,
    shake: p => <Vibrate {...p} aria-hidden />,
    open: p => <PackageOpen {...p} aria-hidden />,
    steal: p => <Burglar {...p} />,
    swap: p => <ArrowLeftRight {...p} aria-hidden />,
    boomerang: p => <RotateCcw {...p} aria-hidden />,
    lock: p => <Lock {...p} aria-hidden />,
};
/** The lobby chapter: the film rewinds into it. */
const LOBBY_CHAPTER = CHAPTERS.findIndex(c => c.lobby);
const REWIND_IN_MS = 1600;
const REWIND_OUT_MS = 700;
/** The front page's live table plays the game itself, over and over: from the first turn to the end. */
const AMBIENT_FROM = CHAPTERS.findIndex(c => c.title === 'Taking turns');
const AMBIENT_TO = CHAPTERS.findIndex(c => c.title === 'Boomerang mode');
/** Under Reduce Motion it holds still on a table with gifts open (the start of the end). */
const AMBIENT_STILL = CHAPTERS.findIndex(c => c.title === 'The end');
/** The live table's players go by first names (in the film they're Gifters A to D, as the narrator calls them). */
const DEMO_NAMES: Record<string, string> = { a: 'Priya', b: 'Marcus', c: 'June', d: 'Diego' };
/**
 * The front page's game is a party of nine, not the film's four: five more sit round the table with
 * their gifts still wrapped in the pile (their turns come after the loop ends, so they only watch).
 */
const EXTRAS = [
    { id: 'e', name: 'Sam', wrap: { size: 'big', shape: 'box', weight: 'heavy', sound: 'rattle' } },
    { id: 'f', name: 'Aiko', wrap: { size: 'pocket', shape: 'sack' } },
    { id: 'g', name: 'Tomás', wrap: { size: 'shoebox', shape: 'tube', weight: 'light' } },
    { id: 'h', name: 'Bea', wrap: { size: 'shoebox', shape: 'box', weight: 'medium', sound: 'slosh' } },
    { id: 'i', name: 'Kofi', wrap: { size: 'huge', shape: 'box', weight: 'light', sound: 'rustle' } },
] as const satisfies ReadonlyArray<{ id: string; name: string; wrap: NonNullable<GiftState['wrap']> }>;
for (const x of EXTRAS) DEMO_NAMES[x.id] = x.name;
const EXTRA_GIFTS: GiftState[] = EXTRAS.map((x, i) => ({ id: `g${5 + i}`, description: 'A gift', icon: '🎁', submittedById: x.id, ownerId: null, isUnwrapped: false, stealsLeft: 3, wrap: x.wrap }));
/** Everyone's place in the colors: the film's four, then the front page's extras. */
const COLOR_ORDER: string[] = [...CAST.map(c => c.id), ...EXTRAS.map(x => x.id)];
/**
 * The live table's gifts: what's in them (cool things people would want, rather than the film's gags),
 * with photos we serve ourselves (public/demo-gifts), so the front page loads nothing from a shop.
 * Their wrapping, and how each feels when shaken, are the film's. The star, stolen till it locks, is g1.
 */
const DEMO_GIFTS: Record<string, { what: string; emoji: string; photo: string }> = {
    g1: { what: 'A LEGO orchid', emoji: '🌸', photo: '/demo-gifts/lego-orchid.webp' },
    g2: { what: 'A four-pack of AirTag keychains', emoji: '🔑', photo: '/demo-gifts/airtag-keychains.webp' },
    g3: { what: 'A four-pack of TagVaults', emoji: '🎒', photo: '/demo-gifts/tagvaults.webp' },
    g4: { what: 'An ESP32 touchscreen', emoji: '📟', photo: '/demo-gifts/esp32-touchscreen.webp' },
};
/** The feed's lines (written with the film's names and gifts) with the live table's. */
const demoNames = (text: string) => {
    const named = CAST.reduce((t, c) => t.replaceAll(c.name, DEMO_NAMES[c.id]), text);
    return PROPS.reduce((t, p) => t.replaceAll(giftPhrase(p.what), giftPhrase(DEMO_GIFTS[p.id].what)).replaceAll(p.what.replace(/^(A|An|The) /, 'The '), DEMO_GIFTS[p.id].what.replace(/^(A|An|The) /, 'The ')), named);
};
/**
 * The live table has no narrator to wait for, so it fast-forwards between the moves: each plays at full
 * speed for as long as it takes to happen on the table (a steal's chase, a reveal), then the clock runs
 * AMBIENT_FAST times over until AMBIENT_LEAD before the next one.
 */
const AMBIENT_FAST = 4;
const AMBIENT_LEAD = 1800;
const AMBIENT_HOLD = (b: (typeof BEATS)[number]) =>
    b.move?.kind === 'steal' || b.move?.kind === 'swap' ? 8000 : b.move?.kind === 'open' ? 6500 : b.shake ? 3500 : b.move?.kind === 'keep' ? 3000 : b.emote ? 2500 : 1500;
/**
 * Where the live table's loop starts: just before the first shake, with Priya's turn already on, so the
 * first seconds a visitor sees are a cursor over the pile, a shake with the camera in close, the pickle
 * opened, and then stolen.
 */
const AMBIENT_START = BEATS.find(b => b.shake && b.t >= CHAPTER_STARTS[AMBIENT_FROM])!.t - 1200;
/** How long the camera stays in close on a gift being shaken (ms; shakes play at full speed). */
const AMBIENT_SHAKE_CLOSE = 2600;
const AMBIENT_QUIET: Array<[number, number]> = (() => {
    const from = AMBIENT_START, to = CHAPTER_STARTS[AMBIENT_TO];
    const out: Array<[number, number]> = [];
    let busyUntil = from;
    for (const b of BEATS.filter(x => x.t >= from && x.t < to)) {
        if (b.t - AMBIENT_LEAD > busyUntil) out.push([busyUntil, b.t - AMBIENT_LEAD]);
        busyUntil = Math.max(busyUntil, b.t + AMBIENT_HOLD(b));
    }
    if (to > busyUntil) out.push([busyUntil, to]);
    return out;
})();
/** Into the "wanders off" line: "Let them go last" is pointed out, then "Mark Gifter D away". */
const STUCK_LAST = 2400;
const STUCK_AWAY = 6200;
/** Into the "drops out" line: the link is copied, then D is back. */
const RELINK_COPY = 6400;
const RELINK_BACK = 9200;
/** Into the "closed the tab" line: the front page's Rejoin is tapped, and D is back. */
const REJOIN_TAP = 5400;
const person = (id: string, name: string) => ({ id, name, color: playerColor(COLOR_ORDER.indexOf(id)) });

/**
 * The orientation film: the real table and players acting out a whole game, narrated by a friendly
 * host over lounge music (captions show every line; the sound toggle silences it all).
 * It starts paused on its title card; chapters can be picked. `autoplay` starts it playing at once,
 * at `startChapter` (for a click that opens it, such as the front page's "Watch how it works").
 * `cueChapter` (a link to a part, How to Play's …#film-stealing) opens it paused at the start of that
 * chapter, its picture showing, for Play to start (the browser wants a click before it plays sound).
 */
export const OrientationFilm = ({ autoplay = false, startChapter = 0, cueChapter, ambient = false }: { autoplay?: boolean; startChapter?: number; cueChapter?: number; ambient?: boolean } = {}) => {
    // `ambient`: the front page's live table. The game alone (no title cards, lobby or help), silent, with no
    // captions or controls, round and round; it holds still off screen, in a hidden tab and under Reduce Motion.
    const nameOf = useCallback((id: string) => (ambient ? DEMO_NAMES[id] : CAST.find(c => c.id === id)!.name), [ambient]);
    const still = ambient && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const startMs = ambient ? (still ? CHAPTER_STARTS[AMBIENT_STILL] : AMBIENT_START) : autoplay ? CHAPTER_STARTS[startChapter] ?? 0 : cueChapter !== undefined ? CHAPTER_STARTS[cueChapter] ?? 0 : 0;
    const boxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sceneRef = useRef<TableScene | null>(null);
    const [ready, setReady] = useState(false);
    const [noGl, setNoGl] = useState(false);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [ms, setMs] = useState(startMs);
    const [playing, setPlaying] = useState(autoplay || (ambient && !still));
    const [overlay, setOverlay] = useState<Overlay>({ seats: [], items: [], mine: null });
    // A shake: what the shaker felt, big on the table for a moment (the game's own card).
    const [feel, setFeel] = useState<{ who: string; line: string; key: number } | null>(null);
    useEffect(() => {
        if (!feel) return;
        const t = window.setTimeout(() => setFeel(f => (f?.key === feel.key ? null : f)), 3200);
        return () => window.clearTimeout(t);
    }, [feel]);
    // Emotes fire as the clock passes their beat (not when you jump to a chapter).
    const lastMs = useRef(startMs);
    // Bumped on a jump or on Play, so a reveal on screen restarts at the right beat (they run on their own clocks).
    const [epoch, setEpoch] = useState(0);
    // A click on the picture: a Play or Pause sign that fades in and out over it.
    const [flash, setFlash] = useState<{ kind: 'play' | 'pause'; key: number } | null>(null);

    // The 3D table loads on first Play (the page doesn't pay for it until then).
    const [started, setStarted] = useState(autoplay || cueChapter !== undefined || ambient);
    useEffect(() => {
        if (!started) return;
        let alive = true;
        import('../table3d/scene').then(({ createTableScene }) => {
            if (!alive || !canvasRef.current) return;
            try {
                const scene = createTableScene(canvasRef.current);
                scene.setCanHandle(false);
                sceneRef.current = scene;
                setReady(true);
            } catch {
                setNoGl(true);
            }
        }).catch(() => alive && setNoGl(true));
        return () => {
            alive = false;
            sceneRef.current?.dispose();
            sceneRef.current = null;
        };
    }, [started]);

    // 3D once its scene has arrived (seconds in, long before the first unwrap); 2D if WebGL fails.
    const [scene3D, setScene3D] = useState(false);
    const [no3D, setNo3D] = useState(false);
    // The game's 3D unwrap: fetch its scene and work out each gift's paper ahead of time, as a game does.
    useEffect(() => {
        let live = true;
        void loadUnwrapScene().then(m => live && setScene3D(!!m));
        void prepareWrappedGifts([...PROPS.map(p => ({ id: p.id, wrap: p.wrap })), ...EXTRA_GIFTS.map(g => ({ id: g.id, wrap: g.wrap! }))]);
        return () => { live = false; };
    }, []);

    // The narrator and music follow the clock: they start with Play (a click, so the browser allows
    // sound), stop on pause and pick up mid-line after a jump.
    const soundRef = useRef<FilmSound | null>(null);
    useEffect(() => {
        if (!started || ambient) return;
        soundRef.current ??= createFilmSound();
        soundRef.current.sync(ms, playing);
    }, [started, ms, playing, ambient]);
    useEffect(() => () => soundRef.current?.dispose(), []);
    // A hidden tab stops the picture (no frames), so stop the film rather than let the sound run on.
    useEffect(() => {
        if (ambient) return;
        const onHide = () => document.hidden && setPlaying(false);
        document.addEventListener('visibilitychange', onHide);
        return () => document.removeEventListener('visibilitychange', onHide);
    }, [ambient]);
    // The live table plays while it's on screen in a showing tab, and stops when it isn't.
    useEffect(() => {
        const el = boxRef.current;
        if (!ambient || still || !el) return;
        let seen = true;
        const sync = () => setPlaying(seen && !document.hidden);
        const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); });
        io.observe(el);
        document.addEventListener('visibilitychange', sync);
        return () => { io.disconnect(); document.removeEventListener('visibilitychange', sync); };
    }, [ambient, still]);

    useEffect(() => {
        const el = boxRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // The clock.
    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        let prev = performance.now();
        const tick = (now: number) => {
            const real = Math.min(100, now - prev);
            prev = now;
            setMs(m => {
                const dt = ambient && AMBIENT_QUIET.some(([a, b]) => m >= a && m < b) ? real * AMBIENT_FAST : real;
                // The live table: back to the first shake (the gifts go back on the pile) once the game ends.
                if (ambient && m + dt >= CHAPTER_STARTS[AMBIENT_TO]) {
                    lastMs.current = AMBIENT_START;
                    setEpoch(e => e + 1);
                    return AMBIENT_START;
                }
                const next = Math.min(FILM_MS, m + dt);
                if (next >= FILM_MS) setPlaying(false);
                return next;
            });
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, ambient]);

    // The table: rebuilt only when a move happens (which moves have happened is all that matters).
    const movesDone = BEATS.filter(b => b.move && b.t <= ms).length;
    const table = useMemo(() => {
        const t = tableAt(BEATS.filter(b => b.move)[movesDone - 1]?.t ?? -1);
        if (!ambient) return t;
        const gifts = t.gifts.map(g => ({ ...g, description: DEMO_GIFTS[g.id].what, icon: DEMO_GIFTS[g.id].emoji, photo: DEMO_GIFTS[g.id].photo }));
        // The party of nine: the extras sit after the film's four, in turn order, gifts in the pile.
        return { ...t, seated: [...t.seated, ...EXTRAS.map(x => x.id)] as typeof t.seated, gifts: t.onTable ? [...gifts, ...EXTRA_GIFTS] : gifts };
    }, [movesDone, ambient]);
    // Only who has joined sits at the table (in the lobby they arrive one by one).
    const layout = useMemo(() => layoutTable(table.seated.map(id => ({ id })), table.seated, table.gifts, VIEWER), [table]);
    const model = useMemo<SceneModel>(() => {
        const pile = new Map(layout.pile.map(p => [p.giftId, p]));
        const gifts: SceneModel['gifts'] = [];
        table.gifts.forEach((g, i) => {
            // The same look as in a game: paper and its pattern, a sack's own colors, each gift's stretch.
            const look = sceneLook(g, giftLookAt(i));
            if (!g.isUnwrapped) {
                const p = pile.get(g.id);
                if (p && table.onTable) gifts.push({ id: g.id, state: 'wrapped', ...look, k: p.k, x: p.x, y: p.y, z: p.z, rotY: p.rotY });
            } else if (g.ownerId) {
                const spot = layout.spots.get(g.ownerId);
                if (spot) gifts.push({ id: g.id, state: 'opened', ...look, k: SIZE_K[g.wrap?.size ?? 'shoebox'], inside: sceneInside(g.wrap), x: spot.x, y: 0, z: spot.z, rotY: -spot.angle });
            }
        });
        const seats = layout.seats.map(s => ({ playerId: s.playerId, x: s.x, z: s.z, scale: s.scale, color: playerColor(COLOR_ORDER.indexOf(s.playerId)), active: s.playerId === table.activeId }));
        return { hw: layout.hw, hd: layout.hd, extentX: layout.extentX, extentZ: layout.extentZ, gifts, seats, selectedId: null, framing: 'room' };
    }, [layout, table]);

    const reproject = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        setOverlay({
            seats: layout.seats.map(s => ({ id: s.playerId, ...scene.project(s.x, FLOOR + nameTagY(figureLook(s.playerId)) * s.scale, s.z) })),
            items: table.gifts.filter(g => g.isUnwrapped && g.ownerId).flatMap(g => {
                const at = scene.worldOf(g.id);
                return at ? [{ id: g.id, ...scene.project(at[0], at[1] + 1.1, at[2]) }] : [];
            }),
            mine: (() => {
                const g = table.gifts.find(x => x.id === MINE);
                const at = g && table.onTable && !g.isUnwrapped ? scene.worldOf(MINE) : null;
                return at ? scene.project(at[0], at[1] + 0.15, at[2]) : null;
            })(),
        });
    }, [layout, table]);

    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene || !size.w) return;
        scene.resize(size.w, size.h);
        scene.update(model);
        scene.setHandlers({ onView: () => reproject() });
        const raf = requestAnimationFrame(reproject);
        return () => cancelAnimationFrame(raf);
    }, [ready, model, size, reproject]);

    // The active gifter's cursor, like other players' cursors in the game: it rests by their seat and
    // reaches for the gift they open, steal or shake. Drawn straight onto its element every frame.
    const cursorRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = cursorRef.current;
        const scene = sceneRef.current;
        if (!el) return;
        const c = CHAPTERS[chapterAt(ms)];
        const plan = !scene || !ready || c.card || c.lobby ? null : cursorPhase(ms, table.activeId);
        if (!plan || !scene) { el.style.opacity = '0'; return; }
        const who = plan.phase === 'rest' ? plan.who : plan.reach.who;
        const seat = layout.seats.find(x => x.playerId === who);
        if (!seat) { el.style.opacity = '0'; return; }
        // Home: on the table's edge in front of their seat.
        const home: Pt = scene.project(seat.x * 0.62, 0.35, seat.z * 0.62);
        const seed = ORDER.indexOf(who as never);
        const giftAt = (id: string): Pt => {
            const w = scene.worldOf(id);
            return w ? scene.project(w[0], w[1], w[2]) : home;
        };
        let p: Pt;
        let holding = false;
        if (plan.phase === 'rest') p = drift(home, ms, seed);
        else if (plan.phase === 'to') p = along(drift(home, plan.reach.start, seed), giftAt(plan.reach.gift), plan.t, seed);
        else if (plan.phase === 'at') {
            const g = giftAt(plan.reach.gift);
            holding = plan.reach.hold;
            // A shake: the hand wiggles with the gift. A click: it stays put.
            p = holding ? { x: g.x + 7 * Math.sin(plan.t * 40), y: g.y - 4 * Math.abs(Math.sin(plan.t * 40)) } : g;
        } else p = along(giftAt(plan.reach.gift), drift(home, ms, seed), plan.t, seed + 1);
        el.style.opacity = '1';
        el.style.transform = `translate(${p.x}px, ${p.y}px)`;
        el.style.setProperty('--cursor', playerColor(seed));
        el.dataset.holding = String(holding);
        el.dataset.who = who;
        const name = el.querySelector('[data-name]');
        if (name) name.textContent = nameOf(who);
        // A click: a little press as it lands.
        el.dataset.click = String(plan.phase === 'at' && !plan.reach.hold && plan.t < 0.6);
    }, [ms, ready, table, layout, nameOf]);

    // On the pile the gifts are still landing: keep the "brought this" marker on its gift as it settles.
    const onPile = CHAPTERS[chapterAt(ms)].title === 'The pile';
    useEffect(() => {
        if (!ready || !onPile) return;
        const id = window.setInterval(reproject, 200);
        return () => window.clearInterval(id);
    }, [ready, onPile, reproject]);

    const unfocus = useRef(0);
    useEffect(() => () => window.clearTimeout(unfocus.current), []);
    // Emotes whose beat the clock just passed.
    useEffect(() => {
        const scene = sceneRef.current;
        const from = lastMs.current;
        lastMs.current = ms;
        if (!scene || !ready || ms <= from) return;
        let shook: { who: string; line: string; key: number } | null = null;
        for (const b of BEATS) {
            if (b.t <= from || b.t > ms) continue;
            if (b.shake) {
                const sh = b.shake;
                const wrap = PROPS.find(p => p.id === sh.gift)!.wrap;
                scene.shake(sh.gift);
                if (!ambient) sfx.shakeInside(wrap.weight, knownShape(wrap.shape), wrap.sound);
                // The live table moves in close on it, and back out once it's put down.
                if (ambient) {
                    scene.focus(sh.gift);
                    window.clearTimeout(unfocus.current);
                    unfocus.current = window.setTimeout(() => sceneRef.current?.focus(null), AMBIENT_SHAKE_CLOSE);
                }
                shook = { who: sh.who, line: sh.feel, key: b.t };
            }
            // A steal is acted out at the table: the thief runs over, grabs it and runs back (the others react).
            const m = b.move;
            // A swap on the way back too: they run over for it (their own gift goes the other way).
            if (m?.kind === 'steal' || m?.kind === 'swap') {
                const from = tableAt(b.t - 1).gifts.find(g => g.id === m.gift)?.ownerId;
                if (from) scene.steal(m.gift, from, m.who, filmFlair(m));
                // The way back's swap: the thief's own gift goes the other way in a crossing arc.
                const mine = m.kind === 'swap' ? tableAt(b.t - 1).gifts.find(g => g.ownerId === m.who)?.id : undefined;
                if (mine && filmFlair(m).arcs) scene.swapArcs(mine, m.gift);
            }
            // Boomerang mode: play turns round, and the boomerang flies round the table.
            if (b.fling) {
                scene.boomerang();
                if (!ambient) sfx.chime();
            }
            if (!b.emote) continue;
            const e = b.emote;
            const who = e.who === 'others' ? ORDER.filter(id => !(e.except ?? []).includes(id)) : [e.who];
            for (const id of who) scene.emote(id, e.kind, e.toward);
        }
        // Opened gifts glide to their holder: keep their emoji with them for a moment.
        const t = window.setTimeout(reproject, 900);
        const f = shook && window.setTimeout(() => setFeel(shook), 0);
        return () => { window.clearTimeout(t); if (f) window.clearTimeout(f); };
    }, [ms, ready, reproject, ambient]);

    const chapter = chapterAt(ms);
    const card = CHAPTERS[chapter].card;
    const lobby = !!CHAPTERS[chapter].lobby;
    const caption = captionAt(ms);
    /** The narrator is explaining the steal ring: the opened gifts get bigger and their rings light up. */
    const ringCallout = !!caption?.startsWith('See the ring');
    // The line being said, and how far into it (for the little scenes that act a line out).
    const cue = (() => {
        const local = ms - CHAPTER_STARTS[chapter];
        const said = CHAPTERS[chapter].captions.filter(c => c.at <= local).at(-1);
        return said ? { text: said.text, into: local - said.at } : null;
    })();
    /** "If someone wanders off": the game's stuck-turn banner for Gifter D (go last, or mark them away). */
    const stuck = cue?.text.startsWith('If someone wanders off') ? cue.into : null;
    /** "If someone drops out": the host copies D's own link, and D is back. */
    const relink = cue?.text.startsWith('Not everyone has a steady') ? cue.into : null;
    /** "Closed the tab by mistake": the front page offers D's game, and Rejoin puts D back. */
    const rejoin = cue?.text.startsWith('Closed the tab') ? cue.into : null;
    const dAway = (stuck !== null && stuck >= STUCK_AWAY) || (relink !== null && relink < RELINK_BACK) || (rejoin !== null && rejoin < REJOIN_TAP);
    /** "Who brought what": each opened gift says whose it was. */
    const givers = !!cue?.text.includes('who brought what');
    // The opening: once playing, the company mark fades up, the title card slowly pushes in, and the
    // music has the room to itself for a few seconds before the host speaks.
    const intro = chapter === 0 && ms > 0 ? {
        logo: Math.min(1, ms / 900),
        body: Math.min(1, Math.max(0, (ms - 1400) / 900)),
        push: Math.min(1, ms / CHAPTERS[0].ms),
    } : null;
    const ended = ms >= FILM_MS;
    /** Boomerang mode's moment: the Boomerang! banner, as long as it shows in a game. */
    const flung = BEATS.some(b => b.fling && ms >= b.t && ms < b.t + BOOMERANG_MOMENT_MS);
    const reveal = revealAt(ms);
    /** The unwrap and steal moments need about 600 by 560 px to lay out without cutting anything off. */
    // The rewind into the lobby: it builds over the end of the chapter before, flashes at the cut, and clears.
    const sinceLobby = ms - CHAPTER_STARTS[LOBBY_CHAPTER];
    const rewind = sinceLobby >= -REWIND_IN_MS && sinceLobby < REWIND_OUT_MS ? {
        drain: sinceLobby < 0 ? Math.min(1, (sinceLobby + REWIND_IN_MS) / 500) : 1 - sinceLobby / REWIND_OUT_MS,
        roll: (sinceLobby + REWIND_IN_MS) * 0.25,
        flash: sinceLobby < 0 ? Math.max(0, 1 + sinceLobby / 200) : Math.max(0, 1 - sinceLobby / 350),
    } : null;
    const use3D = scene3D && !no3D && reveal?.reveal.kind === 'open' && canFilm3D(table.gifts.find(g => g.id === reveal.reveal.gift)!);
    const revealFit = size.w && size.h ? Math.min(1, size.w / 600, size.h / 560) : 1;
    /** Jump to any moment (the moves up to then are on the table; the emotes skipped over don't play). */
    const seekTo = (to: number) => {
        const t = Math.max(0, Math.min(FILM_MS - 1, Math.round(to)));
        setStarted(true);
        soundRef.current?.cut();
        lastMs.current = t;
        setFeel(null);
        setEpoch(e => e + 1);
        setMs(t);
    };
    const seek = (i: number) => seekTo(CHAPTER_STARTS[i]);
    const toggle = () => {
        setStarted(true);
        if (ended) { seek(0); setPlaying(true); return; }
        if (!playing) setEpoch(e => e + 1);
        setPlaying(p => !p);
    };

    // Scrubbing: press or drag anywhere on the section bar to go to that moment. The film holds still
    // while you drag (so the narrator isn't restarted on every move) and carries on when you let go.
    const barRef = useRef<HTMLOListElement>(null);
    const scrub = useRef<{ resume: boolean } | null>(null);
    const msAtX = (x: number) => {
        const items = Array.from(barRef.current?.children ?? []) as HTMLElement[];
        for (let i = 0; i < items.length; i++) {
            const r = items[i].getBoundingClientRect();
            const next = items[i + 1]?.getBoundingClientRect();
            // A gap between sections belongs to the one before it.
            if (x < (next ? next.left : Infinity) || i === items.length - 1) {
                const f = Math.max(0, Math.min(1, (x - r.left) / r.width));
                return CHAPTER_STARTS[i] + f * CHAPTERS[i].ms;
            }
        }
        return 0;
    };
    const onScrubDown = (e: React.PointerEvent<HTMLOListElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        scrub.current = { resume: playing && !ended };
        setPlaying(false);
        seekTo(msAtX(e.clientX));
    };
    const onScrubMove = (e: React.PointerEvent<HTMLOListElement>) => {
        if (scrub.current) seekTo(msAtX(e.clientX));
    };
    const onScrubUp = () => {
        if (!scrub.current) return;
        const { resume } = scrub.current;
        scrub.current = null;
        if (resume) setPlaying(true);
    };
    const onScrubKey = (e: React.KeyboardEvent) => {
        const step = { ArrowLeft: -5000, ArrowRight: 5000, ArrowDown: -5000, ArrowUp: 5000 }[e.key];
        if (step !== undefined) seekTo(ms + step);
        else if (e.key === 'Home') seekTo(0);
        else if (e.key === 'End') seekTo(FILM_MS - 1);
        else return;
        e.preventDefault();
    };

    return (
        <figure className={ambient ? 'h-full' : 'space-y-3'} data-testid={ambient ? 'live-table' : 'orientation-film'} data-chapter={chapter} data-playing={playing} data-ms={Math.round(ms)} aria-hidden={ambient || undefined}>
            <div
                ref={boxRef}
                className={`relative w-full overflow-hidden select-none bg-film-room ${ambient ? 'h-full' : 'aspect-square sm:aspect-[16/10] rounded-2xl border-2 border-outline'}`}
                onClick={ambient ? undefined : () => {
                    // What the click does, shown big in the middle for a moment, like a video player.
                    setFlash({ kind: ended || !playing ? 'play' : 'pause', key: Date.now() });
                    toggle();
                }}
            >
                {/* Not draggable: the film is for watching, and swipes over it scroll the page. */}
                <canvas key={started ? 'on' : 'off'} ref={canvasRef} data-testid="film-table" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden />
                {noGl && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm">This film needs 3D graphics, which this browser has turned off.</p>}

                {!card && !lobby && overlay.seats.map(s => (
                    <span
                        key={s.id}
                        data-testid={s.id === 'd' && dAway ? 'film-seat-away' : undefined}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold transition-colors ${s.id === 'd' && dAway ? 'bg-gray-400 text-gray-800' : s.id === table.activeId ? 'bg-festive-gold text-on-gold' : 'bg-[#3d342c] text-white'}`}
                        style={{ left: s.x, top: s.y }}
                    >
                        <span className="sm:hidden">{s.id.toUpperCase()}</span>
                        <span className="hidden sm:inline">{nameOf(s.id)}</span>
                        {s.id === 'd' && dAway && (
                            <span className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 rounded-full bg-gray-700 px-1.5 text-xs leading-4 text-white">{relink !== null || rejoin !== null ? 'Offline' : 'Away'}</span>
                        )}
                    </span>
                ))}
                {!card && !lobby && overlay.items.map(it => {
                    const g = table.gifts.find(x => x.id === it.id)!;
                    return (
                        <span
                            key={it.id}
                            data-testid="film-opened"
                            data-callout={ringCallout || undefined}
                            className="absolute w-12 h-12 sm:w-14 sm:h-14 rounded-[22%] bg-white shadow-md p-1 flex items-center justify-center text-xl sm:text-2xl transition-transform duration-500"
                            style={{ left: it.x, top: it.y, transform: `translate(-50%, -50%) scale(${ringCallout ? 1.35 : 1})`, zIndex: ringCallout ? 5 : undefined }}
                            title={g.description}
                        >
                            {g.photo
                                ? <ProductPhoto photo={g.photo} alt="" className="w-full h-full rounded-[18%] object-contain bg-white p-0.5" fallback={<span aria-hidden>{g.icon}</span>} />
                                : <span aria-hidden>{g.icon}</span>}
                            {/* The same marks as the game's table: a ring of steals left, red with a lock once it's locked. */}
                            {/* While the narrator explains the ring, it grows: the next arc to go blinking, and how many are left. */}
                            {ringCallout && <span aria-hidden className="absolute -inset-1.5 rounded-[30%] ring-2 ring-festive-gold/70 animate-ping" />}
                            <StealRing left={g.stealsLeft} next={ringCallout} />
                            {ringCallout && g.stealsLeft > 0 && (
                                <span data-testid="film-ring-left" className="absolute left-1/2 -bottom-4 -translate-x-1/2 whitespace-nowrap rounded-full bg-festive-gold px-1.5 text-xs font-black leading-4 text-on-gold shadow">
                                    {g.stealsLeft} left
                                </span>
                            )}
                            {givers && (
                                <span data-testid="film-giver" className="absolute left-1/2 -bottom-4 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#3d342c] px-1.5 text-xs font-bold leading-4 text-white shadow">
                                    from {nameOf(PROPS.find(p => p.id === it.id)!.from)}
                                </span>
                            )}
                            {g.stealsLeft <= 0 && <LockBadge className="-top-2 -right-2" data-testid="film-locked" role="img" aria-label="Locked" />}
                        </span>
                    );
                })}

                <AnimatePresence>
                    {feel && !card && !lobby && (
                        <motion.div
                            key={feel.key}
                            data-testid="film-shake-feel"
                            initial={{ opacity: 0, scale: 0.85, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ type: 'spring', stiffness: 380, damping: 24 }}
                            className="absolute inset-x-0 top-[14%] z-10 mx-auto w-fit max-w-[85%] pointer-events-none rounded-2xl bg-paper/95 shadow-xl ring-1 ring-black/5 px-5 py-3 text-center"
                        >
                            <p className="text-xs font-bold uppercase tracking-wider text-gray-500">{nameOf(feel.who)} shook it</p>
                            <p className="text-lg sm:text-2xl font-extrabold text-gray-900 leading-snug">{feel.line}</p>
                        </motion.div>
                    )}
                </AnimatePresence>
                {/* The game's own unwrapping and steal moments, sped up and silent (the narrator talks over them). */}
                <div className="absolute inset-0 z-20 pointer-events-none [&_button]:hidden">
                    <BoomerangBanner show={flung && !card && !lobby} firstName={nameOf(CAST[0].id)} />
                    <AnimatePresence>
                        {reveal && !card && !lobby && (
                            // Both are laid out for a whole window: shrink them to fit the frame (a phone's is small).
                            <motion.div
                                key={`${reveal.reveal.beat}:${epoch}`}
                                data-testid="film-reveal"
                                className="absolute left-0 top-0 origin-top-left"
                                style={{ width: `${100 / revealFit}%`, height: `${100 / revealFit}%`, transform: `scale(${revealFit})` }}
                                exit={{ opacity: 0 }}
                            >
                            {reveal.reveal.kind === 'open' ? (
                            <UnwrapReveal
                                art={!use3D}
                                contained
                                sound={false}
                                speed={reveal.reveal.speed}
                                startAtMs={reveal.into}
                                gift={table.gifts.find(g => g.id === reveal.reveal.gift)!}
                                look={giftLookAt(table.gifts.findIndex(g => g.id === reveal.reveal.gift))}
                                ownerName={nameOf(reveal.reveal.who)}
                                isMine={false}
                                onDone={noop}
                            />
                            ) : (
                            <StealReveal
                                contained
                                sound={false}
                                speed={reveal.reveal.speed}
                                startAtMs={reveal.into}
                                gift={table.gifts.find(g => g.id === reveal.reveal.gift)!}
                                thief={person(reveal.reveal.who, nameOf(reveal.reveal.who))}
                                victim={person(reveal.reveal.from, nameOf(reveal.reveal.from))}
                                onlookers={(({ who, from }) => ORDER.filter(id => id !== who && id !== from).slice(0, 3).map(id => person(id, nameOf(id))))(reveal.reveal)}
                                stealsLeft={reveal.reveal.stealsLeft}
                                swap={reveal.reveal.kind === 'swap'}
                                wayBack={reveal.reveal.kind === 'swap'}
                                onDone={noop}
                            />
                            )}
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {/* The 3D gift over the reveal: outside the keyed reveal (a pause or a seek restarts the 2D
                        one), since it's drawn straight from the clock; one per unwrap. */}
                    {reveal?.reveal.kind === 'open' && use3D && !card && !lobby && (
                        <FilmUnwrap3D
                            key={reveal.reveal.beat}
                            gift={table.gifts.find(g => g.id === reveal.reveal.gift)!}
                            look={giftLookAt(table.gifts.findIndex(g => g.id === reveal.reveal.gift))}
                            at={reveal.into * reveal.reveal.speed}
                            fit={revealFit}
                            onFail={() => setNo3D(true)}
                        />
                    )}
                </div>
                {lobby && <FilmLobby table={table} local={ms - CHAPTER_STARTS[chapter]} cues={CHAPTERS[chapter].captions} end={CHAPTERS[chapter].ms} />}

                {/* The active gifter's cursor (moved by the effect above): a pointer, or a hand while shaking. */}
                <div
                    ref={cursorRef}
                    data-testid="film-cursor"
                    aria-hidden
                    className="group absolute left-0 top-0 z-10 pointer-events-none opacity-0 transition-opacity duration-300"
                >
                    <MousePointer2 className="w-5 h-5 drop-shadow group-data-[holding=true]:hidden group-data-[click=true]:scale-90 transition-transform" style={{ color: 'var(--cursor)', fill: 'var(--cursor)' }} />
                    <Hand className="hidden group-data-[holding=true]:block w-6 h-6 -translate-x-1/2 -translate-y-1/2 drop-shadow" style={{ color: 'var(--cursor)', fill: 'white' }} />
                    <span data-name className="absolute left-4 top-4 whitespace-nowrap rounded-full px-1.5 py-0.5 text-xs font-bold text-white shadow" style={{ background: 'var(--cursor)' }} />
                </div>

                {/* On the pile, a marker over the viewer's own gift: the one gift each gifter knows. */}
                {!card && !lobby && CHAPTERS[chapter].title === 'The pile' && overlay.mine && (
                    <span
                        data-testid="film-mine"
                        className="absolute -translate-x-1/2 -translate-y-full flex flex-col items-center pointer-events-none animate-bounce"
                        style={{ left: overlay.mine.x, top: overlay.mine.y }}
                    >
                        <span className="whitespace-nowrap rounded-full bg-festive-gold px-2 py-0.5 text-xs font-bold text-on-gold">You brought this</span>
                        <ChevronDown className="w-5 h-5 -mt-1 text-festive-gold" strokeWidth={3} aria-hidden />
                    </span>
                )}

                {/* Acting out the "wanders off" and "drops out" lines: the game's own banners, small, bottom left. */}
                {(stuck !== null || relink !== null || rejoin !== null) && (
                    <div data-testid="film-insert" className="absolute z-30 left-2 bottom-2 sm:left-3 sm:bottom-3 w-48 sm:w-56 rounded-xl border-2 border-outline bg-paper p-2.5 text-left shadow-xl pointer-events-none">
                        {stuck !== null ? (
                            <>
                                <p className="text-xs sm:text-sm font-bold text-amber-900">Gifter D has been up for 2:00. Keep things moving?</p>
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    <span data-testid="film-stuck-last" data-lit={stuck >= STUCK_LAST && stuck < STUCK_AWAY || undefined} className={`rounded-lg border border-amber-400 bg-paper px-2 py-1 text-xs font-bold text-amber-900 transition-shadow ${stuck >= STUCK_LAST && stuck < STUCK_AWAY ? 'ring-2 ring-festive-gold ring-offset-1' : ''}`}>Let them go last</span>
                                    <span data-testid="film-stuck-away" data-lit={stuck >= STUCK_AWAY || undefined} className={`rounded-lg bg-amber-800 px-2 py-1 text-xs font-bold text-white transition-shadow ${stuck >= STUCK_AWAY ? 'ring-2 ring-festive-gold ring-offset-1' : ''}`}>Mark Gifter D away</span>
                                </div>
                                {stuck >= STUCK_AWAY && <p className="mt-1 text-xs text-amber-800">Away players stay in the game. The other players vote on their moves until they come back.</p>}
                            </>
                        ) : rejoin !== null ? (
                            // The front page's "Back to your game" card, as Gifter D sees it.
                            <>
                                <p className="text-xs sm:text-sm font-bold text-gray-800">Back to your game</p>
                                <p className="text-xs sm:text-sm text-gray-700">Office party, as <span className="font-semibold">Gifter D</span></p>
                                <div data-testid="film-rejoin" data-lit={rejoin >= REJOIN_TAP || undefined} className={`mt-1.5 flex items-center justify-center gap-1 rounded-lg bg-festive-red px-2 py-1 text-xs sm:text-sm font-bold text-white transition-shadow ${rejoin >= REJOIN_TAP ? 'ring-2 ring-festive-gold ring-offset-1' : ''}`}>
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden /> Rejoin
                                </div>
                            </>
                        ) : (
                            <>
                                <p className="text-xs font-bold uppercase tracking-wider text-gray-500">Host tools</p>
                                <p className="mt-0.5 text-xs sm:text-sm font-bold text-gray-800">{relink! < RELINK_BACK ? 'Gifter D lost connection.' : 'Gifter D is back.'}</p>
                                <div data-testid="film-relink" className={`mt-1.5 flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs sm:text-sm font-bold transition-colors ${relink! >= RELINK_COPY ? 'bg-green-700 text-white' : 'bg-festive-red text-white'}`}>
                                    {relink! >= RELINK_COPY ? <><Check className="w-3.5 h-3.5" aria-hidden /> Link copied</> : "Copy Gifter D's link"}
                                </div>
                            </>
                        )}
                    </div>
                )}

                {/* Into the lobby, the film goes back in time (the game just shown hasn't started yet): the picture
                    drains to an old tape's colours, tracking lines roll and it rewinds, then flashes into the lobby. */}
                {rewind && (
                    <div
                        data-testid="film-rewind"
                        aria-hidden
                        className="absolute inset-0 z-40 pointer-events-none overflow-hidden"
                        style={{ backdropFilter: `grayscale(${rewind.drain}) sepia(${rewind.drain * 0.5}) contrast(${1 + rewind.drain * 0.15}) blur(${rewind.drain * 0.6}px)` }}
                    >
                        <div
                            className="absolute inset-0"
                            style={{
                                opacity: rewind.drain * 0.5,
                                backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.35) 0 2px, transparent 2px 5px)',
                                backgroundPositionY: `${rewind.roll}px`,
                            }}
                        />
                        <div className="absolute inset-x-0 h-[14%] bg-white/25 blur-[2px]" style={{ top: `${(rewind.roll * 0.7) % 120 - 10}%`, opacity: rewind.drain }} />
                        <span className="absolute left-3 bottom-3 font-mono text-base sm:text-xl font-bold tracking-widest text-white [text-shadow:0_0_6px_rgba(0,0,0,0.9)]" style={{ opacity: rewind.drain }}>
                            ◀◀ REWIND
                        </span>
                        <div className="absolute inset-0 bg-white" style={{ opacity: rewind.flash }} />
                    </div>
                )}

                {/* The activity feed, like a game's HUD: a line for each thing that happens, top right, straight on
                    the picture (no box). Each fades after a few seconds. Not over the lobby, which has its own. */}
                {!card && !lobby && (
                    <ol data-testid="film-blotter" aria-hidden className="absolute z-30 right-2 top-2 sm:right-3 sm:top-3 flex flex-col items-end gap-0.5 sm:gap-1 max-w-[60%] pointer-events-none">
                        <AnimatePresence initial={false}>
                            {feedAt(ms).map(e => (
                                <motion.li
                                    key={`${e.t}:${e.kind}`}
                                    data-testid="film-blotter-item"
                                    data-kind={e.kind}
                                    layout
                                    initial={{ opacity: 0, x: 24 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, transition: { duration: 0.4 } }}
                                    transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                                    className="flex items-center gap-1.5 text-right text-[11px] sm:text-sm font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_8px_rgba(0,0,0,0.75),0_0_14px_rgba(0,0,0,0.45)]"
                                >
                                    <span className="truncate">{ambient ? demoNames(e.text) : e.text}</span>
                                    {FEED_ICON[e.kind]({ className: 'w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]' })}
                                    {e.who && <span aria-hidden className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ring-1 ring-black/40" style={{ background: playerColor(COLOR_ORDER.indexOf(e.who)) }} />}
                                </motion.li>
                            ))}
                        </AnimatePresence>
                    </ol>
                )}

                <AnimatePresence>
                    {flash && (
                        <motion.div
                            key={flash.key}
                            data-testid="film-flash"
                            data-kind={flash.kind}
                            aria-hidden
                            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1, 1, 1.25] }}
                            transition={{ duration: 0.75, times: [0, 0.2, 0.55, 1], ease: 'easeOut' }}
                            onAnimationComplete={() => setFlash(f => (f?.key === flash.key ? null : f))}
                        >
                            <span className="flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-black/55 text-white shadow-lg">
                                {flash.kind === 'play'
                                    ? <Play className="w-10 h-10 sm:w-12 sm:h-12 translate-x-0.5" fill="currentColor" />
                                    : <Pause className="w-10 h-10 sm:w-12 sm:h-12" fill="currentColor" />}
                            </span>
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* The chapter, like a training film's lower-third. */}
                {!card && !ambient && (
                    <div className="absolute z-10 left-2 top-2 sm:left-3 sm:top-3 rounded-md bg-paper/90 border border-outline px-1.5 py-0.5 sm:px-2 sm:py-1 text-[10px] sm:text-xs font-bold uppercase tracking-widest text-gray-800">
                        Section {chapter} · {CHAPTERS[chapter].title}
                    </div>
                )}

                {card && (
                    <div className="absolute inset-0 flex items-center justify-center bg-cream p-6 text-center">
                        <div className="max-w-md space-y-3" style={intro ? { transform: `scale(${1 + 0.05 * intro.push})` } : undefined}>
                            {chapter === 0 && (
                                <img src="/favicon.svg" alt="" aria-hidden className="mx-auto w-12 h-12 sm:w-16 sm:h-16" style={intro ? { opacity: intro.logo } : undefined} />
                            )}
                            {card.kicker && <p className="text-xs font-bold uppercase tracking-[0.25em] text-gray-500">{card.kicker}</p>}
                            <p className="text-2xl sm:text-3xl font-extrabold text-gray-900">{card.title}</p>
                            {card.body && <p className="text-sm text-gray-600" style={intro ? { opacity: intro.body } : undefined}>{card.body}</p>}
                            {ended && (
                                <div className="flex flex-wrap justify-center gap-2 pt-1" onClick={e => e.stopPropagation()}>
                                    <a href="/" className="inline-flex items-center rounded-full bg-festive-red px-4 py-2 text-sm font-bold text-white hover:bg-festive-red-dark">Start a game</a>
                                    <button type="button" onClick={toggle} className="inline-flex items-center gap-1.5 rounded-full border-2 border-outline bg-paper px-4 py-2 text-sm font-bold text-gray-900">
                                        <RotateCcw className="w-4 h-4" aria-hidden /> Watch again
                                    </button>
                                </div>
                            )}
                            {ended && (
                                // The practice games, with bots playing along: the lobby, or a round already going.
                                <p className="text-sm text-gray-600" onClick={e => e.stopPropagation()} data-testid="film-demos">
                                    Try it with bots first:{' '}
                                    <a href="/?practice=guest" className="font-bold text-festive-red underline underline-offset-2">the lobby</a>
                                    {' '}or{' '}
                                    <a href="/?practice=play" className="font-bold text-festive-red underline underline-offset-2">a round</a>.
                                </p>
                            )}
                            {!playing && ms === 0 && (
                                <span className="inline-flex items-center gap-2 rounded-full bg-festive-red px-4 py-2 text-sm font-bold text-white">
                                    <Play className="w-4 h-4" aria-hidden /> Play the film
                                </span>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {!ambient && (<>
            {/* Subtitles sit under the picture, never over it, in a strip of fixed height (room for the
                longest line) so the page never shifts as lines come and go. */}
            <p
                data-testid="film-caption"
                aria-live="polite"
                className="h-24 sm:h-20 overflow-hidden flex items-center justify-center rounded-lg bg-[#1f1813] px-3 py-1.5 text-center text-sm sm:text-base leading-snug font-medium text-white"
            >
                {caption && !ended ? caption : ''}
            </p>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={toggle}
                    className="inline-flex items-center justify-center w-10 h-10 rounded-full border-2 border-outline bg-paper hover:bg-gray-50"
                    aria-label={ended ? 'Watch again' : playing ? 'Pause' : 'Play'}
                    data-testid="film-play"
                >
                    {ended ? <RotateCcw className="w-4 h-4" /> : playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                {/* The section bar is the scrubber: one stretch per section, as long as the section. */}
                <ol
                    ref={barRef}
                    role="slider"
                    tabIndex={0}
                    aria-label="Film position"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(FILM_MS / 1000)}
                    aria-valuenow={Math.floor(ms / 1000)}
                    aria-valuetext={`${clock(ms)} of ${clock(FILM_MS)}, section ${chapter}: ${CHAPTERS[chapter].title}`}
                    data-testid="film-scrubber"
                    onPointerDown={onScrubDown}
                    onPointerMove={onScrubMove}
                    onPointerUp={onScrubUp}
                    onPointerCancel={onScrubUp}
                    onKeyDown={onScrubKey}
                    className="flex flex-1 gap-1 py-2 cursor-pointer touch-none rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-festive-red"
                >
                    {CHAPTERS.map((c, i) => {
                        const start = CHAPTER_STARTS[i];
                        const fill = Math.max(0, Math.min(1, (ms - start) / c.ms));
                        return (
                            <li key={c.title} className="flex-1 relative" style={{ flexGrow: c.ms }} title={c.title}>
                                <span className="block h-1.5 rounded-full bg-gray-200 overflow-hidden">
                                    <span className="block h-full bg-festive-red" style={{ width: `${fill * 100}%` }} />
                                </span>
                                {/* The playhead: a knob where the film is. */}
                                {i === chapter && (
                                    <span aria-hidden className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-festive-red ring-2 ring-paper" style={{ left: `${fill * 100}%` }} />
                                )}
                            </li>
                        );
                    })}
                </ol>
                <span className="shrink-0 text-sm font-medium tabular-nums text-gray-600" data-testid="film-clock" aria-label={`${clock(ms)} of ${clock(FILM_MS)}`}>
                    {clock(ms)} / {clock(FILM_MS)}
                </span>
                <ChapterLink chapter={chapter} />
                <SoundToggle />
            </div>
            {/* Chapters: jump to any part of the film. */}
            <nav aria-label="Chapters">
                <ol className="flex flex-wrap gap-1.5" data-testid="film-chapters">
                    {CHAPTERS.map((c, i) => (
                        <li key={c.title}>
                            <button
                                type="button"
                                onClick={() => { seek(i); setPlaying(true); }}
                                aria-current={i === chapter ? 'true' : undefined}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-sm sm:text-base font-semibold ${i === chapter ? 'border-festive-red bg-festive-red text-white' : 'border-outline bg-paper text-gray-700 hover:bg-gray-50'}`}
                            >
                                {c.title}
                                <span className={`tabular-nums font-normal ${i === chapter ? 'text-white/80' : 'text-gray-500'}`}>{clock(CHAPTER_STARTS[i])}</span>
                            </button>
                        </li>
                    ))}
                </ol>
            </nav>
            <figcaption className="sr-only">A short narrated film with captions that shows how a round is played.</figcaption>
            </>)}
        </figure>
    );
};

/**
 * A share button beside the sound one: copies a link to the chapter showing (How to Play,
 * …#film-stealing) and says so for a moment just above it. If the clipboard is blocked, it shows the
 * link to copy by hand.
 */
function ChapterLink({ chapter }: { chapter: number }) {
    const [copied, setCopied] = useState<string | null>(null);
    const url = `${window.location.origin}${INFO_PATHS.howToPlay}#film-${chapterSlug(chapter)}`;
    const title = CHAPTERS[chapter].title;
    useEffect(() => {
        if (!copied) return;
        const t = window.setTimeout(() => setCopied(null), 2200);
        return () => window.clearTimeout(t);
    }, [copied]);
    return (
        <span className="relative shrink-0">
            <button
                type="button"
                data-testid="film-chapter-link"
                data-url={url}
                title={`Copy a link to “${title}”`}
                aria-label={`Copy a link to this part of the film, “${title}”`}
                onClick={async () => {
                    try { await navigator.clipboard.writeText(url); setCopied(title); } catch { window.prompt('Copy this link:', url); }
                }}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-gray-200 bg-paper text-gray-600 hover:bg-gray-50 hover:text-festive-red"
            >
                {copied ? <Check className="w-4 h-4" aria-hidden /> : <Link2 className="w-4 h-4" aria-hidden />}
            </button>
            <AnimatePresence>
                {copied && (
                    <motion.span
                        role="status"
                        data-testid="film-chapter-link-copied"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="pointer-events-none absolute bottom-full right-0 mb-2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white shadow-lg"
                    >
                        Link to “{copied}” copied
                    </motion.span>
                )}
            </AnimatePresence>
        </span>
    );
}
