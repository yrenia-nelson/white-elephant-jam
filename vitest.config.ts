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
        }),
    ],
    test: {
        include: ['test/**/*.test.ts'],
        // The Durable Objects log as they go (a socket closing, say), sometimes just after a test file
        // ends: sent to Vitest that races its teardown ("Closing rpc while onUserConsoleLog was
        // pending"), which fails the run. Straight to the terminal instead.
        disableConsoleIntercept: true,
    },
});
