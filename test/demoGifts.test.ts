import { env, runInDurableObject } from 'cloudflare:test';
import { PROTOCOL } from '../shared/version';
import { describe, it, expect } from 'vitest';
import type { GameState } from '../worker/gameState';
import { GIFT_ICONS } from '../shared/giftIcons';

// The demo's gifts are real products: each has its Amazon link and photo (shown when it's opened;
// the ones added for big tables have neither),
// an icon from the picker, and the full wrapping (size, shape, weight and sound).
describe('demo gifts', () => {
    it('are real Amazon products with photos', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('demo-gifts'));
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: 'Host' }));
        for (let i = 0; i < 300 && !msgs.some(m => m.type === 'JOINED'); i++) await new Promise(r => setTimeout(r, 10));
        ws.send(JSON.stringify({ type: 'START_DEMO', seats: 24 }));
        for (let i = 0; i < 300 && !msgs.some(m => m.state?.status === 'PLAYING'); i++) await new Promise(r => setTimeout(r, 10));

        const gifts = await runInDurableObject(stub, async (instance: GameState) => (instance as any).game.gifts as any[]);
        expect(gifts.length).toBeGreaterThan(3);
        const icons = new Set(GIFT_ICONS.map(([icon]) => icon));
        // 24 seats: at least the 12 original bots' gifts and yours are real listings.
        expect(gifts.filter(g => g.link).length).toBeGreaterThanOrEqual(12);
        for (const g of gifts) {
            // The bots added for big tables have no link (not checked against a real listing); any that does is real.
            if (g.link !== undefined || g.photo !== undefined) {
                expect(g.link).toMatch(/^https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}$/);
                expect(g.photo).toMatch(/^https:\/\/m\.media-amazon\.com\/images\/I\/\S+\.jpg$/);
            }
            expect(icons.has(g.icon)).toBe(true);
            expect(g.wrap).toEqual(expect.objectContaining({ size: expect.any(String), shape: expect.any(String), weight: expect.any(String), sound: expect.any(String) }));
        }
        ws.close();
    });
});
