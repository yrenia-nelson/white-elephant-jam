import { describe, expect, it } from 'vitest';
import { cleanProductTitle, findLink, photoSrc, sanitizePhotoUrl, sanitizeProductLink } from '../shared/product';
import { fetchLinkPreview, parseProductPage, readMeasurements, servePhoto } from '../worker/linkPreview';
import { sanitizeWrapHint, wrapHintFrom } from '../shared/wrap';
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
        expect(wrapHintFrom({ weightLb: 1.2, dimsIn: [5.43, 11.02] })).toEqual({ weight: 'medium', size: 'shoebox', shape: 'tube' }); // a tumbler
        expect(wrapHintFrom({ weightLb: 5.8, dimsIn: [17.75, 10.13, 2] })).toEqual({ weight: 'heavy', size: 'big', shape: 'flat' }); // a baking sheet
        expect(wrapHintFrom({ weightLb: 0.2, dimsIn: [4, 3, 1.5] })).toEqual({ weight: 'light', size: 'pocket' }); // a box: shape left to the name
        expect(wrapHintFrom({ weightLb: 0.22, dimsIn: [0.65, 0.71, 1.59] })).toEqual({ weight: 'light', size: 'pocket' }); // earbuds: small things get no shape
        expect(wrapHintFrom({ weightLb: 14.6, dimsIn: [12.2, 13.38, 12.48] })).toEqual({ weight: 'heavy', size: 'big' }); // a pressure cooker: bulky
        expect(wrapHintFrom({ weightLb: 1, dimsIn: [13, 7.5, 4.5] })).toEqual({ weight: 'medium', size: 'shoebox' }); // an actual shoebox
        expect(wrapHintFrom({ dimsIn: [40, 30, 20] })).toEqual({ size: 'huge' });
        expect(wrapHintFrom({ weightLb: 2 })).toEqual({ weight: 'medium' });
        expect(wrapHintFrom({})).toEqual({});
        expect(sanitizeWrapHint({ size: 'big', shape: 'blob', weight: 9 })).toEqual({ size: 'big' });
        expect(sanitizeWrapHint({ shape: 'blob' })).toBeUndefined();
    });

    it("comes with the name and photo when the page has them", async () => {
        const amazon = page(`<title>Amazon.com: STANLEY Quencher : Home &amp; Kitchen</title></head><body>
            <img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/s.jpg">
            ${'<div>filler</div>'.repeat(80_000)}
            <table>${row('Item Weight', '1.2 pounds')}${row('Item Dimensions W x H', '5.43&#34;W x 11.02&#34;H')}</table>`);
        expect(amazon.length).toBeGreaterThan(1024 * 1024); // the details are past where we look for tags
        const ok = (async () => html(amazon)) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://www.amazon.com/dp/B0CJZMP7L1', ok)).toEqual({
            title: 'STANLEY Quencher', photo: 'https://m.media-amazon.com/images/I/s.jpg', wrap: { weight: 'medium', size: 'shoebox', shape: 'tube' },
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

describe('delivery details', () => {
    it('keeps the lines of an address and drops the junk', () => {
        expect(sanitizeDelivery('  Jamie Lee \n\n12 Oak St​, Apt 4\r\nSpringfield ')).toBe('Jamie Lee\n12 Oak St, Apt 4\nSpringfield');
        expect(sanitizeDelivery('a\nb\nc\nd\ne\nf\ng\nh').split('\n')).toHaveLength(6);
        expect(sanitizeDelivery('x'.repeat(500))).toHaveLength(300);
        expect(sanitizeDelivery(42)).toBe('');
    });
});
