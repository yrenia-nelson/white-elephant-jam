import { env, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { GameState } from '../src/gameState';
import { GameLogic } from '../src/gameLogic';

describe('GameState Integration', () => {
    it('should handle WebSocket connection and join message', async () => {
        const id = env.GAME_STATE.idFromName('test-game-1');
        const stub = env.GAME_STATE.get(id);

        const resp = await stub.fetch('http://localhost/', {
            headers: { Upgrade: 'websocket' },
        });
        expect(resp.status).toBe(101);

        const ws = resp.webSocket;
        if (!ws) throw new Error('No WebSocket returned');

        // Need to simulate client-side WebSocket?
        // Since we are getting the server-accepted socket here?
        // Wait, standard `stub.fetch` with Upgrade returns the *client* socket if successful?
        // Actually, in `workerd`, `resp.webSocket` is the client socket connected to the DO.

        ws.accept();

        const messages: any[] = [];
        ws.addEventListener('message', (event) => {
            messages.push(JSON.parse(event.data as string));
        });

        ws.send(JSON.stringify({ type: 'JOIN', name: 'Integration Player' }));

        // Wait a bit for async processing
        await new Promise(r => setTimeout(r, 100));

        expect(messages.length).toBeGreaterThan(0);
        const stateUpdate = messages.find(m => m.type === 'STATE_UPDATE');
        expect(stateUpdate).toBeDefined();
        expect(stateUpdate.state.players).toHaveLength(1);
        expect(stateUpdate.state.players[0].name).toBe('Integration Player');
    });

    it('should broadcast updates to multiple clients', async () => {
        const id = env.GAME_STATE.idFromName('test-game-multi');
        const stub = env.GAME_STATE.get(id);

        // Helper to connect a client
        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', e => msgs.push(JSON.parse(e.data as string)));
            ws.send(JSON.stringify({ type: 'JOIN', name }));
            return { ws, msgs };
        };

        const c1 = await connect('Player 1');
        const c2 = await connect('Player 2');

        await new Promise(r => setTimeout(r, 100));

        // Both should have received updates
        // C1 should have received 2 updates (one for self, one for C2)
        // C2 should have received 1 update (initial state with 2 players)

        const lastMsg1 = c1.msgs[c1.msgs.length - 1];
        const lastMsg2 = c2.msgs[c2.msgs.length - 1];

        expect(lastMsg1.type).toBe('STATE_UPDATE');
        expect(lastMsg1.state.players).toHaveLength(2);

        expect(lastMsg2.type).toBe('STATE_UPDATE');
        expect(lastMsg2.state.players).toHaveLength(2);
    });

    // Testing specific game flow via WS
    it('should handle full game flow via WebSockets', async () => {
        const id = env.GAME_STATE.idFromName('test-game-flow');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', e => msgs.push(JSON.parse(e.data as string)));
            ws.send(JSON.stringify({ type: 'JOIN', name }));
            // Wait for join to process
            await new Promise(r => setTimeout(r, 50));
            return { ws, msgs };
        };

        const c1 = await connect('P1');
        const c2 = await connect('P2');
        const c3 = await connect('P3');

        // Start Game (anyone can start currently)
        c1.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await new Promise(r => setTimeout(r, 50));

        const state = c1.msgs[c1.msgs.length - 1].state;
        expect(state.status).toBe('PLAYING');
        expect(state.turnOrder).toHaveLength(3);
        const activePlayerId = state.activePlayerId;

        // Who is active?
        // We can't know deterministic order from here due to shuffle, but we can check state.
        expect(activePlayerId).toBeDefined();
    });
});
