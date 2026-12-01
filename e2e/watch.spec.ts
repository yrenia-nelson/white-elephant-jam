import { test, expect } from '@playwright/test';

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';

// Someone with the game's link can watch it from outside: no name, no seat, no moves.
test('watch a game from its link, then join it', async ({ browser }) => {
    test.setTimeout(60000);
    const contexts = await Promise.all([0, 1].map(() => browser.newContext({ viewport: { width: 1100, height: 900 } })));
    try {
        const [host, guest] = await Promise.all(contexts.map(c => c.newPage()));
        await host.goto('/');
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();

        await guest.goto(host.url());
        await guest.getByTestId('watch-game').click();
        await expect(guest.getByTestId('watching-banner')).toBeVisible();
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
        await expect(guest.getByText('Robin').first()).toBeVisible();
        // Watching isn't playing: nowhere to add a gift, and the host sees only themself.
        await expect(guest.locator(GIFT_INPUT)).toHaveCount(0);
        await guest.screenshot({ path: test.info().outputPath('watching-lobby.png') });

        // Live: the host's gift shows up for the watcher.
        await host.fill(GIFT_INPUT, 'a cast iron skillet');
        await host.click('button:has-text("Add to Pile")');
        await expect(guest.getByText(/Robin added a gift/).first()).toBeVisible();

        // In the lobby the watcher can switch to playing.
        await guest.getByTestId('watch-join').click();
        await guest.fill(PLAYER_NAME_INPUT, 'Sam');
        await guest.click('button:has-text("Join Game")');
        await expect(guest.locator(GIFT_INPUT)).toBeVisible();
        await expect(guest.getByTestId('watching-banner')).toHaveCount(0);
        await expect(host.getByText('Sam').first()).toBeVisible();
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
