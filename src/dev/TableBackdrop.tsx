import { TableView } from '../components/TableView';
import { giftLookAt, giftLookIndex } from '../components/giftLook';
import { PatternBackdrop } from '../components/fx';
import type { Gift, GameState, Player } from '../../shared/protocol';
import type { WrapShape, WrapSize } from '../../shared/wrap';
import { DevGameContext, type GameContextType } from '../context/GameContext';

/**
 * The dev room's stand-in for a game in progress: the real table, with a few people round it, some
 * gifts opened and some still wrapped, so a reveal plays over what it covers in a game (not a blank page).
 */
const NAMES = ['Ann', 'Bea', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus'];
const WRAPS: [WrapSize, WrapShape][] = [['shoebox', 'box'], ['big', 'box'], ['pocket', 'bag'], ['shoebox', 'tube'], ['huge', 'lumpy'], ['big', 'flat'], ['pocket', 'box']];
const OPENED = ['A yodeling pickle', 'Fuzzy socks', 'A tiny cactus'];
const ICONS = ['🥒', '🧦', '🌵'];
const NO_SHAKES = {};
const noop = () => undefined;

function fakeGame(): GameState {
    const players: Player[] = NAMES.map((name, i) => ({ id: `p${i}`, name, hasGift: true, ready: true }));
    const gifts: Gift[] = NAMES.map((_, i) => {
        const opened = i < OPENED.length;
        return {
            id: `g${i}`,
            description: opened ? OPENED[i] : '',
            submittedById: null,
            ownerId: opened ? `p${i}` : null,
            isUnwrapped: opened,
            stealsLeft: 2,
            icon: opened ? ICONS[i] : undefined,
            wrap: { size: WRAPS[i][0], shape: WRAPS[i][1] },
        };
    });
    return {
        players, gifts, events: [], status: 'PLAYING',
        turnOrder: players.map(p => p.id), activePlayerId: 'p3', currentPlayerIndex: 3,
        connectedPlayerIds: players.map(p => p.id),
    };
}

const game = fakeGame();
const looks = giftLookIndex(game.gifts.map(g => g.id));
const lookOf = (id: string) => giftLookAt(looks.get(id) ?? 0);
/** Only what the table reads from the game connection: nobody else is here, so it hears nothing. */
const stubContext = {
    restPoses: [], botThought: null, onPresence: () => noop, sendPresence: noop,
} as unknown as GameContextType;

export function TableBackdrop() {
    return (
        <DevGameContext.Provider value={stubContext}>
        <div className="fixed inset-0 bg-festive-white overflow-hidden" aria-hidden>
            <PatternBackdrop />
            <div className="relative p-4">
                <TableView
                    gameState={game}
                    playerId={null}
                    lookOf={lookOf}
                    isMyTurn={false}
                    actionsDisabled
                    stealCheck={() => ({ can: false, why: 'Not your turn' })}
                    onUnwrap={noop}
                    onSteal={noop}
                    onShake={noop}
                    shakes={NO_SHAKES}
                    shakeFeel={null}
                    revealing
                />
            </div>
        </div>
        </DevGameContext.Provider>
    );
}
