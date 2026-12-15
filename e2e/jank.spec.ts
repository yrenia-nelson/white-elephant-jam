import { test, expect } from '@playwright/test';
import { readyUp, startGame, answerOnPage } from './lobby';
import { labGame } from '../src/dev/labGame';
import { scriptedTable } from './scriptedTable';
import { unwrapFromTable } from './tableActions';

const PLAYER_NAME_INPUT = '#player-name';

test('Double-click create does not desync URL game id vs lobby display', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Speedy');

    // Historically this could create two IDs and update the URL for the second while connected to the first.
    await page.locator('button:has-text("Create New Game")').click({ clickCount: 2, delay: 25 });

    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const url = new URL(page.url());
    const urlGameId = url.searchParams.get('game');
    expect(urlGameId).toBeTruthy();
    expect(urlGameId).toMatch(/^[a-z0-9]{7}$/);

    await expect(page.getByTestId('game-id-value')).toHaveText(urlGameId!);

    // Invite link should be easy to select/copy (readonly input instead of plain text).
    const invite = page.getByTestId('invite-link-value');
    await expect(invite).toHaveValue(new RegExp(`\\?game=${urlGameId!}$`));
    await expect(invite.evaluate((el) => el.tagName)).resolves.toBe('INPUT');
});

test('Copy invite link failure shows an error and does not show success checkmark', async ({ page }) => {
    await page.addInitScript(() => {
        // Force clipboard write failure (permission/availability issues happen for real users).
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: async () => {
                    throw new Error('clipboard unavailable');
                },
            },
            configurable: true,
        });
    });

    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.getByTestId('copy-invite-link').click();

    await expect(page.getByText('Could not copy automatically. Select the link and copy it manually.')).toBeVisible();
    await expect(page.getByTestId('invite-link-value')).toBeFocused();
    const selectionLen = await page.evaluate(() => {
        const el = document.querySelector<HTMLInputElement>('[data-testid="invite-link-value"]');
        if (!el) return 0;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        return Math.max(0, end - start);
    });
    expect(selectionLen).toBeGreaterThan(0);
    await expect(page.locator('svg.text-green-500')).toHaveCount(0);
});

test('Copy invite link success then failure clears prior success state', async ({ page }) => {
    await page.addInitScript(() => {
        // First copy succeeds, second copy fails (permissions can change mid-session on real devices).
        let calls = 0;
        Object.defineProperty(navigator, 'clipboard', {
            value: {
                writeText: async () => {
                    calls += 1;
                    if (calls === 1) return;
                    throw new Error('clipboard unavailable');
                },
            },
            configurable: true,
        });
    });

    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    await expect(page.getByText('Disconnected from server', { exact: false })).toHaveCount(0);
    await expect(page.getByTestId('game-id-value')).toHaveText(/^[a-z0-9]{7}$/);
    await expect(page.getByTestId('invite-link-value')).not.toHaveValue('(missing)');
    await expect(page.getByTestId('idle-notice')).toHaveText('If nobody uses this game for 3 weeks, it closes.');

    await page.getByTestId('copy-invite-link').click();
    await expect(page.getByTestId('copy-invite-link').locator('span')).toHaveText('Copied');

    await page.getByTestId('copy-invite-link').click();
    await expect(page.getByText('Could not copy automatically. Select the link and copy it manually.')).toBeVisible();
    await expect(page.locator('svg.text-green-500')).toHaveCount(0);
    await expect(page.getByTestId('copy-invite-link').locator('span')).toHaveText('Copy');
});

test('Copy invite link is disabled when URL has no game id', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    // Simulate a URL-manipulation mismatch where game param was stripped.
    await page.evaluate(() => window.history.replaceState({}, '', '/'));
    // Force a re-render so the component re-reads window.location.
    await page.fill('#gift-description', 'x');
    await expect(page.getByTestId('game-id-value')).toHaveText('(missing)');
    await expect(page.getByTestId('copy-invite-link')).toBeDisabled();
});

test('Pressing Enter twice on gift input does not submit two gifts', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'FastGifter');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.fill('#gift-description', 'A totally normal mug');
    await page.press('#gift-description', 'Enter');
    await page.press('#gift-description', 'Enter');

    await expect(page.getByText(/1\s*\/\s*1 gifts ready/i)).toBeVisible();
    await expect(page.getByText(/2\s*\/\s*1 gifts ready/i)).toHaveCount(0);
});

test('Refresh with stored token auto-rejoins without manual clicking', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    // Full page reload should return to the lobby (no "re-enter game id and press join" friction).
    await page.reload();
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
});

