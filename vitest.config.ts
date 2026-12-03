import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Worker tests run inside workerd with the real Durable Object bindings from wrangler.jsonc.
// (Browser tests live in e2e/ and run with Playwright instead.)
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            // Tests never call Workers AI for real (that needs a Cloudflare login).
            remoteBindings: false,
            // The debug route's secret (in production it's set with `wrangler secret put`).
            miniflare: { bindings: { DEBUG_TOKEN: 'test-debug-token' } },
        }),
    ],
    test: {
        include: ['test/**/*.test.ts'],
        // These run whole games in workerd: several take 3-4 s here, and CI is two or three times slower.
        testTimeout: 20_000,
        // The Durable Objects log as they go (a socket closing, say), sometimes just after a test file
        // ends: sent to Vitest that races its teardown ("Closing rpc while onUserConsoleLog was
        // pending"), which fails the run. Straight to the terminal instead.
        disableConsoleIntercept: true,
    },
});
