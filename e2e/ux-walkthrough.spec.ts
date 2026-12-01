import { test, expect, type Browser, type Page } from '@playwright/test';
import { readyUp, startGame } from './lobby';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { tryStealFromTable, tryUnwrapFromTable } from './tableActions';

// A UX walkthrough of one real game, played by a host and a guest with someone watching. At every
// key step each of them is photographed on a phone, a tablet and a desktop, in light and dark, and
// checked with axe. The pictures go into one contact sheet, artifacts/ux-contact-sheet.html
// (artifacts/ is gitignored), for a person to look over.

const PLAYER_NAME_INPUT = 'input[placeholder="e.g. Jolly Nick"]';
const GIFT_INPUT = 'input[placeholder="e.g. A mystery cactus"]';
const LOBBY_TITLE = 'h2:has-text("Game Lobby")';
const BOARD_TITLE = 'h2:has-text("White Elephant")';

const OUT_DIR = path.resolve('artifacts/ux-walkthrough');
const SHEET = path.resolve('artifacts/ux-contact-sheet.html');

const VIEWPORTS = [
    { name: 'phone', width: 375, height: 812 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'desktop', width: 1280, height: 900 },
] as const;
const SCHEMES = ['light', 'dark'] as const;
type Role = 'host' | 'guest' | 'watcher';

/**
 * Serious or critical axe findings we already know about, with why they're allowed for now. Each
 * still shows in the contact sheet; anything else serious or critical fails the test.
 */
const KNOWN_AXE: { id: string; target: RegExp; why: string }[] = [
    {
        // TurnOrder.tsx: a player who has had their turn is drawn text-gray-400 on bg-gray-50 (about 2.5:1).
        id: 'color-contrast', target: /^\.bg-gray-50 > span/,
        why: 'Turn order: names of players who are done are pale grey on near-white (about 2.5:1, needs 4.5:1).',
    },
    {
        // ActivityDrawer.tsx: aria-label "Activity, 1 new" while the button shows "Activity" and a badge "1".
        id: 'label-content-name-mismatch', target: /drawer-open|\.bottom-5/,
        why: 'Phone Activity button: its spoken name ("Activity, 1 new") doesn\'t contain its visible text ("Activity 1").',
    },
    {
        // WatchingBanner.tsx: on a 375px phone in the lobby the banner is too narrow for "You're watching",
        // "Join" and "Stop", so "Stop" spills out of the dark pill onto the light page (white on white).
        id: 'color-contrast', target: /watch-stop|\.bg-white\\\/15/,
        why: 'Phone lobby, watching: the Stop button spills out of the banner onto the page, white on white.',
    },
];
const knownAxe = (f: { id: string; target: string }) => KNOWN_AXE.find(k => k.id === f.id && k.target.test(f.target));

type Shot = { step: string; role: Role; viewport: string; scheme: string; file: string };
type Finding = { step: string; role: Role; viewport: string; scheme: string; id: string; impact: string; help: string; target: string; html: string; summary: string };

const shots: Shot[] = [];
const findings: Finding[] = [];

/** Lets entrances, the 3D table and toasts settle before a picture. */
const settle = (page: Page, ms = 700) => page.waitForTimeout(ms);

/** axe (WCAG 2.1 A/AA) on each page as it is now; serious and critical findings are kept. */
async function runAxe(step: string, pages: Partial<Record<Role, Page>>, viewport: string, scheme: string) {
    await Promise.all((Object.entries(pages) as [Role, Page][]).map(async ([role, page]) => {
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        for (const v of results.violations) {
            if (v.impact !== 'serious' && v.impact !== 'critical') continue;
            for (const n of v.nodes) {
                findings.push({
                    step, role, viewport, scheme, id: v.id, impact: v.impact, help: v.help,
                    target: n.target.join(' '), html: n.html.slice(0, 240), summary: (n.failureSummary ?? '').slice(0, 300),
                });
            }
        }
    }));
}

/**
 * Pictures of every role at every size in light and dark (all roles at once, so a moment like the
 * unwrap reveal shows on everyone's screen), then axe on the phone and the desktop in both schemes
 * (the tablet lays out like one or the other).
 */
