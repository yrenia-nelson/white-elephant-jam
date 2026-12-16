import { test, expect, type Page } from '@playwright/test';
import { tryStealFromTable, tryUnwrapFromTable } from './tableActions';

/**
 * Boomerang mode in the demos: the front page's "in boomerang mode" box plays the demo that way (after
 * everyone's turn, play comes back the other way, and everyone gets one more move: Steal or Keep, and
 * whoever's robbed goes next),
 * and with it off the demo is the standard game it always was. Each runs a whole demo to the end. The
 * first pass is hurried along with the host's Pick now (the bots' own play there is covered elsewhere);
 * on the way back the bots play for themselves.
 */

type GiftLite = { id: string; ownerId: string | null; isUnwrapped: boolean; stealsLeft: number };
type StateLite = {
    status: string;
    activePlayerId: string | null; turnStartedAt: number;
    gifts: GiftLite[];
    events: { type: string; actorId: string | null; steal?: { wayBack?: true; swap?: true } }[];
    players: { id: string; name: string; isBot?: boolean }[];
    boomerang?: boolean;
    reversePass?: { order: string[]; index: number } | null;
};
type WejWindow = Window & { __wejNet: { send: (m: unknown) => void; lastState?: StateLite; me?: string } };
const lastState = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.lastState ?? null);
const meOf = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.me ?? null);
const rawSend = (page: Page, msg: unknown) => page.evaluate(m => (window as unknown as WejWindow).__wejNet.send(m), msg);

for (const boomerang of [true, false]) {
    test(`a demo ${boomerang ? 'in boomerang mode reaches and finishes the way back' : 'with boomerang mode off is the standard game'}`, async ({ browser }) => {
        test.setTimeout(420_000);
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        await ctx.addInitScript(() => { (window as unknown as { __wejNet: unknown }).__wejNet = {}; });
        const page = await ctx.newPage();
        const shot = (name: string) => page.screenshot({ path: `test-results/boomerang/${boomerang ? 'on' : 'off'}-${name}.png` });
        try {
            await page.goto('/');
            const box = page.getByTestId('demo-boomerang');
            await expect(box).not.toBeChecked(); // off unless you ask for it
            // (The switch's radios are hidden behind their labels: press the label, as a person does.)
            if (boomerang) {
                await page.locator('label').filter({ has: box }).click();
                await expect(box).toBeChecked();
            }
            await shot('front-page');
            await page.getByTestId('demo-play').click();
            await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 20_000 });
            const me = await meOf(page);
            expect(me).toBeTruthy();

            // The rules say which game this is.
            await page.getByTestId('how-it-works').first().click();
            const dialog = page.getByTestId('how-it-works-dialog');
            await expect(dialog).toContainText(boomerang ? 'play comes back the other way' : 'Last word');
            if (boomerang) await expect(dialog).not.toContainText('Last word');
            await page.keyboard.press('Escape');

            let sawMoment = false, sawArcs = false, sawWayBackLabel = false, sawWayBackOrder = false, iSwappedOrKept = false;
            let lastPick = '';
            for (const start = Date.now(); Date.now() - start < 360_000;) {
                const s = await lastState(page);
                if (!s) { await page.waitForTimeout(200); continue; }
                expect(!!s.boomerang).toBe(boomerang);
                if (s.status === 'ENDED') break;
                if (await page.getByTestId('boomerang-moment').isVisible().catch(() => false)) {
                    if (!sawMoment) {
                        await shot('moment');
                        // Other players' pointers and taps draw under the Boomerang! window, never over its words.
                        const layers = await page.evaluate(() => {
                            const z = (el: Element) => Number(getComputedStyle(el).zIndex) || 0;
                            const pointers = Array.from(document.querySelectorAll('[data-testid="remote-cursor"],[data-testid="tap-ripple"]'));
                            const card = document.querySelector('[data-testid="boomerang-moment"]');
                            return { top: Math.max(0, ...pointers.map(z)), card: card ? z(card) : 0 };
                        });
                        expect(layers.top).toBeLessThan(layers.card);
                    }
                    sawMoment = true;
                }
                const wayBack = s.status === 'FINAL_STEAL' && !!s.reversePass;
                if (wayBack) {
                    // Quick looks only: a missing element must not hold the loop up.
                    const label = (await page.getByTestId('turn-label').first().textContent({ timeout: 1000 }).catch(() => '')) ?? '';
                    if (/Steal or Keep/.test(label)) sawWayBackLabel = true;
                    if (await page.getByTestId('turn-order').getByText('Way back').first().isVisible().catch(() => false)) sawWayBackOrder = true;
                    // A steal on the way back flies its gifts past each other at the table (boomerang arcs).
                    if (!sawArcs && s.events.some(e => e.type === 'SWAPPED' && e.steal?.wayBack)) {
                        const arcs = await page.getByTestId('table-canvas').getAttribute('data-swap-arcs', { timeout: 1000 }).catch(() => null);
                        sawArcs = /\S+ \S+/.test(arcs ?? '');
                    }
                }
                if (s.activePlayerId === me) {
                    if (s.status === 'PLAYING') {
                        if (!(await tryUnwrapFromTable(page))) await tryStealFromTable(page);
                    } else if (wayBack) {
                        // Your move on the way back (or your answer to a steal): steal if you can, else keep.
                        await page.waitForTimeout(800);
                        await shot('your-move');
                        const did = await tryStealFromTable(page);
                        if (!did) await page.getByRole('button', { name: 'Keep My Gift' }).click({ timeout: 3000 }).catch(() => undefined);
                        iSwappedOrKept = true;
                        await shot('after-your-move');
                    } else {
                        await page.getByRole('button', { name: 'Keep My Gift' }).click({ timeout: 3000 }).catch(() => undefined);
                    }
                    await page.waitForTimeout(500);
                    continue;
                }
                // A bot's turn in the first pass: hurry it along (once per turn). On the way back, and
                // on the standard game's last word, the bots choose for themselves.
                if (s.status === 'PLAYING' && s.activePlayerId) {
                    const key = `${s.activePlayerId}:${s.events.length}`;
                    if (key !== lastPick) {
                        lastPick = key;
                        await rawSend(page, { type: 'PICK_NOW', targetPlayerId: s.activePlayerId, turnStartedAt: s.turnStartedAt });
                    }
                }
                await page.waitForTimeout(300);
            }

            const end = await lastState(page);
            expect(end?.status).toBe('ENDED');
            await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 30_000 });
            await shot('end');
            const types = end!.events.map(e => e.type);
            if (boomerang) {
                expect(types).toContain('BOOMERANG');
                expect(sawMoment).toBe(true);
                expect(sawWayBackLabel).toBe(true);
                expect(sawWayBackOrder).toBe(true);
                // The whole way back was played (at most one keep a turn: steals chain), and it finished.
                const pass = end!.reversePass!;
                expect(pass.index).toBe(pass.order.length);
                const back = end!.events.slice(types.indexOf('BOOMERANG') + 1).filter(e => e.type === 'SWAPPED' || e.type === 'PASSED_FINAL');
                expect(back.length).toBeGreaterThan(0);
                expect(back.filter(e => e.type === 'PASSED_FINAL').length).toBeLessThanOrEqual(pass.order.length);
                // Bots moved on the way back too, by themselves.
                const bots = new Set(end!.players.filter(p => p.isBot).map(p => p.id));
                expect(back.some(e => bots.has(e.actorId ?? ''))).toBe(true);
                // Steals on the way back carry their facts, and fly past each other at the table (boomerang arcs).
                const swaps = back.filter(e => e.type === 'SWAPPED');
                if (swaps.length) {
                    expect(swaps.every(e => e.steal?.wayBack && e.steal.swap)).toBe(true);
                    expect(sawArcs).toBe(true);
                }
                // You had your move, unless nothing was left for you to steal.
                if (pass.order.includes(me!)) expect(iSwappedOrKept || !back.some(e => e.actorId === me)).toBe(true);
            } else {
                expect(types).not.toContain('BOOMERANG');
                expect(end!.reversePass ?? null).toBeNull();
                expect(sawMoment).toBe(false);
                // The standard ending: the first player's last word (a swap or a keep) ended it.
                expect(types.some(t => t === 'SWAPPED' || t === 'PASSED_FINAL')).toBe(true);
            }
        } finally {
            await ctx.close();
        }
    });
}

