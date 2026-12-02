import { defineConfig, devices } from '@playwright/test';

// E2E_PORT runs the tests on their own dev server, beside one you're using (5173 by default).
const port = Number(process.env.E2E_PORT) || 5173;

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
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],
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
