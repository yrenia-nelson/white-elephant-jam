import { shopHref } from '../../shared/product';
import { LockBadge } from './LockBadge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Megaphone, Gift as GiftIcon, Hand, HandGrab, LocateFixed, MousePointer2, RotateCcw, RotateCw, Smile, Vibrate, ZoomIn, ZoomOut } from 'lucide-react';
import { GiftPing, TableTags, type TagTarget } from './GiftPing';
import { canPing, PING_SHOW_MS, PITCHES, type PitchId } from '../../shared/protocol';
import { hoverShared, isReaction, POINT_BURST, POINT_PER_SECOND, POINT_SEND_MS, POINT_SHOW_MS, REACTION_BURST, REACTION_PER_SECOND, REACTIONS, takeToken, stealsPerGiftOf, type GameState, type Gift, type ReactionId } from '../../shared/protocol';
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
import { BoomerangBanner } from './boomerang';
import { flairFromEvents } from '../../shared/stealFlair';
import { onTheWayBack, useBoomerangMoment } from './boomerangMode';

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
    /** Keep the gift you have: the last word, or a move on boomerang's way back. */
    onKeep?: () => void;
    /** What your move is right now (robbed, the way back, the final word), shown with the choices. */
    turnNote?: string | null;
    shakes: Record<string, { at: number; mine: boolean; by?: string; heavy?: boolean }>;
    shakeFeel: { giftId: string; line: string; key: number; weight?: WrapWeight; sound?: WrapSound } | null;
    /** The big unwrap reveal is covering the table: the players' reactions wait until it's gone. */
    revealing?: boolean;
};

const FLOOR = -0.9;
const TABLE_TOP = 0;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type ScreenCursor = {
    playerId: string; x: number; y: number; behind: boolean;
    pointer: 'mouse' | 'touch'; holding: boolean; pointing: boolean;
};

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
/** How much bigger the opened gift right under the mouse gets, and how far (px) the swell reaches. */
const DOCK_MAX = 2.8, DOCK_REACH = 160;
/** How much one `d` px from the mouse swells: all the way right under it, easing off to nothing at DOCK_REACH. */
const dockScale = (d: number) => d >= DOCK_REACH ? 1 : 1 + (DOCK_MAX - 1) * (1 + Math.cos(Math.PI * d / DOCK_REACH)) / 2;
/**
 * Like the macOS Dock: the opened gifts near the mouse swell, the nearest most, and the nearest sits on top.
 * Straight on the elements (no re-render per mouse move); no point (the mouse left) puts them all back.
 */
function dockZoom(box: HTMLElement, clientX?: number, clientY?: number) {
    const r = box.getBoundingClientRect();
    for (const el of box.querySelectorAll<HTMLElement>('[data-testid="table-opened-gift"]')) {
        // Each sits centred on its left/top (it's pulled back half its size).
        const k = clientX === undefined || clientY === undefined ? 1
            : dockScale(Math.hypot(parseFloat(el.style.left) + r.left - clientX, parseFloat(el.style.top) + r.top - clientY));
        el.style.scale = k > 1.001 ? k.toFixed(3) : '';
        el.style.zIndex = k > 1.001 ? String(12 + Math.round(k * 4)) : '';
        el.dataset.dock = k > 1.001 ? k.toFixed(2) : '';
    }
}

