import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { tryStealFromTable, tryUnwrapFromTable, unwrapFromTable } from './tableActions';

/**
 * Real-network trouble, made repeatable: each browser context gets its own lag, jitter, held-back
 * messages and dropped connections through the dev-only socket hook (src/context/testNet.ts, set up
 * with `window.__wejNet`). Every test ends by checking that all screens agree on the same game.
 */

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

type Net = { outMs?: number; outJitterMs?: number; inMs?: number; inJitterMs?: number };
const FAST: Net = {};
const MID: Net = { outMs: 120, outJitterMs: 150, inMs: 120, inJitterMs: 150 };
const SLOW: Net = { outMs: 350, outJitterMs: 400, inMs: 350, inJitterMs: 400 };

type GiftLite = { id: string; ownerId: string | null; isUnwrapped: boolean; stealsLeft: number };
type EventLite = { type: string; message: string; actorId: string | null };
type StateLite = {
    status: string;
    activePlayerId: string | null; turnStartedAt: number;
    turnOrder: string[];
    gifts: GiftLite[];
    events: EventLite[];
    players: { id: string; name: string }[];
    demoLobby?: { startsAt: number | null; readyIds?: string[] } | null;
};
type WejWindow = Window & { __wejNet: Net & {
    drop: () => void; hold: (ms: number) => void; send: (m: unknown) => void;
    lastState?: StateLite; me?: string; errors?: { code?: string; message?: string }[]; opened?: number;
} };

async function newPlayerContext(browser: Browser, net: Net): Promise<{ ctx: BrowserContext; page: Page }> {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(cfg => { (window as unknown as { __wejNet: unknown }).__wejNet = { ...cfg }; }, net);
    return { ctx, page: await ctx.newPage() };
}

const lastState = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.lastState ?? null);
const errorsOf = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.errors ?? []);
const openedOf = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.opened ?? 0);
const drop = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.drop());
const hold = (page: Page, ms: number) => page.evaluate(m => (window as unknown as WejWindow).__wejNet.hold(m), ms);
const rawSend = (page: Page, msg: unknown) => page.evaluate(m => (window as unknown as WejWindow).__wejNet.send(m), msg);
const meOf = (page: Page) => page.evaluate(() => (window as unknown as WejWindow).__wejNet.me ?? null);

/** The parts of the game every screen must agree on. */
function summary(s: StateLite | null) {
    if (!s) return null;
    return JSON.stringify({
        status: s.status,
        active: s.activePlayerId,
        // In the lobby each screen sees only its own gift; the rest are placeholders ("pending-N").
        gifts: s.status === 'LOBBY' ? s.gifts.length : [...s.gifts].sort((a, b) => a.id.localeCompare(b.id)).map(g => [g.id, g.ownerId, g.isUnwrapped, g.stealsLeft]),
        events: s.events.length,
    });
}

/** Waits until every page has received the same game, and returns it. */
async function converged(pages: Page[], timeout = 20000): Promise<StateLite> {
    let all: (string | null)[] = [];
    try {
        await expect.poll(async () => {
            all = await Promise.all(pages.map(async p => summary(await lastState(p))));
            return all.every(s => s !== null && s === all[0]);
        }, { timeout, message: 'every screen ends with the same game' }).toBe(true);
    } catch (e) {
        console.log('[lag] screens disagree:\n' + all.join('\n'));
        throw e;
    }
    return (await lastState(pages[0]))!;
}

/** Types a name on the landing page. (A cold dev server can reload the page once while it warms up.) */
async function enterName(page: Page, name: string, button: string) {
    await expect(async () => {
        await page.fill(PLAYER_NAME_INPUT, name);
        await expect(page.locator(button).first()).toBeEnabled({ timeout: 1000 });
    }).toPass({ timeout: 30000 });
    await page.locator(button).first().click();
}

type Table = { contexts: BrowserContext[]; pages: Page[]; names: string[] };

