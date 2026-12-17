import { test, expect, type FrameLocator, type Page } from '@playwright/test';

// The dev room's table lab, figures gallery and the steal cutscene, the shared point and ripping a
// gift open yourself (dev server only).
const open = async (page: Page, settings: object) => {
    await page.goto('/dev');
    await page.evaluate(s => localStorage.setItem('white_elephant_devroom', JSON.stringify(s)), settings);
    await page.reload();
    return page.frameLocator('[data-testid="dev-frame"]');
};

/** Ripping it yourself starts at the bow: it waits there; a tap on the bow takes it off, then the ribbon goes and it waits at the paper. */
const offTheBow = async (page: Page, frame: FrameLocator) => {
    const rip = frame.getByTestId('unwrap-rip');
    await expect(rip).toHaveAttribute('data-phase', 'bow', { timeout: 10_000 });
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'present');
    const box = (await rip.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
    for (let dy = -170; dy <= 0; dy += 10) {
        await page.mouse.click(cx, cy + dy);
        if ((await rip.getAttribute('data-phase').catch(() => null)) !== 'bow') break;
    }
    await expect(rip).toHaveAttribute('data-phase', 'paper', { timeout: 5_000 });
};

/**
 * Where a yank up and away goes: in Firefox, kept on the page (Playwright's Firefox says the button's up
 * once the pointer's above the top of the page, so the hand lets go), going further sideways instead.
 */
const yank = (browserName: string, [x, y]: [number, number], dx: number, dy: number): [number, number] =>
    browserName === 'firefox' ? [x + Math.max(Math.abs(dx), 12) * Math.sign(dx || 1), Math.max(2, y + dy)] : [x + dx, y + dy];

test('table lab: any size of table, steals every way, and trash heaps that grow at a big one', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 2 });
    const lab = frame.getByTestId('table-lab');
    await expect(lab).toHaveAttribute('data-players', '5');
    await expect(lab).toHaveAttribute('data-opened', '2');
    // A small table keeps opened gifts on it: no heaps.
    await expect(frame.getByTestId('table-canvas')).toHaveAttribute('data-trash', '0');

    // Steals: from me, to me, between others; each plays the steal splash, its two figures in 3D.
    await page.getByTestId('dev-lab-steal-to-me').click();
    await expect(frame.getByTestId('table-lab-status')).toHaveText(/steals from/);
    await expect(frame.getByTestId('steal-reveal')).toBeVisible();
    await expect(frame.getByTestId('steal-reveal-thief')).toHaveText('You');
    await expect(frame.getByTestId('steal-reveal')).toHaveAttribute('data-figures', '3d', { timeout: 10_000 });
    await expect(frame.getByTestId('steal-cutscene')).toHaveAttribute('data-ready', 'true');
    await expect(frame.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 10_000 });
    await page.getByTestId('dev-lab-steal-from-me').click();
    await expect(frame.getByTestId('steal-reveal-victim')).toHaveText('You');
    await expect(frame.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 10_000 });
    await page.getByTestId('dev-lab-steal-others').click();
    await expect(frame.getByTestId('steal-reveal-thief')).not.toHaveText('You');
    await expect(frame.getByTestId('steal-reveal-victim')).not.toHaveText('You');

    // A big table: opened gifts' wrapping goes on heaps past the crowd, more as more are opened.
    await page.getByTestId('dev-lab-players').selectOption('16');
    await expect(lab).toHaveAttribute('data-players', '16');
    const canvas = frame.getByTestId('table-canvas');
    await expect(canvas).not.toHaveAttribute('data-trash', '0');
    const before = Number(await canvas.getAttribute('data-trash'));
    await page.getByTestId('dev-lab-open-5').click();
    await expect.poll(async () => Number(await canvas.getAttribute('data-trash'))).toBeGreaterThan(before);

    await page.getByTestId('dev-lab-players').selectOption('24');
    await expect(lab).toHaveAttribute('data-players', '24');
});

test('figures gallery: everyone on the light rug and the dark one', async ({ page }) => {
    const frame = await open(page, { screen: 'figures', figCount: 24, figPrefix: 'p', figEmote: 'cheer' });
    await expect(frame.getByTestId('figure-gallery')).toBeVisible();
    await expect(frame.getByTestId('figure-gallery-light')).toHaveAttribute('data-ready', 'true');
    await expect(frame.getByTestId('figure-gallery-dark')).toHaveAttribute('data-ready', 'true');
});

test('pointing at a big table: shown big and named, and your own (hold P, or long-press)', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 24, labOpened: 6 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '24');
    const canvas = frame.getByTestId('table-canvas');
    await expect(canvas).toBeVisible();
    // Someone else points (their hovering isn't shared at 24; a point is).
    await page.getByTestId('dev-lab-point').click();
    const theirs = frame.locator('[data-testid="remote-cursor"][data-pointing="true"]');
    // (A marker of zero size, its ring and name placed around it.)
    await expect(theirs).toBeAttached();
    await expect(theirs).toContainText('👉');
    // It goes back to a plain pointer a few seconds after their last point.
    await expect(theirs).toHaveCount(0, { timeout: 8_000 });

    // Your own: long-press the table, and you see it as everyone does.
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45);
    await page.mouse.down();
    await expect(canvas).toHaveAttribute('data-pointing', 'true');
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45, { steps: 3 });
    await expect(frame.locator('[data-self="true"]')).toContainText('You');
    await page.mouse.up();
    await expect(canvas).not.toHaveAttribute('data-pointing', 'true');
    await expect(frame.locator('[data-self="true"]')).toHaveCount(0, { timeout: 6_000 });

    // Or the Point button on the table (it shows the P shortcut): it waits for a press, points there, and is done.
    const button = frame.getByTestId('point-button');
    await expect(button).toContainText('Point');
    await expect(frame.getByTestId('point-shortcut')).toHaveText('P');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas).toHaveAttribute('data-pointing', 'true');
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.up();
    await expect(frame.locator('[data-self="true"]')).toContainText('You');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
});

