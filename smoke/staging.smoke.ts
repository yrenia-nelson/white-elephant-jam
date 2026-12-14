import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp } from '../e2e/lobby';
import { tryStealFromTable, tryUnwrapFromTable } from '../e2e/tableActions';
import { STAGING_URL } from './playwright.config';

/**
 * Staging smoke: three people play one whole real game on the deployed staging Worker, with a shop
 * link (a real link preview, fetched by Cloudflare), a reconnect mid-game and a quiet spell. (Heartbeats
 * don't wake the Durable Object, but during play its presence alarm does, every 20 s, so this checks
 * the game survives idle wake-ups; it can't prove the object hibernated in between.)
 * Then a practice game, whose countdown and bots run on
 * Durable Object alarms. It prints what it measured ([smoke] lines): latency, wake-up, alarm timing,
 * what the shop and Workers AI said.
 *
 * Run: npm run smoke:staging (STAGING_URL to point elsewhere, SMOKE_LINK for a different shop link,
 * SMOKE_IDLE_MS for the quiet spell).
 */

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const SHOP_LINK = process.env.SMOKE_LINK || 'https://www.amazon.com/dp/B0BZYCJK89';
const IDLE_MS = Number(process.env.SMOKE_IDLE_MS || 30_000);
const STAGING_HOST = new URL(STAGING_URL).host;

type Frames = { pings: number[]; rtts: number[]; messages: { at: number; data: Record<string, unknown> }[] };

/** Watches a page's game socket(s): heartbeat round trips and every message from the server. */
function watchSocket(page: Page): Frames {
    const f: Frames = { pings: [], rtts: [], messages: [] };
    page.on('websocket', ws => {
        expect(new URL(ws.url()).host).toBe(STAGING_HOST); // never production
        ws.on('framesent', fr => { if (String(fr.payload) === '{"type":"PING"}') f.pings.push(Date.now()); });
        ws.on('framereceived', fr => {
            const text = String(fr.payload);
            if (text === '{"type":"PONG"}') {
                const sent = f.pings.shift();
                if (sent) f.rtts.push(Date.now() - sent);
                return;
            }
            try { f.messages.push({ at: Date.now(), data: JSON.parse(text) }); } catch { /* not JSON */ }
        });
    });
    return f;
}

async function person(browser: Browser, name: string, gameId?: string) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const frames = watchSocket(page);
    await page.goto(gameId ? `/?game=${gameId}` : '/');
    await page.fill(PLAYER_NAME_INPUT, name);
    await page.click(gameId ? 'button:has-text("Join"):not([data-testid="demo-as-guest"])' : 'button:has-text("Create New Game")');
    await expect(page.locator(LOBBY_TITLE)).toBeVisible({ timeout: 45_000 });
    return { context, page, frames, name };
}

/** Stays on staging: the page never moved itself to the production domain. */
const onStaging = (page: Page) => expect(new URL(page.url()).host).toBe(STAGING_HOST);

const median = (xs: number[]) => xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN;

/** One move by whoever is up (unwrap first, so the game stays short); the name of who moved. */
async function playOneMove(people: { page: Page; name: string }[]): Promise<string | null> {
    for (const p of people) {
        const up = await p.page.getByTestId('turn-label').filter({ hasText: /Your Turn!|Final Choice!/ }).isVisible();
        if (!up) continue;
        const keep = p.page.getByRole('button', { name: /Keep My Gift/i });
        if (await keep.isVisible().catch(() => false)) {
            await keep.click({ timeout: 5000 }).catch(() => {});
            return p.name;
        }
        if (await tryUnwrapFromTable(p.page) || await tryStealFromTable(p.page)) return p.name;
    }
    return null;
}

