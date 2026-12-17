/**
 * Game backups (see shared/backup.ts): building one from the live game, and reading one back.
 *
 * Reading treats the file as untrusted input. Every field is rebuilt from a whitelist through the
 * same cleaners the live game uses, sizes are capped, every player, gift and log line gets a fresh
 * ID (so nothing in the file can name a seat or a secret that exists anywhere), and a file whose
 * parts contradict each other is refused rather than repaired: a real backup always passes.
 */
import { sanitizeReversePass } from "./gameLogic";
import { isRoomStyle, type RoomStyle, type ReversePass } from "../shared/protocol";
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_BACKUP_PLAYERS, backupVersionError, type BackupGift, type GameBackup } from "../shared/backup";
import { GAME_EVENT_TYPES, LEGACY_STEALS_PER_GIFT, TURN_TIMER_OPTIONS_MS, sanitizeStealsPerGift, type GameEventType, type GameStatus } from "../shared/protocol";
import { sanitizeLook, type PlayerLook } from "../shared/look";
import { sanitizeBudget, sanitizeEventMessage, sanitizeGiftDescription, sanitizeNotes, sanitizePlayerName, sanitizeTopic } from "../shared/text";
import { sanitizeGiftIcon } from "../shared/giftIcons";
import { guessWrap, sanitizeWrap } from "../shared/wrap";
import { sanitizeProduct, type GameLogic } from "./gameLogic";
import type { GameDetails } from "../shared/protocol";

const MAX_EVENTS = 250;
const MAX_ID_LEN = 100;
const MAX_TALLY = 10_000;

/** Everything a backup is made from. */
export type BackupSource = {
    game: GameLogic;
    details: GameDetails;
    turnTimerMs: number;
    giversOnOpen: boolean;
    roomStyle?: RoomStyle;
    sentGiftIds: Set<string>;
};

/**
 * The whole game as a backup. Built field by field, so nothing new added to the game (a secret, say)
 * ends up in the file without someone choosing to put it there. Stand-in hosts aren't kept (the
 * host never chose them).
 */
export function buildBackup(src: BackupSource, now = Date.now()): GameBackup {
    const g = src.game;
    const gifts: BackupGift[] = g.gifts.map(x => ({
        id: x.id,
        description: x.description,
        ...(x.icon ? { icon: x.icon } : {}),
        ...(x.wrap ? {
            wrap: {
                size: x.wrap.size, shape: x.wrap.shape, weight: x.wrap.weight!, ...(x.wrap.sound ? { sound: x.wrap.sound } : {}),
                // What's inside (secret like the weight: a backup holds the gifts still wrapped).
                ...(x.wrap.inside ? { inside: { size: x.wrap.inside.size, shape: x.wrap.inside.shape } } : {}),
                ...(x.wrap.nested ? { nested: true as const } : {}),
            },
        } : {}),
        ...(x.link ? { link: x.link } : {}),
        ...(x.photo ? { photo: x.photo } : {}),
        submittedById: x.submittedById,
        ownerId: x.ownerId,
        isUnwrapped: x.isUnwrapped,
        stealsLeft: x.stealsLeft,
    }));
    return {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        exportedAt: now,
        game: {
            status: g.status,
            players: [...g.players.values()].map(p => ({ id: p.id, name: p.name, ...(p.look ? { look: { ...p.look } } : {}) })),
            hostId: g.adminId ?? "",
            coHostIds: [...g.coAdminIds].filter(id => !g.standInIds.has(id)),
            gifts,
            turnOrder: [...g.turnOrder],
            currentPlayerIndex: g.currentPlayerIndex,
            activePlayerId: g.activePlayerId,
            firstMoverId: g.firstMoverId,
            lastSteal: g.lastSteal ? { giftId: g.lastSteal.giftId, victimId: g.lastSteal.victimId } : null,
            tally: { steals: { ...g.tally.steals }, robbed: { ...g.tally.robbed }, sold: { ...g.tally.sold } },
            startedAt: g.startedAt,
            hostPlays: g.hostPlays,
            stealsPerGift: g.stealsPerGift,
            ...(g.boomerang ? { boomerang: true } : {}),
            ...(g.noOwnGift ? { noOwnGift: true } : {}),
            ...(g.reversePass ? { reversePass: structuredClone(g.reversePass) } : {}),
            events: g.events.map(e => ({ timestamp: e.timestamp, type: e.type, actorId: e.actorId, message: e.message })),
        },
        settings: { roomStyle: src.roomStyle, turnTimerMs: src.turnTimerMs, giversOnOpen: src.giversOnOpen, budget: src.details.budget, notes: src.details.notes, topic: src.details.topic },
        delivery: { sentGiftIds: [...src.sentGiftIds].filter(id => g.gifts.some(x => x.id === id)) },
    };
}

