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
    await page.getByTestId('dev-shape').selectOption('lumpy');
    await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
    await expect(frame.getByTestId('reveal-box')).toHaveCount(0);
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
});

// A slow device: the CPU slowed six times (roughly a cheap phone). The wrapping is worked out in a
// worker, so the page never stalls for it; if it's late, the tearing starts later instead.
test('3D unwrap on a slowed-down CPU: no long stalls, and it still opens', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'slows the CPU through Chrome DevTools');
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

// Each wrapping sounds like what the 3D unwrap shows (src/audio/unwrapSounds.ts): a bag or paper sack
// is tipped out, not torn, and a sack's closure comes off its own way.
test('3D unwrap sounds: each wrapping its own, a bag or sack never tears', async ({ page }) => {
    await page.goto('/dev');
    const show = async (s: Record<string, unknown>) => {
        await page.evaluate(s => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', unwrap3d: true, speed: 1, backdrop: 'plain', ...s })), s);
        await page.reload();
        const frame = page.frameLocator('[data-testid="dev-frame"]');
        if (s.unwrap3d !== false) await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
        else await expect(frame.getByTestId('unwrap-reveal')).toBeVisible();
        return (await frame.getByTestId('unwrap-reveal').getAttribute('data-sound-plan'))!.split(' ');
    };
    const box = await show({ shape: 'box' });
    expect(box).toEqual(expect.arrayContaining(['ribbon', 'tear', 'knock', 'lidOff']));
    const bag = await show({ shape: 'bag' });
    expect(bag).toEqual(expect.arrayContaining(['lift', 'spill', 'land']));
    expect(bag).not.toContain('tear');
    // The look picks a sack's closure: a staple, tape, then a clothespin.
    for (const [look, closure] of [[0, 'staple'], [1, 'tape'], [2, 'clip']] as const) {
        const sack = await show({ shape: 'sack', look });
        expect(sack).toEqual(expect.arrayContaining([closure, 'unroll', 'sackOpen', 'spill', 'land']));
        expect(sack).not.toContain('tear');
    }
    expect(await show({ shape: 'card' })).toEqual(expect.arrayContaining(['seal', 'flutter', 'cardSlide']));
    expect(await show({ shape: 'box', nested: true, size: 'huge' })).toContain('packing');
    // Without the 3D unwrap the flat reveal tears its paper whatever the shape, and sounds it.
    expect(await show({ shape: 'bag', unwrap3d: false })).toContain('tear');
});

// Every wrapping's score plays without an error (a bad time or ramp would throw in Web Audio, and only
// with sound on) and makes a sound; a bag is quiet where a box's paper rips.
test('every unwrap score renders (offline), and a bag makes no ripping noise', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/dev');
    const result = await page.evaluate(async () => {
        const sfx = await import('/src/audio/sfx.ts' as string);
        const u = await import('/src/audio/unwrapSounds.ts' as string);
        const shapes = ['box', 'flat', 'tube', 'bag', 'lumpy', 'sack', 'longbox', 'tallbox', 'round', 'card'];
        const wraps: Array<[string, unknown, string?]> = [];
        for (const shape of shapes) {
            wraps.push([shape, { size: 'shoebox', shape }]);
            wraps.push([`${shape}+box`, { size: 'big', shape, nested: true }]);
            wraps.push([`${shape}+pocket`, { size: 'pocket', shape }]);
        }
        for (const c of ['tape', 'clip']) wraps.push([`sack:${c}`, { size: 'shoebox', shape: 'sack' }, c]);
        const plans: Array<[string, unknown]> = [...wraps.map(([k, w, c]) => [k, u.unwrapSoundPlan(u.unwrapSoundGift(w, c))] as [string, unknown]),
            ['flat-reveal', u.unwrapSoundPlan(null)], ['reduced', u.unwrapSoundPlan(null, true)]];
        const out: Record<string, { peak: number; paper: number }> = {};
        for (const [k, plan] of plans) {
            const buf: AudioBuffer = await sfx.renderCeremony(plan, 7);
            const d = buf.getChannelData(0);
            let peak = 0;
            for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
            // How loud the paper beat is (2.0 to 2.8 s in), as RMS.
            let sum = 0;
            const a = Math.floor(2.0 * buf.sampleRate), b = Math.floor(2.8 * buf.sampleRate);
            for (let i = a; i < b; i++) sum += d[i] * d[i];
            out[k] = { peak, paper: Math.sqrt(sum / (b - a)) };
        }
        return out;
    });
    for (const [k, r] of Object.entries(result)) {
        expect([k, r.peak > 0.01]).toEqual([k, true]);
        expect([k, Number.isFinite(r.peak) && r.peak < 4]).toEqual([k, true]);
    }
    expect(result.bag.paper).toBeLessThan(result.box.paper / 4);
    expect(result.card.paper).toBeLessThan(result.box.paper / 4);
});

// The cloth worker can't load (or falls over): the unwrap doesn't wait for it for ever; the cloth is
// worked out on the page instead, and the gift still opens.
test('3D unwrap when the cloth worker fails: worked out on the page, and it still opens', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', m => { if (m.text().includes('cloth worker failed')) warnings.push(m.text()); });
    await page.context().route(/cloth\.worker/, route => route.abort());
    await page.goto('/dev');
    await page.evaluate(() => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 5, backdrop: 'plain' })));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap3d-canvas')).toBeVisible();
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 15_000 });
    expect(['ready', 'late']).toContain(await frame.getByTestId('unwrap3d-canvas').getAttribute('data-cloth'));
    expect(warnings.length).toBeGreaterThan(0);
});

// The unwraps' shared renderer loses its WebGL context (a GPU reset, the browser short of room): the
// next unwrap makes a new one (it would draw nothing on the lost one).
test('3D unwrap after its renderer lost its context: the next one draws on a fresh one', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.setItem('white_elephant_devroom', JSON.stringify({ screen: 'unwrap', shape: 'box', unwrap3d: true, speed: 1, tear: 'cloth', tearSeed: 2, backdrop: 'plain' })));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    const canvas = frame.getByTestId('unwrap3d-canvas');
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
    await canvas.evaluate(c => {
        const gl = (c as HTMLCanvasElement).getContext('webgl2')!;
        gl.getExtension('WEBGL_lose_context')!.loseContext();
        c.dataset.lostOne = 'true';
    });
    // Another unwrap (a fresh tear plays it again).
    await page.getByTestId('dev-tear-seed').fill('9');
    await expect(canvas).toBeVisible();
    await expect(canvas).not.toHaveAttribute('data-lost-one', 'true');
    expect(await canvas.evaluate(c => (c as HTMLCanvasElement).getContext('webgl2')!.isContextLost())).toBe(false);
    await expect(frame.getByTestId('unwrap-reveal')).toHaveAttribute('data-stage', 'open', { timeout: 8000 });
});
