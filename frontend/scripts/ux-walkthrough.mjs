import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../test-results/ux');
const baseUrl = (process.env.BASE_URL || 'http://localhost:5173/').replace(/\/+$/, '') + '/';
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();

async function snap(name) {
  const file = path.join(outDir, name);
  await page.screenshot({ path: file, fullPage: true });
  return file;
}

await page.goto(baseUrl, { waitUntil: 'networkidle' });
await snap('01-landing.png');

await page.fill('#player-name', 'Alex');
await snap('02-landing-name.png');

await page.click('button:has-text("Start Demo Mode")');
await page.waitForTimeout(1200);
await snap('03-lobby-demo.png');

await page.waitForTimeout(3500);
await snap('04-demo-after-3.5s.png');

const onBoard = await page.getByText('Stealable Treasures').first().isVisible().catch(() => false);
if (onBoard) {
  await snap('05-gameboard.png');
  await page.waitForTimeout(2500);
  await snap('06-gameboard-after-2.5s.png');
}

await browser.close();
