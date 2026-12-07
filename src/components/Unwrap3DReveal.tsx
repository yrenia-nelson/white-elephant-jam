import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { UnwrapReveal } from './UnwrapReveal';
import { FuseSpark, Sting, type StingCue } from './Microgame';
import { SIZE_SCALE } from './giftLook';
import { unwrapLook } from './unwrap3d/look';
import type { ScreenPoint, Unwrap3DScene } from './unwrap3d/scene';
import { guessQuality, type ClothQuality } from './unwrap3d/recipe';
import { seedOf, unwrapSceneNow } from './unwrap3d/prepare';
import { FLIP, LID, OPEN, PAPER, UNTIE } from './unwrap3d/timeline';
import { RIP, ripAuto, ripBowMs, ripCountdown, ripBowOff, ripBowStep, ripDump, ripFollowStart, ripLidMs, ripLidOff, ripLidStep, ripLidTouch, ripFollowSync, ripHeard, ripLiveStep, ripRevealMs, ripStart, ripStep, ripTear } from './unwrap3d/rip';
import { RIP_BURST, RIP_PER_SECOND, RIP_SEND_MS, takeToken, type RipShare } from '../../shared/protocol';
import { BOXY_SHAPES } from '../../shared/wrapDims';

/** Torn live (the others: a bag, a sack or an envelope, have no paper to tear). */
const LIVE_SHAPES = new Set<WrapShape>(['tube', 'round', 'lumpy', 'poster', ...BOXY_SHAPES]);
import { knownShape, type WrapShape } from '../../shared/wrap';
import { unwrapSoundGift, unwrapSoundPlan } from '../audio/unwrapSounds';
import * as sfx from '../audio/sfx';

type Props = Parameters<typeof UnwrapReveal>[0] & {
    /** Where the gift starts, on screen (on the table): it flies in from there. Default: low in the middle. */
    from?: ScreenPoint;
    /** How the paper comes off: peeled in flaps (default) or shattered into triangles. */
    tear?: 'peel' | 'shatter' | 'cloth';
    /** Which way it comes apart; by default each gift has its own (from its ID), the same for everyone. */
    tearSeed?: number;
    /** Coarser paper for slow devices; by default, guessed from the device. */
    quality?: ClothQuality;
    /** Testing: the worker answers this much later, like a slow device. */
    workerDelayMs?: number;
    /**
     * Yours to rip open (you're the one opening it): it holds at the paper beat and the paper comes off
     * as you tear at it, with a button to have it done for you (unwrap3d/rip.ts). Only in 3D, only for
     * wrappings that tear (not a bag tipped out, say), never with reduced motion.
     */
    rip?: boolean;
    /** Ripping it yourself: share how it's going (over presence), for everyone else's reveal to follow. */
    onRipShare?: (r: RipShare) => void;
    /**
     * Someone else opening it, who may rip it open themselves: what they share, as it comes. This reveal
     * holds at the paper and follows theirs (unwrap3d/rip.ts: RipFollow).
     */
    ripFeed?: (listener: (r: RipShare) => void) => () => void;
};



/**
 * The unwrap in 3D. The 2D reveal still runs the show (the dimmed table, the banner, the
 * sound, what's inside, Skip); this leaves out its flat box art and draws the gift in 3D over it,
 * where the art would be. Reduced motion, the 3D scene not downloaded yet, or no WebGL: the 2D reveal as is.
 */
