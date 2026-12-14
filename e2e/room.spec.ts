import { test, expect } from '@playwright/test';
import { readyUp, startGame } from './lobby';

test('a host picks the room in the lobby and can switch it live for a player and a watcher', async ({ browser }, info) => {
    test.setTimeout(90_000);
    const host = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    const guest = await browser.newPage({ colorScheme: 'light' });
    const watcher = await browser.newPage();
    const pages = [host, guest, watcher];
    const room = (style: string) => Promise.all(pages.map(p =>
        expect(p.getByTestId('table-canvas')).toHaveAttribute('data-room-style', style, { timeout: 15000 })));
    try {
        await host.goto('/');
        await host.fill('#player-name', 'Robin');
        await host.getByRole('button', { name: 'Create New Game' }).click();
        await expect(host.getByTestId('lobby-host-tools')).toBeVisible();
        await guest.goto(host.url());
        await guest.fill('#player-name', 'Sam');
        await guest.getByRole('button', { name: 'Join Game', exact: true }).click();
        await watcher.goto(host.url());
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();

        const picker = host.getByRole('group', { name: 'Table background for everyone' });
        await expect(picker.getByRole('radio', { name: 'Winter' })).toBeChecked();
        await expect(guest.getByRole('radio', { name: 'Classic' })).toHaveCount(0);
        await picker.getByText('Classic').click();
        await expect(picker.getByRole('radio', { name: 'Classic' })).toBeChecked();
        await picker.screenshot({ path: info.outputPath('picker.png') });
        for (const [p, gift] of [[host, 'Fuzzy socks'], [guest, 'A toaster']] as const) {
            await p.getByPlaceholder('e.g. A mystery cactus').fill(gift);
            await p.getByRole('button', { name: 'Add to Pile' }).click();
            await readyUp(p);
        }
        await startGame(host);
        await room('classic');
        await expect(guest.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });
        const turn = await guest.getByTestId('turn-label').innerText();
        await host.getByTestId('host-tools-toggle').click();
        await picker.getByRole('radio', { name: 'Classic' }).press('ArrowRight');
        await room('winter');
        await expect(guest.getByTestId('turn-label')).toHaveText(turn);
        await expect(guest.locator('html')).toHaveAttribute('data-theme', 'light');
        await expect(host.locator('html')).toHaveAttribute('data-theme', 'dark');
        await guest.reload();
        await room('winter');
        for (const style of ['Hearthside', 'Midnight', 'Classic']) {
            await picker.getByText(style).click();
            await room(style.toLowerCase());
        }
    } finally {
        await Promise.all(pages.map(p => p.close()));
    }
});
