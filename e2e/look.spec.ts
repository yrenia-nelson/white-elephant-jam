import { test, expect, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';

// Picking your own look (a hat and its colour, a scarf, an extra) in the lobby, and changing it mid-game:
// everyone's table draws your figure that way.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const SHOTS = process.env.LOOK_SHOTS;

type Look = { hat: string; hatColor: string; scarf: string | null; accessory: string; face: string };
/** The look someone's figure is drawn with on this page (seats numbered in the order of their name tags). */
const figureOf = async (p: Page, name: string) => {
    const seat = (await p.getByTestId('table-seat').evaluateAll(els => els.map(e => e.getAttribute('data-player-name')))).indexOf(name);
    if (seat < 0) return null;
    return p.evaluate(i => (window as unknown as { __figureOf?: (who: number) => Look | null }).__figureOf?.(i) ?? null, seat);
};
const shot = async (p: Page, name: string, target?: ReturnType<Page['getByTestId']>) => {
    if (SHOTS) await (target ?? p).screenshot({ path: `${SHOTS}/${name}.png` });
};

test('a player picks their look in the lobby, changes it mid-game, and the others see it on the table', async ({ browser }) => {
    test.setTimeout(90_000);
    const contexts = await Promise.all([1, 2].map(() => browser.newContext({ viewport: { width: 1280, height: 900 } })));
    try {
        const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
        await a.goto('/');
        await a.fill(PLAYER_NAME_INPUT, 'Robin');
        await a.click('button:has-text("Create New Game")');
        await expect(a.locator(LOBBY_TITLE)).toBeVisible();
        await b.goto(a.url());
        await b.fill(PLAYER_NAME_INPUT, 'Sam');
        await b.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(b.locator(LOBBY_TITLE)).toBeVisible();

        // Robin dresses up from their own row in the lobby: a crown with a green jewel, a blue scarf.
        await expect(a.getByTestId('my-look')).toHaveText('Pick my look');
        await expect(b.getByTestId('my-look')).toHaveCount(1); // only your own row has it
        await a.getByTestId('my-look').click();
        const picker = a.getByTestId('look-picker');
        await expect(picker).toBeVisible();
        const preview = picker.getByTestId('look-preview');
        await picker.getByTestId('look-hat-crown').click();
        await expect(picker.getByTestId('look-hat-crown')).toHaveAttribute('aria-pressed', 'true');
        await picker.getByTestId('look-hat-color-1e8449').click();
        await picker.getByTestId('look-scarf-3867d6').click();
        await expect(preview).toHaveAttribute('data-look', /^crown\|#1e8449\|#3867d6\|/);
        await shot(a, 'look-picker-crown', picker);
        // Picking a bow tie takes the scarf off (they don't go together).
        await picker.getByTestId('look-extra-bowtie').click();
        await expect(picker.getByTestId('look-scarf-none')).toHaveAttribute('aria-pressed', 'true');
        await expect(preview).toHaveAttribute('data-look', /^crown\|#1e8449\|\|bowtie\|/);
        await shot(a, 'look-picker-crown-bowtie', picker);
        await picker.getByTestId('look-scarf-3867d6').click();
        await expect(picker.getByTestId('look-extra-none')).toHaveAttribute('aria-pressed', 'true');
        await expect(preview).toHaveAttribute('data-look', /^crown\|#1e8449\|#3867d6\|none\|/);
        await picker.getByTestId('look-face-freckles').click();
        await expect(preview).toHaveAttribute('data-look', 'crown|#1e8449|#3867d6|none|freckles');
        await picker.getByTestId('look-done').click();
        await expect(picker).toHaveCount(0);
        await expect(a.getByTestId('my-look')).toHaveText('Change my look');

        for (const [p, g] of [[a, 'a cast iron skillet'], [b, 'fuzzy socks']] as const) {
            await p.fill(GIFT_INPUT, g);
            await p.click('button:has-text("Add to Pile")');
            await readyUp(p);
        }
        await startGame(a);
        for (const p of [a, b]) await expect(p.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true', { timeout: 15000 });

        // Sam's table draws Robin as picked; Sam picked nothing and keeps the look the game gave them.
        await expect.poll(() => figureOf(b, 'Robin'), { timeout: 10000 }).toMatchObject({ hat: 'crown', hatColor: '#1e8449', scarf: '#3867d6', accessory: 'none', face: 'freckles' });
        const samBefore = await figureOf(a, 'Sam');
        expect(samBefore).not.toBeNull();
        expect(await figureOf(b, 'Sam')).toEqual(samBefore);
        await b.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        await shot(b, 'table-robin-crown-seen-by-sam');

        // Mid-game, Sam puts on a Santa hat, a white scarf and glasses, from their row's menu.
        await b.getByRole('button', { name: 'Options for Sam' }).first().click();
        await b.getByTestId('change-look').click();
        const samPicker = b.getByTestId('look-picker');
        await samPicker.getByTestId('look-hat-santa').click();
        await samPicker.getByTestId('look-scarf-fdfdfd').click();
        await samPicker.getByTestId('look-extra-glasses').click();
        await shot(b, 'look-picker-santa', samPicker);
        await samPicker.getByTestId('look-done').click();
        await expect.poll(() => figureOf(a, 'Sam'), { timeout: 10000 }).toMatchObject({ hat: 'santa', scarf: '#fdfdfd', accessory: 'glasses' });
        // The rest of Sam's figure (their build) is unchanged.
        expect(await figureOf(a, 'Sam')).toMatchObject({ height: (samBefore as unknown as { height: number }).height });
        await a.getByTestId('table-canvas').scrollIntoViewIfNeeded();
        await shot(a, 'table-sam-santa-seen-by-robin');

        // "Surprise me" puts the game's own pick back.
        await b.getByRole('button', { name: 'Options for Sam' }).first().click();
        await b.getByTestId('change-look').click();
        await b.getByTestId('look-surprise').click();
        await b.getByTestId('look-done').click();
        await expect.poll(() => figureOf(a, 'Sam'), { timeout: 10000 }).toEqual(samBefore);
    } finally {
        await Promise.all(contexts.map(c => c.close()));
    }
});
