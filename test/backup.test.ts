import { env, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { GameLogic } from '../worker/gameLogic';
import { GameState } from '../worker/gameState';
import { buildBackup, parseBackup } from '../worker/backup';
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_BYTES, checkBackupFile, type GameBackup } from '../shared/backup';
import { CloseCode } from '../shared/errors';
import { PROTOCOL } from '../shared/version';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const latest = (m: any[]) => [...m].reverse().find(x => x.type === 'STATE_UPDATE')?.state;
const until = async (check: () => unknown, timeoutMs = 3000) => {
    for (const start = Date.now(); !check() && Date.now() - start < timeoutMs;) await wait(20);
};
type Conn = { ws: WebSocket; msgs: any[]; id: string; closes: number[] };
const open = async (stub: DurableObjectStub, join: { name?: string; playerToken?: string; intent?: string }): Promise<Conn> => {
    const resp = await stub.fetch('http://localhost/', { headers: { Upgrade: 'websocket' } });
    const ws = resp.webSocket!;
    ws.accept();
    const msgs: any[] = [];
    const closes: number[] = [];
    ws.addEventListener('message', (e: any) => { msgs.push(JSON.parse(e.data as string)); });
    ws.addEventListener('close', (e: any) => { closes.push(e.code); });
    ws.send(JSON.stringify({ type: 'JOIN', protocol: PROTOCOL, name: '', ...join }));
    await until(() => msgs.some(m => m.type === 'JOINED' || m.type === 'ERROR'), 1500);
    return { ws, msgs, id: msgs.find(m => m.type === 'JOINED')?.playerId as string, closes };
};
const send = (p: { ws: WebSocket }, action: object) => p.ws.send(JSON.stringify(action));
const lastError = (p: Conn) => p.msgs.filter(m => m.type === 'ERROR').at(-1)?.message as string | undefined;
const tokenOf = (p: Conn) => p.msgs.filter(m => m.type === 'JOINED').at(-1)?.playerToken as string;

const LAMP = { link: 'https://shop.example.com/lava-lamp', photo: 'https://cdn.example.com/lava.jpg' };

/** A game mid-play: Ann (host), Bob and Cat, one gift open, 2 steals per gift, a timer and settings set. */
function midGame() {
    const g = new GameLogic();
    g.addPlayer('ann', 'Ann');
    g.addPlayer('bob', 'Bob');
    g.addPlayer('cat', 'Cat');
    g.coAdminIds.add('bob');
    g.addGift('Lava lamp', 'ann', '🪔', { size: 'big', shape: 'tube', weight: 'heavy', sound: 'slosh' }, LAMP);
    g.addGift('Wool socks', 'bob', undefined, { size: 'pocket', shape: 'bag', weight: 'light', sound: 'rustle' });
    g.addGift('Dice set', 'cat', undefined, { size: 'pocket', shape: 'box', weight: 'medium', sound: 'rattle' });
    g.setStealsPerGift(2, 'ann');
    g.startGame(['bob', 'cat', 'ann'], 'ann');
    g.unwrapGift('bob', g.gifts.find(x => x.submittedById === 'ann')!.id);
    return {
        game: g,
        details: { budget: '$25', notes: 'Bring it to the party.', topic: 'Call: https://meet.example.com/party' },
        turnTimerMs: 120_000,
        giversOnOpen: false,
        sentGiftIds: new Set<string>(),
    };
}

