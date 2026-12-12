import type { Page } from '@playwright/test';

export async function openDev(page: Page, settings: object) {
    // Seed before Room mounts. Setting this after goto races its initial effect saving defaults.
    await page.addInitScript(s => {
        if (window === window.top && location.pathname === '/dev') {
            localStorage.setItem('white_elephant_devroom', JSON.stringify(s));
        }
    }, settings);
    await page.goto('/dev');
    return page.frameLocator('[data-testid="dev-frame"]');
}
