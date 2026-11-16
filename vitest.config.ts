import { cloudflareTest } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

// Worker tests run inside workerd with the real Durable Object bindings from wrangler.jsonc.
// (Browser tests live in e2e/ and run with Playwright instead.)
export default defineConfig({
    plugins: [
        cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
        }),
    ],
    test: {
        include: ['test/**/*.test.ts'],
    },
});