test('Uppercase invite param normalizes and still auto-rejoins', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    // Simulate "some app uppercased the invite" or user manually typed it.
    await page.goto(`/?game=${String(gameId).toUpperCase()}`);
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBe(gameId);
});

test('Invite parsing accepts uppercase GAME query key', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?GAME=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.getByRole('button', { name: 'Join Game' }).click();
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Invite parsing prefers latest game param when duplicate keys are present', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=notreal&GAME=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();
    expect(new URL(guest.url()).search).toBe(`?game=${gameId}`);
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.getByRole('button', { name: 'Join Game' }).click();
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Join accepts uppercase GAME=... pasted without leading ?', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto('/');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.fill('#game-id', `GAME=${gameId}`);
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Back button leaves the game instead of keeping a mismatched lobby', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();
});

test('Join accepts full invite link (not just raw game id)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();
    const inviteLink = `http://localhost:5173/?game=${gameId}`;

    const guest = await page.context().newPage();
    await guest.goto('/');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.fill('#game-id', inviteLink);
    await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
});

test('Invite detected makes Join the primary action (prevents accidental new game)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();
    await expect(guest.getByTestId('primary-help-copy')).toHaveText('Invite ready. Enter your name to join this game, or just watch it: you see the table and every move, without playing.');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');

    await guest.getByRole('button', { name: 'Join Game' }).click();
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();

    const joinedId = new URL(guest.url()).searchParams.get('game');
    expect(joinedId).toBe(gameId);
    await expect(guest.getByTestId('game-id-value')).toHaveText(gameId!);
});

test('Join rejects invalid game ids (prevents accidental nonsense games)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');

    await page.fill('#game-id', 'not-a-real game id');
    await page.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');

    await expect(page.getByText("That game ID doesn't look right. It should look like abc1234.")).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();
});

test('Invalid invite links are cleared from the URL and show an error (no confusing prefill)', async ({ page }) => {
    await page.goto('/?game=NOT_A_REAL_INVITE');

    await expect(page.getByText("That invite link doesn't look right. Ask the host for a fresh link.")).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();
    await expect(page.getByTestId('invite-detected')).toHaveCount(0);
    await expect(page.locator('#game-id')).toHaveValue('');
});

test('If WebSocket cannot be created, URL does not change and user sees an error', async ({ page }) => {
    await page.addInitScript(() => {
        // Simulate a locked-down environment where WebSocket is unavailable/blocked.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).WebSocket = function () {
            throw new Error('WebSocket blocked');
        };
    });

    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'NoWS');
    await page.click('button:has-text("Create New Game")');

    // Still on landing.
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();

    await expect(page.getByText('Could not start a connection. Try refreshing the page.')).toBeVisible();
});

test('Create button stays disabled for control-character junk in player name', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('#player-name');
        if (!input) throw new Error('missing #player-name');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (!setter) throw new Error('missing input.value setter');
        setter.call(input, '\u0007');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeDisabled();
});

test('Landing sanitizes stale invalid name from localStorage', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('white_elephant_name', '\u0007');
    });

    await page.goto('/');
    await expect(page.locator('#player-name')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeDisabled();
});

test('Landing has a Demos section, and says what each one does', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Demos' })).toBeVisible();
    await expect(page.getByTestId('demo-play')).toContainText('Play a round');
    await expect(page.getByTestId('demo-play')).toContainText('Try an in-game round with preset gifts.');
    await expect(page.getByTestId('demo-as-guest')).toContainText('Join as a guest');
    await expect(page.getByTestId('demo-as-guest')).toContainText('Check out the pre-game lobby. Bring a friend along with the link if you like.');
    await expect(page.getByTestId('demo-as-host')).toContainText('Try being a host');
    await expect(page.getByTestId('demo-with-friend')).toHaveCount(0); // one card for the guest's lobby, friend or not
});

test('An invite offers only a practice round, in a new tab, so the invite stays open', async ({ page, context }) => {
    await page.goto('/?game=abcdefg');
    await expect(page.getByTestId('demo-play')).toHaveCount(0);
    const [practice] = await Promise.all([context.waitForEvent('page'), page.getByTestId('practice-round').click()]);
    // The new tab starts a guest demo; this tab still shows the invite.
    await expect(practice.getByTestId('demo-lobby-note')).toContainText('you are a guest', { timeout: 15000 });
    await expect(page.getByTestId('invite-detected')).toBeVisible();
});

