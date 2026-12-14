import { expect, test, type Page } from '@playwright/test';
import { labGame, openGift } from '../src/dev/labGame';
import { scriptedTable } from './scriptedTable';
import { openDev } from './devRoom';

const shot = async (page: Page, name: string) => {
    if (process.env.PING_SHOTS) await page.screenshot({ path: `artifacts-codex/${name}.png` });
};
const table = () => {
    const game = labGame(6, 3);
    game.activePlayerId = 'p0';
    game.currentPlayerIndex = 0;
    game.turnStartedAt = Date.now();
    game.players[5].name = 'Ana';
    game.gifts[0].description = 'the toaster';
    game.gifts[0].icon = '🍞';
    game.events[0].message = 'Ana opened the toaster.';
    return game;
};
const pitch = { type: 'PRESENCE', kind: 'ping', playerId: 'p5', giftId: 'g0', pointer: 'mouse', pitch: 'limited' } as const;
const listen = (page: Page) => page.addInitScript(() => {
    localStorage.setItem('white_elephant_view_learned', '1');
    window.addEventListener('sfx', e => {
        if ((e as CustomEvent).detail === 'giftPing') document.body.dataset.heardPing = 'yes';
    });
});

test('a phone pitches its own gift to the picker, then the holder gets the award', async ({ page, browser }) => {
    const game = table();
    await page.setViewportSize({ width: 1200, height: 900 });
    await listen(page);
    const picker = await scriptedTable(page, game);
    await expect(page.getByTestId('ping-button')).toHaveCount(0);
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
        await listen(phone);
        const holder = await scriptedTable(phone, game, 5, msg => {
            if (msg.kind !== 'ping') return;
            const echo = { ...msg, type: 'PRESENCE', playerId: 'p5' } as const;
            holder(echo);
            picker(echo);
        });
        const ping = phone.getByTestId('ping-button');
        await expect(ping).toBeInViewport();
        await expect(phone.locator('[data-gift-id="g0"]')).toHaveCSS('opacity', '1');
        await expect(page.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true');
        await shot(phone, 'phone');
        await phone.getByRole('button', { name: 'Choose a pitch' }).tap();
        await phone.getByRole('button', { name: 'Limited edition!' }).tap();
        await expect(page.getByTestId('ping-tag')).toHaveText('Ana: Limited edition!');
        await expect(page.locator('[data-gift-id="g0"] [data-testid="ping-ring"]')).toBeVisible();
        await expect(page.getByTestId('table-canvas')).toHaveAttribute('data-reactions', /p5:pitch/);
        await expect(page.getByTestId('ping-announcement')).toHaveText('Ana is pinging the toaster: Limited edition!');
        await expect(page.locator('body')).toHaveAttribute('data-heard-ping', 'yes');
        await shot(page, 'ring');
        await expect(phone.locator('body')).not.toHaveAttribute('data-heard-ping', 'yes');
        await expect(ping).toHaveCount(0);
        await expect(page.getByTestId('ping-tag')).toHaveCount(0, { timeout: 6500 });
        await expect(page.getByTestId('ping-ring')).toHaveCount(0);
        await expect(ping).toHaveCount(0);
        holder({ type: 'STATE_UPDATE', state: { ...game, turnStartedAt: game.turnStartedAt! + 1 } });
        await ping.tap();
        await expect(page.getByTestId('ping-tag')).toHaveText('Ana: Take me!');

        const ended = { ...game, status: 'ENDED' as const, activePlayerId: null,
            endStats: { steals: { p0: 1 }, robbed: { p5: 1 }, sold: { p5: 1 }, startedAt: null, endedAt: null } };
        ended.gifts[0].stealsLeft--;
        ended.gifts[0].ownerId = 'p0';
        picker({ type: 'STATE_UPDATE', state: ended });
        const award = page.getByTestId('award-seller');
        await expect(award).toContainText('Best salesperson');
        await expect(award).toContainText('Ana');
        await award.scrollIntoViewIfNeeded();
        await shot(page, 'award');
    } finally {
        await phone.close();
    }
});