test('three people play a whole game on staging, with a shop link, a reconnect and a quiet spell', async ({ browser }) => {
    const people: Awaited<ReturnType<typeof person>>[] = [];
    try {
        const t0 = Date.now();
        people.push(await person(browser, 'Ana'));
        const coldJoinMs = Date.now() - t0;
        const gameId = new URL(people[0].page.url()).searchParams.get('game')!;
        await onStaging(people[0].page);
        people.push(await person(browser, 'Ben', gameId));
        people.push(await person(browser, 'Cy', gameId));
        const [ana, ben, cy] = people;

        // A real shop link: the Worker fetches the page from Cloudflare's network.
        const linkAt = Date.now();
        await ana.page.fill(GIFT_INPUT, SHOP_LINK);
        await expect(ana.page.getByTestId('gift-link')).toHaveValue(SHOP_LINK);
        await expect.poll(() => ana.frames.messages.some(m => m.data.type === 'LINK_PREVIEW'), { timeout: 45_000, message: 'the link preview answers (with or without a product)' }).toBe(true);
        const preview = ana.frames.messages.find(m => m.data.type === 'LINK_PREVIEW')!;
        console.log(`[smoke] link preview for ${SHOP_LINK} in ${preview.at - linkAt}ms: title=${JSON.stringify(preview.data.title)} photo=${preview.data.photo ? 'yes' : 'no'} wrap=${JSON.stringify(preview.data.wrap ?? null)}`);
        // Whatever the shop said, the gift needs a name to go on the pile.
        if (!(await ana.page.locator(GIFT_INPUT).inputValue()).trim()) await ana.page.fill(GIFT_INPUT, 'Something from a shop');
        await ana.page.click('button:has-text("Add to Pile")');
        await readyUp(ana.page);

        // A gift our own icon rules may not know: Workers AI may suggest one.
        await ben.page.fill(GIFT_INPUT, 'a hand-thrown ceramic ramen bowl');
        await ben.page.waitForTimeout(3000);
        await ben.page.click('button:has-text("Add to Pile")');
        await readyUp(ben.page);
        await cy.page.fill(GIFT_INPUT, 'wool socks');
        await cy.page.click('button:has-text("Add to Pile")');
        await readyUp(cy.page);
        const ai = ben.frames.messages.filter(m => m.data.type === 'ICON_SUGGESTION' || m.data.type === 'WRAP_SUGGESTION');
        console.log(`[smoke] Workers AI answers: ${ai.map(m => `${m.data.type}=${JSON.stringify(m.data.icons ?? m.data.wrap ?? null)}`).join(' ') || 'none'}`);

        // A real lobby starts automatically after everyone is ready.
        await expect(ana.page.getByTestId('lobby-countdown')).toBeVisible();
        for (const p of people) await expect(p.page.getByTestId('table-view')).toBeVisible({ timeout: 45_000 });

        // Two moves, then Cy reloads mid-game (a real reconnect: the seat comes back from storage).
        let moves = 0;
        const moveLatencies: number[] = [];
        const move = async () => {
            const deadline = Date.now() + 60_000;
            const before = people.map(p => p.frames.messages.length);
            while (Date.now() < deadline) {
                const at = Date.now();
                if (await playOneMove(people)) {
                    moves++;
                    // How long until everyone else hears about it.
                    await expect.poll(() => people.every((p, i) => p.frames.messages.slice(before[i]).some(m => m.data.type === 'STATE_UPDATE')), { timeout: 30_000 }).toBe(true);
                    moveLatencies.push(Math.max(...people.map((p, i) => p.frames.messages.slice(before[i]).find(m => m.data.type === 'STATE_UPDATE')!.at)) - at);
                    return;
                }
                await people[0].page.waitForTimeout(250);
            }
            throw new Error('Nobody could move for a minute');
        };
        await move();
        await move();

        const reloadAt = Date.now();
        await cy.page.reload();
        await expect(cy.page.getByTestId('table-view')).toBeVisible({ timeout: 45_000 });
        // The rail initially lists only upcoming players. Cy may already have played.
        const rail = cy.page.getByTestId('rail-players');
        const expand = rail.getByTestId('rail-players-toggle');
        if (await expand.isVisible()) await expand.click();
        await expect(rail.locator('[data-testid="player-row"][data-player-name="Cy"]', { hasText: '(You)' })).toBeVisible();
        console.log(`[smoke] reconnect after reload: back at the table in ${Date.now() - reloadAt}ms`);

        // A quiet spell: nobody acts. Heartbeats are answered without waking the Durable Object; only
        // its presence alarm (every 20 s) does. The next move must find the game exactly where it was.
        const quietStateCount = ana.frames.messages.filter(m => m.data.type === 'STATE_UPDATE').length;
        await ana.page.waitForTimeout(IDLE_MS);
        const wakeAt = Date.now();
        await move();
        console.log(`[smoke] after ${IDLE_MS}ms quiet (${ana.frames.messages.filter(m => m.data.type === 'STATE_UPDATE').length - quietStateCount - 1} state updates during it): first move heard everywhere in ${moveLatencies.at(-1)}ms (move loop ${Date.now() - wakeAt}ms)`);

        // Play it out.
        const end = Date.now() + 150_000;
        while (Date.now() < end && !(await ana.page.getByText('The Exchange is Complete!').isVisible().catch(() => false))) {
            await move().catch(async e => {
                if (!(await ana.page.getByText('The Exchange is Complete!').isVisible().catch(() => false))) throw e;
            });
        }
        for (const p of people) await expect(p.page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 30_000 });
        for (const p of people) await onStaging(p.page);

        const rtts = people.flatMap(p => p.frames.rtts);
        console.log(`[smoke] ${moves} moves; first page load to lobby ${coldJoinMs}ms; move heard by everyone: median ${median(moveLatencies)}ms, max ${Math.max(...moveLatencies)}ms; heartbeat round trip: median ${median(rtts)}ms over ${rtts.length}`);
    } finally {
        await Promise.all(people.map(p => p.context.close()));
    }
});

