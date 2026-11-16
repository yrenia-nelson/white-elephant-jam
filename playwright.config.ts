import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    workers: process.env.CI ? 1 : undefined,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL: 'http://localhost:5173',
        trace: 'on-first-retry',
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],
    // One dev server runs both the React app and the Worker (Cloudflare Vite plugin).
    webServer: {
        command: 'npm run dev -- --port 5173 --strictPort',
        url: 'http://localhost:5173/health',
        reuseExistingServer: !process.env.CI,
        // Some environments set NODE_OPTIONS=--inspect, which makes Vite try to bind 9229 and crash/flake.
        env: { ...process.env, NODE_OPTIONS: '' },
        timeout: 120_000,
    },
});
