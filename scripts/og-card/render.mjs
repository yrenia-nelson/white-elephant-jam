// Renders card.html to public/og-image.jpg, the picture link previews show (Teams, Slack, iMessage…).
// Run from the repo root: node scripts/og-card/render.mjs
// (card.html is drawn from public/favicon.svg's elephant and the app's colours and fonts.)
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
const html = fileURLToPath(new URL('./card.html', import.meta.url));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto('file://' + html);
// eslint-disable-next-line no-undef -- (runs in the page)
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(500);
await p.screenshot({ path: 'public/og-image.jpg', type: 'jpeg', quality: 88 });
await b.close();
