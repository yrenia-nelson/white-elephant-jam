import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import type { GameState, PresenceOut, ServerMessage } from '../shared/protocol';

// For checks of short-lived table effects. Play the relevant messages into the game socket
// when the table is ready, without a bot making another move or a different choice.
export async function scriptedTable(page: Page, game: GameState, seat = 0, onPresence?: (msg: PresenceOut) => void) {
    let socket: WebSocketRoute;
    let current: GameState | undefined;
    const send = (message: ServerMessage) => {
        if (message.type === 'STATE_UPDATE') current = message.state;
        socket.send(JSON.stringify(message));
    };
    await page.routeWebSocket(/\/ws\/game\//, ws => {
        socket = ws;
        ws.onMessage(raw => {
            const action = JSON.parse(String(raw));
            if (action.type === 'JOIN') {
                send({ type: 'JOINED', playerId: game.players[seat].id, name: game.players[seat].name, playerToken: 'test' });
                // A reload rejoins an existing table without another START_DEMO.
                if (current) send({ type: 'STATE_UPDATE', state: current });
            }
            if (action.type === 'START_DEMO') send({ type: 'STATE_UPDATE', state: game });
            if (action.type === 'PRESENCE') onPresence?.(action);
            if (action.type === 'PING') send({ type: 'PONG' });
            if (action.type === 'SHAKE') {
                send({ type: 'SHAKE_RESULT', giftId: action.giftId, line: 'It rattles.', weight: 'light' });
                send({ type: 'PRESENCE', playerId: 'p1', kind: 'tap', pointer: 'mouse', p: [0, 0, 0] });
            }
        });
    });
    await page.goto('/');
    await page.fill('#player-name', game.players[seat].name);
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 20_000 });
    return send;
}
