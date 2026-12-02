import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unwrapFromTable } from './tableActions';
import { readyUp } from './lobby';

// The end screen's "Download results": every player gets a spreadsheet of who took home what, with
// only what their own screen shows (the address for the gift they're sending, and nobody else's).

const ADDRESS: Record<string, string> = { Maker: 'Maker Person\n9 Pine Rd', Guest: 'Guest Person\n1 Elm St' };

async function player(browser: Browser, name: string, gameId?: string, opts: Parameters<Browser['newContext']>[0] = {}): Promise<{ context: BrowserContext; page: Page }> {
    const context = await browser.newContext(opts);
    const page = await context.newPage();
    await page.goto(gameId ? `/?game=${gameId}` : '/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', name);
    await page.click(gameId ? 'button:has-text("Join"):not([data-testid="demo-as-guest"])' : 'button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();
    return { context, page };
}

test('every player can download the results, holding only what their own screen shows; it fits a phone in dark mode', async ({ browser }) => {
    test.setTimeout(90_000);
    const maker = await player(browser, 'Maker');
    const gameId = new URL(maker.page.url()).searchParams.get('game')!;
    // The guest is on a phone with the device in dark mode.
    const guest = await player(browser, 'Guest', gameId, { viewport: { width: 390, height: 844 }, colorScheme: 'dark', isMobile: true, hasTouch: true });
    const people = [{ name: 'Maker', ...maker }, { name: 'Guest', ...guest }];
    try {
        for (const p of people) {
            await p.page.fill('#gift-description', p.name === 'Maker' ? 'Lava lamp' : 'Wool socks');
            await p.page.click('button:has-text("Add to Pile")');
            await p.page.getByTestId('lobby-delivery').locator('summary').click();
            await p.page.getByTestId('delivery-input').fill(ADDRESS[p.name]);
            await p.page.getByTestId('delivery-save').click();
            await expect(p.page.getByTestId('delivery-save')).toHaveText('Saved');
        }
        // Once everyone is ready, the game starts by itself.
        for (const p of people) await readyUp(p.page);
        const pages = people.map(p => p.page);
        for (const page of pages) await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15_000 });
        const visible = async (name: RegExp | string) => {
            for (const p of pages) if (await p.getByText(name).first().isVisible().catch(() => false)) return p;
            return null;
        };
        for (let turn = 0; turn < 2; turn++) {
            await expect.poll(() => visible('Your Turn!'), { timeout: 15_000 }).not.toBeNull();
            const active = (await visible('Your Turn!'))!;
            await unwrapFromTable(active);
            await active.getByTestId('unwrap-reveal-skip').click().catch(() => {});
        }
        const keep = /Keep My Gift/i;
        await expect.poll(async () => { for (const p of pages) if (await p.getByRole('button', { name: keep }).isVisible().catch(() => false)) return true; return false; }, { timeout: 15_000 }).toBe(true);
        for (const p of pages) if (await p.getByRole('button', { name: keep }).isVisible().catch(() => false)) await p.getByRole('button', { name: keep }).click();
        for (const page of pages) await expect(page.getByText('The Exchange is Complete!')).toBeVisible();

        for (const p of people) {
            const button = p.page.getByTestId('results-download');
            await button.scrollIntoViewIfNeeded();
            await expect(button).toBeVisible();
            const [download] = await Promise.all([p.page.waitForEvent('download'), button.click()]);
            expect(download.suggestedFilename()).toBe(`white-elephant-${gameId}-results.csv`);
            const csv = (await readFile(await download.path(), 'utf8')).replace(/^\ufeff/, '');
            const lines = csv.trimEnd().split('\r\n');
            expect(lines[0]).toBe('Gift,Brought by,Taken home by,Times stolen,Shop link,Send to,Sent');
            expect(csv).toContain('Lava lamp');
            expect(csv).toContain('Wool socks');
            // Their own address never (it's for whoever sends to them); the other's only if they're sending to them.
            const other = p.name === 'Maker' ? 'Guest' : 'Maker';
            expect(csv).not.toContain(ADDRESS[p.name].split('\n')[1]);
            const sending = (await p.page.getByTestId('end-send-to').count()) > 0;
            expect(csv.includes(ADDRESS[other].split('\n')[1])).toBe(sending);
            await expect(p.page.getByTestId('results-export-note')).toContainText(sending ? 'keep it to yourself' : 'shop link');
            await expect(button).toHaveText('Downloaded');
        }

        // On the phone, in dark mode: the button fits the screen and reads light-on-dark.
        await expect(guest.page.locator('html')).toHaveAttribute('data-theme', 'dark');
        const box = (await guest.page.getByTestId('results-download').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        await guest.page.getByTestId('results-export').screenshot({ path: test.info().outputPath('results-export-phone-dark.png') });
        await maker.page.getByTestId('results-export').screenshot({ path: test.info().outputPath('results-export-desktop-light.png') });
    } finally {
        await maker.context.close();
        await guest.context.close();
    }
});