test('ripping it open yourself, not simulated: it waits at the paper for you, tears as you drag, or does it for you', async ({ page }) => {
    test.setTimeout(60_000); // (left alone at the bow at the end: a while)
    // (Paper that isn't simulated, peeled off in flaps: dragging scrubs its tearing on. Simulated paper tears live: below.)
    const frame = await open(page, { screen: 'unwrap', shape: 'tube', unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain', tear: 'peel' });
    const reveal = frame.getByTestId('unwrap-reveal');
    const rip = frame.getByTestId('unwrap-rip');
    await expect(rip).toBeVisible({ timeout: 10_000 });
    await expect(rip).not.toHaveAttribute('data-live', 'true');
    await offTheBow(page, frame);
    // Held at the paper: it doesn't go on by itself (not for a while, anyway).
    await expect(reveal).toHaveAttribute('data-stage', 'paper');
    await page.waitForTimeout(1200);
    await expect(reveal).toHaveAttribute('data-stage', 'paper');
    // Dragging across it tears some of it off.
    const box = (await rip.boundingBox())!;
    const y = box.y + box.height * 0.4;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    for (const x of [0.7, 0.3, 0.7]) await page.mouse.move(box.x + box.width * x, y, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => Number(await frame.getByTestId('unwrap-3d').getAttribute('data-rip'))).toBeGreaterThan(0.1);
    expect(await reveal.getAttribute('data-stage')).toBe('paper');
    // "Open it for me" finishes it, and then it goes on as usual.
    await frame.getByTestId('unwrap-rip-auto').click();
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 5_000 });
    await expect(rip).toHaveCount(0);

    // Left alone (at the bow), it's all done for you after a few seconds.
    await page.getByTestId('dev-replay').click();
    await expect(rip).toBeVisible({ timeout: 10_000 });
    // "Open it for me" fills up as the time runs out.
    const left = async () => Number(await frame.getByTestId('unwrap-rip-auto').evaluate(b => (b as HTMLElement).style.getPropertyValue('--left')) || 0);
    await expect.poll(left, { timeout: 10_000 }).toBeGreaterThan(0.4);
    await expect(frame.getByTestId('unwrap-rip-auto').getByTestId('fuse-spark')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('open-it-for-me-filling.png') });
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 20_000 });
    // Done for you: no "Got it!".
    await expect(frame.getByTestId('sting')).toHaveCount(0);
});

/** Takes hold of the live paper somewhere near the middle of the gift; where it took hold. */
const holdThePaper = async (page: Page, frame: FrameLocator) => {
    const rip = frame.getByTestId('unwrap-rip');
    const box = (await rip.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
    for (const [dx, dy] of [[0, -40], [30, -60], [0, 0], [0, 15], [-40, -20], [0, -90], [0, 40], [60, 15], [-60, 15], [0, 80]]) {
        await page.mouse.move(cx + dx, cy + dy);
        await page.mouse.down();
        if (await rip.getAttribute('data-holding')) return [cx + dx, cy + dy] as const;
        await page.mouse.up();
    }
    return null;
};

for (const shape of ['tube', 'lumpy', 'poster', 'round'] as const) {
    test(`ripping a ${shape} open yourself, live: grab the paper and pull, and it tears there`, async ({ page }) => {
        const frame = await open(page, { screen: 'unwrap', shape, unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain', tear: 'cloth' });
        const reveal = frame.getByTestId('unwrap-reveal');
        const rip = frame.getByTestId('unwrap-rip');
        await expect(rip).toBeVisible({ timeout: 10_000 });
        await expect(rip).toHaveAttribute('data-live', 'true');
        await offTheBow(page, frame);
        await expect(frame.locator('[data-testid="unwrap-3d"] canvas')).toHaveAttribute('data-live', 'ready', { timeout: 10_000 });
        await expect(reveal).toHaveAttribute('data-stage', 'paper');
        const at = await holdThePaper(page, frame);
        expect(at).not.toBeNull();
        for (let i = 1; i <= 24; i++) {
            await page.mouse.move(at![0] + i * 9, at![1] - i * 6);
            await page.waitForTimeout(30);
        }
        await expect.poll(async () => Number(await frame.getByTestId('unwrap-3d').getAttribute('data-rip')), { timeout: 5_000 }).toBeGreaterThan(0.05);
        await page.mouse.up();
        await frame.getByTestId('unwrap-rip-auto').click();
        await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 6_000 });
    });
}

for (const shape of ['bag', 'sack'] as const) {
    test(`tipping a ${shape} out yourself: it waits, turns over as far as you drag it (and back), and spills once it's over`, async ({ page }) => {
        const frame = await open(page, { screen: 'unwrap', shape, unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain' });
        const reveal = frame.getByTestId('unwrap-reveal');
        const rip = frame.getByTestId('unwrap-rip');
        const host = frame.getByTestId('unwrap-3d');
        // A sack's clip comes off first (a tap does it).
        if (shape === 'sack') {
            await expect(rip).toHaveAttribute('data-phase', 'bow', { timeout: 10_000 });
            const b = (await rip.boundingBox())!;
            await page.mouse.click(b.x + 40, b.y + 40);
        }
        await expect(rip).toHaveAttribute('data-phase', 'dump', { timeout: 10_000 });
        await expect(rip).toContainText('Tip it out');
        await expect(frame.getByTestId('unwrap-rip-auto')).toContainText('Open it for me');
        // Held: it doesn't go over by itself (for a while).
        const heldAt = Number(await host.getAttribute('data-ms'));
        await page.waitForTimeout(1000);
        expect(Number(await host.getAttribute('data-ms'))).toBe(heldAt);
        // Dragged part way: part way over; and back.
        const box = (await rip.boundingBox())!;
        const x = box.x + box.width / 2, y = box.y + box.height * 0.3;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 90, y, { steps: 6 });
        await expect.poll(async () => Number(await host.getAttribute('data-rip'))).toBeGreaterThan(0.2);
        await page.mouse.move(x + 20, y, { steps: 6 });
        await expect.poll(async () => Number(await host.getAttribute('data-rip'))).toBeLessThan(0.15);
        // Right over: it spills, and what's inside comes.
        await page.mouse.move(x + 400, y, { steps: 12 });
        await page.mouse.up();
        await expect(frame.getByTestId('sting')).toHaveText('Dumped!', { timeout: 3_000 });
        await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 6_000 });
        await expect(rip).toHaveCount(0);
    });
}

