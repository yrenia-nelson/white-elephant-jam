import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp, startGame as startFromLobby, answerOnPage } from './lobby';
import { unwrapFromTable } from './tableActions';

// Drop-out recovery: hosts can keep a game moving when someone is away, nobody gets kicked mid-game.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

type Table = { contexts: BrowserContext[]; pages: Page[]; names: string[] };

async function openLobby(browser: Browser, names: string[], opts: { fakeHostClock?: boolean; reducedMotion?: "reduce" } = {}): Promise<Table> {
    const contexts: BrowserContext[] = [];
    const pages: Page[] = [];
    let gameId = '';
    for (const [i, name] of names.entries()) {
        const ctx = await browser.newContext({ reducedMotion: opts.reducedMotion });
        const page = await ctx.newPage();
        contexts.push(ctx);
        pages.push(page);
        if (i === 0 && opts.fakeHostClock) await page.clock.install();
        await page.goto(i === 0 ? '/' : `/?game=${gameId}`);
        await page.fill(PLAYER_NAME_INPUT, name);
        await page.click(i === 0 ? 'button:has-text("Create New Game")' : 'button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.locator(LOBBY_TITLE)).toBeVisible();
        if (i === 0) gameId = (page.url().match(/game=([^&]+)/) || [])[1] ?? '';
    }
    return { contexts, pages, names };
}

async function startGame(t: Table) {
    for (const [i, page] of t.pages.entries()) {
        await page.fill(GIFT_INPUT, `Gift from ${t.names[i]}`);
        await page.click('button:has-text("Add to Pile")');
        await readyUp(page);
    }
    await startFromLobby(t.pages[0]);
    for (const page of t.pages) await expect(page.locator(BOARD_TITLE)).toBeVisible();
}

/** Index of the player whose turn it is (by the "Your Turn!" banner), or -1: one quick look at each page. */
async function whoseTurn(t: Table): Promise<number> {
    let found = -1;
    for (const [i, page] of t.pages.entries()) {
        if (await page.getByText('Your Turn!').isVisible().catch(() => false)) found = i;
    }
    return found;
}

/**
 * Waits until it's the turn of a player `ok` accepts, and returns their index. One poll, a look at
 * every page per try: a wait nested inside another's poll can outlast the outer limit (as a starved
 * page's unwrap reveal plays, one look at a page took 9 s). On CI one look took 12 s as a game began.
 */
async function turnTo(t: Table, ok: (i: number) => boolean = () => true): Promise<number> {
    let found = -1;
    await expect.poll(async () => {
        found = await whoseTurn(t);
        return found >= 0 && ok(found);
    }, { timeout: 30000 }).toBe(true);
    return found;
}

/** Makes sure a guest (not the host) is up, unwrapping for the host if needed. */
async function guestUp(t: Table): Promise<number> {
    let idx = await turnTo(t);
    if (idx === 0) {
        await unwrapFromTable(t.pages[0]);
        idx = await turnTo(t, i => i !== 0);
    }
    return idx;
}

const closeAll = (t: Table) => Promise.all(t.contexts.map(c => c.close()));

test.describe('Drop-out recovery', () => {
    // Three players, each with a 3D table, and a few turns (maybe an unwrap ceremony first): ~15 s
    // locally; on CI's software graphics every click takes 2-3 s, and one took 62 s.
    test.describe.configure({ timeout: 90_000 });
    test('host marks a player away and the others vote on their move', async ({ browser }) => {
        // We're testing the vote, so the away guest needn't rip the paper by hand.
        const t = await openLobby(browser, ['Robin', 'Bob', 'Cat'], { reducedMotion: 'reduce' });
        try {
            await startGame(t);
            const idx = await guestUp(t);
            const name = t.names[idx];
            const host = t.pages[0];
            const other = t.pages[3 - idx]; // the guest who isn't up
            const row = host.locator(`[data-testid="player-row"][data-player-name="${name}"]:visible`);
            await row.getByTestId('player-menu').click();
            await host.getByTestId('toggle-autoplay').click();
            await expect(row).toContainText('Away');
            // The away player sees why, and can't vote on their own move.
            await expect(t.pages[idx].getByTestId('autoplay-notice')).toBeVisible();
            await expect(t.pages[idx].getByTestId('vote-option').first()).toBeDisabled();
            // Everyone else votes; with every vote in, the move happens straight away.
            for (const voter of [host, other]) {
                await voter.getByTestId('vote-option').filter({ hasText: 'Open a wrapped gift' }).click();
            }
            // Without waiting out the 30 s vote (VOTE_MS): half that is "straight away" on a busy machine
            // drawing three 3D tables, where the move reached the host's log after more than 5 s.
            await expect(host.getByText(`${name} unwrapped a gift.`).first()).toBeVisible({ timeout: 15000 });
            await expect(host.getByText(/The group voted for .*2 of 2 votes/).first()).toBeVisible();
            // The host's log can update before the guest gets the move. Wait there too, then let
            // the vote panel and the full-screen unwrap clear before clicking the moving button.
            const away = t.pages[idx];
            await away.bringToFront();
            await expect(away.getByTestId('away-vote')).toHaveCount(0);
            await expect(away.getByTestId('unwrap-reveal')).toHaveCount(0);
            await away.getByTestId('autoplay-notice').getByRole('button', { name: "I'm back" }).click();
            await expect(away.getByTestId('autoplay-notice')).toHaveCount(0);
        } finally {
            await closeAll(t);
        }
    });

    test('host can undo the last move', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Bob']);
        try {
            await startGame(t);
            const idx = await turnTo(t);
            const mover = t.pages[idx];
            await unwrapFromTable(mover);
            await turnTo(t, i => i !== idx);
            const host = t.pages[0];
            await host.getByRole('button', { name: 'Host tools' }).click();
            await host.getByTestId('undo-move').click();
            await answerOnPage(host);
            await turnTo(t, i => i === idx);
            await expect(host.getByText(`Robin undid: ${t.names[idx]} unwrapped a gift.`).first()).toBeVisible();
            await expect(t.pages[1].getByRole('button', { name: 'Host tools' })).toHaveCount(0);
        } finally {
            await closeAll(t);
        }
    });

    test('host gets a stuck-turn prompt after a minute and can let the player go last', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Bob', 'Cat'], { fakeHostClock: true });
        try {
            await startGame(t);
            const idx = await guestUp(t);
            const host = t.pages[0];
            await expect(host.getByTestId('stuck-turn')).toHaveCount(0);
            // Pretend a minute passed on the host's device.
            await host.clock.setSystemTime(Date.now() + 70_000);
            await expect(host.getByTestId('stuck-turn')).toBeVisible({ timeout: 15000 }); // a starved page on CI checks late
            await expect(host.getByTestId('stuck-turn')).toContainText(t.names[idx]);
            await host.getByTestId('stuck-defer').click();
            await turnTo(t, i => i !== idx);
            await expect(host.getByText(`moved ${t.names[idx]} to the back of the line`).first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('host removes someone from the lobby; they land back on the start page', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Ghost']);
        try {
            const [host, ghost] = t.pages;
            await host.getByRole('button', { name: 'Options for Ghost' }).click();
            await host.getByTestId('remove-player').click();
            await answerOnPage(host);
            await expect(ghost.getByText('The host removed you from this game.')).toBeVisible();
            await expect(host.getByText('Robin removed Ghost.').first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('turn timer: everyone sees the countdown; hosts add time, pause, or pick for the player', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Bob', 'Cat']);
        try {
            const host = t.pages[0];
            await expect(host.getByTestId('lobby-host-tools')).toBeVisible(); // always open in the lobby
            await host.getByTestId('turn-timer-select').selectOption(String(60_000));
            await startGame(t);
            const idx = await guestUp(t);
            const other = t.pages[3 - idx];
            // A minute, plus up to 7.8 s more when the turn began during an unwrap (the clock waits for it),
            // less however long the test took to get here (on CI, 20 s or more).
            const secondsLeft = async () => {
                const [m, sec] = (await other.getByTestId('turn-countdown').textContent() ?? '').trim().split(':').map(Number);
                return m * 60 + sec;
            };
            await expect(other.getByTestId('turn-countdown')).toHaveText(/^\s*[01]:\d\d\s*$/);
            const before = await secondsLeft();
            expect(before).toBeGreaterThan(0);
            expect(before).toBeLessThanOrEqual(68);
            await other.getByTestId('how-it-works').first().click();
            await expect(other.getByTestId('rules-timer')).toContainText('1 minute per turn');
            await other.keyboard.press('Escape');

            // The timer controls are in the host tools (they float over the table).
            await host.getByRole('button', { name: 'Host tools' }).click();
            await host.getByTestId('timer-add').click();
            // A minute more (less the few seconds the click took).
            await expect.poll(secondsLeft, { timeout: 5000 }).toBeGreaterThan(before + 45);
            await host.getByTestId('timer-pause').click();
            await expect(other.getByTestId('turn-countdown')).toHaveAttribute('aria-label', 'Turn timer paused');
            await expect(host.getByTestId('timer-pause')).toHaveText('Resume');

            await host.getByTestId('pick-now').click();
            await answerOnPage(host);
            await turnTo(t, i => i !== idx);
            await expect(host.getByText(`Robin picked for ${t.names[idx]}.`).first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('leaving mid-game steps you away; coming back with the invite link ends it', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Bob', 'Cat']);
        try {
            await startGame(t);
            const bob = t.pages[1];
            await bob.getByRole('button', { name: 'Leave game' }).click();
            await answerOnPage(bob);
            await expect(bob.locator('input[placeholder="e.g. Jolly Nick"]')).toBeVisible();
            await expect(t.pages[0].getByText('Bob stepped away.').first()).toBeVisible();
            await bob.goto(t.pages[0].url());
            await bob.fill('input[placeholder="e.g. Jolly Nick"]', 'Bob');
            await bob.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
            await expect(bob.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 }); // slow on a busy CI runner
            await expect(t.pages[0].getByText('Bob is back and playing again.').first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('host adds a late arrival mid-game, who joins with their personal link', async ({ browser }) => {
        const t = await openLobby(browser, ['Robin', 'Bob']);
        try {
            await startGame(t);
            const host = t.pages[0];
            await host.getByRole('button', { name: 'Host tools' }).click();
            await host.getByTestId('add-seat-open').click();
            await expect(host.getByTestId('add-seat-submit')).toBeDisabled(); // they have to bring a gift
            await host.getByTestId('add-seat-name').fill('Lee');
            await host.getByTestId('add-seat-gift').fill('Late-night snacks');
            await host.getByTestId('add-seat-submit').click();
            const link = await host.getByTestId('seat-link-value').inputValue();
            const ctx = await browser.newContext();
            t.contexts.push(ctx);
            const lee = await ctx.newPage();
            await lee.goto(link);
            await expect(lee.locator(BOARD_TITLE)).toBeVisible();
            await expect(host.getByText(/added Lee, who arrived late/).first()).toBeVisible();
        } finally {
            await closeAll(t);
        }
    });

    test('a typo in the game code says so instead of starting an empty game', async ({ page }) => {
        await page.goto('/?game=abc1234'); // the code box lives on an invite page ("Or join a different game")
        await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Tim');
        await page.fill('input[placeholder="Game ID or invite link"]', 'nope' + Math.floor(Math.random() * 900 + 100));
        await page.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(page.getByText(/no game with that code/)).toBeVisible();
        await expect(page.locator('h2:has-text("Game Lobby")')).toHaveCount(0);
    });
});
