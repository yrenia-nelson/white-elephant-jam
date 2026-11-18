import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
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
    },
});