async function capture(step: string, pages: Partial<Record<Role, Page>>, { settleMs = 500, axe = true } = {}) {
    const entries = Object.entries(pages) as [Role, Page][];
    const show = async (scheme: string, vp: typeof VIEWPORTS[number]) => {
        await Promise.all(entries.map(async ([, page]) => {
            await page.emulateMedia({ colorScheme: scheme as 'light' | 'dark' });
            await page.setViewportSize({ width: vp.width, height: vp.height });
        }));
        await settle(entries[0][1], settleMs);
    };
    for (const scheme of SCHEMES) {
        for (const vp of VIEWPORTS) {
            await show(scheme, vp);
            await Promise.all(entries.map(async ([role, page]) => {
                const file = path.join(OUT_DIR, `${step}-${role}-${vp.name}-${scheme}.jpg`);
                await page.screenshot({ path: file, type: 'jpeg', quality: 70 });
                shots.push({ step, role, viewport: vp.name, scheme, file });
            }));
        }
    }
    if (axe) {
        for (const scheme of SCHEMES) {
            for (const vp of VIEWPORTS.filter(v => v.name !== 'tablet')) {
                await show(scheme, vp);
                await runAxe(step, pages, vp.name, scheme);
            }
        }
    }
    await Promise.all(entries.map(async ([, page]) => {
        await page.emulateMedia({ colorScheme: 'light' });
        await page.setViewportSize({ width: 1280, height: 900 });
    }));
    // Rebuilt after every step, so a run that times out on a busy machine still leaves a sheet.
    writeSheet();
}

async function whoseTurn(pages: Page[], label: RegExp, timeoutMs = 15000): Promise<Page> {
    for (const start = Date.now(); Date.now() - start < timeoutMs;) {
        for (const page of pages) {
            if (await page.getByText(label).first().isVisible().catch(() => false)) return page;
        }
        await pages[0].waitForTimeout(150);
    }
    throw new Error(`Nobody has ${label} on screen`);
}

async function retry(what: string, act: () => Promise<boolean>, timeoutMs = 15000) {
    for (const start = Date.now(); Date.now() - start < timeoutMs;) {
        if (await act()) return;
        await new Promise(r => setTimeout(r, 250));
    }
    throw new Error(`Could not ${what}`);
}

/** Waits out the unwrap reveal on every screen (it covers the table for a few seconds). */
async function revealDone(pages: Page[]) {
    for (const page of pages) await expect(page.getByTestId('unwrap-reveal')).toHaveCount(0, { timeout: 20000 });
}

async function newPage(browser: Browser) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
    return { context, page: await context.newPage() };
}

