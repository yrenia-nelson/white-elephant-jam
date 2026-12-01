import { env, evictDurableObject } from 'cloudflare:test';
import { describe, it, expect, vi } from 'vitest';
import { PROTOCOL } from '../shared/version';
import { MAX_TOPIC_LEN, sanitizeTopic } from '../shared/text';
import { parseTopic, parseTopicLink, serviceForHost, TOPIC_SERVICE_ICONS } from '../shared/topic';
import { serveTopicIcon, UPSTREAM } from '../worker/topicIcon';

const links = (topic: string) => parseTopic(topic).filter(p => p.kind === 'link');
/** Every part's visible text, in order: what the banner reads as. */
const shown = (topic: string) => parseTopic(topic).map(p => p.kind === 'text' ? p.text : `[${p.service ? `Join on ${p.service} ` : ''}${p.label}]`).join('');

describe('topic links (pure)', () => {
    it('turns https links into links that show their real address, and keeps the rest as text', () => {
        expect(shown('Call is on Discord: https://discord.gg/abc123 see you!')).toBe('Call is on Discord: [Join on Discord discord.gg/abc123] see you!');
        const [link] = links('https://discord.gg/abc123');
        expect(link).toEqual({ kind: 'link', href: 'https://discord.gg/abc123', host: 'discord.gg', label: 'discord.gg/abc123', service: 'Discord' });
        // Sentence punctuation after a link stays text.
        expect(shown('Join: https://meet.google.com/abc-defg-hij.')).toBe('Join: [Join on Google Meet meet.google.com/abc-defg-hij].');
        expect(shown('(https://zoom.us/j/123)')).toBe('([Join on Zoom zoom.us/j/123])');
        expect(links('see https://en.wikipedia.org/wiki/Gift_(disambiguation).')[0]).toMatchObject({ href: 'https://en.wikipedia.org/wiki/Gift_(disambiguation)' });
        // Plain text with no link at all.
        expect(parseTopic('Party at 7, bring snacks')).toEqual([{ kind: 'text', text: 'Party at 7, bring snacks' }]);
    });

    it('tags the known call services, on their own hosts and subdomains only', () => {
        expect(serviceForHost('discord.gg')).toBe('Discord');
        expect(serviceForHost('discord.com')).toBe('Discord');
        expect(serviceForHost('teams.microsoft.com')).toBe('Teams');
        expect(serviceForHost('teams.live.com')).toBe('Teams');
        expect(serviceForHost('myteam.slack.com')).toBe('Slack');
        expect(serviceForHost('us02web.zoom.us')).toBe('Zoom');
        expect(serviceForHost('meet.google.com')).toBe('Google Meet');
        expect(serviceForHost('google.com')).toBeNull();
        expect(serviceForHost('evildiscord.gg')).toBeNull();
        expect(serviceForHost('discord.gg.evil.com')).toBeNull();
        expect(serviceForHost('notslack.com')).toBeNull();
        expect(serviceForHost('microsoft.com')).toBeNull();
        expect(shown('https://teams.microsoft.com/l/meetup-join/19%3ameeting')).toMatch(/^\[Join on Teams teams\.microsoft\.com\//);
        expect(links('https://example.com/party')[0]).toMatchObject({ service: null, label: 'example.com/party' });
    });

    it('never links anything but https, however it is dressed up', () => {
        for (const hostile of [
            'javascript:alert(1)',
            'JaVaScRiPt:alert(document.cookie)',
            'data:text/html,<script>alert(1)</script>',
            'http://discord.gg/abc',
            'ftp://discord.gg/abc',
            '//discord.gg/abc',
            'discord.gg/abc',
            'www.discord.gg/abc',
            'https:/discord.gg/abc',
            'https:\\\\discord.gg\\abc',
            'https:discord.gg',
            'https://',
            'https://localhost/x',
            'https://discord.gg@evil.com/abc', // userinfo: the real host is evil.com
            'https://user:pass@discord.gg/abc',
            '<a href="javascript:alert(1)">https://discord.gg</a>',
            'https://.evil.com',
            'javascript://discord.gg/%0aalert(1)',
        ]) {
            expect(links(hostile), hostile).toEqual([]);
            expect(shown(hostile), hostile).toBe(hostile);
        }
    });

    it('shows lookalikes for what they are', () => {
        // Discord's name in the path or as a subdomain doesn't make it Discord.
        expect(links('https://evil.com/discord.gg')[0]).toMatchObject({ host: 'evil.com', service: null });
        expect(links('https://discord.gg.evil.com/x')[0]).toMatchObject({ host: 'discord.gg.evil.com', service: null });
        // A Cyrillic "і" in discord: shown as punycode, not tagged.
        const idn = links('https://dіscord.gg/abc')[0];
        expect(idn && idn.kind === 'link' && idn.host.startsWith('xn--')).toBe(true);
        expect(idn).toMatchObject({ service: null });
        expect(idn && idn.kind === 'link' && idn.label.startsWith('xn--')).toBe(true);
        // Upper case is fine: it's the same https link, shown normalized.
        expect(links('HTTPS://DISCORD.GG/AbC')[0]).toMatchObject({ href: 'https://discord.gg/AbC', label: 'discord.gg/AbC', service: 'Discord' });
        // Quotes and angle brackets can't break out of the link: the href is the parsed URL.
        const quoted = links('https://evil.com/"onmouseover=alert(1)')[0];
        expect(quoted && quoted.kind === 'link' && quoted.href).toBe('https://evil.com/%22onmouseover=alert(1)');
    });

    it('never hides the host, even when the path is long', () => {
        const long = parseTopicLink(`https://teams.microsoft.com/l/meetup-join/${'x'.repeat(200)}`);
        expect(long?.label.startsWith('teams.microsoft.com/')).toBe(true);
        expect(long!.label.length).toBeLessThanOrEqual(40);
        expect(long!.label.endsWith('…')).toBe(true);
        const longHost = parseTopicLink(`https://${'a'.repeat(60)}.example.com/path`);
        expect(longHost?.label.startsWith(`${'a'.repeat(60)}.example.com`)).toBe(true);
    });

    it('sanitizes the topic to one plain line of at most 140 characters', () => {
        expect(MAX_TOPIC_LEN).toBe(140);
        expect(sanitizeTopic('  Call:\n\nhttps://discord.gg/x \t ')).toBe('Call: https://discord.gg/x');
        expect(sanitizeTopic('a‮b​c\u0000d')).toBe('abcd'); // bidi override, zero-width, NUL
        expect(Array.from(sanitizeTopic('🎁'.repeat(200)))).toHaveLength(140); // whole emoji, never half
        expect(sanitizeTopic(42)).toBe('');
        expect(sanitizeTopic({ toString: () => 'x' })).toBe('');
    });
});

describe('topic (game)', () => {
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    const until = async (check: () => unknown, timeoutMs = 3000) => {
        for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
    };
    const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
    const errors = (m: any[]) => m.filter(x => x.type === 'ERROR');
    const connect = async (stub: DurableObjectStub, hello: object) => {
        const ws = (await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } })).webSocket!;
        ws.accept();
        const msgs: any[] = [];
        ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
        ws.send(JSON.stringify(hello));
        await until(() => latest(msgs));
        return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string };
    };
    const join = (stub: DurableObjectStub, name: string) => connect(stub, { type: 'JOIN', protocol: PROTOCOL, name });
    /** A whole edit, as the page sends it: focus, a keystroke or two, blur. */
    const editTopic = (p: { ws: WebSocket }, ...values: string[]) => {
        p.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', editing: true }));
        for (const value of values) p.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value, editing: true }));
        p.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: values.at(-1), editing: false }));
    };

    it('only hosts set it; it is cleaned, synced live, logged once per edit, seen by watchers, and kept', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('topic-lobby'));
        const host = await join(stub, 'Sam');
        const guest = await join(stub, 'Guest');
        const watcher = await connect(stub, { type: 'WATCH', protocol: PROTOCOL });
        expect(latest(guest.msgs).details.topic).toBe('');

        guest.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: 'hijack', editing: true }));
        await until(() => errors(guest.msgs).length);
        expect(errors(guest.msgs).at(-1).message).toMatch(/Only a host or co-host/);
        watcher.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: 'hijack', editing: true }));
        await until(() => errors(watcher.msgs).length);
        expect(latest(guest.msgs).details.topic).toBe('');

        // Live: guests see it while the host is still typing, and see who is typing.
        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', editing: true }));
        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: 'Call: https://discord.gg/ab', editing: true }));
        await until(() => latest(guest.msgs)?.details.topic === 'Call: https://discord.gg/ab');
        expect(latest(guest.msgs).detailsEditors.topic.playerId).toBe(host.id);
        const long = `Call:\n https://discord.gg/abc‮ ${'x'.repeat(300)}`;
        host.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: long, editing: false }));
        await until(() => !latest(guest.msgs)?.detailsEditors?.topic);
        const topic = latest(guest.msgs).details.topic;
        expect(topic.startsWith('Call: https://discord.gg/abc ')).toBe(true);
        expect(Array.from(topic)).toHaveLength(140);
        expect(latest(watcher.msgs).details.topic).toBe(topic);
        expect(latest(guest.msgs).events.filter((e: any) => /topic/.test(e.message)).map((e: any) => e.message)).toEqual(['Sam updated the topic.']);

        // Saving budget and notes the old way (an older page) leaves the topic alone.
        host.ws.send(JSON.stringify({ type: 'SET_DETAILS', budget: '$25', notes: '' }));
        await until(() => latest(guest.msgs)?.details.budget === '$25');
        expect(latest(guest.msgs).details.topic).toBe(topic);

        // Kept with the game: it survives the object sleeping.
        host.ws.close(); guest.ws.close(); watcher.ws.close();
        await evictDurableObject(stub);
        const back = await connect(stub, { type: 'WATCH', protocol: PROTOCOL });
        expect(latest(back.msgs).details.topic).toBe(topic);
    });

    it('a co-host changes it mid-game; clearing it says so', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('topic-mid-game'));
        const host = await join(stub, 'Sam');
        const bob = await join(stub, 'Bob');
        const cat = await join(stub, 'Cat');
        for (const p of [host, bob, cat]) {
            p.ws.send(JSON.stringify({ type: 'ADD_GIFT', description: `from ${p.id}` }));
            p.ws.send(JSON.stringify({ type: 'SET_READY' }));
        }
        await until(() => latest(host.msgs)?.gifts.length === 3);
        host.ws.send(JSON.stringify({ type: 'SET_CO_ADMIN', targetPlayerId: cat.id, enabled: true }));
        host.ws.send(JSON.stringify({ type: 'START_GAME' }));
        await until(() => latest(bob.msgs)?.status === 'PLAYING');

        editTopic(host, 'Teams now: https://teams.microsoft.com/l/meetup-join/abc');
        await until(() => latest(bob.msgs)?.details.topic.startsWith('Teams now') && !latest(bob.msgs).detailsEditors?.topic);
        expect(latest(bob.msgs).status).toBe('PLAYING');
        expect(latest(bob.msgs).events.at(-1).message).toBe('Sam updated the topic.');

        bob.ws.send(JSON.stringify({ type: 'EDIT_DETAILS', field: 'topic', value: 'mine now', editing: false }));
        await until(() => errors(bob.msgs).length);
        expect(latest(cat.msgs).details.topic.startsWith('Teams now')).toBe(true);

        editTopic(cat, '');
        await until(() => latest(bob.msgs)?.details.topic === '');
        await until(() => latest(bob.msgs)?.events.at(-1).message === 'Cat cleared the topic.');
        expect(latest(bob.msgs).events.at(-1).message).toBe('Cat cleared the topic.');
    });
});

