import { defineConfig, devices } from '@playwright/test';

// E2E_PORT runs the tests on their own dev server, beside one you're using (5173 by default).
const port = Number(process.env.E2E_PORT) || 5173;

const DEVICE = { chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' } as const;
type Browser = keyof typeof DEVICE;
function browsers(): Browser[] {
    const want = (process.env.E2E_BROWSER || 'chromium').toLowerCase();
    if (want === 'all') return Object.keys(DEVICE) as Browser[];
    if (!(want in DEVICE)) throw new Error(`E2E_BROWSER=${want}: use chromium, firefox, webkit or all`);
    return [want as Browser];
}

/**
 * WebKit on CI (Linux, no GPU) draws through Mesa's llvmpipe, painting and compositing included: with the
 * "Desktop Safari" preset's 2 pixels per CSS pixel a demo table runs at about 10 frames a second, the dev
 * room's under 2, and anything paced by frames (the film's clock, a steal's tug, a thief's run) crawls.
 * One pixel per CSS pixel, as the Chromium and Firefox presets have, and Skia painting on the CPU
 * (WebKit's own switch) bring it to 30-60. Safari's own drawing isn't what's tested here, the page is.
 */
const WEBKIT_CI = {
    deviceScaleFactor: 1,
    launchOptions: { env: { ...process.env, WEBKIT_SKIA_ENABLE_CPU_RENDERING: '1' } },
};

export default defineConfig({
    testDir: './e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    // CI draws every 3D table in software, and most tests run two or three: a test there takes two or
    // three times as long as here, so its default limit is twice as long.
    timeout: process.env.CI ? 60_000 : 30_000,
    // Likewise a message or turn reaching the other pages there can take more than the usual 5 s.
    expect: { timeout: process.env.CI ? 15_000 : 5_000 },
    workers: process.env.CI ? 1 : undefined,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL: `http://localhost:${port}`,
        // The first try's trace: a flaky test that passes on retry still leaves a trace of what went wrong.
        trace: 'retain-on-first-failure',
        // A click or fill that can't happen fails in seconds, not at the end of a long test (a game played
        // through has minutes; a click on a hidden control once used all 7 of them).
        actionTimeout: process.env.CI ? 30_000 : 15_000,
    },
    // Chromium by default. E2E_BROWSER picks another (firefox, webkit: Safari's engine, and every
    // browser on an iPhone) or all three; CI runs each in its own job. (--project only picks among these.)
    projects: browsers().map(name => ({ name, use: { ...devices[DEVICE[name]], ...(name === 'webkit' && process.env.CI ? WEBKIT_CI : {}) } })),
    // One dev server runs both the React app and the Worker (Cloudflare Vite plugin).
    webServer: {
        command: `npm run dev -- --port ${port} --strictPort`,
        url: `http://localhost:${port}/health`,
        reuseExistingServer: !process.env.CI,
        // Some environments set NODE_OPTIONS=--inspect, which makes Vite try to bind 9229 and crash/flake.
        env: { ...process.env, NODE_OPTIONS: '' },
        timeout: 120_000,
    },
});