/** A backup, read and cleaned, ready for GameLogic.fromState and the server's own fields. */
export type RestoredBackup = {
    roomStyle: RoomStyle;
    /** In GameLogic.toState()'s shape. */
    state: {
        players: [string, { id: string; name: string; look?: PlayerLook }][];
        gifts: BackupGift[];
        events: { id: string; timestamp: number; type: GameEventType; actorId: string | null; message: string }[];
        status: GameStatus;
        turnOrder: string[];
        currentPlayerIndex: number;
        activePlayerId: string | null;
        adminId: string;
        coAdminIds: string[];
        standInIds: string[];
        lastSteal: { giftId: string; victimId: string } | null;
        firstMoverId: string | null;
        tally: { steals: Record<string, number>; robbed: Record<string, number>; sold: Record<string, number> };
        startedAt: number | null;
        hostPlays: boolean;
        stealsPerGift: number;
        boomerang?: boolean;
        noOwnGift?: boolean;
        reversePass?: ReversePass | null;
    };
    details: GameDetails;
    turnTimerMs: number;
    giversOnOpen: boolean;
    sentGiftIds: string[];
    /** The seat the importer took (their own player ID), and its name. */
    importerSeatName: string;
    /** Every other seat's new ID: free for its player to claim by name or a new personal link. */
    otherSeatIds: string[];
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= MAX_ID_LEN;
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e15;
const bad = (why: string) => new Error(`This backup can't be restored: ${why}`);

/**
 * Reads an untrusted backup. The importer takes the seat with their name if there is one, else the
 * host's seat (always the host's, when the host only ran the game: that seat has no gift or turn), keeping their own player ID (so their connection carries on) and becoming the host.
 * Throws an Error with a message for people when the file can't be used.
 */
export function parseBackup(raw: unknown, opts: { importerId: string; importerName: string; newId?: () => string }): RestoredBackup {
    const versionError = backupVersionError(raw);
    if (versionError) throw new Error(versionError);
    const file = raw as Record<string, unknown>;
    const newId = opts.newId ?? (() => crypto.randomUUID());
    const game = file.game;
    if (!isObj(game)) throw bad("the game is missing.");

    const status = game.status;
    if (status !== "LOBBY" && status !== "PLAYING" && status !== "FINAL_STEAL" && status !== "ENDED") throw bad("the game's status is unknown.");
    const inPlay = status === "PLAYING" || status === "FINAL_STEAL";

    // Players: fresh IDs, cleaned names, no two the same (a name is how a player gets their seat back).
    if (!Array.isArray(game.players) || game.players.length === 0) throw bad("it has no players.");
    if (game.players.length > MAX_BACKUP_PLAYERS) throw bad(`it has more than ${MAX_BACKUP_PLAYERS} players.`);
    const playerIds = new Map<string, string>();
    const players: { oldId: string; name: string; look: PlayerLook | null }[] = [];
    const names = new Set<string>();
    for (const p of game.players) {
        if (!isObj(p) || !isId(p.id)) throw bad("a player is missing an ID.");
        if (playerIds.has(p.id)) throw bad("two players share an ID.");
        const name = sanitizePlayerName(p.name);
        if (!name) throw bad("a player has no name.");
        if (names.has(name.toLowerCase())) throw bad(`two players are named ${name}.`);
        names.add(name.toLowerCase());
        playerIds.set(p.id, "");
        // Their figure's look, if they picked one (an older backup has none).
        players.push({ oldId: p.id, name, look: sanitizeLook(p.look) });
    }
    if (!isId(game.hostId) || !playerIds.has(game.hostId)) throw bad("its host isn't one of its players.");
    const hostPlays = game.hostPlays !== false;
    const stealsPerGift = sanitizeStealsPerGift(game.stealsPerGift) ?? LEGACY_STEALS_PER_GIFT;
    const importerName = sanitizePlayerName(opts.importerName).toLowerCase();
    const hostSeat = players.find(p => p.oldId === game.hostId)!;
    const mine = (hostPlays ? players.find(p => p.name.toLowerCase() === importerName) : undefined) ?? hostSeat;
    for (const p of players) playerIds.set(p.oldId, p === mine ? opts.importerId : newId());
    const pid = (v: unknown): string | null => (isId(v) ? playerIds.get(v) ?? null : null);

    // Gifts: cleaned like a new gift, one per giver, and held only once opened.
    if (!Array.isArray(game.gifts)) throw bad("the gifts are missing.");
    if (game.gifts.length > MAX_BACKUP_PLAYERS) throw bad(`it has more than ${MAX_BACKUP_PLAYERS} gifts.`);
    const giftIds = new Map<string, string>();
    const givers = new Set<string>();
    const holders = new Set<string>();
    const gifts: BackupGift[] = [];
    for (const x of game.gifts) {
        if (!isObj(x) || !isId(x.id)) throw bad("a gift is missing an ID.");
        if (giftIds.has(x.id)) throw bad("two gifts share an ID.");
        const description = sanitizeGiftDescription(x.description);
        if (!description) throw bad("a gift has no description.");
        if (x.submittedById != null && !pid(x.submittedById)) throw bad(`the gift "${description}" was brought by someone who isn't a player.`);
        if (x.ownerId != null && !pid(x.ownerId)) throw bad(`the gift "${description}" is held by someone who isn't a player.`);
        const submittedById = pid(x.submittedById);
        const ownerId = pid(x.ownerId);
        const isUnwrapped = x.isUnwrapped === true;
        if (submittedById) {
            if (givers.has(submittedById)) throw bad("a player brought two gifts.");
            givers.add(submittedById);
        }
        if (ownerId) {
            if (!isUnwrapped) throw bad(`the gift "${description}" is held by a player but still wrapped.`);
            if (holders.has(ownerId)) throw bad("a player holds two gifts.");
            holders.add(ownerId);
        }
        if (status === "LOBBY" && (ownerId || isUnwrapped)) throw bad("the game hasn't started, but a gift is open.");
        if (!hostPlays && (submittedById === pid(game.hostId) || ownerId === pid(game.hostId))) throw bad("the host only ran the game, but has a gift.");
        const stealsLeft = Number.isInteger(x.stealsLeft) ? Math.max(0, Math.min(stealsPerGift, x.stealsLeft as number)) : stealsPerGift;
        const id = newId();
        giftIds.set(x.id, id);
        const icon = sanitizeGiftIcon(x.icon);
        const product = sanitizeProduct({ link: x.link, photo: x.photo });
        gifts.push({
            id,
            description,
            ...(icon ? { icon } : {}),
            wrap: sanitizeWrap(x.wrap) ?? guessWrap(description).wrap,
            ...(product.link ? { link: product.link } : {}),
            ...(product.photo ? { photo: product.photo } : {}),
            submittedById,
            ownerId,
            isUnwrapped,
            stealsLeft,
        });
    }
    const gid = (v: unknown): string | null => (isId(v) ? giftIds.get(v) ?? null : null);

    // Turns.
    const turnOrder: string[] = [];
    for (const id of Array.isArray(game.turnOrder) ? game.turnOrder : []) {
        const mapped = pid(id);
        if (mapped && !turnOrder.includes(mapped)) turnOrder.push(mapped);
    }
    const activePlayerId = pid(game.activePlayerId);
    if (inPlay) {
        if (!activePlayerId) throw bad("the game is being played, but it isn't anyone's turn.");
        if (turnOrder.length === 0) throw bad("the game is being played, but has no turn order.");
    } else if (activePlayerId) {
        throw bad(`the game is ${status === "LOBBY" ? "in the lobby" : "over"}, but it's someone's turn.`);
    }
    const currentPlayerIndex = Number.isInteger(game.currentPlayerIndex)
        ? Math.max(0, Math.min(turnOrder.length, game.currentPlayerIndex as number))
        : 0;
    const lastStealRaw = isObj(game.lastSteal) ? game.lastSteal : null;
    const lastSteal = lastStealRaw && gid(lastStealRaw.giftId) && pid(lastStealRaw.victimId)
        ? { giftId: gid(lastStealRaw.giftId)!, victimId: pid(lastStealRaw.victimId)! }
        : null;
    const counts = (v: unknown): Record<string, number> => {
        const out: Record<string, number> = {};
        if (!isObj(v)) return out;
        for (const [id, n] of Object.entries(v)) {
            const mapped = pid(id);
            if (mapped && Number.isInteger(n) && (n as number) > 0) out[mapped] = Math.min(MAX_TALLY, n as number);
        }
        return out;
    };
    const tally = isObj(game.tally) ? { steals: counts(game.tally.steals), robbed: counts(game.tally.robbed), sold: counts(game.tally.sold) } : { steals: {}, robbed: {}, sold: {} };

    // The activity log: known kinds only, cleaned, the newest 250.
    const known = new Set<string>(GAME_EVENT_TYPES);
    const events: RestoredBackup["state"]["events"] = [];
    for (const e of (Array.isArray(game.events) ? game.events : []).slice(-MAX_EVENTS)) {
        if (!isObj(e) || typeof e.type !== "string" || !known.has(e.type) || !isTime(e.timestamp)) continue;
        const message = sanitizeEventMessage(e.message);
        if (!message) continue;
        events.push({ id: newId(), timestamp: e.timestamp, type: e.type as GameEventType, actorId: pid(e.actorId), message });
    }

    // Boomerang mode's way back, in the new IDs (a player or gift that isn't in the backup is dropped).
    const reversePassRaw = isObj(game.reversePass) ? game.reversePass : null;
    const reversePass = reversePassRaw && status !== "LOBBY" && status !== "PLAYING" ? sanitizeReversePass({
        order: Array.isArray(reversePassRaw.order) ? reversePassRaw.order.map(pid) : [],
        index: reversePassRaw.index,
        answering: reversePassRaw.answering,
        answered: Array.isArray(reversePassRaw.answered) ? reversePassRaw.answered.map(pid) : [],
        chain: Array.isArray(reversePassRaw.chain) ? reversePassRaw.chain.map(pid) : [],
    }, () => true) : null;

    const settings = isObj(file.settings) ? file.settings : {};
    const delivery = isObj(file.delivery) ? file.delivery : {};
    const sentGiftIds = [...new Set((Array.isArray(delivery.sentGiftIds) ? delivery.sentGiftIds : []).map(gid).filter((id): id is string => !!id))];

    const adminId = opts.importerId;
    return {
        state: {
            players: players.map(p => [playerIds.get(p.oldId)!, { id: playerIds.get(p.oldId)!, name: p.name, ...(p.look ? { look: p.look } : {}) }]),
            gifts,
            events,
            status,
            turnOrder,
            currentPlayerIndex,
            activePlayerId,
            adminId,
            // Co-hosts aren't kept: every other seat can be claimed by typing its name, and a co-host
            // sees personal links and backups. The host makes co-hosts again once people are back.
            coAdminIds: [],
            standInIds: [],
            lastSteal,
            firstMoverId: pid(game.firstMoverId),
            tally,
            startedAt: isTime(game.startedAt) ? game.startedAt : null,
            hostPlays,
            stealsPerGift,
            ...(game.boomerang === true ? { boomerang: true } : {}),
            ...(game.noOwnGift === true ? { noOwnGift: true } : {}),
            ...(reversePass ? { reversePass } : {}),
        },
        details: { budget: sanitizeBudget(settings.budget), notes: sanitizeNotes(settings.notes), topic: sanitizeTopic(settings.topic) },
        turnTimerMs: (TURN_TIMER_OPTIONS_MS as readonly number[]).includes(settings.turnTimerMs as number) ? settings.turnTimerMs as number : 0,
        roomStyle: isRoomStyle(settings.roomStyle) ? settings.roomStyle : "classic",
        giversOnOpen: settings.giversOnOpen !== false,
        sentGiftIds,
        importerSeatName: mine.name,
        otherSeatIds: players.filter(p => p !== mine).map(p => playerIds.get(p.oldId)!),
    };
}