function writeSheet() {
    const steps = [...new Set(shots.map(s => s.step))];
    const roles: Role[] = ['host', 'guest', 'watcher'];
    const img = (file: string) => `data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}`;
    const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    // Group axe findings by rule and where they turned up.
    const byRule = new Map<string, Finding[]>();
    for (const f of findings) byRule.set(`${f.id} ${f.target}`, [...(byRule.get(`${f.id} ${f.target}`) ?? []), f]);
    const axeRows = [...byRule.values()].map(fs => {
        const f = fs[0];
        const known = knownAxe(f);
        const where = [...new Set(fs.map(x => `${x.step}/${x.role}/${x.viewport}/${x.scheme}`))];
        return `<tr><td><b>${esc(f.id)}</b><br><small>${esc(f.impact)}${known ? ' · known' : ' · <b>new</b>'}</small></td><td>${esc(f.help)}${known ? `<br><i>${esc(known.why)}</i>` : ''}<br><small>${esc(f.summary)}</small></td><td><small>${where.length} views: ${esc(where.slice(0, 6).join(', '))}${where.length > 6 ? '…' : ''}</small></td><td><small><code>${esc(f.target)}</code><br><code>${esc(f.html)}</code></small></td></tr>`;
    }).join('');
    const sections = steps.map(step => {
        const rows = roles.map(role => {
            const cells = VIEWPORTS.flatMap(vp => SCHEMES.map(scheme => {
                const s = shots.find(x => x.step === step && x.role === role && x.viewport === vp.name && x.scheme === scheme);
                return s ? `<figure class="${vp.name}"><img loading="lazy" src="${img(s.file)}" alt="${esc(`${step}, ${role}, ${vp.name}, ${scheme}`)}"><figcaption>${vp.name} · ${scheme}</figcaption></figure>` : '';
            })).join('');
            return cells ? `<div class="row"><h3>${role}</h3><div class="shots">${cells}</div></div>` : '';
        }).join('');
        return `<section id="${esc(step)}"><h2>${esc(step)}</h2>${rows}</section>`;
    }).join('');
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>White Elephant Jam: UX walkthrough</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;background:Canvas;color:CanvasText}
h1{margin:0 0 4px}h2{margin:32px 0 8px;border-bottom:1px solid #8884;padding-bottom:4px;text-transform:capitalize}
h3{margin:12px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;opacity:.7}
nav a{margin-right:12px}.shots{display:flex;gap:10px;overflow-x:auto;align-items:flex-start;padding-bottom:6px}
figure{margin:0;flex:none}figure img{display:block;border:1px solid #8886;border-radius:6px}
figure.phone img{width:188px}figure.tablet img{width:256px}figure.desktop img{width:400px}
figcaption{font-size:11px;opacity:.7;margin-top:2px}table{border-collapse:collapse;width:100%}
td,th{border:1px solid #8884;padding:6px;vertical-align:top;text-align:left}.note{background:#fc03;padding:6px 10px;border-radius:6px}
</style></head><body><h1>UX walkthrough: one real game</h1>
<p>Host, guest and a watcher, at phone (375×812), tablet (768×1024) and desktop (1280×900), light and dark. Built by <code>e2e/ux-walkthrough.spec.ts</code> on ${new Date().toISOString().slice(0, 16).replace('T', ' ')}. Click a picture to open it full size.</p>
<nav>${steps.map(s => `<a href="#${esc(s)}">${esc(s)}</a>`).join('')}<a href="#axe">axe</a></nav>
<section id="axe"><h2>axe: serious and critical (WCAG 2.1 A/AA)</h2>${axeRows ? `<table><tr><th>Rule</th><th>What</th><th>Where</th><th>Elements</th></tr>${axeRows}</table>` : '<p>None.</p>'}</section>
${sections}
<script>document.querySelectorAll('figure img').forEach(i=>i.addEventListener('click',()=>{const w=open();w.document.write('<img src="'+i.src+'" style="max-width:100%">');}));</script>
</body></html>`;
    fs.mkdirSync(path.dirname(SHEET), { recursive: true });
    fs.writeFileSync(SHEET, html);
    fs.writeFileSync(path.join(OUT_DIR, 'axe.json'), JSON.stringify(findings, null, 2));
}

test('UX walkthrough: one real game with a host, a guest and a watcher', async ({ browser }) => {
    test.setTimeout(15 * 60_000); // ~1.5 min on a quiet machine; far longer under load
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const h = await newPage(browser);
    const g = await newPage(browser);
    const w = await newPage(browser);
    const host = h.page, guest = g.page, watcher = w.page;
    const errors: string[] = [];
    for (const [role, page] of [['host', host], ['guest', guest], ['watcher', watcher]] as const) {
        page.on('pageerror', e => errors.push(`${role}: ${e.message}`));
    }

    try {
        // Landing: the host on the start page; the guest and watcher on the game's invite link.
        await host.goto('/');
        await expect(host.locator(PLAYER_NAME_INPUT)).toBeVisible();
        await host.fill(PLAYER_NAME_INPUT, 'Robin');
        await host.click('button:has-text("Create New Game")');
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        const link = host.url();
        await host.goto('/');
        await expect(host.locator(PLAYER_NAME_INPUT)).toBeVisible();
        await guest.goto(link);
        await watcher.goto(link);
        await expect(guest.locator(PLAYER_NAME_INPUT)).toBeVisible();
        await capture('landing', { host, guest, watcher });

        // Lobby: the host back in their game, the guest joined, the watcher watching.
        await host.goto(link);
        await expect(host.locator(LOBBY_TITLE)).toBeVisible();
        await guest.fill(PLAYER_NAME_INPUT, 'Sam');
        await guest.click('button:has-text("Join"):not([data-testid="demo-as-guest"])');
        await expect(guest.locator(LOBBY_TITLE)).toBeVisible();
        await watcher.getByTestId('watch-game').click();
        await expect(watcher.getByTestId('watching-banner')).toBeVisible();
        await expect(host.getByText('Sam').first()).toBeVisible();
        await capture('lobby', { host, guest, watcher });

        // Add gift: both gifts on the pile.
        await host.fill(GIFT_INPUT, 'a cast iron skillet');
        await host.click('button:has-text("Add to Pile")');
        await readyUp(host);
        await guest.fill(GIFT_INPUT, 'a rubber duck');
        await guest.click('button:has-text("Add to Pile")');
        await expect(host.getByText(/2\s*\/\s*2\s*gifts ready/i)).toBeVisible();
        await capture('add-gift', { host, guest, watcher });
        // The guest's ready is the last one: the countdown starts, then the game.
        await readyUp(guest);

        // Start.
        await startGame(host);
        for (const page of [host, guest, watcher]) await expect(page.locator(BOARD_TITLE)).toBeVisible({ timeout: 15000 });
        await settle(host, 1500);
        await capture('start', { host, guest, watcher });

        // Open: whoever is up unwraps a gift; pictures while the reveal is on screen.
        const first = await whoseTurn([host, guest], /^Your Turn!$/);
        const second = first === host ? guest : host;
        await retry('unwrap the first gift', () => tryUnwrapFromTable(first));
        await expect(watcher.getByTestId('unwrap-reveal-description').last()).toBeVisible({ timeout: 15000 });
        // The reveal is up for a few seconds: axe on it once (desktop, light) while it's there, then
        // pictures, quickly, then the usual axe pass on whatever is on screen by then.
        await expect(first.getByTestId('unwrap-reveal')).toBeVisible();
        await runAxe('open (reveal)', { host, guest, watcher }, 'desktop', 'light');
        await capture('open', { host, guest, watcher }, { settleMs: 150 });
        await revealDone([host, guest, watcher]);

        // Steal: the other player takes it.
        await expect(second.getByText(/^Your Turn!$/)).toBeVisible({ timeout: 15000 });
        await retry('steal the opened gift', () => tryStealFromTable(second));
        await expect(first.getByText(/^Your Turn!$/)).toBeVisible({ timeout: 15000 });
        await settle(first, 1200);
        await capture('steal', { host, guest, watcher });

        // The robbed player opens the last gift; the first player then gets the final choice.
        await retry('unwrap the last gift', () => tryUnwrapFromTable(first));
        await expect(first.getByTestId('unwrap-reveal')).toBeVisible({ timeout: 15000 }).catch(() => undefined);
        await revealDone([host, guest, watcher]);
        const finalChooser = await whoseTurn([host, guest], /^Final Choice!$/);
        await expect(finalChooser.getByRole('button', { name: /Keep My Gift/i })).toBeVisible();
        await settle(finalChooser, 800);
        await capture('final-choice', { host, guest, watcher });

        // Game over.
        await finalChooser.getByRole('button', { name: /Keep My Gift/i }).click();
        for (const page of [host, guest, watcher]) await expect(page.getByText('The Exchange is Complete!')).toBeVisible({ timeout: 15000 });
        await settle(host, 1500);
        await capture('game-over', { host, guest, watcher });

        expect(errors, 'page errors').toEqual([]);
    } finally {
        writeSheet();
        await Promise.all([h.context.close(), g.context.close(), w.context.close()]);
    }

    // Accessibility: nothing serious or critical beyond the known, listed ones.
    const unexpected = findings.filter(f => !knownAxe(f));
    const summary = [...new Set(unexpected.map(f => `${f.id} (${f.impact}): ${f.help} at ${f.target} (e.g. ${f.step}/${f.role}/${f.viewport}/${f.scheme})`))];
    expect(summary, `axe found serious/critical issues; see ${SHEET}`).toEqual([]);
});
