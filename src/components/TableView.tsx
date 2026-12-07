import { shopHref } from '../../shared/product';
import { LockBadge } from './LockBadge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Gift as GiftIcon, Hand, HandGrab, MousePointer2, Vibrate } from 'lucide-react';
import { hoverShared, POINT_BURST, POINT_PER_SECOND, POINT_SEND_MS, POINT_SHOW_MS, takeToken, stealsPerGiftOf, type GameState, type Gift } from '../../shared/protocol';
import { StealRing } from './StealRing';
import { GameFeed } from './GameFeed';
import { stealsLeftLine } from './stealBeats';
import { knownShape, shapeLabel, shapeWord, sizeLabel, weightOfShakeLine, type WrapSound, type WrapWeight } from '../../shared/wrap';
import { sceneInside, sceneLook } from './table3d/sceneGift';
import { displayGiftText } from '../../shared/text';
import { playerColor } from './playerColor';
import { ProductPhoto } from './ProductLink';
import { giftEmoji, type GiftLook } from './giftLook';
import { ownGiftNotes } from './ownGift';
import { SIZE_K, layoutTable } from './table3d/layout';
import { figureLook, nameTagY, PAWN } from './table3d/figureLook';
import { trashHeaps } from './table3d/trash';
import type { PresenceMsg, SceneModel, TableScene } from './table3d/scene';
import type { GiftPose } from '../../shared/protocol';
import type { EmoteKind } from './table3d/emotes';
import { useGame } from '../context/GameContext';
import { useBotCursor } from './table3d/useBotCursor';
import * as sfx from '../audio/sfx';
import { BoomerangBanner, onTheWayBack, useBoomerangMoment } from './boomerang';

export type StealCheck = { can: boolean; why: string };

type Props = {
    gameState: GameState;
    playerId: string | null;
    lookOf: (giftId: string) => GiftLook;
    isMyTurn: boolean;
    actionsDisabled: boolean;
    stealCheck: (gift: Gift) => StealCheck;
    onUnwrap: (giftId: string) => void;
    onSteal: (giftId: string) => void;
    onShake: (giftId: string) => void;
    shakes: Record<string, { at: number; mine: boolean; by?: string; heavy?: boolean }>;
    shakeFeel: { giftId: string; line: string; key: number; weight?: WrapWeight; sound?: WrapSound } | null;
    /** The big unwrap reveal is covering the table: the players' reactions wait until it's gone. */
    revealing?: boolean;
};

const FLOOR = -0.9;
const TABLE_TOP = 0;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Overlay = {
    /** `head`: the middle of their face on screen and how big it is there (not worked out at a big party). */
    seats: Array<{ playerId: string; x: number; y: number; behind: boolean; head?: { x: number; y: number; r: number } }>;
    bubbles: Array<{ giftId: string; x: number; y: number; behind: boolean }>;
    /** Where each wrapped gift (and its bow) is on screen: exposed on its button, so tests can tap the 3D gift. */
    piles: Array<{ giftId: string; x: number; y: number; bowX: number; bowY: number }>;
};

/**
 * The room at a real party, in 3D: the wrapped pile in the middle of the table, everyone around it in
 * turn order (you at the front), and each opened gift in front of whoever holds it. Tap a gift (its bow
 * counts) to see what you can do with it. Name tags and opened items are HTML over the scene, so they
 * stay crisp. Wrapped gifts also have buttons for keyboards: on the gift when we know where it is
 * (a ring shows on focus; the mouse still hits the 3D pile), and in the tab order when it is off screen.
 */