test('the lid last: once the paper is off it strains, then waits for you; a yank (or a tap) and it flies', async ({ page, browserName }) => {
    test.setTimeout(90_000); // (twice left alone at the paper, a while each)
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain', tear: 'cloth' });
    const reveal = frame.getByTestId('unwrap-reveal');
    const rip = frame.getByTestId('unwrap-rip');
    const host = frame.getByTestId('unwrap-3d');
    await offTheBow(page, frame);
    // Left alone at the paper, the paper's finished for you, but not the lid.
    await expect(rip).toHaveAttribute('data-phase', 'lid', { timeout: 16_000 });
    await expect(rip).toContainText('Pull the lid off');
    await expect(reveal).toHaveAttribute('data-stage', 'lid');
    await page.waitForTimeout(1800);
    const held = await host.getAttribute('data-ms');
    await page.waitForTimeout(600);
    expect(await host.getAttribute('data-ms')).toBe(held);
    await expect(reveal).toHaveAttribute('data-stage', 'lid');
    // Take hold of the lid (a miss is dragged off, not a tap) and yank it up.
    const box = (await rip.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
    let at: [number, number] | null = null;
    for (let dy = -160; dy <= 40 && !at; dy += 10) for (const dx of [0, -40, 40]) {
        await page.mouse.move(cx + dx, cy + dy);
        await page.mouse.down();
        if (await rip.getAttribute('data-holding')) { at = [cx + dx, cy + dy]; break; }
        await page.mouse.move(cx + dx + 15, cy + dy);
        await page.mouse.up();
    }
    expect(at).not.toBeNull();
    for (let i = 1; i <= 40 && (await rip.count()); i++) {
        await page.mouse.move(...yank(browserName, at!, i * 3, -i * 7));
        await page.waitForTimeout(25);
    }
    await page.mouse.up();
    await expect(frame.getByTestId('sting')).toHaveText('Popped!', { timeout: 3_000 });
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 3_000 });

    // A tap anywhere does it too.
    await page.getByTestId('dev-replay').click();
    await offTheBow(page, frame);
    await expect(rip).toHaveAttribute('data-phase', 'lid', { timeout: 16_000 });
    await page.mouse.click(box.x + 40, box.y + 40);
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 3_000 });
});

test('an IOU envelope by hand: peel the seal off (a tap does it), then open the flap', async ({ page }) => {
    const frame = await open(page, { screen: 'unwrap', shape: 'card', unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain' });
    const reveal = frame.getByTestId('unwrap-reveal');
    const rip = frame.getByTestId('unwrap-rip');
    await expect(rip).toHaveAttribute('data-phase', 'bow', { timeout: 10_000 });
    await expect(rip).toContainText('Peel the seal off');
    const box = (await rip.boundingBox())!;
    await page.mouse.click(box.x + 40, box.y + 40);
    // No paper to tear: on to the flap, which waits for you.
    await expect(rip).toHaveAttribute('data-phase', 'lid', { timeout: 6_000 });
    await expect(rip).toContainText('Open the flap');
    await page.waitForTimeout(2_000);
    await expect(reveal).toHaveAttribute('data-stage', 'lid');
    await page.mouse.click(box.x + 40, box.y + 40);
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 3_000 });
});

test('ripping a box open yourself, live: grab the paper and pull, and it tears there (the page never stalls for it)', async ({ page, browserName }) => {
    test.setTimeout(60_000); // (left alone at the bow at the end: a while)
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain' });
    const reveal = frame.getByTestId('unwrap-reveal');
    const rip = frame.getByTestId('unwrap-rip');
    await expect(rip).toBeVisible({ timeout: 10_000 });
    await expect(rip).toHaveAttribute('data-live', 'true');
    await offTheBow(page, frame);
    await expect(rip).toContainText('Grab the paper');
    const canvas = frame.locator('[data-testid="unwrap-3d"] canvas');
    await expect(canvas).toHaveAttribute('data-live', 'ready', { timeout: 10_000 });
    await expect(reveal).toHaveAttribute('data-stage', 'paper');
    await page.waitForTimeout(1200);
    await expect(reveal).toHaveAttribute('data-stage', 'paper');

    // On a slow phone's CPU: tearing it is done in its own worker, so the page doesn't stall for it.
    // (Slowing the CPU, and counting long tasks, is Chrome's alone: elsewhere it's just torn.)
    const chrome = browserName === 'chromium';
    const cdp = chrome ? await page.context().newCDPSession(page) : null;
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    const scene = page.frames().find(f => f.url().includes('embed'))!;

    // Take hold of the paper (pressing where there's no paper takes hold of nothing).
    const box = (await rip.boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await expect(rip).not.toHaveAttribute('data-holding', 'true');
    await page.mouse.up();
    const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
    let at: [number, number] | null = null;
    for (const [dx, dy] of [[0, -40], [30, -60], [0, 0], [-40, -20], [0, -90], [0, 40]]) {
        await page.mouse.move(cx + dx, cy + dy);
        await page.mouse.down();
        if (await rip.getAttribute('data-holding')) { at = [cx + dx, cy + dy]; break; }
        await page.mouse.up();
    }
    expect(at).not.toBeNull();
    if (chrome) await scene.evaluate(() => {
        const w = window as unknown as { __longTasks: number[] };
        w.__longTasks = [];
        new PerformanceObserver(list => { for (const e of list.getEntries()) w.__longTasks.push(e.duration); }).observe({ type: 'longtask' });
    });
    // Pull it up and away: it tears, and some of it comes off. (Stop pulling once some has: on a slow
    // machine the full pull sometimes tore all of it off, and it went on to the lid.)
    const torn = async () => Number(await frame.getByTestId('unwrap-3d').getAttribute('data-rip'));
    for (let i = 1; i <= 24 && (await torn()) <= 0.05; i++) {
        await page.mouse.move(...yank(browserName, at!, i * 9, -i * 6));
        await page.waitForTimeout(30);
    }
    await expect.poll(async () => Number(await frame.getByTestId('unwrap-3d').getAttribute('data-rip')), { timeout: 5_000 }).toBeGreaterThan(0.05);
    await page.mouse.up();
    const longTasks = chrome ? await scene.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks) : [];
    // (Torn on the page, it stalled every frame. Slowed down six times on a busy machine, the page
    // itself has the odd task a little over 100 ms: a few of those, and none long.)
    expect(longTasks.filter(d => d > 100).length, `long tasks: ${longTasks.map(Math.round).join(', ')}`).toBeLessThanOrEqual(3);
    expect(longTasks.filter(d => d > 250)).toEqual([]);
    // (Firefox rounds the worker's clock: a step at full speed reads 0 there.)
    if (chrome) expect(Number(await canvas.getAttribute('data-live-step-ms'))).toBeGreaterThan(0);
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    expect(await reveal.getAttribute('data-stage')).toBe('paper');

    // "Open it for me" pulls off the rest, and then it goes on as usual.
    await frame.getByTestId('unwrap-rip-auto').click();
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 5_000 });
    await expect(rip).toHaveCount(0);

    // Left alone (at the bow), it's all done for you after a few seconds.
    await page.getByTestId('dev-replay').click();
    await expect(rip).toBeVisible({ timeout: 10_000 });
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 20_000 });
});