test('Server clamps overly long player names (even if client validation is bypassed)', async ({ page }) => {
    await page.goto('/');

    await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('#player-name');
        if (!input) throw new Error('missing #player-name');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (!setter) throw new Error('missing input.value setter');
        setter.call(input, 'A'.repeat(200));
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeEnabled();
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const myRow = page.getByTestId('player-row').first();
    const name = await myRow.getAttribute('data-player-name');
    expect(name).toBeTruthy();
    expect(String(name).length).toBeLessThanOrEqual(24);
});

test('Name whitespace is normalized (no weird spacing surprises)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, '  Bob   \t  Smith  ');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const myRow = page.getByTestId('player-row').first();
    await expect(myRow).toHaveAttribute('data-player-name', 'Bob Smith');

    const stored = await page.evaluate(() => localStorage.getItem('white_elephant_name'));
    expect(stored).toBe('Bob Smith');
});

test('Pressing Enter in name creates game (or joins if game id is filled)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Speedy');
    await page.press(PLAYER_NAME_INPUT, 'Enter');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.goBack();
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();

    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto('/');
    await guest.fill('#game-id', String(gameId));
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.press(PLAYER_NAME_INPUT, 'Enter');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
});

test('Invite link + Enter joins (does not accidentally create a new game)', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.press(PLAYER_NAME_INPUT, 'Enter');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();

    const joinedUrl = new URL(guest.url());
    expect(joinedUrl.searchParams.get('game')).toBe(gameId);
});

test('Invite URL still joins when Game ID field is cleared before pressing Enter', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();

    await guest.fill('#game-id', '');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.press(PLAYER_NAME_INPUT, 'Enter');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Invite URL still joins when Game ID field is cleared then Join is clicked', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();

    await guest.fill('#game-id', '');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Invite URL still joins when Game ID field has invalid junk', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();

    // User accidentally types junk; invite URL should still be the safe source of truth.
    await guest.fill('#game-id', 'not a valid id');
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.press(PLAYER_NAME_INPUT, 'Enter');

    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameId);
});

