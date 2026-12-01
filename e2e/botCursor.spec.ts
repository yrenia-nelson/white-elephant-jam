import { test, expect, type Page } from '@playwright/test';

// In a demo, a bot's pointer moves like a person's: it drifts at its seat while its turn starts,
// travels smoothly to the gifts it thinks about (many small steps, not a jump), and taps to move.
const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';

/** Where a bot's pointer is on screen, every 50 ms for a while. */
async function track(page: Page, name: string, ms: number) {
    return page.evaluate(async ([who, total]) => {
        const out: Array<{ x: number; y: number; holding: boolean } | null> = [];
        for (let t = 0; t < total; t += 50) {
            const el = document.querySelector<HTMLElement>(`[data-testid="remote-cursor"][data-player-name="${who}"]`);
            out.push(el ? { x: parseFloat(el.style.left), y: parseFloat(el.style.top), holding: el.dataset.holding === 'true' } : null);
            await new Promise(r => setTimeout(r, 50));
        }
        return out;
    }, [name, ms] as const);
}

for (const scheme of ['light', 'dark'] as const) {
    test(`a demo bot's pointer reaches for gifts and taps to move (${scheme})`, async ({ page }) => {
        test.setTimeout(60000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width: 1280, height: 860 });
        // What the bots think, as the server says it (when, and about which gift).
        const thoughts: Array<{ playerId: string; giftId: string | null; at: number }> = [];
        page.on('websocket', ws => ws.on('framereceived', f => {
            const m = typeof f.payload === 'string' && f.payload.startsWith('{"type":"BOT_THINKING"') ? JSON.parse(f.payload) : null;
            if (m) thoughts.push({ playerId: m.playerId, giftId: m.giftId, at: Date.now() });
        }));
        await page.goto('/');
        await page.fill(PLAYER_NAME_INPUT, 'Robin');
        await page.getByTestId('demo-play').click();
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

        // Bots go first. The one up shows its pointer before it says anything, drifting at its seat.
        const cursor = page.locator('[data-testid="remote-cursor"]').first();
        await expect(cursor).toBeVisible({ timeout: 10000 });
        expect(thoughts).toHaveLength(0);
        const name = (await cursor.getAttribute('data-player-name'))!;
        expect(name).not.toBe('Robin');
        const idle = (await track(page, name, 600)).filter(Boolean);
        expect(new Set(idle.map(p => `${p!.x.toFixed(1)},${p!.y.toFixed(1)}`)).size).toBeGreaterThanOrEqual(4);

        // It thinks about a gift: the pointer travels there in many small steps (not a jump).
        await expect.poll(() => thoughts.length, { timeout: 15000 }).toBeGreaterThan(0);
        expect(thoughts[0].giftId).toBeTruthy();
        const path = (await track(page, name, 1000)).filter(Boolean) as Array<{ x: number; y: number }>;
        const steps = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.y - path[i].y));
        const travelled = steps.reduce((a, b) => a + b, 0);
        expect(travelled).toBeGreaterThan(30);
        expect(steps.filter(s => s > 1).length).toBeGreaterThanOrEqual(4);
        expect(Math.max(...steps)).toBeLessThan(travelled * 0.6);
        await page.screenshot({ path: `test-results/bot-cursor-${scheme}.png` });

        // And it taps where it makes its move.
        await expect(page.locator(`[data-testid="tap-ripple"][data-player-id="${thoughts[0].playerId}"]`).first()).toBeAttached({ timeout: 20000 });
    });
}
