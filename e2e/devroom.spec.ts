import { test, expect } from '@playwright/test';

// The dev test room (dev server only): the gift-opening and steal screens on their own.
test('dev test room plays the open and steal screens, full window and in a phone-sized frame', async ({ page }) => {
    await page.goto('/dev');
    await page.evaluate(() => localStorage.removeItem('white_elephant_devroom'));
    await page.reload();
    const frame = page.frameLocator('[data-testid="dev-frame"]');
    await expect(frame.getByTestId('unwrap-reveal')).toBeVisible();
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
