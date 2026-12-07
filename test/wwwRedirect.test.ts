import { describe, expect, it } from 'vitest';
import redirect from '../worker/wwwRedirect';

describe('www redirect', () => {
    it('sends www to the main address, keeping the path and query', () => {
        const res = redirect.fetch(new Request('https://www.whiteelephantjam.com/?game=abc123&seat=x'));
        expect(res.status).toBe(301);
        expect(res.headers.get('location')).toBe('https://white-elephant-jam.cc.workers.dev/?game=abc123&seat=x');
        expect(redirect.fetch(new Request('http://www.whiteelephantjam.com/about')).headers.get('location')).toBe('https://white-elephant-jam.cc.workers.dev/about');
        // Not a page load: keep the method.
        expect(redirect.fetch(new Request('https://www.whiteelephantjam.com/x', { method: 'POST' })).status).toBe(308);
    });
});
