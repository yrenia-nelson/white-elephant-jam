import { test, expect } from '@playwright/test';

// The dev test room (dev server only): the gift-opening and steal screens on their own.
test('dev test room plays the open and steal screens, full window and in a phone-sized frame', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.removeItem('white_elephant_devroom'));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap-reveal')).toBeVisible();
    // It plays over a game table, as in a game (or a plain page, when that's turned off).
    await expect(frame.getByTestId('table-view')).toBeVisible();
    await page.getByTestId('dev-backdrop').uncheck();
    await expect(frame.getByTestId('table-view')).toHaveCount(0);
    await page.getByTestId('dev-backdrop').check();
    await expect(frame.getByTestId('table-view')).toBeVisible();
    // The stage sits above the docked panel: nothing covers the animation.
    const stage = (await page.getByTestId('dev-stage').boundingBox())!;
    const panel = (await page.getByRole('region', { name: 'Dev test room controls' }).boundingBox())!;
    expect(stage.y + stage.height).toBeLessThanOrEqual(panel.y + 1);
    await page.getByTestId('dev-screen-steal').click();
    await expect(frame.getByTestId('steal-reveal')).toBeVisible();
    await page.getByTestId('dev-replay').click();
    await expect(frame.getByTestId('steal-reveal')).toBeVisible();

    // A phone-sized frame is a real page of that size (scaled down to fit the stage if need be).
    await page.getByTestId('dev-frame-size').selectOption('phone');
    await expect(frame.getByTestId('steal-reveal')).toBeVisible();
    expect(await page.getByTestId('dev-frame').evaluate(el => (el as HTMLIFrameElement).contentWindow!.innerWidth)).toBe(390);
    await page.getByTestId('dev-steal-me').selectOption('thief');
    await expect(frame.getByText(/^You stole /)).toBeVisible();
});

// The 3D unwrap prototype: the gift is drawn in 3D over the reveal (no flat art), and what's inside
// and the banner still come up from the 2D reveal.
test('dev test room plays the 3D unwrap prototype for a box', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1 })));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
    await expect(frame.getByTestId('reveal-box')).toHaveCount(0);
    // The wrapping's simulation runs in a worker, off the page's thread, while the gift flies in.
    await expect(frame.getByTestId('unwrap3d-canvas')).toHaveAttribute('data-cloth', 'ready');
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
    await expect(frame.getByTestId('unwrap-reveal-description')).not.toBeEmpty();
    // Every shape unwraps in 3D (as cloth), a lumpy one too.
    await page.getByRole('combobox').filter({ has: page.locator('option[value="lumpy"]') }).selectOption('lumpy');
    await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
    await expect(frame.getByTestId('reveal-box')).toHaveCount(0);
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
});

// A slow device: the CPU slowed six times (roughly a cheap phone). The wrapping is worked out in a
// worker, so the page never stalls for it; if it's late, the tearing starts later instead.
test('3D unwrap on a slowed-down CPU: no long stalls, and it still opens', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 7, backdrop: 'plain' })));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    // Watch for long tasks in the reveal's page, then play it from the top with a fresh tear.
    const reveal = page.frames().find(f => f.url().includes('embed'))!;
    await reveal.evaluate(() => {
        (window as unknown as { longTasks: number[] }).longTasks = [];
        new PerformanceObserver(l => l.getEntries().forEach(e => (window as unknown as { longTasks: number[] }).longTasks.push(e.duration))).observe({ type: 'longtask' });
    });
    await page.getByTestId('dev-tear-seed').fill('23');
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 20_000 });
    const cloth = await frame.getByTestId('unwrap3d-canvas').getAttribute('data-cloth');
    const longTasks = await reveal.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log(`slowed 6x: cloth ${cloth}, long tasks ${longTasks.map(Math.round).join(', ') || 'none'} ms`);
    expect(['ready', 'late']).toContain(cloth);
    // Starting the reveal (the 3D renderer and the page) can take a beat; nothing near a simulation's length.
    expect(Math.max(0, ...longTasks)).toBeLessThan(600);
});

// Results that come back late (a very slow device) don't freeze anything: the paper waits, wrapped.
test('3D unwrap with late results: the paper waits, then tears', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 3, workerDelay: 3000, backdrop: 'plain' })));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap3d-canvas')).toHaveAttribute('data-cloth', 'pending');
    await expect(frame.getByTestId('unwrap3d-canvas')).toHaveAttribute('data-cloth', 'late', { timeout: 8000 });
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
});
