import { test, expect } from '@playwright/test';

// In a demo, a bot's pointer moves like a person's: it drifts at its seat while its turn starts,
// travels smoothly to the gifts it thinks about (many small steps, not a jump), and taps to move.
const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';

type Sample = { t: number; id: string; x: number; y: number };

for (const scheme of ['light', 'dark'] as const) {
    test(`a demo bot's pointer reaches for gifts and taps to move (${scheme})`, async ({ page }) => {
        test.setTimeout(90000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: 1280, height: 860 });
        // Where every pointer on the table is, every 40 ms, from the start (recorded in the page, so
        // a busy machine can't make the test miss the trip).
        await page.addInitScript(() => {
            const log: Sample[] = [];
            (window as unknown as { cursorLog: Sample[] }).cursorLog = log;
            setInterval(() => {
                for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="remote-cursor"]'))) {
                    log.push({ t: performance.now(), id: el.dataset.playerId!, x: parseFloat(el.style.left), y: parseFloat(el.style.top) });
                }
            }, 40);
        });
        // What the bots think, as the server says it.
        const thoughts: Array<{ playerId: string; giftId: string | null }> = [];
        page.on('websocket', ws => ws.on('framereceived', f => {
            const m = typeof f.payload === 'string' && f.payload.startsWith('{"type":"BOT_THINKING"') ? JSON.parse(f.payload) : null;
            if (m) thoughts.push({ playerId: m.playerId, giftId: m.giftId });
        }));
        await page.goto('/');
        await page.fill(PLAYER_NAME_INPUT, 'Robin');
        await page.getByTestId('demo-play').click();
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

        // Bots go first: the one up shows its pointer, thinks about a gift, and taps where it moves.
        await expect(page.locator('[data-testid="remote-cursor"]').first()).toBeVisible({ timeout: 10000 });
        await expect.poll(() => thoughts.length, { timeout: 15000 }).toBeGreaterThan(0);
        const bot = thoughts[0].playerId;
        expect(thoughts[0].giftId).toBeTruthy();
        // (It looks over two or three gifts first: ~15 s here, longer on CI.)
        await expect(page.locator(`[data-testid="tap-ripple"][data-player-id="${bot}"]`).first()).toBeAttached({ timeout: 45000 });
        await page.screenshot({ path: `test-results/bot-cursor-${scheme}.png` });

        const log = (await page.evaluate(() => (window as unknown as { cursorLog: Sample[] }).cursorLog)).filter(s => s.id === bot);
        expect(log.length).toBeGreaterThan(12);
        // While it waits it drifts (it isn't parked on one spot).
        const firstSecond = log.filter(s => s.t - log[0].t < 1000);
        expect(new Set(firstSecond.map(s => `${s.x.toFixed(1)},${s.y.toFixed(1)}`)).size).toBeGreaterThanOrEqual(4);
        // Its longest trip in any one second: made of many small steps, none of them most of the way.
        // (A step only counts as a jump between samples taken close together: on a starved machine the
        // 40 ms sampler can miss half a second, and that gap isn't a jump on screen.)
        const steps = log.slice(1).map((s, i) => ({ t: s.t, d: Math.hypot(s.x - log[i].x, s.y - log[i].y), dt: s.t - log[i].t }));
        let best = { length: 0, moving: 0, biggest: 0 };
        for (const start of steps) {
            const window = steps.filter(s => s.t >= start.t && s.t - start.t < 1000);
            const length = window.reduce((a, s) => a + s.d, 0);
            if (length > best.length) best = { length, moving: window.filter(s => s.d > 1).length, biggest: Math.max(0, ...window.filter(s => s.dt <= 100).map(s => s.d)) };
        }
        expect(best.length).toBeGreaterThan(40);
        // (Three: a starved CI runner can skip samples, so a busy second can have only that many. No
        // step being half the trip, checked next, is what rules out a jump.)
        expect(best.moving).toBeGreaterThanOrEqual(3);
        expect(best.biggest).toBeLessThan(best.length * 0.5);
    });
}