export const TableView = ({ gameState, playerId, lookOf, isMyTurn, actionsDisabled, stealCheck, onUnwrap, onSteal, onShake, onKeep, turnNote = null, shakes, shakeFeel, revealing = false }: Props) => {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    // Your turn starting puts down whatever you were looking at off-turn, so the bar shows your move
    // (Open a gift / Steal a gift), not that gift's card (which may since have locked or moved).
    const [wasMyTurn, setWasMyTurn] = useState(isMyTurn);
    if (wasMyTurn !== isMyTurn) {
        setWasMyTurn(isMyTurn);
        if (isMyTurn) setSelectedId(null);
    }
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
    // Boomerang mode's way back: everyone's last move is Steal (the robbed player gets theirs and goes next) or Keep.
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
    // Below a big screen the Activity button floats at the bottom right, and can sit right on the
    // chosen gift's Steal or Unwrap button: scroll just enough to lift the bar above it.
    const actionsRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!selectedId) return;
        const frame = requestAnimationFrame(() => {
            const bar = actionsRef.current?.getBoundingClientRect();
            const fab = document.querySelector('[data-testid="drawer-open"]')?.getBoundingClientRect();
            if (!bar || !fab || fab.width === 0) return;
            const covered = bar.bottom > fab.top - 8 && bar.top < fab.bottom && bar.right > fab.left;
            if (covered) window.scrollBy({ top: bar.bottom - (fab.top - 12), behavior: 'smooth' });
        });
        return () => cancelAnimationFrame(frame);
    }, [selectedId]);
    // Open or Steal, chosen under the table on your turn: the gifts you can do it to light up on the table.
    const [pick, setPick] = useState<'open' | 'steal' | null>(null);
    const stealable = isMyTurn ? opened.filter(g => g.ownerId !== playerId && stealCheck(g).can) : [];
    // With the host's "never your own" rule, the gift you brought isn't yours to open, unless it's the only
    // move left (nothing else in the pile, nothing to steal), as the server has it (GameLogic.canUnwrap).
    const ownBlocked = (g: Gift) => !!gameState.noOwnGift && !!playerId && g.submittedById === playerId;
    const onlyOwnLeft = wrapped.length > 0 && wrapped.every(ownBlocked);
    const openable = wrapped.filter(g => !ownBlocked(g) || (onlyOwnLeft && stealable.length === 0));
    const canOpen = isMyTurn && !isFinal && !actionsDisabled && openable.length > 0;
    const canOpenSelected = canOpen && !!selected && openable.includes(selected);
    const stealIds = stealable.map(g => g.id);
    // (Your turn over, or nothing left to pick: the lights go off.)
    const picking = pick === 'open' ? (canOpen ? 'open' : null) : pick === 'steal' ? (stealIds.length ? 'steal' : null) : null;
    const [pickTurn, setPickTurn] = useState(isMyTurn);
    if (pickTurn !== isMyTurn) {
        setPickTurn(isMyTurn);
        if (!isMyTurn) setPick(null);
    }
    /** Lit up on the table (not while a gift is chosen: its own actions are up then). */
    const litIds = selectedId ? [] : picking === 'open' ? openable.map(g => g.id) : picking === 'steal' ? stealIds : [];
    const litKey = litIds.join(',');
    const selectedOwn = selected ? ownGiftNotes(selected, playerId) : null;

    // The scene is loaded on demand (three.js is a big download the lobby doesn't need).
    const boxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const sceneRef = useRef<TableScene | null>(null);
    const [ready, setReady] = useState(false);
    const [noGl, setNoGl] = useState(false);
    const [viewMoved, setViewMoved] = useState(false);
    // Whether you've ever turned the view (on this device): until then, a cue over the view buttons says you can.
    const [viewLearned, setViewLearned] = useState(() => { try { return localStorage.getItem(VIEW_LEARNED_KEY) === '1'; } catch { return false; } });
    const [viewCue, setViewCue] = useState(true);
    const learnView = () => {
        setViewLearned(true);
        try { localStorage.setItem(VIEW_LEARNED_KEY, '1'); } catch { /* storage off: just for now */ }
    };
    // (It goes after a while, or once you touch the table: on a phone it's over your own seat.)
    useEffect(() => {
        const t = window.setTimeout(() => setViewCue(false), VIEW_CUE_MS);
        const canvas = canvasRef.current;
        const off = () => setViewCue(false);
        canvas?.addEventListener('pointerdown', off);
        return () => { window.clearTimeout(t); canvas?.removeEventListener('pointerdown', off); };
    }, []);
    const learnViewRef = useRef(learnView);
    useEffect(() => { learnViewRef.current = learnView; });
    /** The opening swing plays once, on the first table this page builds. */
    const swept = useRef(false);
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
    const [cursors, setCursors] = useState<ScreenCursor[]>([]);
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
            look: gameState.players.find(p => p.id === s.playerId)?.look,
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
        // Whoever's up walks round the table after their cursor while they choose (not in a big party's
        // crowd, nor at a table too big to share hovering: the others wouldn't see their cursor to follow).
        // Whoever just moved stops where they are and opens it there (or watches their steal play out),
        // then walks back to their seat; the next one up sets off once that's done.
        const lastMove = [...(gameState.events ?? [])].reverse().find(e => e.type === 'UNWRAPPED' || e.type === 'STOLEN' || e.type === 'SWAPPED' || e.type === 'PASSED_FINAL');
        const holdStill = revealing ? lastMove?.actorId ?? null : null;
        const choosing = gameState.status === 'PLAYING' || gameState.status === 'FINAL_STEAL';
        const walker = choosing && !revealing && hoverShared(gameState.players.length) ? gameState.activePlayerId ?? null : null;
        return { roomStyle: gameState.roomStyle, hw: layout.hw, hd: layout.hd, extentX: layout.extentX, extentZ: layout.extentZ, gifts, seats, selectedId, trash, walker, holdStill };
    }, [layout, gameState.roomStyle, gameState.gifts, gameState.players, gameState.activePlayerId, gameState.status, gameState.events, revealing, lookOf, selectedId, wideTable]);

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
        const { layout: l, opened: o, players } = latest.current;
        const next: Overlay = {
            seats: l.seats.map(seat => {
                // Where their figure is (they may have walked off round the table, or be off stealing).
                const s = { ...seat, ...scene.pawnAt(seat.playerId) };
                const look = figureLook(s.playerId, players.find(p => p.id === s.playerId)?.look);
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
                // A big table's are over their holder's head: wherever they've walked to.
                const holder = l.dense && seat ? { ...seat, ...scene.pawnAt(seat.playerId) } : null;
                const at = holder
                    ? scene.project(holder.x, FLOOR + 1.05 * holder.scale, holder.z)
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
        const list: ScreenCursor[] = [];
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
            if (!at.behind || pointing) list.push({ playerId, ...at, pointer: c.pointer, holding: c.holding, pointing });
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
        if (!swept.current) {
            swept.current = true;
            if (sweepWanted()) scene.sweep();
        }
        const raf = requestAnimationFrame(reproject);
        return () => cancelAnimationFrame(raf);
    }, [ready, model, size, reproject, restPoses, revealing]);

    // The gifts lit up by Open or Steal (under the table), outlined on the table.
    useEffect(() => {
        if (ready) sceneRef.current?.highlight(litKey ? litKey.split(',') : []);
    }, [ready, litKey, model]);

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
            if (giftId && !swap) scene.steal(giftId, from, to, flairFromEvents(gameState.events, giftId) ?? undefined); // runs over, grabs it, runs back (its look: stealFlair.ts)
            else {
                // Boomerang mode's way back: the two gifts swap places in arcs that cross, like boomerangs passing.
                const other = gameState.gifts.find(g => g.ownerId === from && old.get(g.id)?.ownerId === to)?.id;
                if (swap && giftId && other && flairFromEvents(gameState.events, giftId)?.arcs) scene.swapArcs(giftId, other);
                scene.emote(from, 'robbed');
                scene.emote(to, 'sneak');
                for (const id of others(to, from)) scene.emote(id, 'gasp', to);
            }
        }
    }, [ready, gameState.gifts, gameState.activePlayerId, gameState.events, layout]);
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
        // The look someone's figure is drawn with (their own picks over the automatic one).
        const f = window as unknown as { __figureOf?: (who: string | number) => unknown };
        f.__figureOf = who => scene.figureOf(id(who) ?? '');
        return () => { delete f.__figureOf; delete w.__emote; delete w.__lookOf; delete t.__tip; delete t.__tiltOf; delete st.__strain; delete c.__cursorAt; delete c.__pawnAt; };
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
                if (moved) learnViewRef.current();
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

    // Reactions (the 😀 button): a big emoji over the sender's head, and their figure acts it out.
    const [reactions, setReactions] = useState<Array<{ key: number; playerId: string; id: ReactionId }>>([]);
    const showReaction = useCallback((who: string, id: ReactionId) => {
        const key = Date.now() + Math.random();
        // (One at a time over each head: a new one replaces theirs.)
        setReactions(r => [...r.filter(x => x.playerId !== who).slice(-11), { key, playerId: who, id }]);
        window.setTimeout(() => setReactions(r => r.filter(x => x.key !== key)), REACTION_SHOW_MS);
        sceneRef.current?.emote(who, REACTION_EMOTE[id]);
    }, []);
    const reactionBucket = useRef({ tokens: REACTION_BURST, updatedAt: 0 });
    const sendReaction = (id: ReactionId) => {
        if (!playerId || !takeToken(reactionBucket.current, performance.now(), REACTION_BURST, REACTION_PER_SECOND)) return false;
        sendPresence({ kind: 'emote', pointer: coarse ? 'touch' : 'mouse', emote: id });
        showReaction(playerId, id);
        return true;
    };

    // Only the server's echo spends the button. Keep that separate from the four-second display.
    const turn = `${gameState.activePlayerId}:${gameState.turnStartedAt}`;
    const [sentPing, setSentPing] = useState<string>();
    const heldGift = opened.find(g => canPing(gameState, playerId, g));
    const sent = !!heldGift && (gameState.pingedGiftId === heldGift.id || sentPing === `${turn}:${heldGift.id}`);
    const sendPing = (pitch: PitchId) => {
        if (heldGift && !sent) sendPresence({ kind: 'ping', pointer: coarse ? 'touch' : 'mouse', giftId: heldGift.id, pitch });
    };
    const choosing = !!playerId && (gameState.vote ? gameState.vote.canVote : isMyTurn);
    const [pings, setPings] = useState<Array<{
        turn: string; giftId: string; text: string; color: string; announcement: string;
    }>>([]);
    const visiblePings = pings.filter(p => p.turn === turn);
    useEffect(() => onPresence(msg => {
        if (msg.kind !== 'ping') return;
        const gift = gameState.gifts.find(g => g.id === msg.giftId);
        const index = gameState.players.findIndex(p => p.id === msg.playerId);
        const line = PITCHES.find(p => p.id === msg.pitch)?.line;
        if (!gift || !canPing(gameState, msg.playerId, gift) || index < 0 || !line) return;
        const name = gameState.players[index].name;
        const ping = {
            turn, giftId: gift.id, color: playerColor(index), text: `${name}: ${line}`,
            announcement: `${name} is pinging ${displayGiftText(gift.description)}: ${line}`,
        };
        if (msg.playerId === playerId) setSentPing(`${turn}:${gift.id}`);
        setPings(list => [...list.slice(-2), ping]);
        window.setTimeout(() => setPings(list => list.filter(p => p !== ping)), PING_SHOW_MS);
        sceneRef.current?.emote(msg.playerId, 'pitch');
        if (choosing) sfx.giftPing();
    }), [onPresence, gameState, turn, playerId, choosing]);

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
        if (!scene || msg.playerId === playerId || msg.kind === 'rip' || msg.kind === 'ping') return;
        if (msg.kind === 'emote') {
            if (isReaction(msg.emote)) showReaction(msg.playerId, msg.emote);
            return;
        }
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
    }), [onPresence, playerId, projectCursors, ripple, showReaction]);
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
    // The tag lets taps through (pointer-events-none) but hides the gifts behind it, so it fades
    // while the pointer is over it, letting you see what you'd be picking.
    const seeThroughMine = (clientX?: number, clientY?: number) => {
        const el = mineRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const over = clientX !== undefined && clientY !== undefined && el.style.visibility !== 'hidden'
            && clientX > r.left - 8 && clientX < r.right + 8 && clientY > r.top - 8 && clientY < r.bottom + 8;
        if ((el.dataset.faded === 'true') === over) return;
        el.dataset.faded = over ? 'true' : 'false';
        el.style.opacity = over ? '0.15' : '';
    };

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
        if (!el) return;
        // AnimatePresence keeps the last banner mounted while the next one springs in.
        // Its eventual cleanup mustn't clear the new banner's box or stop observing it.
        feelObserver.current?.disconnect();
        // Layout offsets, not the bounding box: the banner springs in with a scale, which shouldn't count.
        const measure = () => setFeelBox({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
        measure();
        const observer = new ResizeObserver(measure);
        feelObserver.current = observer;
        observer.observe(el);
        return () => {
            if (feelObserver.current !== observer) return;
            observer.disconnect();
            feelObserver.current = null;
            setFeelBox(null);
        };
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
    // A side bubble grows from its tail toward the opposite edge. On a phone there can
    // be much less than 14rem left there, even when the name tag itself fits.
    const thoughtStyle = (() => {
        if (!thoughtAt) return;
        if (!thoughtBeside) {
            const half = Math.min(120, size.w / 2); // half of 14rem plus the gutter
            return { left: Math.max(half, Math.min(size.w - half, thoughtAt.x)), top: thoughtAt.y - 28 };
        }
        const left = thoughtPinned ? Math.max(8, Math.min(size.w - 8, thoughtAt.x)) : thoughtAt.x + (thoughtLeft ? -52 : 52);
        const top = thoughtPinned ? Math.max(40, Math.min(size.h - 24, thoughtAt.y)) : thoughtAt.y;
        const room = (thoughtLeft ? left : size.w - left) - 8;
        return { left, top, maxWidth: `min(14rem, ${room}px)` };
    })();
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
    const tags: TagTarget[] = [];
    for (const ping of visiblePings) {
        const at = giftSpot(ping.giftId, gameState.gifts.find(g => g.id === ping.giftId)?.ownerId);
        if (at) tags.push({ key: ping.giftId, at, text: ping.text, color: ping.color, kind: 'ping', allowArrow: choosing });
    }
    for (const c of cursors) {
        if (!c.pointing || c.holding) continue;
        const index = gameState.players.findIndex(p => p.id === c.playerId);
        if (index >= 0) tags.push({ key: c.playerId, at: c, color: playerColor(index), text: gameState.players[index].name, kind: 'point', allowArrow: true });
    }
    const ownerName = (g: Gift) => (g.ownerId === playerId ? "Your" : `${gameState.players.find(p => p.id === g.ownerId)?.name ?? "Someone"}'s`);

    return (
        <div ref={tableRef} data-testid="table-view" data-way-back={wayBack ? 'true' : undefined} className="relative space-y-3">
            <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="ping-announcement">
                {choosing && visiblePings.at(-1)?.announcement}
            </div>
            <BoomerangBanner show={!!boomerangLive} firstName={(() => {
                const last = gameState.reversePass?.order.at(-1);
                return last === playerId ? "You" : gameState.players.find(p => p.id === last)?.name ?? null;
            })()} />
            <div
                ref={boxRef}
                // Hover cards are for a mouse; on a phone, tapping a gift shows its details below the table.
                onPointerMove={e => {
                    seeThroughMine(e.clientX, e.clientY);
                    if (e.pointerType !== 'mouse') return;
                    dockZoom(e.currentTarget, e.clientX, e.clientY);
                    if (e.buttons) { if (hover) setHover(null); return; }
                    const r = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX - r.left, y = e.clientY - r.top;
                    cancelAnimationFrame(hoverFrame.current);
                    hoverFrame.current = requestAnimationFrame(() => {
                        const hit = sceneRef.current?.pick(x, y);
                        setHover(hit ? { ...hit, x, y } : null);
                    });
                }}
                onPointerLeave={e => { cancelAnimationFrame(hoverFrame.current); setHover(null); seeThroughMine(); dockZoom(e.currentTarget); }}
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
                            className={`absolute z-40 ${thoughtBeside ? `-translate-y-1/2 ${thoughtLeft ? "-translate-x-full" : ""}` : "-translate-x-1/2 -translate-y-full"} pointer-events-none w-max max-w-[min(14rem,calc(100%-16px))] [overflow-wrap:anywhere] rounded-2xl bg-paper px-3 py-1.5 text-sm font-semibold text-gray-800 shadow-lg ring-1 ring-black/5 italic`}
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
                    const ping = visiblePings.find(p => p.giftId === g.id);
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
                            // Like the Dock: the mouse swells the ones near it (dockZoom). Tabbing to one brings it up close too.
                            whileFocus={{ scale: 2, zIndex: 20 }}
                            transition={{ delay: 0.75, type: "spring", stiffness: 420, damping: 18 }}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 ${ping ? "ping-hop z-[11]" : ""} rounded-full bg-white flex items-center justify-center shadow-md ${layout.dense ? "w-9 h-9 sm:w-10 sm:h-10 text-lg p-0.5" : "w-10 h-10 sm:w-12 sm:h-12 text-xl sm:text-2xl p-1"} ${selectedId === g.id ? "ring-4 ring-amber-800" : litIds.includes(g.id) ? "gift-glow" : ""}`}
                            data-lit={litIds.includes(g.id) || undefined}
                            style={{ left: at.x, top: at.y }}
                        >
                            {ping && <span aria-hidden data-testid="ping-ring" className="pointer-events-none absolute -inset-2 rounded-full border-4"
                                style={{ borderColor: ping.color, boxShadow: `0 0 4px white, 0 0 16px 5px ${ping.color}` }} />}
                            {g.photo
                                ? <ProductPhoto photo={g.photo} alt="" className="w-full h-full rounded-full object-contain bg-white p-0.5"
                                    fallback={<span aria-hidden>{giftEmoji(g)}</span>} />
                                : <span aria-hidden>{giftEmoji(g)}</span>}
                            <StealRing outside left={g.stealsLeft} total={stealsPerGiftOf(gameState)} selected={selectedId === g.id} next={selectedId === g.id && isMyTurn && stealCheck(g).can} />
                            {locked && <LockBadge small={layout.dense} className={layout.dense ? "-top-1.5 -right-1.5" : "-top-2 -right-2"} aria-hidden />}
                        </motion.button>
                    );
                })}

                {/* Above intentional points but under cards and quick actions. Never focus a pinged gift. */}
                {!noGl && tags.length > 0 && <TableTags targets={tags} />}

                {/* What you can do with the gift you tapped, right beside it */}
                {selected && !noGl && (() => {
                    const at = selected.isUnwrapped ? giftSpot(selected.id, selected.ownerId) : undefined;
                    if (selected.isUnwrapped && (!at || !inView({ ...at, behind: false }, 0))) return null;
                    if (!selected.isUnwrapped && !ready) return null;
                    const actions: QuickAction[] = [];
                    if (selected.isUnwrapped) {
                        if (heldGift === selected && !sent) actions.push({ key: "ping", label: "Ping", icon: <Megaphone className="w-5 h-5" />, run: () => sendPing(PITCHES[0].id) });
                        const check = stealCheck(selected);
                        if (isMyTurn && check.can) actions.push({ key: "steal", label: wayBack ? "Steal" : isFinal ? "Swap" : "Steal", icon: <HandGrab className="w-5 h-5" />, primary: true, run: () => { onSteal(selected.id); setSelectedId(null); } });
                    } else {
                        if (canHandle) actions.push({ key: "shake", label: "Shake", icon: <Vibrate className="w-5 h-5" />, run: () => { onShake(selected.id); setSelectedId(null); } });
                        if (canOpenSelected) actions.push({ key: "unwrap", label: "Unwrap", icon: <GiftIcon className="w-5 h-5" />, primary: true, run: () => { onUnwrap(selected.id); setSelectedId(null); } });
                    }
                    if (!actions.length) return null;
                    // Opened gifts float as a round photo bubble: the ring goes around it, clear of it.
                    const gap = selected.isUnwrapped ? (layout.dense ? 22 : 26) : 0;
                    return <QuickActions key={selected.id} at={at} sceneRef={sceneRef} followId={selected.isUnwrapped ? undefined : selected.id} box={size} gap={gap} avoid={feelBox} actions={actions} />;
                })()}

                {/* Point for everyone: one button, its keyboard shortcut on it (a phone's is a long-press). Players only.
                    Its own colors: it sits on the table's floor in either theme. */}
                {/* Along the bottom: Point (players), then the view buttons (turn, zoom, back to the start).
                    On a phone the view buttons go to the right corner, clear of your own seat in the middle.
                    Their own colors: they sit on the table's floor in either theme. */}
                {ready && !noGl && (
                    <div className="absolute inset-x-2 bottom-2 z-30 flex items-end gap-2 pointer-events-none">
                        {playerId && inPlay && (
                        <button
                            type="button"
                            data-testid="point-button"
                            aria-pressed={pointMode}
                            aria-keyshortcuts={coarse ? undefined : "P"}
                            title={coarse ? "Or long-press the table" : "Or hold P"}
                            onClick={() => setPointMode(m => !m)}
                            className={`pointer-events-auto shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-full py-1 pl-2.5 ${coarse || pointMode ? "pr-3" : "pr-1.5"} text-sm font-bold shadow-md ring-1 ring-black/10 ${pointMode ? "motion-safe:animate-pulse" : ""}`}
                            style={pointMode ? { background: "#fbbf24", color: "#1f2937" } : { background: "rgba(255,253,247,0.92)", color: "#1f2937" }}
                        >
                            <span aria-hidden>👉</span>
                            {pointMode ? (coarse ? "Tap where to point" : "Click where to point") : "Point"}
                            {!coarse && !pointMode && (
                                <kbd data-testid="point-shortcut" className="ml-0.5 rounded border border-black/20 border-b-2 px-1 font-mono text-[10px] leading-4" style={{ background: "#fff", color: "#374151" }}>P</kbd>
                            )}
                        </button>
                        )}
                        {playerId && inPlay && gameState.turnOrder.includes(playerId) && (
                            <ReactionsButton onReact={sendReaction} onOpen={() => setViewCue(false)} />
                        )}
                        {/* (On a phone there's no room for them beside "Tap where to point", and the view doesn't turn while pointing.) */}
                        {!(pointMode && !wideTable) && (
                            <ViewButtons
                                scene={sceneRef}
                                moved={viewMoved}
                                cue={!viewLearned && viewCue}
                                touch={coarse}
                            />
                        )}
                    </div>
                )}
                {/* Reactions: a big emoji popping up over the sender's name tag. */}
                <AnimatePresence>
                    {reactions.map(r => {
                        const at = seatPos.get(r.playerId);
                        // (Shown wherever their name tag is: a far seat's is pulled down into view, so this is too.)
                        if (!at || at.behind || !inView(at, 60)) return null;
                        const emoji = REACTIONS.find(x => x.id === r.id)?.emoji;
                        return (
                            <motion.div
                                key={r.key}
                                data-testid="reaction-bubble"
                                data-player-id={r.playerId}
                                data-reaction={r.id}
                                aria-hidden
                                initial={{ opacity: 0, scale: 0.3, y: 10 }}
                                animate={{ opacity: 1, scale: [0.3, 1.35, 1], y: -12 }}
                                exit={{ opacity: 0, y: -40, scale: 0.8 }}
                                transition={{ duration: 0.45, ease: "easeOut" }}
                                className="absolute z-40 -translate-x-1/2 -translate-y-full pointer-events-none select-none text-4xl sm:text-5xl drop-shadow-[0_2px_3px_rgba(0,0,0,0.35)]"
                                style={{ left: clampX(at.x), top: Math.max(44, at.y - 14) }}
                            >
                                {emoji}
                            </motion.div>
                        );
                    })}
                </AnimatePresence>
                {/* Other players' pointers. The picker's is the one to follow: full size, with their name.
                    Everyone else's (people click about while they wait) is a small faint dot. */}
                {cursors.map(c => {
                    const idx = gameState.players.findIndex(p => p.id === c.playerId);
                    const name = gameState.players[idx]?.name ?? "";
                    const color = playerColor(idx);
                    // Layer: pointers and taps (z-24..26) sit over the table, the figures and their name tags, but
                    // under every card and window on it (the shake card, the Boomerang! window, quick actions: z-30+),
                    // so another player's pointer never covers what those say.
                    // Pointing on purpose (hold P, long-press): big, pulsing, named, whoever's turn it is.
                    const faint = c.playerId !== gameState.activePlayerId && !c.pointing;
                    if (c.pointing && !inView(c, 0)) return null;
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
                            className="absolute pointer-events-none z-[26]"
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
                            className={`absolute pointer-events-none ${faint ? "z-[24] opacity-45" : "z-[25]"}`}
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
                                className={`absolute rounded-full pointer-events-none ${faint ? "z-[24] w-6 h-6 -ml-3 -mt-3 border-2" : "z-[25] w-10 h-10 -ml-5 -mt-5 border-4"}`}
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
                        className="absolute z-10 -translate-x-1/2 -translate-y-full flex flex-col items-center pointer-events-none animate-bounce transition-opacity duration-150"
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
                            const lit = litIds.includes(g.id);
                            return (
                                <span key={g.id} className="contents">
                                {lit && placed && <span aria-hidden data-testid="gift-glow" data-gift-id={g.id} className="gift-glow-ring" style={{ left: Math.round(at.x), top: Math.round(at.y) }} />}
                                <button
                                    data-lit={lit || undefined}
                                    type="button"
                                    data-testid="table-wrapped-gift"
                                    data-gift-id={g.id}
                                    data-shape={knownShape(g.wrap?.shape)}
                                    data-screen={at ? `${Math.round(at.x)},${Math.round(at.y)}` : undefined}
                                    data-bow={at ? `${Math.round(at.bowX)},${Math.round(at.bowY)}` : undefined}
                                    aria-label={`Wrapped gift${g.wrap ? `: ${sizeLabel(g.wrap.size).toLowerCase()}, ${shapeWord(g.wrap.shape)}` : ""}`}
                                    aria-pressed={selectedId === g.id}
                                    onClick={() => select(g.id)}
                                    className={noGl ? `rounded-xl border-2 bg-paper px-3 py-2 text-base font-bold ${selectedId === g.id ? "border-amber-800" : lit ? "border-festive-gold gift-glow" : "border-gray-200"}` : placed ? "kbd-gift" : "sr-only"}
                                    style={placed ? { left: Math.round(at.x), top: Math.round(at.y) } : undefined}
                                >
                                    {noGl
                                        ? <><span aria-hidden>🎁 </span>{g.wrap ? `${sizeLabel(g.wrap.size)} · ${shapeLabel(g.wrap.shape)}` : "Wrapped"}</>
                                        : placed && <span className="kbd-gift-label">{g.wrap ? `${sizeLabel(g.wrap.size)} ${shapeLabel(g.wrap.shape)}` : "Wrapped"}</span>}
                                </button>
                                </span>
                            );
                        })}
                    </div>
                )}

                {/* The flat view (no WebGL): opened gifts as a list too, so they can be seen, tapped and stolen. */}
                {noGl && opened.length > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1/2 overflow-y-auto border-t border-black/10 p-3 flex flex-wrap content-start gap-2" role="group" aria-label="Opened gifts">
                        {opened.map(g => {
                            const locked = g.stealsLeft <= 0;
                            const ping = visiblePings.find(p => p.giftId === g.id);
                            const label = `${ownerName(g)} gift: ${displayGiftText(g.description)}, ${locked ? "locked" : `${g.stealsLeft} ${g.stealsLeft === 1 ? "steal" : "steals"} left`}`;
                            return (
                                <button
                                    key={`${g.id}:${g.ownerId}`}
                                    type="button"
                                    data-testid="table-opened-gift"
                                    data-gift-id={g.id}
                                    aria-pressed={selectedId === g.id}
                                    onClick={() => select(g.id)}
                                    data-lit={litIds.includes(g.id) || undefined}
                                    className={`rounded-xl border-2 bg-paper px-3 py-2 text-left text-sm font-bold ${selectedId === g.id ? "border-amber-800" : litIds.includes(g.id) ? "border-festive-gold gift-glow" : "border-gray-200"}`}
                                >
                                    <span aria-hidden>{giftEmoji(g)} </span>{label}
                                    {ping && <span className="block rounded-lg border-2 p-1" style={{ borderColor: ping.color }}>{ping.text}</span>}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* At the bottom, in the middle: Point is at the left. On a big screen the latest moves are at
                    the bottom right and their long lines reach past the middle, so there it sits on top of them. */}
                {wrapped.length === 0 && !(wideTable && !noGl) && (
                    <p role="status" className={`absolute left-1/2 ${noGl ? "top-3" : "bottom-14"} z-30 -translate-x-1/2 rounded-full bg-paper/95 px-3 py-1 text-sm font-bold text-gray-800 shadow`}>The pile is empty.</p>
                )}
                {/* Inside the table's box, so "bottom" is the canvas's bottom (table-view also holds the hint and action bar under it). */}
                {/* Along the bottom, under the name tags, and never as far as the view buttons at the bottom left
                    (Point, React, turn, zoom, Reset view: about 32rem): long lines are cut short instead. */}
                {wideTable && (
                    <div data-table-feed className="absolute right-3 bottom-3 z-30 flex max-w-[min(60%,calc(100%-32rem))] flex-col items-end gap-2 pointer-events-none">
                        {wrapped.length === 0 && !noGl && (
                            <p role="status" className="rounded-full bg-paper/95 px-3 py-1 text-sm font-bold text-gray-800 shadow">The pile is empty.</p>
                        )}
                        <GameFeed gameState={gameState} playerId={playerId} className="!mt-0 sm:!max-w-full" />
                    </div>
                )}
            </div>

            {heldGift && <GiftPing key={turn} gift={heldGift} sent={sent} send={sendPing} />}
            {/* The last few moves. From sm up: top right, straight on the table (Reset view is top left, out of
                its way). On a phone that corner is where the far seats' name tags are, so they go just under it.
                z-30: under the table's own z-40 layers (a bot's thought, quick actions), as when it was inside. */}
            {/* Bottom right, on a big screen: along the top are the far seats (their figures, name tags and thoughts). */}
            {!wideTable && <GameFeed gameState={gameState} playerId={playerId} />}
            <p className="sr-only">Tab to a gift and press Enter to choose it. Then use Unwrap, Shake, or Steal.</p>
            {/* What you can do with the gift you tapped */}
            <div ref={actionsRef} className="min-h-[3.25rem]" aria-live="polite">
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
                                            disabled={!canOpenSelected}
                                            onClick={() => { onUnwrap(selected.id); setSelectedId(null); }}
                                            className="btn-primary !py-2 !px-4 text-base disabled:opacity-50"
                                        >
                                            {isMyTurn && !isFinal && !openable.includes(selected) ? "You brought it" : isMyTurn && !isFinal ? "Unwrap" : wayBack ? "All open" : isFinal ? "Final turn" : iPlay ? "Not your turn" : "Players only"}
                                        </button>
                                    </div>
                                </>
                            )}
                        </motion.div>
                    ) : (
                        isMyTurn && iPlay && !actionsDisabled ? (
                            <TurnChoices
                                key="choices"
                                isFinal={isFinal}
                                wayBack={wayBack}
                                picking={picking}
                                canOpen={canOpen}
                                stealable={stealable.length}
                                anyOpened={opened.some(g => g.ownerId !== playerId)}
                                pileEmpty={wrapped.length === 0}
                                onlyOwnLeft={onlyOwnLeft && !canOpen}
                                dense={layout.dense}
                                outOfView={noGl ? 0 : stealable.filter(g => { const at = giftSpot(g.id, g.ownerId); return !(at && inView(at, 0)); }).length}
                                onPick={setPick}
                                onKeep={onKeep}
                                note={turnNote}
                            />
                        ) : (
                            // (On a phone, clear of the Activity button in the corner, which would cover its end.)
                            <motion.p key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center text-sm text-gray-600 py-3 pr-36 sm:pr-0">
                                {isMyTurn
                                    ? wayBack ? "Your move on the way back: tap someone's gift to steal it (they get yours), or keep yours."
                                    : isFinal ? "Your final choice: tap someone's gift to swap, or keep yours." : "Your turn: tap a gift in the pile to unwrap it, or someone's gift to steal it."
                                    : iJustHost ? "You're hosting: tap any gift for a closer look." : playerId ? "Not your turn: tap any gift for a closer look." : "You're watching: tap any gift for a closer look."}
                            </motion.p>
                        )
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
};

/**
 * On your turn, before you've chosen a gift: what you can do, as two big buttons in the middle (Open
 * a gift, Steal a gift; at the final turn, Swap). Pressing one lights up the gifts you can do it to on
 * the table and says to tap one. Tapping a gift on the table works as ever, without them.
 */
function TurnChoices({ isFinal, wayBack, picking, canOpen, stealable, anyOpened, pileEmpty, onlyOwnLeft, dense, outOfView, onPick, onKeep, note }: {
    isFinal: boolean; wayBack: boolean; picking: 'open' | 'steal' | null; canOpen: boolean; stealable: number; anyOpened: boolean; pileEmpty: boolean;
    /** "Never your own": the only gift left in the pile is the one you brought, so you steal. */
    onlyOwnLeft: boolean;
    /** A big table: opened gifts aren't on it, each is a little picture by whoever holds it. */
    dense: boolean;
    /** How many of the gifts you could steal are out of view right now (turn the table to see them). */
    outOfView: number;
    onPick: (p: 'open' | 'steal' | null) => void;
    /** The last word, or a move on the way back: keep the gift you have (ends your move). */
    onKeep?: () => void;
    /** Says what your move is (robbed, the way back, the final word), above the buttons. */
    note?: string | null;
}) {
    const stealWhy = !anyOpened ? "Nothing's been opened yet" : "Nothing you can steal right now";
    // Where an opened gift is: in front of its holder, or (a big table) a little picture by them.
    const opened = dense ? "picture by a player" : "gift";
    const turnFor = outOfView === 0 ? "" : outOfView === stealable ? " Turn the table to see them." : " Turn the table to see the rest.";
    if (picking) return (
        <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            data-testid="turn-invite"
            data-picking={picking}
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl border-2 border-festive-gold bg-festive-gold/10 px-3 py-2 text-center"
        >
            <p className="text-sm sm:text-base font-bold text-gray-900">
                <motion.span aria-hidden className="inline-block mr-1" animate={{ y: [0, -4, 0] }} transition={{ duration: 1.2, repeat: Infinity }}>👆</motion.span>
                {picking === 'open'
                    ? "Tap a glowing gift in the pile, then Unwrap."
                    : isFinal
                        ? `Tap a glowing ${opened} to ${wayBack ? "steal it (they get yours)" : "swap yours for it"}.${turnFor}`
                        : `Tap a glowing ${opened} to steal it. ${stealable === 1 ? "1 can" : `${stealable} can`} be stolen.${turnFor}`}
            </p>
            <button type="button" data-testid="turn-invite-back" onClick={() => onPick(null)} className="py-2 -my-2 text-sm font-bold text-gray-700 underline underline-offset-2 hover:text-festive-red">
                Back
            </button>
        </motion.div>
    );
    const big = "inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-base sm:text-lg font-extrabold shadow-md disabled:opacity-50 disabled:shadow-none";
    return (
        <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            data-testid="turn-choices"
            className="flex flex-col items-center gap-1.5 py-1"
        >
            <p className="text-sm font-bold text-gray-700">{wayBack ? "Your move on the way back:" : isFinal ? "Your final choice:" : "Your move. Pick one:"}</p>
            {note && <p role="status" data-testid="turn-note" className="max-w-2xl text-center text-sm font-semibold text-festive-red-dark">{note}</p>}
            <div className="flex flex-wrap justify-center gap-3">
                {!isFinal && (
                    <button type="button" data-testid="choose-open" disabled={!canOpen} onClick={() => onPick('open')} className={`${big} btn-primary !rounded-2xl`}>
                        <GiftIcon className="w-5 h-5" aria-hidden /> Open a gift
                    </button>
                )}
                <button type="button" data-testid="choose-steal" disabled={!stealable} onClick={() => onPick('steal')} className={`${big} ${isFinal ? "btn-primary" : "btn-secondary"} !rounded-2xl`}>
                    <HandGrab className="w-5 h-5" aria-hidden /> {wayBack ? "Steal a gift" : isFinal ? "Swap with someone" : "Steal a gift"}
                </button>
                {isFinal && onKeep && (
                    <button type="button" data-testid="choose-keep" onClick={onKeep} className={`${big} bg-festive-green text-white hover:bg-festive-green/90`}>
                        <Check className="w-5 h-5" aria-hidden /> Keep My Gift
                    </button>
                )}
            </div>
            {!(note && isFinal && stealable) && <p className="text-sm text-gray-600" data-testid="turn-choices-note">
                {!stealable && !isFinal ? `${stealWhy}, so open one.` : pileEmpty && !isFinal ? "The pile is empty: steal one." : onlyOwnLeft && !isFinal ? "The only gift left in the pile is the one you brought: steal one." : isFinal ? (stealable ? (wayBack ? "A steal gives them your gift." : "A swap gives them your gift.") : wayBack ? "Nothing you can steal: keep the gift you have." : "Nothing to swap for: keep the gift you have.") : dense ? "Or tap a gift in the pile, or the little picture by a player." : "Or tap a gift: one in the pile, or one in front of a player."}
            </p>}
        </motion.div>
    );
}

/**
 * Boomerang mode's way back: a steal hands over your own gift, so its button says which:
 * "Steal (they get your Chia Pet)". A long name is cut short.
 */
function wayBackStealLabel(gameState: GameState, playerId: string | null): string {
    const mine = gameState.gifts.find(g => g.ownerId === playerId && g.isUnwrapped);
    if (!mine) return "Steal";
    const name = displayGiftText(mine.description);
    return `Steal (they get your ${name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name})`;
}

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
                {check.can ? (wayBack ? wayBackStealLabel(gameState, playerId) : isFinal ? "Swap" : "Steal") : check.why}
            </button>
        </>
    );
}

/** How each reaction is acted out by the sender's figure (see table3d/emotes.ts). */
const REACTION_EMOTE: Record<ReactionId, EmoteKind> = { cry: 'sob', mad: 'fume', laugh: 'laugh', shock: 'gasp', love: 'cheer', clap: 'clap' };
/** How long a reaction's emoji stays over the sender's head (ms). */
const REACTION_SHOW_MS = 2_600;

/**
 * The 😀 button by Point: opens a row of reactions to send to the table (😭 😡 😂 😱 😍 👏). Players
 * with a seat only; everyone at the table, watchers too, sees them. Escape or picking one closes it.
 */
function ReactionsButton({ onReact, onOpen }: { onReact: (id: ReactionId) => boolean; onOpen: () => void }) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const boxRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (!open) return;
        // (Escape here closes only this menu, not a chosen gift behind it.)
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setOpen(false); buttonRef.current?.focus(); } };
        const onDown = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('keydown', onKey, { capture: true });
        document.addEventListener('pointerdown', onDown);
        return () => { document.removeEventListener('keydown', onKey, { capture: true }); document.removeEventListener('pointerdown', onDown); };
    }, [open]);
    const style = { background: "rgba(255,253,247,0.92)", color: "#1f2937" };
    return (
        <div ref={boxRef} className="relative pointer-events-auto">
            <button
                ref={buttonRef}
                type="button"
                data-testid="reactions-button"
                aria-expanded={open}
                aria-label="React"
                title="React"
                onClick={() => { if (!open) onOpen(); setOpen(o => !o); }}
                className="inline-flex h-8 items-center gap-1 rounded-full pl-2 pr-2.5 text-sm font-bold shadow-md ring-1 ring-black/10 hover:brightness-95"
                style={open ? { background: "#fbbf24", color: "#1f2937" } : style}
            >
                <Smile className="w-4 h-4" aria-hidden /><span className="hidden sm:inline">React</span>
            </button>
            <AnimatePresence>
                {open && (
                    <motion.div
                        key="menu"
                        role="group"
                        aria-label="Send a reaction"
                        data-testid="reactions-menu"
                        initial={{ opacity: 0, y: 6, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4 }}
                        className="absolute z-10 bottom-full left-0 mb-2 flex gap-1 rounded-2xl p-1.5 shadow-lg ring-1 ring-black/10"
                        style={{ background: "#fffdf7" }}
                    >
                        {REACTIONS.map(r => (
                            <button
                                key={r.id}
                                type="button"
                                data-testid={`reaction-${r.id}`}
                                aria-label={r.label}
                                title={r.label}
                                disabled={busy}
                                onClick={() => {
                                    if (!onReact(r.id)) { setBusy(true); window.setTimeout(() => setBusy(false), 1500); return; }
                                    setOpen(false);
                                    buttonRef.current?.focus();
                                }}
                                className="h-10 w-10 rounded-xl text-2xl leading-none hover:bg-black/5 active:scale-90 transition-transform disabled:opacity-40"
                            >
                                <span aria-hidden>{r.emoji}</span>
                            </button>
                        ))}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

/** Set once you've turned the view yourself (by hand or with the buttons): the cue that says you can stops showing. */
const VIEW_LEARNED_KEY = 'white_elephant_view_learned';
/** How long the cue stays up on a table, at most (ms). */
const VIEW_CUE_MS = 14_000;
/** How far a press of a turn button turns the view (radians, ~30°), and how much a zoom press zooms. */
const VIEW_TURN = Math.PI / 6;
const VIEW_ZOOM = 0.8;

/**
 * Whether the table opens with its swing round. Not under automation (end-to-end tests click gifts
 * where they are on screen, and they'd be moving), unless a test asks for it (localStorage, SWEEP_TEST_KEY).
 */
const SWEEP_TEST_KEY = 'white_elephant_test_sweep';
function sweepWanted() {
    if (typeof navigator === 'undefined') return false;
    if (!navigator.webdriver) return true;
    try { return localStorage.getItem(SWEEP_TEST_KEY) === '1'; } catch { return false; }
}

/** Turn and zoom the table's view, and put it back. A cue over them says the table itself turns too. (No zoom buttons on a phone: no room, and pinching zooms.) */
function ViewButtons({ scene, moved, cue, touch }: {
    scene: React.RefObject<TableScene | null>; moved: boolean; cue: boolean; touch: boolean;
}) {
    const btn = "pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full shadow-md ring-1 ring-black/10 hover:brightness-95 active:scale-95 transition-transform";
    const style = { background: "rgba(255,253,247,0.92)", color: "#1f2937" };
    return (
        <div data-testid="view-buttons" role="group" aria-label="Look around the table" className="relative ml-auto sm:ml-0 flex items-center gap-1.5">
            <AnimatePresence>
                {cue && (
                    <motion.div
                        key="cue"
                        data-testid="view-cue"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 4 }}
                        className="absolute bottom-full right-0 sm:right-auto sm:left-0 mb-2 w-max max-w-[13rem] sm:max-w-[15rem] pointer-events-none rounded-xl px-3 py-2 text-sm font-bold shadow-lg ring-1 ring-black/10"
                        style={{ background: "#1f2937", color: "#fffdf7" }}
                    >
                        <span className="flex items-center gap-2">
                            <motion.span
                                aria-hidden
                                className="inline-block text-lg"
                                animate={{ x: [-6, 6, -6] }}
                                transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                            >👆</motion.span>
                            <span>{touch ? "It's 3D! Drag to turn, pinch to zoom." : "It's 3D! Drag the table to turn it, scroll to zoom."}</span>
                        </span>
                        <span aria-hidden className="absolute -bottom-1 right-5 sm:right-auto sm:left-5 h-2 w-2 rotate-45" style={{ background: "#1f2937" }} />
                    </motion.div>
                )}
            </AnimatePresence>
            <button type="button" data-testid="view-turn-left" aria-label="Turn the table left" title="Turn the table left" className={btn} style={style} onClick={() => scene.current?.orbitBy(VIEW_TURN)}>
                <RotateCcw className="w-4 h-4" aria-hidden />
            </button>
            <button type="button" data-testid="view-turn-right" aria-label="Turn the table right" title="Turn the table right" className={btn} style={style} onClick={() => scene.current?.orbitBy(-VIEW_TURN)}>
                <RotateCw className="w-4 h-4" aria-hidden />
            </button>
            <button type="button" data-testid="view-zoom-in" aria-label="Zoom in" title="Zoom in" className={`${btn.replace("inline-flex ", "")} hidden sm:inline-flex`} style={style} onClick={() => scene.current?.orbitBy(0, VIEW_ZOOM)}>
                <ZoomIn className="w-4 h-4" aria-hidden />
            </button>
            <button type="button" data-testid="view-zoom-out" aria-label="Zoom out" title="Zoom out" className={`${btn.replace("inline-flex ", "")} hidden sm:inline-flex`} style={style} onClick={() => scene.current?.orbitBy(0, 1 / VIEW_ZOOM)}>
                <ZoomOut className="w-4 h-4" aria-hidden />
            </button>
            {moved && (
                <button type="button" data-testid="reset-view" aria-label="Reset view" title="Reset view" onClick={() => scene.current?.resetView()} className="pointer-events-auto inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 sm:px-3 text-sm font-bold shadow-md ring-1 ring-black/10 hover:brightness-95" style={style}>
                    <LocateFixed className="w-4 h-4 sm:hidden" aria-hidden /><span className="hidden sm:inline">Reset view</span>
                </button>
            )}
        </div>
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