test('Valid entered Game ID overrides invite URL target', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'HostOne');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameIdOne = new URL(page.url()).searchParams.get('game');
    expect(gameIdOne).toBeTruthy();

    const hostTwo = await page.context().newPage();
    await hostTwo.goto('/');
    await hostTwo.fill(PLAYER_NAME_INPUT, 'HostTwo');
    await hostTwo.click('button:has-text("Create New Game")');
    await expect(hostTwo.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameIdTwo = new URL(hostTwo.url()).searchParams.get('game');
    expect(gameIdTwo).toBeTruthy();
    expect(gameIdTwo).not.toBe(gameIdOne);

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameIdOne}`);
    await expect(guest.getByTestId('invite-detected')).toBeVisible();

    await guest.fill('#game-id', String(gameIdTwo));
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.press(PLAYER_NAME_INPUT, 'Enter');

    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(guest.url()).searchParams.get('game')).toBe(gameIdTwo);
});

test('Leave returns to landing and clears game from URL', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeTruthy();

    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();
});

test("Lobby leave confirms if gift text isn't saved (fat-finger protection)", async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    await page.fill('#gift-description', '  A gift I forgot to submit  ');

    await page.getByRole('button', { name: 'Leave' }).click();
    await answerOnPage(page, false);
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBe(gameId);

    await page.getByRole('button', { name: 'Leave' }).click();
    await answerOnPage(page);
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('game')).toBeNull();
});

test('Gift save button stays disabled for control-character junk input', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('#gift-description');
        if (!input) throw new Error('missing #gift-description');
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (!setter) throw new Error('missing input.value setter');
        setter.call(input, '\u0007');
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await expect(page.getByRole('button', { name: 'Add to Pile' })).toBeDisabled();
});

test('Save Changes stays disabled until gift text is actually edited', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.fill('#gift-description', 'Desk cactus');
    await page.getByRole('button', { name: 'Add to Pile' }).click();
    await readyUp(page);

    const saveBtn = page.getByRole('button', { name: 'Save Changes' });
    await expect(saveBtn).toBeDisabled();

    await page.fill('#gift-description', 'Desk cactus v2');
    await expect(saveBtn).toBeEnabled();

    await page.fill('#gift-description', 'Desk cactus');
    await expect(saveBtn).toBeDisabled();
});

test('Solo host: host tools hold the turn timer, but no Force Start or Stop Demo', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    await expect(page.getByText('Waiting for more players. Share the invite link above.')).toBeVisible();

    // With only 1 player and not in demo, there is no Force Start and no Stop Demo; the timer is always there.
    await expect(page.getByTestId('lobby-host-tools')).toBeVisible(); // always open in the lobby
    await expect(page.getByTestId('turn-timer-select')).toBeVisible();
    await expect(page.getByRole('button', { name: /Force Start/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Stop Demo/i })).toHaveCount(0);
});

test('Desktop lobby participants card stays compact for a solo host', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const playersCard = page.getByTestId('lobby-players');

    const box = await playersCard.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.height).toBeLessThan(320);
});

test('Desktop lobby activity is its own full-width box under the lobby', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Maker');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const lobby = await page.getByTestId('lobby-players').locator('xpath=ancestor::div[contains(@class,"panel-solid")]').first().boundingBox();
    const activity = await page.getByTestId('lobby-activity').boundingBox();
    expect(lobby && activity).toBeTruthy();
    // Below the lobby, as wide as it.
    expect(activity!.y).toBeGreaterThanOrEqual(lobby!.y + lobby!.height);
    expect(Math.abs(activity!.width - lobby!.width)).toBeLessThan(2);
    await expect(page.getByTestId('lobby-activity').getByText('Lobby Activity')).toBeVisible();
    // Times to the second: in a lobby, lots happens within the same minute.
    await expect(page.getByTestId('lobby-activity').locator('time').first()).toHaveText(/\d:\d\d:\d\d/);
});

test('The table hint does not mislead non-active players', async ({ page }) => {
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Host');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.goto(`/?game=${gameId}`);
    await guest.fill(PLAYER_NAME_INPUT, 'Guest');
    await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.fill('#gift-description', 'Host gift');
    await page.getByRole('button', { name: 'Add to Pile' }).click();
    await readyUp(page);
    await guest.fill('#gift-description', 'Guest gift');
    await guest.getByRole('button', { name: 'Add to Pile' }).click();
    await readyUp(guest);

    await startGame(page);
    await expect(page.getByTestId('table-view')).toBeVisible();
    await expect(guest.getByTestId('table-view')).toBeVisible();

    const hostIsTurn = await page.getByText('Your Turn!', { exact: true }).isVisible().catch(() => false);
    const active = hostIsTurn ? page : guest;
    const waiting = hostIsTurn ? guest : page;

    // Only the player who's up is told to pick a gift; everyone else is told what they can do meanwhile.
    await expect(active.getByTestId('turn-choices')).toBeVisible();
    await expect(active.getByTestId('choose-open')).toBeEnabled();
    await expect(waiting.getByTestId('turn-choices')).toHaveCount(0);
    await expect(waiting.getByText('Not your turn: tap any gift for a closer look.')).toBeVisible();
});

test('Mobile drawer uses tabs (Players vs Log) to reduce chrome', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();

    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

    // Players and the log live in a drawer on phones.
    await page.getByTestId('drawer-open').click();
    await expect(page.getByTestId('activity-drawer')).toBeVisible();
    await page.getByTestId('sidebar-tab-players').click();
    await expect(page.getByTestId('sidebar-tab-players')).toBeVisible();
    await expect(page.getByTestId('sidebar-tab-log')).toBeVisible();

    await expect(page.getByTestId('sidebar-panel-players')).toBeVisible();
    await expect(page.getByTestId('sidebar-panel-log')).toHaveCount(0);

    await page.getByTestId('sidebar-tab-log').click();
    await expect(page.getByTestId('sidebar-panel-log')).toBeVisible();
    await expect(page.getByTestId('sidebar-panel-players')).toHaveCount(0);
});

test('No horizontal scroll on 320px wide screens (gift grid fits)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Tiny');
    await page.getByTestId('demo-play').click();

    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

    const overflowPx = await page.evaluate(() => {
        const root = document.documentElement;
        return Math.max(0, root.scrollWidth - root.clientWidth);
    });
    expect(overflowPx).toBeLessThanOrEqual(1);
});

test('Opened gift owner label truncates long names on mobile', async ({ page }) => {
    const longHostName = 'SupercalifragilisticHostX';
    const longGuestName = 'HyperdimensionalGuestZZ';

    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, longHostName);
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();

    const gameId = new URL(page.url()).searchParams.get('game');
    expect(gameId).toBeTruthy();

    const guest = await page.context().newPage();
    await guest.setViewportSize({ width: 320, height: 700 });
    await guest.goto(`/?game=${gameId}`);
    await guest.fill(PLAYER_NAME_INPUT, longGuestName);
    await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
    await expect(guest.getByText('Game Lobby', { exact: true })).toBeVisible();

    await page.fill('#gift-description', 'Host gift');
    await page.getByRole('button', { name: 'Add to Pile' }).click();
    await readyUp(page);
    await guest.fill('#gift-description', 'Guest gift');
    await guest.getByRole('button', { name: 'Add to Pile' }).click();
    await readyUp(guest);

    await startGame(page);
    await expect(page.getByTestId('table-view')).toBeVisible();
    await expect(guest.getByTestId('table-view')).toBeVisible();

    const hostIsTurn = await page.getByText('Your Turn!', { exact: true }).isVisible().catch(() => false);
    const actor = hostIsTurn ? page : guest;

    await unwrapFromTable(actor);
    // It lands in front of the player who opened it.
    await expect(actor.getByTestId('table-opened-gift').first()).toHaveAttribute('aria-label', /^Your gift/);
});

test('Leave from game board confirms (cancel stays, accept leaves)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();

    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

    await page.getByRole('button', { name: 'Leave game' }).click();
    await answerOnPage(page, false);
    await expect(page.getByTestId('table-view')).toBeVisible();

    await page.getByRole('button', { name: 'Leave game' }).click();
    await answerOnPage(page);
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
});

test('The logo goes home the way Leave does: it warns mid-game (cancel stays, accept leaves)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

    const home = page.getByRole('link', { name: 'White Elephant Jam home' });
    await expect(home).toHaveAttribute('href', '/');
    await home.click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toContainText('Leave the game?');
    await answerOnPage(page, false);
    await expect(page.getByTestId('table-view')).toBeVisible();

    await home.click();
    await answerOnPage(page);
    await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();
});

test('Leaving mid-game shows both ways back, each with Copy: the invite link and your personal link', async ({ browser, browserName }) => {
    const context = await browser.newContext({
        viewport: { width: 390, height: 700 },
        permissions: browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [],
    });
    const page = await context.newPage();
    try {
        await page.goto('/');
        await page.fill(PLAYER_NAME_INPUT, 'Alex');
        await page.getByTestId('demo-play').click();
        await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });
        const game = new URL(page.url()).searchParams.get('game');
        expect(game).toBeTruthy();

        await page.getByRole('button', { name: 'Leave game' }).click();
        const dialog = page.getByTestId('confirm-dialog');
        await expect(dialog).toBeVisible();
        const origin = new URL(page.url()).origin;
        await expect(dialog.getByTestId('leave-invite-link-value')).toHaveValue(`${origin}/?game=${game}`);
        const personal = dialog.getByTestId('leave-personal-link-value');
        await expect(personal).toHaveValue(new RegExp(`^${origin.replace(/[.]/g, '\\.')}/\\?game=${game}&seat=.+`));
        const personalUrl = await personal.inputValue();
        // Copy doesn't answer the question: the dialog stays, and says it's copied.
        await dialog.getByTestId('leave-personal-link-copy').click();
        await expect(dialog.getByTestId('leave-personal-link-copy')).toContainText('Copied');
        await dialog.getByTestId('leave-invite-link-copy').click();
        await expect(dialog.getByTestId('leave-invite-link-copy')).toContainText('Copied');
        await expect(dialog).toBeVisible();
        await answerOnPage(page);
        await expect(page.getByRole('button', { name: 'Create New Game' })).toBeVisible();

        // The personal link, on another device: back in the game as Alex, no name asked.
        const other = await browser.newContext({ viewport: { width: 390, height: 700 } });
        try {
            const elsewhere = await other.newPage();
            await elsewhere.goto(personalUrl);
            await expect(elsewhere.getByTestId('table-view')).toBeVisible({ timeout: 15000 });
            await expect(elsewhere.locator(PLAYER_NAME_INPUT)).toHaveCount(0);
        } finally {
            await other.close();
        }
    } finally {
        await context.close();
    }
});

test('Mobile game header leave button keeps visible text label', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();

    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Leave game' })).toContainText('Leave');
});

test('Confetti bursts never make the phone page scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Alex');
    await page.getByTestId('demo-play').click();
    await expect(page.getByTestId('table-view')).toBeVisible({ timeout: 15000 });

    // Demo bots unwrap every couple of seconds, each firing a confetti burst. Sample while they play.
    let widest = 0;
    for (let i = 0; i < 40; i++) {
        widest = Math.max(widest, await page.evaluate(() => document.documentElement.scrollWidth));
        await page.waitForTimeout(200);
    }
    expect(widest).toBeLessThanOrEqual(390);
});

// The page clips sideways overflow (confetti), which also hides layout bugs from scrollWidth checks,
// so this looks for any element that actually sticks out past the screen edge.
async function elementsPastEdge(page: import('@playwright/test').Page): Promise<string[]> {
    return page.evaluate(() => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll('body *'))) {
            if (el.closest('[aria-hidden="true"], [aria-hidden=""]')) continue; // decorations (confetti, drifting icons)
            const r = el.getBoundingClientRect();
            const where = el.getAttribute('data-testid') ?? el.parentElement?.closest('[data-testid]')?.getAttribute('data-testid') ?? '';
            if (r.width > 0 && r.right > window.innerWidth + 1) out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} [${where}] (+${Math.round(r.right - window.innerWidth)}px)`);
        }
        return out.slice(0, 5);
    });
}