export const TableView = ({ gameState, playerId, lookOf, isMyTurn, actionsDisabled, stealCheck, onUnwrap, onSteal, onShake, shakes, shakeFeel, revealing = false }: Props) => {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // A gift's shape, for its sounds (read from listeners that shouldn't re-subscribe on every update).
    const shapeOf = useRef<(id: string) => NonNullable<Gift["wrap"]>["shape"]>(() => 'box');
    useEffect(() => {
        shapeOf.current = id => knownShape(gameState.gifts.find(g => g.id === id)?.wrap?.shape);
    }, [gameState.gifts]);
    // Mouse hover: a small card with what's known about the gift or player under the pointer.
    const [hover, setHover] = useState<{ giftId?: string; playerId?: string; x: number; y: number } | null>(null);
    const hoverFrame = useRef(0);
    // What you felt when you shook each gift (this visit only), so you can compare without re-shaking.
    const [felt, setFelt] = useState<Record<string, string>>({});
    const isFinal = gameState.status === "FINAL_STEAL";
    // Boomerang mode's way back: everyone's last move is Swap ⇄ or Keep.
    const wayBack = onTheWayBack(gameState);
    const boomerangLive = useBoomerangMoment(gameState, revealing);
    // Off your turn the table is look-only: tap and look around, but no picking up or shaking gifts.
    const canHandle = isMyTurn && !actionsDisabled;
    // A host who is just hosting takes no turns: the table is look-only for them, like for a watcher.
    const iJustHost = !!playerId && !!gameState.players.find(p => p.id === playerId)?.hostOnly;
    // Whether you take turns at all (not a host who's just hosting, not someone watching).
    const iPlay = takesTurns(gameState, playerId);
    // Clicking (or tapping, or choosing with the keyboard) a gift selects it and looks closer at it.
    // Picking one up selects it too, but leaves the camera where it is.
    const lookCloser = useRef(false);
    const select = (id: string) => {
        lookCloser.current = true;
        setSelectedId(cur => (cur === id ? null : id));
    };
    const layout = useMemo(
        () => layoutTable(gameState.players, gameState.turnOrder, gameState.gifts, playerId),
        [gameState.players, gameState.turnOrder, gameState.gifts, playerId],
    );
    const wrapped = gameState.gifts.filter(g => !g.isUnwrapped && !g.ownerId);
    const opened = gameState.gifts.filter(g => g.isUnwrapped && g.ownerId);
    const selected = gameState.gifts.find(g => g.id === selectedId) ?? null;
    const selectedOwn = selected ? ownGiftNotes(selected, playerId) : null;

    // The scene is loaded on demand (three.js is a big download the lobby doesn't need).
    const boxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sceneRef = useRef<TableScene | null>(null);
    const [ready, setReady] = useState(false);
    const [noGl, setNoGl] = useState(false);
    const [viewMoved, setViewMoved] = useState(false);
    // The Point button: your pointer points for everyone until you press the table (or for a while).
    const [pointMode, setPointMode] = useState(false);
    const latest = useRef({ layout, opened, gifts: gameState.gifts, players: gameState.players });
    useEffect(() => {
        latest.current = { layout, opened, gifts: gameState.gifts, players: gameState.players };
    });
    // The table's WebGL context: lost and not given back (a GPU reset, the browser short of room), it's
    // built again on a fresh canvas (a lost canvas can't get a new one). A few times, then the flat view.
    const [glEpoch, setGlEpoch] = useState(0);
    /** Rebuilds for a lost context lately (not a hot reload's): past a few close together, the flat view. */
    const lostRebuilds = useRef(0);
    /** Where the wrapped gifts were on the table that just went (a lost context), for the one built next. */
    const keptPoses = useRef<GiftPose[]>([]);
    /** The scene and the server's rest poses last given to it: given again only when either is new. */
    const posesGiven = useRef<{ scene: TableScene | null; poses: GiftPose[] | null }>({ scene: null, poses: null });
    const [overlay, setOverlay] = useState<Overlay>({ seats: [], bubbles: [], piles: [] });
    const { onPresence, sendPresence, restPoses, botThought } = useGame();

    // Other players' pointers: where they are in the room (world), and where that is on your screen.
    /** `pointAt`: when they last pointed on purpose (hold P, long-press): shown big for POINT_SHOW_MS. */
    type Cursor = { p: [number, number, number]; pointer: 'mouse' | 'touch'; holding: boolean; at: number; pointAt?: number; self?: true };
    /**
     * Where each cursor is drawn, in the room: it eases toward its latest spot (updates come ~12 a
     * second), so it glides; and it's put on screen fresh every frame, so turning the view never makes
     * it trail behind what it's on (no CSS transition on its screen position).
     */
    const cursorShown = useRef(new Map<string, { p: [number, number, number]; t: number }>());
    const cursorFrame = useRef(0);
    const cursorWorld = useRef(new Map<string, Cursor>());
    // Your own pointer on the table, lately (your figure runs over toward it when you steal).
    const ownCursor = useRef<{ p: [number, number, number]; at: number } | null>(null);
    const [cursors, setCursors] = useState<Array<{ playerId: string; x: number; y: number; pointer: 'mouse' | 'touch'; holding: boolean; pointing: boolean }>>([]);
    const [ripples, setRipples] = useState<Array<{ key: number; playerId: string; x: number; y: number }>>([]);
    useEffect(() => {
        let alive = true;
        let waitRestore = 0, settled = 0;
        // Whether the context is lost right now (given back, there's nothing to build again).
        let lost = false;
        const canvas = canvasRef.current;
        const unlisten = () => {
            window.clearTimeout(waitRestore);
            window.clearTimeout(settled);
            document.removeEventListener('visibilitychange', lostRebuild);
            canvas?.removeEventListener('webglcontextlost', onLost);
            canvas?.removeEventListener('webglcontextrestored', onRestored);
        };
        // The scene goes (its listeners first: letting its context go counts as losing it).
        const drop = () => {
            unlisten();
            const scene = sceneRef.current;
            if (!scene) return;
            // Where the wrapped gifts are now, for the table built next (else they'd be back where they
            // were when you joined).
            const poses: GiftPose[] = [];
            for (const g of latest.current.gifts) {
                const pose = g.isUnwrapped || g.ownerId ? null : scene.restingPoseOf(g.id);
                if (pose) poses.push(pose);
            }
            keptPoses.current = poses;
            if (canvas) canvas.dataset.gl = 'done';
            sceneRef.current = null;
            scene.dispose();
        };
        const rebuild = () => {
            setReady(false);
            setGlEpoch(e => e + 1);
        };
        // Lost and not given back: built again, once you're looking at it (a hidden tab's can wait).
        // A few times close together means it won't hold here: the flat view.
        const lostRebuild = () => {
            if (document.visibilityState !== 'visible') {
                document.addEventListener('visibilitychange', lostRebuild, { once: true });
                return;
            }
            // (Given back while the tab was hidden: it's drawing again.)
            if (!alive || !lost) return;
            if (++lostRebuilds.current > 3) {
                // The flat view, and nothing of the 3D table left over it: the scene stops (its loop, its
                // listeners), and so do the things placed by it (name tags, pointers, Reset view, Point).
                drop();
                cancelAnimationFrame(cursorFrame.current);
                cursorWorld.current.clear();
                cursorShown.current.clear();
                setReady(false);
                setNoGl(true);
                setOverlay({ seats: [], bubbles: [], piles: [] });
                setCursors([]);
                setRipples([]);
                setViewMoved(false);
                setPointMode(false);
                setHover(null);
                return;
            }
            rebuild();
        };
        // Lost: the browser may give it back (the scene then redraws); if not soon, build it again.
        // (It hasn't held, either: the count of rebuilds doesn't start again while it's lost.)
        const onLost = () => {
            lost = true;
            window.clearTimeout(settled);
            window.clearTimeout(waitRestore);
            waitRestore = window.setTimeout(lostRebuild, 2500);
        };
        // Given back: nothing to build again (nor once the tab is looked at again, if it was waiting for that).
        const onRestored = () => {
            lost = false;
            window.clearTimeout(waitRestore);
            document.removeEventListener('visibilitychange', lostRebuild);
            holdOn();
        };
        // Held a minute without trouble: the count of rebuilds starts again.
        const holdOn = () => {
            window.clearTimeout(settled);
            settled = window.setTimeout(() => { lostRebuilds.current = 0; }, 60_000);
        };
        import('./table3d/scene').then(({ createTableScene }) => {
            if (!alive || !canvas) return;
            // This canvas already had a table that let its context go (hot reload in development): a fresh one.
            if (canvas.dataset.gl === 'done') { rebuild(); return; }
            try {
                sceneRef.current = createTableScene(canvas);
                canvas.addEventListener('webglcontextlost', onLost);
                canvas.addEventListener('webglcontextrestored', onRestored);
                holdOn();
                setReady(true);
            } catch {
                setNoGl(true);
            }
        }).catch(() => alive && setNoGl(true));
        return () => {
            alive = false;
            drop();
        };
    }, [glEpoch]);

    // A wide table (its box is 4:3 from the sm breakpoint) or a phone's square one: they frame the floor differently.
    const [wideTable, setWideTable] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 640px)').matches);
    useEffect(() => {
        const mq = window.matchMedia('(min-width: 640px)');
        const on = () => setWideTable(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    const model: SceneModel = useMemo(() => {
        const pileById = new Map(layout.pile.map(p => [p.giftId, p]));
        const gifts: SceneModel["gifts"] = [];
        for (const g of gameState.gifts) {
            const look = sceneLook(g, lookOf(g.id));
            if (!g.isUnwrapped && !g.ownerId) {
                const p = pileById.get(g.id);
                if (p) gifts.push({ id: g.id, state: 'wrapped', ...look, k: p.k, x: p.x, y: p.y, z: p.z, rotY: p.rotY });
            } else if (g.ownerId) {
                const spot = layout.spots.get(g.ownerId);
                if (spot) gifts.push({ id: g.id, state: 'opened', ...look, k: SIZE_K[g.wrap?.size ?? 'shoebox'], inside: sceneInside(g.wrap), x: spot.x, y: 0, z: spot.z, rotY: -spot.angle, hidden: layout.dense });
            }
        }
        const seats = layout.seats.map(s => ({
            playerId: s.playerId, x: s.x, z: s.z, scale: s.scale,
            color: playerColor(gameState.players.findIndex(p => p.id === s.playerId)),
            active: s.playerId === gameState.activePlayerId,
        }));
        // A big party's opened gifts leave the table: their emptied boxes go on heaps out past the crowd
        // (where this screen's camera sees them: see heapSpots).
        let trash: SceneModel["trash"];
        if (layout.dense) {
            const seatAt = new Map(layout.seats.map(s => [s.playerId, s]));
            const out = Math.max(0, ...layout.seats.map(s => Math.max(Math.abs(s.x) - layout.hw, Math.abs(s.z) - layout.hd)));
            const open = gameState.gifts.filter(g => g.isUnwrapped);
            const holder = new Map(open.map(g => [g.id, g.ownerId ? seatAt.get(g.ownerId) : undefined]));
            trash = trashHeaps(open.map(g => ({ id: g.id, size: g.wrap?.size ?? 'shoebox' })), layout.hw, layout.hd, out, FLOOR, wideTable).map(b => ({ ...b, fromX: holder.get(b.giftId)?.x, fromZ: holder.get(b.giftId)?.z }));
        }
        return { hw: layout.hw, hd: layout.hd, extentX: layout.extentX, extentZ: layout.extentZ, gifts, seats, selectedId, trash };
    }, [layout, gameState.gifts, gameState.players, gameState.activePlayerId, lookOf, selectedId, wideTable]);

    // Where the HTML bits go: projected from the scene whenever it changes or the camera moves.
    const [size, setSize] = useState({ w: 0, h: 0 });
    useEffect(() => {
        const el = boxRef.current;
        if (!el) return;
        const obs = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
        obs.observe(el);
        return () => obs.disconnect();
    }, []);
    const reproject = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const { layout: l, opened: o } = latest.current;
        const next: Overlay = {
            seats: l.seats.map(s => {
                const look = figureLook(s.playerId);
                const tag = { playerId: s.playerId, ...scene.project(s.x, FLOOR + nameTagY(look) * s.scale, s.z) };
                if (l.dense) return tag;
                // Their head, for keeping what floats over the table off their face: its middle, and how
                // big it is on screen (a step of its radius across the view, whichever way the camera's turned).
                const hy = FLOOR + (PAWN.neckY * look.height + PAWN.headUp) * s.scale, hr = PAWN.headR * s.scale;
                const mid = scene.project(s.x, hy, s.z);
                const ex = scene.project(s.x + hr, hy, s.z), ez = scene.project(s.x, hy, s.z + hr);
                const r = Math.max(Math.hypot(ex.x - mid.x, ex.y - mid.y), Math.hypot(ez.x - mid.x, ez.y - mid.y));
                return { ...tag, head: { x: Math.round(mid.x), y: Math.round(mid.y), r: Math.round(r) } };
            }),
            bubbles: o.map(g => {
                const spot = l.spots.get(g.ownerId!)!;
                const seat = l.seats.find(s => s.playerId === g.ownerId);
                // Over its box, wherever that is (a thief can be running off with it).
                const box = l.dense ? null : scene.worldOf(g.id);
                const at = l.dense && seat
                    ? scene.project(seat.x, FLOOR + 1.05 * seat.scale, seat.z)
                    : box ? scene.project(box[0], box[1] + 0.75, box[2]) : scene.project(spot.x, 1.35, spot.z);
                return { giftId: g.id, ...at };
            }),
            // (Other players' cursors are re-projected below too.)
            // Wrapped gifts are physical: wherever they've tumbled to.
            piles: l.pile.flatMap(p => {
                const at = scene.screenOf(p.giftId);
                return at ? [{ giftId: p.giftId, ...at }] : [];
            }),
        };
        // The camera moves every frame: re-render only when something on screen actually moved.
        setOverlay(prev => (sameJson(prev, next) ? prev : next));
    }, []);
    const projectCursors = useCallback(() => {
        const scene = sceneRef.current;
        if (!scene) return;
        const now = Date.now();
        const t = performance.now();
        let gliding = false;
        const list: Array<{ playerId: string; x: number; y: number; pointer: 'mouse' | 'touch'; holding: boolean; pointing: boolean }> = [];
        for (const id of cursorShown.current.keys()) if (!cursorWorld.current.has(id)) cursorShown.current.delete(id);
        for (const [playerId, c] of cursorWorld.current) {
            if (now - c.at > 4000) { cursorWorld.current.delete(playerId); cursorShown.current.delete(playerId); continue; }
            // Glide toward where it is now (in the room), about 100 ms behind (a new one starts where it is).
            let shown = cursorShown.current.get(playerId);
            if (!shown) shown = { p: [...c.p], t };
            else {
                // (As if a frame or two went by at most: a cursor that sat still a while was last put on
                // screen long ago, and would jump straight to its new spot.)
                const k = 1 - Math.exp(-Math.min(t - shown.t, 34) / 60);
                shown = { p: [0, 1, 2].map(i => shown!.p[i] + (c.p[i] - shown!.p[i]) * k) as [number, number, number], t };
                if (Math.hypot(c.p[0] - shown.p[0], c.p[1] - shown.p[1], c.p[2] - shown.p[2]) > 0.005) gliding = true;
                else shown.p = [...c.p];
            }
            cursorShown.current.set(playerId, shown);
            const at = scene.project(...shown.p);
            const pointing = c.pointAt !== undefined && now - c.pointAt < POINT_SHOW_MS;
            // Your own point, as everyone sees it (only while it's up).
            if (c.self && !pointing) { cursorWorld.current.delete(playerId); continue; }
            if (!at.behind) list.push({ playerId, x: at.x, y: at.y, pointer: c.pointer, holding: c.holding, pointing });
        }
        setCursors(prev => (sameJson(prev, list) ? prev : list));
        // Still gliding: again next frame (the camera moving redraws them anyway).
        cancelAnimationFrame(cursorFrame.current);
        if (gliding) cursorFrame.current = requestAnimationFrame(() => projectCursorsRef.current());
    }, []);
    const projectCursorsRef = useRef(projectCursors);
    useEffect(() => () => cancelAnimationFrame(cursorFrame.current), []);
    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene || !size.w) return;
        scene.resize(size.w, size.h);
        // Where gifts came to rest, once per table and per set from the server (it puts them there, so
        // given again on every update it would put back whatever has moved since). A table built again
        // after a lost context also gets where its gifts were on the old one, over the server's.
        const given = posesGiven.current;
        if (given.scene !== scene) scene.setRestPoses([...restPoses, ...keptPoses.current]);
        else if (given.poses !== restPoses) {
            keptPoses.current = [];
            scene.setRestPoses(restPoses);
        }
        posesGiven.current = { scene, poses: restPoses };
        // Before the update, so the next player's hop (started by it) waits for the reveal too.
        scene.holdReactions(revealing);
        // A table that can't take this update shouldn't take the whole page down with it.
        try { scene.update(model); } catch (e) { console.error('table update', e); }
        const raf = requestAnimationFrame(reproject);
        return () => cancelAnimationFrame(raf);
    }, [ready, model, size, reproject, restPoses, revealing]);

    // Everyone acts out what just happened: whoever opened a gift cheers and the others look over;
    // whoever was robbed is knocked flat, the thief sneaks off smug, and everyone else gasps at them.
    const prevGifts = useRef<Gift[] | null>(null);
    const prevActive = useRef<string | null>(null);
    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene) return;
        const before = prevGifts.current;
        const wasActive = prevActive.current;
        prevGifts.current = gameState.gifts;
        prevActive.current = gameState.activePlayerId ?? null;
        if (!before) return; // just arrived: nothing happened yet
        const old = new Map(before.map(g => [g.id, g]));
        const others = (...not: string[]) => layout.seats.map(s => s.playerId).filter(id => !not.includes(id));
        const moved: Array<{ from: string; to: string }> = [];
        for (const g of gameState.gifts) {
            const was = old.get(g.id);
            if (!was || !g.ownerId) continue;
            if (!was.isUnwrapped && g.isUnwrapped) {
                scene.emote(g.ownerId, 'cheer');
                for (const id of others(g.ownerId)) scene.emote(id, 'clap', g.ownerId);
            } else if (was.ownerId && was.ownerId !== g.ownerId) moved.push({ from: was.ownerId, to: g.ownerId });
        }
        // A steal; or the last word's swap, where two gifts trade places: whoever was up is the thief.
        const swap = moved.length === 2 && moved[0].from === moved[1].to && moved[0].to === moved[1].from;
        const steals = swap ? [moved.find(m => m.to === wasActive) ?? moved[0]] : moved;
        for (const { from, to } of steals) {
            const giftId = gameState.gifts.find(g => g.ownerId === to && old.get(g.id)?.ownerId === from)?.id;
            if (giftId && !swap) scene.steal(giftId, from, to); // runs over, grabs it, runs back
            else {
                scene.emote(from, 'robbed');
                scene.emote(to, 'sneak');
                for (const id of others(to, from)) scene.emote(id, 'gasp', to);
            }
        }
    }, [ready, gameState.gifts, gameState.activePlayerId, layout]);
    // Boomerang!: it flies round the table and back, the camera swings with it, and everyone cheers.
    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene || !boomerangLive) return;
        scene.boomerang();
        sfx.chime();
        for (const s of layout.seats) scene.emote(s.playerId, 'cheer');
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per boomerang
    }, [ready, boomerangLive]);
    // ?faces=0 shows the players without eyes; and in development, window.__emote(kind, playerId?)
    // acts one out on demand (yours by default), to try them without playing a whole game, and
    // window.__lookOf(playerId) says where someone's looking.
    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene) return;
        scene.setFaces(new URLSearchParams(location.search).get('faces') !== '0');
        if (!import.meta.env.DEV) return;
        // `who` and `toward`: a player id, or a seat number (0 is you, then around the table).
        const seatIds = layout.seats.map(s => s.playerId);
        const id = (x?: string | number) => (typeof x === 'number' ? seatIds[x] : x);
        const w = window as unknown as { __emote?: (kind: string, who?: string | number, toward?: string | number) => void; __lookOf?: (who: string | number) => unknown };
        w.__emote = (kind, who, toward) => scene.emote(id(who) ?? playerId ?? '', kind as EmoteKind, id(toward));
        // How someone's head is turned and leaning to look at a gift right now (tests read it).
        w.__lookOf = who => scene.lookOf(id(who) ?? '');
        // Tip a wrapped gift over and see how it leans (soft ones rock back up; tests and the dev room).
        const t = window as unknown as { __tip?: (giftId: string, rad: number) => void; __tiltOf?: (giftId: string) => number | null };
        t.__tip = (giftId, rad) => scene.tip(giftId, rad);
        t.__tiltOf = giftId => scene.tiltOf(giftId);
        // Strain at a heavy gift (sweat and strain marks), as when you shake one.
        const st = window as unknown as { __strain?: (who?: string | number) => void };
        st.__strain = who => scene.strain(id(who) ?? playerId ?? '');
        // Put someone's cursor on the table (as if they'd moved it there), and see where their figure stands.
        const c = window as unknown as { __cursorAt?: (who: string | number, p: [number, number, number]) => void; __pawnAt?: (who: string | number) => unknown };
        c.__cursorAt = (who, p) => {
            const pid = id(who);
            if (!pid) return;
            if (pid === playerId) ownCursor.current = { p, at: Date.now() };
            else cursorWorld.current.set(pid, { p, pointer: 'mouse', holding: false, at: Date.now() });
        };
        c.__pawnAt = who => scene.pawnAt(id(who) ?? '');
        return () => { delete w.__emote; delete w.__lookOf; delete t.__tip; delete t.__tiltOf; delete st.__strain; delete c.__cursorAt; delete c.__pawnAt; };
    }, [ready, playerId, layout]);

    const [coarse] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
    // Your pointer, shared: hovering and carrying at ~12 updates a second, taps and pick-ups right away.
    const lastSent = useRef(0);
    const pendingMove = useRef<number | null>(null);
    // Pointing on purpose: at most every POINT_SEND_MS, within the budget the server keeps (never past it).
    const lastPoint = useRef(0);
    const pointBucket = useRef({ tokens: POINT_BURST, updatedAt: 0 });
    // A point held back by that limit: the latest goes out as soon as it may (else where you last
    // pointed might never be seen, by you or anyone).
    const latePoint = useRef<{ msg: PresenceMsg; timer: number } | null>(null);
    const sharePresenceRef = useRef<(msg: PresenceMsg) => void>(() => undefined);
    // Whether your pointer has been shared from this table (so leaving it says so).
    const shared = useRef(false);
    const sendPresenceRef = useRef(sendPresence);
    useEffect(() => {
        sendPresenceRef.current = sendPresence;
    });
    // The table goes away (another view, another page): a held-back move isn't sent after it, and
    // your pointer leaves everyone's table now rather than fading out.
    useEffect(() => () => {
        if (pendingMove.current) { window.clearTimeout(pendingMove.current); pendingMove.current = null; }
        if (latePoint.current) { window.clearTimeout(latePoint.current.timer); latePoint.current = null; }
        if (shared.current) sendPresenceRef.current({ kind: 'leave', pointer: 'mouse' });
    }, []);
    const sharePresence = (msg: PresenceMsg) => {
        if (msg.p) ownCursor.current = { p: msg.p, at: Date.now() };
        shared.current = msg.kind !== 'leave';
        if (msg.kind === 'point') {
            const now = performance.now();
            const wait = POINT_SEND_MS - (now - lastPoint.current);
            if (wait > 0 || !takeToken(pointBucket.current, now, POINT_BURST, POINT_PER_SECOND)) {
                const late = latePoint.current;
                if (late) late.msg = msg;
                else {
                    const timer = window.setTimeout(() => {
                        const m = latePoint.current?.msg;
                        latePoint.current = null;
                        if (m) sharePresenceRef.current(m);
                    }, Math.max(wait, 1000 / POINT_PER_SECOND));
                    latePoint.current = { msg, timer };
                }
                return;
            }
            if (latePoint.current) { window.clearTimeout(latePoint.current.timer); latePoint.current = null; }
            lastPoint.current = now;
            if (pendingMove.current) { window.clearTimeout(pendingMove.current); pendingMove.current = null; }
            sendPresence(msg);
            // Your own point, drawn as everyone sees it: only one that went out.
            if (msg.p && playerId) {
                cursorWorld.current.set(playerId, { p: msg.p, pointer: msg.pointer, holding: false, at: Date.now(), pointAt: Date.now(), self: true });
                projectCursors();
            }
            return;
        }
        // Where gifts are goes out on its own beat (the scene sends it ~12 a second), and a gift's
        // final resting place always goes out: never held back or replaced by a hover.
        if (msg.poses) { sendPresence(msg); return; }
        if (msg.kind === 'move' || msg.kind === 'hold') {
            const now = performance.now();
            if (now - lastSent.current < 80) {
                if (pendingMove.current) window.clearTimeout(pendingMove.current);
                pendingMove.current = window.setTimeout(() => { pendingMove.current = null; lastSent.current = performance.now(); sendPresence(msg); }, 80);
                return;
            }
            lastSent.current = now;
        }
        if (pendingMove.current) { window.clearTimeout(pendingMove.current); pendingMove.current = null; }
        sendPresence(msg);
    };
    useEffect(() => { sharePresenceRef.current = sharePresence; });
    // Taps pick gifts (or a seat's gift); grabbing a wrapped gift and wiggling it shakes it.
    useEffect(() => {
        sceneRef.current?.setHandlers({
            onTap: hit => {
                if (hit?.giftId) select(hit.giftId);
                else if (hit?.playerId) {
                    const theirs = opened.find(g => g.ownerId === hit.playerId);
                    if (theirs) select(theirs.id);
                } else setSelectedId(null);
            },
            onGrab: giftId => {
                setSelectedId(giftId);
                sfx.pickUp(knownShape(gameState.gifts.find(g => g.id === giftId)?.wrap?.shape));
            },
            onImpact: e => sfx.impact(e.shape, e.k, e.speed, e.soft),
            onWiggle: giftId => {
                setSelectedId(giftId);
                if (canHandle) onShake(giftId);
            },
            onView: moved => {
                setViewMoved(moved);
                reproject();
                projectCursors();
            },
            onPresence: msg => sharePresence(msg),
            onPointMode: on => setPointMode(on),
            // A cursor that moved in the last few seconds (yours, or one of theirs; a bot's keeps hold of
            // what it steals, see useBotCursor). A thief goes where theirs is.
            cursorOf: id => {
                const c = id === playerId ? ownCursor.current : cursorWorld.current.get(id);
                return c && Date.now() - c.at < 3000 ? c.p : null;
            },
        });
    });

    useEffect(() => {
        if (ready) sceneRef.current?.setCanHandle(canHandle);
    }, [ready, canHandle]);
    // The Point button's mode (declared above), on the scene, and off by itself after a while.
    useEffect(() => {
        if (!ready) return;
        sceneRef.current?.setPointMode(pointMode);
        if (!pointMode) return;
        const t = window.setTimeout(() => setPointMode(false), 8000);
        return () => window.clearTimeout(t);
    }, [ready, pointMode]);
    // Escape puts a chosen gift back (and the view with it), as tapping the table does: when focus is on
    // the table, or on nothing (after a tap on the 3D table), not in a dialog or menu that has its own Escape.
    const tableRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!selectedId) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            const at = document.activeElement;
            if (at && at !== document.body && !tableRef.current?.contains(at)) return;
            e.preventDefault();
            setSelectedId(null);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [selectedId]);
    // Nothing selected (deselected, unwrapped, stolen): back to the view you had.
    useEffect(() => {
        const scene = sceneRef.current;
        if (!ready || !scene) return;
        if (!selectedId) scene.focus(null);
        else if (lookCloser.current) scene.focus(selectedId);
        lookCloser.current = false;
    }, [ready, selectedId]);

    // A tap: a ring where it landed.
    const ripple = useCallback((playerId: string, p: [number, number, number]) => {
        const scene = sceneRef.current;
        if (!scene) return;
        const at = scene.project(...p);
        const key = Date.now() + Math.random();
        setRipples(r => [...r.slice(-6), { key, playerId, x: at.x, y: at.y }]);
        window.setTimeout(() => setRipples(r => r.filter(x => x.key !== key)), 900);
    }, []);
    useEffect(() => onPresence(msg => {
        const scene = sceneRef.current;
        // (Someone ripping their gift open is for the reveal, not the table.)
        if (!scene || msg.playerId === playerId || msg.kind === 'rip') return;
        scene.remote(msg.playerId, msg);
        if (msg.kind === 'grab' && msg.giftId) sfx.pickUp(shapeOf.current(msg.giftId));
        if (msg.kind === 'leave' || msg.kind === 'drop') {
            if (msg.kind === 'leave') cursorWorld.current.delete(msg.playerId);
            else if (msg.p) cursorWorld.current.set(msg.playerId, { p: msg.p, pointer: msg.pointer, holding: false, at: Date.now() });
        } else if (msg.p) {
            const was = cursorWorld.current.get(msg.playerId);
            const now = Date.now();
            cursorWorld.current.set(msg.playerId, { p: msg.p, pointer: msg.pointer, holding: msg.kind === 'grab' || msg.kind === 'hold', at: now, pointAt: msg.kind === 'point' ? now : was?.pointAt });
            if (msg.kind === 'tap') ripple(msg.playerId, msg.p);
        }
        projectCursors();
    }), [onPresence, playerId, projectCursors, ripple]);
    // A demo bot's pointer moves like a person's: it reaches for the gifts it thinks about, shakes
    // some, and taps to make its move (planned on this screen; see table3d/botCursor.ts).
    const activePlayer = gameState.players.find(p => p.id === gameState.activePlayerId);
    const inPlay = gameState.status === 'PLAYING' || gameState.status === 'FINAL_STEAL';
    useBotCursor({
        sceneRef, ready, botThought,
        activeBotId: inPlay && activePlayer?.isBot && activePlayer.id !== playerId ? activePlayer.id : null,
        waitingBotIds: inPlay ? gameState.players.filter(p => p.isBot && p.id !== playerId && p.id !== gameState.activePlayerId).map(p => p.id) : [],
        // A table too big to share hovering (as the server does for real players): waiting bots only tap.
        hoverShared: hoverShared(gameState.players.length),
        giftSpots: () => {
            const scene = sceneRef.current;
            const out: Array<[number, number, number]> = [];
            for (const g of latest.current.gifts) { const at = scene?.worldOf(g.id); if (at) out.push(at); }
            return out;
        },
        homeOf: id => {
            const spot = latest.current.layout.spots.get(id);
            return spot ? [spot.x, TABLE_TOP + 0.05, spot.z] : null;
        },
        // Every bot's pointer for a step is put first, then drawn once (not a re-render per bot).
        show: (id, at) => {
            if (at) cursorWorld.current.set(id, { p: at.p, pointer: 'mouse', holding: at.holding, at: Date.now() });
            else cursorWorld.current.delete(id);
        },
        flush: projectCursors,
        tap: ripple,
    });
    // Idle cursors fade away.
    useEffect(() => {
        const t = window.setInterval(() => { if (cursorWorld.current.size) projectCursors(); }, 1000);
        return () => window.clearInterval(t);
    }, [projectCursors]);

    // Over the gift you brought, while it's still wrapped: a tag only you see (the server tells no one
    // else who brought what). Gifts tumble and get shaken without the camera moving, so it follows its
    // gift every frame while it's up, straight on the element rather than through a re-render.
    const myGiftId = playerId ? wrapped.find(g => g.submittedById === playerId)?.id ?? null : null;
    const mineRef = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!ready || noGl || !myGiftId) return;
        let raf = 0;
        let last = '';
        const follow = () => {
            raf = requestAnimationFrame(follow);
            const el = mineRef.current;
            const at = sceneRef.current?.screenOf(myGiftId);
            const box = boxRef.current;
            if (!el || !box) return;
            const shown = !!at && at.bowX > 0 && at.bowX < box.clientWidth && at.bowY > 0 && at.bowY < box.clientHeight;
            const next = shown ? `${Math.round(at!.bowX)},${Math.round(at!.bowY - 4)}` : '';
            if (next === last) return;
            last = next;
            el.style.visibility = shown ? 'visible' : 'hidden';
            if (shown) {
                el.style.left = `${Math.round(at!.bowX)}px`;
                el.style.top = `${Math.round(at!.bowY - 4)}px`;
            }
            el.dataset.screen = next;
        };
        follow();
        return () => cancelAnimationFrame(raf);
    }, [ready, noGl, myGiftId]);

    // The tapped wrapped gift's actions pop up right beside it on the table (on a tablet the panel
    // under the table can be below the fold). Gifts tumble, get shaken and the camera moves in to look
    // closer, so the ring follows its gift every frame (on its own: the table doesn't re-render for it).

    // Shaking the phone shakes the selected wrapped gift, where the browser gives motion without asking
    // (Android). iPhones and iPads would ask permission with a popup, and shaking one also pops iOS's
    // "Undo Typing" box, so there the Shake button is the way: never ask.
    const motionOn = typeof window !== 'undefined' && 'DeviceMotionEvent' in window
        && typeof (DeviceMotionEvent as unknown as { requestPermission?: unknown }).requestPermission !== 'function';
    const shakeTarget = selected && !selected.isUnwrapped && canHandle ? selected.id : null;
    const onShakeRef = useRef(onShake);
    useEffect(() => {
        onShakeRef.current = onShake;
    });
    useEffect(() => {
        if (!motionOn || !shakeTarget) return;
        let prev: { x: number; y: number; z: number } | null = null;
        let spikes: number[] = [];
        let lastShake = 0;
        const onMotion = (e: DeviceMotionEvent) => {
            const a = e.accelerationIncludingGravity;
            if (!a || a.x === null || a.y === null || a.z === null) return;
            const cur = { x: a.x, y: a.y, z: a.z };
            if (prev) {
                const jolt = Math.hypot(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
                const now = performance.now();
                if (jolt > 14) spikes = [...spikes.filter(t => now - t < 700), now];
                if (spikes.length >= 3 && now - lastShake > 1200) {
                    lastShake = now;
                    spikes = [];
                    onShakeRef.current(shakeTarget);
                }
            }
            prev = cur;
        };
        window.addEventListener('devicemotion', onMotion);
        return () => window.removeEventListener('devicemotion', onMotion);
    }, [motionOn, shakeTarget]);
    const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

    if (shakeFeel?.line && felt[shakeFeel.giftId] !== shakeFeel.line) setFelt({ ...felt, [shakeFeel.giftId]: shakeFeel.line });
    // Your shake: you hear what's inside (only you: it's the weight you were just told).
    const shakeKey = shakeFeel?.key;
    // What you felt, big in the middle of the table for a moment (it's the point of shaking).
    const [bigFeel, setBigFeel] = useState<{ line: string; key: number } | null>(null);
    // Where the "You shook it" banner sits in the table box, so the gift's action ring can keep clear of it.
    const [feelBox, setFeelBox] = useState<Rect | null>(null);
    const feelObserver = useRef<ResizeObserver | null>(null);
    const feelRef = useCallback((el: HTMLDivElement | null) => {
        feelObserver.current?.disconnect();
        feelObserver.current = null;
        if (!el) { setFeelBox(null); return; }
        // Layout offsets, not the bounding box: the banner springs in with a scale, which shouldn't count.
        const measure = () => setFeelBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
        measure();
        feelObserver.current = new ResizeObserver(measure);
        feelObserver.current.observe(el);
    }, []);
    useEffect(() => {
        if (!shakeFeel?.line) return;
        const key = shakeFeel.key;
        const show = window.setTimeout(() => setBigFeel({ line: shakeFeel.line, key }), 0);
        const hide = window.setTimeout(() => setBigFeel(f => (f?.key === key ? null : f)), 3200);
        return () => { window.clearTimeout(show); window.clearTimeout(hide); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shake
    }, [shakeKey]);
    useEffect(() => {
        if (!shakeFeel) return;
        const weight = shakeFeel.weight ?? weightOfShakeLine(shakeFeel.line);
        sfx.shakeInside(weight, knownShape(gameState.gifts.find(g => g.id === shakeFeel.giftId)?.wrap?.shape), shakeFeel.sound);
        // Heavy: you strain at it (sweat and strain marks on your figure; everyone else sees it too).
        if (weight === 'heavy' && playerId) sceneRef.current?.strain(playerId);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shake
    }, [shakeKey]);

    // Your shake makes the gift hop on your table; everyone else sees that hop as it's shared (the
    // shaker's screen runs it), so it looks the same for all.
    const seenShakes = useRef<Record<string, number>>({});
    useEffect(() => {
        // No table just now (still loading, or being built again): they wait for it, not marked seen.
        const scene = sceneRef.current;
        if (!ready || !scene) return;
        for (const [id, s] of Object.entries(shakes)) {
            if (seenShakes.current[id] !== s.at) {
                seenShakes.current[id] = s.at;
                // (One from a while ago, from before the table was there, isn't acted out late.)
                if (Date.now() - s.at > 3000) continue;
                if (s.mine) scene.shake(id);
                // Someone else shook a heavy one: they strain at it.
                else if (s.heavy && s.by && s.by !== playerId) scene.strain(s.by);
            }
        }
    }, [shakes, playerId, ready]);

    // Pinned inside the frame when just off it (you still see the name); hidden when well out of view.
    const inView = (at: { x: number; y: number; behind: boolean } | undefined, margin: number) =>
        !!at && !at.behind && at.x > -margin && at.x < size.w + margin && at.y > -margin && at.y < size.h + margin;
    const clampX = (x: number) => Math.max(44, Math.min(size.w - 44, x));
    const seatPos = new Map(overlay.seats.map(s => [s.playerId, s]));
    const bubblePos = new Map(overlay.bubbles.map(b => [b.giftId, b]));
    const pilePos = new Map(overlay.piles.map(p => [p.giftId, p]));
    // A bot's thought bubble needs ~40px above its name tag; near the top edge it goes below instead.
    // Near the top edge there's no room above, and below would cover the player: it goes beside the tag.
    const thoughtAt = botThought ? seatPos.get(botThought.playerId) : undefined;
    // A bot whose seat is out of frame (the ends of the table on a narrow screen) still thinks out
    // loud: its bubble is pinned to the nearest edge, with its name, pointing the way to its seat.
    const thoughtPinned = !!thoughtAt && !thoughtAt.behind && !inView(thoughtAt, 0);
    const thoughtBeside = thoughtPinned || (!!thoughtAt && thoughtAt.y - 28 < 40);
    const thoughtLeft = thoughtBeside && (thoughtAt?.x ?? 0) > size.w / 2;
    const thoughtStyle = !thoughtAt ? undefined
        : thoughtPinned ? { left: Math.max(8, Math.min(size.w - 8, thoughtAt.x)), top: Math.max(40, Math.min(size.h - 24, thoughtAt.y)) }
        : thoughtBeside ? { left: thoughtAt.x + (thoughtLeft ? -52 : 52), top: thoughtAt.y }
        // (Centred over the tag: the whole bubble, up to 12rem across, kept on the canvas, not just its middle.)
        : { left: Math.max(Math.min(100, size.w / 2), Math.min(size.w - Math.min(100, size.w / 2), thoughtAt.x)), top: thoughtAt.y - 28 };
    const thoughtBy = botThought && thoughtPinned ? gameState.players.find(p => p.id === botThought.playerId)?.name : undefined;
    const showName = (id: string) => !layout.dense || id === playerId || id === gameState.activePlayerId;
    // An opened gift floats in front of its holder; at the side seats that is right where the holder's
    // name tag sits. Nudge the gift just below the tag so both stay readable.
    // Across the table from you, the holder stands behind their box, so what floats over the box is
    // over their face: there it comes down, toward the box, till it's clear of their head (its lock
    // badge and steal ring too).
    const giftSpot = (giftId: string, ownerId: string | null | undefined) => {
        const at = bubblePos.get(giftId);
        const seat = ownerId ? seatPos.get(ownerId) : undefined;
        if (!at || !seat || !ownerId || !inView(seat, 60)) return at;
        const r = layout.dense ? 12 : 24;
        let x = at.x, y = at.y;
        // A seat's name tag: its middle, half its width, and its top and bottom.
        const tagOf = (id: string) => {
            const p = seatPos.get(id);
            if (!p || !showName(id) || !inView(p, 60)) return null;
            const label = id === playerId ? "You" : (gameState.players.find(q => q.id === id)?.name ?? "");
            const bottom = Math.max(26, p.y);
            return { x: clampX(p.x), half: Math.min(112, label.length * 7 + 16) / 2, top: bottom - 24, bottom };
        };
        const over = (t: { x: number; half: number; top: number; bottom: number }) => Math.abs(x - t.x) < t.half + r && y + r > t.top && y - r < t.bottom;
        const own = tagOf(ownerId);
        if (own && over(own)) y = own.bottom + r + 2;
        // Not onto anyone else's tag either (at a corner, the next seat's is just below): off it to the side.
        for (const id of seatPos.keys()) {
            const t = id === ownerId ? null : tagOf(id);
            if (t && over(t)) x = x < t.x ? t.x - t.half - r - 2 : t.x + t.half + r + 2;
        }
        // (Never off the side of the table: the page would scroll sideways.)
        x = Math.max(r + 2, Math.min(size.w - r - 2, x));
        const head = seat.head;
        if (head) {
            // (sm: the bubble is 48px across; the badge and ring stand a few px proud of it.)
            const clear = head.r + (size.w >= 640 ? 24 : 20) + 8;
            const dx = x - head.x;
            if (Math.abs(dx) < clear && Math.hypot(dx, y - head.y) < clear) {
                // (Down, where the box is; up only if it floats above the head already: the holder's nearer you than the box.)
                const off = Math.sqrt(clear * clear - dx * dx);
                y = y < head.y - head.r ? head.y - off : head.y + off;
            }
        }
        return y === at.y && x === at.x ? at : { ...at, x, y };
    };
    const ownerName = (g: Gift) => (g.ownerId === playerId ? "Your" : `${gameState.players.find(p => p.id === g.ownerId)?.name ?? "Someone"}'s`);

    return (
        <div ref={tableRef} data-testid="table-view" data-way-back={wayBack ? 'true' : undefined} className="relative space-y-3">
            <BoomerangBanner show={!!boomerangLive} firstName={(() => {
                const last = gameState.reversePass?.order.at(-1);
                return last === playerId ? "You" : gameState.players.find(p => p.id === last)?.name ?? null;
            })()} />
            <div
                ref={boxRef}
                // Hover cards are for a mouse; on a phone, tapping a gift shows its details below the table.
                onPointerMove={e => {
                    if (e.pointerType !== 'mouse') return;
                    if (e.buttons) { if (hover) setHover(null); return; }
                    const r = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX - r.left, y = e.clientY - r.top;
                    cancelAnimationFrame(hoverFrame.current);
                    hoverFrame.current = requestAnimationFrame(() => {
                        const hit = sceneRef.current?.pick(x, y);
                        setHover(hit ? { ...hit, x, y } : null);
                    });
                }}
                onPointerLeave={() => { cancelAnimationFrame(hoverFrame.current); setHover(null); }}
                onPointerDown={() => { cancelAnimationFrame(hoverFrame.current); setHover(null); }}
                className={`relative w-full ${layout.dense ? "aspect-square sm:aspect-[4/3]" : "aspect-square sm:aspect-[16/10]"} max-h-[calc(100svh-1.5rem)] md:max-h-[max(18rem,calc(100svh-var(--header-h,0px)-9rem))] select-none rounded-3xl overflow-hidden bg-room`}
            >
                <canvas
                    key={glEpoch}
                    ref={canvasRef}
                    data-testid="table-canvas"
                    className={`absolute inset-0 w-full h-full ${noGl ? "hidden" : ""} ${canHandle ? "cursor-grab active:cursor-grabbing" : "cursor-default"}`}
                    aria-hidden
                />
                <AnimatePresence>
                    {bigFeel && (
                        <motion.div
                            key={bigFeel.key}
                            ref={feelRef}
                            data-testid="shake-feel"
                            role="status"
                            initial={{ opacity: 0, scale: 0.85, y: 8 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            transition={{ type: "spring", stiffness: 380, damping: 24 }}
                            className="absolute inset-x-0 top-[14%] z-30 mx-auto w-fit max-w-[85%] pointer-events-none rounded-2xl bg-paper/95 shadow-xl ring-1 ring-black/5 px-5 py-3 text-center"
                        >
                            <p className="text-xs font-bold uppercase tracking-wider text-gray-600">You shook it</p>
                            <p className="text-lg sm:text-2xl font-extrabold text-gray-900 leading-snug">{bigFeel.line}</p>
                        </motion.div>
                    )}
                </AnimatePresence>
                {hover && <HoverCard
                    hover={hover}
                    box={size}
                    gameState={gameState}
                    playerId={playerId}
                    felt={felt}
                    stealCheck={stealCheck}
                    isMyTurn={isMyTurn}
                />}
                {viewMoved && ready && !noGl && (
                    <button
                        type="button"
                        data-testid="reset-view"
                        onClick={() => sceneRef.current?.resetView()}
                        className="absolute top-3 left-3 z-50 rounded-full bg-paper/90 border border-gray-200 px-3 py-1.5 text-sm sm:text-base font-bold text-gray-700 shadow-sm hover:bg-paper"
                    >
                        Reset view
                    </button>
                )}

                {/* A demo bot thinking out loud, above its name */}
                <AnimatePresence>
                    {botThought && thoughtAt && !thoughtAt.behind && (
                        <motion.div
                            key={botThought.key}
                            data-testid="bot-thought"
                            data-player-id={botThought.playerId}
                            data-pinned={thoughtPinned || undefined}
                            initial={{ opacity: 0, y: 6, scale: 0.9 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{ type: "spring", stiffness: 420, damping: 26 }}
                            // Above the name tag; beside it when the tag is near the top edge (no room above), or
                            // pinned to the edge, pointing out toward the seat, when the seat is out of frame.
                            // (w-max: a box placed near the right edge would otherwise shrink to the room left
                            // there, a word a line, tall enough to cover the figures.)
                            className={`absolute z-40 ${thoughtBeside ? `-translate-y-1/2 ${thoughtLeft ? "-translate-x-full" : ""}` : "-translate-x-1/2 -translate-y-full"} pointer-events-none w-max max-w-[min(14rem,calc(100%-16px))] rounded-2xl bg-paper px-3 py-1.5 text-sm font-semibold text-gray-800 shadow-lg ring-1 ring-black/5 italic`}
                            style={thoughtStyle}
                        >
                            {thoughtBy && <span className="not-italic font-bold text-gray-900">{thoughtBy}: </span>}
                            {botThought.line}
                            {/* the bubble's tail, pointing at the name */}
                            <span aria-hidden className={`absolute h-2 w-2 rotate-45 bg-paper ${thoughtBeside ? `top-1/2 -translate-y-1/2 ${thoughtLeft ? "-right-1" : "-left-1"}` : "left-1/2 -translate-x-1/2 -bottom-1"}`} />
                        </motion.div>
                    )}
                </AnimatePresence>
                {/* Name tags */}
                {layout.seats.map(s => {
                    const player = gameState.players.find(p => p.id === s.playerId);
                    const at = seatPos.get(s.playerId);
                    if (!player) return null;
                    const active = player.id === gameState.activePlayerId;
                    return (
                        <div
                            key={player.id}
                            data-testid="table-seat"
                            data-player-name={player.name}
                            className={`absolute -translate-x-1/2 -translate-y-full pointer-events-none transition-opacity ${inView(at, 60) ? "opacity-100" : "hidden"}`}
                            style={at ? { left: clampX(at.x), top: Math.max(26, at.y) } : undefined}
                        >
                            {showName(player.id) ? (
                                <span className={`block rounded-full px-2 py-0.5 text-xs sm:text-sm font-bold whitespace-nowrap max-w-[8rem] sm:max-w-[9rem] truncate shadow-sm ${active ? "bg-festive-gold text-on-gold" : "bg-[#2b2118]/85 text-white"}`}>
                                    {player.id === playerId ? "You" : player.name}
                                    {active && <span className="sr-only">, current turn</span>}
                                </span>
                            ) : <span className="sr-only">{player.name}{active ? ", current turn" : ""}</span>}
                        </div>
                    );
                })}

                {/* Opened gifts: what's inside, floating over the box in front of its holder */}
                {opened.map(g => {
                    // The flat view lists them itself (below): nothing is projected to place a bubble by.
                    if (noGl) return null;
                    const at = giftSpot(g.id, g.ownerId);
                    const shown = !!(at && inView(at, 0));
                    const locked = g.stealsLeft <= 0;
                    const label = `${ownerName(g)} gift: ${displayGiftText(g.description)}, ${locked ? "locked" : `${g.stealsLeft} ${g.stealsLeft === 1 ? "steal" : "steals"} left`}`;
                    if (!shown) {
                        return (
                            <button
                                key={`${g.id}:${g.ownerId}`}
                                type="button"
                                data-testid="table-opened-gift"
                                data-gift-id={g.id}
                                aria-label={label}
                                aria-pressed={selectedId === g.id}
                                onClick={() => select(g.id)}
                                className="offscreen-control"
                            >
                                {label}
                            </button>
                        );
                    }
                    return (
                        <motion.button
                            key={`${g.id}:${g.ownerId}`}
                            type="button"
                            data-testid="table-opened-gift"
                            data-gift-id={g.id}
                            aria-label={label}
                            aria-pressed={selectedId === g.id}
                            onClick={() => select(g.id)}
                            initial={{ scale: 0, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ delay: 0.75, type: "spring", stiffness: 420, damping: 18 }}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-white flex items-center justify-center shadow-md ${layout.dense ? "w-6 h-6 text-xs p-0.5" : "w-10 h-10 sm:w-12 sm:h-12 text-xl sm:text-2xl p-1"} ${selectedId === g.id ? "ring-4 ring-amber-800" : ""}`}
                            style={{ left: at.x, top: at.y }}
                        >
                            {g.photo
                                ? <ProductPhoto photo={g.photo} alt="" className="w-full h-full rounded-full object-contain bg-white p-0.5"
                                    fallback={<span aria-hidden>{giftEmoji(g)}</span>} />
                                : <span aria-hidden>{giftEmoji(g)}</span>}
                            <StealRing left={g.stealsLeft} total={stealsPerGiftOf(gameState)} selected={selectedId === g.id} next={selectedId === g.id && isMyTurn && stealCheck(g).can} />
                            {locked && <LockBadge small={layout.dense} className={layout.dense ? "-top-1.5 -right-1.5" : "-top-2 -right-2"} aria-hidden />}
                        </motion.button>
                    );
                })}

                {/* What you can do with the gift you tapped, right beside it */}
                {selected && !noGl && (() => {
                    const at = selected.isUnwrapped ? giftSpot(selected.id, selected.ownerId) : undefined;
                    if (selected.isUnwrapped && (!at || !inView({ ...at, behind: false }, 0))) return null;
                    if (!selected.isUnwrapped && !ready) return null;
                    const actions: QuickAction[] = [];
                    if (selected.isUnwrapped) {
                        const check = stealCheck(selected);
                        if (isMyTurn && check.can) actions.push({ key: "steal", label: wayBack ? "Swap ⇄" : isFinal ? "Swap" : "Steal", icon: <HandGrab className="w-5 h-5" />, primary: true, run: () => { onSteal(selected.id); setSelectedId(null); } });
                    } else {
                        if (canHandle) actions.push({ key: "shake", label: "Shake", icon: <Vibrate className="w-5 h-5" />, run: () => { onShake(selected.id); setSelectedId(null); } });
                        if (isMyTurn && !isFinal && !actionsDisabled) actions.push({ key: "unwrap", label: "Unwrap", icon: <GiftIcon className="w-5 h-5" />, primary: true, run: () => { onUnwrap(selected.id); setSelectedId(null); } });
                    }
                    if (!actions.length) return null;
                    // Opened gifts float as a round photo bubble: the ring goes around it, clear of it.
                    const gap = selected.isUnwrapped ? (layout.dense ? 14 : 26) : 0;
                    return <QuickActions key={selected.id} at={at} sceneRef={sceneRef} followId={selected.isUnwrapped ? undefined : selected.id} box={size} gap={gap} avoid={feelBox} actions={actions} />;
                })()}

                {/* Point for everyone: one button, its keyboard shortcut on it (a phone's is a long-press). Players only.
                    Its own colors: it sits on the table's floor in either theme. */}
                {playerId && inPlay && ready && !noGl && (
                    <button
                        type="button"
                        data-testid="point-button"
                        aria-pressed={pointMode}
                        aria-keyshortcuts={coarse ? undefined : "P"}
                        title={coarse ? "Or long-press the table" : "Or hold P"}
                        onClick={() => setPointMode(m => !m)}
                        className={`absolute left-2 bottom-2 z-30 inline-flex items-center gap-1.5 rounded-full py-1 pl-2.5 ${coarse || pointMode ? "pr-3" : "pr-1.5"} text-sm font-bold shadow-md ring-1 ring-black/10 ${pointMode ? "motion-safe:animate-pulse" : ""}`}
                        style={pointMode ? { background: "#fbbf24", color: "#1f2937" } : { background: "rgba(255,253,247,0.92)", color: "#1f2937" }}
                    >
                        <span aria-hidden>👉</span>
                        {pointMode ? (coarse ? "Tap where to point" : "Click where to point") : "Point"}
                        {!coarse && !pointMode && (
                            <kbd data-testid="point-shortcut" className="ml-0.5 rounded border border-black/20 border-b-2 px-1 font-mono text-[10px] leading-4" style={{ background: "#fff", color: "#374151" }}>P</kbd>
                        )}
                    </button>
                )}
                {/* Other players' pointers. The picker's is the one to follow: full size, with their name.
                    Everyone else's (people click about while they wait) is a small faint dot. */}
                {cursors.map(c => {
                    const idx = gameState.players.findIndex(p => p.id === c.playerId);
                    const name = gameState.players[idx]?.name ?? "";
                    const color = playerColor(idx);
                    // Pointing on purpose (hold P, long-press): big, pulsing, named, whoever's turn it is.
                    const faint = c.playerId !== gameState.activePlayerId && !c.pointing;
                    if (c.pointing && !c.holding) return (
                        <div
                            key={c.playerId}
                            data-testid="remote-cursor"
                            data-player-id={c.playerId}
                            data-player-name={name}
                            data-holding="false"
                            data-faint="false"
                            data-pointing="true"
                            data-self={c.playerId === playerId ? "true" : undefined}
                            className="absolute pointer-events-none z-40"
                            style={{ left: c.x, top: c.y }}
                            aria-hidden
                        >
                            <span className="absolute -left-5 -top-5 w-10 h-10 rounded-full border-4 motion-safe:animate-ping" style={{ borderColor: color }} />
                            <span className="absolute -left-2.5 -top-2.5 w-5 h-5 rounded-full border-[3px] border-white shadow-lg" style={{ background: color }} />
                            <span className="absolute left-4 -top-9 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold text-white shadow-lg" style={{ background: color }}>
                                👉 {c.playerId === playerId ? "You" : name}
                            </span>
                        </div>
                    );
                    return (
                        <div
                            key={c.playerId}
                            data-testid="remote-cursor"
                            data-player-id={c.playerId}
                            data-player-name={name}
                            data-holding={c.holding ? "true" : "false"}
                            data-faint={faint ? "true" : "false"}
                            className={`absolute pointer-events-none ${faint ? "z-30 opacity-45" : "z-40"}`}
                            style={{ left: c.x, top: c.y }}
                            aria-hidden
                        >
                            {c.holding
                                ? <Hand className={`${faint ? "w-5 h-5" : "w-6 h-6"} -translate-x-1/2 -translate-y-1/2 drop-shadow`} style={{ color, fill: "white" }} />
                                : faint
                                    ? <span className="block w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white" style={{ background: color }} />
                                    : c.pointer === 'mouse'
                                        ? <MousePointer2 className="w-5 h-5 drop-shadow" style={{ color, fill: color }} />
                                        : <span className="block w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow" style={{ background: color }} />}
                            {!faint && (
                                <span className="absolute left-4 top-4 whitespace-nowrap rounded-full px-1.5 py-0.5 text-xs font-bold text-white shadow" style={{ background: color }}>
                                    {name}
                                </span>
                            )}
                        </div>
                    );
                })}
                <AnimatePresence>
                    {ripples.map(r => {
                        // A tap from someone waiting their turn is a small, faint ripple.
                        const faint = r.playerId !== gameState.activePlayerId;
                        return (
                            <motion.span
                                key={r.key}
                                aria-hidden
                                data-testid="tap-ripple"
                                data-player-id={r.playerId}
                                data-faint={faint ? "true" : "false"}
                                initial={{ scale: 0.2, opacity: faint ? 0.4 : 0.9 }}
                                animate={{ scale: faint ? 1 : 1.6, opacity: 0 }}
                                transition={{ duration: faint ? 0.5 : 0.8, ease: "easeOut" }}
                                className={`absolute rounded-full pointer-events-none ${faint ? "z-30 w-6 h-6 -ml-3 -mt-3 border-2" : "z-40 w-10 h-10 -ml-5 -mt-5 border-4"}`}
                                style={{ left: r.x, top: r.y, borderColor: playerColor(gameState.players.findIndex(p => p.id === r.playerId)) }}
                            />
                        );
                    })}
                </AnimatePresence>

                {/* The gift you brought, marked for you alone (as in the how-to film). */}
                {ready && !noGl && myGiftId && (
                    <span
                        ref={mineRef}
                        data-testid="table-mine"
                        data-gift-id={myGiftId}
                        aria-hidden
                        className="absolute z-10 -translate-x-1/2 -translate-y-full flex flex-col items-center pointer-events-none animate-bounce"
                        style={{ visibility: 'hidden' }}
                    >
                        <span className="whitespace-nowrap rounded-full bg-festive-gold px-2 py-0.5 text-xs sm:text-sm font-bold text-on-gold shadow">You brought this</span>
                        <ChevronDown className="w-5 h-5 -mt-1 text-festive-gold" strokeWidth={3} aria-hidden />
                    </span>
                )}

                {/* Wrapped gifts, for keyboards and screen readers (the 3D pile is what you tap) */}
                {wrapped.length > 0 && (
                    <div className={noGl ? `absolute inset-x-0 top-0 ${opened.length > 0 ? "h-1/2" : "h-full"} overflow-y-auto p-3 flex flex-wrap content-start gap-2` : "absolute inset-0 pointer-events-none"} role="group" aria-label="Wrapped gifts">
                        {wrapped.map(g => {
                            const at = pilePos.get(g.id);
                            // Only over a gift that's in view; one off the edge stays a screen-reader-only button.
                            const placed = !!at && !noGl && inView({ ...at, behind: false }, 0);
                            return (
                                <button
                                    key={g.id}
                                    type="button"
                                    data-testid="table-wrapped-gift"
                                    data-gift-id={g.id}
                                    data-shape={knownShape(g.wrap?.shape)}
                                    data-screen={at ? `${Math.round(at.x)},${Math.round(at.y)}` : undefined}
                                    data-bow={at ? `${Math.round(at.bowX)},${Math.round(at.bowY)}` : undefined}
                                    aria-label={`Wrapped gift${g.wrap ? `: ${sizeLabel(g.wrap.size).toLowerCase()}, ${shapeWord(g.wrap.shape)}` : ""}`}
                                    aria-pressed={selectedId === g.id}
                                    onClick={() => select(g.id)}
                                    className={noGl ? `rounded-xl border-2 bg-paper px-3 py-2 text-base font-bold ${selectedId === g.id ? "border-amber-800" : "border-gray-200"}` : placed ? "kbd-gift" : "sr-only"}
                                    style={placed ? { left: Math.round(at.x), top: Math.round(at.y) } : undefined}
                                >
                                    {noGl
                                        ? <><span aria-hidden>🎁 </span>{g.wrap ? `${sizeLabel(g.wrap.size)} · ${shapeLabel(g.wrap.shape)}` : "Wrapped"}</>
                                        : placed && <span className="kbd-gift-label">{g.wrap ? `${sizeLabel(g.wrap.size)} ${shapeLabel(g.wrap.shape)}` : "Wrapped"}</span>}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* The flat view (no WebGL): opened gifts as a list too, so they can be seen, tapped and stolen. */}
                {noGl && opened.length > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1/2 overflow-y-auto border-t border-black/10 p-3 flex flex-wrap content-start gap-2" role="group" aria-label="Opened gifts">
                        {opened.map(g => {
                            const locked = g.stealsLeft <= 0;
                            const label = `${ownerName(g)} gift: ${displayGiftText(g.description)}, ${locked ? "locked" : `${g.stealsLeft} ${g.stealsLeft === 1 ? "steal" : "steals"} left`}`;
                            return (
                                <button
                                    key={`${g.id}:${g.ownerId}`}
                                    type="button"
                                    data-testid="table-opened-gift"
                                    data-gift-id={g.id}
                                    aria-pressed={selectedId === g.id}
                                    onClick={() => select(g.id)}
                                    className={`rounded-xl border-2 bg-paper px-3 py-2 text-left text-sm font-bold ${selectedId === g.id ? "border-amber-800" : "border-gray-200"}`}
                                >
                                    <span aria-hidden>{giftEmoji(g)} </span>{label}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* At the bottom, in the middle: Point is at the left, the latest moves at the right (a big screen). */}
                {wrapped.length === 0 && (
                    <p role="status" className={`absolute left-1/2 ${noGl ? "top-3" : "bottom-3"} z-30 -translate-x-1/2 rounded-full bg-paper/95 px-3 py-1 text-sm font-bold text-gray-800 shadow`}>The pile is empty.</p>
                )}
                {/* Inside the table's box, so "bottom" is the canvas's bottom (table-view also holds the hint and action bar under it). */}
                {wideTable && <GameFeed gameState={gameState} className="absolute right-3 bottom-3 !mt-0 z-30" />}
            </div>

            {/* The last few moves. From sm up: top right, straight on the table (Reset view is top left, out of
                its way). On a phone that corner is where the far seats' name tags are, so they go just under it.
                z-30: under the table's own z-40 layers (a bot's thought, pointers, quick actions), as when it was inside. */}
            {/* Bottom right, on a big screen: along the top are the far seats (their figures, name tags and thoughts). */}
            {!wideTable && <GameFeed gameState={gameState} />}
            <p className="sr-only">Tab to a gift and press Enter to choose it. Then use Unwrap, Shake, or Steal.</p>
            {/* What you can do with the gift you tapped */}
            <div className="min-h-[3.25rem]" aria-live="polite">
                <AnimatePresence mode="wait">
                    {selected ? (
                        <motion.div
                            key={selected.id}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            data-testid="table-actions"
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-paper px-3 py-2 shadow-sm"
                        >
                            {selected.isUnwrapped ? (
                                <OpenedActions gift={selected} gameState={gameState} playerId={playerId} check={stealCheck(selected)} isFinal={isFinal} wayBack={wayBack} onSteal={() => { onSteal(selected.id); setSelectedId(null); }} />
                            ) : (
                                <>
                                    {selectedOwn ? (
                                        <div className="min-w-0" data-testid="table-own-gift">
                                            <p className="text-sm font-bold text-gray-800 [overflow-wrap:anywhere]">
                                                {selected.photo ? null : <span aria-hidden>{giftEmoji(selected)} </span>}{selectedOwn.name}
                                            </p>
                                            <p className="text-sm text-gray-600">You brought this · {selectedOwn.wrapped}</p>
                                            {selectedOwn.shaken && <p className="text-sm text-gray-600" data-testid="table-feel">Shaken, it feels: {selectedOwn.shaken}</p>}
                                        </div>
                                    ) : (
                                    <div className="min-w-0">
                                        <p className="text-sm font-bold text-gray-800">
                                            {selected.wrap ? `${sizeLabel(selected.wrap.size)} · ${shapeLabel(selected.wrap.shape)}` : "Wrapped gift"}
                                        </p>
                                        <p className="text-sm text-gray-600" data-testid="table-feel">
                                            {felt[selected.id] ?? (!iPlay ? "Only the player whose turn it is can pick it up and shake it." : !isMyTurn ? (noGl ? "On your turn, you can shake it." : "On your turn, you can pick it up and shake it.") : noGl ? "Press Shake to feel how heavy it is." : touch ? (motionOn ? "Pick it up and shake it, shake your phone, or tap Shake." : "Pick it up and shake it, or tap Shake.") : "Pick it up (drag it) and shake it, or press Shake, to feel how heavy it is.")}
                                        </p>
                                    </div>
                                    )}
                                    <div className="flex gap-2">
                                        <button type="button" data-testid="table-shake" disabled={!canHandle} onClick={() => onShake(selected.id)} className="btn-secondary !py-2 !px-4 text-base">
                                            Shake
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="table-unwrap"
                                            disabled={!isMyTurn || isFinal || actionsDisabled}
                                            onClick={() => { onUnwrap(selected.id); setSelectedId(null); }}
                                            className="btn-primary !py-2 !px-4 text-base disabled:opacity-50"
                                        >
                                            {isMyTurn && !isFinal ? "Unwrap" : wayBack ? "All open" : isFinal ? "Final turn" : iPlay ? "Not your turn" : "Players only"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </motion.div>
                    ) : (
                        // (On a phone, clear of the Activity button in the corner, which would cover its end.)
                        <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center text-sm text-gray-600 py-3 pr-36 sm:pr-0">
                            {isMyTurn
                                ? wayBack ? "Your move on the way back: tap someone's gift to Swap ⇄, or keep yours."
                                : isFinal ? "Your final choice: tap someone's gift to swap, or keep yours." : "Your turn: tap a gift in the pile to unwrap it, or someone's gift to steal it."
                                : iJustHost ? "You're hosting: tap any gift for a closer look." : playerId ? "Not your turn: tap any gift for a closer look." : "You're watching: tap any gift for a closer look."}
                        </motion.p>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
};

function OpenedActions({ gift, gameState, playerId, check, isFinal, wayBack, onSteal }: {
    gift: Gift; gameState: GameState; playerId: string | null; check: StealCheck; isFinal: boolean; wayBack: boolean; onSteal: () => void;
}) {
    const owner = gameState.players.find(p => p.id === gift.ownerId);
    return (
        <>
            <div className="min-w-0 flex items-center gap-2">
                {gift.photo
                    ? <ProductPhoto photo={gift.photo} alt="" className="w-11 h-11 shrink-0 rounded-lg object-contain bg-white border border-gray-200"
                        fallback={<span className="text-2xl" aria-hidden>{giftEmoji(gift)}</span>} />
                    : <span className="text-2xl" aria-hidden>{giftEmoji(gift)}</span>}
                <div className="min-w-0">
                    <p className="text-sm font-bold text-gray-800 break-words [overflow-wrap:anywhere]">
                        {displayGiftText(gift.description)}
                        {gift.link && <> <a href={shopHref(gift.link)} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-sky-800 underline underline-offset-2 whitespace-nowrap">in the shop<span className="sr-only"> (opens in a new tab)</span></a></>}
                    </p>
                    <p className="text-sm text-gray-600">
                        {owner?.id === playerId ? "Yours" : `${owner?.name ?? "Someone"}'s`} · {stealsLeftLine(gift.stealsLeft).toLowerCase()}
                    </p>
                </div>
            </div>
            <button type="button" data-testid="table-steal" disabled={!check.can} onClick={onSteal} className="btn-primary !py-2 !px-4 text-base disabled:opacity-50">
                {check.can ? (wayBack ? "Swap ⇄" : isFinal ? "Swap" : "Steal") : check.why}
            </button>
        </>
    );
}

type QuickAction = { key: string; label: string; icon: React.ReactNode; primary?: boolean; run: () => void };
type Rect = { x: number; y: number; w: number; h: number };

/**
 * A gift's actions in a little arc right next to it, on a soft dark glow, like picking an object in a
 * life-sim game. Any action closes it (so what happens next isn't covered). Above the gift, or below it when the gift is near the top edge, kept inside the table's frame.
 */
function QuickActions({ at: fixed, sceneRef, followId: giftId, box, gap, avoid, actions }: {
    /** Where the gift is on screen; or, for a wrapped gift that moves, `followId` to follow in the scene. */
    at?: { x: number; y: number };
    sceneRef: React.RefObject<TableScene | null>;
    followId?: string;
    box: { w: number; h: number };
    gap: number;
    /** Something on the table the buttons mustn't land on (the "You shook it" banner), in table-box pixels. */
    avoid?: Rect | null;
    actions: QuickAction[];
}) {
    const [tracked, setTracked] = useState<{ x: number; y: number } | null>(null);
    useEffect(() => {
        if (!giftId) return;
        let raf = 0;
        let last = '';
        const tick = () => {
            raf = requestAnimationFrame(tick);
            const s = sceneRef.current?.screenOf(giftId);
            const p = s ? { x: Math.round(s.bowX), y: Math.round(s.bowY) } : null;
            const key = p ? `${p.x},${p.y}` : '';
            if (key === last) return;
            last = key;
            setTracked(p);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [sceneRef, giftId]);
    const at = fixed ?? tracked;
    if (!at || at.x < 0 || at.x > box.w || at.y < 0 || at.y > box.h) return null;
    const R = 62 + gap;
    // The arc reaches about R + 34px from the gift (button plus label). On a short screen (an iPad with
    // Safari's bars showing) it must stay inside the table box, not spill under it: above if it fits,
    // else below, else nudged up or down until it does.
    const reach = R + 34;
    const spread = actions.length === 1 ? [0] : actions.length === 2 ? [-36, 36] : [-55, 0, 55];
    const cx = Math.max(R * 0.6 + 34, Math.min(box.w - R * 0.6 - 34, at.x));
    // Keep clear of `avoid` (the "You shook it" banner, near the top): if the ring above the gift would
    // reach into it, hang the ring below instead, and below the banner too when the gift is up under it.
    // Only ever by how high the gift is, so a gift hopping as it's shaken doesn't flip the ring about.
    const m = 16;
    const half = R * Math.sin((Math.max(...spread.map(Math.abs)) * Math.PI) / 180) + 34;
    const inTheWay = !!avoid && cx + half > avoid.x - m && cx - half < avoid.x + avoid.w + m;
    const underBanner = inTheWay ? avoid!.y + avoid!.h + m : -Infinity;
    const below = (at.y - reach < 8 && box.h - at.y > at.y) || at.y - reach < underBanner;
    // How far below cy the nearest button's top is, when the ring hangs below (a button and its label
    // are about 70px tall, centred on the arc).
    const nearest = R * Math.cos((Math.max(...spread.map(Math.abs)) * Math.PI) / 180) - 36;
    const cy = below
        ? Math.min(Math.max(at.y, underBanner - nearest), box.h - reach - 8)
        : Math.max(at.y, reach + 8);
    return (
        <div data-testid="quick-actions" data-side={below ? "below" : "above"} className="absolute z-40 pointer-events-none" style={{ left: cx, top: cy }}>
            {/* A soft dark glow behind the buttons, so they read over any paper or table. */}
            <motion.span
                aria-hidden
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                    left: 0, top: (below ? 1 : -1) * R * 0.85,
                    width: R * 2 + 120, height: R + 130,
                    background: "radial-gradient(closest-side, rgba(0,0,0,0.42), rgba(0,0,0,0.24) 55%, rgba(0,0,0,0) 100%)",
                }}
            />
            {actions.map((a, i) => {
                const rad = (spread[i] * Math.PI) / 180;
                const dx = Math.sin(rad) * R, dy = (below ? 1 : -1) * Math.cos(rad) * R;
                return (
                    <motion.button
                        key={a.key}
                        type="button"
                        data-testid={`quick-${a.key}`}
                        onClick={e => { e.stopPropagation(); a.run(); }}
                        onPointerDown={e => e.stopPropagation()}
                        initial={{ x: 0, y: 0, scale: 0.3, opacity: 0 }}
                        animate={{ x: dx, y: dy, scale: 1, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 520, damping: 26, delay: i * 0.04 }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto flex flex-col items-center gap-0.5"
                        style={{ left: 0, top: 0 }}
                    >
                        <span className={`flex h-12 w-12 items-center justify-center rounded-full shadow-lg ring-2 ring-white/80 ${a.primary ? "bg-festive-gold text-on-gold" : "bg-paper text-gray-800"}`}>
                            {a.icon}
                        </span>
                        <span className="rounded-full bg-[#2b2118]/85 px-2 py-0.5 text-xs sm:text-sm font-bold text-white shadow-sm">{a.label}</span>
                    </motion.button>
                );
            })}
        </div>
    );
}

/** Whether this person takes turns: a player, not a host who is just hosting, nor someone watching. */
function takesTurns(gameState: GameState, playerId: string | null): boolean {
    return !!playerId && gameState.turnOrder.includes(playerId);
}

/** What's known about the gift or player under the mouse: a small card beside the pointer. */
const HoverCard = ({ hover, box, gameState, playerId, felt, stealCheck, isMyTurn }: {
    hover: { giftId?: string; playerId?: string; x: number; y: number };
    box: { w: number; h: number };
    gameState: GameState;
    playerId: string | null;
    felt: Record<string, string>;
    stealCheck: (gift: Gift) => StealCheck;
    isMyTurn: boolean;
}) => {
    const nameOf = (id: string | null) => (id === playerId ? "You" : gameState.players.find(p => p.id === id)?.name ?? "Someone");
    let title = "";
    const lines: string[] = [];
    // An opened gift's shop photo, shown big in the card.
    let photo: { src: string; fallback: string } | null = null;
    const gift = hover.giftId ? gameState.gifts.find(g => g.id === hover.giftId) : undefined;
    const own = gift ? ownGiftNotes(gift, playerId) : null;
    if (gift && own) {
        // You wrapped it, so you know what's in it and how it feels. Nobody else sees this.
        title = gift.photo ? own.name : `${giftEmoji(gift)} ${own.name}`;
        if (gift.photo) photo = { src: gift.photo, fallback: giftEmoji(gift) };
        lines.push(`You brought this. Wrapped as: ${own.wrapped}.`);
        if (own.shaken) lines.push(`Shaken, it feels: ${own.shaken}`);
        lines.push("Only you can see this.");
    } else if (gift && !gift.isUnwrapped) {
        title = gift.wrap ? `${sizeLabel(gift.wrap.size)} · ${shapeLabel(gift.wrap.shape)}` : "Wrapped gift";
        lines.push(felt[gift.id] ? `You felt: ${felt[gift.id]}`
            : isMyTurn ? "Pick it up and shake it to feel how heavy it is."
            : takesTurns(gameState, playerId) ? "On your turn, you can shake it to feel how heavy it is."
            : "Only the player whose turn it is can shake it.");
    } else if (gift) {
        title = gift.photo ? displayGiftText(gift.description) : `${giftEmoji(gift)} ${displayGiftText(gift.description)}`;
        if (gift.photo) photo = { src: gift.photo, fallback: giftEmoji(gift) };
        lines.push(gift.ownerId === playerId ? "You have it." : `${nameOf(gift.ownerId)} has it.`);
        lines.push(gift.stealsLeft <= 0 ? "Locked: nobody can steal it now." : `Players can steal it ${gift.stealsLeft} more time${gift.stealsLeft === 1 ? "" : "s"}.`);
        if (isMyTurn && gift.ownerId !== playerId) {
            const check = stealCheck(gift);
            lines.push(check.can ? "Click it to steal it." : check.why);
        }
    } else if (hover.playerId) {
        const p = gameState.players.find(x => x.id === hover.playerId);
        if (!p) return null;
        title = p.id === playerId ? `${p.name} (you)` : p.name;
        const online = gameState.connectedPlayerIds?.includes(p.id) ?? true;
        const status = p.id === gameState.activePlayerId ? "Their turn now." : p.isBot ? "A bot." : p.autoPlay ? "Away: the group votes for them." : !online ? "Offline." : "";
        if (p.id === gameState.activePlayerId && p.id === playerId) lines.push("Your turn now.");
        else if (status) lines.push(status);
        const holding = gameState.gifts.find(g => g.isUnwrapped && g.ownerId === p.id);
        lines.push(holding ? `Has: ${holding.photo ? "" : `${giftEmoji(holding)} `}${displayGiftText(holding.description)}` : "No gift yet.");
        if (holding?.photo) photo = { src: holding.photo, fallback: giftEmoji(holding) };
    } else return null;
    // Beside the pointer, kept inside the table's frame.
    const W = 240;
    const left = hover.x + 16 + W > box.w ? Math.max(8, hover.x - 16 - W) : hover.x + 16;
    const top = Math.min(Math.max(8, hover.y + 14), Math.max(8, box.h - (photo ? 330 : 110)));
    return (
        <div
            data-testid="hover-card"
            role="tooltip"
            className="absolute z-50 pointer-events-none rounded-xl bg-paper/95 shadow-lg ring-1 ring-black/5 px-3 py-2 text-left"
            style={{ left, top, width: W }}
        >
            {photo && (
                <ProductPhoto photo={photo.src} alt="" className="mb-2 w-full h-52 rounded-lg object-contain bg-white"
                    fallback={<span className="block text-4xl text-center mb-2" aria-hidden>{photo.fallback}</span>} />
            )}
            <p className="text-sm font-bold text-gray-800 [overflow-wrap:anywhere]">{title}</p>
            {lines.map(l => <p key={l} className="text-sm text-gray-600 mt-0.5 [overflow-wrap:anywhere]">{l}</p>)}
        </div>
    );
};
