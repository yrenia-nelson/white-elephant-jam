import { SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';
import { BUILD_ID, MIN_CLIENT_PROTOCOL, PROTOCOL, updateNeeded } from '../shared/version';

describe('app version', () => {
    it('says which build is deployed, never cached', async () => {
        const res = await SELF.fetch('http://localhost/version');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual({ build: BUILD_ID, protocol: PROTOCOL, minProtocol: MIN_CLIENT_PROTOCOL });
    });

    it('older pages reload gently; pages too old to play reload at once; dev never nags', () => {
        const info = { build: 'b2', protocol: 3, minProtocol: 2 };
        expect(updateNeeded(info, { build: 'b2', protocol: 3 })).toBe('none');
        expect(updateNeeded(info, { build: 'b1', protocol: 2 })).toBe('soft');
        expect(updateNeeded(info, { build: 'b1', protocol: 1 })).toBe('required');
        expect(updateNeeded(info, { build: 'dev', protocol: 3 })).toBe('none');
        expect(updateNeeded({ ...info, build: 'dev' }, { build: 'b1', protocol: 3 })).toBe('none');
        expect(updateNeeded(info, { build: 'dev', protocol: 1 })).toBe('required');
    });
});
