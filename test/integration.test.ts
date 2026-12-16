import { env, evictDurableObject, runDurableObjectAlarm, runInDurableObject, SELF } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import { GameState } from '../worker/gameState';

describe('GameState Integration', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !(await check()) && Date.now() - start < timeoutMs;) await wait(20);
    };

    const latestState = (messages: any[]) =>
        [...messages].reverse().find((m) => m.type === 'STATE_UPDATE')?.state;

    it('should handle WebSocket connection and join message', async () => {
        const id = env.GAME_STATE.idFromName('test-game-1');
        const stub = env.GAME_STATE.get(id);

        const resp = await stub.fetch('http://localhost/', {
            headers: { Upgrade: 'websocket' },
        });
        expect(resp.status).toBe(101);

        const ws = resp.webSocket;
        if (!ws) throw new Error('No WebSocket returned');

        ws.accept();

        const messages: any[] = [];
        ws.addEventListener('message', (event: any) => {
            messages.push(JSON.parse(event.data as string));
        });

        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Integration Player' }));

        // Wait a bit for async processing
        await until(() => latestState(messages)?.players?.length === 1);

        expect(messages.length).toBeGreaterThan(0);
        const stateUpdate = messages.find(m => m.type === 'STATE_UPDATE');
        expect(stateUpdate).toBeDefined();
        expect(stateUpdate.state.players).toHaveLength(1);
        expect(stateUpdate.state.players[0].name).toBe('Integration Player');
    });

    it('should start demo mode and let bots take automated turns', async () => {
        const id = env.GAME_STATE.idFromName('test-game-demo-autoplay');
        const stub = env.GAME_STATE.get(id);

        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();

        const messages: any[] = [];
        ws.addEventListener('message', (e: any) => {
            messages.push(JSON.parse(e.data as string));
        });

        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Host' }));
        await until(() => messages.some(m => m.type === 'JOINED' || m.type === 'ERROR'));

        // The game's clock is ours: each step moves it on and runs the alarm (a bot looks over two or
        // three gifts, a few seconds each, before its first move: too slow to wait for in real time).
        const clock = { now: Date.now() };
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock.now; });
        ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(() => latestState(messages)?.demoMode);

        const maxRetries = 200;
        let observedBotTurn = false;
        for (let i = 0; i < maxRetries; i++) {
            clock.now += 1000;
            await runDurableObjectAlarm(stub);
            await wait(20);
            const state = latestState(messages);
            if (!state) continue;
            const hasBots = state.players.some((p: any) => p.isBot);
            const botActionEvent = (state.events ?? []).some((evt: any) => {
                if (!evt.actorId) return false;
                const actor = state.players.find((p: any) => p.id === evt.actorId);
                return !!actor?.isBot && (evt.type === 'UNWRAPPED' || evt.type === 'STOLEN' || evt.type === 'PASSED_FINAL');
            });
            if (state.demoMode && hasBots && botActionEvent) {
                observedBotTurn = true;
                break;
            }
        }

        expect(observedBotTurn).toBe(true);
    }, 30000);

    it('pauses demo bots while no human is connected and resumes when the host returns', async () => {
        const id = env.GAME_STATE.idFromName('test-game-demo-pause-on-disconnect');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string, token = '') => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const messages: any[] = [];
            ws.addEventListener('message', (e: any) => {
                messages.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken: token }));
            await until(() => messages.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, messages };
        };

        const first = await connect('Host');
        const token = first.messages.find((m) => m.type === 'JOINED')?.playerToken ?? '';
        expect(token).not.toBe('');

        // The game's clock is ours (bots take far too long to wait for in real time).
        const clock = { now: Date.now() };
        await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock.now; });
        const step = async () => { clock.now += 1000; await runDurableObjectAlarm(stub); await wait(20); };

        first.ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(() => latestState(first.messages)?.demoMode);
        expect(latestState(first.messages)?.demoMode).toBe(true);

        // Host refreshes the page: the only human socket closes.
        first.ws.close();
        await until(async () => runInDurableObject(stub, async (instance: GameState) => {
            const sessions = Reflect.get(instance, 'sessions');
            return sessions instanceof Map && sessions.size === 0;
        }));
        const eventsWhilePaused = await runInDurableObject(stub, async (instance: GameState) => instance.game.events.length);
        for (let i = 0; i < 30; i++) await step(); // half a minute: a bot would have moved by now
        const eventsAfterPause = await runInDurableObject(stub, async (instance: GameState) => {
            expect(instance.demoMode).toBe(true);
            return instance.game.events.length;
        });
        expect(eventsAfterPause).toBe(eventsWhilePaused); // bots waited

        // Host comes back: demo is still on and bots keep playing.
        const second = await connect('Host', token);
        let progressed = false;
        // A bot looks over a few gifts, thinking out loud, before it moves (up to about 20 s).
        for (let i = 0; i < 120 && !progressed; i++) {
            await step();
            const state = latestState(second.messages);
            progressed = !!state && state.demoMode === true && state.events.length > eventsAfterPause;
        }
        expect(progressed).toBe(true);
    }, 45_000);

    it('stopping demo mode mid-game ends the game instead of freezing on a bot turn', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-demo-stop-ends'));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const messages: any[] = [];
        ws.addEventListener('message', (e: any) => { messages.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Host' }));
        await until(() => messages.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(() => latestState(messages)?.demoMode);
        ws.send(JSON.stringify({ type: 'STOP_DEMO' }));
        await until(() => latestState(messages) && latestState(messages).demoMode === false);
        const state = latestState(messages);
        expect(state.demoMode).toBe(false);
        expect(state.status).toBe('ENDED');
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
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            return { ws, msgs };
        };

        const c1 = await connect('Player 1');
        const c2 = await connect('Player 2');

        await until(() => latestState(c1.msgs)?.players?.length === 2 && latestState(c2.msgs)?.players?.length === 2);

        const lastMsg1 = c1.msgs[c1.msgs.length - 1];
        const lastMsg2 = c2.msgs[c2.msgs.length - 1];

        expect(lastMsg1.type).toBe('STATE_UPDATE');
        expect(lastMsg1.state.players).toHaveLength(2);

        expect(lastMsg2.type).toBe('STATE_UPDATE');
        expect(lastMsg2.state.players).toHaveLength(2);
    });

	    it('should allow editing and retracting your own gift in lobby', async () => {
	        const id = env.GAME_STATE.idFromName('test-game-edit-retract-gift');
	        const stub = env.GAME_STATE.get(id);

	        const waitForState = async (messages: any[], predicate: (state: any) => boolean, timeoutMs = 1500) => {
	            const deadline = Date.now() + timeoutMs;
	            while (Date.now() < deadline) {
	                const state = latestState(messages);
	                if (state && predicate(state)) return state;
	                await wait(25);
	            }
	            throw new Error('Timed out waiting for desired state');
	        };

	        const connect = async (name: string) => {
	            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
	            const ws = resp.webSocket!;
	            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

	        const p1 = await connect('Editor');

	        p1.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Original Gift' }));
	        const stateAfterAdd = await waitForState(p1.msgs, (s) => (s.gifts ?? []).length === 1);
	        const giftId = stateAfterAdd.gifts[0]?.id;
	        expect(giftId).toBeDefined();

	        p1.ws.send(JSON.stringify({ type: 'UPDATE_GIFT', giftId, description: 'Edited Gift' }));
	        const stateAfterEdit = await waitForState(p1.msgs, (s) => (s.gifts ?? [])[0]?.description === 'Edited Gift');
	        expect(stateAfterEdit.gifts[0].description).toBe('Edited Gift');

	        // No-op update should not add event noise.
	        p1.ws.send(JSON.stringify({ type: 'UPDATE_GIFT', giftId, description: '   Edited   Gift  ' }));

	        p1.ws.send(JSON.stringify({ type: 'REMOVE_GIFT', giftId }));
	        const finalState = await waitForState(p1.msgs, (s) => (s.gifts ?? []).length === 0);
	        expect(finalState.gifts).toHaveLength(0);
	        expect(finalState.events.map((e: any) => e.type)).toEqual(['JOINED', 'GIFT_ADDED', 'GIFT_UPDATED', 'GIFT_REMOVED']);
	    });

    it('should handle full game flow via WebSockets', async () => {
        const id = env.GAME_STATE.idFromName('test-game-flow');
        const stub = env.GAME_STATE.get(id);

        const waitForState = async (messages: any[], predicate: (state: any) => boolean, timeoutMs = 1000) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
                const state = latestState(messages);
                if (state && predicate(state)) return state;
                await wait(25);
            }
            throw new Error('Timed out waiting for desired state');
        };

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs, name };
        };

        const c1 = await connect('P1');
        const c2 = await connect('P2');
        const c3 = await connect('P3');

        c1.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Gift A' })); c1.ws.send(JSON.stringify({ type: 'SET_READY' }));
        c2.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Gift B' })); c2.ws.send(JSON.stringify({ type: 'SET_READY' }));
        c3.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Gift C' })); c3.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(c1.msgs)?.gifts ?? []).length === 3);

        c1.ws.send(JSON.stringify({ type: 'START_GAME' }));
        const state = await waitForState(c1.msgs, (s) => s.status === 'PLAYING');
        expect(state.status).toBe('PLAYING');
        expect(state.turnOrder).toHaveLength(3);
        expect(state.players.find((p: any) => p.name === 'P1')?.isAdmin).toBe(true);
        expect(state.players.find((p: any) => p.name === 'P2')?.isCoAdmin).toBe(false);
        const activePlayerId = state.activePlayerId;

        expect(activePlayerId).toBeDefined();
    });

    it('should play a full 5-player game end-to-end with deterministic "Max Chaos" scenario', async () => {
        const id = env.GAME_STATE.idFromName('chaos-game');
        const stub = env.GAME_STATE.get(id);

        /**
         * Helper to connect a client and track their messages
         */
        const clients: { ws: WebSocket, msgs: any[], name: string, id: string }[] = [];

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();

            const clientObj = { ws, msgs: [] as any[], name, id: '' };

            ws.addEventListener('message', (e: any) => {
                const data = JSON.parse(e.data as string);
                clientObj.msgs.push(data);

                if (data.type === 'STATE_UPDATE') {
                    const p = data.state.players.find((player: any) => player.name === name);
                    if (p) clientObj.id = p.id;
                }
            });

            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            clients.push(clientObj);

            // Wait for initial state to ensure ID is captured
            await waitForState(clientObj, (state) => state.players.some((p: any) => p.name === name));
            return clientObj;
        };

        /**
         * Wait for a condition on the client's latest state
         */
        const waitForState = async (client: typeof clients[0], predicate: (state: any) => boolean) => {
            const maxRetries = 50;
            for (let i = 0; i < maxRetries; i++) {
                if (client.msgs.length > 0) {
                    const lastMsg = client.msgs[client.msgs.length - 1];
                    if (lastMsg.type === 'STATE_UPDATE' && predicate(lastMsg.state)) {
                        return lastMsg.state;
                    }
                }
                await wait(20);
            }
            throw new Error(`Timeout waiting for state condition for ${client.name}`);
        };

        /**
         * Wait for the active player to be a specific person
         */
        const waitForTurn = async (playerName: string) => {
            await waitForState(clients[0], (state) => {
                const activeId = state.activePlayerId;
                const activePlayer = state.players.find((p: any) => p.id === activeId);
                return activePlayer && activePlayer.name === playerName;
            });
        };

        /**
         * Helper to get gift ID by description. Wrapped gift contents are hidden from other players,
         * so IDs are captured from each giver's own view during the lobby phase.
         */
        const giftIds = new Map<string, string>();
        const getGiftId = (description: string) => {
            const id = giftIds.get(description);
            if (!id) throw new Error(`Gift not found: ${description}`);
            return id;
        };

        // 1. Connect Players
        const alice = await connect('Alice');
        const bob = await connect('Bob');
        const charlie = await connect('Charlie');
        const dave = await connect('Dave');
        const eve = await connect('Eve');

        // 2. Add Gifts (Lobby Phase)
        const gifts = [
            { client: alice, desc: 'Toy Car' },
            { client: bob, desc: 'Scented Candle' },
            { client: charlie, desc: 'Fuzzy Socks' },
            { client: dave, desc: 'Board Game' },
            { client: eve, desc: 'Coffee Mug' }
        ];

        for (const g of gifts) {
            g.client.ws.send(JSON.stringify({
                type: 'ADD_GIFT',
                description: g.desc,
            }));
            g.client.ws.send(JSON.stringify({ type: 'SET_READY' }));
            await until(() => latestState(g.client.msgs)?.gifts?.some((x: any) => x.description === g.desc));
        }

        await waitForState(alice, (state) => state.gifts.length === 5);
        for (const g of gifts) {
            const own = await waitForState(g.client, (state) =>
                state.gifts.some((x: any) => x.submittedById === g.client.id && x.description === g.desc));
            giftIds.set(g.desc, own.gifts.find((x: any) => x.submittedById === g.client.id).id);
        }

        // Privacy in the lobby: Bob sees only their own gift. Others' gifts have no contents, no
        // giver, and no real ID (so they can't match them up after the start).
        const bobView = await waitForState(bob, (state) => state.gifts.length === 5);
        expect(bobView.gifts.filter((x: any) => x.submittedById !== null)).toHaveLength(1);
        expect(bobView.gifts.find((x: any) => x.submittedById === bob.id).description).toBe('Scented Candle');
        const othersInLobby = bobView.gifts.filter((x: any) => x.submittedById === null);
        expect(othersInLobby.every((x: any) => x.description === '' && x.id.startsWith('pending-'))).toBe(true);
        expect(othersInLobby.some((x: any) => [...giftIds.values()].includes(x.id))).toBe(false);

        // 3. Start Game (Explicit Turn Order)
        const turnOrder = [alice.id, bob.id, charlie.id, dave.id, eve.id];

        // (This scenario's steals count on three a gift.)
        alice.ws.send(JSON.stringify({ type: 'SET_STEALS_PER_GIFT', steals: 3 }));
        await waitForState(alice, s => s.stealsPerGift === 3);
        alice.ws.send(JSON.stringify({
            type: 'START_GAME',
            turnOrder
        }));

        await waitForTurn('Alice');

        // Privacy once playing: still no contents or giver for anyone else's wrapped gift.
        const bobPlaying = await waitForState(bob, (state) => state.status === 'PLAYING');
        expect(bobPlaying.gifts.find((x: any) => x.id === giftIds.get('Toy Car'))).toMatchObject({ description: '', submittedById: null });

        // 4. Execute "Max Chaos" Scenario

        // Move 1: Alice unwraps Toy Car
        alice.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: getGiftId('Toy Car') }));
        await waitForTurn('Bob');

        // Move 2: Bob unwraps Scented Candle
        bob.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: getGiftId('Scented Candle') }));
        await waitForTurn('Charlie');

        // Move 3: Charlie steals Toy Car (from Alice)
        charlie.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Toy Car') }));
        await waitForTurn('Alice'); // Alice is victim

        // Move 4: Alice steals Scented Candle (from Bob) - REVENGE
        alice.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Scented Candle') }));
        await waitForTurn('Bob'); // Bob is victim

        // Move 5: Bob steals Toy Car (from Charlie)
        bob.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Toy Car') }));
        await waitForTurn('Charlie'); // Charlie is victim

        // Move 6: Charlie steals Scented Candle (from Alice)
        charlie.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Scented Candle') }));
        await waitForTurn('Alice'); // Alice is victim

        // Move 7: Alice unwraps Fuzzy Socks
        alice.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: getGiftId('Fuzzy Socks') }));
        await waitForTurn('Dave'); // Next in order

        // Move 8: Dave steals Fuzzy Socks (from Alice)
        dave.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Fuzzy Socks') }));
        await waitForTurn('Alice'); // Alice is victim

        // Move 9: Alice unwraps Board Game
        alice.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: getGiftId('Board Game') }));
        await waitForTurn('Eve'); // Next in order

        // Move 10: Eve steals Board Game (from Alice)
        eve.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Board Game') }));
        await waitForTurn('Alice'); // Alice is victim

        // Move 11: Alice steals Toy Car (from Bob)
        // **FROZEN CHECKPOINT**
        alice.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Toy Car') }));
        await waitForTurn('Bob'); // Bob is victim

        // Move 12: Bob steals Fuzzy Socks (from Dave)
        bob.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Fuzzy Socks') }));
        await waitForTurn('Dave'); // Dave is victim

        // Move 13: Dave steals Scented Candle (from Charlie)
        // **FROZEN CHECKPOINT**
        dave.ws.send(JSON.stringify({ type: 'STEAL', giftId: getGiftId('Scented Candle') }));
        await waitForTurn('Charlie'); // Charlie is victim

        // Move 14: Charlie unwraps Coffee Mug
        charlie.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: getGiftId('Coffee Mug') }));

        // NEW: Wait for FINAL_STEAL phase and Pass
        await waitForState(alice, (state) => state.status === 'FINAL_STEAL');
        alice.ws.send(JSON.stringify({ type: 'PASS' }));

        // GAME OVER
        await waitForState(alice, (state) => state.status === 'ENDED');

        // 5. Assert Final State
        const finalState = alice.msgs[alice.msgs.length - 1].state;
        const findOwner = (item: string) => {
            const g = finalState.gifts.find((x: any) => x.description === item);
            const p = finalState.players.find((x: any) => x.id === g.ownerId);
            return p ? p.name : 'Unknown';
        };

        console.log("\n=== Final Distribution ===");
        finalState.gifts.forEach((g: any) => {
            console.log(`${g.description}: Owned by ${findOwner(g.description)} (Steals Left: ${g.stealsLeft})`);
        });

        expect(findOwner('Toy Car')).toBe('Alice');
        expect(findOwner('Fuzzy Socks')).toBe('Bob');
        expect(findOwner('Coffee Mug')).toBe('Charlie');
        expect(findOwner('Scented Candle')).toBe('Dave');
        expect(findOwner('Board Game')).toBe('Eve');

        const toyCar = finalState.gifts.find((g: any) => g.description === 'Toy Car');
        expect(toyCar.stealsLeft).toBe(0);

        const candle = finalState.gifts.find((g: any) => g.description === 'Scented Candle');
        expect(candle.stealsLeft).toBe(0);
    });

    it('should reject game start from non-admin players', async () => {
        const id = env.GAME_STATE.idFromName('test-game-admin-start');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        const coAdmin = await connect('CoAdmin');
        const guest = await connect('Guest');

        admin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A' })); admin.ws.send(JSON.stringify({ type: 'SET_READY' }));
        coAdmin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'B' })); coAdmin.ws.send(JSON.stringify({ type: 'SET_READY' }));
        guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'C' })); guest.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(admin.msgs)?.gifts ?? []).length === 3);

        guest.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => guest.msgs.some(m => m.type === 'ERROR' && /Only a host or co-host/.test(m.message)));
        const guestError = guest.msgs.find(m => m.type === 'ERROR');
        expect(guestError).toBeDefined();
        expect(guestError.message).toContain('Only a host or co-host');

        admin.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: coAdmin.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1).state.players.find((p: any) => p.name === 'CoAdmin').id, enabled: true }));
        await until(() => latestState(admin.msgs)?.players?.find((p: { name?: string; isCoAdmin?: boolean }) => p.name === 'CoAdmin')?.isCoAdmin);
        coAdmin.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latestState(coAdmin.msgs)?.status === 'PLAYING');
        const lastState = coAdmin.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        expect(lastState.status).toBe('PLAYING');
    });

    it('should allow only admin to assign co-admins', async () => {
        const id = env.GAME_STATE.idFromName('test-game-coadmin-management');
        const stub = env.GAME_STATE.get(id);

        const waitFor = async <T,>(fn: () => T | undefined | null, timeoutMs = 1000) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
                const v = fn();
                if (v) return v;
                await wait(25);
            }
            throw new Error('Timed out waiting for condition');
        };

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        const p2 = await connect('Player2');
        await connect('Player3');

        const stateWithP3 = await waitFor(() => {
            const s = latestState(admin.msgs);
            if (!s) return null;
            return s.players?.some((p: any) => p.name === 'Player3') ? s : null;
        });
        const p3Id = stateWithP3.players.find((p: any) => p.name === 'Player3')?.id;
        expect(p3Id).toBeDefined();

        p2.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: p3Id, enabled: true }));
        await until(() => p2.msgs.some(m => m.type === 'ERROR' && /Only the host can choose co-hosts/.test(m.message)));
        const unauthorized = p2.msgs.find(m => m.type === 'ERROR' && String(m.message).includes('Only the host can choose co-hosts'));
        expect(unauthorized).toBeDefined();

        admin.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: p3Id, enabled: true }));
        await waitFor(() => {
            const s = latestState(admin.msgs);
            const player3 = s?.players?.find((p: any) => p.name === 'Player3');
            return player3?.isCoAdmin ? s : null;
        });

        const beforeNoop = latestState(admin.msgs);
        const beforeNoopEvents = beforeNoop?.events?.filter((e: any) => e.type === 'CO_ADMIN_UPDATED').length ?? 0;
        const noopAt = admin.msgs.length;
        admin.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: p3Id, enabled: true }));
        await until(() => admin.msgs.length > noopAt);
        const afterNoop = latestState(admin.msgs);
        const afterNoopEvents = afterNoop?.events?.filter((e: any) => e.type === 'CO_ADMIN_UPDATED').length ?? 0;
        expect(afterNoopEvents).toBe(beforeNoopEvents);
    });

    it('should reclaim seat using player token while old socket is still active', async () => {
        const id = env.GAME_STATE.idFromName('test-game-token-reclaim');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const first = await connect('TokenUser');
        const joined = first.msgs.find(m => m.type === 'JOINED');
        expect(joined?.playerToken).toBeDefined();

        const second = await connect('TokenUser', joined.playerToken);
        const secondError = second.msgs.find(m => m.type === 'ERROR');
        expect(secondError).toBeUndefined();
        const secondJoined = second.msgs.find(m => m.type === 'JOINED');
        expect(secondJoined?.playerToken).toBe(joined.playerToken);

        const finalState = second.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        expect(finalState.players.filter((p: any) => p.name === 'TokenUser')).toHaveLength(1);
    });

    it('should reject duplicate active name joins', async () => {
        const id = env.GAME_STATE.idFromName('test-game-duplicate-name');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const c1 = await connect('Casey');
        expect(c1.msgs.some(m => m.type === 'STATE_UPDATE')).toBe(true);

        const c2 = await connect('Casey');
        const error = c2.msgs.find(m => m.type === 'ERROR');
        expect(error).toBeDefined();
        expect(error.message).toContain('already uses that name');
    });

    it('a disconnected player rejoins with their personal link, not by retyping the name', async () => {
        const id = env.GAME_STATE.idFromName('test-game-rejoin-name');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };
        let playerToken: string | undefined;

        const first = await connect('MobilePlayer');
        expect(first.msgs.some(m => m.type === 'STATE_UPDATE')).toBe(true);
        playerToken = first.msgs.find(m => m.type === 'JOINED').playerToken;
        first.ws.close();
        await until(async () => runInDurableObject(stub, async (instance: GameState) => {
            const sessions = Reflect.get(instance, 'sessions');
            return sessions instanceof Map && sessions.size === 0;
        }));

        // Typing the name again doesn't take the seat (anyone could do that)...
        const stranger = await (async () => { const t = playerToken; playerToken = undefined; const r = await connect('MobilePlayer'); playerToken = t; return r; })();
        expect(stranger.msgs.find(m => m.type === 'ERROR')?.message).toMatch(/already uses that name/);

        // ...the personal link (token) does, with no name needed.
        const second = await connect('');
        const error = second.msgs.find(m => m.type === 'ERROR');
        expect(error).toBeUndefined();

        const lastState = second.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1);
        expect(lastState).toBeDefined();
        expect(lastState.state.players.filter((p: any) => p.name === 'MobilePlayer')).toHaveLength(1);
    });

    it('should block same-name reclaim without token after game starts', async () => {
        const id = env.GAME_STATE.idFromName('test-game-midgame-name-reclaim-block');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        const guest = await connect('Guest');
        admin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A' })); admin.ws.send(JSON.stringify({ type: 'SET_READY' }));
        guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'B' })); guest.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(admin.msgs)?.gifts ?? []).length === 2);
        admin.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latestState(admin.msgs)?.status === 'PLAYING');

        const secondGuest = await connect('Guest');
        const error = secondGuest.msgs.find(m => m.type === 'ERROR');
        expect(error).toBeDefined();
        expect(String(error.message)).toContain('already playing');
    });

    it('should allow admin to release seat so same-name player can rejoin mid-game', async () => {
        const id = env.GAME_STATE.idFromName('test-game-admin-release-seat');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        const guest = await connect('Guest');
        admin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A' })); admin.ws.send(JSON.stringify({ type: 'SET_READY' }));
        guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'B' })); guest.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(admin.msgs)?.gifts ?? []).length === 2);
        admin.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latestState(admin.msgs)?.status === 'PLAYING');

        const state = admin.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        const guestId = state.players.find((p: any) => p.name === 'Guest')?.id;
        expect(guestId).toBeDefined();

        const releasedAt = admin.msgs.length;
        admin.ws.send(JSON.stringify({ type: 'RELEASE_SEAT', targetPlayerId: guestId }));
        await until(() => admin.msgs.length > releasedAt);

        const rejoin = await connect('Guest');
        const error = rejoin.msgs.find(m => m.type === 'ERROR');
        expect(error).toBeUndefined();
        const latest = rejoin.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        expect(latest.players.filter((p: any) => p.name === 'Guest')).toHaveLength(1);
    });

    it('should reject a second gift from the same player', async () => {
        const id = env.GAME_STATE.idFromName('test-game-single-gift-per-player');
        const stub = env.GAME_STATE.get(id);

        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => {
            msgs.push(JSON.parse(e.data as string));
        });

        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Solo' }));
        await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'First Gift' }));
        await until(() => (latestState(msgs)?.gifts ?? []).length === 1);
        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Second Gift' }));
        await until(() => msgs.some(m => m.type === 'ERROR' && /already added a gift/.test(m.message)));

        const error = msgs.find(m => m.type === 'ERROR' && String(m.message).includes('already added a gift'));
        expect(error).toBeDefined();

        const lastState = msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        expect(lastState.gifts).toHaveLength(1);
    });

    it('should reject lobby/game actions from unjoined sockets', async () => {
        const id = env.GAME_STATE.idFromName('test-game-unjoined-actions');
        const stub = env.GAME_STATE.get(id);

        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => {
            msgs.push(JSON.parse(e.data as string));
        });

        ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Should Fail' }));
        await until(() => msgs.some(m => m.type === 'ERROR' && /Your connection to this game ended/.test(m.message)));
        const error = msgs.find(m => m.type === 'ERROR');
        expect(error).toBeDefined();
        expect(String(error.message)).toContain('Your connection to this game ended');
    });

    it('should reject start when lobby is not ready', async () => {
        const id = env.GAME_STATE.idFromName('test-game-start-not-ready');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        await connect('Guest');
        admin.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => admin.msgs.some(m => m.type === 'ERROR' && /Every player must add a gift/.test(m.message)));

        const error = admin.msgs.find(m => m.type === 'ERROR' && String(m.message).includes('Every player must add a gift'));
        expect(error).toBeDefined();
    });

    it('should reject unwrap attempts out of turn', async () => {
        const id = env.GAME_STATE.idFromName('test-game-out-of-turn-unwrap');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const p1 = await connect('P1');
        const p2 = await connect('P2');

        p1.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'G1' })); p1.ws.send(JSON.stringify({ type: 'SET_READY' }));
        p2.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'G2' })); p2.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(p1.msgs)?.gifts ?? []).length === 2);
        p1.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [p1.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1).state.players.find((p: any) => p.name === 'P1').id, p2.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1).state.players.find((p: any) => p.name === 'P2').id] }));
        await until(() => latestState(p1.msgs)?.status === 'PLAYING');

        const state = p1.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1).state;
        const wrappedGiftId = state.gifts.find((g: any) => !g.ownerId).id;
        const activePlayer = state.players.find((p: any) => p.id === state.activePlayerId).name;
        const notActive = activePlayer === 'P1' ? p2 : p1;

        const unwrapAt = notActive.msgs.length;
        notActive.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: wrappedGiftId }));
        await until(() => notActive.msgs.length > unwrapAt);
        const after = p1.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1).state;
        const giftAfter = after.gifts.find((g: any) => g.id === wrappedGiftId);
        expect(giftAfter.ownerId).toBeNull();
    });

    it('off turn, players can look at the table but not shake or pick up gifts', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-look-dont-touch'));
        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => msgs.push(JSON.parse(e.data as string)));
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };
        const p1 = await connect('P1');
        const p2 = await connect('P2');
        p1.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'G1' })); p1.ws.send(JSON.stringify({ type: 'SET_READY' }));
        p2.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'G2' })); p2.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(p1.msgs)?.gifts ?? []).length === 2);
        const [p1Id, p2Id] = ['P1', 'P2'].map(n => latestState(p1.msgs).players.find((p: any) => p.name === n).id);
        p1.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: [p1Id, p2Id] }));
        await until(() => latestState(p1.msgs)?.activePlayerId === p1Id);
        const state = latestState(p1.msgs);
        expect(state.activePlayerId).toBe(p1Id);
        const [giftA, giftB] = state.gifts.filter((g: any) => !g.ownerId).map((g: any) => g.id);
        const presence = (kind: string, extra: Record<string, unknown> = {}) =>
            JSON.stringify({ type: 'PRESENCE', kind, pointer: 'mouse', p: [0, 1, 0], ...extra });
        const pose = (id: string) => ({ id, p: [0.5, 0.2, 0.5], q: [0, 0, 0, 1], rest: true });
        const relayed = (msgs: any[], kind: string) => msgs.filter(m => m.type === 'PRESENCE' && m.kind === kind);

        // P2 is waiting: shaking is refused, and picking a gift up or moving it never reaches P1.
        p2.ws.send(JSON.stringify({ type: 'SHAKE', giftId: giftA }));
        p2.ws.send(presence('grab', { giftId: giftA }));
        p2.ws.send(presence('hold', { giftId: giftA, poses: [pose(giftA)] }));
        p2.ws.send(presence('drop', { giftId: giftA, poses: [pose(giftA)] }));
        // Looking is fine: P2's pointer and taps still show.
        p2.ws.send(presence('tap'));
        await until(() => p2.msgs.some(m => m.type === 'ERROR' && /only on your turn/.test(m.message)) && relayed(p1.msgs, 'tap').length === 1);
        expect(p2.msgs.some(m => m.type === 'ERROR' && /only on your turn/.test(m.message))).toBe(true);
        expect(p2.msgs.some(m => m.type === 'SHAKE_RESULT')).toBe(false);
        expect(p1.msgs.some(m => m.type === 'GIFT_SHAKEN')).toBe(false);
        for (const kind of ['grab', 'hold', 'drop']) expect(relayed(p1.msgs, kind)).toHaveLength(0);
        expect(relayed(p1.msgs, 'tap')).toHaveLength(1);

        // P1's turn: they can shake and handle gifts, and P2 sees it.
        p1.ws.send(JSON.stringify({ type: 'SHAKE', giftId: giftA }));
        p1.ws.send(presence('grab', { giftId: giftA }));
        await until(() => p1.msgs.some(m => m.type === 'SHAKE_RESULT' && m.giftId === giftA) && relayed(p2.msgs, 'grab').length === 1);
        expect(p1.msgs.some(m => m.type === 'SHAKE_RESULT' && m.giftId === giftA)).toBe(true);
        expect(p2.msgs.some(m => m.type === 'GIFT_SHAKEN' && m.giftId === giftA)).toBe(true);
        expect(relayed(p2.msgs, 'grab')).toHaveLength(1);

        // P1 unwraps, so it's P2's turn. A gift still in P1's hand may land, but P1 can't pick up another.
        p1.ws.send(JSON.stringify({ type: 'UNWRAP', giftId: giftB }));
        await until(() => latestState(p1.msgs)?.activePlayerId === p2Id);
        expect(latestState(p1.msgs).activePlayerId).toBe(p2Id);
        const grabAt = p1.msgs.length;
        p1.ws.send(presence('drop', { giftId: giftA, poses: [pose(giftA)] }));
        p1.ws.send(presence('grab', { giftId: giftA }));
        await until(() => relayed(p2.msgs, 'drop').length === 1 && p1.msgs.length > grabAt);
        expect(relayed(p2.msgs, 'drop')).toHaveLength(1);
        expect(relayed(p2.msgs, 'grab')).toHaveLength(1); // still only the one from P1's turn
    });

    it('should reject admin-only force actions for non-admins', async () => {
        const id = env.GAME_STATE.idFromName('test-game-force-action-authz');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const admin = await connect('Admin');
        const guest = await connect('Guest');

        admin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'GA' })); admin.ws.send(JSON.stringify({ type: 'SET_READY' }));
        guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'GB' })); guest.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(admin.msgs)?.gifts ?? []).length === 2);
        admin.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latestState(admin.msgs)?.status === 'PLAYING');

        guest.ws.send(JSON.stringify({ type: 'FORCE_NEXT_TURN' }));
        guest.ws.send(JSON.stringify({ type: 'FORCE_END_GAME' }));
        await until(() => guest.msgs.some(m => m.type === 'ERROR' && /Only a host or co-host/.test(m.message)));
        const forceErrors = guest.msgs.filter(m => m.type === 'ERROR' && String(m.message).includes('Only a host or co-host'));
        expect(forceErrors.length).toBeGreaterThanOrEqual(1);
    });

    it('should invalidate old socket actions after token reclaim', async () => {
        const id = env.GAME_STATE.idFromName('test-game-old-socket-after-reclaim');
        const stub = env.GAME_STATE.get(id);

        const connect = async (name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => {
                msgs.push(JSON.parse(e.data as string));
            });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs };
        };

        const first = await connect('TokenUser');
        const token = first.msgs.find(m => m.type === 'JOINED')?.playerToken;
        expect(token).toBeDefined();
        const second = await connect('TokenUser', token);

        // The server closed the replaced socket; newer runtimes refuse to send on it at all.
        const staleAt = second.msgs.length;
        try {
            first.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Old Socket Gift' }));
        } catch {
            // Expected: the old socket is closed.
        }
        await until(() => second.msgs.length > staleAt || first.msgs.some(m => m.type === 'ERROR'));

        second.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Current Socket Gift' }));
        await until(() => latestState(second.msgs)?.gifts?.some((g: { description?: string }) => g.description === 'Current Socket Gift'));
        const latest = second.msgs.filter(m => m.type === 'STATE_UPDATE').at(-1)?.state;
        expect(latest.gifts.some((g: any) => g.description === 'Current Socket Gift')).toBe(true);
        expect(latest.gifts.some((g: any) => g.description === 'Old Socket Gift')).toBe(false);
    });
    it('answers heartbeats automatically (no wake-up needed)', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-heartbeat'));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'PING' }));
        await until(() => msgs.some(m => m.type === 'PONG'));
        expect(msgs).toContainEqual({ type: 'PONG' });
    });

    it('keeps players connected and in their seats across real hibernation', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-hibernation'));
        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
        };
        const sleepy = await connect('Sleepy');
        const dozy = await connect('Dozy');
        expect(sleepy.id).toBeDefined();
        expect(dozy.id).toBeDefined();

        // Evict the object: in-memory state is wiped, the WebSockets stay open (hibernated).
        await evictDurableObject(stub);

        // An existing socket can still act as its player...
        sleepy.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'Still here' }));
        await until(() => latestState(sleepy.msgs)?.gifts?.some((g: { description?: string; submittedById?: string }) => g.description === 'Still here' && g.submittedById === sleepy.id) && latestState(dozy.msgs)?.gifts?.length === 1);
        const mine = latestState(sleepy.msgs);
        expect(mine.gifts.some((g: any) => g.description === 'Still here' && g.submittedById === sleepy.id)).toBe(true);
        expect([...mine.connectedPlayerIds].sort()).toEqual([sleepy.id, dozy.id].sort());

        // ...and the other hibernated socket still receives the update (with the contents hidden).
        const theirs = latestState(dozy.msgs);
        expect(theirs.gifts).toHaveLength(1);
        expect(theirs.gifts[0]).toMatchObject({ description: '', submittedById: null });
    });

    it('router rejects bad game IDs and non-WebSocket requests', async () => {
        expect((await SELF.fetch('http://localhost/health')).status).toBe(200);
        expect((await SELF.fetch('http://localhost/ws/game/abc1234')).status).toBe(426);
        const bad = await SELF.fetch('http://localhost/ws/game/../../x', { headers: { Upgrade: 'websocket' } });
        expect([400, 404]).toContain(bad.status);
        const tooLong = await SELF.fetch('http://localhost/ws/game/abcdefghijk', { headers: { Upgrade: 'websocket' } });
        expect(tooLong.status).toBe(400);
        const ok = await SELF.fetch('http://localhost/ws/game/ABC1234', { headers: { Upgrade: 'websocket' } });
        expect(ok.status).toBe(101);
        ok.webSocket?.accept();
        ok.webSocket?.close();
    });
    it('does not reschedule the expiry alarm in the past while a player is still connected', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-alarm-no-loop'));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Idler' }));
        await until(async () => runInDurableObject(stub, async (instance: GameState) => instance.game.players.size === 1));

        await runInDurableObject(stub, async (instance: GameState, state: DurableObjectState) => {
            const anyInstance = instance as any;
            anyInstance.expiresAt = Date.now() - 60_000; // long idle, tab still open
            await instance.alarm();
            expect(anyInstance.expiresAt).toBeGreaterThan(Date.now());
            const next = await state.storage.getAlarm();
            expect(next).not.toBeNull();
            expect(next!).toBeGreaterThan(Date.now() + 60_000);
            expect(instance.game.players.size).toBe(1); // not expired
        });
    });

    it('keeps an idle room for four weeks, but a demo for only a day', async () => {
        const DAY = 24 * 60 * 60 * 1000;
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-idle-window'));
        const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
        const ws = resp.webSocket!;
        ws.accept();
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Planner' }));
        await until(async () => runInDurableObject(stub, async (instance: GameState) => instance.game.players.size === 1));

        await runInDurableObject(stub, async (instance: GameState, state: DurableObjectState) => {
            const left = (instance as any).expiresAt - Date.now();
            expect(left).toBeGreaterThan(27.9 * DAY);
            expect(left).toBeLessThanOrEqual(28 * DAY);
            // Nothing else is due in a quiet lobby, so the alarm sits at the expiry.
            const alarm = await state.storage.getAlarm();
            expect(alarm).toBe((instance as any).expiresAt);
        });

        ws.send(JSON.stringify({ type: 'START_DEMO' }));
        await until(async () => runInDurableObject(stub, async (instance: GameState) => instance.demoMode === true));
        await runInDurableObject(stub, async (instance: GameState) => {
            expect(instance.demoMode).toBe(true);
            const left = (instance as any).expiresAt - Date.now();
            expect(left).toBeGreaterThan(0.9 * DAY);
            expect(left).toBeLessThanOrEqual(DAY);
        });
        ws.close();
    });

    it('rejects a malformed turn order without half-starting the game', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-bad-turn-order'));
        const connect = async (name: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
        };
        const a = await connect('A');
        const b = await connect('B');
        a.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'GA' })); a.ws.send(JSON.stringify({ type: 'SET_READY' }));
        b.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'GB' })); b.ws.send(JSON.stringify({ type: 'SET_READY' }));
        await until(() => (latestState(a.msgs)?.gifts ?? []).length === 2);

        // Junk order: not an array at all. The game still starts cleanly with every player once.
        a.ws.send(JSON.stringify({ type: 'START_GAME', turnOrder: 'nope' }));
        await until(() => latestState(a.msgs)?.status === 'PLAYING');
        const state = latestState(a.msgs);
        expect(state.status).toBe('PLAYING');
        expect([...state.turnOrder].sort()).toEqual([a.id, b.id].sort());
        expect(state.turnOrder).toContain(state.activePlayerId);
    });
    describe('abuse protection', () => {
        const open = async (stub: DurableObjectStub, name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            const joined = msgs.find(m => m.type === 'JOINED');
            return { ws, msgs, id: joined?.playerId as string, token: joined?.playerToken as string };
        };
        const startTwoPlayerGame = async (gameName: string) => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(gameName));
            const admin = await open(stub, 'Admin');
            const guest = await open(stub, 'Guest');
            admin.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A' })); admin.ws.send(JSON.stringify({ type: 'SET_READY' }));
            guest.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'B' })); guest.ws.send(JSON.stringify({ type: 'SET_READY' }));
            await until(() => (latestState(admin.msgs)?.gifts ?? []).length === 2);
            admin.ws.send(JSON.stringify({ type: 'START_GAME' }));
            await until(() => latestState(admin.msgs)?.status === 'PLAYING');
            return { stub, admin, guest };
        };

        it('rate-limits action spam from one socket', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-rate-limit'));
            const spammer = await open(stub, 'Spammer');
            for (let i = 0; i < 60; i++) {
                spammer.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: 'nobody', enabled: true }));
            }
            await until(() => spammer.msgs.some(m => m.type === 'ERROR' && /too many actions/i.test(m.message)));
            const errors = spammer.msgs.filter(m => m.type === 'ERROR');
            expect(errors.some(m => /too many actions/i.test(m.message))).toBe(true);
            // Rejections are throttled too: far fewer error replies than messages sent.
            expect(errors.length).toBeLessThan(30);
        });

        it('rejects oversized and non-JSON messages', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-bad-messages'));
            const p = await open(stub, 'Sender');
            p.ws.send('x'.repeat(10_000));
            await until(() => p.msgs.at(-1)?.type === 'ERROR' && p.msgs.at(-1)?.message === 'Message rejected.');
            expect(p.msgs.at(-1)).toEqual({ type: 'ERROR', message: 'Message rejected.' });
            await wait(1100); // error replies are throttled to one per second
            const rejectedAt = p.msgs.length;
            p.ws.send('not json');
            await until(() => p.msgs.length > rejectedAt && p.msgs.at(-1)?.message === 'Message rejected.');
            expect(p.msgs.at(-1)).toEqual({ type: 'ERROR', message: 'Message rejected.' });
        });

        it('does not let someone take a disconnected player\'s seat by name mid-game', async () => {
            const { stub, guest } = await startTwoPlayerGame('test-game-seat-by-name');
            guest.ws.close();
            await until(async () => runInDurableObject(stub, async (instance: GameState) => {
                const sessions = Reflect.get(instance, 'sessions');
                return sessions instanceof Map && !sessions.has(guest.id);
            }));
            const impostor = await open(stub, 'Guest');
            expect(impostor.id).toBeUndefined();
            expect(impostor.msgs.find(m => m.type === 'ERROR')?.message).toMatch(/already playing/);

            // The real player, with their token, gets back in.
            const back = await open(stub, 'Guest', guest.token);
            expect(back.id).toBe(guest.id);
        });

        it('lets an admin release a disconnected seat once, and retires the old token', async () => {
            const { stub, admin, guest } = await startTwoPlayerGame('test-game-release-offline');
            guest.ws.close();
            await until(async () => runInDurableObject(stub, async (instance: GameState) => {
                const sessions = Reflect.get(instance, 'sessions');
                return sessions instanceof Map && !sessions.has(guest.id);
            }));
            const releasedAt = admin.msgs.length;
            admin.ws.send(JSON.stringify({ type: 'RELEASE_SEAT', targetPlayerId: guest.id }));
            await until(() => admin.msgs.length > releasedAt);

            const newDevice = await open(stub, 'Guest');
            expect(newDevice.id).toBe(guest.id);
            expect(newDevice.token).toBeDefined();
            expect(newDevice.token).not.toBe(guest.token);

            // The old device's token no longer works, and the release was single-use.
            newDevice.ws.close();
            await until(async () => runInDurableObject(stub, async (instance: GameState) => {
                const sessions = Reflect.get(instance, 'sessions');
                return sessions instanceof Map && !sessions.has(newDevice.id);
            }));
            const oldDevice = await open(stub, 'Guest', guest.token);
            expect(oldDevice.id).toBeUndefined();
        });
    });
    describe('review regressions', () => {
        const open = async (stub: DurableObjectStub, name: string, playerToken?: string) => {
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name, playerToken }));
            await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'));
            const joined = msgs.find(m => m.type === 'JOINED');
            return { ws, msgs, id: joined?.playerId as string, token: joined?.playerToken as string };
        };

        it('waking up past the expiry time does not wipe a game that players still have open', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-wake-past-expiry'));
            const a = await open(stub, 'Idler');
            await runInDurableObject(stub, async (instance: GameState) => {
                const inst = instance as any;
                inst.expiresAt = Date.now() - 1000;
                await inst.persistMeta();
                await inst.ctx.storage.setAlarm(Date.now() + 100_000);
            });
            await evictDurableObject(stub); // hibernate: the socket stays open
            await runDurableObjectAlarm(stub);
            await runInDurableObject(stub, async (instance: GameState) => {
                const inst = instance as any;
                expect(inst.game.players.size).toBe(1);
                expect([...inst.sessions.keys()]).toEqual([a.id]);
                expect(inst.expiresAt).toBeGreaterThan(Date.now());
            });
        });

        it('nobody can take a disconnected seat (even the host\'s) by typing its name; links keep working', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-takeover-token'));
            const host = await open(stub, 'Host');
            const alice = await open(stub, 'Alice');
            alice.ws.close();
            host.ws.close();
            await until(async () => runInDurableObject(stub, async (instance: GameState) => {
                const sessions = Reflect.get(instance, 'sessions');
                return sessions instanceof Map && sessions.size === 0;
            }));
            const keeper = await open(stub, 'Keeper'); // someone stays so the lobby isn't empty
            for (const name of ['alice', 'HOST']) {
                const mallory = await open(stub, name);
                expect(mallory.id).toBeUndefined();
                expect(mallory.msgs.find(m => m.type === 'ERROR').message).toMatch(/already uses that name/);
            }
            expect(latestState(keeper.msgs).adminId).toBe(host.id);
            expect((await open(stub, '', alice.token)).id).toBe(alice.id);
            expect((await open(stub, '', host.token)).id).toBe(host.id);
        });

        it('a co-admin cannot release the host seat', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-coadmin-release-host'));
            const host = await open(stub, 'Host');
            const co = await open(stub, 'Co');
            host.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: co.id, enabled: true }));
            await until(() => latestState(host.msgs)?.players?.find((p: { id?: string; isCoAdmin?: boolean }) => p.id === co.id)?.isCoAdmin);
            co.ws.send(JSON.stringify({ type: 'RELEASE_SEAT', targetPlayerId: host.id }));
            await until(() => /host seat/.test(co.msgs.filter(m => m.type === 'ERROR').at(-1)?.message ?? ''));
            expect(co.msgs.filter(m => m.type === 'ERROR').at(-1)?.message).toMatch(/host seat/);
            expect(latestState(host.msgs).connectedPlayerIds).toContain(host.id);
        });

        it('mid-game, a valid token rejoins its own seat even with a retyped name, and strangers cannot join', async () => {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('test-game-retyped-name'));
            const host = await open(stub, 'Host');
            const bob = await open(stub, 'Bob');
            host.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'A' })); host.ws.send(JSON.stringify({ type: 'SET_READY' }));
            bob.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: 'B' })); bob.ws.send(JSON.stringify({ type: 'SET_READY' }));
            await until(() => (latestState(host.msgs)?.gifts ?? []).length === 2);
            host.ws.send(JSON.stringify({ type: 'START_GAME' }));
            await until(() => latestState(host.msgs)?.status === 'PLAYING');
            bob.ws.close();
            await until(async () => runInDurableObject(stub, async (instance: GameState) => {
                const sessions = Reflect.get(instance, 'sessions');
                return sessions instanceof Map && !sessions.has(bob.id);
            }));

            const back = await open(stub, 'Bobby', bob.token);
            expect(back.id).toBe(bob.id);

            const stranger = await open(stub, 'Carol');
            expect(stranger.id).toBeUndefined();
            expect(stranger.msgs.find(m => m.type === 'ERROR')?.message).toMatch(/started already/);
            expect(latestState(host.msgs).players).toHaveLength(2);
        });
    });
});
