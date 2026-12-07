/// <reference types="vite/client" />
import { describe, it, expect } from 'vitest';
// Read at build time by Vite, so this works inside workerd (which has no file system).
const specs = import.meta.glob('../spec/*.qnt', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const code = import.meta.glob(['../worker/*.ts', '../shared/*.ts', '../src/context/*.{ts,tsx}', '../src/components/*.{ts,tsx}', '../src/components/unwrap3d/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

// Each Quint spec names the code it models (`// @code worker/gameState.ts: case "JOIN": {`). If that
// code moves or changes, this fails: go and check the spec still says what the code does.
describe('Quint specs point at real code', () => {
    for (const [specPath, text] of Object.entries(specs)) {
        it(specPath.replace('../', ''), () => {
            const refs = [...text.matchAll(/\/\/ @code (\S+): (.+)$/gm)];
            expect(refs.length).toBeGreaterThan(0);
            for (const [, file, snippet] of refs) {
                const source = code[`../${file}`];
                expect(source, `${file} (cited in ${specPath})`).toBeDefined();
                expect(source.includes(snippet.trim()), `${file} no longer contains: ${snippet.trim()}`).toBe(true);
            }
        });
    }
});
