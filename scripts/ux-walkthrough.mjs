import { chromium, devices } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Avoid Playwright's default output directory (`test-results/`) which is routinely cleaned.
const outDir = path.resolve(__dirname, '../ux-screenshots');
const baseUrl = (process.env.BASE_URL || 'http://localhost:5173/').replace(/\/+$/, '') + '/';
await fs.mkdir(outDir, { recursive: true });

async function runScenario(label, contextOptions) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(contextOptions);
  const page = await ctx.newPage();

  async function snap(name) {
    const file = path.join(outDir, `${label}-${name}`);
    await page.screenshot({ path: file, fullPage: true });
    return file;
  }

  // Landing
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await snap('01-landing.png');

  await page.fill('#player-name', 'Alex');
  await snap('02-landing-name.png');

  // Create a real game to capture lobby invite UI.
  await page.click('button:has-text("Create New Game")');
  await page.waitForTimeout(1000);
  await snap('03-lobby.png');

  // Demo flow
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.fill('#player-name', 'Alex');
  await page.click('button:has-text("Start Demo Mode")');
  await page.waitForTimeout(1400);
  await snap('04-demo-lobby.png');

  // Wait for demo to start and capture board.
  await page.waitForTimeout(3000);
  await snap('05-demo-board.png');

  // Try to take an action if possible (unwrap first wrapped gift if enabled).
  const unwrap = page.getByRole('button', { name: 'Unwrap' }).first();
  if (await unwrap.isVisible().catch(() => false)) {
    await unwrap.click({ timeout: 1500 }).catch(() => null);
    await page.waitForTimeout(1200);
    await snap('06-after-action.png');
  }

  await browser.close();
}

await runScenario('desktop', { viewport: { width: 1280, height: 720 } });
await runScenario('mobile', { ...devices['iPhone 14'] });