test('Nothing sticks out past the edge of a 320px phone: lobby, icon picker, game', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    expect(await elementsPastEdge(page)).toEqual([]);
    await page.fill(PLAYER_NAME_INPUT, 'Robin');
    await page.click('button:has-text("Create New Game")');
    await expect(page.getByText('Game Lobby', { exact: true })).toBeVisible();
    await page.fill('input[placeholder="e.g. A mystery cactus"]', 'electric guitar strings');
    expect(await elementsPastEdge(page)).toEqual([]);
    await page.getByTestId('icon-change').click();
    await page.getByTestId('icon-search').fill('waffle');
    expect(await elementsPastEdge(page)).toEqual([]);

    // A long thought beside the far left seat used to run off the right edge. Check it
    // while it's on screen, before it fades out or another bot gets a turn.
    const game = labGame(5, 0);
    game.activePlayerId = 'p2';
    game.currentPlayerIndex = 2;
    game.players[0].name = 'Robin';
    for (const bot of game.players.slice(1)) bot.isBot = true;
    game.demoMode = true;
    game.practice = { botIds: game.turnOrder.slice(1), afkIds: [] };
    const send = await scriptedTable(page, game);
    send({ type: 'BOT_THINKING', playerId: 'p2', giftId: 'g0', line: "What's in the little box…" });
    const thought = page.getByTestId('bot-thought');
    await expect(thought).toHaveCSS('opacity', '1');
    const margins = await thought.evaluate(el => {
        const bubble = el.getBoundingClientRect(), table = el.parentElement!.getBoundingClientRect();
        return { left: bubble.left - table.left, right: table.right - bubble.right };
    });
    expect(margins.left).toBeGreaterThanOrEqual(0);
    expect(margins.right).toBeGreaterThanOrEqual(0);
    await expect.poll(() => elementsPastEdge(page)).toEqual([]);
    await page.getByTestId('drawer-open').click();
    await expect(page.getByTestId('drawer-close')).toBeVisible();
    await expect.poll(() => elementsPastEdge(page)).toEqual([]);
});

