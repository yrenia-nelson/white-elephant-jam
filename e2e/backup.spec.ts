import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { tryUnwrapFromTable } from './tableActions';
import { readyUp } from './lobby';

// Game backups: the host downloads the whole game as a file, restores it over the game (everyone
// else is signed out and joins again by name), and starts a brand-new game from it.

const GIFT_INPUT = '#gift-description';
const ADDRESS = 'Guest Person\n1 Elm St\nSpringfield';

async function player(browser: Browser, name: string, gameId?: string): Promise<{ context: BrowserContext; page: Page }> {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(gameId ? `/?game=${gameId}` : '/');
    await page.fill('input[placeholder="e.g. Jolly Nick"]', name);
    await page.click(gameId ? 'button:has-text("Join"):not([data-testid="demo-as-guest"])' : 'button:has-text("Create New Game")');
    await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();
    return { context, page };
}

const openHostTools = async (page: Page) => {
    if (!(await page.getByTestId('backup-tools').isVisible())) await page.getByRole('button', { name: 'Host tools' }).click();
    await expect(page.getByTestId('backup-tools')).toBeVisible();
};

test('a host downloads a backup, restores it over the game and into a new game', async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await player(browser, 'Maker');
    const gameId = new URL(host.page.url()).searchParams.get('game')!;
    const guest = await player(browser, 'Guest', gameId);
    try {
        await host.page.fill(GIFT_INPUT, 'Lava lamp');
        await host.page.click('button:has-text("Add to Pile")');
        await guest.page.fill(GIFT_INPUT, 'Wool socks');
        await guest.page.click('button:has-text("Add to Pile")');
        await guest.page.getByTestId('lobby-delivery').locator('summary').click();
        await guest.page.getByTestId('delivery-input').fill(ADDRESS);
        await guest.page.getByTestId('delivery-save').click();
        await expect(guest.page.getByTestId('delivery-save')).toHaveText('Saved');

        // Only hosts see the backup tools, and they say what the file holds.
        await expect(guest.page.getByTestId('backup-tools')).toHaveCount(0);
        await openHostTools(host.page);
        await expect(host.page.getByTestId('backup-privacy')).toContainText('no delivery addresses');

        const [download] = await Promise.all([host.page.waitForEvent('download'), host.page.getByTestId('backup-download').click()]);
        expect(download.suggestedFilename()).toMatch(new RegExp(`^white-elephant-${gameId}-\\d{4}-\\d{2}-\\d{2}\\.json$`));
        const file = await download.path();
        const text = await readFile(file, 'utf8');
        const backup = JSON.parse(text);
        expect(backup).toMatchObject({ format: 'white-elephant-jam-backup', version: 1, game: { status: 'LOBBY' } });
        expect(backup.game.gifts.map((g: { description: string }) => g.description).sort()).toEqual(['Lava lamp', 'Wool socks']);
        // The guest's address stays out of it.
        expect(backup.delivery).toEqual({ sentGiftIds: [] });
        expect(text).not.toContain('Elm St');
        // No personal-link secret from either browser is in it.
        for (const p of [host.page, guest.page]) {
            const token = await p.evaluate(id => localStorage.getItem(`white_elephant_token_${id}`), gameId);
            expect(token).toBeTruthy();
            expect(text).not.toContain(token!);
        }
        await expect(host.page.getByTestId('backup-download')).toHaveText('Downloaded');

        // Restoring over the game takes a clear warning.
        let warning = '';
        host.page.once('dialog', d => { warning = d.message(); void d.accept(); });
        const [chooser] = await Promise.all([host.page.waitForEvent('filechooser'), host.page.getByTestId('backup-restore-here').click()]);
        await chooser.setFiles(file);
        await expect.poll(() => warning).toContain('Replace this whole game');
        expect(warning).toContain('Everyone else is signed out');

        // The guest is signed out, told why, and gets their seat back by typing their name (their address they enter again).
        await expect(guest.page.getByText(/restored this game from a backup/)).toBeVisible();
        await guest.page.fill('input[placeholder="e.g. Jolly Nick"]', 'Guest');
        await guest.page.click('button:has-text("Join Game")');
        await expect(guest.page.locator('h2:has-text("Game Lobby")')).toBeVisible();
        await expect(guest.page.locator(GIFT_INPUT)).toHaveValue('Wool socks'); // their gift is back
        await guest.page.getByTestId('lobby-delivery').locator('summary').click();
        await expect(guest.page.getByTestId('delivery-input')).toHaveValue('');
        await expect(host.page.getByText(/Maker restored the game from a backup/).first()).toBeAttached();

        // Anyone can start a new game from the file on the front page, as its host.
        const fresh = await browser.newContext();
        const page = await fresh.newPage();
        await page.goto('/');
        await page.fill('input[placeholder="e.g. Jolly Nick"]', 'Maker');
        page.once('dialog', d => void d.accept());
        await page.getByTestId('landing-backup-file').setInputFiles(file);
        await expect(page.locator('h2:has-text("Game Lobby")')).toBeVisible();
        expect(new URL(page.url()).searchParams.get('game')).not.toBe(gameId);
        await openHostTools(page);
        await expect(page.getByText('Guest', { exact: true }).first()).toBeVisible();
        await fresh.close();

        // A file that isn't a backup is refused with a clear message, before anything is sent.
        const [chooser2] = await Promise.all([host.page.waitForEvent('filechooser'), host.page.getByTestId('backup-restore-here').click()]);
        await chooser2.setFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'white-elephant-jam-backup', version: 99 })) });
        await expect(host.page.getByTestId('backup-error')).toContainText('newer version');
    } finally {
        await host.context.close();
        await guest.context.close();
    }
});