describe('backups (reading and writing the file)', () => {
    it('round-trips a game in play with fresh IDs everywhere, and the importer takes the host seat', () => {
        const src = midGame();
        const file = JSON.parse(JSON.stringify(buildBackup(src, 1_700_000_000_000))) as GameBackup;
        expect(file.format).toBe(BACKUP_FORMAT);
        expect(file.version).toBe(BACKUP_VERSION);
        expect(file.game.gifts.find(x => x.description === 'Lava lamp')).toMatchObject({ icon: '🪔', ...LAMP, wrap: { size: 'big', shape: 'tube', weight: 'heavy', sound: 'slosh' } });
        expect(file.settings).toEqual({ turnTimerMs: 120_000, giversOnOpen: false, budget: '$25', notes: 'Bring it to the party.', topic: 'Call: https://meet.example.com/party' });
        expect(file.delivery).toEqual({ sentGiftIds: [] }); // never any addresses
        expect(file.game).toMatchObject({ stealsPerGift: 2, hostPlays: true });
        expect(file.game.coHostIds).toEqual(['bob']);

        const r = parseBackup(file, { importerId: 'me', importerName: 'Someone Else' });
        const g = new GameLogic();
        g.fromState(r.state);
        const nameOf = (id: string | null) => (id ? g.players.get(id)?.name : null);
        expect(nameOf('me')).toBe('Ann'); // no seat with my name: I take the host's
        expect(g.adminId).toBe('me');
        expect(g.coAdminIds.size).toBe(0); // co-hosts are chosen again
        expect(r.otherSeatIds.map(nameOf).sort()).toEqual(['Bob', 'Cat']);
        // Nothing from the file names a player, gift or event any more.
        const oldIds = new Set(['ann', 'bob', 'cat', ...src.game.gifts.map(x => x.id), ...src.game.events.map(e => e.id)]);
        for (const id of [...g.players.keys(), ...g.gifts.map(x => x.id), ...g.events.map(e => e.id)]) {
            if (id !== 'me') expect(oldIds.has(id)).toBe(false);
        }
        expect(g.status).toBe('PLAYING');
        expect(g.turnOrder.map(nameOf)).toEqual(['Bob', 'Cat', 'Ann']);
        expect(nameOf(g.activePlayerId)).toBe('Cat');
        const lamp = g.gifts.find(x => x.description === 'Lava lamp')!;
        expect(nameOf(lamp.ownerId)).toBe('Bob');
        expect(nameOf(lamp.submittedById)).toBe('Ann');
        expect(lamp.wrap).toEqual({ size: 'big', shape: 'tube', weight: 'heavy', sound: 'slosh' });
        expect(g.events.map(e => e.message)).toEqual(src.game.events.map(e => e.message));
        expect(g.stealsPerGift).toBe(2);
        expect(g.gifts.find(x => x.description === 'Dice set')!.stealsLeft).toBe(2);
        expect(r.details).toEqual(src.details);
        expect(r.turnTimerMs).toBe(120_000);
        expect(r.giversOnOpen).toBe(false);
        // A game restored mid-play still plays to the end.
        for (let i = 0; i < 20 && g.status !== 'ENDED'; i++) g.playForActivePlayer();
        expect(g.status).toBe('ENDED');

        // The importer takes the seat with their own name when there is one.
        const asCat = parseBackup(file, { importerId: 'me', importerName: 'cat' });
        expect(asCat.importerSeatName).toBe('Cat');
        expect(asCat.state.players.find(([id]) => id === 'me')![1].name).toBe('Cat');
    });

    it('keeps the room style and uses Classic for older files or unknown rooms', () => {
        const file = buildBackup({ ...midGame(), roomStyle: 'winter' });
        const importer = { importerId: 'me', importerName: 'Ann' };
        expect(parseBackup(file, importer).roomStyle).toBe('winter');
        delete file.settings.roomStyle;
        expect(parseBackup(file, importer).roomStyle).toBe('classic');
        expect(parseBackup({ ...file, settings: { ...file.settings, roomStyle: 'other' } }, importer).roomStyle).toBe('classic');
    });

    it('remaps sold counts and reads pre-ping backups', () => {
        const src = midGame();
        const lamp = src.game.gifts.find(g => g.ownerId === 'bob')!;
        src.game.pingGift('bob', lamp.id);
        src.game.stealGift('cat', lamp.id);
        const file = buildBackup(src);
        const importer = { importerId: 'me', importerName: 'Bob' };
        expect(parseBackup(file, importer).state.tally.sold).toEqual({ me: 1 });
        delete file.game.tally.sold;
        expect(parseBackup(file, importer).state.tally.sold).toEqual({});
    });

    it('carries an ended game with its stats and sent marks', () => {
        const src = midGame();
        for (let i = 0; i < 20 && src.game.status !== 'ENDED'; i++) src.game.playForActivePlayer();
        src.sentGiftIds.add(src.game.gifts[0].id);
        const r = parseBackup(JSON.parse(JSON.stringify(buildBackup(src))), { importerId: 'me', importerName: 'Ann' });
        expect(r.state.status).toBe('ENDED');
        expect(r.state.activePlayerId).toBeNull();
        expect(r.state.startedAt).toBe(src.game.startedAt);
        expect(r.sentGiftIds).toEqual([r.state.gifts[0].id]);
        const g = new GameLogic();
        g.fromState(r.state);
        expect(g.getState('me').endStats).toBeTruthy();
    });

    it('refuses files that are not backups, from another version, too big or self-contradictory', () => {
        const good = () => JSON.parse(JSON.stringify(buildBackup(midGame()))) as any;
        const read = (raw: unknown) => () => parseBackup(raw, { importerId: 'me', importerName: 'Ann' });
        expect(read(null)).toThrow(/not a White Elephant Jam backup/);
        expect(read({ ...good(), format: 'something-else' })).toThrow(/not a White Elephant Jam backup/);
        expect(read({ ...good(), version: 2 })).toThrow(/newer version.*backup version 2/);
        expect(read({ ...good(), version: 0 })).toThrow(/Only backup version 1/);
        expect(read({ ...good(), version: '1' })).toThrow(/can't be read/);

        const broken = (change: (b: any) => void) => { const b = good(); change(b); return read(b); };
        expect(broken(b => { b.game = null; })).toThrow(/game is missing/);
        expect(broken(b => { b.game.players.push(null); })).toThrow(/player is missing an ID/);
        expect(broken(b => { b.game.gifts.push(null); })).toThrow(/gift is missing an ID/);
        expect(broken(b => { b.game.players = Array.from({ length: 61 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })); })).toThrow(/more than 60 players/);
        expect(broken(b => { b.game.players[1].name = 'ANN'; })).toThrow(/two players are named/);
        expect(broken(b => { b.game.hostId = 'nobody'; })).toThrow(/host isn't one of its players/);
        expect(broken(b => { b.game.gifts[0].ownerId = 'nobody'; b.game.gifts[0].isUnwrapped = true; })).toThrow(/held by someone who isn't a player/);
        expect(broken(b => { b.game.gifts[1].submittedById = b.game.gifts[0].submittedById; })).toThrow(/brought two gifts/);
        expect(broken(b => { b.game.activePlayerId = null; })).toThrow(/isn't anyone's turn/);
        expect(broken(b => { const w = b.game.gifts.find((x: any) => !x.isUnwrapped); w.ownerId = b.game.players[2].id; })).toThrow(/still wrapped|holds two/);
        expect(broken(b => { b.game.status = 'LOBBY'; b.game.activePlayerId = null; })).toThrow(/hasn't started, but a gift is open/);
        expect(broken(b => { b.game.status = 'WON'; })).toThrow(/status is unknown/);
        expect(broken(b => { b.game.gifts[0].description = '   '; })).toThrow(/gift has no description/);

        // In the browser: the same answers, before anything is sent.
        expect(checkBackupFile('not json')).toMatchObject({ ok: false, error: expect.stringMatching(/not a White Elephant Jam backup/) });
        expect(checkBackupFile(JSON.stringify({ ...good(), version: 9 }))).toMatchObject({ ok: false, error: expect.stringMatching(/newer version/) });
        expect(checkBackupFile('x'.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false, error: expect.stringMatching(/too big/) });
        expect(checkBackupFile(JSON.stringify(good()))).toMatchObject({ ok: true, summary: { hostName: 'Ann', players: 3, gifts: 3, status: 'PLAYING' } });
    });

    it("keeps a host who only ran the game that way: the restorer takes the host's seat, whatever their name", () => {
        const g = new GameLogic();
        g.addPlayer('ann', 'Ann');
        g.setHostPlays('ann', false);
        for (const id of ['bob', 'cat']) {
            g.addPlayer(id, id === 'bob' ? 'Bob' : 'Cat');
            g.addGift(`gift ${id}`, id);
        }
        g.startGame(['bob', 'cat'], 'ann');
        const file = JSON.parse(JSON.stringify(buildBackup({ game: g, details: { budget: '', notes: '', topic: '' }, turnTimerMs: 0, giversOnOpen: true, sentGiftIds: new Set() })));
        expect(file.game.hostPlays).toBe(false);
        const r = parseBackup(file, { importerId: 'me', importerName: 'Bob' });
        expect(r.importerSeatName).toBe('Ann');
        const restored = new GameLogic();
        restored.fromState(r.state);
        expect(restored.hostPlays).toBe(false);
        expect(restored.getState('me').players.find(p => p.id === 'me')).toMatchObject({ name: 'Ann', isAdmin: true, hostOnly: true });
        // A host who only ran the game can't have a gift.
        file.game.gifts[0].submittedById = file.game.hostId;
        expect(() => parseBackup(file, { importerId: 'me', importerName: 'Ann' })).toThrow(/only ran the game, but has a gift/);
    });

    it('cleans everything in a hand-edited file and ignores anything it does not know', () => {
        const b = JSON.parse(JSON.stringify(buildBackup(midGame()))) as any;
        b.playerTokens = [['ann', 'secret-token']];
        b.game.players[0].isBot = true;
        b.game.players[1].name = '  Bob​  ';
        const socks = b.game.gifts.find((x: any) => x.description === 'Wool socks');
        socks.link = 'javascript:alert(1)';
        socks.photo = 'https://cdn.example.com/x.jpg';
        socks.wrap = { size: 'galactic', shape: 'box', weight: 'heavy' };
        socks.icon = '<img src=x>';
        socks.stealsLeft = 99;
        socks.description = 'Wool‮ socks '.padEnd(400, 'x');
        b.game.events.push({ timestamp: 1, type: 'HACKED', actorId: null, message: 'hi' }, { timestamp: 2, type: 'JOINED', actorId: 'nobody', message: ' Eve\u0000 joined ' });
        b.game.events.push(...Array.from({ length: 300 }, (_, i) => ({ timestamp: 3 + i, type: 'JOINED', actorId: null, message: `line ${i}` })));
        b.game.tally = { steals: { nobody: 5, [b.game.players[1].id]: -2 }, robbed: { __proto__: 1 } };
        b.delivery.addresses = { [b.game.players[1].id]: 'Secret St 9' }; // ignored: backups never carry addresses
        b.delivery.sentGiftIds = ['nope'];
        b.settings.turnTimerMs = 7;

        const r = parseBackup(b, { importerId: 'me', importerName: 'Ann' });
        const json = JSON.stringify(r);
        expect(json).not.toContain('secret-token');
        expect(json).not.toContain('isBot');
        expect(r.state.players.map(([, p]) => p.name)).toEqual(['Ann', 'Bob', 'Cat']);
        const s = r.state.gifts.find(x => x.description.startsWith('Wool'))!;
        expect(s.description).toBe('Wool socks ' + 'x'.repeat(109));
        expect(s.link).toBeUndefined();
        expect(s.photo).toBeUndefined(); // a photo never comes without its link
        expect(s.icon).toBeUndefined();
        expect(s.wrap!.size).not.toBe('galactic');
        expect(s.stealsLeft).toBe(2); // capped at the game's steal limit
        expect(r.state.events).toHaveLength(250);
        expect(r.state.events.some(e => (e.type as string) === 'HACKED')).toBe(false);
        expect(r.state.tally).toEqual({ sold: {}, steals: {}, robbed: {} });
        expect(json).not.toContain('Secret St');
        expect(r.sentGiftIds).toEqual([]);
        expect(r.turnTimerMs).toBe(0);
    });
});

describe('backups (in a live game)', () => {
    it('lets only the host or a chosen co-host download one, and it holds no seat secrets', async () => {
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('backup-export'));
        const ann = await open(stub, { name: 'Ann', intent: 'create' });
        const bob = await open(stub, { name: 'Bob' });
        const cat = await open(stub, { name: 'Cat' });
        send(ann, { type: 'ADD_GIFT', description: 'Lava lamp', product: LAMP, wrap: { size: 'big', shape: 'tube', weight: 'heavy', sound: 'slosh' } });
        await until(() => latest(bob.msgs)?.players?.length === 3);

        send(bob, { type: 'EXPORT_BACKUP' });
        await until(() => lastError(bob));
        expect(lastError(bob)).toMatch(/Only the host, or a co-host that the host chose/);
        expect(bob.msgs.some(m => m.type === 'BACKUP')).toBe(false);

        // A stand-in host (promoted because the host was away) doesn't get it either.
        await runInDurableObject(stub, async (instance: GameState) => { instance.game.promoteStandInHost(cat.id); });
        send(cat, { type: 'EXPORT_BACKUP' });
        await until(() => lastError(cat));
        expect(lastError(cat)).toMatch(/Only the host, or a co-host that the host chose/);

        send(ann, { type: 'SET_CO_ADMIN', targetPlayerId: bob.id, enabled: true });
        await until(() => latest(bob.msgs)?.coAdminIds?.includes(bob.id));
        for (const p of [ann, bob]) {
            send(p, { type: 'EXPORT_BACKUP' });
            await until(() => p.msgs.some(m => m.type === 'BACKUP'));
            const backup = p.msgs.find(m => m.type === 'BACKUP').backup as GameBackup;
            const json = JSON.stringify(backup);
            expect(json).not.toContain('Elm St'); // Bob's address stays out
            expect(backup.delivery).toEqual({ sentGiftIds: [] });
            expect(backup.game.gifts[0]).toMatchObject({ description: 'Lava lamp', ...LAMP, wrap: { sound: 'slosh' } });
            for (const token of [tokenOf(ann), tokenOf(bob), tokenOf(cat)]) expect(json).not.toContain(token);
            expect(backup.game.coHostIds).toEqual([bob.id]); // the stand-in isn't kept
        }
        expect(cat.msgs.some(m => m.type === 'BACKUP')).toBe(false);
        // A co-host can't restore over the game: the restorer becomes its host.
        const backup = bob.msgs.find(m => m.type === 'BACKUP').backup;
        send(bob, { type: 'IMPORT_BACKUP', confirm: true, backup });
        await until(() => lastError(bob)?.includes('Only the host can restore'));
        expect(lastError(bob)).toMatch(/Co-hosts can restore it into a new game/);
        for (const p of [ann, bob, cat]) p.ws.close();
    });

    it('restores over the current game: everyone else is signed out, old links stop working, each seat is claimed once by name', async () => {
        const backup = JSON.parse(JSON.stringify(buildBackup(midGame()))) as GameBackup;
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('backup-restore-here'));
        const host = await open(stub, { name: 'Host', intent: 'create' });
        const guest = await open(stub, { name: 'Guest' });
        const guestToken = tokenOf(guest);

        // A guest can't send a big message at all, let alone a restore.
        send(guest, { type: 'IMPORT_BACKUP', confirm: true, backup, padding: 'x'.repeat(5000) });
        await until(() => lastError(guest));
        expect(lastError(guest)).toMatch(/Message rejected/);
        await wait(1100); // errors are sent at most once a second
        send(guest, { type: 'IMPORT_BACKUP', confirm: true, backup });
        await until(() => guest.msgs.filter(m => m.type === 'ERROR').length > 1);
        expect(lastError(guest)).toMatch(/Only the host/);
        // The host has to confirm.
        send(host, { type: 'IMPORT_BACKUP', backup });
        await until(() => lastError(host));
        expect(lastError(host)).toMatch(/Confirm it/);
        send(host, { type: 'IMPORT_BACKUP', confirm: true, backup: { ...backup, version: 3 } });
        await until(() => lastError(host)?.includes('newer version'));

        send(host, { type: 'IMPORT_BACKUP', confirm: true, backup });
        await until(() => latest(host.msgs)?.status === 'PLAYING' && guest.closes.length > 0);
        expect(guest.closes).toEqual([CloseCode.RESTORED]);
        const s = latest(host.msgs);
        const me = s.players.find((p: any) => p.id === host.id);
        expect(me).toMatchObject({ name: 'Ann', isAdmin: true }); // the host took the backup host's seat
        expect(host.msgs.filter(m => m.type === 'JOINED').at(-1)).toMatchObject({ playerId: host.id, name: 'Ann' });
        expect(s.players.map((p: any) => p.name).sort()).toEqual(['Ann', 'Bob', 'Cat']);
        expect(s.coAdminIds).toEqual([]);
        expect(s.details).toEqual({ budget: '$25', notes: 'Bring it to the party.', topic: 'Call: https://meet.example.com/party' });
        expect(s.stealsPerGift).toBe(2);
        expect(s.giversOnOpen).toBe(false);
        expect(s.roomStyle).toBe('classic');
        expect(s.turnTimer.limitMs).toBe(120_000);
        expect(s.turnTimer.current?.pausedRemaining).toBe(120_000); // nobody else is back yet
        expect(s.events.at(-1).message).toMatch(/^Ann restored the game from a backup/);
        expect(s.gifts.find((x: any) => x.description === 'Lava lamp')).toMatchObject(LAMP);

        // The guest's old personal link means nothing now.
        const old = await open(stub, { playerToken: guestToken });
        expect(old.msgs.find(m => m.type === 'ERROR')?.code).toBe('LINK_INVALID');
        // Bob takes his seat back by typing his name, once; nobody can take it again that way.
        const bob = await open(stub, { name: 'bob' });
        expect(bob.id).toBeTruthy();
        const bobState = latest(bob.msgs) ?? (await until(() => latest(bob.msgs)), latest(bob.msgs));
        expect(bobState.gifts.find((x: any) => x.submittedById === bob.id)?.description).toBe('Wool socks');
        bob.ws.close();
        await wait(50);
        const impostor = await open(stub, { name: 'Bob' });
        expect(impostor.msgs.find(m => m.type === 'ERROR')?.code).toBe('NAME_PLAYING');
        // Cat can be given a fresh personal link.
        const cat = s.players.find((p: any) => p.name === 'Cat');
        send(host, { type: 'SEAT_LINK', targetPlayerId: cat.id });
        await until(() => host.msgs.some(m => m.type === 'SEAT_LINK'));
        const catLink = await open(stub, { playerToken: host.msgs.find(m => m.type === 'SEAT_LINK').token });
        expect(catLink.id).toBe(cat.id);

        await runInDurableObject(stub, async (instance: GameState) => {
            const stored = (await (instance as any).ctx.storage.get('game_state')) as any;
            expect(stored.playerTokens.map(([id]: [string]) => id).sort()).toEqual([host.id, bob.id, cat.id].sort());
            expect(stored.playerTokens.some(([, t]: [string, string]) => t === guestToken)).toBe(false);
            expect(instance.undo).toBeNull();
        });
        for (const p of [host, catLink, impostor, old]) p.ws.close();
    });

    it('restores the biggest game there can be, and refuses anything bigger than the limit', async () => {
        // 60 players, each with the longest name, gift, shop link and photo; 250 long log lines.
        const g = new GameLogic();
        for (let i = 0; i < 60; i++) {
            const id = `p${i}`;
            g.addPlayer(id, `Player ${i} `.padEnd(24, 'n'));
            g.addGift(`Gift ${i} `.padEnd(120, 'g'), id, '🎁', { size: 'huge', shape: 'lumpy', weight: 'heavy', sound: 'slosh' }, {
                link: `https://shop.example.com/p/${i}/`.padEnd(600, 'l'),
                photo: `https://cdn.example.com/${i}/`.padEnd(1000, 'f'),
            });
        }
        for (let i = 0; i < 250; i++) g.recordEvent('GIFT_UPDATED', `Event ${i} "quoted" `.padEnd(300, 'e'), 'p1');
        const backup = buildBackup({ game: g, details: { budget: '$'.padEnd(40, '9'), notes: 'n'.repeat(280), topic: 't'.repeat(200) }, turnTimerMs: 0, giversOnOpen: true, sentGiftIds: new Set() });
        const text = JSON.stringify(backup, null, 2); // as the browser saves it
        expect(text.length).toBeGreaterThan(150_000);
        expect(checkBackupFile(text)).toMatchObject({ ok: true, summary: { players: 60, gifts: 60 } });

        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('backup-biggest'));
        const host = await open(stub, { name: 'Player 7 '.padEnd(24, 'n'), intent: 'create' });
        send(host, { type: 'IMPORT_BACKUP', confirm: true, backup: JSON.parse(text) });
        await until(() => latest(host.msgs)?.players?.length === 60, 5000);
        const s = latest(host.msgs);
        expect(s.gifts).toHaveLength(60);
        expect(s.players.find((p: any) => p.id === host.id).name).toBe('Player 7 '.padEnd(24, 'n')); // took the seat with their name
        expect(s.events).toHaveLength(250);

        // Past the limit, even a host's message is turned away before it's read.
        send(host, { type: 'IMPORT_BACKUP', confirm: true, backup, padding: 'x'.repeat(MAX_BACKUP_BYTES + 2048) });
        await until(() => lastError(host));
        expect(lastError(host)).toMatch(/Message rejected/);
        host.ws.close();
    });

    it('restores into a brand-new game, and refuses in a practice game', async () => {
        const src = midGame();
        for (let i = 0; i < 20 && src.game.status !== 'ENDED'; i++) src.game.playForActivePlayer();
        const backup = JSON.parse(JSON.stringify(buildBackup(src)));
        const stub = env.GAME_STATE.get(env.GAME_STATE.idFromName('backup-new-game'));
        const cat = await open(stub, { name: 'Cat', intent: 'create' });
        send(cat, { type: 'IMPORT_BACKUP', confirm: true, backup });
        await until(() => latest(cat.msgs)?.status === 'ENDED');
        const s = latest(cat.msgs);
        expect(s.players.find((p: any) => p.id === cat.id)).toMatchObject({ name: 'Cat', isAdmin: true });
        expect(s.endStats).toBeTruthy();
        expect(s.delivery.receive).toMatchObject({ told: false, heard: false });
        await runInDurableObject(stub, async (instance: GameState) => {
            // Kept like any real game that has ended.
            expect((instance as any).expiresAt - Date.now()).toBeGreaterThan(29 * 24 * 3600_000);
        });
        cat.ws.close();

        const demo = env.GAME_STATE.get(env.GAME_STATE.idFromName('backup-demo'));
        const d = await open(demo, { name: 'Dee', intent: 'create' });
        send(d, { type: 'START_DEMO' });
        await until(() => latest(d.msgs)?.demoMode);
        send(d, { type: 'EXPORT_BACKUP' });
        await until(() => lastError(d));
        expect(lastError(d)).toMatch(/practice game/);
        d.ws.close();
    });
});
