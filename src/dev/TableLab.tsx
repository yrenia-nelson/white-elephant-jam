import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { TableView } from '../components/TableView';
import { StealSplash } from '../components/StealSplash';
import { giftLookAt, giftLookIndex } from '../components/giftLook';
import { PatternBackdrop } from '../components/fx';
import type { StolenMoment } from '../components/stealBeats';
import { flairFromEvents, type StealFlair } from '../../shared/stealFlair';
import { stealsPerGiftOf, type GameState } from '../../shared/protocol';
import { DevGameContext, type GameContextType } from '../context/GameContext';
import { giftOf, labGame, openGift, openMore, planSteal, rewrap, steal, type LabSteal } from './labGame';

/** What the room's panel can ask the table lab to do (sent into the frame; see DevRoom). */
export type LabCommand =
    | { kind: 'steal'; who: LabSteal; pin?: Partial<StealFlair> }
    | { kind: 'open'; count: number }
    | { kind: 'turn' }
    /** Someone at the table points at a gift (a big table's shared point; see TableView). */
    | { kind: 'point' }
    | { kind: 'ping' };

export type LabSettings = { players: number; opened: number; seat: 'player' | 'watcher' };

const NO_SHAKES = {};
const noop = () => undefined;
const wait = (ms: number) => new Promise(r => window.setTimeout(r, ms));
type PresenceListener = Parameters<GameContextType['onPresence']>[0];

/**
 * The dev room's table: the real TableView on a made-up game of any size, with the steal splash as a
 * game plays it. The panel's buttons send it moves (open gifts, steal from or to you or between others,
 * someone points), so each scene can be staged on demand. Replay sets the table up again.
 */