test("watching someone rip it open: your reveal holds at the paper with theirs, pulls it as they do, and goes on when they're done", async ({ page }) => {
    // The dev room's stand-in opener (scriptedRip): at the paper, pulls the box's top off, then has the rest done.
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, rip: false, ripWatch: true, me: 'watcher', speed: 1, backdrop: 'plain' });
    const reveal = frame.getByTestId('unwrap-reveal');
    await expect(frame.getByTestId('unwrap-rip-watch')).toContainText('Priya is ripping it open', { timeout: 10_000 });
    await expect(frame.getByTestId('unwrap-3d')).toHaveAttribute('data-following', 'true');
    // No ripping it yourself.
    await expect(frame.getByTestId('unwrap-rip')).toHaveCount(0);
    // Their pull tears it here too, and it stays at the paper well past when the lid would usually come.
    await expect.poll(async () => Number(await frame.getByTestId('unwrap-3d').getAttribute('data-rip')), { timeout: 5_000 }).toBeGreaterThan(0.05);
    await page.waitForTimeout(800);
    await expect(reveal).toHaveAttribute('data-stage', 'paper');
    // They're done: so is this, and the lid and the rest come.
    await expect(reveal).toHaveAttribute('data-stage', 'open', { timeout: 8_000 });
    await expect(frame.getByTestId('unwrap-rip-watch')).toHaveCount(0);
});

test('pulling the bow off yourself: it waits at the bow, gives as you pull, and pops off', async ({ page, browserName }) => {
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, rip: true, me: 'opener', speed: 1, backdrop: 'plain' });
    const rip = frame.getByTestId('unwrap-rip');
    const host = frame.getByTestId('unwrap-3d');
    await expect(rip).toHaveAttribute('data-phase', 'bow', { timeout: 10_000 });
    await expect(rip).toContainText('Pull the bow off');
    // Held at the bow: the reveal's clock stops there.
    const heldAt = Number(await host.getAttribute('data-ms'));
    await page.waitForTimeout(1000);
    expect(Number(await host.getAttribute('data-ms'))).toBe(heldAt);
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'present');
    // Take hold of the bow (on top of the box) and yank it up and away.
    const box = (await rip.boundingBox())!;
    const cx = box.x + box.width / 2, cy = box.y + box.height * 0.42;
    let at: [number, number] | null = null;
    for (let dy = -170; dy <= 0 && !at; dy += 10) {
        await page.mouse.move(cx, cy + dy);
        await page.mouse.down();
        if (await rip.getAttribute('data-holding')) at = [cx, cy + dy];
        else await page.mouse.up();
    }
    expect(at).not.toBeNull();
    for (let i = 1; i <= 40 && Number(await host.getAttribute('data-ms')) === heldAt; i++) {
        await page.mouse.move(...yank(browserName, at!, i * 5, -i * 10));
        await page.waitForTimeout(20);
    }
    await page.mouse.up();
    // Done by hand: a "Got it!" pops up.
    await expect(frame.getByTestId('sting')).toHaveText('Got it!', { timeout: 3_000 });
    // Off: the clock goes on from the bow's beat (the ribbon comes off), then waits at the paper.
    await expect.poll(async () => Number(await host.getAttribute('data-ms'))).toBeGreaterThan(heldAt);
    await expect(rip).toHaveAttribute('data-phase', 'paper', { timeout: 5_000 });
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'paper');
    await frame.getByTestId('unwrap-rip-auto').click();
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 5_000 });
});

