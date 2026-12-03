import { SELF, env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { PROTOCOL } from '../shared/version';

// The debug route: a game's whole stored state, for whoever holds the DEBUG_TOKEN secret
// (set to 'test-debug-token' in vitest.config.ts).
describe('debug route', () => {
    const get = (id: string, token?: string) =>
        SELF.fetch(`http://localhost/debug/game/${id}`, token === undefined ? {} : { headers: { Authorization: `Bearer ${token}` } });

    it('refuses anyone without the token', async () => {
        expect((await get('dbgroom')).status).toBe(401);
        expect((await get('dbgroom', 'wrong')).status).toBe(401);
        expect((await get('dbgroom', 'test-debug-token-and-more')).status).toBe(401);
    });

    it('refuses a malformed game ID', async () => {
        expect((await get('nope', 'test-debug-token')).status).toBe(400);
    });

    it('returns everything the game stored, seat tokens included, never cached', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('dbgroo2'));
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Ann' }));
        for (const start = Date.now(); !msgs.some(m => m.type === 'JOINED') && Date.now() - start < 3000;) await new Promise(r => setTimeout(r, 10));
        const token = msgs.find(m => m.type === 'JOINED')?.playerToken;
        expect(token).toBeTruthy();

        const res = await get('dbgroo2', 'test-debug-token');
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        const body: any = await res.json();
        expect(body.id).toBe('dbgroo2');
        expect(JSON.stringify(body.stored.game_state.game)).toContain('Ann');
        expect(JSON.stringify(body.stored.game_state.playerTokens)).toContain(token);
        expect(typeof body.alarmAt).toBe('string');
        expect(body.sockets).toBe(1);
        ws.close();
    });

    it("tells today's AI calls against the daily cap, only with the token", async () => {
        expect((await SELF.fetch('http://localhost/debug/ai')).status).toBe(401);
        const res = await SELF.fetch('http://localhost/debug/ai', { headers: { Authorization: 'Bearer test-debug-token' } });
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        const body: any = await res.json();
        expect(body.day).toBe(new Date().toISOString().slice(0, 10));
        expect(typeof body.used).toBe('number');
        expect(typeof body.limit).toBe('number');
    });
});
