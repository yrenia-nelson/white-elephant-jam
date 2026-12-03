import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import { unwrapFromTable } from './tableActions';

// Gifts as real products: a giver pastes a shop link, the game reads the product's name and photo,
// and after the game each player sees who sends what to whom. No real shop is ever contacted:
// the shop's answer is played into the page's game connection, and photos come from a stub.

const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LINK = 'https://shop.example.test/p/lava-lamp';
const PHOTO = 'https://cdn.example.test/lava.png';
// A 1x1 PNG, served for every gift photo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function player(browser: Browser, name: string, gameId?: string): Promise<{ context: BrowserContext; page: Page }> {
    const context = await browser.newContext();
    await context.route('**/img?**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    const page = await context.newPage();
    // Stand in for the shop: answer "what's at this link?" without going to the internet.
    await page.routeWebSocket(/\/ws\/game\//, ws => {
        const server = ws.connectToServer();
        ws.onMessage(message => {
            const data = JSON.parse(String(message));
            if (data.type === 'PREVIEW_LINK') {
                ws.send(JSON.stringify({ type: 'LINK_PREVIEW', url: data.url, title: 'Glowing Lava Lamp', photo: PHOTO, wrap: { size: 'big', shape: 'tube', weight: 'heavy' } }));
                return;
            }
            server.send(message);
        });
        server.onMessage(message => ws.send(message));
    });
    await page.goto(gameId ? `/?game=${gameId}` : '/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', name);
    await page.click(gameId ? 'button:has-text("Join"):not([data-testid="demo-as-guest"])' : 'button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();
    return { context, page };
}