test("a steal's snatch by hand: the thief grabs it and rips it away (or taps), the one robbed just watches", async ({ page }) => {
    test.setTimeout(60_000);
    // The thief: it holds where they've got hold of it; a pull strains it their way, and springs back.
    const frame = await open(page, { screen: 'steal', stealMe: 'thief', stealTug: true, stealsLeft: 1, speed: 1, startAt: 0, stealGetaway: 'tiptoe' });
    const reveal = frame.getByTestId('steal-reveal');
    await expect(reveal).toHaveAttribute('data-tug', 'on', { timeout: 10_000 });
    await expect(frame.getByTestId('steal-tug')).toContainText('Snatch it!');
    await expect(reveal).toHaveAttribute('data-figures', '3d', { timeout: 10_000 });
    const pad = (await frame.getByTestId('steal-tug-pad').boundingBox())!;
    const x0 = pad.x + pad.width * 0.4, y0 = pad.y + pad.height * 0.3;
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + 100, y0, { steps: 5 });
    await expect.poll(async () => Number(await reveal.getAttribute('data-tug-x'))).toBeGreaterThan(0.4);
    await page.screenshot({ path: test.info().outputPath('steal-snatch-thief.png') });
    await page.mouse.up();
    await expect.poll(async () => Number(await reveal.getAttribute('data-tug-x'))).toBe(0);
    await expect(reveal).toHaveAttribute('data-tug', 'on');
    // A full pull rips it free, and it plays on from there.
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + 220, y0 - 40, { steps: 8 });
    await page.mouse.up();
    await expect(reveal).toHaveAttribute('data-tug', 'off', { timeout: 3_000 });
    await expect(frame.getByTestId('sting')).toHaveText('Mine!', { timeout: 3_000 });
    await expect(reveal).toHaveAttribute('data-stage', /snatch|land|count|lock/);
    await expect(frame.getByTestId('steal-reveal-banner')).toBeVisible({ timeout: 3_000 });

    // A tap snatches it at once.
    await page.getByTestId('dev-replay').click();
    await expect(reveal).toHaveAttribute('data-tug', 'on', { timeout: 10_000 });
    await page.mouse.click(x0, y0);
    await expect(reveal).toHaveAttribute('data-tug', 'off', { timeout: 3_000 });
    await expect(frame.getByTestId('sting')).toHaveText('Mine!', { timeout: 3_000 });

    // Left alone, "Just take it" fills up, and then it's taken for you.
    await page.getByTestId('dev-replay').click();
    await expect(reveal).toHaveAttribute('data-tug', 'on', { timeout: 10_000 });
    const left = async () => Number(await frame.getByTestId('steal-tug-take').evaluate(b => (b as HTMLElement).style.getPropertyValue('--left')) || 0);
    await expect.poll(left, { timeout: 6_000 }).toBeGreaterThan(0.4);
    // A spark burns along its fill (a fuse).
    await expect(frame.getByTestId('steal-tug-take').getByTestId('fuse-spark')).toBeVisible();
    await expect(reveal).toHaveAttribute('data-tug', 'off', { timeout: 6_000 });
    // Taken for you: no "Mine!".
    await expect(frame.getByTestId('sting')).toHaveCount(0);

    // The one robbed: nothing to do but watch it go (no pad, no button).
    await page.getByTestId('dev-steal-me').selectOption('victim');
    await page.getByTestId('dev-replay').click();
    await expect(reveal).toHaveAttribute('data-tug', 'on', { timeout: 10_000 });
    await expect(frame.getByTestId('steal-tug')).toContainText('Bea is taking it!');
    await expect(frame.getByTestId('steal-tug-pad')).toHaveCount(0);
    await expect(frame.getByTestId('steal-tug-take')).toHaveCount(0);
    await expect(frame.getByTestId('steal-reveal-robbed')).toHaveText("You've been robbed!", { timeout: 10_000 });
});

test('a lump knocked over lies where it flops (but never upside down); a sack rocks back up', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 16, labOpened: 0 });
    const gift = (shape: string) => frame.locator(`[data-testid="table-wrapped-gift"][data-shape="${shape}"]`).first().getAttribute('data-gift-id');
    await expect(frame.locator('[data-testid="table-wrapped-gift"][data-shape="lumpy"]').first()).toBeAttached({ timeout: 15_000 });
    const lump = (await gift('lumpy'))!;
    const sack = await frame.locator('[data-testid="table-wrapped-gift"][data-shape="sack"]').count() ? await gift('sack') : null;
    const body = frame.locator('body');
    await expect.poll(() => body.evaluate(() => typeof (window as { __tip?: unknown }).__tip)).toBe('function');
    await body.evaluate((_, ids) => { for (const id of ids) if (id) (window as unknown as { __tip: (id: string, rad: number) => void }).__tip(id, 1.4); }, [lump, sack]);
    const tilt = (id: string) => body.evaluate((_, g) => (window as unknown as { __tiltOf: (id: string) => number | null }).__tiltOf(g), id);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: test.info().outputPath('lump-lying.png') });
    // The lump stays over (on its side, more or less).
    expect(await tilt(lump)).toBeGreaterThan(40);
    // A sack rocks back up (near upright).
    if (sack) expect(await tilt(sack)).toBeLessThan(20);
    // But never upside down: turned over, it rolls back onto its side.
    await page.getByTestId('dev-replay').click();
    await expect.poll(() => tilt(lump), { timeout: 15_000 }).toBeLessThan(5);
    await body.evaluate((_, id) => (window as unknown as { __tip: (id: string, rad: number) => void }).__tip(id, 2.8), lump);
    // (It's over on its side again within a frame or two of being turned over.)
    await expect.poll(() => tilt(lump), { timeout: 5_000 }).toBeLessThan(100);
    await page.waitForTimeout(1500);
    expect(await tilt(lump)).toBeGreaterThan(40);
});