describe('service icons (/topic-icon)', () => {
    const req = (slug: string, site: string | null = 'same-origin') =>
        new Request(`https://jam.example/topic-icon/${slug}`, { headers: site ? { 'sec-fetch-site': site } : {} });
    const icon = (type = 'image/vnd.microsoft.icon', body: BodyInit = new Uint8Array([0, 0, 1, 0, 1])) =>
        vi.fn<typeof fetch>(async () => new Response(body, { headers: { 'content-type': type } }));
    /** A cache that lives for one test. */
    const memoryCache = () => {
        const store = new Map<string, Response>();
        return {
            match: async (r: Request) => store.get(r.url)?.clone(),
            put: async (r: Request, res: Response) => { store.set(r.url, res); },
        } as unknown as Cache;
    };

    it('has an icon, from the service\'s own site, for every tagged service', () => {
        for (const [service, slug] of Object.entries(TOPIC_SERVICE_ICONS)) {
            expect(UPSTREAM[slug], service).toMatch(/^https:\/\//);
            const host = new URL(UPSTREAM[slug]).hostname;
            expect(serviceForHost(host), slug).toBe(service);
        }
    });

    it('passes the icon through from a fixed address, and caches it', async () => {
        const doFetch = icon();
        const cache = memoryCache();
        const res = await serveTopicIcon(req('discord'), doFetch, cache);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/vnd.microsoft.icon');
        expect(res.headers.get('cache-control')).toMatch(/max-age=604800/);
        expect(res.headers.get('content-security-policy')).toContain('sandbox');
        expect(doFetch.mock.calls[0][0]).toBe('https://discord.com/assets/favicon.ico');
        // Asked again (even with a query): served from the cache, not fetched twice.
        const again = await serveTopicIcon(new Request('https://jam.example/topic-icon/discord?u=https://evil.com', { headers: { 'sec-fetch-site': 'same-origin' } }), doFetch, cache);
        expect(again.status).toBe(200);
        expect(new Uint8Array(await again.arrayBuffer())).toEqual(new Uint8Array([0, 0, 1, 0, 1]));
        expect(doFetch).toHaveBeenCalledTimes(1);
    });

    it('is not a proxy for anything else', async () => {
        const doFetch = icon();
        for (const slug of ['evil', 'constructor', '__proto__', 'toString', '', '..%2Fimg', 'https:%2F%2Fevil.com']) {
            expect((await serveTopicIcon(req(slug), doFetch, null)).status, slug).toBe(404);
        }
        expect((await serveTopicIcon(req('zoom', 'cross-site'), doFetch, null)).status).toBe(403);
        expect(doFetch).not.toHaveBeenCalled();
    });

    it('refuses what isn\'t a small raster image', async () => {
        expect((await serveTopicIcon(req('slack'), icon('text/html', '<h1>hi</h1>'), null)).status).toBe(502);
        expect((await serveTopicIcon(req('slack'), icon('image/svg+xml', '<svg onload="alert(1)"/>'), null)).status).toBe(502);
        expect((await serveTopicIcon(req('slack'), icon('image/png', new Uint8Array(300 * 1024)), null)).status).toBe(502);
        const down = vi.fn(async () => { throw new Error('offline'); });
        const res = await serveTopicIcon(req('teams'), down as unknown as typeof fetch, null);
        expect(res.status).toBe(502);
        expect(res.headers.get('cache-control')).toBe('no-store');
    });
});
