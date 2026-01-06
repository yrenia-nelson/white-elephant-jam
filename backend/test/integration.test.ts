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
        ws.addEventListener('message', (event: any) => {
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
            ws.addEventListener('message', (e: any) => msgs.push(JSON.parse(e.data as string)));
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
            ws.addEventListener('message', (e: any) => msgs.push(JSON.parse(e.data as string)));
            ws.send(JSON.stringify({ type: 'JOIN', name }));
            // Wait for join to process
            await new Promise(r => setTimeout(r, 50));
            return { ws, msgs, name };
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

        expect(activePlayerId).toBeDefined();
    });

    it('should play a full 5-player game end-to-end', async () => {
        const id = env.GAME_STATE.idFromName('party-game-5');
        const stub = env.GAME_STATE.get(id);

        // Helper to connect clients
        const clients: { ws: WebSocket, msgs: any[], name: string, id?: string }[] = [];
        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                const data = JSON.parse(e.data as string);
                msgs.push(data);
                // Capture ID from state if present
                if (data.type === 'STATE_UPDATE') {
                    const p = data.state.players.find((p: any) => p.name === name);
                    if (p) clientObj.id = p.id;
                }
            });
            ws.send(JSON.stringify({ type: 'JOIN', name }));
            const clientObj = { ws, msgs, name, id: undefined as string | undefined };
            clients.push(clientObj);
            return clientObj;
        };

        await connect('Alice');
        await connect('Bob');
        await connect('Charlie');
        await connect('Dave');
        await connect('Eve');

        // Wait to settle
        await new Promise(r => setTimeout(r, 100));

        // Add Gifts (One per player usually)
        const giftItems = ['Toy Car', 'Scented Candle', 'Fuzzy Socks', 'Board Game', 'Coffee Mug'];
        for (let i = 0; i < 5; i++) {
            const item = giftItems[i % giftItems.length];
            clients[i].ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `${item} from ${clients[i].name}` }));
        }
        await new Promise(r => setTimeout(r, 100));

        // Send IDs as turn order (we need to know them first)
        // Wait for all clients to have IDs
        // The connect loop above captures IDs on STATE_UPDATE.
        // We need to ensure we have received at least one update.

        const getIds = () => clients.map(c => c.id).filter(id => id !== undefined) as string[];
        if (getIds().length < 5) {
            // wait a bit more
            await new Promise(r => setTimeout(r, 200));
        }

        const turnOrder = getIds();
        // Since we connected in order, the IDs in `clients` array matches connection order.
        // Let's enforce that order.

        // Start Game with custom order
        clients[0].ws.send(JSON.stringify({ type: 'START_GAME', turnOrder }));
        await new Promise(r => setTimeout(r, 100));

        // Play loop
        let turns = 0;
        const maxTurns = 50; // Safety break

        while (turns < maxTurns) {
            // Check state from Alice (assuming consistency)
            const lastMsg = clients[0].msgs[clients[0].msgs.length - 1];
            if (!lastMsg || lastMsg.type !== 'STATE_UPDATE') {
                await new Promise(r => setTimeout(r, 50));
                continue;
            }
            const state = lastMsg.state;
            if (state.status === 'ENDED') break;

            const activePlayerId = state.activePlayerId;
            const activeClient = clients.find(c => c.id === activePlayerId);

            if (!activeClient) {
                console.error("Active player not found in clients?", activePlayerId);
                break;
            }

            // Decide move
            // Strategy: 
            // If there are unwrapped gifts owned by others, 50% chance to steal (if allowed).
            // Else unwrap.

            const gifts = state.gifts as any[];
            const stealableGifts = gifts.filter(g => g.isUnwrapped && g.ownerId !== activePlayerId && g.stealsLeft > 0);

            // Don't steal immediately to ensure we unwrap some gifts first
            const unwrapCount = gifts.filter(g => g.isUnwrapped).length;
            const shouldSteal = unwrapCount > 1 && stealableGifts.length > 0 && Math.random() > 0.5;

            if (shouldSteal) {
                const target = stealableGifts[Math.floor(Math.random() * stealableGifts.length)];
                // console.log(`${activeClient.name} stealing ${target.description} from ${target.ownerId}`);
                activeClient.ws.send(JSON.stringify({ type: 'STEAL', giftId: target.id }));
            } else {
                // unwraps new gift
                // Need to ADD and UNWRAP? Or just UNWRAP?
                // The current logic seems to bundle "pick a gift from pile" as just... wait.
                // The GameLogic currently has `addGift` (LOBBY only) and `unwrapGift`.
                // Wait, in real White Elephant, gifts are in a pile.
                // My GameLogic implementation: `addGift` is LOBBY only.
                // So gifts must be added BEFORE start?

                // Oh no! My testing logic in `gameLogic.test.ts` added gifts AFTER start for the unwrap test?
                // Let's check `gameLogic.ts`.
                // `addGift` checks `if (this.status !== "LOBBY") throw ...`

                // So I need to add gifts during LOBBY!
                // I missed that step in this simulation.

                // Breaking loop to fix setup if gifts are empty.
                if (gifts.length === 0) {
                    // This won't happen if I add them now? No, game already started.
                    // I need to add gifts before START_GAME.
                    throw new Error("No gifts in game! Did we forget to add them?");
                }

                // Find a gift that is NOT unwrapped (and has no owner?)
                // My GameLogic `addGift` pushes to `gifts`. `unwrapGift` looks for gift by ID.
                // Does `unwrapGift` require the gift to be in the list? Yes.

                // White Elephant: You pick a wrapped gift from the pile.
                // In my logic: Gifts are pre-added in Lobby.

                const wrappedGift = gifts.find(g => !g.isUnwrapped);
                if (wrappedGift) {
                    // console.log(`${activeClient.name} unwrapping ${wrappedGift.description}`);
                    activeClient.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: wrappedGift.id }));
                } else {
                    // No wrapped gifts left? Then we MUST steal. 
                    // Or if we are the last person (or first person special rule), game ends.
                    // If we can't steal and can't unwrap, `advanceTurn` handles it?
                    // But we are here meaning `activePlayerId` is set.

                    if (stealableGifts.length > 0) {
                        const target = stealableGifts[0];
                        activeClient.ws.send(JSON.stringify({ type: 'STEAL', giftId: target.id }));
                    } else {
                        console.warn("Stuck? No wrapped gifts and no stealable gifts?");
                        break;
                    }
                }
            }

            // Wait for state update
            const currentMsgCount = activeClient.msgs.length;
            let waited = 0;
            while (activeClient.msgs.length === currentMsgCount && waited < 20) {
                await new Promise(r => setTimeout(r, 50));
                waited++;
            }
            if (waited >= 20) { }

            if (turns >= maxTurns) console.error("Hit max turns!");
        }

        // Verify we received the GAME_ENDED message
        const gameEndedMsg = clients[0].msgs.find((m: any) => m.type === 'GAME_ENDED');
        expect(gameEndedMsg).toBeDefined();
        console.log("Verified GAME_ENDED message received.");

        const finalState = clients[0].msgs[clients[0].msgs.length - 1].state;

        console.log("\n=== Game Over Summary ===");
        finalState.gifts.forEach((g: any) => {
            const ownerName = finalState.players.find((p: any) => p.id === g.ownerId)?.name || "Unknown";
            console.log(`${ownerName} ended up with: ${g.description}`);
        });
        console.log("=========================\n");

        expect(finalState.status).toBe('ENDED');
        expect(finalState.gifts.every((g: any) => g.ownerId !== null)).toBe(true);
    });
});