test("a thief runs over toward their cursor (where they went for it), round the table", async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 2 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const body = frame.locator('body');
    type XZ = { x: number; z: number };
    // Everyone seated: __pawnAt comes with the table, and a figure once the table has drawn its seat (a
    // slow page, WebKit drawing in software, has the first and not yet all five of the second).
    const pawns = () => body.evaluate(() => {
        const at = (window as unknown as { __pawnAt?: (w: number) => XZ | null }).__pawnAt;
        return at ? [0, 1, 2, 3, 4].map(i => at(i)) : null;
    });
    await expect.poll(async () => (await pawns())?.every(Boolean) ?? false, { timeout: 15_000 }).toBe(true);
    const seats = (await pawns()) as XZ[];
    // Between two seats (no one's there): your cursor, out over the table that way.
    const a1 = Math.atan2(seats[1].z, seats[1].x), a2 = Math.atan2(seats[2].z, seats[2].x);
    let mid = (a1 + a2) / 2;
    if (Math.abs(a1 - a2) > Math.PI) mid += Math.PI;
    const cursor: [number, number, number] = [Math.cos(mid) * 1.5, 0.9, Math.sin(mid) * 1.5];
    // Follow you (seat 0) as you go, every frame, in the page: you get well away from your seat.
    // (Your cursor stays live there all along, as if you were moving it.)
    const home = seats[0];
    const canvas = frame.getByTestId('table-canvas');
    await canvas.evaluate(c => { delete (c as HTMLElement).dataset.grabReach; });
    await body.evaluate((_, [c, h]) => {
        const w = window as unknown as { __cursorAt: (w: number, p: number[]) => void; __pawnAt: (w: number) => XZ; __far?: number; __follow?: number };
        w.__far = 0;
        w.__follow = window.setInterval(() => w.__cursorAt(0, c as number[]), 40);
        const f = () => {
            const at = w.__pawnAt(0);
            w.__far = Math.max(w.__far!, Math.hypot(at.x - (h as XZ).x, at.z - (h as XZ).z));
            if (w.__follow) requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
    }, [cursor, home] as const);
    await page.getByTestId('dev-lab-steal-to-me').click();
    // Where they went for it, as they grabbed it: by the table, the way your cursor is. (Read off the scene
    // at the grab, not from frames drawn: a busy page, behind the steal's splash, can skip a second of frames,
    // the moment at the grab among them, and the furthest frame drawn then falls short.)
    await expect(canvas).toHaveAttribute('data-grab-reach', /./, { timeout: 10_000 });
    const [rx, rz] = (await canvas.getAttribute('data-grab-reach'))!.split(' ').map(Number);
    await page.waitForTimeout(500);
    const farD = await body.evaluate(() => {
        const w = window as unknown as { __far: number; __follow?: number };
        window.clearInterval(w.__follow);
        w.__follow = 0;
        return w.__far;
    });
    expect(farD).toBeGreaterThan(1);
    expect(Math.hypot(rx - home.x, rz - home.z)).toBeGreaterThan(1);
    let off = Math.atan2(rz, rx) - mid;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    expect(Math.abs(off)).toBeLessThan(0.15);
});

test("whoever's up walks round the table after their cursor while they choose, and back to their seat when their turn passes", async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 0 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const body = frame.locator('body');
    type XZ = { x: number; z: number };
    const pawns = () => body.evaluate(() => {
        const at = (window as unknown as { __pawnAt?: (w: number) => XZ | null }).__pawnAt;
        return at ? [0, 1, 2, 3, 4].map(i => at(i)) : null;
    });
    await expect.poll(async () => (await pawns())?.every(Boolean) ?? false, { timeout: 15_000 }).toBe(true);
    const seats = (await pawns()) as XZ[];
    // Seat 1 is up (someone else, on this screen: as everyone else sees them). Their cursor goes out over
    // the table between seats 2 and 3, the far side from them.
    const a2 = Math.atan2(seats[2].z, seats[2].x), a3 = Math.atan2(seats[3].z, seats[3].x);
    let mid = (a2 + a3) / 2;
    if (Math.abs(a2 - a3) > Math.PI) mid += Math.PI;
    const cursor: [number, number, number] = [Math.cos(mid) * 1.5, 0.9, Math.sin(mid) * 1.5];
    const place = () => body.evaluate((_, p) => (window as unknown as { __cursorAt: (w: number, p: number[]) => void }).__cursorAt(1, p), cursor);
    const home = seats[1];
    const nearest = Math.min(...seats.map(s => Math.hypot(s.x, s.z)));
    const angleOff = (at: XZ) => { const d = Math.atan2(at.z, at.x) - mid; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    let last = home, lastT = 0, fastest = 0;
    const path: XZ[] = [];
    // How far seat 2 (whom they go right past) steps aside, every frame (a runner goes by quickly).
    await body.evaluate((_, s2) => {
        const w = window as unknown as { __pawnAt: (w: number) => XZ; __aside: number };
        w.__aside = 0;
        const f = () => {
            const at = w.__pawnAt(2);
            w.__aside = Math.max(w.__aside, Math.hypot(at.x - s2.x, at.z - s2.z));
            requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
    }, seats[2]);
    const until = Date.now() + 8000;
    while (Date.now() < until) {
        await place();
        const { at, t } = await body.evaluate(() => ({ at: (window as unknown as { __pawnAt: (w: number) => XZ }).__pawnAt(1), t: performance.now() }));
        path.push(at);
        if (lastT) fastest = Math.max(fastest, Math.hypot(at.x - last.x, at.z - last.z) / ((t - lastT) / 1000));
        last = at;
        lastT = t;
        if (angleOff(at) < 0.05) break;
        await page.waitForTimeout(50);
    }
    await page.screenshot({ path: test.info().outputPath('walked-over.png') });
    // They got there: level with the cursor, out past the table's edge.
    expect(angleOff(last)).toBeLessThan(0.05);
    // Round the table, never across it (always off its top, and no nearer the middle than the nearest seat), at a walk (no jumps or dashes).
    const [hw, hd] = (await frame.getByTestId('table-canvas').getAttribute('data-table'))!.split(' ').map(Number);
    for (const at of path) {
        expect(Math.abs(at.x) > hw + 0.3 || Math.abs(at.z) > hd + 0.3).toBe(true);
        expect(Math.hypot(at.x, at.z)).toBeGreaterThan(nearest - 0.05);
    }
    expect(path.length).toBeGreaterThan(2);
    expect(fastest).toBeLessThan(5); // (a long way round, they run)
    // Running, they kicked up dust; and nobody walked through anybody: seat 2 made room.
    expect(Number(await frame.getByTestId('table-canvas').getAttribute('data-dust') ?? 0)).toBeGreaterThan(2);
    const aside = await body.evaluate(() => (window as unknown as { __aside: number }).__aside);
    expect(aside).toBeGreaterThan(0.1);
    expect(aside).toBeLessThan(0.5);
    // The others, well away, are left where they sit.
    for (const i of [0, 4]) {
        const at = await body.evaluate((_, w) => (window as unknown as { __pawnAt: (w: number) => XZ }).__pawnAt(w), i);
        expect(Math.hypot(at.x - seats[i].x, at.z - seats[i].z)).toBeLessThan(0.01);
    }
    // A reaction (they gasp at a steal, say) stops them where they are, mid-walk, rather than sending them home.
    const back: [number, number, number] = [home.x * 0.5, 0.9, home.z * 0.5];
    const placeBack = () => body.evaluate((_, p) => (window as unknown as { __cursorAt: (w: number, p: number[]) => void }).__cursorAt(1, p), back);
    const at1 = () => body.evaluate(() => (window as unknown as { __pawnAt: (w: number) => XZ }).__pawnAt(1));
    await placeBack();
    await expect.poll(async () => { await placeBack(); const at = await at1(); return Math.hypot(at.x - last.x, at.z - last.z); }, { timeout: 5_000 }).toBeGreaterThan(0.4);
    // (Timed in the page: a gasp is over in 1.3 s.)
    const [stopped, still] = await body.evaluate(async () => {
        const w = window as unknown as { __emote: (k: string, w: number) => void; __pawnAt: (w: number) => XZ };
        const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
        w.__emote('gasp', 1);
        await wait(300); // (a step or two to stop)
        const a = w.__pawnAt(1);
        await wait(600);
        return [a, w.__pawnAt(1)];
    });
    expect(Math.hypot(still.x - stopped.x, still.z - stopped.z)).toBeLessThan(0.02);
    expect(Math.hypot(still.x - home.x, still.z - home.z)).toBeGreaterThan(0.5);
    // Their turn passes: back to their seat.
    await page.getByTestId('dev-lab-turn').click();
    await expect.poll(async () => {
        const at = await body.evaluate(() => (window as unknown as { __pawnAt: (w: number) => XZ }).__pawnAt(1));
        return Math.hypot(at.x - home.x, at.z - home.z);
    }, { timeout: 10_000 }).toBeLessThan(0.01);
    // And everyone who made room is back in their seat.
    for (const i of [0, 2, 3, 4]) {
        await expect.poll(async () => {
            const at = await body.evaluate((_, w) => (window as unknown as { __pawnAt: (w: number) => XZ }).__pawnAt(w), i);
            return Math.hypot(at.x - seats[i].x, at.z - seats[i].z);
        }, { timeout: 5_000 }).toBeLessThan(0.01);
    }
});

test("with reduced motion, whoever's up stays in their seat", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 0 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const body = frame.locator('body');
    type XZ = { x: number; z: number };
    const at1 = () => body.evaluate(() => (window as unknown as { __pawnAt?: (w: number) => XZ | null }).__pawnAt?.(1) ?? null);
    await expect.poll(at1, { timeout: 15_000 }).not.toBeNull();
    const home = (await at1())!;
    const cursor: [number, number, number] = [-home.x * 0.6, 0.9, -home.z * 0.6];
    for (let i = 0; i < 20; i++) {
        await body.evaluate((_, p) => (window as unknown as { __cursorAt: (w: number, p: number[]) => void }).__cursorAt(1, p), cursor);
        await page.waitForTimeout(50);
    }
    const at = (await at1())!;
    expect(Math.hypot(at.x - home.x, at.z - home.z)).toBeLessThan(0.01);
});

