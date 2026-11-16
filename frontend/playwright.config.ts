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
    webServer: [
        {
            command: 'npm run dev',
            url: 'http://localhost:5173',
            reuseExistingServer: !process.env.CI,
            cwd: './',
            // Some environments set NODE_OPTIONS=--inspect, which makes Vite try to bind 9229 and crash/flake.
            env: { ...process.env, NODE_OPTIONS: '' },
        },
        {
            command: 'npm run dev',
            url: 'http://localhost:8787/health',
            reuseExistingServer: !process.env.CI,
            cwd: '../backend',
            // Same for wrangler/dev server.
            env: { ...process.env, NODE_OPTIONS: '' },
        }
    ],
});