test('a practice game on staging: the countdown and the bots run on Durable Object alarms', async ({ browser }) => {
    const context: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
        const page = await context.newPage();
        const frames = watchSocket(page);
        await page.goto('/');
        await page.getByTestId('demo-as-guest').click();
        await expect(page.locator(LOBBY_TITLE)).toBeVisible({ timeout: 45_000 });
        await onStaging(page);
        await page.fill(GIFT_INPUT, 'a jar of fancy pickles');
        const addedAt = Date.now();
        await page.click('button:has-text("Add to Pile")');
        await readyUp(page);
        await expect(page.getByTestId('demo-countdown')).toBeVisible();
        const startsAt = frames.messages.map(m => (m.data.state as { demoLobby?: { startsAt?: number | null }; serverNow?: number } | undefined))
            .find(s => s?.demoLobby?.startsAt);
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 60_000 });
        const startedAt = Date.now();
        const planned = startsAt?.demoLobby?.startsAt && startsAt.serverNow ? startsAt.demoLobby.startsAt - startsAt.serverNow : NaN;
        console.log(`[smoke] practice countdown: planned ${planned}ms from the first countdown update, game on screen ${startedAt - addedAt}ms after the gift went in`);

        // Bots take their turns from alarms: two gifts open, at least one by a bot (ours when we're up).
        const tableAt = Date.now();
        const deadline = tableAt + 90_000;
        while ((await page.getByTestId('table-opened-gift').count()) < 2) {
            expect(Date.now(), 'the bots keep playing').toBeLessThan(deadline);
            if (await page.getByTestId('turn-label').filter({ hasText: 'Your Turn!' }).isVisible()) await tryUnwrapFromTable(page);
            await page.waitForTimeout(500);
        }
        console.log(`[smoke] practice: two gifts open ${Date.now() - tableAt}ms after the table appeared`);
    } finally {
        await context.close();
    }
});