test('How it works in the lobby folds away and opens again, and remembers which', async ({ page }) => {
    // Someone who closed it back when the X hid it for good gets it back, folded.
    await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('white_elephant_lobby_rules_hidden', '1'); sessionStorage.setItem('seeded', '1'); } });
    await page.goto('/');
    await page.fill(PLAYER_NAME_INPUT, 'Folder');
    await page.click('button:has-text("Create New Game")');
    const rules = page.getByTestId('lobby-rules');
    const toggle = page.getByTestId('lobby-rules-toggle');
    await expect(toggle).toHaveText('How it works');
    await expect(rules).not.toHaveAttribute('open');
    await expect(page.getByText('Open a wrapped gift, or steal one')).toBeHidden();

    await toggle.click();
    await expect(rules).toHaveAttribute('open');
    await expect(page.getByText('Open a wrapped gift, or steal one')).toBeVisible();
    // The toggle event (and so the save) comes a moment after the click; reload only once it's saved.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('white_elephant_lobby_rules_hidden'))).toBeNull();
    await page.reload();
    await expect(page.getByTestId('lobby-rules')).toHaveAttribute('open');

    // Fold it with the keyboard; it stays folded after a reload.
    await page.getByTestId('lobby-rules-toggle').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('lobby-rules')).not.toHaveAttribute('open');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('white_elephant_lobby_rules_closed'))).toBe('1');
    await page.reload();
    await expect(page.getByTestId('lobby-rules')).not.toHaveAttribute('open');
});