test('a ping outside the picker’s view points to it without moving the camera', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1200, height: 900 });
    await listen(page);
    const send = await scriptedTable(page, table());
    const other = page.locator('[data-testid="table-opened-gift"][data-gift-id="g2"]');
    const target = page.locator('[data-testid="table-opened-gift"][data-gift-id="g0"]');
    await other.dispatchEvent('click');
    await expect(target).toHaveClass(/offscreen-control/);
    await expect(page.getByTestId('table-actions')).toHaveCSS('opacity', '1');
    const projection = () => page.getByTestId('table-wrapped-gift').evaluateAll(els => els.map(e => e.getAttribute('data-screen')));
    const before = await projection();
    send(pitch);
    const arrow = page.getByTestId('ping-arrow');
    await expect(arrow).toHaveText('Ana: Limited edition!');
    await expect(arrow).toBeInViewport();
    const feed = (await page.getByTestId('game-feed').boundingBox())!;
    const label = (await arrow.boundingBox())!;
    expect(label.y + label.height < feed.y || label.x + label.width < feed.x).toBe(true);
    await shot(page, 'arrow');
    expect(await projection()).toEqual(before);
    await expect(other).toHaveAttribute('aria-pressed', 'true');
    await other.dispatchEvent('click');
    await expect(page.getByTestId('ping-tag')).toBeVisible();
    await expect(arrow).toHaveCount(0);
    await expect(target).toHaveCSS('animation-name', 'none');
});

test('only a deliberate point gets a named arrow, even for someone waiting', async ({ page }) => {
    const game = table();
    game.activePlayerId = 'p1';
    await listen(page);
    const send = await scriptedTable(page, game);
    send(pitch);
    await expect(page.getByTestId('ping-tag')).toBeVisible();
    await expect(page.getByTestId('ping-announcement')).toBeEmpty();
    await expect(page.locator('body')).not.toHaveAttribute('data-heard-ping', 'yes');
    const point = { type: 'PRESENCE', playerId: 'p1', pointer: 'mouse', p: [-24, 0, 0] as [number, number, number] } as const;
    send({ ...point, kind: 'move' });
    const arrow = page.getByTestId('point-arrow');
    await expect(page.locator('[data-player-id="p1"][data-testid="remote-cursor"]')).toBeAttached();
    await expect(arrow).toHaveCount(0);
    send({ ...point, kind: 'point' });
    await expect(arrow).toHaveText('Bea');
    await expect(arrow).toBeInViewport();
    send({ ...point, kind: 'point', p: [0, 0, 0] });
    await expect(page.locator('[data-pointing="true"][data-player-id="p1"]')).toBeAttached();
    await expect(arrow).toHaveCount(0);
    // When a different player is choosing, the gift going off-screen doesn't call us over.
    await page.locator('[data-testid="table-opened-gift"][data-gift-id="g2"]').dispatchEvent('click');
    await expect(page.locator('[data-gift-id="g0"]')).toHaveClass(/offscreen-control/);
    await expect(page.getByTestId('ping-arrow')).toHaveCount(0);
});

test('voters hear pitches and the table keeps only the last three', async ({ page }) => {
    const game = openGift(table(), 'p2');
    game.activePlayerId = 'p1';
    game.players[1].autoPlay = true;
    game.vote = { id: 'vote', forPlayerId: 'p1', endsAt: Date.now() + 60_000, options: [], tally: {}, voterCount: 5, myBallot: null, canVote: true };
    await listen(page);
    const send = await scriptedTable(page, game);
    for (const g of game.gifts.filter(g => g.isUnwrapped)) send({ ...pitch, giftId: g.id, playerId: g.ownerId! });
    await expect(page.getByTestId('ping-tag')).toHaveCount(3);
    await expect(page.getByTestId('ping-tag').filter({ hasText: 'Ana' })).toHaveCount(0);
    await expect(page.locator('body')).toHaveAttribute('data-heard-ping', 'yes');
});

test('a watcher sees the pitch and cannot send one', async ({ page }) => {
    const frame = await openDev(page, { screen: 'table', labPlayers: 5, labOpened: 2, labSeat: 'watcher' });
    await expect(frame.getByTestId('table-canvas')).toHaveAttribute('data-settled', 'true');
    await page.getByTestId('dev-lab-ping').click();
    await expect(frame.getByTestId('ping-tag')).toHaveText('Eli: Limited edition!');
    await expect(frame.getByTestId('ping-ring')).toBeVisible();
    await expect(frame.getByTestId('ping-button')).toHaveCount(0);
    await expect(frame.getByTestId('ping-announcement')).toBeEmpty();
});