test("many steals in a row never cost the table its 3D (each splash gives its WebGL context back)", async ({ page }) => {
    test.setTimeout(240_000);
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 3 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const table = frame.getByTestId('table-canvas');
    // A browser holds ~16 WebGL contexts at once, then drops the oldest: the table's.
    await table.evaluate(c => {
        (window as unknown as { tableLost: number }).tableLost = 0;
        c.addEventListener('webglcontextlost', () => { (window as unknown as { tableLost: number }).tableLost++; });
    });
    for (let i = 0; i < 20; i++) {
        await page.getByTestId('dev-lab-steal-others').click();
        await expect(frame.getByTestId('steal-cutscene')).toHaveAttribute('data-ready', 'true', { timeout: 10_000 });
        await frame.getByTestId('steal-reveal-skip').click();
        await expect(frame.getByTestId('steal-reveal')).toHaveCount(0, { timeout: 15_000 });
    }
    expect(await table.evaluate(() => (window as unknown as { tableLost: number }).tableLost)).toBe(0);
    const alive = await table.evaluate(c => {
        const gl = (c as HTMLCanvasElement).getContext('webgl2') ?? (c as HTMLCanvasElement).getContext('webgl');
        return !!gl && !gl.isContextLost();
    });
    expect(alive).toBe(true);
});

test("the table gets its 3D back if the browser loses it (given back, or built again on a fresh canvas)", async ({ page }) => {
    test.setTimeout(90_000);
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 2 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const table = frame.getByTestId('table-canvas');
    await expect(table).toHaveAttribute('data-trash', /\d/);
    const lose = (restoreAfterMs: number | null) => table.evaluate((c, ms) => {
        const gl = (c as HTMLCanvasElement).getContext('webgl2') ?? (c as HTMLCanvasElement).getContext('webgl');
        const ext = gl?.getExtension('WEBGL_lose_context');
        (c as HTMLCanvasElement).dataset.marked = 'old';
        ext?.loseContext();
        if (ms !== null) setTimeout(() => ext?.restoreContext(), ms);
    }, restoreAfterMs);
    const alive = () => table.evaluate(c => {
        const gl = (c as HTMLCanvasElement).getContext('webgl2') ?? (c as HTMLCanvasElement).getContext('webgl');
        return !!gl && !gl.isContextLost();
    });

    // Given back soon: the same canvas carries on.
    await lose(300);
    await expect.poll(alive, { timeout: 5_000 }).toBe(true);
    await expect(table).toHaveAttribute('data-marked', 'old');

    // Not given back: a fresh canvas, and the table is built again on it (its seats and gifts and all).
    await lose(null);
    await expect(table).not.toHaveAttribute('data-marked', 'old', { timeout: 8_000 });
    await expect.poll(alive, { timeout: 5_000 }).toBe(true);
    await expect(table).toHaveAttribute('data-trash', /\d/);
    // And it still works: a steal plays at the table.
    await page.getByTestId('dev-lab-steal-others').click();
    await expect(frame.getByTestId('steal-reveal')).toBeVisible();
});

