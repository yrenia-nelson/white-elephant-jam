import { test, expect, type Page } from '@playwright/test';

test.describe('White Elephant Game Flow', () => {
    test('Full game flow with two players', async ({ context, browser }) => {
        // Player 1 setup
        const page1 = await context.newPage();
        await page1.goto('/');

        // Create Game
        await page1.fill('input[placeholder="e.g. Jolly Nick"]', 'Santa');
        await page1.click('button:has-text("Create New Game")');

        // Wait for lobby
        await expect(page1.locator('h2:has-text("Game Lobby")')).toBeVisible();
        const gameUrl = page1.url();
        const gameIdMatch = gameUrl.match(/game=([^&]+)/);
        const gameId = gameIdMatch ? gameIdMatch[1] : '';
        expect(gameId).not.toBe('');

        // Player 2 setup (in a separate context to simulate different user/session)
        const context2 = await browser.newContext();
        const page2 = await context2.newPage();
        await page2.goto(`/?game=${gameId}`);

        // Join Game
        await page2.fill('input[placeholder="e.g. Jolly Nick"]', 'Elf');
        await page2.click('button:has-text("Join")');
        await expect(page2.locator('h2:has-text("Game Lobby")')).toBeVisible();

        // Verify both players in lobby
        await expect(page1.locator('text=Santa (You)')).toBeVisible();
        await expect(page1.locator('text=Elf')).toBeVisible();
        await expect(page2.locator('text=Elf (You)')).toBeVisible();
        await expect(page2.locator('text=Santa')).toBeVisible();

        // Add Gifts
        await page1.fill('input[placeholder="e.g. A mystery cactus"]', 'Golden Bell');
        await page1.click('button:has-text("Add to Pile")');

        await page2.fill('input[placeholder="e.g. A mystery cactus"]', 'Magic Socks');
        await page2.click('button:has-text("Add to Pile")');

        // Start Game
        await page1.click('button:has-text("Start Adventure")');

        // Verify GameBoard
        await expect(page1.locator('h2:has-text("White Elephant")')).toBeVisible();
        await expect(page1.locator('text=Remaining Surprises')).toBeVisible();

        // Finish test cleanup
        await context2.close();
    });

    test('Full game flow with three players and stealing', async ({ context, browser }) => {
        // Player 1 (Santa)
        const page1 = await context.newPage();
        await page1.goto('/');
        await page1.fill('input[placeholder="e.g. Jolly Nick"]', 'Santa');
        await page1.click('button:has-text("Create New Game")');
        const gameId = (page1.url().match(/game=([^&]+)/) || [])[1];

        // Player 2 (Elf)
        const context2 = await browser.newContext();
        const page2 = await context2.newPage();
        await page2.goto(`/?game=${gameId}`);
        await page2.fill('input[placeholder="e.g. Jolly Nick"]', 'Elf');
        await page2.click('button:has-text("Join")');

        // Player 3 (Grinch)
        const context3 = await browser.newContext();
        const page3 = await context3.newPage();
        await page3.goto(`/?game=${gameId}`);
        await page3.fill('input[placeholder="e.g. Jolly Nick"]', 'Grinch');
        await page3.click('button:has-text("Join")');

        // Wait for players in lobby
        await expect(page1.locator('text=Santa (You)')).toBeVisible();
        await expect(page1.locator('text=Elf')).toBeVisible();
        await expect(page1.locator('text=Grinch')).toBeVisible();

        // Everyone adds gifts
        await page1.fill('input[placeholder="e.g. A mystery cactus"]', 'Lump of Coal');
        await page1.click('button:has-text("Add to Pile")');
        await page2.fill('input[placeholder="e.g. A mystery cactus"]', 'Handmade Scarf');
        await page2.click('button:has-text("Add to Pile")');
        await page3.fill('input[placeholder="e.g. A mystery cactus"]', 'Shiny Ornament');
        await page3.click('button:has-text("Add to Pile")');

        // Start Game
        await page1.click('button:has-text("Start Adventure")');

        // All pages should be at game board
        await expect(page1.locator('h2:has-text("White Elephant")')).toBeVisible();
        await expect(page2.locator('h2:has-text("White Elephant")')).toBeVisible();
        await expect(page3.locator('h2:has-text("White Elephant")')).toBeVisible();

        // Verify turn order logic roughly (Someone should have the turn)
        const pages = [page1, page2, page3];
        let activePage: Page | null = null;

        // Find who is first
        for (const p of pages) {
            if (await p.locator('text=Your Turn!').isVisible()) {
                activePage = p;
                break;
            }
        }

        expect(activePage).not.toBeNull();

        // The active player Unwraps the first gift they see
        // The label is in a div, not a button
        await activePage!.locator('text=UNWRAP ME!').first().click();

        // Verify one gift is now unwrapped
        await expect(page1.locator('text=Stealable Treasures')).toBeVisible();
        await expect(page1.locator('text=Lump of Coal').or(page1.locator('text=Handmade Scarf')).or(page1.locator('text=Shiny Ornament'))).toBeVisible();

        await context2.close();
        await context3.close();
    });

    test('Full game flow with five players (The Party)', async ({ browser }) => {
        const playerNames = ['Santa', 'Elf', 'Grinch', 'Rudolph', 'Frosty'];
        const contexts: any[] = [];
        const pages: Page[] = [];

        // 1. Create Game with First Player
        const context1 = await browser.newContext();
        contexts.push(context1);
        const page1 = await context1.newPage();
        pages.push(page1);
        await page1.goto('/');
        await page1.fill('input[placeholder="e.g. Jolly Nick"]', playerNames[0]);
        await page1.click('button:has-text("Create New Game")');
        const gameId = (page1.url().match(/game=([^&]+)/) || [])[1];

        // 2. Join others
        for (let i = 1; i < playerNames.length; i++) {
            const ctx = await browser.newContext();
            contexts.push(ctx);
            const pg = await ctx.newPage();
            pages.push(pg);
            await pg.goto(`/?game=${gameId}`);
            await pg.fill('input[placeholder="e.g. Jolly Nick"]', playerNames[i]);
            await pg.click('button:has-text("Join")');
        }

        // 3. Everyone adds a gift
        for (let i = 0; i < pages.length; i++) {
            await pages[i].fill('input[placeholder="e.g. A mystery cactus"]', `Gift from ${playerNames[i]}`);
            await pages[i].click('button:has-text("Add to Pile")');
        }

        // 4. Start Game
        await page1.click('button:has-text("Start Adventure")');

        // 5. Verify everyone sees the board
        for (const pg of pages) {
            await expect(pg.locator('h2:has-text("White Elephant")')).toBeVisible();
        }

        // 6. Find who's turn it is and unwrap
        let activePage: Page | null = null;
        for (const p of pages) {
            if (await p.locator('text=Your Turn!').isVisible()) {
                activePage = p;
                break;
            }
        }
        expect(activePage).not.toBeNull();
        await activePage!.locator('text=UNWRAP ME!').first().click();

        // 7. Verify revealing works
        await expect(page1.locator('text=Stealable Treasures')).toBeVisible();

        // Cleanup
        for (const ctx of contexts) await ctx.close();
    });
});
