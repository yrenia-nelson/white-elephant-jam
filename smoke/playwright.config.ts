import { defineConfig, devices } from '@playwright/test';

// The staging smoke test (npm run smoke:staging): real browsers against the deployed staging Worker,
// over the real network. No local server. Kept out of e2e/ so `npm test` never reaches the internet.
export const STAGING_URL = (process.env.STAGING_URL || 'https://white-elephant-jam-staging.cc.workers.dev').replace(/\/+$/, '');

export default defineConfig({
    testDir: '.',
    testMatch: /.*\.smoke\.ts/,
    fullyParallel: false,
    workers: 1,
    retries: 0,
    // Real network, a cold Durable Object, Workers AI and a shop on the other end: be generous.
    timeout: 240_000,
    expect: { timeout: 20_000 },
    reporter: [['list']],
    use: {
        baseURL: STAGING_URL,
        trace: 'retain-on-failure',
        actionTimeout: 20_000,
        navigationTimeout: 45_000,
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
