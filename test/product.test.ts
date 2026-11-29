import { describe, expect, it } from 'vitest';
import { cleanProductTitle, findLink, photoSrc, sanitizePhotoUrl, sanitizeProductLink } from '../shared/product';
import { fetchLinkPreview, parseProductPage, servePhoto } from '../worker/linkPreview';
import { sanitizeDelivery } from '../shared/text';

const page = (head: string) => `<!doctype html><html><head>${head}</head><body><h1>hi</h1></body></html>`;
const html = (body: string, init: ResponseInit = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

describe('product links', () => {
    it('accepts shop links and photos, and turns away anything that points inward', () => {
        expect(sanitizeProductLink('https://www.target.com/p/lava-lamp/-/A-123')).toBe('https://www.target.com/p/lava-lamp/-/A-123');
        expect(sanitizeProductLink('http://shop.example.com/x')).toBe('http://shop.example.com/x');
        for (const bad of ['javascript:alert(1)', 'ftp://a.com/x', 'https://localhost/x', 'http://127.0.0.1/x', 'https://[::1]/x',
            'https://10.0.0.5/x', 'https://intranet/x', 'https://a.com:8080/x', 'https://user:pw@a.com/', 'not a link', '']) {
            expect(sanitizeProductLink(bad)).toBe('');
        }
        expect(sanitizePhotoUrl('http://images.example.com/a.jpg')).toBe(''); // photos are https only
        expect(sanitizePhotoUrl('https://images.example.com/a.jpg')).toBe('https://images.example.com/a.jpg');
        expect(photoSrc('https://i.example.com/a b.jpg')).toBe('/img?u=https%3A%2F%2Fi.example.com%2Fa%20b.jpg');
    });

    it('finds a link in pasted text', () => {
        expect(findLink('this one https://www.etsy.com/listing/1/dog-ornament please')).toBe('https://www.etsy.com/listing/1/dog-ornament');
        expect(findLink('amazon.com/dp/B0ABC')).toBe('https://amazon.com/dp/B0ABC');
        expect(findLink('a nice candle')).toBeNull();
    });

    it("drops the shop's name from page titles", () => {
        expect(cleanProductTitle('Amazon.com: Stanley Quencher H2.0 Tumbler, 40 oz : Home &amp; Kitchen', 'www.amazon.com')).toBe('Stanley Quencher H2.0 Tumbler, 40 oz');
        expect(cleanProductTitle('Lava Lamp 14.5&quot; Blue : Target', 'www.target.com')).toBe('Lava Lamp 14.5" Blue');
        expect(cleanProductTitle('Dog Ornament - Etsy', 'www.etsy.com')).toBe('Dog Ornament');
        expect(cleanProductTitle('Spaghetti Monster - Colander', 'shop.example.com')).toBe('Spaghetti Monster - Colander');
    });

    it('reads the name and photo from Open Graph tags, falling back to the title', async () => {
        const og = await parseProductPage(page(`<title>Ignored | Shop</title>
            <meta property="og:title" content="Bananagrams &amp; Friends">
            <meta property="og:image" content="/img/banana.jpg?w=600&amp;h=600">`), 'https://shop.example.com/p/1');
        expect(og).toEqual({ title: 'Bananagrams & Friends', photo: 'https://shop.example.com/img/banana.jpg?w=600&h=600' });
        const plain = await parseProductPage(page('<title>Catan Dice Game | Shop</title>'), 'https://shop.example.com/p/2');
        expect(plain).toEqual({ title: 'Catan Dice Game', photo: null });
        // A photo that isn't https is left out rather than shown.
        const insecure = await parseProductPage(page('<meta name="twitter:image" content="http://cdn.example.com/a.jpg">'), 'https://shop.example.com/');
        expect(insecure.photo).toBeNull();
    });

    it('fetches a page with a timeout and gives up quietly when the shop says no', async () => {
        const seen: string[] = [];
        const ok = (async (url: string) => {
            seen.push(url);
            return html(page('<meta property="og:title" content="Lava Lamp"><meta property="og:image" content="https://cdn.example.com/l.jpg">'));
        }) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example.com/lava', ok)).toEqual({ title: 'Lava Lamp', photo: 'https://cdn.example.com/l.jpg' });
        expect(seen).toEqual(['https://shop.example.com/lava']);

        const blocked = (async () => html('captcha', { status: 503 })) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example.com/lava', blocked)).toEqual({ title: null, photo: null });
        const notHtml = (async () => new Response('{}', { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example.com/lava', notHtml)).toEqual({ title: null, photo: null });
        const broken = (async () => { throw new Error('network down'); }) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example.com/lava', broken)).toEqual({ title: null, photo: null });
        // Never fetched at all: a link that points inward.
        expect(await fetchLinkPreview('http://127.0.0.1/admin', ok)).toEqual({ title: null, photo: null });
        expect(seen).toHaveLength(1);
    });
});

describe('the photo pass-through (/img)', () => {
    const req = (u: string, site: string | null = 'same-origin') =>
        new Request(`https://jam.example/img?u=${encodeURIComponent(u)}`, { headers: site ? { 'sec-fetch-site': site } : {} });
    const image = (type: string, bytes = 10) => (async () => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } })) as unknown as typeof fetch;

    it('passes a shop photo through with safe headers', async () => {
        const res = await servePhoto(req('https://cdn.example.com/a.jpg'), image('image/jpeg'));
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/jpeg');
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect((await res.arrayBuffer()).byteLength).toBe(10);
    });

    it('refuses other sites, non-photos, SVGs (they can carry scripts) and huge files', async () => {
        expect((await servePhoto(req('https://cdn.example.com/a.jpg', 'cross-site'), image('image/jpeg'))).status).toBe(403);
        expect((await servePhoto(req('http://cdn.example.com/a.jpg'), image('image/jpeg'))).status).toBe(400);
        expect((await servePhoto(req('https://127.0.0.1/a.jpg'), image('image/jpeg'))).status).toBe(400);
        expect((await servePhoto(req('https://cdn.example.com/a.svg'), image('image/svg+xml'))).status).toBe(502);
        expect((await servePhoto(req('https://cdn.example.com/a.html'), image('text/html'))).status).toBe(502);
        expect((await servePhoto(req('https://cdn.example.com/big.jpg'), image('image/jpeg', 5 * 1024 * 1024))).status).toBe(502);
    });
});

describe('delivery details', () => {
    it('keeps the lines of an address and drops the junk', () => {
        expect(sanitizeDelivery('  Jamie Lee \n\n12 Oak St​, Apt 4\r\nSpringfield ')).toBe('Jamie Lee\n12 Oak St, Apt 4\nSpringfield');
        expect(sanitizeDelivery('a\nb\nc\nd\ne\nf\ng\nh').split('\n')).toHaveLength(6);
        expect(sanitizeDelivery('x'.repeat(500))).toHaveLength(300);
        expect(sanitizeDelivery(42)).toBe('');
    });
});
