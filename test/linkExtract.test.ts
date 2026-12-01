import { describe, expect, it } from 'vitest';
import { extractProduct, pageDigest, EXTRACT_MODEL } from '../worker/linkExtract';
import { fetchLinkPreview } from '../worker/linkPreview';

const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
// A shop page with no preview tags and no photo our parser knows: just a heading and some images.
const BARE = `<html><head><title>Shop</title><script>var x = "<img src='https://evil.example/no.jpg'>";</script></head><body>
<img src="/logo.png" alt="Shop logo"><h1>Bob Ross Chia Pet</h1>
<img data-src="https://cdn.shop.example/p/chia-bob.jpg" alt="Bob Ross Chia Pet, front">
<p>Grow a happy little afro &amp; more.</p></body></html>`;

const fakeAi = (answers: Record<string, unknown>, calls: unknown[] = []) => ({
    run: async (model: string, input: unknown) => { calls.push({ model, input }); return { answers }; },
}) as unknown as Ai;

describe('the backup reader for shop pages (Clairic)', () => {
    it('reads a short digest: title, images as full URLs, visible text, no scripts', () => {
        const d = pageDigest(BARE, 'https://shop.example/item/1');
        expect(d).toContain('Title: Shop');
        expect(d).toContain('Shop logo | https://shop.example/logo.png');
        expect(d).toContain('Bob Ross Chia Pet, front | https://cdn.shop.example/p/chia-bob.jpg');
        expect(d).toContain('Grow a happy little afro & more.');
        expect(d).not.toContain('evil.example');
        expect(pageDigest('<p>' + 'x '.repeat(50_000) + '</p>', 'https://a.example/').length).toBeLessThan(6000);
    });

    it('keeps confident answers, drops shaky ones, and never throws', async () => {
        const calls: any[] = [];
        const ai = fakeAi({
            product_name: { value: 'Bob Ross Chia Pet', confidence: 0.97 },
            photo_url: { value: 'https://cdn.shop.example/p/chia-bob.jpg', confidence: 0.9 },
        }, calls);
        expect(await extractProduct(ai, BARE, 'https://shop.example/item/1')).toEqual({ title: 'Bob Ross Chia Pet', photo: 'https://cdn.shop.example/p/chia-bob.jpg' });
        expect(calls[0].model).toBe(EXTRACT_MODEL);
        expect(Object.keys(calls[0].input.fields)).toEqual(['product_name', 'photo_url']); // name and photo only: no prices

        const shaky = fakeAi({ product_name: { value: 'Shop', confidence: 0.3 }, photo_url: { value: null, confidence: 0.99 } });
        expect(await extractProduct(shaky, BARE, 'https://shop.example/item/1')).toEqual({ title: null, photo: null });
        const notUrl = fakeAi({ product_name: null, photo_url: { value: 'javascript:alert(1)', confidence: 1 } });
        expect((await extractProduct(notUrl, BARE, 'https://shop.example/item/1')).photo).toBeNull();
        const down = { run: async () => { throw new Error('no login'); } } as unknown as Ai;
        expect(await extractProduct(down, BARE, 'https://shop.example/item/1')).toEqual({ title: null, photo: null });
    });

    it('only asks when our own parser came up short, and only fills the gaps', async () => {
        let asked = 0;
        const backup = async () => { asked++; return { title: 'Amazon.com: Bob Ross Chia Pet', photo: 'https://cdn.shop.example/p/chia-bob.jpg' }; };
        const full = (async () => html('<meta property="og:title" content="Lava Lamp"><meta property="og:image" content="https://cdn.example.com/l.jpg">')) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example/lava', full, backup)).toEqual({ title: 'Lava Lamp', photo: 'https://cdn.example.com/l.jpg' });
        expect(asked).toBe(0);

        const bare = (async () => html(BARE)) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example/item/1', bare, backup)).toMatchObject({ title: 'Shop', photo: 'https://cdn.shop.example/p/chia-bob.jpg' });
        expect(asked).toBe(1);

        const noTitle = (async () => html('<img id="landingImage" src="https://m.media-amazon.com/images/I/x.jpg">')) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://www.amazon.com/dp/B0B4MJ197N', noTitle, backup)).toMatchObject({ title: 'Bob Ross Chia Pet', photo: 'https://m.media-amazon.com/images/I/x.jpg' });

        // A blocked shop: no page, nothing to read, no AI call.
        const blocked = (async () => new Response('no', { status: 503, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
        expect(await fetchLinkPreview('https://shop.example/item/1', blocked, backup)).toEqual({ title: null, photo: null });
        expect(asked).toBe(2);
    });
});