test('a host backs up during play and after the end; a restore mid-game carries on where it was', async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await player(browser, 'Maker');
    const gameId = new URL(host.page.url()).searchParams.get('game')!;
    const guest = await player(browser, 'Guest', gameId);
    try {
        await host.page.fill(GIFT_INPUT, 'Lava lamp');
        await host.page.click('button:has-text("Add to Pile")');
        await guest.page.fill(GIFT_INPUT, 'Wool socks');
        await guest.page.click('button:has-text("Add to Pile")');
        // Once everyone is ready, the game starts by itself.
        for (const p of [host.page, guest.page]) await readyUp(p);
        for (const p of [host.page, guest.page]) await expect(p.getByTestId('table-view')).toBeVisible({ timeout: 15_000 });

        // The first player opens a gift.
        const pages = [host.page, guest.page];
        const whoseTurn = async () => {
            for (const p of pages) if (await p.getByText('Your Turn!').isVisible().catch(() => false)) return p;
            return null;
        };
        await expect.poll(whoseTurn, { timeout: 15_000 }).not.toBeNull();
        const first = (await whoseTurn())!;
        await expect.poll(() => tryUnwrapFromTable(first), { timeout: 15_000 }).toBe(true);
        await expect(host.page.getByTestId('table-opened-gift')).toHaveCount(1);

        // Download from the in-game host tools.
        await host.page.getByRole('button', { name: 'Host tools' }).click();
        await expect(host.page.getByTestId('backup-privacy')).toBeVisible();
        const [download] = await Promise.all([host.page.waitForEvent('download'), host.page.getByTestId('backup-download').click()]);
        const file = await download.path();
        const backup = JSON.parse(await readFile(file, 'utf8'));
        expect(backup.game.status).toBe('PLAYING');
        expect(backup.game.gifts.filter((g: { isUnwrapped: boolean }) => g.isUnwrapped)).toHaveLength(1);

        // Restore it over the game: the opened gift stays open, and it's the same player's turn.
        host.page.once('dialog', d => void d.accept());
        const [chooser] = await Promise.all([host.page.waitForEvent('filechooser'), host.page.getByTestId('backup-restore-here').click()]);
        await chooser.setFiles(file);
        await expect(guest.page.getByText(/restored this game from a backup/)).toBeVisible();
        await guest.page.fill('input[placeholder="e.g. Jolly Nick"]', 'Guest');
        await guest.page.click('button:has-text("Join Game")');
        await expect(guest.page.getByTestId('table-view')).toBeVisible();
        for (const p of pages) await expect(p.getByTestId('table-opened-gift')).toHaveCount(1);
        // No unwrap reveal replays for the gift that was already open.
        await expect(host.page.getByTestId('unwrap-reveal')).toHaveCount(0);

        // End it, then back up the finished game from the results screen.
        if (!(await host.page.getByRole('button', { name: 'End Game' }).isVisible())) await host.page.getByRole('button', { name: 'Host tools' }).click();
        host.page.once('dialog', d => void d.accept());
        await host.page.getByRole('button', { name: 'End Game' }).click();
        await expect(host.page.getByText('The Exchange is Complete!')).toBeVisible();
        await expect(guest.page.getByTestId('backup-tools')).toHaveCount(0);
        const [endDownload] = await Promise.all([host.page.waitForEvent('download'), host.page.getByTestId('backup-download').click()]);
        const ended = JSON.parse(await readFile(await endDownload.path(), 'utf8'));
        expect(ended.game.status).toBe('ENDED');
        expect(ended.game.events.at(-1).message).toMatch(/force-ended the game/);
    } finally {
        await host.context.close();
        await guest.context.close();
    }
});