/** The caller keys it by its settings and replay count: a fresh table whenever they change. */
export function TableLab({ s, command }: { s: LabSettings; command: { c: LabCommand; n: number } | null }) {
    const me = s.seat === 'player' ? 'p0' : null;
    const [game, setGame] = useState<GameState>(() => labGame(s.players, s.opened));
    const gameRef = useRef(game);
    useEffect(() => { gameRef.current = game; }, [game]);
    const [stealShow, setStealShow] = useState<StolenMoment | null>(null);
    const [status, setStatus] = useState('');

    // Presence: nobody else is really here; the lab plays other people's pointers into the table.
    const listeners = useRef(new Set<PresenceListener>());
    const context = useMemo(() => ({
        restPoses: [], botThought: null,
        sendPresence: (msg: Parameters<GameContextType['sendPresence']>[0]) => {
            if (me && msg.kind === 'ping') for (const l of listeners.current) l({ ...msg, playerId: me });
        },
        onPresence: (l: PresenceListener) => { listeners.current.add(l); return () => { listeners.current.delete(l); }; },
    }) as unknown as GameContextType, [me]);
    const emit = useCallback((msg: Parameters<PresenceListener>[0]) => { for (const l of listeners.current) l(msg); }, []);

    // The command the panel last sent when this table was built belongs to the table before it (a
    // replay or new settings remount it): don't play it again here. A ref, so StrictMode's second mount skips it too.
    const mountedAt = useRef(command?.n);
    // Moves wait their turn (a steal takes a few seconds to stage): none is dropped.
    const queue = useRef(Promise.resolve());
    useEffect(() => {
        if (!command || command.n === mountedAt.current) return;
        const c = command.c;
        const go = async () => {
            try {
                if (c.kind === 'open') setGame(g => openMore(g, c.count));
                else if (c.kind === 'turn') setGame(g => {
                    const i = (g.turnOrder.indexOf(g.activePlayerId ?? '') + 1) % g.turnOrder.length;
                    return { ...g, activePlayerId: g.turnOrder[i], currentPlayerIndex: i };
                });
                else if (c.kind === 'ping') {
                    const g = gameRef.current;
                    const target = g.gifts.find(x => x.isUnwrapped && x.ownerId && x.ownerId !== me && x.ownerId !== g.activePlayerId && x.stealsLeft > 0);
                    if (!target?.ownerId) { setStatus('Open another gift first'); return; }
                    emit({ playerId: target.ownerId, kind: 'ping', pointer: 'mouse', giftId: target.id, pitch: 'limited' });
                    setStatus(`${g.players.find(p => p.id === target.ownerId)?.name} pitches ${target.description}`);
                }
                else if (c.kind === 'point') {
                    const g = gameRef.current;
                    const pointer = g.turnOrder.find(id => id !== me && id !== g.activePlayerId) ?? g.turnOrder[0];
                    const target = g.gifts.find(x => x.isUnwrapped) ?? g.gifts[0];
                    setStatus(`${g.players.find(p => p.id === pointer)?.name} points at ${target.description || 'a wrapped gift'}`);
                    // A little wave over the gift's holder, as a person would do it.
                    for (let k = 0; k < 8; k++) {
                        emit({ type: 'PRESENCE', playerId: pointer, kind: 'point', pointer: 'mouse', p: [Math.sin(k) * 0.4, 0.4, 0], giftId: target.id } as never);
                        await wait(250);
                    }
                } else if (c.kind === 'steal') {
                    const plan = planSteal(gameRef.current, me ? c.who : 'others', me, command.n);
                    if (!plan) { setStatus('Not enough people to steal'); return; }
                    // Set it up as a game would have it: the victim holding a gift, the thief empty-handed.
                    if (!giftOf(gameRef.current, plan.victim)) { setGame(g => openGift(g, plan.victim)); await wait(1200); }
                    if (giftOf(gameRef.current, plan.thief)) { setGame(g => rewrap(g, plan.thief)); await wait(700); }
                    setGame(g => ({ ...g, activePlayerId: plan.thief }));
                    await wait(500);
                    const done = steal(gameRef.current, plan.thief, plan.victim, c.pin);
                    if (!done) { setStatus('That steal could not be set up'); return; }
                    gameRef.current = done.game;
                    setGame(done.game);
                    setStealShow({ giftId: done.giftId, key: Date.now(), from: plan.victim, to: plan.thief });
                    const name = (id: string) => (id === me ? 'You' : done.game.players.find(p => p.id === id)?.name);
                    setStatus(`${name(plan.thief)} steals from ${name(plan.victim)}`);
                }
            } catch (e) {
                console.error(e);
            }
        };
        // A beat after each move, so the next one reads the table it left (gameRef follows a render).
        queue.current = queue.current.then(go).then(() => wait(50)).then(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per command
    }, [command?.n]);

    const looks = useMemo(() => giftLookIndex(game.gifts.map(g => g.id)), [game.gifts]);
    const lookOf = useCallback((id: string) => giftLookAt(looks.get(id) ?? 0), [looks]);
    const stealGift = stealShow ? game.gifts.find(g => g.id === stealShow.giftId) : undefined;
    const closeSteal = useCallback(() => setStealShow(null), []);
    const opened = game.gifts.filter(g => g.isUnwrapped).length;

    return (
        <DevGameContext.Provider value={context}>
            <div className="min-h-screen bg-festive-white overflow-hidden" data-testid="table-lab" data-players={game.players.length} data-opened={opened} data-status={status}>
                <PatternBackdrop />
                <div className="relative p-2 sm:p-4">
                    <TableView
                        gameState={game}
                        playerId={me}
                        lookOf={lookOf}
                        isMyTurn={!!me && game.activePlayerId === me}
                        actionsDisabled
                        stealCheck={() => ({ can: false, why: 'Dev room' })}
                        onUnwrap={noop}
                        onSteal={noop}
                        onShake={noop}
                        shakes={NO_SHAKES}
                        shakeFeel={null}
                        revealing={!!stealGift}
                    />
                    {status && <p className="mt-2 text-center text-xs text-gray-600" data-testid="table-lab-status">{status}</p>}
                </div>
                <AnimatePresence>
                    {stealGift && stealShow && (
                        <StealSplash
                            key={stealShow.key}
                            show={stealShow}
                            gift={stealGift}
                            players={game.players}
                            playerId={me}
                            stealsPerGift={stealsPerGiftOf(game)}
                            onDone={closeSteal}
                            flair={flairFromEvents(game.events, stealShow.giftId)}
                        />
                    )}
                </AnimatePresence>
            </div>
        </DevGameContext.Provider>
    );
}