test('a pasted shop link brings the product name and photo, and the end screen says who sends what where', async ({ browser }) => {
    test.setTimeout(90_000);
    const maker = await player(browser, 'Maker');
    const gameId = new URL(maker.page.url()).searchParams.get('game')!;
    const guest = await player(browser, 'Guest', gameId);
    try {
        // Maker pastes a link where the name goes: it moves to the link field, and the shop's name and photo arrive.
        await maker.page.fill(GIFT_INPUT, LINK);
        await expect(maker.page.getByTestId('gift-link')).toHaveValue(LINK);
        await expect(maker.page.locator(GIFT_INPUT)).toHaveValue('Glowing Lava Lamp');
        await expect(maker.page.getByTestId('gift-link-preview').locator('img')).toHaveAttribute('src', `/img?u=${encodeURIComponent(PHOTO)}`);
        // The shop's listing says how big and heavy it really is: that's how it's wrapped, unless Maker changes it.
        await expect(maker.page.getByTestId('wrap-summary')).toHaveText('heavy big box · tube or bottle · thuds');
        await expect(maker.page.getByTestId('wrap-from-shop')).toBeVisible();
        await maker.page.getByTestId('wrap-change').click();
        await maker.page.getByTestId('wrap-size').selectOption('huge');
        await expect(maker.page.getByTestId('wrap-from-shop')).toHaveCount(0);
        await maker.page.click('button:has-text("Add to Pile")');
        await readyUp(maker.page);
        await expect(maker.page.getByText(/Gift submitted/)).toBeVisible();

        await guest.page.fill(GIFT_INPUT, 'Wool socks');
        await guest.page.click('button:has-text("Add to Pile")');
        // Guest says where their winnings should go, ahead of time.
        await guest.page.getByTestId('lobby-delivery').locator('summary').click();
        await guest.page.getByTestId('delivery-input').fill('Guest Person\n1 Elm St\nSpringfield');
        await guest.page.getByTestId('delivery-save').click();
        await expect(guest.page.getByTestId('delivery-save')).toHaveText('Saved');
        await readyUp(guest.page); // the last one ready: the game starts a few seconds later

        await startGame(maker.page);
        const pages = [maker.page, guest.page];
        for (const page of pages) await expect(page.getByTestId('table-view')).toBeVisible();

        // Two turns of opening, then the first player keeps what they have.
        for (let turn = 0; turn < 2; turn++) {
            const active = await expect.poll(async () => {
                for (const p of pages) if (await p.getByText('Your Turn!').isVisible().catch(() => false)) return p;
                return null;
            }, { timeout: 15_000 }).not.toBeNull().then(async () => {
                for (const p of pages) if (await p.getByText('Your Turn!').isVisible().catch(() => false)) return p;
                throw new Error('no turn');
            });
            await unwrapFromTable(active);
            // The lamp shows its photo when it opens.
            // (The other player's reveal can still be on its way out: this one is the newest.)
            const reveal = active.getByTestId('unwrap-reveal-description').last();
            await expect(reveal).not.toHaveText(' ', { timeout: 10_000 });
            if ((await reveal.textContent())?.includes('Lava')) {
                await expect(active.getByTestId('unwrap-reveal-emoji').last().locator('img')).toBeVisible();
            }
            // (Straight on the button: it may still be moving, or the reveal may end on its own first.)
            await active.getByTestId('unwrap-reveal-skip').last().evaluate(b => (b as HTMLButtonElement).click(), undefined, { timeout: 1000 }).catch(() => {});
        }
        const keeper = await expect.poll(async () => {
            for (const p of pages) if (await p.getByRole('button', { name: /Keep My Gift/i }).isVisible().catch(() => false)) return 1;
            return 0;
        }, { timeout: 15_000 }).toBe(1).then(async () => {
            for (const p of pages) if (await p.getByRole('button', { name: /Keep My Gift/i }).isVisible().catch(() => false)) return p;
            throw new Error('no keeper');
        });
        await keeper.getByRole('button', { name: /Keep My Gift/i }).click();
        for (const page of pages) await expect(page.getByText('The Exchange is Complete!')).toBeVisible();

        // The end screen: photos and shop links in the list, the summary, and the delivery hand-off.
        await expect(maker.page.getByTestId('end-summary')).toContainText('2 players');
        await expect(maker.page.getByTestId('shop-link').first()).toHaveAttribute('href', LINK);
        const guestGotLamp = (await guest.page.getByTestId('my-end-gift').textContent())?.includes('Lava');
        if (guestGotLamp) {
            // Maker brought the lamp, so Maker sees where Guest wants it sent, and marks it sent.
            await expect(maker.page.getByTestId('end-send-to')).toHaveText('Guest Person\n1 Elm St\nSpringfield', { useInnerText: true });
            await expect(guest.page.getByTestId('end-receive-status')).toContainText('Maker brought it');
            await maker.page.getByTestId('mark-sent').click();
            await expect(guest.page.getByTestId('end-receive-status')).toContainText('Maker has sent it');
        } else {
            // Each kept the gift they brought: nothing to send, and nobody's address shown.
            await expect(maker.page.getByTestId('end-send')).toHaveCount(0);
            await expect(guest.page.getByTestId('end-receive-status')).toContainText('already yours');
        }
        await expect(maker.page.getByText('1 Elm St')).toHaveCount(guestGotLamp ? 1 : 0);
    } finally {
        await maker.context.close();
        await guest.context.close();
    }
});

test('the gift form asks for the shop link first; typing a name is the fallback', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('demo-as-guest').click();
    const link = page.getByTestId('gift-link');
    const name = page.locator('#gift-description');
    await expect(link).toBeVisible();
    const [l, n] = [await link.boundingBox(), await name.boundingBox()];
    expect(l!.y).toBeLessThan(n!.y);
    await expect(page.getByText('Or just type what it is')).toBeVisible();
    // Tab order follows: the link, then the name.
    await link.focus();
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).not.toHaveAttribute('id', 'gift-link');
    await link.fill('https://www.amazon.com/dp/B0B4MJ197N');
    await expect(page.getByText('Name it (change it if you like)')).toBeVisible();
});