async function openTable(browser: Browser, players: [string, Net][]): Promise<Table> {
    const t: Table = { contexts: [], pages: [], names: players.map(p => p[0]) };
    let gameId = '';
    for (const [i, [name, net]] of players.entries()) {
        const { ctx, page } = await newPlayerContext(browser, net);
        t.contexts.push(ctx);
        t.pages.push(page);
        await page.goto(i === 0 ? '/' : `/?game=${gameId}`);
        await enterName(page, name, i === 0 ? 'button:has-text("Create New Game")' : 'button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible({ timeout: 15000 });
        if (i === 0) gameId = (page.url().match(/game=([^&]+)/) || [])[1] ?? '';
    }
    for (const [i, page] of t.pages.entries()) {
        await page.fill(GIFT_INPUT, `Gift from ${t.names[i]}`);
        await page.click('button:has-text("Add to Pile")');
        await readyUp(page);
    }
    await startGame(t.pages[0]);
    for (const page of t.pages) await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
    return t;
}

const closeAll = (t: { contexts: BrowserContext[] }) => Promise.all(t.contexts.map(c => c.close()));
const idOf = (s: StateLite, name: string) => s.players.find(p => p.name === name)!.id;
const pageOf = (t: Table, s: StateLite, playerId: string | null) => t.pages[t.names.indexOf(s.players.find(p => p.id === playerId)!.name)];

/** The active player unwraps from the pile, and the move lands everywhere. */
async function activeUnwraps(t: Table): Promise<StateLite> {
    const before = await converged(t.pages);
    await unwrapFromTable(pageOf(t, before, before.activePlayerId), 20000);
    await expect.poll(async () => (await lastState(t.pages[0]))?.events.length ?? 0, { timeout: 15000 }).toBeGreaterThan(before.events.length);
    return converged(t.pages);
}

/** Its own turn banner shows on a page exactly when the server says it's that player's turn. */
async function expectTurnBannersMatch(t: Table, s: StateLite) {
    for (const [i, page] of t.pages.entries()) {
        const mine = s.activePlayerId === idOf(s, t.names[i]);
        // "Final Choice!" on the last turn.
        const banner = page.getByText(/^(Your Turn!|Final Choice!)$/);
        if (mine) await expect(banner.first()).toBeVisible({ timeout: 10000 });
        else await expect(banner).toHaveCount(0, { timeout: 10000 });
    }
}

const countEvents = (s: StateLite, type: string) => s.events.filter(e => e.type === type).length;
const moveCount = (s: StateLite) => countEvents(s, 'UNWRAPPED') + countEvents(s, 'STOLEN');

/** Waits for a move to land, then long enough for any duplicate to land too, and for all screens to agree. */
async function settledAfterMove(t: Table, movesBefore: number): Promise<StateLite> {
    await expect.poll(async () => moveCount((await lastState(t.pages[0]))!), { timeout: 15000 }).toBeGreaterThan(movesBefore);
    await t.pages[0].waitForTimeout(2500); // the slowest screen's lag, several times over
    return converged(t.pages);
}

test.describe('Under real-network lag', () => {
    test.describe.configure({ timeout: 120_000 });

    test('two players go for the same gift at once: exactly one steal happens, every screen agrees', async ({ browser }) => {
        const t = await openTable(browser, [['Hana', FAST], ['Ivo', MID], ['Jun', SLOW], ['Kit', MID]]);
        try {
            // Two gifts open, so the third player has something to steal.
            await activeUnwraps(t);
            const s = await activeUnwraps(t);
            const thief = s.activePlayerId!;
            const thiefPage = pageOf(t, s, thief);
            const target = s.gifts.find(g => g.isUnwrapped && g.ownerId !== thief)!;
            // Someone who isn't up, whose screen (they think) still lets them steal.
            const rivalName = t.names.find(n => idOf(s, n) !== thief && idOf(s, n) !== target.ownerId)!;
            const rivalPage = t.pages[t.names.indexOf(rivalName)];
            const stolenBefore = countEvents(s, 'STOLEN');

            // The same instant: the thief's own two sends (a double tap) and the rival's.
            await Promise.all([
                rawSend(thiefPage, { type: 'STEAL', giftId: target.id }),
                rawSend(thiefPage, { type: 'STEAL', giftId: target.id }),
                rawSend(rivalPage, { type: 'STEAL', giftId: target.id }),
            ]);

            const after = await settledAfterMove(t, moveCount(s));
            expect(countEvents(after, 'STOLEN') - stolenBefore).toBe(1);
            const gift = after.gifts.find(g => g.id === target.id)!;
            expect(gift.ownerId).toBe(thief);
            expect(gift.stealsLeft).toBe(target.stealsLeft - 1);
            // The victim is up, and only their screen says so.
            expect(after.activePlayerId).toBe(target.ownerId);
            await expectTurnBannersMatch(t, after);
            // The rival's attempt and the double tap are silently ignored (no ERROR comes back).
            // Recorded, not asserted on: see the report in the commit.
            console.log('[lag] steal race errors: thief', JSON.stringify(await errorsOf(thiefPage)), 'rival', JSON.stringify(await errorsOf(rivalPage)));
        } finally {
            await closeAll(t);
        }
    });

    test('the active player and the host act at the same moment: one move for that turn', async ({ browser }) => {
        const t = await openTable(browser, [['Hana', MID], ['Ivo', SLOW], ['Jun', FAST]]);
        try {
            let s = await activeUnwraps(t);
            if (s.activePlayerId === idOf(s, 'Hana')) s = await activeUnwraps(t);
            const up = s.activePlayerId!;
            const upPage = pageOf(t, s, up);
            const movesBefore = countEvents(s, 'UNWRAPPED') + countEvents(s, 'STOLEN');
            await Promise.all([
                tryStealFromTable(upPage).then(ok => ok || tryUnwrapFromTable(upPage)),
                rawSend(t.pages[0], { type: 'PICK_NOW', targetPlayerId: up, turnStartedAt: s.turnStartedAt }),
            ]);
            const after = await settledAfterMove(t, movesBefore);
            expect(countEvents(after, 'UNWRAPPED') + countEvents(after, 'STOLEN') - movesBefore).toBe(1);
            await expectTurnBannersMatch(t, after);
        } finally {
            await closeAll(t);
        }
    });

    test('a click that lands after the turn moved on is ignored, and the screen catches up', async ({ browser }) => {
        const t = await openTable(browser, [['Hana', FAST], ['Ivo', MID], ['Jun', MID]]);
        try {
            let s = await converged(t.pages);
            if (s.activePlayerId === idOf(s, 'Hana')) s = await activeUnwraps(t);
            const late = s.activePlayerId!;
            const latePage = pageOf(t, s, late);
            await expect(latePage.getByText('Your Turn!')).toBeVisible();
            const movesBefore = countEvents(s, 'UNWRAPPED') + countEvents(s, 'STOLEN');

            // Their screen hears nothing for 4 seconds, while the host picks for them.
            await hold(latePage, 4000);
            await rawSend(t.pages[0], { type: 'PICK_NOW', targetPlayerId: late, turnStartedAt: s.turnStartedAt });
            await expect.poll(async () => (await lastState(t.pages[0]))?.activePlayerId, { timeout: 10000 }).not.toBe(late);
            // Still their turn on their screen: they unwrap, too late.
            await expect(latePage.getByText('Your Turn!')).toBeVisible();
            expect(await tryUnwrapFromTable(latePage)).toBe(true);

            const after = await converged(t.pages);
            expect(countEvents(after, 'UNWRAPPED') + countEvents(after, 'STOLEN') - movesBefore).toBe(1);
            expect(after.gifts.filter(g => g.ownerId === late)).toHaveLength(1);
            await expectTurnBannersMatch(t, after);
            // Nothing left half-done on the late screen: no error banner stuck, the pile still tappable.
            await expect(latePage.locator('[role="status"]', { hasText: /could not|went wrong|not connected/i })).toHaveCount(0);
            console.log('[lag] late click errors:', JSON.stringify(await errorsOf(latePage)));
        } finally {
            await closeAll(t);
        }
    });

    test('dropping the connection mid-unwrap and mid-steal: everyone reconnects and agrees', async ({ browser }) => {
        const t = await openTable(browser, [['Hana', FAST], ['Ivo', MID], ['Jun', SLOW]]);
        try {
            // Mid-unwrap: the unwrapper and a watcher both lose their connection during the reveal.
            const s0 = await converged(t.pages);
            const unwrapper = pageOf(t, s0, s0.activePlayerId);
            const watcher = t.pages.find(p => p !== unwrapper)!;
            const openedBefore = await Promise.all([unwrapper, watcher].map(openedOf));
            await unwrapFromTable(unwrapper, 20000);
            await expect(watcher.getByTestId('unwrap-reveal')).toBeVisible({ timeout: 10000 });
            await Promise.all([drop(unwrapper), drop(watcher)]);
            await expect.poll(() => openedOf(watcher), { timeout: 15000 }).toBeGreaterThan(openedBefore[1]);
            await expect.poll(() => openedOf(unwrapper), { timeout: 15000 }).toBeGreaterThan(openedBefore[0]);
            let s = await converged(t.pages);
            expect(countEvents(s, 'UNWRAPPED')).toBe(1);
            // The reveal finishes (or is dropped), never stuck on screen.
            for (const p of t.pages) await expect(p.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 15000 });
            await expectTurnBannersMatch(t, s);

            // Mid-steal: the next player steals; the victim drops while the burglar is on screen.
            const thiefPage = pageOf(t, s, s.activePlayerId);
            const victimId = s.gifts.find(g => g.isUnwrapped)!.ownerId!;
            const victimPage = pageOf(t, s, victimId);
            const victimOpened = await openedOf(victimPage);
            expect(await tryStealFromTable(thiefPage)).toBe(true);
            await expect(victimPage.getByTestId('steal-reveal')).toBeVisible({ timeout: 10000 }); // mid-steal: its ceremony is playing
            await drop(victimPage);
            await expect.poll(() => openedOf(victimPage), { timeout: 15000 }).toBeGreaterThan(victimOpened);
            s = await converged(t.pages);
            expect(countEvents(s, 'STOLEN')).toBe(1);
            expect(s.activePlayerId).toBe(victimId);
            await expectTurnBannersMatch(t, s);
        } finally {
            await closeAll(t);
        }
    });

    test('going fully offline and coming back', async ({ browser, browserName }) => {
        // Playwright's WebKit, set offline, keeps an open WebSocket going (the "offline" page still got the move).
        test.skip(browserName === 'webkit', "Playwright's WebKit doesn't take an open socket offline");
        const t = await openTable(browser, [['Hana', FAST], ['Ivo', MID], ['Jun', FAST], ['Kit', MID]]);
        try {
            let s = await converged(t.pages);
            // Last in the turn order: two moves happen while they're away, neither of them theirs.
            const offlineIdx = t.names.findIndex(n => idOf(s, n) === s.turnOrder.at(-1));
            const offline = t.pages[offlineIdx];
            const others = t.pages.filter(p => p !== offline);
            const opened = await openedOf(offline);
            await t.contexts[offlineIdx].setOffline(true);
            const openedBeforeDrop = await openedOf(offline);

            // MEASURED (the [lag] line below): Playwright's setOffline (Chrome's offline emulation)
            // does not close a WebSocket that is already open. Its frames stall while offline and
            // arrive once back online, on the same socket. New connections are refused. So setOffline
            // alone looks like a pause, not an outage; the drop below is the outage.
            await unwrapFromTable(pageOf(t, s, s.activePlayerId), 20000);
            await expect.poll(async () => (await lastState(others[0]))?.events.length ?? 0, { timeout: 15000 }).toBeGreaterThan(s.events.length);
            s = await converged(others);
            const heardWhileOffline = await expect.poll(async () => summary(await lastState(offline)), { timeout: 3000 }).toBe(summary(s)).then(() => true, () => false);
            await t.contexts[offlineIdx].setOffline(false);
            await converged(t.pages, 30_000);
            const sameSocket = (await openedOf(offline)) === opened;
            console.log(`[lag] setOffline with the socket already open: heard the move while offline: ${heardWhileOffline}; caught up on the same socket once online: ${sameSocket}`);
            await t.contexts[offlineIdx].setOffline(true);

            // A real outage: the connection dies too, and every retry fails while offline.
            await drop(offline);
            await expect(offline.getByText(/Connection lost/)).toBeVisible({ timeout: 10000 });
            await unwrapFromTable(pageOf(t, s, s.activePlayerId), 20000);
            await expect.poll(async () => (await lastState(others[0]))?.events.length ?? 0, { timeout: 15000 }).toBeGreaterThan(s.events.length);
            s = await converged(others);
            await offline.waitForTimeout(5000);
            const triesOffline = (await openedOf(offline)) - openedBeforeDrop;
            expect(summary(await lastState(offline))).not.toBe(summary(s)); // it really missed that move

            const backAt = Date.now();
            await t.contexts[offlineIdx].setOffline(false);
            await converged(t.pages, 60_000);
            console.log(`[lag] offline: ${triesOffline} reconnect tries while offline; back in sync ${Date.now() - backAt}ms after coming back online`);
            await expect(offline.getByText(/Connection lost/)).toHaveCount(0, { timeout: 10000 });
            await expectTurnBannersMatch(t, await lastState(t.pages[0]) as StateLite);
        } finally {
            await closeAll(t);
        }
    });
});

