import { describe, expect, it } from 'vitest';
import app from '../worker/index';

const robots = async (host: string) => (await app.request(`https://${host}/robots.txt`)).text();

describe('robots.txt', () => {
    it('lets search engines index only the real address', async () => {
        expect(await robots('white-elephant-jam.cc.workers.dev')).toBe('User-agent: *\nAllow: /\n');
    });
    it('keeps staging and every other deploy out of search results', async () => {
        for (const host of ['white-elephant-jam-staging.cc.workers.dev', 'whiteelephantjam.com', 'www.whiteelephantjam.com', 'localhost:5173', 'abc123-white-elephant-jam.cc.workers.dev']) {
            expect(await robots(host)).toBe('User-agent: *\nDisallow: /\n');
        }
    });
});