// A real game: the host picks boomerang mode in the lobby's Host tools with the same switch as the
// front page's, and everyone else sees it in the rules and Game details. Players get no switch.
test('a host turns boomerang mode on in the lobby with the Standard / Boomerang switch', async ({ browser }) => {
    test.setTimeout(60_000);
    const contexts = await Promise.all([
        browser.newContext({ viewport: { width: 390, height: 844 } }),
        browser.newContext({ viewport: { width: 1100, height: 900 } }),
    ]);
    try {
        const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
        await host.goto('/');
        await host.fill('input[placeholder="e.g. Jolly Nick"]', 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator('h2:has-text("Game Lobby")')).toBeVisible();
        await guest.goto(host.url());
        await guest.fill('input[placeholder="e.g. Jolly Nick"]', 'Sam');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator('h2:has-text("Game Lobby")')).toBeVisible();

        const standard = host.getByTestId('game-mode-standard'), boomerang = host.getByTestId('game-mode-boomerang');
        await expect(standard).toBeChecked(); // the standard game unless the host picks otherwise
        await expect(host.getByTestId('game-mode-note')).toContainText('Everyone takes one turn');
        await expect(guest.getByTestId('game-mode-boomerang')).toHaveCount(0);

        const settings = host.getByTestId('game-rules-settings');
        await settings.scrollIntoViewIfNeeded();
        await host.locator('label').filter({ has: boomerang }).click();
        await expect(boomerang).toBeChecked();
        await expect(host.getByTestId('game-mode-note')).toContainText('play comes back the other way');
        await expect(guest.getByTestId('details-boomerang')).toBeVisible();
        await expect(guest.getByTestId('lobby-rules')).toContainText('play comes back the other way');
        // It fits a phone's width.
        const box = (await settings.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        await host.getByTestId('lobby-host-tools').screenshot({ path: test.info().outputPath('lobby-boomerang-phone.png') });

        // And back.
        await host.locator('label').filter({ has: standard }).click();
        await expect(standard).toBeChecked();
        await expect(guest.getByTestId('details-boomerang')).toHaveCount(0);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
