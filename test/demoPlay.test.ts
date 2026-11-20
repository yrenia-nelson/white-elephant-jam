import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';

// Whole demo games, with the server's clock under the test's control: bots think out loud before
// every move, and they steal from each other (not only from the person playing).
describe('demo bots at the table', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(10);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const MOVES = new Set(['UNWRAPPED', 'STOLEN', 'SWAPPED', 'PASSED_FINAL']);

    it('think it over before every move, and steal from each other', async () => {
        let botFromBot = 0;
        let thoughts = 0;
        let botMoves = 0;
        for (let round = 0; round < 3; round++) {
            const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName(`demo-play-${round}`));
            const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
            const ws = resp.webSocket!;
            ws.accept();
            const msgs: any[] = [];
            ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
            ws.send(JSON.stringify({ type: 'JOIN', name: 'Host' }));
            await until(() => msgs.some(m => m.type === 'JOINED'));
            const me = msgs.find(m => m.type === 'JOINED').playerId as string;
            ws.send(JSON.stringify({ type: 'START_DEMO' }));
            await until(() => latest(msgs)?.status === 'PLAYING');

            let clock = Date.now();
            await runInDurableObject(stub, async (instance: GameState) => { (instance as any).now = () => clock; });
            for (let step = 0; step < 300 && latest(msgs)?.status !== 'ENDED'; step++) {
                const s = latest(msgs);
                const n = msgs.length;
                if (s.activePlayerId === me) {
                    // The person plays plainly: unwrap if they can, else keep their gift.
                    const wrapped = s.gifts.find((g: any) => !g.isUnwrapped);
                    const stealable = s.gifts.find((g: any) => g.isUnwrapped && g.ownerId && g.ownerId !== me && g.stealsLeft > 0);
                    ws.send(JSON.stringify(s.status === 'FINAL_STEAL' ? { type: 'PASS' }
                        : wrapped ? { type: 'UNWRAP', giftId: wrapped.id } : { type: 'STEAL', giftId: stealable.id }));
                } else {
                    clock += 2500; // past the bot's next beat
                    await runDurableObjectAlarm(stub);
                }
                await until(() => msgs.length > n, 1000);
            }
            expect(latest(msgs).status).toBe('ENDED');

            // Every bot move came after that bot shared a thought on that turn.
            const bots = new Set(latest(msgs).players.filter((p: any) => p.isBot).map((p: any) => p.id));
            const thought = new Set<string>();
            const seen = new Set<string>();
            for (const m of msgs) {
                if (m.type === 'BOT_THINKING') {
                    expect(bots.has(m.playerId)).toBe(true);
                    expect(m.line.length).toBeGreaterThan(2);
                    thought.add(m.playerId);
                    thoughts++;
                }
                if (m.type !== 'STATE_UPDATE') continue;
                for (const e of m.state.events) {
                    if (seen.has(e.id)) continue;
                    seen.add(e.id);
                    if (!MOVES.has(e.type) || !bots.has(e.actorId)) continue;
                    botMoves++;
                    expect(thought.has(e.actorId)).toBe(true);
                    thought.delete(e.actorId);
                    if (e.type === 'STOLEN' && [...bots].some(b => e.message.endsWith(`from ${m.state.players.find((p: any) => p.id === b)?.name}.`))) botFromBot++;
                }
            }
        }
        expect(botMoves).toBeGreaterThan(10);
        expect(thoughts).toBeGreaterThanOrEqual(botMoves);
        expect(botFromBot).toBeGreaterThan(0);
    }, 60_000);
});