// A frame that throws (a bug, a driver hiccup) mustn't stop the 3D for good, or leave something stuck over the page.
/** Makes a canvas's WebGL draw calls throw the first `fails` times (then they work, and are counted in data-draws). */
const breakDraws = (canvas: ReturnType<FrameLocator['getByTestId']>, fails: number) => canvas.evaluate((c, fails) => {
    const el = c as HTMLCanvasElement;
    const gl = (el.getContext('webgl2') ?? el.getContext('webgl'))! as WebGL2RenderingContext;
    let left = fails, draws = 0;
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
        const real = (gl[name] as (...a: unknown[]) => void).bind(gl);
        (gl as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => {
            if (left > 0) { left--; throw new Error('test: a draw call failed'); }
            el.dataset.draws = String(++draws);
            real(...a);
        };
    }
}, fails);

test('a table frame that throws: the table carries on drawing', async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: 5, labOpened: 2 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', '5');
    const table = frame.getByTestId('table-canvas');
    await expect(table).toHaveAttribute('data-trash', /\d/);
    await breakDraws(table, 3);
    // Something to draw: the window changes size.
    await page.setViewportSize({ width: 1100, height: 760 });
    await expect(table).toHaveAttribute('data-draws', /\d/, { timeout: 5_000 });
    // And it keeps going: another change is drawn too.
    const before = Number(await table.getAttribute('data-draws'));
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(async () => Number(await table.getAttribute('data-draws')), { timeout: 5_000 }).toBeGreaterThan(before);
});

test("a steal splash frame that throws: the splash ends (it isn't left up, waiting for ever)", async ({ page }) => {
    // The snatch by hand runs on its own frames (it waits for the thief); played on a loop, so its end shows as the next one.
    const frame = await open(page, { screen: 'steal', stealMe: 'thief', stealTug: true, stealsLeft: 1, speed: 1, startAt: 0, loop: true });
    const splash = frame.getByTestId('steal-reveal');
    await expect(splash).toHaveAttribute('data-tug', 'on', { timeout: 10_000 });
    // Its next frame throws (writing how far it's pulled).
    await splash.evaluate(el => {
        el.setAttribute('data-marked', 'old');
        Object.defineProperty(el, 'dataset', { get: () => new Proxy({}, { set: () => { throw new Error('test: a splash frame failed'); } }) });
    });
    // It ended (and the loop played the next): it didn't sit there waiting on a dead clock.
    await expect(splash).not.toHaveAttribute('data-marked', 'old', { timeout: 3_000 });
});

test('a 3D unwrap frame that throws: the 2D reveal takes over, and it still opens', async ({ page }) => {
    const frame = await open(page, { screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 4, backdrop: 'plain', loop: false });
    const canvas = frame.getByTestId('unwrap3d-canvas');
    await expect(canvas).toBeVisible();
    await breakDraws(canvas, 1_000_000);
    await expect(canvas).toHaveCount(0, { timeout: 5_000 });
    await expect(frame.getByTestId('reveal-box')).toBeVisible();
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 10_000 });
});

// 14: a big table (two rings of seats). 24: past 16, where only whoever's up has their hovering shared.
for (const n of [14, 24]) test(`at a big table (${n}), whoever's up walks round after their cursor too, never across`, async ({ page }) => {
    const frame = await open(page, { screen: 'table', labPlayers: n, labOpened: 0 });
    await expect(frame.getByTestId('table-lab')).toHaveAttribute('data-players', String(n));
    const body = frame.locator('body');
    type XZ = { x: number; z: number };
    const pawn = (i: number) => body.evaluate((_, i) => (window as unknown as { __pawnAt?: (w: number) => XZ | null }).__pawnAt?.(i) ?? null, i);
    await expect.poll(async () => !!(await pawn(1)) && !!(await pawn(n / 2 + 1)), { timeout: 15_000 }).toBe(true);
    const home = (await pawn(1))!, far = (await pawn(n / 2 + 1))!;
    // Their cursor goes out over the table toward a seat across from them.
    const a = Math.atan2(far.z, far.x);
    const spot = [Math.cos(a) * 1.2, 0.9, Math.sin(a) * 1.2];
    const nearest = Math.min(...(await Promise.all([...Array(n).keys()].map(pawn))).map(s => Math.hypot(s!.x, s!.z)));
    // Each step puts the cursor there again, as a real mouse keeps doing (a cursor quiet for 3 s counts as
    // gone), and reads where they stand and how far their eyes are on it, all at once: a busy page answers
    // slowly (CI's took a third of a second a call), so this goes by the clock, not a count of steps.
    let moved = 0, eyes = 0;
    const until = Date.now() + 12_000;
    while (Date.now() < until && !(moved > 1 && eyes > 0.5)) {
        await page.waitForTimeout(100);
        const { at, weight } = await body.evaluate((_, spot) => {
            const w = window as unknown as { __cursorAt: (w: number, p: number[]) => void; __pawnAt: (w: number) => XZ | null; __lookOf: (w: number) => { weight: number } | null };
            w.__cursorAt(1, spot);
            return { at: w.__pawnAt(1)!, weight: w.__lookOf(1)?.weight ?? 0 };
        }, spot);
        eyes = Math.max(eyes, weight);
        moved = Math.max(moved, Math.hypot(at.x - home.x, at.z - home.z));
        // Round the table: never nearer its middle than the nearest seat.
        expect(Math.hypot(at.x, at.z)).toBeGreaterThan(nearest - 0.3);
    }
    expect(moved).toBeGreaterThan(1);
    // And their eyes are on it as they go (their head turned to the spot, not just their feet going there).
    expect(eyes).toBeGreaterThan(0.5);
});