export function Unwrap3DReveal({ from, tear = 'cloth', tearSeed, quality, workerDelayMs, rip = false, onRipShare, ripFeed, ...props }: Props) {
    const reduced = !!useReducedMotion();
    const [failed, setFailed] = useState(false);
    // Decided once, as it starts: 3D only if the scene has already downloaded (never swapped mid-reveal).
    const [sceneMod] = useState(unwrapSceneNow);
    const hostRef = useRef<HTMLDivElement | null>(null);
    const use3D = !!sceneMod && !reduced && !failed;
    const { gift, look, speed = 1, startAtMs = 0, sound = true } = props;
    // Ripping it yourself: decided once, as it starts (only for paper that tears).
    const [tearCues] = useState(() => unwrapSoundPlan(unwrapSoundGift(gift.wrap, look.sack.closure)).filter(c => c.at * 1000 >= PAPER && c.at * 1000 < LID));
    // A gift bag or paper sack has no paper: you tip it out yourself instead.
    const [dump] = useState(() => { const sh = knownShape(gift.wrap?.shape); return sh === 'bag' || sh === 'sack'; });
    // An IOU card's envelope has no paper either: its seal, then its flap, by hand.
    const [noPaper] = useState(() => knownShape(gift.wrap?.shape) === 'card');
    const [ripping] = useState(() => (rip || !!ripFeed) && use3D && (dump || noPaper || tearCues.some(c => c.cue === 'tear')));
    // Its lifting sound, as you start to turn it over (the rest, what spills out, comes once it's over).
    const [liftCues] = useState(() => dump ? unwrapSoundPlan(unwrapSoundGift(gift.wrap, look.sack.closure)).filter(c => c.cue === 'lift').map(c => ({ ...c, at: 0 })) : []);
    // Watching someone else rip it: held and following, with no way to tear at it yourself.
    const following = ripping && !rip;
    const followRef = useRef(ripFollowStart());
    const [heard, setHeard] = useState(false);
    const shareRef = useRef(onRipShare);
    useEffect(() => { shareRef.current = onRipShare; });
    // Listened to from the start, once (the feed is the same for the whole reveal: its gift and opener).
    const [feed] = useState(() => ripFeed);
    useEffect(() => {
        if (!following || !feed) return;
        return feed(r => { ripHeard(followRef.current, r, performance.now()); setHeard(true); });
    }, [following, feed]);
    // Paper (a box's, or round a tube, hatbox, lump or poster tube) is torn live, where you pull at it
    // (liveCloth.ts); without workers, it's a scrub of the reveal. Decided once, as it starts.
    const [live] = useState(() => ripping && tear === 'cloth' && LIVE_SHAPES.has(knownShape(gift.wrap?.shape)) && typeof Worker !== 'undefined');
    const [mountedAt] = useState(() => performance.now());
    // The bow first (pulled off by hand: a sack's closure, an envelope's seal), then the paper. A gift bag has none.
    const [bowFirst] = useState(() => ripping && knownShape(gift.wrap?.shape) !== 'bag');
    // And the lid last, pulled off by hand (a bag or sack has none: it's tipped out).
    const [lidLast] = useState(() => ripping && !dump);
    const bowLine = (() => {
        const sh = knownShape(gift.wrap?.shape);
        const closure = look.sack.closure;
        return sh === 'card' ? 'Peel the seal off!'
            : sh === 'sack' ? (closure === 'tape' ? 'Peel the tape off!' : closure === 'clip' ? 'Take the clip off!' : 'Pull the staple out!')
            : 'Pull the bow off!';
    })();
    const lidLine = (() => {
        const sh = knownShape(gift.wrap?.shape);
        return sh === 'tube' || sh === 'poster' ? 'Pop the cap off!' : sh === 'lumpy' ? 'Open it up!' : sh === 'card' ? 'Open the flap!' : 'Pull the lid off!';
    })();
    const ripRef = useRef(ripStart(live, bowFirst, dump, lidLast));
    /** Tipping it out: which way you're turning it. */
    const sideRef = useRef<1 | -1>(1);
    const sceneRef = useRef<Unwrap3DScene | null>(null);
    /** "Open it for me": it fills up as the time you've got runs out (set each frame, not rendered). */
    const autoRef = useRef<HTMLButtonElement | null>(null);
    /** "Got it!" when you've done it yourself (not when it was done for you). */
    const [sting, setSting] = useState<StingCue | null>(null);
    const [ripPhase, setRipPhase] = useState<'before' | 'bow' | 'holding' | 'lid' | 'done'>('before');
    const [ripDoneAt, setRipDoneAt] = useState<number | null>(null);
    const [lidOffAt, setLidOffAt] = useState<number | null>(null);
    const [bowOffAt, setBowOffAt] = useState<number | null>(null);
    // No 3D after all: the rest goes on as if it hadn't been held. Whatever was already done by hand
    // keeps its time; a lid still on (the paper off already) comes off as if it hadn't been held either,
    // or the reveal would wait for it for good, with no Skip.
    useEffect(() => {
        if (!ripping || !failed) return;
        if (ripDoneAt !== null && !(lidLast && lidOffAt === null)) return;
        queueMicrotask(() => {
            const paperOff = ripDoneAt ?? mountedAt + (LID - startAtMs * speed) / speed; // (a bag's: as if over at the lid's beat)
            setBowOffAt(at => at ?? mountedAt + (UNTIE - startAtMs * speed) / speed);
            setRipDoneAt(at => at ?? paperOff);
            setLidOffAt(at => at ?? paperOff + (OPEN - LID) / speed);
            setRipPhase('done');
        });
    }, [ripping, failed, ripDoneAt, lidLast, lidOffAt, mountedAt, startAtMs, speed]);

    useEffect(() => {
        const host = hostRef.current;
        if (!use3D || !host || !sceneMod) return;
        let scene: ReturnType<typeof sceneMod.createUnwrap3D>;
        try {
            scene = sceneMod.createUnwrap3D({
                ...unwrapLook(gift, look),
                size: SIZE_SCALE[gift.wrap?.size ?? 'shoebox'],
                tear,
                seed: tearSeed ?? seedOf(gift.id),
                quality: quality ?? guessQuality(),
                workerDelayMs,
                live,
            });
            sceneRef.current = scene;
        } catch (e) {
            // No WebGL here: the 2D reveal will do.
            console.warn('3D unwrap unavailable, using the 2D reveal', e);
            queueMicrotask(() => setFailed(true));
            return;
        }
        // The canvas every unwrap shares: on the page while this one plays.
        const canvas = scene.canvas;
        host.appendChild(canvas);
        // Its WebGL context lost while this one plays (a GPU reset, the browser short of room): nothing
        // more would be drawn, so the 2D reveal takes over (the next unwrap gets a fresh renderer).
        const lost = () => { console.warn('3D unwrap lost its WebGL context, using the 2D reveal'); setFailed(true); };
        canvas.addEventListener('webglcontextlost', lost);
        const fit = () => scene.resize(window.innerWidth, window.innerHeight);
        fit();
        window.addEventListener('resize', fit);
        const start = from ?? { x: window.innerWidth / 2, y: window.innerHeight * 0.85 };
        const t0 = performance.now();
        let raf = 0;
        let last = t0;
        let sounded = false, tornSeen = 0, bowNoted = false, lifted = false, lidNoted = false;
        const st = ripRef.current;
        const f = followRef.current;
        // Sharing your rip: once as you get to the paper, as it goes (a few times a second, or once a
        // second if nothing's changed), and once it's all off. Never more than the server would pass on.
        const bucket = { tokens: RIP_BURST, updatedAt: t0 };
        let sentHold = false, sentDone = false, sentOpen = false, sentBowOff = false, sharedAt = 0, sharedKey = '';
        const share = (now: number) => {
            const send = shareRef.current;
            if (!send || following || sentOpen) return;
            const out = (r: RipShare) => takeToken(bucket, now, RIP_BURST, RIP_PER_SECOND) && (send(r), true);
            // At the bow: how far it's pulled (as for the paper, a few times a second or once a second).
            if (st.bowHeldAt !== null && st.bowOffAt === null) {
                if (now - sharedAt < RIP_SEND_MS) return;
                const to = scene.bow.pulled();
                const key = JSON.stringify(['bow', to]);
                if (key === sharedKey && now - sharedAt < 1000) return;
                if (out(to ? { s: 'bow', pr: 0, to } : { s: 'bow', pr: 0 })) { sharedKey = key; sharedAt = now; }
                return;
            }
            // Off: say so at once (anything past the bow), so theirs goes on now, not at the paper.
            if (st.bowOffAt !== null && !sentBowOff && st.heldAt === null) { sentBowOff = out({ s: 'tear', pr: 0 }); return; }
            // The paper's off: then the lid, pulled at (as the bow), and off.
            if (sentDone) {
                if (!st.lid) { sentOpen = true; return; }
                if (st.lidOffAt !== null) { sentOpen = out({ s: 'open', pr: 1 }); return; }
                if (st.lidAt === null || now - sharedAt < RIP_SEND_MS) return;
                const to = scene.lid.pulled();
                const key = JSON.stringify(['lid', to]);
                if (key === sharedKey && now - sharedAt < 1000) return;
                if (out(to ? { s: 'lid', pr: 1, to } : { s: 'lid', pr: 1 })) { sharedKey = key; sharedAt = now; }
                return;
            }
            if (st.heldAt === null) return;
            if (!sentHold) { sentHold = out({ s: 'hold', pr: 0 }); return; }
            if (st.doneAt !== null) { sentDone = out({ s: 'done', pr: 1 }); return; }
            if (now - sharedAt < RIP_SEND_MS) return;
            const pr = Math.round((dump ? st.target : st.progress) * 100) / 100;
            const held = scene.live?.held() ?? null;
            const side = dump ? sideRef.current : undefined;
            const key = JSON.stringify([pr, held, side]);
            if (key === sharedKey && now - sharedAt < 1000) return;
            if (out({ s: 'tear', pr, ...(held ?? {}), ...(side ? { side } : {}) })) { sharedKey = key; sharedAt = now; }
        };
        const step = (now: number) => {
            // The reveal's own clock, at normal speed (startAtMs is in sped-up ms, as for the 2D reveal).
            let ms = (startAtMs + (now - t0)) * speed;
            if (following) ripFollowSync(st, f, now);
            if (ripping && st.bow) {
                const wasHeld = st.bowHeldAt !== null;
                if (following && st.bowOffAt === null) scene.bow.follow(f.bowTo);
                // Pulled right off (or tapped): it's off.
                if (scene.bow.popped && !following) ripBowOff(st, now);
                ripBowStep(st, ms, now);
                if (!wasHeld && st.bowHeldAt !== null && st.bowOffAt === null) setRipPhase('bow');
                if (st.bowOffAt !== null && !bowNoted) {
                    bowNoted = true;
                    setBowOffAt(st.bowOffAt);
                    setRipPhase(p => (p === 'bow' ? 'before' : p));
                    if (!st.auto && !following) setSting({ text: 'Got it!', key: now });
                }
                ms = ripBowMs(st, ms, speed);
            }
            if (ripping && live) {
                const wasHeld = st.heldAt !== null, wasDone = st.doneAt !== null;
                // Following: their hand on the paper is yours (until it's finished).
                if (following && !st.auto) scene.live?.follow(f.at, f.to);
                const info = scene.live?.info;
                // Never got going (no worker after all): as if it were finished for you at once.
                const failed = !scene.live || !!info?.failed;
                const tore = (info?.torn ?? 0) - tornSeen;
                tornSeen = info?.torn ?? 0;
                if (ripLiveStep(st, ms, now, info?.progress ?? 0, tore, failed || !!info?.done, following) && sound) {
                    sfx.unwrapCeremony(sounded ? [{ cue: 'tear', at: 0 }] : tearCues.map(c => ({ ...c, at: c.at - PAPER / 1000 })), 1);
                    sounded = true;
                }
                if (st.auto) scene.live?.finish();
                if (!wasHeld && st.heldAt !== null) setRipPhase('holding');
                if (!wasDone && st.doneAt !== null) { setRipDoneAt(st.doneAt); setRipPhase('done'); }
                ms = ripRevealMs(st, ms, now, speed);
                host.dataset.rip = st.progress.toFixed(2);
            } else if (ripping && dump) {
                // Tipping it out: it's turned as far as you (or they) have it, and over, it spills.
                const wasHeld = st.heldAt !== null, wasDone = st.doneAt !== null;
                if (following) scene.tipSide(f.side ?? 1);
                ripStep(st, ms, now, now - last);
                if (!lifted && st.progress > 0.04) { lifted = true; if (sound) sfx.unwrapCeremony(liftCues, speed); }
                if (!wasHeld && st.heldAt !== null) setRipPhase('holding');
                // (The reveal goes on from the lid's beat, which was a moment before it spilled.)
                if (!wasDone && st.doneAt !== null) {
                    setRipDoneAt(st.doneAt - (FLIP.tossFrom - LID) / speed);
                    setRipPhase('done');
                    if (!st.auto && !following) setSting({ text: 'Dumped!', key: now });
                }
                ms = ripRevealMs(st, ms, now, speed);
                host.dataset.rip = st.progress.toFixed(2);
            } else if (ripping) {
                const wasHeld = st.heldAt !== null, wasDone = st.doneAt !== null;
                // (No paper: its beat goes by as usual.)
                if (noPaper && st.heldAt !== null) st.auto = true;
                const sounds = ripStep(st, ms, now, now - last);
                if (sounds && sound && !noPaper) {
                    // The first tear brings the paper beat's own sounds; then a rip each time more comes off.
                    sfx.unwrapCeremony(sounded ? [{ cue: 'tear', at: 0 }] : tearCues.map(c => ({ ...c, at: c.at - PAPER / 1000 })), 1);
                    sounded = true;
                }
                if (!wasHeld && st.heldAt !== null) setRipPhase('holding');
                if (!wasDone && st.doneAt !== null) { setRipDoneAt(st.doneAt); setRipPhase('done'); }
                ms = ripRevealMs(st, ms, now, speed);
                host.dataset.rip = st.progress.toFixed(2);
            }
            if (ripping && st.lid) {
                // The lid: it strains as usual, then waits (still straining) for you to pull it off.
                if (following && st.lidOffAt === null) scene.lid.follow(f.lidTo);
                if (scene.lid.popped && !following) ripLidOff(st, now);
                const wasAt = st.lidAt !== null;
                ripLidStep(st, ms, now, following);
                if (!wasAt && st.lidAt !== null && st.lidOffAt === null) setRipPhase('lid');
                if (st.lidOffAt !== null && !lidNoted) {
                    lidNoted = true;
                    setLidOffAt(st.lidOffAt);
                    setRipPhase(p => (p === 'lid' ? 'done' : p));
                    if (st.lidHand && !following) setSting({ text: 'Popped!', key: now });
                }
                ms = ripLidMs(st, ms, now, speed);
                scene.lid.strain(st.lidReadyAt !== null && st.lidOffAt === null);
            }
            if (ripping) {
                share(now);
                autoRef.current?.style.setProperty('--left', following ? '0' : ripCountdown(st, now).toFixed(3));
                // Where the reveal's drawn (ms at normal speed), for tests.
                host.dataset.ms = String(Math.round(ms));
                host.dataset.following = following && f.said ? 'true' : 'false';
            }
            last = now;
            const spot = document.querySelector('[data-testid="unwrap-reveal-spot"]')?.getBoundingClientRect();
            const to = spot ? { x: spot.left + spot.width / 2, y: spot.top + spot.height * 0.55, size: Math.min(spot.width, spot.height) } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
            scene.renderAt(ms, start, to);
            // Once the box has dropped away, what's inside is all 2D: stop drawing.
            if (ms < OPEN + 1200) raf = requestAnimationFrame(frame);
        };
        // A frame that throws mustn't leave a stuck 3D box over the page: the 2D reveal takes over.
        const frame = (now: number) => {
            try { step(now); } catch (e) { console.error('3D unwrap frame', e); setFailed(true); }
        };
        raf = requestAnimationFrame(frame);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener('resize', fit);
            canvas.removeEventListener('webglcontextlost', lost);
            scene.dispose();
            sceneRef.current = null;
            // Only if it's still here: the next reveal (up while this one fades out) may have taken it already.
            if (canvas.parentNode === host) canvas.remove();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal (the caller keys it)
    }, [use3D]);

    // Tearing at it: a drag tears as far as it goes, a tap a strip. Live: grab the paper and pull.
    const drag = useRef<{ x: number; y: number; moved: number; held?: boolean; /** Tipping it out: where the drag began, and how far over it was then. */ x0?: number; from?: number } | null>(null);
    const tearAt = (amount: number) => {
        ripTear(ripRef.current, amount, performance.now());
    };
    // A drag doesn't carry over from one thing to the next (the bow, the paper, the lid): when one's
    // done its overlay may go with the pointer still down, and its pointerup never comes.
    const letGo = () => {
        drag.current = null;
        sceneRef.current?.live?.release();
        sceneRef.current?.bow.release();
        sceneRef.current?.lid.release();
    };
    useEffect(letGo, [ripPhase]);
    return (
        <>
            <div className="fixed inset-0 z-[100] pointer-events-none"><Sting cue={sting} sound={sound} /></div>
            <UnwrapReveal {...props} art={!use3D} holdForRip={ripping} ripDoneAt={ripDoneAt} holdForBow={bowFirst} bowOffAt={bowOffAt} holdAt={dump ? FLIP.tipFrom : undefined} holdForLid={lidLast} lidOffAt={lidOffAt} />
            {use3D && (
                <div ref={hostRef} aria-hidden data-testid="unwrap-3d" data-rip={ripping ? '0.00' : undefined} className="pointer-events-none fixed inset-0 z-[91]" />
            )}
            {following && heard && ((ripPhase === 'holding' && !noPaper) || ripPhase === 'bow' || ripPhase === 'lid') && (
                // Watching them at it: who's ripping it (no tearing at it yourself).
                <p data-testid="unwrap-rip-watch" className="pointer-events-none fixed inset-x-0 bottom-[6vh] z-[92] text-center text-white text-xl font-black drop-shadow-lg">
                    {props.ownerName} {dump ? 'is tipping it out!' : ripPhase === 'lid' ? 'is opening it!' : 'is ripping it open!'}
                </p>
            )}
            {ripping && !following && ((ripPhase === 'holding' && !noPaper) || ripPhase === 'bow' || ripPhase === 'lid') && (
                <div
                    data-testid="unwrap-rip"
                    className="fixed inset-0 z-[92] touch-none cursor-grab active:cursor-grabbing select-none"
                    data-live={live ? 'true' : undefined}
                    data-phase={ripPhase === 'bow' ? 'bow' : ripPhase === 'lid' ? 'lid' : dump ? 'dump' : 'paper'}
                    onPointerDown={e => {
                        if (dump && ripPhase === 'holding') {
                            // Anywhere: drag it over (sideways, either way) from here.
                            drag.current = { x: e.clientX, y: e.clientY, moved: 0, held: true, x0: e.clientX, from: ripRef.current.target };
                            e.currentTarget.dataset.holding = 'true';
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                            return;
                        }
                        const atBow = ripPhase === 'bow';
                        const held = atBow ? !!sceneRef.current?.bow.grab(e.clientX, e.clientY)
                            : ripPhase === 'lid' ? !!sceneRef.current?.lid.grab(e.clientX, e.clientY)
                            : live ? !!sceneRef.current?.live?.grab(e.clientX, e.clientY) : undefined;
                        drag.current = { x: e.clientX, y: e.clientY, moved: 0, held };
                        if (held) e.currentTarget.dataset.holding = 'true';
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                    }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (!d) return;
                        // No button down (a touch counts as one): the drag ended somewhere its pointerup was missed.
                        if (!e.buttons) { letGo(); delete e.currentTarget.dataset.holding; return; }
                        const step = Math.hypot(e.clientX - d.x, e.clientY - d.y);
                        d.x = e.clientX; d.y = e.clientY; d.moved += step;
                        if (dump && ripPhase === 'holding') {
                            // As far over as you've dragged it (a third of the screen or so turns it right over).
                            const dx = e.clientX - (d.x0 ?? e.clientX);
                            if (Math.abs(dx) > 8) { sideRef.current = dx < 0 ? 1 : -1; sceneRef.current?.tipSide(sideRef.current); }
                            const reach = Math.min(window.innerWidth, 900) * 0.32;
                            ripDump(ripRef.current, (d.from ?? 0) + Math.abs(dx) / reach, performance.now());
                        } else if (ripPhase === 'lid') {
                            if (!d.held) return;
                            sceneRef.current?.lid.drag(e.clientX, e.clientY);
                            ripLidTouch(ripRef.current, performance.now());
                        } else if (ripPhase === 'bow') {
                            if (!d.held) return;
                            sceneRef.current?.bow.drag(e.clientX, e.clientY);
                            ripRef.current.lastTear = performance.now();
                        } else if (live) {
                            if (!d.held) return;
                            sceneRef.current?.live?.drag(e.clientX, e.clientY);
                            // Still at it: not idle (whether or not it's torn yet).
                            tearAt(1e-6);
                        } else tearAt(step / RIP.dragPx);
                    }}
                    onPointerUp={e => {
                        // A tap on a bag: it's tipped out for you.
                        if (dump && ripPhase === 'holding') { if (drag.current && drag.current.moved < 10) ripAuto(ripRef.current); }
                        else if (ripPhase === 'lid') {
                            sceneRef.current?.lid.release();
                            // A tap (anywhere): it's off.
                            if (drag.current && drag.current.moved < 10) ripLidOff(ripRef.current, performance.now());
                        } else if (ripPhase === 'bow') {
                            sceneRef.current?.bow.release();
                            // A tap (anywhere: a seal or a staple is a small thing to hit): it's off.
                            if (drag.current && drag.current.moved < 10) ripBowOff(ripRef.current, performance.now());
                        } else if (live) sceneRef.current?.live?.release();
                        else if (drag.current && drag.current.moved < 10) tearAt(RIP.tap);
                        delete e.currentTarget.dataset.holding;
                        drag.current = null;
                    }}
                    onPointerCancel={e => { sceneRef.current?.live?.release(); sceneRef.current?.bow.release(); sceneRef.current?.lid.release(); delete e.currentTarget.dataset.holding; drag.current = null; }}
                >
                    <div className="absolute inset-x-0 bottom-[3vh] flex flex-col items-center gap-2 pointer-events-none">
                        <p className="text-white text-2xl font-black drop-shadow-lg motion-safe:animate-bounce">{ripPhase === 'bow' ? bowLine : ripPhase === 'lid' ? lidLine : dump ? 'Tip it out!' : 'Rip it open!'}</p>
                        <p className="text-white/90 text-sm font-semibold drop-shadow">{ripPhase === 'bow' || ripPhase === 'lid' ? 'Grab it and yank, or tap it' : dump ? 'Drag it over, either way, or tap it' : live ? 'Grab the paper and pull' : 'Drag across the paper, or tap it'}</p>
                        <button
                            type="button"
                            ref={autoRef}
                            data-testid="unwrap-rip-auto"
                            autoFocus
                            // Its own colors: it sits on the dark stage in either theme.
                            // Big and easy to hit: plenty of people just want it opened.
                            className="relative pointer-events-auto mt-1 inline-flex items-center gap-2.5 rounded-full px-7 py-3.5 text-lg font-black shadow-xl ring-4 ring-white/30 transition-transform hover:scale-105 active:scale-95"
                            // It fills (left to right) as its time runs out: once full, it's opened for you.
                            style={{ background: 'linear-gradient(to right, #fcd34d calc(var(--left, 0) * 100%), #fffdf7 0)', color: '#1f2937' }}
                            onPointerDown={e => e.stopPropagation()}
                            onClick={() => ripAuto(ripRef.current)}
                        >
                            {/* Fast forward (as text, not an emoji). */}
                            <span aria-hidden className="text-2xl leading-none">{'\u23E9\uFE0E'}</span>
                            Open it for me
                            <FuseSpark />
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}