test.describe('Practice lobby under lag', () => {
    test.describe.configure({ timeout: 120_000 });

    async function friendsLobby(browser: Browser, aNet: Net, bNet: Net) {
        const a = await newPlayerContext(browser, aNet);
        const b = await newPlayerContext(browser, bNet);
        await a.page.goto('/');
        await a.page.getByTestId('demo-as-guest').click();
        await expect(a.page.locator(LOBBY_TITLE)).toBeVisible({ timeout: 15000 });
        return { a: a.page, b: b.page, contexts: [a.ctx, b.ctx] };
    }

    async function joinAsFriend(b: Page, url: string) {
        await b.goto(url);
        await enterName(b, 'Sam', 'button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible({ timeout: 15000 });
    }

    const countdownSeconds = async (p: Page) => {
        const text = await p.getByTestId('demo-countdown').textContent({ timeout: 200 }).catch(() => null);
        const m = text?.match(/(\d+) seconds?/);
        return m ? Number(m[1]) : null;
    };

    test('the countdown shows the same second on both screens', async ({ browser }) => {
        // One screen hears everything 600ms late.
        const lagMs = 600;
        const l = await friendsLobby(browser, FAST, { inMs: lagMs });
        try {
            await joinAsFriend(l.b, l.a.url());
            for (const [p, gift] of [[l.a, 'fuzzy socks'], [l.b, 'a candle']] as const) {
                await p.fill(GIFT_INPUT, gift);
                await p.click('button:has-text("Add to Pile")');
            }
            await expect(l.a.getByTestId('demo-ready')).toBeEnabled();
            await l.a.getByTestId('demo-ready').click();
            await expect(l.b.getByTestId('demo-ready')).toBeEnabled();
            await l.b.getByTestId('demo-ready').click();
            for (const p of [l.a, l.b]) await expect(p.getByTestId('demo-countdown')).toBeVisible({ timeout: 10000 });

            // Sample both screens side by side until the game starts.
            const diffs: number[] = [];
            while (diffs.length < 200) {
                const [x, y] = await Promise.all([countdownSeconds(l.a), countdownSeconds(l.b)]);
                if (x === null || y === null) break;
                diffs.push(y - x);
                await l.a.waitForTimeout(100);
            }
            const off = diffs.filter(d => d !== 0).length;
            console.log(`[lag] countdown: ${diffs.length} samples, laggy screen a second behind in ${off} (${Math.round(100 * off / Math.max(1, diffs.length))}%), max diff ${Math.max(...diffs.map(Math.abs))}s, with ${lagMs}ms one-way lag`);
            expect(diffs.length).toBeGreaterThan(20);
            // Never more than a second apart.
            expect(Math.max(...diffs.map(Math.abs))).toBeLessThanOrEqual(1);
            for (const p of [l.a, l.b]) await expect(p.getByTestId('table-view')).toBeVisible({ timeout: 20000 });
        } finally {
            await Promise.all(l.contexts.map(c => c.close()));
        }
    });

    test('ready toggles cross a late joiner: the lobby holds, then both start together', async ({ browser }) => {
        const l = await friendsLobby(browser, MID, SLOW);
        try {
            await l.a.fill(GIFT_INPUT, 'fuzzy socks');
            await l.a.click('button:has-text("Add to Pile")');
            await expect(l.a.getByTestId('demo-ready')).toBeEnabled();
            // Alone and ready: the countdown would start. The friend walks in at the same moment,
            // and the first player flips ready off and on again while the join is in flight.
            await Promise.all([
                joinAsFriend(l.b, l.a.url()),
                (async () => {
                    await l.a.getByTestId('demo-ready').click();
                    await l.a.waitForTimeout(150);
                    await l.a.getByTestId('demo-ready').click({ timeout: 2000 }).catch(() => { /* the countdown hid it */ });
                    await l.a.waitForTimeout(150);
                    await l.a.getByTestId('demo-ready').click({ timeout: 2000 }).catch(() => { /* the countdown hid it */ });
                })(),
            ]);
            await expect(l.a.locator('[data-testid="player-row"][data-player-name="Sam"]')).toBeVisible({ timeout: 10000 });
            // Sam is in without a gift, so nothing may be counting down now.
            for (const p of [l.a, l.b]) await expect(p.getByTestId('demo-countdown')).toHaveCount(0, { timeout: 10000 });
            const mid = await converged([l.a, l.b]);
            expect(mid.status).toBe('LOBBY');
            expect(mid.demoLobby?.startsAt ?? null).toBeNull();
            // Each screen's ready button matches what the server holds.
            for (const p of [l.a, l.b]) {
                const me = (await meOf(p))!;
                const ready = (mid.demoLobby?.readyIds ?? []).includes(me);
                await expect(p.getByTestId('demo-ready')).toHaveAttribute('aria-pressed', String(ready));
            }

            await l.b.fill(GIFT_INPUT, 'a candle');
            await l.b.click('button:has-text("Add to Pile")');
            await expect(l.b.getByTestId('demo-ready')).toBeEnabled({ timeout: 10000 });
            await l.b.getByTestId('demo-ready').click();
            if ((await l.a.getByTestId('demo-ready').getAttribute('aria-pressed')) !== 'true') await l.a.getByTestId('demo-ready').click();
            for (const p of [l.a, l.b]) await expect(p.getByTestId('table-view')).toBeVisible({ timeout: 30000 });
            const end = await converged([l.a, l.b]);
            expect(end.status).toBe('PLAYING');
            await expect(l.a.getByTestId('table-seat')).toHaveCount(6);
        } finally {
            await Promise.all(l.contexts.map(c => c.close()));
        }
    });
});

/**
 * Chrome's own throttling (Network.emulateNetworkConditions over CDP): does it slow the game's
 * socket? Chrome's docs say WebSockets are throttled since Chrome 99. Measured with a PING (answered
 * by the Durable Object runtime with a PONG) on the socket that was open when throttling began, a
 * reconnect under throttling, and the socket that reconnect opened; with an HTTP fetch as the control
 * that shows the throttle is on. The `[lag] cdp` lines print the numbers.
 *
 * MEASURED against the local dev server (Dec 2026, two runs):
 *   none:                     http 115-358ms, ping 6-220ms (open socket), 6-28ms (new)
 *   latency 800ms:            http 806ms,     ping 4-6ms (open),          25-142ms (new)
 *   latency 800 + 50 kbit/s:  http 943-1798ms, ping 386-523ms (open),     454-528ms (new)
 * So `latency` does NOT delay WebSocket messages at all, on open or new sockets (only HTTP, and the
 * handshake at most). The bandwidth cap does slow messages, on open sockets too. For a set delay per
 * message, use the __wejNet hook instead. (Noise in "none" is a loaded machine.)
 */
test('Chrome network throttling: measured on the open socket and on a new one', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'throttles the network through Chrome DevTools');
    test.setTimeout(180_000);
    const t = await openTable(browser, [['Hana', FAST], ['Ivo', FAST]]);
    try {
        const page = t.pages[1];
        const pongs: number[] = [];
        page.on('websocket', ws => ws.on('framereceived', f => { if (String(f.payload).includes('"PONG"')) pongs.push(Date.now()); }));
        // Sockets opened before the listener aren't seen: reconnect once so this one is.
        const opened = await openedOf(page);
        await drop(page);
        await expect.poll(() => openedOf(page), { timeout: 15000 }).toBeGreaterThan(opened);
        await converged(t.pages);

        // A ping's round trip, or null if no PONG comes back within 15s.
        const rtt = async (): Promise<number | null> => {
            const n = pongs.length;
            const sent = Date.now();
            await page.evaluate(() => (window as unknown as WejWindow).__wejNet.send({ type: 'PING' }));
            const ok = await expect.poll(() => pongs.length, { timeout: 15000 }).toBeGreaterThan(n).then(() => true, () => false);
            return ok ? pongs[n] - sent : null;
        };
        const median = async (): Promise<string> => {
            const xs: number[] = [];
            for (let i = 0; i < 3; i++) {
                const x = await rtt();
                if (x === null) return 'no PONG within 15s';
                xs.push(x);
            }
            return `${xs.sort((a, b) => a - b)[1]}ms`;
        };

        const http = async () => page.evaluate(async () => {
            const t0 = performance.now();
            await (await fetch(`/health?${Math.random()}`, { cache: 'no-store' })).text();
            return Math.round(performance.now() - t0);
        });
        const measure = async () => {
            const httpMs = await http();
            const openSocket = await median();
            // Stalled frames would arrive later and confuse the next count: a fresh socket either way.
            pongs.length = 0;
            const before = await openedOf(page);
            const droppedAt = Date.now();
            await drop(page);
            await expect.poll(() => openedOf(page), { timeout: 30000 }).toBeGreaterThan(before);
            const back = await converged(t.pages, 60000).then(() => `${Date.now() - droppedAt}ms`, () => 'not back in sync within 60s');
            pongs.length = 0;
            const newSocket = await median();
            return `http ${httpMs}ms, ping on the open socket ${openSocket}, reconnect ${back}, ping on the new socket ${newSocket}`;
        };
        const cdp = await t.contexts[1].newCDPSession(page);
        await cdp.send('Network.enable');
        const conditions = async (latency: number, kbps: number) => cdp.send('Network.emulateNetworkConditions', {
            offline: false, latency, downloadThroughput: kbps > 0 ? kbps * 1024 / 8 : -1, uploadThroughput: kbps > 0 ? kbps * 1024 / 8 : -1,
        });
        console.log(`[lag] cdp none: ${await measure()}`);
        await conditions(800, 0);
        console.log(`[lag] cdp 800ms latency: ${await measure()}`);
        await conditions(800, 50);
        console.log(`[lag] cdp 800ms latency + 50 kbit/s: ${await measure()}`);
        await conditions(0, 0);
    } finally {
        await closeAll(t);
    }
});