test('a link to a different product starts the gift over: a new name and the new listing’s wrapping; tidying the same link keeps both', async ({ page }) => {
    test.setTimeout(60_000);
    const SOCKS = 'https://shop.example.test/p/fuzzy-socks';
    const answers: Record<string, unknown> = {
        [LINK]: { title: 'Glowing Lava Lamp', photo: PHOTO, wrap: { size: 'big', shape: 'tube', weight: 'heavy' } },
        [SOCKS]: { title: 'Fuzzy Socks', photo: PHOTO, wrap: { size: 'shoebox', shape: 'flat', weight: 'light' } },
    };
    await page.context().route('**/img?**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    await page.routeWebSocket(/\/ws\/game\//, ws => {
        const server = ws.connectToServer();
        ws.onMessage(message => {
            const data = JSON.parse(String(message));
            if (data.type === 'PREVIEW_LINK') {
                const known = answers[data.url.replace(/\?.*$/, '')] ?? { title: null, photo: null };
                ws.send(JSON.stringify({ type: 'LINK_PREVIEW', url: data.url, ...(known as object) }));
                return;
            }
            server.send(message);
        });
        server.onMessage(message => ws.send(message));
    });
    await page.goto('/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();

    // The lava lamp, saved with a wrapping of Maker's own choosing.
    await page.getByTestId('gift-link').fill(LINK);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Glowing Lava Lamp');
    await page.getByTestId('wrap-change').click();
    await page.getByTestId('wrap-size').selectOption('huge');
    await page.click('button:has-text("Add to Pile")');
    await expect(page.getByText(/Gift submitted|Update/).first()).toBeVisible();

    // A different product: its name, and the wrapping its listing suggests (Maker's "huge" was for the lamp).
    await page.getByTestId('gift-link').fill(SOCKS);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Fuzzy Socks');
    await expect(page.getByTestId('wrap-summary')).toHaveText(/^light shoebox · flat/);
    await expect(page.getByTestId('wrap-from-shop')).toBeVisible();

    // A name of Maker's own, then the same product's link with tracking clutter: nothing starts over.
    await page.fill(GIFT_INPUT, 'Socks for cold feet');
    await page.getByTestId('gift-link').fill(`${SOCKS}?ref=sr_1_2`);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Socks for cold feet');
    await expect(page.getByTestId('wrap-summary')).toHaveText(/^light shoebox · flat/);

    // Pasting yet another product's link into the name box swaps the link too.
    await page.fill(GIFT_INPUT, `look ${LINK}`);
    await expect(page.getByTestId('gift-link')).toHaveValue(LINK);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Glowing Lava Lamp');
    await expect(page.getByTestId('wrap-summary')).toHaveText(/^heavy big box · tube/);
});

test('changed your mind about a new link: Undo changes brings back the saved link, name and wrapping', async ({ page }) => {
    test.setTimeout(60_000);
    const SOCKS = 'https://shop.example.test/p/fuzzy-socks';
    const answers: Record<string, unknown> = {
        [LINK]: { title: 'Glowing Lava Lamp', photo: PHOTO, wrap: { size: 'big', shape: 'tube', weight: 'heavy' } },
        [SOCKS]: { title: 'Fuzzy Socks', photo: PHOTO, wrap: { size: 'shoebox', shape: 'flat', weight: 'light' } },
    };
    await page.context().route('**/img?**', route => route.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
    await page.routeWebSocket(/\/ws\/game\//, ws => {
        const server = ws.connectToServer();
        ws.onMessage(message => {
            const data = JSON.parse(String(message));
            if (data.type === 'PREVIEW_LINK') {
                const known = answers[data.url.replace(/\?.*$/, '')] ?? { title: null, photo: null };
                ws.send(JSON.stringify({ type: 'LINK_PREVIEW', url: data.url, ...(known as object) }));
                return;
            }
            server.send(message);
        });
        server.onMessage(message => ws.send(message));
    });
    await page.goto('/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();

    await page.getByTestId('gift-link').fill(LINK);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Glowing Lava Lamp');
    await page.click('button:has-text("Add to Pile")');
    await expect(page.getByTestId('retract-gift')).toBeVisible();
    await expect(page.getByTestId('discard-gift-changes')).toHaveCount(0);

    await page.getByTestId('gift-link').fill(SOCKS);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Fuzzy Socks');
    await page.getByTestId('discard-gift-changes').click();
    await expect(page.getByTestId('gift-link')).toHaveValue(LINK);
    await expect(page.locator(GIFT_INPUT)).toHaveValue('Glowing Lava Lamp');
    await expect(page.getByTestId('wrap-summary')).toHaveText(/^heavy big box · tube/);
    await expect(page.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    await expect(page.getByTestId('discard-gift-changes')).toHaveCount(0);
});
