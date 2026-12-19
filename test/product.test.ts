import { describe, expect, it } from 'vitest';
import { cleanProductTitle, findLink, photoSrc, productKey, sanitizePhotoUrl, sanitizeProductLink } from '../shared/product';
import { fetchLinkPreview, parseProductPage, readMeasurements, servePhoto } from '../worker/linkPreview';
import { sanitizeWrapHint, wrapHintFrom } from '../shared/wrap';

const page = (head: string) => `<!doctype html><html><head>${head}</head><body><h1>hi</h1></body></html>`;
const html = (body: string, init: ResponseInit = {}) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

describe('product links', () => {
    it('tells one product from another: Amazon by its ASIN whatever the clutter, others by address without the query', () => {
        const asin = 'amazon:B017S9THMC';
        expect(productKey('https://www.amazon.com/Trends-International-Attack-Poster-22-375/dp/B017S9THMC/ref=sr_1_32?crid=X&th=1')).toBe(asin);
        expect(productKey('https://amazon.com/dp/b017s9thmc')).toBe(asin);
        expect(productKey('https://www.amazon.co.uk/gp/product/B017S9THMC')).toBe(asin);
        expect(productKey('https://www.amazon.com/dp/B0D3Q91PWS')).not.toBe(asin);
        expect(productKey('https://www.target.com/p/lava-lamp/-/A-123?preselect=1')).toBe(productKey('https://target.com/p/lava-lamp/-/A-123/'));
        expect(productKey('https://www.target.com/p/lava-lamp/-/A-123')).not.toBe(productKey('https://www.target.com/p/socks/-/A-456'));
        expect(productKey('')).toBe('');
    });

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
        expect(photoSrc('/demo-gifts/lego-orchid.webp')).toBe('/demo-gifts/lego-orchid.webp');
        expect(photoSrc('//evil.example/x.jpg')).toBe('/img?u=%2F%2Fevil.example%2Fx.jpg');
    });

    it('keeps a too-long link by dropping its clutter: an Amazon product by its ASIN, anything else without its query', () => {
        const clutter = `&dib=${'x'.repeat(700)}&crid=ABC`;
        expect(sanitizeProductLink(`https://www.amazon.com/Some-Gift-Name/dp/b0abcd1234/ref=sr_1_1?keywords=gift${clutter}`)).toBe('https://www.amazon.com/dp/B0ABCD1234');
        expect(sanitizeProductLink(`https://shop.example.com/things/mug?utm=1${clutter}`)).toBe('https://shop.example.com/things/mug');
        expect(sanitizeProductLink(`http://localhost/thing?${clutter}`)).toBe('');
        expect(sanitizeProductLink('https://www.amazon.com/dp/B0ABCD1234?tag=x')).toBe('https://www.amazon.com/dp/B0ABCD1234?tag=x');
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
        // "Amazon.com | ..." too, and a long list of selling points ends at its first break.
        expect(cleanProductTitle('Amazon.com | Beer Belly Fanny Pack, 2Pcs Big Beer Belly Fanny Packs for Men, Funny Waist Bag', 'www.amazon.com')).toBe('Beer Belly Fanny Pack');
        expect(cleanProductTitle('Lodge Pre-Seasoned Cast Iron Skillet, PFAS-Free, 10.25 Inches | Non-Toxic & Naturally Non-Stick Cast Iron Pan', 'www.amazon.com')).toBe('Lodge Pre-Seasoned Cast Iron Skillet');
        expect(cleanProductTitle('The Fellowship Of The Ring: Being the First Part of The Lord of the Rings ― An Illustrated Edition', 'www.amazon.com')).toBe('The Fellowship Of The Ring');
        expect(cleanProductTitle('Exploding Kittens Party Pack, Ages 7+, 2-10 Players', 'www.amazon.com')).toBe('Exploding Kittens Party Pack, Ages 7+, 2-10 Players');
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

    it("finds Amazon's main photo, which it sends without any preview tags", async () => {
        // Trimmed from a real product page: no og: or twitter: tags, the name only in <title>.
        const amazon = (img: string) => page(`<title>Amazon.com: STANLEY Quencher H2.0 Flow State Tumbler, 30 oz, Lilac : Home &amp; Kitchen</title>
            <meta name="description" content="Buy it now"></head><body><div id="imgTagWrapperId">${img}</div>`);
        const hires = await parseProductPage(amazon(`<img alt="STANLEY" src="https://m.media-amazon.com/images/I/51zaCVh6SIL._AC_SY300_SX300_QL70_ML2_.jpg"
            data-old-hires="https://m.media-amazon.com/images/I/51zaCVh6SIL._AC_SL1500_.jpg" class="a-dynamic-image" id="landingImage">`), 'https://www.amazon.com/dp/B0CJZMP7L1');
        expect(hires).toEqual({ title: 'STANLEY Quencher H2.0 Flow State Tumbler, 30 oz, Lilac', photo: 'https://m.media-amazon.com/images/I/51zaCVh6SIL._AC_SL1500_.jpg' });
        // No big version: the shown one will do. A book's cover uses another id.
        const small = await parseProductPage(amazon('<img id="landingImage" data-old-hires="" src="https://m.media-amazon.com/images/I/a.jpg">'), 'https://www.amazon.com/dp/X');
        expect(small.photo).toBe('https://m.media-amazon.com/images/I/a.jpg');
        const book = await parseProductPage(amazon('<img id="imgBlkFront" src="https://m.media-amazon.com/images/I/book.jpg">'), 'https://www.amazon.com/dp/Y');
        expect(book.photo).toBe('https://m.media-amazon.com/images/I/book.jpg');
        // Other pictures on the page are not the product.
        const none = await parseProductPage(amazon('<img id="sponsored" src="https://m.media-amazon.com/images/I/ad.jpg">'), 'https://www.amazon.com/dp/Z');
        expect(none.photo).toBeNull();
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

describe("a product's real size and weight", () => {
    // Amazon's two layouts of the details: a table (the Stanley page) and a bulleted list.
    const row = (k: string, v: string) => `<tr><th class="a-color-secondary prodDetSectionEntry">    ${k}   </th>  <td class="prodDetAttrValue">    ${v}   </td></tr>`;
    const bullet = (k: string, v: string) => `<li><span class="a-list-item"><span class="a-text-bold">${k} &rlm; : &lrm; </span> <span>${v}</span></span></li>`;

    it('reads them from either layout, in any unit, preferring the item over its shipping box', () => {
        expect(readMeasurements(row('Item Weight', '1.2 pounds') + row('Item Dimensions W x H', '5.43&#34;W x 11.02&#34;H')))
            .toEqual({ weightLb: 1.2, dimsIn: [5.43, 11.02] });
        expect(readMeasurements(bullet('Package Dimensions', '14 x 6 x 6 inches; 3.4 Pounds') + bullet('Product Dimensions', '10 x 5 x 3 inches; 12 Ounces')))
            .toEqual({ weightLb: 0.75, dimsIn: [10, 5, 3] });
        const metric = readMeasurements(row('Product Dimensions', '30 x 20 x 2.5 cm') + row('Item Weight', '1.5 Kilograms'));
        expect(metric.dimsIn!.map(d => +d.toFixed(2))).toEqual([11.81, 7.87, 0.98]);
        expect(metric.weightLb).toBeCloseTo(3.31, 2);
        // Only the box is listed: that'll do.
        expect(readMeasurements(bullet('Package Dimensions', '8 x 4 x 4 inches; 2 Pounds'))).toEqual({ weightLb: 2, dimsIn: [8, 4, 4] });
        // Amazon's overview table puts the label in its own cell, then the value in the next.
        const overview = (k: string, v: string) => `<tr class="po-item"><td class="a-span3"><span class="a-text-bold">${k}</span></td><td class="a-span9"><span class="po-break-word">${v}</span></td></tr>`;
        expect(readMeasurements(overview('Product Dimensions', '12.2&#34;D x 13.38&#34;W x 12.48&#34;H') + overview('Item Weight', '14.6 pounds')))
            .toEqual({ weightLb: 14.6, dimsIn: [12.2, 13.38, 12.48] });
        // A maker's spec sheet (Echo Dot): curly inch marks, and millimetres after them in brackets.
        const spec = (k: string, v: string) => `<tr><td style="width:120px;"><p><strong>${k}</strong></p></td><td><p>${v}</p></td></tr>`;
        const echo = readMeasurements(spec('Size', '3.9” x 3.9” x 1.7” (99 mm x 99 mm x 43 mm)') + spec('Weight', '10.6 oz. (300 grams)'));
        expect(echo).toEqual({ weightLb: 0.6625, dimsIn: [3.9, 3.9, 1.7] });
        // A spec sheet's "Size" that isn't a size, and an empty row, are passed over.
        expect(readMeasurements(spec('Size', '30 oz') + row('Item Weight', '') + row('Item Weight', '2.3 kg')).weightLb).toBeCloseTo(5.07, 2);
        expect(readMeasurements(row('Carrying Case Weight', '4.54 g'))).toEqual({});
        // The words alone, in a script or a menu, aren't a details row.
        expect(readMeasurements('<script>{"dims":"Item Weight","x":"1 pound"}</script><a>Product Dimensions guide</a>')).toEqual({});
    });

    it('turns them into rough wrapping, never the numbers', () => {
        expect(wrapHintFrom({ weightLb: 1.2, dimsIn: [5.43, 11.02] })).toEqual({ weight: 'medium', size: 'shoebox', shape: 'tube', inside: { size: 'shoebox', shape: 'tube' } }); // a tumbler
        expect(wrapHintFrom({ weightLb: 5.8, dimsIn: [17.75, 10.13, 2] })).toEqual({ weight: 'heavy', size: 'big', shape: 'flat', inside: { size: 'big', shape: 'flat' } }); // a baking sheet
        expect(wrapHintFrom({ weightLb: 0.2, dimsIn: [4, 3, 1.5] })).toEqual({ weight: 'light', size: 'pocket', inside: { size: 'pocket', shape: 'box' } }); // a box: shape left to the name
        expect(wrapHintFrom({ weightLb: 0.22, dimsIn: [0.65, 0.71, 1.59] })).toEqual({ weight: 'light', size: 'pocket', inside: { size: 'pocket', shape: 'box' } }); // earbuds: small things get no shape
        expect(wrapHintFrom({ weightLb: 14.6, dimsIn: [12.2, 13.38, 12.48] })).toEqual({ weight: 'heavy', size: 'big', inside: { size: 'shoebox', shape: 'box' } }); // a pressure cooker: bulky, in a bigger box than its own
        expect(wrapHintFrom({ weightLb: 1, dimsIn: [13, 7.5, 4.5] })).toEqual({ weight: 'medium', size: 'shoebox', inside: { size: 'shoebox', shape: 'box' } }); // an actual shoebox
        expect(wrapHintFrom({ dimsIn: [40, 30, 20] })).toEqual({ size: 'huge', inside: { size: 'huge', shape: 'box' } });
        // Long and tall boxes (only our guess makes these shapes): a kayak, a stand mixer (height listed last).
        expect(wrapHintFrom({ weightLb: 40, dimsIn: [140, 30, 14] })).toMatchObject({ size: 'huge', shape: 'longbox', inside: { size: 'huge', shape: 'longbox' } });
        expect(wrapHintFrom({ dimsIn: [9, 9, 17] })).toMatchObject({ shape: 'tallbox', inside: { shape: 'tallbox' } });
        // The same numbers with the long side first: we can't tell it stands up, so long and thin is a tube.
        expect(wrapHintFrom({ dimsIn: [17, 9, 9] }).shape).toBe('tube');
        expect(wrapHintFrom({ weightLb: 2 })).toEqual({ weight: 'medium' });
        expect(wrapHintFrom({})).toEqual({});
        expect(sanitizeWrapHint({ size: 'big', shape: 'blob', weight: 9 })).toEqual({ size: 'big' });
        expect(sanitizeWrapHint({ shape: 'blob' })).toBeUndefined();
        expect(sanitizeWrapHint({ inside: { size: 'pocket', shape: 'blob' } })).toEqual({ inside: { size: 'pocket', shape: 'box' } });
    });

    it("comes with the name and photo when the page has them", async () => {
        const amazon = page(`<title>Amazon.com: STANLEY Quencher : Home &amp; Kitchen</title></head><body>
            <img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/s.jpg">
            ${'<div>filler</div>'.repeat(80_000)}
            <table>${row('Item Weight', '1.2 pounds')}${row('Item Dimensions W x H', '5.43&#34;W x 11.02&#34;H')}</table>`);
        expect(amazon.length).toBeGreaterThan(1024 * 1024); // the details are past where we look for tags
        const ok = (async () => html(amazon)) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://www.amazon.com/dp/B0CJZMP7L1', ok)).toEqual({
            title: 'STANLEY Quencher', photo: 'https://m.media-amazon.com/images/I/s.jpg', wrap: { weight: 'medium', size: 'shoebox', shape: 'tube', inside: { size: 'shoebox', shape: 'tube' } },
        });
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

describe('the site-wide link cache', () => {
    it('keys every way of linking one Amazon product the same, by scraper version', async () => {
        const { linkCacheKey, LINK_PREVIEW_VERSION } = await import('../worker/linkCache');
        const key = `v${LINK_PREVIEW_VERSION}:amazon.com/dp/B00006JSUA`;
        for (const url of [
            'https://www.amazon.com/dp/B00006JSUA',
            'https://amazon.com/dp/B00006JSUA?th=1&psc=1',
            'https://smile.amazon.com/gp/product/B00006JSUA',
            'https://www.amazon.com/Lodge-Skillet/dp/b00006jsua/ref=sr_1_3?keywords=cast+iron',
        ]) expect(linkCacheKey(url)).toBe(key);
        // Another country, or another language, is another page.
        expect(linkCacheKey('https://www.amazon.de/dp/B00006JSUA')).toBe(`v${LINK_PREVIEW_VERSION}:amazon.de/dp/B00006JSUA`);
        expect(linkCacheKey('https://www.amazon.com/-/es/dp/B00006JSUA')).toBe(`v${LINK_PREVIEW_VERSION}:amazon.com/-/es/dp/B00006JSUA`);
        // Other shops: the link itself.
        expect(linkCacheKey('https://www.target.com/p/x/-/A-1')).toBe(`v${LINK_PREVIEW_VERSION}:https://www.target.com/p/x/-/A-1`);
    });

    it('remembers answers across games, and forgets empty ones sooner', async () => {
        const { env, runInDurableObject } = await import('cloudflare:test');
        const { readLinkCache, writeLinkCache } = await import('../worker/linkCache');
        const found = { title: 'Lodge Skillet', photo: 'https://m.media-amazon.com/images/I/x.jpg', wrap: { weight: 'heavy' as const } };
        await writeLinkCache(env, 'https://www.amazon.com/dp/B00006JSUA?ref=a', found);
        expect(await readLinkCache(env, 'https://amazon.com/gp/product/B00006JSUA')).toEqual(found);
        await writeLinkCache(env, 'https://shop.example.com/blocked', { title: null, photo: null });
        const stub = env.LINK_CACHE.get(env.LINK_CACHE.idFromName('global'));
        await runInDurableObject(stub, async (_i, state) => {
            const entries = await state.storage.list<{ expiresAt: number }>();
            const ttl = (k: string) => [...entries].find(([key]) => key.endsWith(k))![1].expiresAt - Date.now();
            expect(ttl('/dp/B00006JSUA')).toBeGreaterThan(6 * 24 * 3600 * 1000);
            expect(ttl('blocked')).toBeLessThanOrEqual(3600 * 1000);
        });
    });
});

describe('Amazon Associates links', () => {
    it('turns any amazon.com product link into the plain product page with our tag', async () => {
        const { shopHref, AMAZON_ASSOCIATE_TAG } = await import('../shared/product');
        const want = `https://www.amazon.com/dp/B00006JSUA?tag=${AMAZON_ASSOCIATE_TAG}`;
        expect(AMAZON_ASSOCIATE_TAG).toBe('whiteelephantjam-20');
        for (const url of [
            'https://www.amazon.com/dp/B00006JSUA',
            'https://www.amazon.com/Lodge-Skillet/dp/B00006JSUA/ref=sr_1_3?crid=2X&keywords=cast+iron&qid=1700000000&sr=8-3',
            'https://amazon.com/gp/product/b00006jsua?th=1&psc=1',
            'https://smile.amazon.com/dp/B00006JSUA',
            'http://www.amazon.com/dp/B00006JSUA?tag=someoneelse-20&linkCode=ll1',
            'https://www.amazon.com/-/es/dp/B00006JSUA',
        ]) expect(shopHref(url)).toBe(want);
        // Another amazon.com page keeps its address, with our tag replacing any other.
        expect(shopHref('https://www.amazon.com/s?k=yodeling+pickle&tag=other-20')).toBe(`https://www.amazon.com/s?k=yodeling+pickle&tag=${AMAZON_ASSOCIATE_TAG}`);
        // Other shops, other Amazon countries and short links stay as they are.
        for (const url of ['https://www.target.com/p/x/-/A-1', 'https://www.amazon.co.uk/dp/B00063RWYI', 'https://a.co/d/abc123', 'https://amzn.to/3xyz', 'not a link'])
            expect(shopHref(url)).toBe(url);
    });
});
