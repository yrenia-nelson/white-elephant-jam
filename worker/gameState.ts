import { CloseCode, GameError } from "../shared/errors";
import { DurableObject } from "cloudflare:workers";
import { isPitch, PING_BURST, PING_PER_SECOND, type PitchId, isReaction, REACTION_BURST, REACTION_PER_SECOND, STEAL_AFTER_YANK_MS, TUG_EXTRA_MAX_MS, TUG_KEEP_MS, type TugShare, POINT_BURST, POINT_PER_SECOND, REVEAL_AFTER_RIP_MS, REVEAL_AFTER_LID_MS, RIP_BURST, RIP_EXTRA_MAX_MS, RIP_KEEP_MS, RIP_PER_SECOND, type RipShare, takeToken, type TokenBucket, ANYONE_CAN_NUDGE_MS, AUTO_PLAY_DELAY_MS, demoBotCount, hoverShared, HOVER_BATCH_MS, STEAL_MOMENT_MS, UNWRAP_REVEAL_MS, MAX_POSES_PER_MESSAGE, STAND_IN_HOST_AFTER_MS, VOTE_MS, type GiftPose, BOOMERANG_MOMENT_MS, REVERSE_PASS_TIMER_SHARE } from "../shared/protocol";
import type { GameEvent, GameEventType, GameState as PublicGameState, ServerMessage } from "../shared/protocol";
import { GameLogic, GameStatus, sanitizePlayerName } from "./gameLogic";
import { suggestIconsWithAi, suggestWrapWithAi } from "./iconSuggest";
import { takeAiBudget } from "./aiBudget";
import { extractProduct } from "./linkExtract";
import { shakeLine, type Wrap } from "../shared/wrap";
import { aiIconKey } from "../shared/aiIcon";
import { fetchLinkPreview, type LinkPreview } from "./linkPreview";
import { readLinkCache, writeLinkCache } from "./linkCache";
import { sanitizeProductLink } from "../shared/product";
import { MIN_CLIENT_PROTOCOL } from "../shared/version";
import { hashString, seededRandom } from "../shared/stealFlair";
import { botThoughtLine, planBotPing, planBotTurn, type BotDecision } from "./demoBot";
import { sanitizeBudget, sanitizeGiftDescription, sanitizeNotes, sanitizeTopic } from "../shared/text";
import type { DetailsField, DetailsEditor, GameDetails } from "../shared/protocol";
import { DEFAULT_ROOM, isRoomStyle, type RoomStyle, DETAILS_EDITING_TTL_MS, DETAILS_FIELDS, TURN_TIMER_EXTEND_MS, TURN_TIMER_OPTIONS_MS, type TurnTimerState } from "../shared/protocol";
import { MAX_BACKUP_BYTES } from "../shared/backup";
import { buildBackup, parseBackup, type RestoredBackup } from "./backup";

// Durable Object storage is persistent and has no built-in TTL. We implement an
// explicit expiry so completed/abandoned games don't accumulate forever.
// Hosts often set a room up days or weeks before the party, so a real room lasts four weeks
// without activity. A demo is throwaway, so it keeps a short window.
// The lobby tells players 3 weeks (src/components/Lobby.tsx), so nobody cuts it close.
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_GAME_IDLE_TTL_MS = 28 * DAY_MS;
const DEMO_GAME_IDLE_TTL_MS = DAY_MS;
const ENDED_GAME_TTL_MS = 2 * 60 * 60 * 1000;
/**
 * A real game that has ended stays this long after its last activity: the gifts still have to be
 * bought and sent, and players come back to see where theirs goes. Delivery details go with it.
 */
const ENDED_REAL_GAME_TTL_MS = 30 * DAY_MS;

// Keep sessions recoverable through typical mobile/background timer throttling.
// Short values cause false "already connected" conflicts during normal idle banter.
const STALE_SESSION_MS = 7 * 60 * 1000;
// Clients ping every 10s (answered by the runtime). No sign of life for this long and a player shows
// as offline, well before the network gives up on the connection (which can take minutes on phones).
const QUIET_SESSION_MS = 30_000;
// While a game is being played, how often the alarm checks for players who've gone quiet.
const PRESENCE_CHECK_MS = 20_000;
/** One "let them know" after the game: `from` told `to` about this gift. */
const letKnowKey = (giftId: string, from: string, to: string) => `${giftId}:${from}:${to}`;
// A beat after the last move (its unwrap reveal plays for ~3.4 s), then the bot thinks out loud.
const DEMO_STEP_DELAY_MS = 2200;
/** In a guest demo's lobby: how often the server checks for your gift. */
const DEMO_LOBBY_STEP_MS = 2500;
/** A guest demo's countdown, from your gift going in to the bot host starting the game. */
const DEMO_COUNTDOWN_MS = 10_000;
/** A host demo: the first bot walks in after this, and the rest one every so often. */
const HOSTING_DEMO_FIRST_ARRIVAL_MS = 2500;
/** After a host demo's host chooses to just host, the bot taking their seat walks in. */
const HOSTING_DEMO_EXTRA_ARRIVAL_MS = 1500;
const HOSTING_DEMO_ARRIVAL_GAP_MS = 4500;
/** A big host demo's bots come in quicker, so the last one is in about this long after the first. */
const HOSTING_DEMO_ARRIVALS_SPAN_MS = 27_000;
/** Bots walking in closer together than this come in quietly (a crowd doesn't all say hello). */
const DEMO_ARRIVAL_LINE_GAP_MS = 1500;
/** Smack talk in a host demo's lobby comes at most this often. */
const HOSTING_DEMO_TALK_GAP_MS = 3500;
/** How far apart a host demo's bots walk in: the usual gap, closer for a big table. */
export const hostingArrivalGapMs = (bots: number) => Math.min(HOSTING_DEMO_ARRIVAL_GAP_MS, Math.round(HOSTING_DEMO_ARRIVALS_SPAN_MS / Math.max(1, bots - 1)));
/** A real game's lobby: once everyone is ready, how long before the game starts (anyone un-readying stops it). */
export const LOBBY_COUNTDOWN_MS = 5_000;
/** What a bot says as it walks into a guest demo's lobby. */
export const ARRIVAL_LINES = [
    "Sorry I'm late! Did I miss the stealing?",
    "I'm here! Hide your gifts.",
    "Traffic was awful. Who's ready to lose?",
    "Made it! Somebody's going home sad.",
    "Save me a seat by the good gifts.",
    "I brought nothing but nerve.",
    "Finally! Who's already scheming?",
    "Late, but I came to steal.",
];
/** A claim on someone else's gift. The title is already cut short for a bubble. */
export const lobbyGiftLines = (gift: string) => [
    `Whoever brought "${gift}": that one's MINE.`,
    `I'm stealing "${gift}". Just so you know.`,
    `Calling dibs on "${gift}".`,
    `"${gift}" is spoken for.`,
];
/** A jab at another player waiting in the lobby. */
export const lobbyRivalLines = (name: string) => [
    `${name}, I hope you like coal.`,
    `Watch your back, ${name}.`,
    `${name} looks like a gift thief to me.`,
    `I'm watching you, ${name}.`,
    `${name}, sleep with one eye open.`,
    `Nice smile, ${name}. Suspicious.`,
];
/** Smack talk that isn't about one gift or one person. */
export const LOBBY_ASIDES = [
    "Nobody touch the big one.",
    "I came here to steal, and I'm all out of patience.",
    "Remember: it's not stealing, it's strategy.",
    "The lumpy one is mine. Probably.",
    "May the best thief win.",
    "I can hear the gasps already.",
];
/** Every lobby line this bot might say. Gift title and rival name may be missing. */
export function lobbySmackLines(gift: string | null, rival: string | null): string[] {
    return [
        ...(gift ? lobbyGiftLines(gift) : []),
        ...(rival ? lobbyRivalLines(rival) : []),
        ...LOBBY_ASIDES,
    ];
}
/** `extra`: the bot who takes the seat of a host demo's host who is just hosting. */
type DemoBeat = { at: number; kind: "arrive"; profile: { name: string } & DemoGift; quiet?: true; extra?: true } | { at: number; kind: "talk" | "call" };
/**
 * Bots walking in, the i-th at `at(i)`. One coming in hard on the heels of the last one who spoke
 * comes in quietly, so a crowd arriving isn't a wall of speech bubbles.
 */
function arrivalBeats(profiles: Array<{ name: string } & DemoGift>, at: (i: number) => number): DemoBeat[] {
    let lastSaid = -Infinity;
    return profiles.map((profile, i) => {
        const t = at(i);
        if (t - lastSaid < DEMO_ARRIVAL_LINE_GAP_MS) return { at: t, kind: "arrive", profile, quiet: true };
        lastSaid = t;
        return { at: t, kind: "arrive", profile };
    });
}
/** A gift's description, cut short enough for a speech bubble. */
const shortGift = (d: string) => d.length > 28 ? `${d.slice(0, 26).trimEnd()}…` : d;
/** Between a bot's thoughts, and from its last thought to its move. */
/** Long enough to read the bot's speech bubble. */
const DEMO_THOUGHT_MS: [number, number] = [2200, 3200];
/** How often a bot looking at a wrapped gift (not the one it opens) picks it up and shakes it. */
const BOT_SHAKE_CHANCE = 0.85;
/** A shake's extra time, on top of the thought's (screens fit the reach and the shake in it). */
const BOT_SHAKE_MS = 1000;
const MIN_ALARM_DELAY_MS = 1000;
// Per-socket action rate limit (token bucket) and max message size.
const RATE_LIMIT_BURST = 20;
const RATE_LIMIT_PER_SECOND = 5;
const MAX_MESSAGE_BYTES = 4096;
// Live presence (cursors, taps, picking gifts up) has its own, roomier budget: it's relayed to the other
// players and never stored, so it can't crowd out real moves.
const PRESENCE_BURST = 45;
/** A player away for less than this comes back without a "rejoined" line in the log. */
const REJOIN_LOG_AFTER_MS = 2 * 60_000;
const PRESENCE_PER_SECOND = 30; // a pointer and the gifts it moves, ~12 a second each
const PRESENCE_KINDS = new Set(["move", "tap", "grab", "hold", "drop", "leave", "poses", "point", "rip", "tug", "emote", "ping"]);
// Picking gifts up and moving them is for the player whose turn it is; everyone else only looks.
const HANDLING_KINDS = new Set(["grab", "hold", "drop", "poses"]);
// After a turn ends, the gift that player was holding (or knocked) can still land and be reported.
const TURN_END_LANDING_MS = 5_000;
// Keeps the persisted game comfortably inside Durable Object storage limits.
const MAX_PLAYERS = 60;
/** How many old names a seat remembers (see seatFormerNames). */
const MAX_FORMER_NAMES = 5;
// Ordinary, gender-neutral first names so a demo feels like a real group.
// Each brings a real gift from Amazon (its link and photo), with the wrapping a real giver would
// pick for it, so the demo looks like a real pile. The photos are Amazon's own; the first 12 were
// checked 2026-11-30, the 12 for big tables 2026-12-07.
type DemoGift = { gift: string; icon: string; wrap: Wrap; link?: string; photo?: string };
const w = (size: Wrap["size"], shape: Wrap["shape"], weight: Wrap["weight"], sound: NonNullable<Wrap["sound"]>): Wrap => ({ size, shape, weight, sound });
const amazon = (asin: string) => `https://www.amazon.com/dp/${asin}`;
const photo = (id: string) => `https://m.media-amazon.com/images/I/${id}`;
const DEMO_BOT_PROFILES: Array<{ name: string } & DemoGift> = [
    { name: "Jordan", gift: "A yodeling pickle", icon: "😂", wrap: w("shoebox", "tube", "light", "thud"), link: amazon("B0DK42B48B"), photo: photo("71pXbbhMzCL._AC_SL1500_.jpg") },
    { name: "Riley", gift: "A giant Squishmallow duck", icon: "🧸", wrap: w("big", "lumpy", "light", "rustle"), link: amazon("B09MTZN68F"), photo: photo("81fZZ6VzBYL._AC_SL1500_.jpg") },
    { name: "Morgan", gift: "An Instant Pot", icon: "🍳", wrap: w("big", "box", "heavy", "thud"), link: amazon("B00FLYWNYQ"), photo: photo("71Z401LjFFL._AC_SL1500_.jpg") },
    { name: "Avery", gift: "A Bob Ross Chia Pet", icon: "🪴", wrap: w("shoebox", "box", "medium", "rattle"), link: amazon("B0B4MJ197N"), photo: photo("81NQMackslL._AC_SL1500_.jpg") },
    { name: "Quinn", gift: "A cast iron skillet", icon: "🍳", wrap: w("shoebox", "flat", "heavy", "thud"), link: amazon("B00006JSUA"), photo: photo("71iH2iNxTZL._AC_SL1500_.jpg") },
    { name: "Rowan", gift: "A mini waffle maker", icon: "🍳", wrap: w("shoebox", "box", "medium", "thud"), link: amazon("B0GZLLQ31T"), photo: photo("51DvM4eBiYL._AC_SL1100_.jpg") },
    { name: "Kai", gift: "Exploding Kittens Party Pack", icon: "🎲", wrap: w("shoebox", "box", "light", "thud"), link: amazon("B07CTXHNSL"), photo: photo("81foKuTvMML._AC_SL1500_.jpg") },
    { name: "Sasha", gift: "A grumpy teddy bear in polka-dot undies", icon: "🧸", wrap: w("shoebox", "bag", "light", "rustle"), link: amazon("B0GYQ4L25L"), photo: photo("71sqIrATHlL._AC_SL1500_.jpg") },
    { name: "Emerson", gift: "A LEGO sunflower bouquet", icon: "🧱", wrap: w("big", "box", "medium", "rattle"), link: amazon("B0FMYVGC26"), photo: photo("81PF+AqeRdL._AC_SL1500_.jpg") },
    { name: "Noor", gift: "A beer belly fanny pack", icon: "😂", wrap: w("shoebox", "lumpy", "light", "rustle"), link: amazon("B0HHHLFN5D"), photo: photo("71fq23a3j1L._AC_SL1500_.jpg") },
    { name: "Ari", gift: "Zombie Kittens, the card game", icon: "🎲", wrap: w("shoebox", "box", "light", "thud"), link: amazon("B09R3QNLR9"), photo: photo("712qbOAJoTL._AC_SL1500_.jpg") },
    { name: "Jamie", gift: "A LEGO bouquet of pink roses", icon: "🧱", wrap: w("big", "box", "medium", "rattle"), link: amazon("B0DX3HTMV8"), photo: photo("81svhzezVjL._AC_SL1500_.jpg") },
    // For big tables (up to 23 bots).
    { name: "Casey", gift: "A round pizza fleece throw blanket", icon: "🧣", wrap: w("big", "lumpy", "light", "rustle"), link: amazon("B0B2172DBB"), photo: photo("91fQl1T3VYL._AC_SL1500_.jpg") },
    { name: "Taylor", gift: "A desktop punching bag", icon: "😂", wrap: w("shoebox", "box", "medium", "thud"), link: amazon("B06XNC5MGY"), photo: photo("81LAfXTzP4L._AC_SL1500_.jpg") },
    { name: "Reese", gift: "A ceramic sloth hanging planter", icon: "🪴", wrap: w("shoebox", "box", "medium", "rattle"), link: amazon("B0HH9BCM5T"), photo: photo("611FdOsi31L._AC_SL1500_.jpg") },
    { name: "Skyler", gift: "An orange tabby cat tissue box cover", icon: "😂", wrap: w("shoebox", "box", "medium", "thud"), link: amazon("B0DL38RRLS"), photo: photo("71DV1PzKI9L._AC_SL1500_.jpg") },
    { name: "Harper", gift: "A heated throw blanket", icon: "🧣", wrap: w("big", "flat", "medium", "rustle"), link: amazon("B0BZYX45MR"), photo: photo("91Jmu-Hst9L._AC_SL1500_.jpg") },
    { name: "Dakota", gift: "A five-pound cherry gummy bear", icon: "🍫", wrap: w("shoebox", "box", "heavy", "thud"), link: amazon("B0CMQLGMT1"), photo: photo("71v1nKUBTCL._AC_SL1500_.jpg") },
    { name: "Sage", gift: "A toilet golf set", icon: "😂", wrap: w("shoebox", "box", "light", "rattle"), link: amazon("B0BBCHQJSN"), photo: photo("71e9WUGbzTL._AC_SL1500_.jpg") },
    { name: "Remy", gift: "An electric chocolate fondue pot", icon: "🍳", wrap: w("shoebox", "box", "medium", "clink"), link: amazon("B0CK38G8N5"), photo: photo("81reeJuggVL._AC_SL1500_.jpg") },
    { name: "Elliot", gift: "A waterproof shower speaker", icon: "🎧", wrap: w("pocket", "box", "light", "thud"), link: amazon("B07PYNPSBP"), photo: photo("81hH2kxJNML._AC_SL1500_.jpg") },
    { name: "Parker", gift: "A ten-bottle hot sauce sampler", icon: "🌶️", wrap: w("shoebox", "box", "medium", "slosh"), link: amazon("B08TDPSCDY"), photo: photo("81Uj+5u1nVL._AC_SL1500_.jpg") },
    { name: "Blair", gift: "A 1000-piece puzzle of a cat groomer", icon: "🧩", wrap: w("shoebox", "box", "medium", "pour"), link: amazon("B0FBQ56JJZ"), photo: photo("91Llggf3BjL._AC_SL1500_.jpg") },
    { name: "Frankie", gift: "A string of taco party lights", icon: "💡", wrap: w("shoebox", "box", "light", "rattle"), link: amazon("B07Q58VL5R"), photo: photo("51wqB3ghI+L._AC_SL1500_.jpg") },
];
const DEMO_HUMAN_GIFTS: DemoGift[] = [
    { gift: "a dumpster fire Christmas ornament", icon: "🎄", wrap: w("pocket", "box", "light", "rattle"), link: amazon("B0H4FK4511"), photo: photo("81YbDYZT5rL._AC_SL1500_.jpg") },
    { gift: "a tiny poop with a positive attitude", icon: "😂", wrap: w("pocket", "box", "light", "thud"), link: amazon("B0CC61BS96"), photo: photo("61JnTJVXFZL._AC_SL1500_.jpg") },
    { gift: "a waffle maker that makes four mini waffles at once", icon: "🍳", wrap: w("shoebox", "box", "heavy", "thud"), link: amazon("B08P3RQ86F"), photo: photo("61+Ct0L56-L._AC_SL1200_.jpg") },
    { gift: "A Game of Cat and Mouth", icon: "🎲", wrap: w("shoebox", "box", "medium", "rattle"), link: amazon("B08JKYR39Z"), photo: photo("71M0Fbb4TdL._AC_SL1500_.jpg") },
    { gift: "a little LEGO flower bouquet", icon: "🧱", wrap: w("shoebox", "box", "light", "rattle"), link: amazon("B0DJXWGRV2"), photo: photo("81gf0assNmL._AC_SL1500_.jpg") },
    { gift: "a pair of knitted nose warmers", icon: "🧣", wrap: w("pocket", "bag", "light", "rustle"), link: amazon("B0FF9HZR9T"), photo: photo("61+uPLa863L._AC_SL1500_.jpg") },
];
/** For demos with more bots than profiles. */
const DEMO_SPARE_GIFT: DemoGift = { gift: "Good vs. Evil, an Exploding Kittens card game", icon: "🎲", wrap: w("pocket", "box", "light", "thud"), link: amazon("B0C2R68W6T"), photo: photo("817FjV7Le0L._AC_SL1500_.jpg") };

// Heartbeats are answered by the runtime without waking the Durable Object, so idle games
// can hibernate. The exact request string must match what the client sends.
const HEARTBEAT_REQUEST = JSON.stringify({ type: "PING" });
const HEARTBEAT_RESPONSE = JSON.stringify({ type: "PONG" });

// Stored on each WebSocket so the player<->socket mapping survives hibernation.
type SocketAttachment = {
    /** The seat this socket plays (absent for someone only watching). */
    playerId?: string;
    /** Someone watching the game from outside: they see what any non-player would, and can't act. */
    watcher?: true;
    joinedAt: number;
};
/** Most people who can watch one game at once (each costs a message per update). */
const MAX_WATCHERS = 50;

type SessionInfo = {
    ws: WebSocket;
    lastSeen: number;
};

/** The other players' vote on an away player's move. */
type VoteState = {
    forPlayerId: string;
    /** Ties the vote to one turn: a new turn (or an undo) starts a new vote. */
    turnStartedAt: number;
    endsAt: number;
    ballots: Record<string, string>;
};

type UndoState = {
    snapshot: ReturnType<GameLogic["moveState"]>;
    label: string;
    /** The practice game this move ended (it stops itself then): an undo starts it again. */
    demo?: { withFriends: boolean; hosting: boolean; ownerId: string | null; afk: string[] };
};

type PersistedMeta = {
    lastActivityAt: number;
    expiresAt: number;
};


/**
 * The activity line for a host changing the gift details, saying what it changed to (everyone in
 * the game can already see the budget and notes, so nothing here is private).
 */
export function detailsChangeLine(actor: string, field: DetailsField, from: string, to: string): string {
    // The topic is already in a banner on everyone's screen, so the line doesn't repeat it.
    if (field === "topic") return to ? `${actor} updated the topic.` : `${actor} cleared the topic.`;
    if (field === "budget") {
        if (!to) return `${actor} removed the gift budget.`;
        if (!from) return `${actor} set the gift budget to ${to}.`;
        return `${actor} changed the gift budget from ${from} to ${to}.`;
    }
    if (!to) return `${actor} removed the gift notes.`;
    const short = to.length > 80 ? `${to.slice(0, 79).trimEnd()}…` : to;
    return `${actor} ${from ? "changed" : "added"} the gift notes: "${short}"`;
}

const DETAILS_SANITIZERS: Record<DetailsField, (raw: unknown) => string> = {
    budget: sanitizeBudget,
    notes: sanitizeNotes,
    topic: sanitizeTopic,
};

export class GameState extends DurableObject<Env> {
    game: GameLogic;
    sessions: Map<string, SessionInfo> = new Map();
    playerTokens: Map<string, string> = new Map();
    /** Mid-game seats an admin released: the next person to join with that name may take it once. */
    releasedSeatIds: Set<string> = new Set();
    /** Seats a host saved for someone: only their personal link can claim them (not typing the name). */
    reservedSeatIds: Set<string> = new Set();
    /**
     * Names a seat had before it was renamed (lower case, newest last). A page that was away during
     * the rename still reconnects with the old name and its link, and must get its own seat back.
     */
    seatFormerNames: Map<string, string[]> = new Map();
    details: GameDetails = { budget: "", notes: "", topic: "" };
    /** Live "who's typing where" for the gift details (in memory only: it's gone in seconds anyway). */
    detailsEditors: Partial<Record<DetailsField, DetailsEditor & { startValue: string }>> = {};
    rateBuckets: WeakMap<WebSocket, { tokens: number; updatedAt: number; lastErrorAt: number }> = new WeakMap();
    presenceBuckets: WeakMap<WebSocket, { tokens: number; updatedAt: number }> = new WeakMap();
    /** Pointing on purpose has its own, tighter budget (it's shared at any table size). */
    pointBuckets: WeakMap<WebSocket, TokenBucket> = new WeakMap();
    private hasStoredPings = false;
    pingBuckets: WeakMap<WebSocket, TokenBucket> = new WeakMap();
    reactionBuckets: WeakMap<WebSocket, TokenBucket> = new WeakMap();
    ripBuckets: WeakMap<WebSocket, TokenBucket> = new WeakMap();
    tugBuckets: WeakMap<WebSocket, TokenBucket> = new WeakMap();
    lastStatus: GameStatus = "LOBBY";
    lastActivePlayerId: string | null = null;
    initialized: boolean = false;
    demoMode: boolean = false;
    demoStopReason: string | null = null;
    lastActivityAt: number = 0;
    expiresAt: number = 0;
    /** Since when no host or co-host has been connected (null while one is). */
    hostsAwaySince: number | null = null;
    /** Who looked present at the last broadcast, so the alarm only re-broadcasts when it changes. */
    lastPresenceKey = "";
    vote: VoteState | null = null;
    /** AI icon suggestions: answers so far (by description), and how many each player has asked for. */
    aiIconCache = new Map<string, string[]>();
    aiIconAsks = new Map<string, number>();
    aiWrapCache = new Map<string, Wrap | null>();
    /** Product pages already read (by link), and how many each player has asked for. Memory only. */
    linkPreviews = new Map<string, LinkPreview>();
    linkPreviewAsks = new Map<string, number>();
    lastShakeAt = new Map<string, number>();
    /** Per-turn time limit chosen by a host (0 = off), and the current turn's clock. */
    turnTimerMs = 0;
    /**
     * After the game, who has let whom know about a gift: `giftId:from:to`. The giver tells the winner
     * they have it and will get in touch; the winner tells the giver they got the message. Private to
     * the two of them (see deliveryFor). No addresses or contact details are kept: they sort that out
     * between themselves.
     */
    letKnow = new Set<string>();
    /** Gifts their giver has marked as sent. */
    sentGiftIds = new Set<string>();
    /** Host setting (on unless a host turns it off): say who brought each gift as soon as it's opened, not only at the end. */
    giversOnOpen = true;
    roomStyle: RoomStyle = DEFAULT_ROOM;
    timer: NonNullable<TurnTimerState["current"]> | null = null;
    undo: UndoState | null = null;
    /** Where wrapped gifts came to rest (kept apart from the game: it changes often and matters little). */
    restPoses = new Map<string, GiftPose>();
    /**
     * The demo bot whose turn it is, mid-thought: what it decided, the thoughts it shares on the way
     * (one per alarm), and which turn it's for (anything else happening first makes it think again).
     * In memory only: after a restart it simply thinks again.
     */
    botPlan: { turnKey: string; decision: BotDecision; next: number; at: number } | null = null;
    private botTurnKey() {
        return `${this.game.activePlayerId}|${this.game.status}|${this.game.events.length}`;
    }
    /** When each player's connection last closed (in memory: after a long quiet spell it's forgotten). */
    leftAt = new Map<string, number>();
    /**
     * "X rejoined the game" is news only after a real absence. A reload, a phone waking up or a new
     * version loading is back within seconds, and logging those buried the moves.
     */
    private noteRejoin(playerId: string, name: string, wasConnected: boolean) {
        const left = this.leftAt.get(playerId);
        this.leftAt.delete(playerId);
        if (wasConnected || (left !== undefined && this.now() - left < REJOIN_LOG_AFTER_MS)) return;
        this.game.recordEvent("REJOINED", `${name} rejoined the game.`, playerId);
    }

    constructor(ctx: DurableObjectState, env: Env) {
        super(ctx, env);
        this.game = new GameLogic();
        this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_REQUEST, HEARTBEAT_RESPONSE));
        this.restoreSessionsAfterWake();
        this.ctx.blockConcurrencyWhile(async () => {
            let stored = await this.ctx.storage.get<any>("game_state");
            const poses = await this.ctx.storage.get<GiftPose[]>("rest_poses");
            if (Array.isArray(poses)) for (const pose of poses) this.restPoses.set(pose.id, pose);
            const storedExpiresAt = stored?.meta?.expiresAt;
            const hasOpenSockets = this.ctx.getWebSockets().length > 0;
            if (typeof storedExpiresAt === "number" && Number.isFinite(storedExpiresAt) && storedExpiresAt <= Date.now() && !hasOpenSockets) {
                // Past its expiry and nobody connected: wipe persistent state so the ID can be reused.
                // (With sockets still open, alarm() pushes the expiry out instead. A wake from
                // hibernation always runs this constructor first, so it must not decide alone.)
                await this.ctx.storage.deleteAll();
                await this.ctx.storage.deleteAlarm();
                stored = null;
            }
            if (stored) {
                if (stored.game) {
                    this.game.fromState(stored.game);
                    // A quiet turn can span hibernation. Restore only its limit/award markers, never a pitch.
                    const pings = await this.ctx.storage.get<{ active: string; start: number; gifts: [string, string][] }>("turn_pings");
                    this.hasStoredPings = !!pings;
                    if (pings && pings.active === this.game.activePlayerId && pings.start === this.game.turnStartedAt) {
                        for (const [giftId, holder] of pings.gifts) this.game.pingGift(holder, giftId);
                    }
                    this.playerTokens = new Map(stored.playerTokens ?? []);
                    this.releasedSeatIds = new Set(Array.isArray(stored.releasedSeatIds) ? stored.releasedSeatIds : []);
                    this.reservedSeatIds = new Set(Array.isArray(stored.reservedSeatIds) ? stored.reservedSeatIds : []);
                    this.seatFormerNames = new Map((Array.isArray(stored.seatFormerNames) ? stored.seatFormerNames : [])
                        .filter((e: unknown): e is [string, string[]] => Array.isArray(e) && typeof e[0] === "string" && this.game.players.has(e[0]) && Array.isArray(e[1]))
                        .map(([id, names]: [string, unknown[]]) => [id, names.filter((n): n is string => typeof n === "string").slice(-MAX_FORMER_NAMES)]));
                    this.details = { budget: sanitizeBudget(stored.details?.budget), notes: sanitizeNotes(stored.details?.notes), topic: sanitizeTopic(stored.details?.topic) };
                    this.demoMode = !!stored.demoMode;
                    this.demoStopReason = stored.demoStopReason ?? null;
                    this.demoWithFriends = !!stored.demoWithFriends;
                    this.demoHosting = !!stored.demoHosting;
                    this.demoExtraBotId = typeof stored.demoExtraBotId === "string" && this.game.players.has(stored.demoExtraBotId) ? stored.demoExtraBotId : null;
                    this.demoAfk = new Set(Array.isArray(stored.demoAfk) ? stored.demoAfk.filter((id: unknown) => typeof id === "string" && this.game.players.has(id)) : []);
                    this.demoOwnerId = typeof stored.demoOwnerId === "string" ? stored.demoOwnerId : null;
                    this.demoReady = new Set(Array.isArray(stored.demoReady) ? stored.demoReady.filter((id: unknown) => typeof id === "string") : []);
                    this.lobbyReady = new Set(Array.isArray(stored.lobbyReady) ? stored.lobbyReady.filter((id: unknown) => typeof id === "string" && this.game.players.has(id)) : []);
                    this.hostsAwaySince = typeof stored.hostsAwaySince === "number" ? stored.hostsAwaySince : null;
                    this.lobbyStartsAt = typeof stored.lobbyStartsAt === "number" && Number.isFinite(stored.lobbyStartsAt) ? stored.lobbyStartsAt : null;
                    this.vote = stored.vote ?? null;
                    this.turnTimerMs = (TURN_TIMER_OPTIONS_MS as readonly number[]).includes(stored.turnTimerMs) ? stored.turnTimerMs : 0;
                    // Existing parties keep the room they started in.
                    this.roomStyle = isRoomStyle(stored.roomStyle) ? stored.roomStyle : "classic";
                    this.giversOnOpen = stored.giversOnOpen !== false;
                    // (Games stored before had players' addresses as `deliveries`: they're no longer read, and go at the next save.)
                    this.letKnow = new Set(Array.isArray(stored.letKnow) ? stored.letKnow.filter((k: unknown) => typeof k === "string") : []);
                    this.sentGiftIds = new Set(Array.isArray(stored.sentGiftIds) ? stored.sentGiftIds.filter((id: unknown) => typeof id === "string") : []);
                    this.timer = stored.timer ?? null;
                    this.undo = stored.undo ?? null;
                    const meta = stored.meta as PersistedMeta | undefined;
                    if (meta && typeof meta.lastActivityAt === "number" && typeof meta.expiresAt === "number") {
                        this.lastActivityAt = meta.lastActivityAt;
                        this.expiresAt = meta.expiresAt;
                    }
                } else {
                    // Backward compatibility for old state shape
                    this.game.fromState(stored);
                }
                this.lastStatus = this.game.status;
                this.lastActivePlayerId = this.game.activePlayerId;
            }

            if (!this.lastActivityAt || !this.expiresAt) {
                const now = Date.now();
                this.lastActivityAt = now;
                this.expiresAt = now + ACTIVE_GAME_IDLE_TTL_MS;
            }
            // A socket that still names a seat the game no longer has holds nothing.
            for (const id of [...this.sessions.keys()]) if (!this.game.players.has(id)) this.sessions.delete(id);
            this.initialized = true;
            console.log(`GameState instance loaded for ID: ${ctx.id.toString()}. Players: ${this.game.players.size}`);
        });
    }

    /** Sockets of people watching from outside (see the WATCH action). */
    private watchers = new Set<WebSocket>();

    /** Sends one already-encoded message to everyone watching. */
    private sendToWatchers(msg: string) {
        for (const ws of this.watchers) {
            try { ws.send(msg); } catch { /* closing */ }
        }
    }

    /**
     * After hibernation the object is rebuilt from scratch but its WebSockets stay open.
     * Re-create the in-memory session map from the attachments stored on each socket.
     */
    private restoreSessionsAfterWake() {
        for (const ws of this.ctx.getWebSockets()) {
            let attachment: SocketAttachment | null = null;
            try {
                attachment = ws.deserializeAttachment() as SocketAttachment | null;
            } catch {
                attachment = null;
            }
            if (attachment?.watcher) {
                this.watchers.add(ws);
                continue;
            }
            if (!attachment || typeof attachment.playerId !== "string") continue;
            this.sessions.set(attachment.playerId, { ws, lastSeen: this.socketLastSeen(ws, attachment.joinedAt) });
        }
    }

    /** Latest sign of life from a socket: the stored timestamp or the last auto-answered heartbeat. */
    private socketLastSeen(ws: WebSocket, fallback: number): number {
        let heartbeatAt = 0;
        try {
            heartbeatAt = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
        } catch {
            heartbeatAt = 0;
        }
        return Math.max(fallback, heartbeatAt);
    }

    /**
     * Everything this game has stored, exactly as stored, for the debug route (worker/index.ts).
     * Holds every secret (seat tokens, who let whom know), so only that route, behind its token, calls it.
     */
    async debugDump(): Promise<{ stored: Record<string, any>; alarmAt: number | null; sockets: number }> {
        const stored: Record<string, any> = Object.fromEntries(await this.ctx.storage.list());
        return { stored, alarmAt: await this.ctx.storage.getAlarm(), sockets: this.ctx.getWebSockets().length };
    }

    async fetch(): Promise<Response> {
        const webSocketPair = new WebSocketPair();
        const [client, server] = Object.values(webSocketPair);

        this.ctx.acceptWebSocket(server);

        return new Response(null, {
            status: 101,
            webSocket: client,
        });
    }

    async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
        // A backup being restored is the one big message, and only from a host who may see its secrets.
        const limit = typeof message === "string" && message.startsWith('{"type":"IMPORT_BACKUP"') && this.canHandleSecrets(this.findPlayerIdBySocket(ws))
            ? MAX_BACKUP_BYTES + 1024
            : MAX_MESSAGE_BYTES;
        if (typeof message !== "string" || message.length > limit) {
            this.sendRateLimitedError(ws, "Message rejected.");
            return;
        }
        if (this.watchers.has(ws)) {
            // Watching only: nothing a watcher sends changes the game (heartbeats are answered by the runtime).
            if (!message.startsWith('{"type":"PRESENCE"')) this.sendRateLimitedError(ws, "You are watching this game, so you cannot make moves. To play, join the game.");
            return;
        }
        if (message.startsWith('{"type":"PRESENCE"')) {
            this.relayPresence(ws, message);
            return;
        }
        if (!this.takeActionToken(ws)) {
            this.sendRateLimitedError(ws, "You sent too many actions. Wait a moment, then try again.");
            return;
        }
        let data: unknown;
        try {
            data = JSON.parse(message);
        } catch {
            this.sendRateLimitedError(ws, "Message rejected.");
            return;
        }
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            this.sendRateLimitedError(ws, "Message rejected.");
            return;
        }
        await this.handleAction(ws, data);
    }

    /**
     * Where someone's pointer is and what they're doing with it (hovering, tapping, holding a gift):
     * passed straight on to everyone else so they can see it. Validated, never stored, silently dropped
     * past its budget.
     */
    relayPresence(ws: WebSocket, raw: string) {
        const now = this.now();
        const bucket = this.presenceBuckets.get(ws) ?? { tokens: PRESENCE_BURST, updatedAt: now };
        bucket.tokens = Math.min(PRESENCE_BURST, bucket.tokens + ((now - bucket.updatedAt) / 1000) * PRESENCE_PER_SECOND);
        bucket.updatedAt = now;
        this.presenceBuckets.set(ws, bucket);
        if (bucket.tokens < 1) return;
        bucket.tokens -= 1;
        const playerId = this.findPlayerIdBySocket(ws);
        if (!playerId || (this.game.status !== "PLAYING" && this.game.status !== "FINAL_STEAL")) return;
        let m: Record<string, unknown>;
        try {
            m = JSON.parse(raw);
        } catch {
            return;
        }
        const kind = m.kind;
        if (typeof kind !== "string" || !PRESENCE_KINDS.has(kind)) return;
        if (kind === "point") {
            const pb = this.pointBuckets.get(ws) ?? { tokens: POINT_BURST, updatedAt: now };
            this.pointBuckets.set(ws, pb);
            if (!takeToken(pb, now, POINT_BURST, POINT_PER_SECOND)) return;
        }
        if (kind === "rip") {
            const rb = this.ripBuckets.get(ws) ?? { tokens: RIP_BURST, updatedAt: now };
            this.ripBuckets.set(ws, rb);
            if (!takeToken(rb, now, RIP_BURST, RIP_PER_SECOND)) return;
            this.relayRip(playerId, m);
            return;
        }
        if (kind === "ping") {
            if (!isPitch(m.pitch) || typeof m.giftId !== "string") return;
            const bucket = this.pingBuckets.get(ws) ?? { tokens: PING_BURST, updatedAt: now };
            this.pingBuckets.set(ws, bucket);
            if (takeToken(bucket, now, PING_BURST, PING_PER_SECOND)) {
                this.ping(playerId, m.giftId, m.pitch, m.pointer === "touch" ? "touch" : "mouse");
            }
            return;
        }
        if (kind === "emote") {
            // A reaction from someone with a seat at the table (a host who's only hosting has no figure).
            if (!isReaction(m.emote) || !this.game.turnOrder.includes(playerId)) return;
            const eb = this.reactionBuckets.get(ws) ?? { tokens: REACTION_BURST, updatedAt: now };
            this.reactionBuckets.set(ws, eb);
            if (!takeToken(eb, now, REACTION_BURST, REACTION_PER_SECOND)) return;
            this.relayToOthers(playerId, JSON.stringify({ type: "PRESENCE", playerId, kind, pointer: m.pointer === "touch" ? "touch" : "mouse", emote: m.emote }));
            return;
        }
        if (kind === "tug") {
            const tb = this.tugBuckets.get(ws) ?? { tokens: RIP_BURST, updatedAt: now };
            this.tugBuckets.set(ws, tb);
            if (!takeToken(tb, now, RIP_BURST, RIP_PER_SECOND)) return;
            this.relayTug(playerId, m);
            return;
        }
        if (HANDLING_KINDS.has(kind) && playerId !== this.game.activePlayerId) {
            // Not your turn: you can't pick a gift up. Only a gift already in the air from your turn may land.
            const ended = this.game.turnEnded;
            const landing = (kind === "drop" || kind === "poses") && ended?.playerId === playerId && now - ended.at < TURN_END_LANDING_MS;
            if (!landing) return;
        }
        const vec = (v: unknown, limit: number): [number, number, number] | null => {
            if (!Array.isArray(v) || v.length !== 3 || !v.every(n => typeof n === "number" && Number.isFinite(n))) return null;
            return v.map(n => Math.round(Math.max(-limit, Math.min(limit, n as number)) * 1000) / 1000) as [number, number, number];
        };
        const out: Record<string, unknown> = { type: "PRESENCE", playerId, kind, pointer: m.pointer === "touch" ? "touch" : "mouse" };
        if (kind !== "leave" && kind !== "poses") {
            const p = vec(m.p, 40);
            if (!p) return;
            out.p = p;
        }
        const onPile = (id: unknown) => {
            const gift = typeof id === "string" ? this.game.gifts.find(g => g.id === id) : undefined;
            return gift && !gift.isUnwrapped && !gift.ownerId ? gift : undefined;
        };
        if (kind === "grab" || kind === "hold" || kind === "drop") {
            // Only wrapped gifts on the pile can be picked up.
            const gift = onPile(m.giftId);
            if (!gift) return;
            out.giftId = gift.id;
        }
        if ((kind === "hold" || kind === "drop" || kind === "poses") && Array.isArray(m.poses)) {
            // Where the gifts this player is moving are now (their screen runs the physics for them).
            const poses: GiftPose[] = [];
            let rested = false;
            for (const raw of m.poses.slice(0, MAX_POSES_PER_MESSAGE)) {
                const gift = onPile(raw?.id);
                const p = vec(raw?.p, 40);
                const q = Array.isArray(raw?.q) && raw.q.length === 4 && raw.q.every((n: unknown) => typeof n === "number" && Number.isFinite(n))
                    ? (raw.q as number[]).map(n => Math.round(Math.max(-1, Math.min(1, n)) * 10000) / 10000) as GiftPose["q"]
                    : null;
                if (!gift || !p || !q) continue;
                const pose: GiftPose = raw.rest === true ? { id: gift.id, p, q, rest: true } : { id: gift.id, p, q };
                poses.push(pose);
                if (pose.rest) {
                    this.restPoses.set(gift.id, { id: gift.id, p, q });
                    rested = true;
                }
            }
            if (poses.length) out.poses = poses;
            else if (kind === "poses") return;
            if (rested) {
                // Only gifts still on the pile are worth remembering.
                for (const id of this.restPoses.keys()) if (!onPile(id)) this.restPoses.delete(id);
                void this.ctx.storage.put("rest_poses", [...this.restPoses.values()]);
            }
        }
        // A big table: the crowd's hovering is gathered and goes out together (whoever's up goes straight
        // through, as their figure walks after it). A pointer leaving drops anything of theirs still waiting.
        if (kind === "leave") this.hoverBatch.delete(playerId);
        if (kind === "move" && playerId !== this.game.activePlayerId && !hoverShared(this.game.players.size)) {
            this.hoverBatch.set(playerId, { p: out.p as [number, number, number], pointer: out.pointer as "mouse" | "touch" });
            this.hoverTimer ??= setTimeout(() => this.flushHover(), HOVER_BATCH_MS);
            return;
        }
        const msg = JSON.stringify(out);
        this.sendToWatchers(msg);
        for (const [pid, session] of this.sessions) {
            if (pid === playerId) continue;
            try {
                session.ws.send(msg);
            } catch {
                // A socket that's closing: it'll catch up when it's back.
            }
        }
    }

    /** A big table's hovering waiting to go out: each player's latest spot (never stored). */
    private hoverBatch = new Map<string, { p: [number, number, number]; pointer: "mouse" | "touch" }>();
    private hoverTimer: ReturnType<typeof setTimeout> | null = null;

    /** Sends a big table's gathered hovering to everyone at once (each screen skips its own). */
    private flushHover() {
        this.hoverTimer = null;
        if (!this.hoverBatch.size) return;
        const moves = [...this.hoverBatch].map(([playerId, m]) => ({ playerId, ...m }));
        this.hoverBatch.clear();
        this.relayToOthers(null, JSON.stringify({ type: "PRESENCE_BATCH", moves } satisfies ServerMessage));
    }

    private ping(playerId: string, giftId: string, pitch: PitchId, pointer: "mouse" | "touch") {
        if (!this.game.pingGift(playerId, giftId)) return;
        this.hasStoredPings = true;
        void this.ctx.storage.put("turn_pings", {
            active: this.game.activePlayerId, start: this.game.turnStartedAt, gifts: [...this.game.pinged],
        });
        // Echo accepted pitches so the sender knows it went through, even after a reconnect.
        this.relayToOthers(null, JSON.stringify({ type: "PRESENCE", kind: "ping", playerId, giftId, pitch, pointer } satisfies ServerMessage));
    }

    /** A live presence message to everyone at the table except the given player, watchers included. */
    private relayToOthers(playerId: string | null, msg: string) {
        this.sendToWatchers(msg);
        for (const [pid, session] of this.sessions) {
            if (pid === playerId) continue;
            try {
                session.ws.send(msg);
            } catch {
                // A socket that's closing: it'll catch up when it's back.
            }
        }
    }

    /**
     * The thief snatching the gift by hand: from the thief, about the gift just stolen, passed on for
     * everyone's splash to follow; the steal's moment (which bots and auto-play wait out) runs on while
     * they're at it, up to a cap. It changes nothing in the game: the gift's already stolen.
     */
    relayTug(playerId: string, m: Record<string, unknown>) {
        let last: (typeof this.game.events)[number] | undefined;
        for (let i = this.game.events.length - 1; i >= 0 && !last; i--) {
            const type = this.game.events[i].type;
            if (type === "UNWRAPPED" || type === "STOLEN" || type === "SWAPPED") last = this.game.events[i];
        }
        const steal = this.game.lastSteal;
        if (!last || last.type !== "STOLEN" || this.game.status === "ENDED" || !steal || m.giftId !== steal.giftId) return;
        if (playerId !== last.actorId) return;
        const since = Date.now() - last.timestamp;
        if (since > STEAL_MOMENT_MS + TUG_EXTRA_MAX_MS) return;
        const t = m.tug as Record<string, unknown> | undefined;
        const s = t?.s;
        if (s !== "tug" && s !== "yank") return;
        const tug: TugShare = { s };
        if (typeof t!.x === "number" && Number.isFinite(t!.x)) tug.x = Math.round(Math.max(0, Math.min(1, t!.x)) * 100) / 100;
        const at = t!.at;
        if (s === "tug" && Array.isArray(at) && at.length === 2 && at.every(n => typeof n === "number" && Number.isFinite(n))) {
            tug.at = (at as number[]).map(n => Math.round(Math.max(-2, Math.min(2, n)) * 100) / 100) as [number, number];
        }
        const now = this.now();
        const end = this.moveMomentEndsAt();
        const usual = now + Math.max(0, STEAL_MOMENT_MS - since);
        const cap = now + Math.max(0, STEAL_MOMENT_MS + TUG_EXTRA_MAX_MS - since);
        if (s === "yank") {
            this.tugDoneFor = last.id;
            this.revealUntil = Math.max(usual, Math.min(cap, now + STEAL_AFTER_YANK_MS));
        } else if (this.tugDoneFor !== last.id) this.revealUntil = Math.max(end, Math.min(cap, now + TUG_KEEP_MS + STEAL_AFTER_YANK_MS));
        this.holdTurnClock();
        const msg = JSON.stringify({ type: "PRESENCE", playerId, kind: "tug", pointer: m.pointer === "touch" ? "touch" : "mouse", giftId: steal.giftId, tug });
        this.sendToWatchers(msg);
        for (const [pid, session] of this.sessions) {
            if (pid === playerId) continue;
            try {
                session.ws.send(msg);
            } catch {
                // A socket that's closing: it'll catch up when it's back.
            }
        }
    }

    /**
     * The opener ripping their gift open themselves: passed on for everyone else's reveal to follow, and
     * the unwrap's moment (which bots and auto-play wait out) runs on while they're at it, up to a cap.
     * Only from whoever opened the newest gift, about that gift, while its moment can still run.
     */
    relayRip(playerId: string, m: Record<string, unknown>) {
        let last: (typeof this.game.events)[number] | undefined;
        for (let i = this.game.events.length - 1; i >= 0 && !last; i--) {
            const type = this.game.events[i].type;
            if (type === "UNWRAPPED" || type === "STOLEN" || type === "SWAPPED") last = this.game.events[i];
        }
        if (!last || last.type !== "UNWRAPPED" || last.actorId !== playerId) return;
        const gift = typeof m.giftId === "string" ? this.game.gifts.find(g => g.id === m.giftId) : undefined;
        if (!gift || !gift.isUnwrapped || gift.ownerId !== playerId) return;
        const since = Date.now() - last.timestamp;
        if (since > UNWRAP_REVEAL_MS + RIP_EXTRA_MAX_MS) return;
        const r = m.rip as Record<string, unknown> | undefined;
        const s = r?.s;
        if (s !== "bow" && s !== "hold" && s !== "tear" && s !== "done" && s !== "lid" && s !== "open") return;
        const pr = typeof r!.pr === "number" && Number.isFinite(r!.pr) ? Math.round(Math.max(0, Math.min(1, r!.pr)) * 100) / 100 : 0;
        const vec = (v: unknown): [number, number, number] | undefined => {
            if (!Array.isArray(v) || v.length !== 3 || !v.every(n => typeof n === "number" && Number.isFinite(n))) return undefined;
            return v.map(n => Math.round(Math.max(-5, Math.min(5, n as number)) * 1000) / 1000) as [number, number, number];
        };
        const rip: RipShare = { s, pr };
        const at = vec(r!.at), to = vec(r!.to);
        if (s === "tear" && at && to) { rip.at = at; rip.to = to; }
        if ((s === "bow" || s === "lid") && to) rip.to = to;
        if (s === "tear" && (r!.side === 1 || r!.side === -1)) rip.side = r!.side;
        // Its moment: on while they rip (a little past their last word), and the lid and the rest after.
        const now = this.now();
        const end = this.moveMomentEndsAt();
        const usual = now + Math.max(0, UNWRAP_REVEAL_MS - since);
        const cap = now + Math.max(0, UNWRAP_REVEAL_MS + RIP_EXTRA_MAX_MS - since);
        if (s === "open") {
            // The lid's off: what's inside, and done.
            this.ripDoneFor = last.id;
            this.revealUntil = Math.max(usual, Math.min(cap, now + REVEAL_AFTER_LID_MS));
        } else if (this.ripDoneFor === last.id) {
            // (Already open: nothing more holds it.)
        } else if (s === "done") {
            this.ripPaperDoneFor = last.id;
            this.revealUntil = Math.max(usual, Math.min(cap, now + REVEAL_AFTER_RIP_MS));
        }
        // Still at it (the bow, the paper; once the paper's off, only the lid): on a while past their last word.
        else if (this.ripPaperDoneFor !== last.id || s === "lid") this.revealUntil = Math.max(end, Math.min(cap, now + RIP_KEEP_MS + REVEAL_AFTER_RIP_MS));
        this.holdTurnClock();
        const msg = JSON.stringify({ type: "PRESENCE", playerId, kind: "rip", pointer: m.pointer === "touch" ? "touch" : "mouse", giftId: gift.id, rip });
        this.sendToWatchers(msg);
        for (const [pid, session] of this.sessions) {
            if (pid === playerId) continue;
            try {
                session.ws.send(msg);
            } catch {
                // A socket that's closing: it'll catch up when it's back.
            }
        }
    }

    /**
     * Per-socket token bucket. Normal play is a handful of actions per minute; this only bites
     * scripted spam. Kept in memory: a hibernation wake-up simply starts each socket with a full bucket.
     */
    private takeActionToken(ws: WebSocket): boolean {
        const now = this.now();
        const bucket = this.rateBuckets.get(ws) ?? { tokens: RATE_LIMIT_BURST, updatedAt: now, lastErrorAt: 0 };
        bucket.tokens = Math.min(RATE_LIMIT_BURST, bucket.tokens + ((now - bucket.updatedAt) / 1000) * RATE_LIMIT_PER_SECOND);
        bucket.updatedAt = now;
        this.rateBuckets.set(ws, bucket);
        if (bucket.tokens < 1) return false;
        bucket.tokens -= 1;
        return true;
    }

    /** Sends an error at most once per second per socket, so a flood can't turn into a reply flood. */
    private sendRateLimitedError(ws: WebSocket, message: string) {
        const now = this.now();
        const bucket = this.rateBuckets.get(ws) ?? { tokens: RATE_LIMIT_BURST, updatedAt: now, lastErrorAt: 0 };
        this.rateBuckets.set(ws, bucket);
        if (now - bucket.lastErrorAt < 1000) return;
        bucket.lastErrorAt = now;
        try {
            this.send(ws, { type: "ERROR", message });
        } catch {
            // Socket already closed.
        }
    }

    async webSocketError(ws: WebSocket, error: unknown) {
        console.warn("WebSocket error:", error);
        await this.webSocketClose(ws, 1011, "WebSocket error");
    }

    async webSocketClose(ws: WebSocket, code: number, reason: string) {
        console.log(`WebSocket closed: ${code} ${reason}`);
        // Finish the close handshake so the browser's socket closes promptly instead of timing out.
        try {
            ws.close(code, reason);
        } catch {
            try {
                ws.close();
            } catch {
                // Already closed.
            }
        }
        this.watchers.delete(ws);
        // Remove from sessions Map
        for (const [id, session] of this.sessions) {
            if (session.ws === ws) {
                this.sessions.delete(id);
                this.leftAt.set(id, this.now());
                for (const field of DETAILS_FIELDS) {
                    if (this.detailsEditors[field]?.playerId === id) delete this.detailsEditors[field];
                }
                break;
            }
        }

        // Demo bots pause on their own while no human is connected (see shouldDriveAutoTurn)
        // and resume when someone rejoins.
        await this.checkHostPresence();
        if (await this.resolveVoteIfEveryoneVoted()) return;
        // A departure can leave a fully cast vote waiting only for the reveal.
        if (this.vote) await this.scheduleAlarm();
        this.broadcastState();
    }

    private everyoneVoted(vote: VoteState, voters: string[]): boolean {
        return voters.length > 0 && voters.every(id => vote.ballots[id]);
    }

    /** Ends a vote early once every remaining voter has voted (e.g. after a non-voter leaves). */
    private async resolveVoteIfEveryoneVoted(): Promise<boolean> {
        const vote = this.vote;
        if (!vote || !this.everyoneVoted(vote, this.eligibleVoters())) return false;
        // Not while a gift is still opening on everyone's screen: the alarm settles it once it's open.
        if (this.now() < this.revealEndsAt() - 50) return false;
        await this.resolveVote();
        return true;
    }

    async alarm() {
        const now = this.now();

        if (this.expiresAt > 0 && now >= this.expiresAt) {
            // Expire storage for idle games, but only once nobody is connected.
            if (this.sessions.size === 0) {
                await this.expireGame("This game closed because nobody played for a long time.");
                return;
            }
            // Someone still has the game open (e.g. a tab left on the results screen). Push the
            // expiry out; otherwise the alarm would be rescheduled in the past and fire in a loop.
            this.expiresAt = now + this.currentTtlMs();
            await this.persistMeta();
        }

        if (await this.checkHostPresence()) {
            this.broadcastState();
        }

        if (this.presentPlayerIds().join(",") !== this.lastPresenceKey) {
            // Someone's phone went quiet (or came back): everyone sees it, and the stuck-turn prompt can kick in.
            this.broadcastState();
        }

        if (this.timer && this.timer.pausedRemaining === null && now >= this.timer.deadline && this.hasConnectedHumanSession()) {
            await this.expireTurn();
            return;
        }

        if (this.botHostsLobby() && this.hasConnectedHumanSession()) {
            await this.runDemoLobbyStep();
            return;
        }

        // A host demo's lobby: bots walking in, then it runs like a real lobby.
        if (this.hostingDemoLobby() && this.hasConnectedHumanSession() && this.runHostingDemoBeats(now)) {
            this.syncLobbyCountdown();
            await this.persistState();
            this.broadcastState();
            await this.scheduleAlarm();
            return;
        }

        // A real game's lobby: everyone said they're ready and the countdown is up.
        this.syncLobbyCountdown();
        if (this.lobbyStartsAt !== null && now >= this.lobbyStartsAt) {
            await this.finishLobbyCountdown();
            return;
        }

        const offer = this.demoOffer();
        if (offer && now >= offer.at) this.ping(offer.playerId, offer.giftId, offer.pitch, "mouse");

        if (this.shouldDriveAutoTurn()) {
            await this.runAutoTurnFromAlarm();
            return;
        }

        await this.scheduleAlarm();
    }

    /** Time's up: the game picks for the player (opens a random gift, or keeps on the final turn). */
    private async expireTurn() {
        const activeId = this.game.activePlayerId;
        this.timer = null;
        if (activeId) {
            const name = this.game.players.get(activeId)?.name ?? "the player";
            this.withUndo(() => {
                this.game.recordEvent("TIMED_OUT", `Time's up for ${name}, so the game picked for them.`, null);
                this.game.playForActivePlayer();
            });
        }
        this.syncVote();
        this.syncTimer();
        await this.persistState();
        this.broadcastState();
        await this.syncDemoDriver();
    }

    /**
     * The last move's moment ran on (someone ripping their gift open, a steal's tug of war): the turn's
     * clock, which starts once it's over, starts no sooner (it only ever moves later). Everyone's told
     * when it's moved a second or more.
     */
    private holdTurnClock() {
        const t = this.timer;
        if (!t || t.pausedRemaining !== null || !this.turnTimerMs) return;
        const due = this.revealUntil + this.boomerangTail() + this.turnLimitMs();
        if (due <= t.deadline) return;
        t.deadline = due;
        if (due - this.turnClockSent >= 1000) {
            this.turnClockSent = due;
            this.broadcastState();
        }
    }
    private turnClockSent = 0;

    /** This turn's time limit: the host's, or a share of it on boomerang mode's way back (one quick move each). */
    private turnLimitMs(): number {
        return this.game.reversePass && this.game.status === "FINAL_STEAL" ? Math.round(this.turnTimerMs * REVERSE_PASS_TIMER_SHARE) : this.turnTimerMs;
    }

    /** Starts the clock when a timed turn begins; drops it when there's nothing to time. */
    private syncTimer() {
        const active = this.game.activePlayerId ? this.game.players.get(this.game.activePlayerId) : undefined;
        const inPlay = this.game.status === "PLAYING" || this.game.status === "FINAL_STEAL";
        // Bots and away players have their own pacing (demo autoplay, the group vote).
        if (!this.turnTimerMs || !inPlay || !active || this.botActs(active.id) || active.autoPlay) {
            this.timer = null;
            return;
        }
        const turnKey = `${active.id}:${this.game.turnStartedAt ?? 0}`;
        if (this.timer?.turnKey === turnKey) return;
        // The clock starts once the last gift has finished opening on everyone's screen.
        this.timer = { turnKey, deadline: Math.max(this.now(), this.revealEndsAt()) + this.turnLimitMs(), pausedRemaining: null };
    }

    /** Host actions that only make sense for the turn they were looking at. */
    private requireCurrentTimer(turnKey: unknown) {
        if (!this.timer || turnKey !== this.timer.turnKey) throw new Error("The turn changed before your action arrived.");
        return this.timer;
    }

    /**
     * If no host or co-host has been connected for a while, a connected player becomes a stand-in
     * host so the lobby can still start and someone can manage the game. Returns true if it promoted someone.
     */
    private async checkHostPresence(): Promise<boolean> {
        const now = this.now();
        const connectedHumans = Array.from(this.game.players.keys())
            .filter((id) => this.sessions.has(id) && !this.isBotPlayer(id) && !this.game.players.get(id)?.autoPlay);
        const hostConnected = connectedHumans.some((id) => this.game.canManage(id))
            // A demo's bot host is always "here" (nobody needs to stand in for it).
            || (this.demoMode && this.isBotPlayer(this.game.adminId));
        const previous = this.hostsAwaySince;
        if (hostConnected || connectedHumans.length === 0 || this.game.status === "ENDED") {
            this.hostsAwaySince = null;
        } else if (this.hostsAwaySince === null) {
            this.hostsAwaySince = now;
        } else if (now - this.hostsAwaySince >= STAND_IN_HOST_AFTER_MS) {
            // The player who joined earliest (and is here) stands in.
            this.game.promoteStandInHost(connectedHumans[0]);
            this.hostsAwaySince = null;
            await this.persistState();
            return true;
        }
        if (previous !== this.hostsAwaySince) {
            await this.persistMeta();
            await this.scheduleAlarm();
        }
        return false;
    }

    private now(): number {
        return Date.now();
    }

    /** The newest unwrap or steal we've seen, and when its moment ends on everyone's screen. */
    private seenUnwrapId: string | null = null;
    private revealUntil = 0;
    /** The unwrap whose opener has said the paper's all off (its moment no longer runs on for the rip). */
    private ripDoneFor: string | null = null;
    /** The unwrap whose paper is all off (from then on, only the lid holds its moment). */
    private ripPaperDoneFor: string | null = null;
    /** The steal whose tug of war is over (its yank's been heard): nothing more holds it. */
    private tugDoneFor: string | null = null;
    /** When the newest unwrap's or steal's moment is over: bots and auto-play wait for it, so nobody's moment is cut off. */
    private revealEndsAt(): number {
        return this.moveMomentEndsAt() + this.boomerangTail();
    }

    /**
     * Boomerang mode's "Boomerang!" comes once the move that began it has played out (the last gift's
     * unwrap, as long as its opener rips): until the first move on the way back, it adds its own moment.
     */
    private boomerangTail(): number {
        if (this.game.status !== "FINAL_STEAL" || !this.game.reversePass) return 0;
        for (let i = this.game.events.length - 1; i >= 0; i--) {
            const type = this.game.events[i].type;
            if (type === "BOOMERANG") return BOOMERANG_MOMENT_MS;
            if (type === "SWAPPED" || type === "PASSED_FINAL" || type === "UNWRAPPED" || type === "STOLEN") return 0;
        }
        return 0;
    }

    /** When the newest unwrap's or steal's (or, on the way back, swap's) moment is over on everyone's screen. */
    private moveMomentEndsAt(): number {
        let last: (typeof this.game.events)[number] | undefined;
        for (let i = this.game.events.length - 1; i >= 0 && !last; i--) {
            const type = this.game.events[i].type;
            // A swap on boomerang mode's way back has its moment too (the last word's swap ends the game).
            if (type === "UNWRAPPED" || ((type === "STOLEN" || type === "SWAPPED") && this.game.status !== "ENDED")) last = this.game.events[i];
        }
        if (last && last.id !== this.seenUnwrapId) {
            // However late we notice it, it ends when it would have (an old one, or one an undo
            // brought back to the top, is already over).
            this.seenUnwrapId = last.id;
            const length = last.type === "UNWRAPPED" ? UNWRAP_REVEAL_MS : STEAL_MOMENT_MS;
            this.revealUntil = this.now() + Math.max(0, length - (Date.now() - last.timestamp));
        }
        return this.revealUntil;
    }

    private currentTtlMs(): number {
        if (this.game.status === "ENDED") return this.demoMode ? ENDED_GAME_TTL_MS : ENDED_REAL_GAME_TTL_MS;
        return this.demoMode ? DEMO_GAME_IDLE_TTL_MS : ACTIVE_GAME_IDLE_TTL_MS;
    }

    /** True when the game should move for the active player: a demo bot, or a player on auto-play. */
    private shouldDriveAutoTurn(): boolean {
        if (!this.hasConnectedHumanSession()) return false;
        if (this.game.status !== "PLAYING" && this.game.status !== "FINAL_STEAL") return false;
        const active = this.game.activePlayerId ? this.game.players.get(this.game.activePlayerId) : undefined;
        if (!active) return false;
        return (this.demoMode && this.botActs(active.id)) || !!active.autoPlay;
    }

    /** The same draw on every alarm (and wake) this turn. Wait until the reveal is out of the way. */
    private demoOffer() {
        const { activePlayerId, turnStartedAt, players, gifts, stealsPerGift } = this.game;
        if (!this.demoMode || !activePlayerId || !turnStartedAt || !this.sessions.has(activePlayerId)
            || this.isBotPlayer(activePlayerId) || players.get(activePlayerId)?.autoPlay) return null;
        if ([...this.game.pinged.values()].some(id => this.isBotPlayer(id))) return null;
        const random = seededRandom(hashString(`${activePlayerId}:${turnStartedAt}`));
        const offer = planBotPing(gifts.filter(g => this.botActs(g.ownerId)), stealsPerGift, random);
        if (!offer || !this.game.turnOrder.includes(offer.playerId)) return null;
        return { ...offer, at: Math.max(turnStartedAt, this.revealEndsAt()) + 1_200 };
    }

    private async scheduleAlarm() {
        // A single DO alarm drives auto-play turns (demo bots, away players), the stand-in host
        // check and TTL expiry.
        const now = this.now();
        const expiryAt = this.expiresAt > 0 ? this.expiresAt : now + this.currentTtlMs();
        const candidates = [expiryAt];
        const offer = this.demoOffer();
        if (offer) candidates.push(offer.at);
        if (this.shouldDriveAutoTurn()) {
            let at: number;
            if (this.botActs(this.game.activePlayerId)) {
                const plan = this.botPlan?.turnKey === this.botTurnKey() ? this.botPlan : null;
                at = plan ? plan.at : now + DEMO_STEP_DELAY_MS;
            } else {
                const voters = this.eligibleVoters();
                // Nobody around to vote: a short pause. All ballots in: only wait for the reveal.
                if (!this.vote || !voters.length) at = now + AUTO_PLAY_DELAY_MS;
                else at = this.everyoneVoted(this.vote, voters) ? now : this.vote.endsAt;
            }
            // Not while everyone is still watching a gift being opened.
            candidates.push(Math.max(at, this.revealEndsAt()));
        }
        // A guest demo's lobby: check for your gift, or the countdown's next beat.
        if (this.botHostsLobby() && this.hasConnectedHumanSession()) candidates.push(this.nextDemoLobbyBeat(now));
        if (this.hostingDemoLobby() && this.hasConnectedHumanSession() && this.demoScript.length > 0) candidates.push(this.demoScript[0].at);
        if (this.hostsAwaySince !== null) candidates.push(this.hostsAwaySince + STAND_IN_HOST_AFTER_MS);
        if (this.lobbyStartsAt !== null) candidates.push(this.lobbyStartsAt);
        // The turn clock only runs out while someone is around (an empty game doesn't play itself).
        if (this.timer && this.timer.pausedRemaining === null && this.hasConnectedHumanSession()) candidates.push(this.timer.deadline);
        const inPlay = this.game.status === "PLAYING" || this.game.status === "FINAL_STEAL";
        if (inPlay && this.hasConnectedHumanSession()) candidates.push(now + PRESENCE_CHECK_MS);
        const next = Math.min(...candidates);
        // Never schedule in the past: a past alarm fires immediately and can spin.
        await this.ctx.storage.setAlarm(Math.max(next, now + MIN_ALARM_DELAY_MS));
    }

    private async expireGame(reason: string) {
        // Close any lingering sockets, including ones that never joined (normally there are none).
        for (const ws of this.ctx.getWebSockets()) {
            try {
                ws.close(CloseCode.EXPIRED, reason);
            } catch {
                // Ignore close errors.
            }
        }
        this.sessions.clear();
        this.watchers.clear();

        // Delete persistent state so storage cost doesn't accumulate forever.
        await this.ctx.storage.deleteAll();
        await this.ctx.storage.deleteAlarm();

        // Reset in-memory state so subsequent messages don't interact with stale objects.
        this.game = new GameLogic();
        this.playerTokens.clear();
        this.releasedSeatIds.clear();
        this.reservedSeatIds.clear();
        this.seatFormerNames.clear();
        this.details = { budget: "", notes: "", topic: "" };
        this.demoMode = false;
        this.demoWithFriends = false;
        this.demoHosting = false;
        this.demoExtraBotId = null;
        this.demoAfk.clear();
        this.demoOwnerId = null;
        this.demoReady.clear();
        this.lobbyReady.clear();
        this.lobbyStartsAt = null;
        this.demoStopReason = null;
        this.hostsAwaySince = null;
        this.vote = null;
        this.undo = null;
        this.turnTimerMs = 0;
        this.giversOnOpen = true;
        this.roomStyle = DEFAULT_ROOM;
        this.letKnow.clear();
        this.sentGiftIds.clear();
        this.timer = null;
        this.lastStatus = "LOBBY";
        this.lastActivePlayerId = null;
        this.lastActivityAt = 0;
        this.expiresAt = 0;
    }

    /** Closes a socket we've taken a seat away from, and forgets its seat even if the close never completes. */
    private kickSocket(ws: WebSocket, code: number, reason: string) {
        try {
            ws.serializeAttachment(null);
        } catch {
            // Already closed.
        }
        try {
            ws.close(code, reason);
        } catch {
            // Ignore close errors.
        }
    }

    private findPlayerIdBySocket(ws: WebSocket): string | undefined {
        for (const [id, session] of this.sessions) {
            if (session.ws === ws) {
                return id;
            }
        }
        return undefined;
    }

    private touchSession(playerId: string) {
        const existing = this.sessions.get(playerId);
        if (!existing) return;
        existing.lastSeen = this.now();
    }

    /** The names a seat answers to with its link in the lobby (lower case): its own, and the ones it had before. */
    private seatNames(playerId: string): string[] {
        const current = sanitizePlayerName(this.game.players.get(playerId)?.name ?? "").toLowerCase();
        return [current, ...(this.seatFormerNames.get(playerId) ?? [])];
    }

    /** After a rename: the old name keeps working with the seat's link (bounded, and not the new name). */
    private noteFormerName(playerId: string, before: string) {
        const old = sanitizePlayerName(before).toLowerCase();
        const now = sanitizePlayerName(this.game.players.get(playerId)?.name ?? "").toLowerCase();
        const names = (this.seatFormerNames.get(playerId) ?? []).filter(n => n !== old && n !== now);
        if (old && old !== now) names.push(old);
        if (names.length) this.seatFormerNames.set(playerId, names.slice(-MAX_FORMER_NAMES));
        else this.seatFormerNames.delete(playerId);
    }

    private findPlayerIdByToken(token: string): string | undefined {
        for (const [playerId, storedToken] of this.playerTokens.entries()) {
            if (storedToken === token) return playerId;
        }
        return undefined;
    }

    private generatePlayerToken(): string {
        return crypto.randomUUID();
    }

    private isBotPlayer(playerId: string | null | undefined): boolean {
        if (!playerId) return false;
        return !!this.game.players.get(playerId)?.isBot;
    }

    /** A bot that plays by itself: not one the practice host sent AFK (that one acts like a person who left). */
    private botActs(playerId: string | null | undefined): boolean {
        return this.isBotPlayer(playerId) && !this.demoAfk.has(playerId!);
    }

    /** Practice host: sends a bot AFK (it stops playing and shows offline), or brings it back. */
    private setBotAfk(requesterId: string, targetId: string, afk: boolean) {
        if (!this.demoMode) throw new Error("Only a practice game you host has practice controls.");
        if (requesterId !== this.game.adminId) throw new Error("Only the host can do that.");
        const bot = this.game.players.get(targetId);
        if (!bot?.isBot) throw new Error("Player not found");
        if (this.game.status === "ENDED") return;
        if (afk === this.demoAfk.has(targetId)) return;
        if (afk) {
            this.demoAfk.add(targetId);
            this.lobbyReady.delete(targetId);
            if (this.botPlan?.turnKey.startsWith(`${targetId}|`)) this.botPlan = null;
        } else {
            this.demoAfk.delete(targetId);
            if (this.game.status === "LOBBY") this.lobbyReady.add(targetId);
            // Back at the keyboard: it plays its own turns again.
            if (bot.autoPlay) this.game.setAutoPlay(requesterId, targetId, false);
            else this.game.recordEvent("AUTO_PLAY", `${bot.name} is back.`, requesterId);
        }
        // Nobody else is told it's a practice switch: it just goes quiet, like a person would.
    }

    private hasConnectedHumanSession(): boolean {
        for (const playerId of this.sessions.keys()) {
            if (!this.isBotPlayer(playerId)) {
                return true;
            }
        }
        return false;
    }

    private uniqueName(baseName: string): string {
        let candidate = baseName;
        let suffix = 2;
        const existing = new Set(Array.from(this.game.players.values()).map((p) => p.name.toLowerCase()));
        while (existing.has(candidate.toLowerCase())) {
            candidate = `${baseName} ${suffix}`;
            suffix += 1;
        }
        return candidate;
    }

    private randomItem<T>(items: T[]): T {
        return items[Math.floor(Math.random() * items.length)];
    }

    /** Demo bots' profiles, in a random order (with spares, should a game need more). */
    private demoProfiles(count: number) {
        const available = [...DEMO_BOT_PROFILES];
        return Array.from({ length: count }, (_, i) => available.length > 0
            ? available.splice(Math.floor(Math.random() * available.length), 1)[0]
            : { name: `Chaos Elf ${i + 1}`, ...DEMO_SPARE_GIFT });
    }

    /** A demo bot joins and puts its gift on the pile. */
    private addDemoBot(profile: (typeof DEMO_BOT_PROFILES)[number], announce = false) {
        const botId = crypto.randomUUID();
        const botName = this.uniqueName(profile.name);
        const normalizedGift = profile.gift.toLowerCase();
        const giftAlreadyExists = this.game.gifts.some((gift) => gift.description.toLowerCase() === normalizedGift);
        const giftDescription = giftAlreadyExists ? `${profile.gift} (${botName})` : profile.gift;
        this.game.addPlayer(botId, botName, true);
        if (announce) this.game.recordEvent("JOINED", `${botName} joined the game.`, botId);
        this.game.addGift(giftDescription, botId, profile.icon, profile.wrap, profile.link ? { link: profile.link, photo: profile.photo } : undefined); // records "added a gift"
        return botId;
    }

    private addDemoBotsAndGifts(bots: number) {
        for (const profile of this.demoProfiles(bots)) this.addDemoBot(profile);
    }

    /**
     * A demo where you're a guest: a bot is the host, with one bot already in the lobby. The other
     * seats show as "not here yet". Once your gift is on the pile, a 10-second countdown starts: the
     * rest of the bots arrive during it, everyone trades some smack talk, and at 0 the host starts.
     * (In memory: after a restart the lobby simply has fewer bots.)
     */
    demoArrivals: (typeof DEMO_BOT_PROFILES)[number][] = [];
    /** The guest demo's countdown: when the bot host starts, and what happens before then. */
    demoStartsAt: number | null = null;
    demoScript: DemoBeat[] = [];
    /**
     * "Play with a friend": the same guest demo, but the countdown waits until every person in the
     * room has a gift and has said they're ready. Whoever set it up can start without waiting.
     */
    demoWithFriends = false;
    /**
     * "Host a game": you're the host of a real lobby, and bots arrive one by one, each with a gift,
     * ready at once. You try the host's tools, add your gift and say you're ready; the real countdown
     * starts the game, and the bots play the round with you.
     */
    demoHosting = false;
    /**
     * The bot who walked in when a host demo's host chose to just host, so the table is still the size
     * picked. It leaves again if the host goes back to playing before the start.
     */
    demoExtraBotId: string | null = null;
    /** A practice game's dev tools: bots the (human) host sent AFK. They stop playing and look like an offline player. */
    demoAfk = new Set<string>();
    demoOwnerId: string | null = null;
    demoReady = new Set<string>();
    /**
     * A real game's lobby: who has pressed "I'm ready", the host included. Once everyone who must be
     * ready is (see `notReadyIds`) and the game could start, a short countdown runs and the game
     * starts by itself; Force Start is the host's way around someone who never says it. Changing or
     * taking back your gift, or the host switching roles, un-readies.
     */
    lobbyReady = new Set<string>();
    /** When the lobby's countdown ends and the game starts (server clock); null while it isn't running. */
    lobbyStartsAt: number | null = null;
    /**
     * Who the game is still waiting on: every gifter who hasn't said they're ready, and the host
     * too when they are only hosting (no gift, but the start is still theirs to agree to). Not bots,
     * and not a seat the host saved for someone who hasn't opened their link yet. Practice games
     * (demo mode) have no real ready-up.
     */
    notReadyIds(): string[] {
        if ((this.demoMode && !this.hostingDemoLobby()) || this.game.status !== "LOBBY") return [];
        const adminId = this.game.adminId;
        const ids = this.game.gifterIds();
        if (adminId && !ids.includes(adminId) && this.game.players.has(adminId)) ids.push(adminId);
        return ids.filter(id => !this.botActs(id) && !this.reservedSeatIds.has(id) && !this.lobbyReady.has(id));
    }
    /** Everyone is ready and the game could start right now: the countdown's condition. */
    private lobbyAllReady(): boolean {
        if ((this.demoMode && !this.hostingDemoLobby()) || this.game.status !== "LOBBY") return false;
        // A host demo waits for its bots to finish arriving.
        if (this.hostingDemoLobby() && this.demoScript.some(b => b.kind === "arrive")) return false;
        const gifters = this.game.gifterIds();
        if (gifters.length < 2) return false;
        if (!gifters.every(id => this.game.gifts.some(g => g.submittedById === id))) return false;
        // Somebody has to have said it: a lobby of saved seats alone doesn't start itself.
        if (this.lobbyReady.size === 0) return false;
        return this.notReadyIds().length === 0;
    }
    /** Starts the countdown when everyone is ready; stops it the moment that's no longer true. */
    private syncLobbyCountdown() {
        if (!this.lobbyAllReady()) this.lobbyStartsAt = null;
        else if (this.lobbyStartsAt === null) this.lobbyStartsAt = this.now() + LOBBY_COUNTDOWN_MS;
    }
    /** The countdown ran out: everyone is still ready, so the game starts. */
    private async finishLobbyCountdown() {
        this.lobbyStartsAt = null;
        if (this.lobbyAllReady()) {
            this.game.startGame();
            this.lobbyReady.clear();
            console.log("Game started: everyone was ready.");
        }
        this.syncLobbyCountdown();
        this.syncVote();
        this.syncTimer();
        await this.persistState();
        this.broadcastState();
        await this.syncDemoDriver();
    }
    /** In a guest demo's lobby, waiting on the bot host. */
    private botHostsLobby() {
        return this.demoMode && this.game.status === "LOBBY" && this.isBotPlayer(this.game.adminId);
    }

    /** In a host demo's lobby: you host, and bots are arriving. */
    private hostingDemoLobby() {
        return this.demoMode && this.demoHosting && this.game.status === "LOBBY";
    }

    /** A host demo: you keep the host's seat, and the bots come in over the next half minute. */
    private startHostingDemo(requesterId: string, bots: number) {
        this.demoHosting = true;
        this.demoWithFriends = false;
        this.demoOwnerId = requesterId;
        this.demoStartsAt = null;
        this.demoArrivals = [];
        const now = this.now();
        const profiles = this.demoProfiles(bots);
        const gap = hostingArrivalGapMs(profiles.length);
        const script: DemoBeat[] = arrivalBeats(profiles, i => now + HOSTING_DEMO_FIRST_ARRIVAL_MS + i * gap);
        // Some chatter while people come in, and once they're all here (not over every arrival in a crowd).
        const every = Math.max(1, Math.ceil(HOSTING_DEMO_TALK_GAP_MS / gap));
        for (let i = 1; i < profiles.length + 2; i += every) script.push({ at: now + HOSTING_DEMO_FIRST_ARRIVAL_MS + i * gap - Math.min(1600, gap / 2), kind: "talk" });
        script.sort((a, b) => a.at - b.at);
        this.demoScript = script;
        const name = this.game.players.get(requesterId)?.name ?? "You";
        this.game.recordEvent("DEMO_STARTED", `${name} is hosting a practice game. Bots are on their way.`, requesterId);
    }

    /**
     * A host demo keeps the table the size picked: when its host chooses to just host, one more bot
     * walks in to take their seat; if they go back to playing, that bot leaves again (or never comes).
     */
    private keepHostingDemoTableSize() {
        if (!this.game.hostPlays) {
            const taken = new Set([
                ...[...this.game.players.values()].map(p => p.name.toLowerCase()),
                ...this.demoScript.flatMap(b => b.kind === "arrive" ? [b.profile.name.toLowerCase()] : []),
            ]);
            const free = DEMO_BOT_PROFILES.filter(p => !taken.has(p.name.toLowerCase()));
            const profile = this.randomItem(free) ?? { name: "Chaos Elf", ...DEMO_SPARE_GIFT };
            this.demoScript.push({ at: this.now() + HOSTING_DEMO_EXTRA_ARRIVAL_MS, kind: "arrive", profile, extra: true });
            this.demoScript.sort((a, b) => a.at - b.at);
            return;
        }
        const coming = this.demoScript.findIndex(b => b.kind === "arrive" && b.extra);
        if (coming >= 0) this.demoScript.splice(coming, 1);
        const id = this.demoExtraBotId;
        this.demoExtraBotId = null;
        if (id && this.game.players.has(id)) {
            this.game.leaveLobby(id);
            this.lobbyReady.delete(id);
            this.demoAfk.delete(id);
        }
    }

    /** A host demo's lobby beat: whoever is due walks in (with their gift, ready), or says something. */
    private runHostingDemoBeats(now: number) {
        let changed = false;
        while (this.demoScript.length > 0 && this.demoScript[0].at <= now) {
            const beat = this.demoScript.shift()!;
            if (beat.kind === "arrive") {
                const botId = this.addDemoBot(beat.profile, true);
                if (beat.extra) this.demoExtraBotId = botId;
                this.lobbyReady.add(botId);
                if (!beat.quiet) {
                    this.sayInLobby(botId, this.randomItem(ARRIVAL_LINES) ?? ARRIVAL_LINES[0]);
                    this.lastLobbySpeaker = botId;
                }
                changed = true;
            } else if (beat.kind === "talk" && [...this.game.players.values()].some(p => p.isBot)) {
                this.botSmackTalk();
            }
        }
        return changed;
    }

    /** The guest demo's countdown is running: gifts are locked in. */
    private demoCountdownRunning() {
        return this.botHostsLobby() && this.demoStartsAt !== null;
    }

    private startGuestDemo(requesterId: string, withFriends: boolean, bots: number) {
        const setupFrom = this.game.events.length;
        const [hostProfile, firstGuest, ...later] = this.demoProfiles(bots);
        const hostId = this.addDemoBot(hostProfile);
        // The bot runs the game; you're a guest.
        this.game.adminId = hostId;
        this.game.coAdminIds.delete(requesterId);
        const guestId = this.addDemoBot(firstGuest);
        this.demoArrivals = later;
        this.demoStartsAt = null;
        this.demoScript = [];
        this.demoWithFriends = withFriends;
        this.demoOwnerId = withFriends ? requesterId : null;
        this.demoReady = new Set();
        // The lobby's history, as if it really happened: the host set it up a few minutes ago and
        // brought a gift, a guest wandered in later with theirs, and you've just walked in. (You
        // really joined first, to ask for the demo; everything else was made a moment ago.)
        const hostName = this.game.players.get(hostId)?.name ?? "The host";
        const guestName = this.game.players.get(guestId)?.name ?? "A guest";
        const events = this.game.events;
        const before = events.slice(0, setupFrom);
        const [hostGift, guestGift] = events.slice(setupFrom);
        const youJoined = before.filter(e => e.type === "JOINED" && e.actorId === requesterId);
        const now = Date.now();
        const ago = (minSec: number, maxSec: number) => now - Math.round((minSec + Math.random() * (maxSec - minSec)) * 1000);
        const setUpAt = ago(240, 420);
        const guestAt = ago(70, 150);
        const event = (type: GameEventType, message: string, actorId: string, timestamp: number): GameEvent =>
            ({ id: crypto.randomUUID(), type, message, actorId, timestamp });
        this.game.events = [
            ...before.filter(e => !youJoined.includes(e)),
            event("DEMO_STARTED", `${hostName} set up the game.`, hostId, setUpAt),
            ...(hostGift ? [{ ...hostGift, timestamp: setUpAt + 20_000 + Math.round(Math.random() * 40_000) }] : []),
            event("JOINED", `${guestName} joined the game.`, guestId, guestAt),
            ...(guestGift ? [{ ...guestGift, timestamp: guestAt + 15_000 + Math.round(Math.random() * 25_000) }] : []),
            ...youJoined.map(e => ({ ...e, timestamp: Math.max(e.timestamp, now) })),
        ];
    }

    private demoHumans() {
        return [...this.game.players.values()].filter(p => !p.isBot);
    }

    /** Who may start a friends demo without waiting: whoever set it up, or anyone if they've left. */
    private canSkipDemoWait(playerId: string) {
        if (!this.demoWithFriends || this.game.players.get(playerId)?.isBot) return false;
        return !this.demoOwnerId || !this.game.players.has(this.demoOwnerId) || this.demoOwnerId === playerId;
    }

    /** The guest demo's countdown may begin: every person has a gift (and, with friends, is ready). */
    private demoReadyToCount() {
        if (!this.everyHumanHasGift()) return false;
        return !this.demoWithFriends || this.demoHumans().every(p => this.demoReady.has(p.id));
    }

    /**
     * Someone walked in during the countdown: hold it so they can add a gift (bots who already
     * arrived stay; the rest wait to come in on the next countdown).
     */
    private pauseDemoCountdown(name: string) {
        if (!this.demoCountdownRunning()) return;
        const notArrived = this.demoScript.flatMap(b => b.kind === "arrive" ? [b.profile] : []);
        this.demoArrivals = [...notArrived, ...this.demoArrivals];
        this.demoScript = [];
        this.demoStartsAt = null;
        const hostId = this.game.adminId!;
        this.game.recordEvent("DEMO_STARTED", `${name} just walked in, so ${this.game.players.get(hostId)?.name ?? "the host"} is holding the start.`, hostId);
    }

    /** At the start, anyone still without a gift is lent one, so the game can begin. */
    /** A demo's turn order: the people playing early on (see demoTurnOrder), the bots around them. */
    private demoTurnOrder(): string[] {
        const gifters = this.game.gifterIds();
        return demoTurnOrder(gifters.filter(id => this.game.players.get(id)?.isBot), gifters.filter(id => !this.game.players.get(id)?.isBot));
    }

    private lendDemoGifts() {
        for (const p of this.demoHumans()) {
            if (this.game.gifts.some(g => g.submittedById === p.id)) continue;
            this.ensureHumanHasGift(p.id);
            this.game.recordEvent("GIFT_ADDED", `${p.name} came without a gift, so the host lent one.`, p.id);
        }
    }

    private everyHumanHasGift() {
        const humans = [...this.game.players.values()].filter(p => !p.isBot);
        return humans.length > 0 && humans.every(p => this.game.gifts.some(g => g.submittedById === p.id));
    }

    /** Your gift is in: plan the countdown (bots arriving, smack talk, the host's call to start). */
    private planDemoCountdown(now: number) {
        const arrivals = this.demoArrivals;
        this.demoArrivals = [];
        const script: DemoBeat[] = [];
        // Arrivals spread over the first ~7 s, so it feels like people are still coming in.
        script.push(...arrivalBeats(arrivals, i => now + 1800 + i * (5200 / Math.max(1, arrivals.length - 1))));
        // Smack talk between arrivals, from whoever is in the room by then.
        for (const at of [900, 3300, 5600, 7600]) script.push({ at: now + at, kind: "talk" });
        script.push({ at: now + DEMO_COUNTDOWN_MS - 1200, kind: "call" });
        script.sort((a, b) => a.at - b.at);
        this.demoScript = script;
        this.demoStartsAt = now + DEMO_COUNTDOWN_MS;
    }

    /** Everyone in the room hears it, watchers included (they're like people who walked in). */
    private sayInLobby(playerId: string, line: string) {
        const msg = JSON.stringify({ type: "BOT_THINKING", playerId, giftId: null, line } satisfies ServerMessage);
        this.sendToWatchers(msg);
        for (const session of this.sessions.values()) {
            try { session.ws.send(msg); } catch { /* closing */ }
        }
    }

    /** A line of smack talk from a bot in the lobby (not the one who spoke last). */
    private lastLobbySpeaker: string | null = null;
    private botSmackTalk(speakerId?: string) {
        const bots = [...this.game.players.values()].filter(p => this.botActs(p.id) && p.id !== this.lastLobbySpeaker);
        const speaker = speakerId ? this.game.players.get(speakerId) : this.randomItem(bots);
        if (!speaker) return;
        this.lastLobbySpeaker = speaker.id;
        const gifts = this.game.gifts.filter(g => g.submittedById !== speaker.id);
        const target = this.randomItem([...this.game.players.values()].filter(p => p.id !== speaker.id));
        const gift = this.randomItem(gifts);
        const lines = lobbySmackLines(gift ? shortGift(gift.description) : null, target?.name ?? null);
        this.sayInLobby(speaker.id, this.randomItem(lines) ?? lines[0]);
    }

    /** One beat of a guest demo's lobby: wait for your gift, then run the countdown to the start. */
    private async runDemoLobbyStep() {
        const hostId = this.game.adminId!;
        const now = this.now();
        if (this.demoStartsAt === null) {
            // Normally your gift starts the countdown straight away (see ADD_GIFT); this catches the rest.
            if (!this.demoReadyToCount()) { await this.scheduleAlarm(); return; }
            this.planDemoCountdown(now);
        } else {
            while (this.demoScript.length > 0 && this.demoScript[0].at <= now) {
                const beat = this.demoScript.shift()!;
                if (beat.kind === "arrive") {
                    const botId = this.addDemoBot(beat.profile, true);
                    if (!beat.quiet) {
                        this.sayInLobby(botId, this.randomItem(ARRIVAL_LINES) ?? ARRIVAL_LINES[0]);
                        this.lastLobbySpeaker = botId;
                    }
                } else if (beat.kind === "talk") {
                    this.botSmackTalk();
                } else {
                    this.sayInLobby(hostId, "Everyone's here? Let's start!");
                }
            }
            if (now >= this.demoStartsAt) {
                this.demoStartsAt = null;
                this.demoScript = [];
                this.lendDemoGifts();
                this.game.startGame(this.demoTurnOrder(), hostId);
            }
        }
        this.syncTimer();
        await this.persistState();
        this.broadcastState();
        await this.scheduleAlarm();
    }

    /** When the guest demo's lobby needs its next beat. */
    private nextDemoLobbyBeat(now: number) {
        if (this.demoStartsAt === null) return now + DEMO_LOBBY_STEP_MS;
        return Math.min(this.demoScript[0]?.at ?? this.demoStartsAt, this.demoStartsAt);
    }

    private ensureHumanHasGift(humanPlayerId: string) {
        const alreadySubmitted = this.game.gifts.some((gift) => gift.submittedById === humanPlayerId);
        if (alreadySubmitted) return;

        const pick = this.randomItem(DEMO_HUMAN_GIFTS);
        this.game.addGift(pick.gift.charAt(0).toUpperCase() + pick.gift.slice(1), humanPlayerId, pick.icon, pick.wrap, { link: pick.link, photo: pick.photo });
    }

    /** `bots`: how many bots sit with you (see demoBotCount). */
    /** `boomerang`: the practice game plays boomerang mode (see GameLogic.boomerang). */
    private startDemo(requesterId: string, as: "host" | "guest" | "friends" | "hosting" = "host", bots = demoBotCount(undefined), boomerang = false) {
        if (this.game.status !== "LOBBY") {
            throw new Error("You can start demo mode only from the lobby.");
        }
        if (!this.game.players.has(requesterId)) {
            throw new Error("Player not found.");
        }
        if (!this.game.canManage(requesterId)) {
            throw new Error("Only a host or co-host can start demo mode.");
        }

        this.demoMode = true;
        this.demoStopReason = null;
        // Practice games are played by everyone at the table, the host included.
        this.game.hostPlays = true;
        // Set straight on the game (not setBoomerang): no log line, it's part of how the demo was asked for.
        this.game.boomerang = boomerang;
        if (as === "guest" || as === "friends") {
            this.startGuestDemo(requesterId, as === "friends", bots);
            return;
        }
        if (as === "hosting") {
            this.startHostingDemo(requesterId, bots);
            return;
        }

        this.ensureHumanHasGift(requesterId);
        this.addDemoBotsAndGifts(bots);
        this.game.startGame(this.demoTurnOrder(), requesterId, true, { plainStart: true });

        const requesterName = this.game.players.get(requesterId)?.name ?? "A player";
        this.game.recordEvent("DEMO_STARTED", `${requesterName} started demo mode.`, requesterId);
    }

    private async stopDemoInternal(reason: string, actorId: string | null = null) {
        if (!this.demoMode) return;

        // Ended by a move the host can still undo: keep what the undo needs to bring the practice game back.
        if (this.undo && !actorId) {
            this.undo.demo = { withFriends: this.demoWithFriends, hosting: this.demoHosting, ownerId: this.demoOwnerId, afk: [...this.demoAfk] };
        }
        this.demoMode = false;
        this.demoWithFriends = false;
        this.demoHosting = false;
        this.demoExtraBotId = null;
        this.demoAfk.clear();
        this.demoScript = [];
        this.demoOwnerId = null;
        this.demoReady.clear();
        this.demoStopReason = reason;

        const actorName = actorId ? (this.game.players.get(actorId)?.name ?? "A player") : null;
        const message = actorName
            ? `${actorName} ended the practice game.`
            : `The practice game ended. ${reason}`;
        this.game.recordEvent("DEMO_STOPPED", message, actorId);

        await this.persistState();
        this.broadcastState();
    }

    private async persistState() {
        const now = this.now();
        this.lastActivityAt = now;
        this.expiresAt = now + this.currentTtlMs();
        await this.persistMeta();
        await this.scheduleAlarm();
    }

    /** Writes the game to storage without touching the activity clock or the alarm. */
    private async persistMeta() {
        if (this.hasStoredPings && !this.game.pinged.size) {
            this.hasStoredPings = false;
            void this.ctx.storage.delete("turn_pings");
        }
        await this.ctx.storage.put("game_state", {
            game: this.game.toState(),
            playerTokens: Array.from(this.playerTokens.entries()),
            releasedSeatIds: Array.from(this.releasedSeatIds),
            reservedSeatIds: Array.from(this.reservedSeatIds),
            ...(this.seatFormerNames.size > 0 ? { seatFormerNames: Array.from(this.seatFormerNames.entries()) } : {}),
            details: this.details,
            demoMode: this.demoMode,
            demoStopReason: this.demoStopReason,
            demoWithFriends: this.demoWithFriends,
            demoHosting: this.demoHosting,
            ...(this.demoExtraBotId ? { demoExtraBotId: this.demoExtraBotId } : {}),
            ...(this.demoAfk.size > 0 ? { demoAfk: Array.from(this.demoAfk) } : {}),
            demoOwnerId: this.demoOwnerId,
            demoReady: Array.from(this.demoReady),
            ...(this.lobbyReady.size > 0 ? { lobbyReady: Array.from(this.lobbyReady) } : {}),
            // Kept through an eviction, or a wake would start the countdown over.
            ...(this.lobbyStartsAt !== null ? { lobbyStartsAt: this.lobbyStartsAt } : {}),
            hostsAwaySince: this.hostsAwaySince,
            vote: this.vote,
            undo: this.undo,
            turnTimerMs: this.turnTimerMs,
            giversOnOpen: this.giversOnOpen,
            roomStyle: this.roomStyle,
            letKnow: Array.from(this.letKnow),
            sentGiftIds: Array.from(this.sentGiftIds),
            timer: this.timer,
            meta: {
                lastActivityAt: this.lastActivityAt,
                expiresAt: this.expiresAt,
            } satisfies PersistedMeta,
        });
    }

    private async syncDemoDriver() {
        if (!this.demoMode) {
            await this.scheduleAlarm();
            return;
        }

        if (this.game.status !== "PLAYING" && this.game.status !== "FINAL_STEAL" && !this.botHostsLobby() && !this.hostingDemoLobby()) {
            await this.stopDemoInternal("The game is no longer active.");
            return;
        }

        // scheduleAlarm only books a bot turn while a human is connected and a bot is up.
        await this.scheduleAlarm();
    }

    private async runAutoTurnFromAlarm() {
        const activePlayerId = this.game.activePlayerId;
        if (!this.shouldDriveAutoTurn() || !activePlayerId) {
            // Paused (nobody is watching) or nothing to do: resumes when someone rejoins or acts.
            await this.scheduleAlarm();
            return;
        }
        if (this.now() < this.revealEndsAt() - 50) {
            // Everyone is still watching the last gift open.
            await this.scheduleAlarm();
            return;
        }

        if (!this.botActs(activePlayerId)) {
            // Away player: the other players' vote decides (or a random gift, if nobody voted).
            const hadVote = this.vote !== null;
            this.syncVote();
            // Everyone voted while the last gift was opening: settle it now that it's open.
            if (await this.resolveVoteIfEveryoneVoted()) return;
            if (this.vote && this.now() < this.vote.endsAt && this.eligibleVoters().length > 0) {
                if (!hadVote) {
                    await this.persistMeta();
                    this.broadcastState();
                }
                await this.scheduleAlarm();
                return;
            }
            await this.resolveVote();
            return;
        } else {
            // A demo bot: think out loud first (one thought per alarm), then move.
            const turnKey = this.botTurnKey();
            if (this.botPlan?.turnKey !== turnKey) {
                const final = this.game.status === "FINAL_STEAL";
                const decision = planBotTurn({
                    botId: activePlayerId,
                    gifts: this.game.gifts,
                    stealable: this.game.gifts.filter(g => this.game.isStealable(activePlayerId, g)),
                    wrapped: final ? [] : this.game.unwrappable(activePlayerId),
                    final,
                    wayBack: final && !!this.game.reversePass,
                    nameOf: id => this.game.players.get(id ?? "")?.name ?? "someone",
                    stealsPerGift: this.game.stealsPerGift,
                });
                this.botPlan = { turnKey, decision, next: 0, at: 0 };
            }
            const plan = this.botPlan!;
            if (plan.at && this.now() < plan.at - 50) {
                // Woken early (a presence check, say): let the last thought have its moment.
                await this.scheduleAlarm();
                return;
            }
            const thought = plan.decision.ponder[plan.next];
            if (thought) {
                plan.next++;
                const [lo, hi] = DEMO_THOUGHT_MS;
                plan.at = this.now() + lo + Math.random() * (hi - lo);
                const last = plan.next === plan.decision.ponder.length;
                // A wrapped gift it's only looking at (not its pick) sometimes gets picked up and shaken,
                // which takes a moment longer.
                const wrappedGift = this.game.gifts.some(g => g.id === thought.giftId && !g.isUnwrapped && !g.ownerId);
                const shake = wrappedGift && !last && Math.random() < BOT_SHAKE_CHANCE;
                if (shake) plan.at += BOT_SHAKE_MS;
                // A heavy one: it strains at it, for everyone to see (as a person shaking it does).
                const heavy = shake && thought.giftId ? (() => { try { return this.game.shakeGift(activePlayerId, thought.giftId).weight === "heavy"; } catch { return false; } })() : false;
                const seller = thought.giftId && this.game.pinged.get(thought.giftId);
                const line = botThoughtLine(thought, seller ? this.game.players.get(seller)?.name : undefined, last);
                const msg = JSON.stringify({
                    type: "BOT_THINKING", playerId: activePlayerId, giftId: thought.giftId, line,
                    nextMs: Math.round(plan.at - this.now()),
                    ...(shake ? { shake: true as const } : {}),
                    ...(heavy ? { heavy: true as const } : {}),
                    ...(last ? { act: plan.decision.kind } : {}),
                } satisfies ServerMessage);
                this.sendToWatchers(msg);
                for (const session of this.sessions.values()) {
                    try { session.ws.send(msg); } catch { /* closing: it'll catch up */ }
                }
                await this.scheduleAlarm();
                return;
            }
            this.botPlan = null;
            const d = plan.decision;
            this.withUndo(() => {
                if (d.kind === "keep") {
                    this.game.passFinalSteal(activePlayerId);
                } else if (d.kind === "steal" && this.game.gifts.some(g => g.id === d.giftId && this.game.isStealable(activePlayerId, g))) {
                    this.game.stealGift(activePlayerId, d.giftId);
                } else if (this.game.status === "FINAL_STEAL") {
                    this.game.passFinalSteal(activePlayerId);
                } else {
                    // Its pick went away somehow: any wrapped gift, else anything it may steal.
                    const wrapped = this.game.unwrappable(activePlayerId);
                    const target = wrapped.find(g => g.id === d.giftId) ?? (wrapped.length ? this.randomItem(wrapped) : undefined);
                    if (target) this.game.unwrapGift(activePlayerId, target.id);
                    else {
                        const stealable = this.game.gifts.filter(g => this.game.isStealable(activePlayerId, g));
                        if (stealable.length) this.game.stealGift(activePlayerId, this.randomItem(stealable).id);
                    }
                }
            });
        }

        this.syncVote();
        this.syncTimer();
        await this.persistState();
        this.broadcastState();
        await this.syncDemoDriver();
    }

    async handleAction(ws: WebSocket, action: any) {
        let playerId: string | undefined = this.findPlayerIdBySocket(ws);
        if (playerId) {
            this.touchSession(playerId);
        }

        try {
            const requiresBoundSession = new Set([
                "START_GAME",
                "FORCE_START",
                "SET_READY",
                "START_DEMO",
                "SET_HOST_PLAYS",
                "STOP_DEMO",
                "DEMO_BOT_AFK",
                "DEMO_ME_NEXT",
                "DEMO_READY",
                "DEMO_START_NOW",
                "SET_CO_ADMIN",
                "RELEASE_SEAT",
                "FORCE_NEXT_TURN",
                "DEFER_TURN",
                "SET_AUTO_PLAY",
                "REMOVE_PLAYER",
                "VOTE",
                "UNDO",
                "SEAT_LINK",
                "RENAME",
                "SET_LOOK",
                "ADD_SEAT",
                "LEAVE_LOBBY",
                "SUGGEST_ICON",
                "SUGGEST_WRAP",
                "PREVIEW_LINK",
                "SHAKE",
                "SET_DETAILS",
                "EDIT_DETAILS",
                "SET_TURN_TIMER",
                "SET_GIVERS_ON_OPEN",
                "SET_ROOM_STYLE",
                "SET_BOOMERANG",
                "SET_NO_OWN_GIFT",
                "SET_STEALS_PER_GIFT",
                "EXPORT_BACKUP",
                "IMPORT_BACKUP",
                "LET_KNOW",
                "MARK_SENT",
                "TIMER_ADD",
                "TIMER_PAUSE",
                "PICK_NOW",
                "FORCE_END_GAME",
                "ADD_GIFT",
                "UPDATE_GIFT",
                "REMOVE_GIFT",
                "UNWRAP",
                "STEAL",
                "PASS"
            ]);
            if (requiresBoundSession.has(action?.type) && !playerId) {
                throw new GameError("SESSION_ENDED", "Your connection to this game ended. Rejoin the game.");
            }

            switch (action.type) {
                case "WATCH": {
                    const protocol = typeof action.protocol === "number" ? action.protocol : 1;
                    if (protocol < MIN_CLIENT_PROTOCOL) {
                        throw new GameError("UPDATE_REQUIRED", "This game has a new version. The page reloads now.");
                    }
                    if (this.game.players.size === 0) {
                        throw new GameError("NO_SUCH_GAME", "There is no game with that code. Check the code with the host, or ask the host for the invite link.");
                    }
                    if (playerId) throw new Error("You are playing in this game already.");
                    if (this.watchers.size >= MAX_WATCHERS) {
                        throw new GameError("GAME_FULL", `Too many people are watching this game right now (${MAX_WATCHERS}). Try again later.`);
                    }
                    this.watchers.add(ws);
                    ws.serializeAttachment({ watcher: true, joinedAt: this.now() } satisfies SocketAttachment);
                    this.send(ws, { type: "WATCHING" });
                    this.send(ws, { type: "STATE_UPDATE", state: this.stateFor(null) });
                    const poses = [...this.restPoses.values()].filter(pose => {
                        const gift = this.game.gifts.find(g => g.id === pose.id);
                        return gift && !gift.isUnwrapped && !gift.ownerId;
                    });
                    if (poses.length) this.send(ws, { type: "POSES", poses });
                    return;
                }
                case "JOIN": {
                    // Pages from before protocol numbers were sent speak protocol 1.
                    const protocol = typeof action.protocol === "number" ? action.protocol : 1;
                    if (protocol < MIN_CLIENT_PROTOCOL) {
                        throw new GameError("UPDATE_REQUIRED", "This game has a new version. The page reloads now.");
                    }
                    if (action.intent === "join" && this.game.players.size === 0) {
                        // A typo'd code would otherwise quietly create an empty game with you as its host.
                        throw new GameError("NO_SUCH_GAME", "There is no game with that code. Check the code with the host, or ask the host for the invite link.");
                    }
                    const rawName = typeof action.name === "string" ? action.name : "";
                    const requestedToken = typeof action.playerToken === "string" ? action.playerToken.trim() : "";
                    const tokenPlayerId = requestedToken ? this.findPlayerIdByToken(requestedToken) : undefined;
                    // A personal link carries only the token: the seat it belongs to supplies the name.
                    const requestedName = sanitizePlayerName(rawName)
                        || (tokenPlayerId ? sanitizePlayerName(this.game.players.get(tokenPlayerId)?.name ?? "") : "");
                    if (!requestedName) {
                        throw requestedToken
                            ? new GameError("LINK_INVALID", "That personal link does not work now (it is old, or the host made a new one). Ask the host for a new link.")
                            : new GameError("NAME_REQUIRED", "Type your name to join.");
                    }

                    // Check if player name already exists to allow safe re-joining.
                    // We reject joining as a currently connected player from another tab/device.
                    let existingPlayerId: string | undefined;
                    const normalizedName = requestedName.toLowerCase();
                    for (const [id, p] of this.game.players) {
                        const existing = sanitizePlayerName(p.name).toLowerCase();
                        if (existing === normalizedName) {
                            existingPlayerId = id;
                            break;
                        }
                    }

                    const tokenOwner = tokenPlayerId ? this.game.players.get(tokenPlayerId) : undefined;
                    const tokenNameMatches = !!tokenOwner && this.seatNames(tokenPlayerId!).includes(normalizedName);

                    if (tokenPlayerId && tokenOwner && (tokenNameMatches || this.game.status !== "LOBBY")) {
                        // Mid-game, a valid token always means "my seat", even if the name was retyped.
                        playerId = tokenPlayerId;
                        const existingSession = this.sessions.get(playerId);
                        if (existingSession && existingSession.ws !== ws) {
                            this.kickSocket(existingSession.ws, CloseCode.REPLACED, "Opened on another device");
                        }
                        // Claiming a saved seat: from now on they say for themselves when they're ready.
                        if (this.reservedSeatIds.delete(playerId)) this.lobbyReady.delete(playerId);
                        // Logged by the seat's name now (the page may still send one it had before).
                        const seatName = tokenOwner.name;
                        console.log(`Player token re-joined: ${seatName} (${playerId})`);
                        this.noteRejoin(playerId, seatName, !!existingSession);
                    } else if (existingPlayerId) {
                        if (this.reservedSeatIds.has(existingPlayerId)) {
                            throw new GameError("NAME_RESERVED", "The host saved that name for a player. If you are that player, open the personal link from the host.");
                        }
                        const existingSession = this.sessions.get(existingPlayerId);
                        if (!this.releasedSeatIds.has(existingPlayerId)) {
                            // A seat is only ever retaken with its personal link (the token), so nobody
                            // can take over someone else's seat (or the host's) just by typing the name.
                            throw this.game.status === "LOBBY"
                                ? new GameError("NAME_TAKEN", "A player in this game already uses that name. If that player is you, open your personal link (the host can send it). If not, pick a different name.")
                                : new GameError("NAME_PLAYING", "A player with that name is already playing. If that player is you, use your first device, or open your personal link (the host can send it).");
                        }
                        this.releasedSeatIds.delete(existingPlayerId);
                        if (existingSession && existingSession.ws !== ws) {
                            const lastSeen = this.socketLastSeen(existingSession.ws, existingSession.lastSeen);
                            const isStale = this.now() - lastSeen > STALE_SESSION_MS;
                            if (!isStale) {
                                throw new GameError("NAME_CONNECTED", "A player with that name is already connected. Pick a different name.");
                            }
                            this.kickSocket(existingSession.ws, CloseCode.REPLACED, "Opened on another device");
                        }
                        playerId = existingPlayerId;
                        // Taken without a token (lobby takeover, stale session, released seat): issue a
                        // new token so whoever held the old one can't use it to grab the seat later.
                        this.playerTokens.delete(playerId);
                        console.log(`Player re-joined: ${requestedName} (${playerId})`);
                        this.noteRejoin(playerId, requestedName, !!existingSession);
                    } else {
                        if (this.game.status !== "LOBBY") {
                            throw new GameError("GAME_STARTED", "This game started already, so you cannot join with a name. Ask the host to add you as a late arrival (in Host tools). The host then sends you your personal link.");
                        }
                        if (this.game.players.size >= MAX_PLAYERS) {
                            throw new GameError("GAME_FULL", `This game is full (${MAX_PLAYERS} players), so you cannot join.`);
                        }
                        playerId = crypto.randomUUID();
                        // Whoever creates the game hosts it, and may choose to run it without playing.
                        const creating = this.game.players.size === 0;
                        this.game.addPlayer(playerId, requestedName);
                        if (creating && action.intent === "create" && action.hostPlays === false) this.game.hostPlays = false;
                        console.log(`Player joined: ${requestedName} (${playerId})`);
                        this.game.recordEvent("JOINED", `${requestedName} joined the game.`, playerId);
                        this.pauseDemoCountdown(requestedName);
                    }

                    if (!this.playerTokens.has(playerId)) {
                        this.playerTokens.set(playerId, this.generatePlayerToken());
                    }
                    const playerToken = this.playerTokens.get(playerId)!;

                    // Update sessions Map
                    for (const [id, socket] of this.sessions) {
                        if (socket.ws === ws && id !== playerId) {
                            this.sessions.delete(id);
                        }
                    }
                    this.sessions.set(playerId, { ws, lastSeen: this.now() });
                    ws.serializeAttachment({ playerId, joinedAt: this.now() } satisfies SocketAttachment);
                    this.send(ws, { type: "JOINED", playerId, playerToken, name: this.game.players.get(playerId)?.name ?? requestedName });
                    const poses = [...this.restPoses.values()].filter(pose => {
                        const gift = this.game.gifts.find(g => g.id === pose.id);
                        return gift && !gift.isUnwrapped && !gift.ownerId;
                    });
                    if (poses.length) this.send(ws, { type: "POSES", poses });
                    if (this.game.players.get(playerId)?.autoPlay) {
                        // Welcome back: they play their own turns again.
                        this.game.setAutoPlay(playerId, playerId, false);
                    }
                    await this.checkHostPresence();
                    if (this.timer && this.timer.pausedRemaining === null && this.timer.deadline <= this.now()) {
                        // It ran out while nobody was here: give the turn a fresh clock instead of skipping it.
                        this.timer.deadline = this.now() + this.turnLimitMs();
                    }
                    break;
                }
                case "PING":
                    if (playerId) {
                        this.touchSession(playerId);
                    }
                    // No state changes to broadcast for heartbeat.
                    return;
                case "START_GAME":
                    if (playerId) {
                        // Real games start by themselves once everyone is ready; this starts one without
                        // waiting out the countdown (practice games with bots start this way too).
                        const waitingOn = this.notReadyIds().map(id => this.game.players.get(id)?.name ?? "A player");
                        this.game.startGame(action.turnOrder, playerId, false, { waitingOn });
                        this.lobbyReady.clear();
                        console.log("Game started!");
                    }
                    break;
                case "FORCE_START":
                    if (playerId) {
                        this.game.startGame(action.turnOrder, playerId, true);
                        this.lobbyReady.clear();
                        console.log("Game force-started!");
                    }
                    break;
                case "SET_HOST_PLAYS":
                    if (playerId) {
                        // A practice host can try either way; in the other demos a bot hosts, or there is no lobby.
                        if (this.demoMode && !this.hostingDemoLobby()) throw new Error("In this practice game, the host always plays.");
                        const hostPlayed = this.game.hostPlays;
                        this.game.setHostPlays(playerId, action.plays !== false);
                        if (this.hostingDemoLobby() && hostPlayed !== this.game.hostPlays) this.keepHostingDemoTableSize();
                        if (this.game.adminId) this.lobbyReady.delete(this.game.adminId);
                    }
                    break;
                case "START_DEMO":
                    if (playerId) {
                        this.startDemo(playerId, action.as === "guest" || action.as === "friends" || action.as === "hosting" ? action.as : "host", demoBotCount(action.seats), action.boomerang === true);
                        console.log("Demo mode started!");
                    }
                    break;
                case "STOP_DEMO":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) {
                            throw new Error("Only a host or co-host can stop demo mode.");
                        }
                        // Undoing back into a bot turn would stall (bots only move in demo mode).
                        this.undo = null;
                        // Bots can't take turns without autoplay, so stopping a running demo ends it.
                        if (this.game.status === "PLAYING" || this.game.status === "FINAL_STEAL") {
                            this.game.forceEndGame(playerId);
                        }
                        await this.stopDemoInternal("The practice game was ended.", playerId);
                        return;
                    }
                    break;
                case "SET_CO_ADMIN":
                    if (playerId) {
                        this.game.setCoAdmin(playerId, action.targetPlayerId, !!action.enabled);
                    }
                    break;
                case "RELEASE_SEAT":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) {
                            throw new Error("Only a host or co-host can release seats.");
                        }
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : "";
                        if (!targetPlayerId || !this.game.players.has(targetPlayerId)) {
                            throw new Error("Player not found");
                        }
                        if (targetPlayerId === playerId) {
                            throw new Error("You cannot release your own seat.");
                        }
                        if (this.isBotPlayer(targetPlayerId)) {
                            throw new Error("You cannot release a bot's seat.");
                        }
                        if (targetPlayerId === this.game.adminId) {
                            throw new Error("Only the host's own device can reclaim the host seat.");
                        }
                        const actorName = this.game.players.get(playerId)?.name ?? "Admin";
                        const targetName = this.game.players.get(targetPlayerId)?.name ?? "Player";
                        // The next person to join with this name takes the seat; the old device's
                        // token stops working so it can't snatch the seat back.
                        this.releasedSeatIds.add(targetPlayerId);
                        // No longer saved for someone either, or nobody could take it by name.
                        this.reservedSeatIds.delete(targetPlayerId);
                        this.playerTokens.delete(targetPlayerId);
                        this.seatFormerNames.delete(targetPlayerId);
                        this.game.recordEvent("SEAT_RELEASED", `${actorName} released ${targetName}'s seat.`, playerId);
                        const targetSession = this.sessions.get(targetPlayerId);
                        if (targetSession) {
                            this.kickSocket(targetSession.ws, CloseCode.SEAT_RELEASED, "Seat released");
                            this.sessions.delete(targetPlayerId);
                        }
                    }
                    break;
                case "FORCE_NEXT_TURN":
                    if (playerId) {
                        const id = playerId;
                        this.withUndo(() => this.game.forceAdvanceTurn(id));
                    }
                    break;
                case "DEFER_TURN":
                    if (playerId) {
                        if (typeof action.targetPlayerId === "string" && action.targetPlayerId !== this.game.activePlayerId) {
                            throw new Error("The turn changed before your action arrived.");
                        }
                        const id = playerId;
                        this.withUndo(() => this.game.deferTurn(id, this.turnIsStuck()));
                    }
                    break;
                case "SUGGEST_ICON":
                    if (playerId) {
                        // Only while gifts are being added; capped per player so it can't run up a bill.
                        if (this.game.status !== "LOBBY" && this.game.status !== "PLAYING") return;
                        const description = typeof action.description === "string" ? action.description.slice(0, 200) : "";
                        const key = aiIconKey(description);
                        if (!key) return;
                        let icons = this.aiIconCache.get(key);
                        if (icons === undefined) {
                            const asks = this.aiIconAsks.get(playerId) ?? 0;
                            if (asks >= 25) return;
                            this.aiIconAsks.set(playerId, asks + 1);
                            icons = await suggestIconsWithAi(this.env, description, () => takeAiBudget(this.env));
                            this.aiIconCache.set(key, icons);
                        }
                        this.send(ws, { type: "ICON_SUGGESTION", description, icons });
                    }
                    return;
                case "SUGGEST_WRAP":
                    if (playerId) {
                        // Same rules as the icon: while gifts are being added, and counted against the same cap.
                        if (this.game.status !== "LOBBY" && this.game.status !== "PLAYING") return;
                        const description = typeof action.description === "string" ? action.description.slice(0, 200) : "";
                        const key = aiIconKey(description);
                        if (!key) return;
                        let wrap = this.aiWrapCache.get(key);
                        if (wrap === undefined) {
                            const asks = this.aiIconAsks.get(playerId) ?? 0;
                            if (asks >= 25) return;
                            this.aiIconAsks.set(playerId, asks + 1);
                            wrap = await suggestWrapWithAi(this.env, description, () => takeAiBudget(this.env));
                            this.aiWrapCache.set(key, wrap);
                        }
                        this.send(ws, { type: "WRAP_SUGGESTION", description, wrap });
                    }
                    return;
                case "PREVIEW_LINK":
                    if (playerId) {
                        // Like the suggestions: only while gifts are being added, capped per player, and the
                        // answer goes to the asker alone (nothing about it is saved in the game).
                        if (this.game.status !== "LOBBY") return;
                        const url = sanitizeProductLink(action.url);
                        if (!url) return;
                        // This game's own memory first, then the site-wide cache; only then the shop itself.
                        let preview = this.linkPreviews.get(url) ?? await readLinkCache(this.env, url) ?? undefined;
                        if (!preview) {
                            const asks = this.linkPreviewAsks.get(playerId) ?? 0;
                            if (asks >= 30) return;
                            this.linkPreviewAsks.set(playerId, asks + 1);
                            // Pages our parser can't fully read get a second look from Clairic (capped daily, like all AI).
                            preview = await fetchLinkPreview(url, fetch, this.env.AI
                                ? async (html, pageUrl) => (await takeAiBudget(this.env)) ? extractProduct(this.env.AI, html, pageUrl) : { title: null, photo: null }
                                : undefined);
                            await writeLinkCache(this.env, url, preview);
                        }
                        if (this.linkPreviews.size > 200) this.linkPreviews.clear();
                        this.linkPreviews.set(url, preview);
                        this.send(ws, { type: "LINK_PREVIEW", url, title: preview.title, photo: preview.photo, ...(preview.wrap ? { wrap: preview.wrap } : {}) });
                    }
                    return;
                case "SHAKE":
                    if (playerId) {
                        const giftId = typeof action.giftId === "string" ? action.giftId : "";
                        // A shake a second is plenty (and keeps a held-down button from flooding everyone).
                        const now = this.now();
                        if (now - (this.lastShakeAt.get(playerId) ?? 0) < 900) return;
                        this.lastShakeAt.set(playerId, now);
                        const { weight, sound } = this.game.shakeGift(playerId, giftId);
                        const shape = this.game.gifts.find(g => g.id === giftId)?.wrap?.shape;
                        this.send(ws, { type: "SHAKE_RESULT", giftId, weight, sound, line: shakeLine(weight, giftId, shape, sound) });
                        // Everyone sees it wobble (like across the room), and a heavy one, the shaker strain
                        // at it; but only the shaker feels it (and hears what's inside).
                        const shaken = { type: "GIFT_SHAKEN", giftId, playerId, ...(weight === "heavy" ? { heavy: true as const } : {}) } satisfies ServerMessage;
                        this.sendToWatchers(JSON.stringify(shaken));
                        for (const session of this.sessions.values()) {
                            if (session.ws === ws) continue;
                            try {
                                this.send(session.ws, shaken);
                            } catch {
                                // A socket that's closing: it'll get the next state when it's back.
                            }
                        }
                    }
                    return;
                case "SET_READY":
                    if (playerId) {
                        if (this.demoMode && !this.hostingDemoLobby()) throw new Error("There's nothing to be ready for here.");
                        if (this.game.status !== "LOBBY") throw new Error("The game has already started.");
                        if (action.ready === false) this.lobbyReady.delete(playerId);
                        else if (!this.game.isGifter(playerId)) {
                            // A host who's only hosting has no gift; they say they're ready to run it.
                            if (playerId !== this.game.adminId) throw new Error("There's nothing to be ready for here.");
                            this.lobbyReady.add(playerId);
                        } else {
                            if (!this.game.gifts.some(g => g.submittedById === playerId)) throw new Error("Add your gift first, then say you're ready.");
                            this.lobbyReady.add(playerId);
                        }
                    }
                    break;
                case "DEMO_BOT_AFK":
                    if (playerId) this.setBotAfk(playerId, typeof action.targetPlayerId === "string" ? action.targetPlayerId : "", action.afk !== false);
                    break;
                case "DEMO_ME_NEXT":
                    // Practice: the host jumps the line, to play next (quietly: nobody else is told).
                    if (playerId) {
                        if (!this.demoMode || playerId !== this.game.adminId) throw new Error("Only the host of a practice game can do that.");
                        this.game.moveUpNext(playerId);
                        // An undo puts back the turn order from before the last move: make the same
                        // jump there, so undoing that move doesn't also undo this.
                        if (this.undo) this.game.moveUpNextInSnapshot(this.undo.snapshot, playerId);
                    }
                    break;
                case "DEMO_READY":
                    if (playerId) {
                        if (!this.botHostsLobby() || !this.demoWithFriends) throw new Error("There's nothing to be ready for here.");
                        if (this.demoCountdownRunning()) throw new Error("The game starts in a moment.");
                        if (action.ready === false) this.demoReady.delete(playerId);
                        else {
                            if (!this.game.gifts.some(g => g.submittedById === playerId)) throw new Error("Add your gift first, then say you're ready.");
                            this.demoReady.add(playerId);
                            if (this.demoReadyToCount()) this.planDemoCountdown(this.now());
                        }
                    }
                    break;
                case "DEMO_START_NOW":
                    if (playerId) {
                        if (!this.botHostsLobby() || !this.canSkipDemoWait(playerId)) throw new Error("Only whoever set up this demo can start it without waiting.");
                        if (!this.demoCountdownRunning()) {
                            const name = this.game.players.get(playerId)?.name ?? "Someone";
                            this.game.recordEvent("DEMO_STARTED", `${name} said not to wait.`, playerId);
                            this.planDemoCountdown(this.now());
                        }
                    }
                    break;
                case "LEAVE_LOBBY":
                    if (playerId && this.game.status === "LOBBY" && playerId !== this.game.adminId) {
                        this.demoReady.delete(playerId);
                        this.lobbyReady.delete(playerId);
                        this.game.leaveLobby(playerId);
                        this.playerTokens.delete(playerId);
                        this.reservedSeatIds.delete(playerId);
                        this.seatFormerNames.delete(playerId);
                        // Their socket closes right after; nothing more to send it. It forgets the seat
                        // too, or waking from hibernation would hand the gone seat back to it.
                        this.sessions.delete(playerId);
                        try { ws.serializeAttachment(null); } catch { /* closing */ }
                    }
                    break;
                case "ADD_SEAT":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can add players.");
                        const seatName = sanitizePlayerName(action.name);
                        if (!seatName) throw new Error("Name is required");
                        const taken = Array.from(this.game.players.values())
                            .some(p => sanitizePlayerName(p.name).toLowerCase() === seatName.toLowerCase());
                        if (taken) throw new Error("Someone in this game already has that name.");
                        if (this.game.players.size >= MAX_PLAYERS) throw new Error(`This game is full (${MAX_PLAYERS} players), so you cannot add a player.`);
                        const seatId = crypto.randomUUID();
                        const late = this.game.status !== "LOBBY";
                        if (late) {
                            this.game.addLatePlayer(seatId, seatName, typeof action.gift === "string" ? action.gift : "", action.icon, action.wrap);
                            // An undo puts back the gifts and turn order from before the last move, so
                            // after a late arrival it would take away their gift and their turn.
                            this.undo = null;
                        } else this.game.addPlayer(seatId, seatName);
                        const token = this.generatePlayerToken();
                        this.playerTokens.set(seatId, token);
                        this.reservedSeatIds.add(seatId);
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        this.game.recordEvent("JOINED", late
                            ? `${actorName} added ${seatName}, who arrived late with a gift. ${seatName} plays after everyone else.`
                            : `${actorName} saved a seat for ${seatName}.`, playerId);
                        // Optional in the lobby: the host enters their gift too (e.g. for someone who won't use the app until game time).
                        if (!late && sanitizeGiftDescription(action.gift)) this.game.addGift(action.gift, seatId, action.icon, action.wrap);
                        // Hand the host the new seat's link straight away so they can send it.
                        this.send(ws, { type: "SEAT_LINK", playerId: seatId, token });
                    }
                    break;
                case "SET_DETAILS":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can change the game details.");
                        // Only the fields sent change (an older page never sends the topic, so it's kept).
                        const next: GameDetails = {
                            budget: sanitizeBudget(action.budget),
                            notes: sanitizeNotes(action.notes),
                            topic: action.topic === undefined ? this.details.topic : sanitizeTopic(action.topic),
                        };
                        if (DETAILS_FIELDS.every(field => next[field] === this.details[field])) return;
                        const before = this.details;
                        this.details = next;
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        for (const field of DETAILS_FIELDS) {
                            if (before[field] !== next[field]) this.game.recordEvent("GIFT_UPDATED", detailsChangeLine(actorName, field, before[field], next[field]), playerId);
                        }
                    }
                    break;
                case "EDIT_DETAILS":
                    if (playerId) {
                        // Live editing: each field syncs as a host types, and others see who's typing where.
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can change the game details.");
                        const field = DETAILS_FIELDS.find(f => f === action.field);
                        if (!field) throw new Error("Game details: unknown field");
                        const clean = DETAILS_SANITIZERS[field];
                        const current = this.detailsEditors[field];
                        if (typeof action.value === "string") {
                            this.details = { ...this.details, [field]: clean(action.value) };
                        }
                        if (action.editing) {
                            this.detailsEditors[field] = {
                                playerId,
                                until: this.now() + DETAILS_EDITING_TTL_MS,
                                startValue: current?.playerId === playerId ? current.startValue : this.details[field],
                            };
                        } else {
                            if (current?.playerId === playerId) delete this.detailsEditors[field];
                            // One log line per editing session, not one per keystroke.
                            const startValue = current?.playerId === playerId ? current.startValue : null;
                            if (startValue !== null && startValue !== this.details[field]) {
                                const actorName = this.game.players.get(playerId)?.name ?? "The host";
                                this.game.recordEvent("GIFT_UPDATED", detailsChangeLine(actorName, field, startValue, this.details[field]), playerId);
                            }
                        }
                    }
                    break;
                case "SET_TURN_TIMER":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can change the turn timer.");
                        const limitMs = Number(action.limitMs);
                        if (!(TURN_TIMER_OPTIONS_MS as readonly number[]).includes(limitMs)) throw new Error("That turn time is not available.");
                        if (limitMs === this.turnTimerMs) return;
                        this.turnTimerMs = limitMs;
                        this.timer = null; // the current turn starts over with the new limit
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        this.game.recordEvent("TIMER_CHANGED", limitMs
                            ? `${actorName} set turns to ${limitMs / 60_000} minute${limitMs === 60_000 ? "" : "s"}.`
                            : `${actorName} turned the turn timer off.`, playerId);
                    }
                    break;
                case "SET_STEALS_PER_GIFT":
                    if (playerId) {
                        if (!this.game.setStealsPerGift(action.steals, playerId)) return;
                        const n = this.game.stealsPerGift;
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        this.game.recordEvent("GIFT_UPDATED", `${actorName} set gifts to lock after ${n} steal${n === 1 ? "" : "s"}.`, playerId);
                    }
                    break;
                case "LET_KNOW":
                    if (playerId) {
                        // The giver tells the winner they'll be in touch, or the winner tells the giver
                        // they got the message. Private to the two of them: never logged.
                        if (this.game.status !== "ENDED") throw new Error("You can let them know once the game is over.");
                        const gift = this.game.gifts.find(g => g.id === action.giftId);
                        const giver = gift?.submittedById ?? null;
                        const winner = gift?.ownerId ?? null;
                        if (!gift || !giver || !winner || giver === winner || !this.game.players.has(giver) || !this.game.players.has(winner)) {
                            throw new Error("There's nobody to let know about that gift.");
                        }
                        if (playerId !== giver && playerId !== winner) throw new Error("Only whoever brought that gift, or took it home, can let the other know.");
                        const key = letKnowKey(gift.id, playerId, playerId === giver ? winner : giver);
                        if (this.letKnow.has(key)) return;
                        this.letKnow.add(key);
                    }
                    break;
                case "MARK_SENT":
                    if (playerId) {
                        if (this.game.status !== "ENDED") throw new Error("Gifts are sent once the game is over.");
                        const gift = this.game.gifts.find(g => g.id === action.giftId);
                        if (!gift || gift.submittedById !== playerId) throw new Error("You can only mark a gift you brought as sent.");
                        if (action.sent === false) this.sentGiftIds.delete(gift.id);
                        else this.sentGiftIds.add(gift.id);
                    }
                    break;
                case "SET_BOOMERANG":
                    if (playerId) {
                        if (!this.game.setBoomerang(action.on === true, playerId)) return;
                    }
                    break;
                case "SET_NO_OWN_GIFT":
                    if (playerId) {
                        if (!this.game.setNoOwnGift(action.on === true, playerId)) return;
                    }
                    break;
                case "SET_ROOM_STYLE":
                    if (!playerId || !this.game.canManage(playerId)) throw new Error("Only a host or co-host can change the room.");
                    if (this.game.status === "ENDED") throw new Error("The game has ended.");
                    if (!isRoomStyle(action.style)) throw new Error("Choose one of the available table backgrounds.");
                    if (action.style === this.roomStyle) return;
                    this.roomStyle = action.style;
                    break;
                case "SET_GIVERS_ON_OPEN":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can change when givers are named.");
                        const on = action.on === true;
                        if (on === this.giversOnOpen) return;
                        this.giversOnOpen = on;
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        this.game.recordEvent("GIFT_UPDATED", on
                            ? `${actorName} set it to say who brought each gift when it's opened.`
                            : `${actorName} set it to keep who brought each gift secret until the end.`, playerId);
                    }
                    break;
                case "EXPORT_BACKUP":
                    if (playerId) {
                        this.requireBackupHost(playerId, "download a backup");
                        // Only to the host who asked: it holds every gift's secrets.
                        this.send(ws, { type: "BACKUP", backup: buildBackup(this) });
                    }
                    return;
                case "IMPORT_BACKUP":
                    if (playerId) {
                        this.requireBackupHost(playerId, "restore a backup");
                        // The restorer becomes the host of the restored game, so a co-host can't use it to
                        // take over: they restore into a new game instead (where they're the host anyway).
                        if (playerId !== this.game.adminId) throw new Error("Only the host can restore a backup into this game. Co-hosts can restore it into a new game.");
                        if (action.confirm !== true) throw new Error("Restoring a backup replaces this whole game. Confirm it, then try again.");
                        const restored = parseBackup(action.backup, { importerId: playerId, importerName: this.game.players.get(playerId)?.name ?? "" });
                        await this.restoreFromBackup(restored, playerId, ws);
                    }
                    break;
                case "TIMER_ADD":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can add time.");
                        const timer = this.requireCurrentTimer(action.turnKey);
                        // Up to 30 minutes left, so a stuck button can't freeze the game for hours.
                        const cap = 30 * 60_000;
                        if (timer.pausedRemaining !== null) timer.pausedRemaining = Math.min(cap, timer.pausedRemaining + TURN_TIMER_EXTEND_MS);
                        else timer.deadline = Math.min(this.now() + cap, timer.deadline + TURN_TIMER_EXTEND_MS);
                    }
                    break;
                case "TIMER_PAUSE":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can pause the timer.");
                        const timer = this.requireCurrentTimer(action.turnKey);
                        if (action.paused && timer.pausedRemaining === null) {
                            timer.pausedRemaining = Math.max(0, timer.deadline - this.now());
                        } else if (!action.paused && timer.pausedRemaining !== null) {
                            timer.deadline = this.now() + timer.pausedRemaining;
                            timer.pausedRemaining = null;
                        }
                    }
                    break;
                case "PICK_NOW":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can pick for a player.");
                        if (typeof action.targetPlayerId !== "string" || action.targetPlayerId !== this.game.activePlayerId
                            || action.turnStartedAt !== this.game.turnStartedAt) {
                            throw new Error("The turn changed before your action arrived.");
                        }
                        if (this.vote) {
                            // An away player's turn: settle it with whatever votes are in.
                            await this.resolveVote();
                            return;
                        }
                        const actorName = this.game.players.get(playerId)?.name ?? "The host";
                        const targetName = this.game.players.get(action.targetPlayerId)?.name ?? "the player";
                        this.withUndo(() => {
                            this.game.recordEvent("TIMED_OUT", `${actorName} picked for ${targetName}.`, playerId);
                            this.game.playForActivePlayer();
                        });
                    }
                    break;
                case "SEAT_LINK":
                    if (playerId) {
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : playerId;
                        const target = this.game.players.get(targetPlayerId);
                        if (!target || target.isBot) throw new Error("Player not found");
                        const isSelf = targetPlayerId === playerId;
                        if (!isSelf && !this.game.canManage(playerId)) {
                            throw new Error("Only a host or co-host can get another player's link.");
                        }
                        if (!isSelf && this.game.standInIds.has(playerId)) {
                            // Promoted automatically, not picked by the host: no access to other people's identities.
                            throw new Error("Only the host, or a co-host that the host chose, can get another player's link.");
                        }
                        if (!isSelf && targetPlayerId === this.game.adminId && playerId !== this.game.adminId) {
                            throw new Error("Only the host can get the host's link.");
                        }
                        let token = this.playerTokens.get(targetPlayerId);
                        const regenerate = !!action.regenerate || !token;
                        if (regenerate) {
                            // The old link (and any device still using it) stops working.
                            token = this.generatePlayerToken();
                            this.playerTokens.set(targetPlayerId, token);
                            this.releasedSeatIds.delete(targetPlayerId);
                            const targetSession = this.sessions.get(targetPlayerId);
                            if (targetSession && !isSelf) {
                                this.sessions.delete(targetPlayerId);
                                this.kickSocket(targetSession.ws, CloseCode.LINK_REPLACED, "Personal link replaced");
                            }
                            if (action.regenerate) {
                                const actorName = this.game.players.get(playerId)?.name ?? "A host";
                                this.game.recordEvent("SEAT_RELEASED", isSelf
                                    ? `${actorName} made a new personal link.`
                                    : `${actorName} made a new personal link for ${target.name}.`, playerId);
                            }
                        }
                        this.send(ws, { type: "SEAT_LINK", playerId: targetPlayerId, token: token! });
                        if (!regenerate) return; // nothing changed for anyone else
                    }
                    break;
                case "RENAME":
                    if (playerId) {
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : playerId;
                        const before = this.game.players.get(targetPlayerId)?.name ?? "";
                        if (!this.game.renamePlayer(playerId, targetPlayerId, action.name)) return;
                        this.noteFormerName(targetPlayerId, before);
                    }
                    break;
                case "SET_LOOK":
                    // Your own figure only (a host can't dress anyone else), in the lobby or mid-game.
                    if (playerId && !this.game.setLook(playerId, action.look)) return;
                    break;
                case "VOTE":
                    if (playerId) {
                        this.syncVote();
                        const vote = this.vote;
                        if (!vote || action.voteId !== this.voteId(vote)) throw new Error("That vote is closed.");
                        if (!this.eligibleVoters().includes(playerId)) throw new Error("You cannot vote on this move.");
                        const optionId = typeof action.optionId === "string" ? action.optionId : "";
                        if (!this.game.moveOptions().some(o => o.id === optionId)) throw new Error("That move is not possible.");
                        vote.ballots[playerId] = optionId;
                        // Everyone has voted: no need to wait out the clock.
                        if (await this.resolveVoteIfEveryoneVoted()) return;
                    }
                    break;
                case "UNDO":
                    if (playerId) {
                        if (!this.game.canManage(playerId)) throw new Error("Only a host or co-host can undo.");
                        if (!this.undo) throw new Error("There is nothing to undo.");
                        if (typeof action.expectLabel === "string" && action.expectLabel !== this.undo.label) {
                            throw new Error("The last move changed, so the undo did not happen. Check the new last move, then try again.");
                        }
                        const { snapshot, label, demo } = this.undo;
                        this.undo = null;
                        this.vote = null;
                        this.game.restoreMoveState(snapshot);
                        // The move ended a practice game: it's one again (or its bots would never move).
                        if (demo && !this.demoMode) {
                            this.demoMode = true;
                            this.demoWithFriends = demo.withFriends;
                            this.demoHosting = demo.hosting;
                            this.demoOwnerId = demo.ownerId;
                            this.demoAfk = new Set(demo.afk.filter(id => this.game.players.has(id)));
                            this.demoStopReason = null;
                        }
                        const actorName = this.game.players.get(playerId)?.name ?? "A host";
                        this.game.recordEvent("UNDONE", `${actorName} undid: ${label}`, playerId);
                    }
                    break;
                case "SET_AUTO_PLAY":
                    if (playerId) {
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : "";
                        // The stuck-turn override only marks someone away; it can't take them off it again.
                        this.game.setAutoPlay(playerId, targetPlayerId, !!action.enabled, !!action.enabled && this.turnIsStuck());
                    }
                    break;
                case "REMOVE_PLAYER":
                    if (playerId) {
                        const targetPlayerId = typeof action.targetPlayerId === "string" ? action.targetPlayerId : "";
                        if (this.botActs(targetPlayerId)) {
                            throw new Error("You cannot remove a bot.");
                        }
                        this.demoAfk.delete(targetPlayerId);
                        this.game.removePlayer(playerId, targetPlayerId);
                        this.reservedSeatIds.delete(targetPlayerId);
                        this.lobbyReady.delete(targetPlayerId);
                        this.playerTokens.delete(targetPlayerId);
                        this.releasedSeatIds.delete(targetPlayerId);
                        this.seatFormerNames.delete(targetPlayerId);
                        const targetSession = this.sessions.get(targetPlayerId);
                        if (targetSession) {
                            this.sessions.delete(targetPlayerId);
                            this.kickSocket(targetSession.ws, CloseCode.REMOVED, "Removed by host");
                        }
                    }
                    break;
                case "FORCE_END_GAME":
                    if (playerId) {
                        const id = playerId;
                        this.withUndo(() => this.game.forceEndGame(id));
                    }
                    break;
                case "ADD_GIFT":
                    if (playerId) {
                        if (this.demoCountdownRunning()) throw new Error("The game starts in a moment. You cannot change gifts now.");
                        this.game.addGift(action.description, playerId, action.icon, action.wrap, action.product);
                        // A guest demo: your gift starts the countdown to the game.
                        if (this.botHostsLobby() && this.demoStartsAt === null && this.demoReadyToCount()) this.planDemoCountdown(this.now());
                    }
                    break;
                case "UPDATE_GIFT":
                    if (playerId) {
                        if (this.demoCountdownRunning()) throw new Error("The game starts in a moment. You cannot change gifts now.");
                        // A changed gift needs a fresh "I'm ready" (a save with no changes keeps it).
                        if (this.game.updateGift(action.giftId, action.description, playerId, action.icon, action.wrap, action.product)) this.lobbyReady.delete(playerId);
                    }
                    break;
                case "REMOVE_GIFT":
                    if (playerId) {
                        if (this.demoCountdownRunning()) throw new Error("The game starts in a moment. You cannot change gifts now.");
                        this.game.removeGift(action.giftId, playerId);
                        this.demoReady.delete(playerId); // no gift, not ready
                        this.lobbyReady.delete(playerId);
                    }
                    break;
                case "UNWRAP":
                case "STEAL":
                case "PASS":
                    if (action.type === "STEAL") {
                        if (playerId) {
                            const id = playerId;
                            this.withUndo(() => this.game.stealGift(id, action.giftId));
                        }
                        break;
                    }
                    if (action.type === "PASS") {
                        if (playerId) {
                            const id = playerId;
                            this.withUndo(() => this.game.passFinalSteal(id));
                        }
                        break;
                    }
                    if (playerId) {
                        const id = playerId;
                        this.withUndo(() => this.game.unwrapGift(id, action.giftId));
                    }
                    break;
                default:
                    throw new Error("Unsupported action type");
            }

            this.syncLobbyCountdown();
            this.syncVote();
            this.syncTimer();
            await this.persistState();
            this.broadcastState();
            await this.syncDemoDriver();
        } catch (e) {
            // A plain Error (or a GameError) is a rule saying no: expected, so a warning without a stack.
            // Anything else (a TypeError, say) is a bug: logged in full, and the player gets a generic message.
            const expected = e instanceof GameError || (e instanceof Error && e.constructor === Error);
            const message = expected ? (e as Error).message : "Something went wrong. Try again.";
            const code = e instanceof GameError ? e.code : undefined;
            if (expected) console.warn("Action rejected:", message);
            else console.error("Error handling action:", e);
            try {
                this.send(ws, { type: "ERROR", message, ...(code ? { code } : {}) });
            } catch {
                // Socket may already be closed (e.g., replaced session); no-op.
            }
        }
    }

    /**
     * The host, or a co-host the host chose. Like other people's personal links, a backup holds
     * secrets (who brought what, unopened gifts), so a stand-in host doesn't get it.
     */
    private canHandleSecrets(playerId: string | undefined): boolean {
        return !!playerId && this.game.canManage(playerId) && !this.game.standInIds.has(playerId);
    }

    private requireBackupHost(playerId: string, what: string) {
        if (!this.canHandleSecrets(playerId)) throw new Error(`Only the host, or a co-host that the host chose, can ${what}.`);
        if (this.demoMode) throw new Error(`A practice game can't be backed up or restored. Stop the demo first.`);
    }

    /**
     * Replaces the whole game with a backup. Everyone else is signed out: their old seats are gone, and
     * no personal link from before works. Each seat in the backup can be taken back once by typing its
     * name, or with a new personal link from the host. The turn clock waits until the host resumes it.
     */
    private async restoreFromBackup(restored: RestoredBackup, importerId: string, importerWs: WebSocket) {
        for (const [id, session] of this.sessions) {
            if (id === importerId) continue;
            this.kickSocket(session.ws, CloseCode.RESTORED, "Game restored from a backup");
        }
        this.sessions = new Map([...this.sessions].filter(([id]) => id === importerId));
        const importerToken = this.playerTokens.get(importerId) ?? this.generatePlayerToken();

        this.game = new GameLogic();
        this.game.fromState(restored.state);
        this.playerTokens = new Map([[importerId, importerToken]]);
        this.releasedSeatIds = new Set(restored.otherSeatIds);
        this.reservedSeatIds = new Set();
        this.seatFormerNames = new Map();
        this.details = restored.details;
        this.detailsEditors = {};
        this.demoMode = false;
        this.demoWithFriends = false;
        this.demoHosting = false;
        this.demoExtraBotId = null;
        this.demoAfk.clear();
        this.demoOwnerId = null;
        this.demoReady.clear();
        // Everyone readies again once they're back (the host too).
        this.lobbyReady.clear();
        this.lobbyStartsAt = null;
        this.demoStopReason = null;
        this.demoArrivals = [];
        this.demoStartsAt = null;
        this.demoScript = [];
        this.botPlan = null;
        this.hostsAwaySince = null;
        this.vote = null;
        this.undo = null;
        this.turnTimerMs = restored.turnTimerMs;
        this.giversOnOpen = restored.giversOnOpen;
        this.roomStyle = restored.roomStyle;
        // Who let whom know isn't in backups: after a restore, they can say so again.
        this.letKnow = new Set();
        this.sentGiftIds = new Set(restored.sentGiftIds);
        this.timer = null;
        this.leftAt.clear();
        this.lastShakeAt.clear();
        this.restPoses.clear();
        await this.ctx.storage.delete("rest_poses");
        this.lastStatus = this.game.status;
        this.lastActivePlayerId = this.game.activePlayerId;

        const name = restored.importerSeatName;
        this.game.recordEvent("RESTORED", `${name} restored the game from a backup. Everyone else: rejoin with your name, or open the new personal link from the host.`, importerId);
        // Nobody else is back yet: the turn clock (if any) starts paused.
        this.syncTimer();
        const timer = this.timer as GameState["timer"];
        if (timer) timer.pausedRemaining = this.turnLimitMs();
        // The importer may now sit in a seat with a different name: tell their page.
        this.send(importerWs, { type: "JOINED", playerId: importerId, playerToken: importerToken, name });
    }

    /** Runs a move and, if it changed the game, remembers how to undo it (one level, hosts only). */
    private withUndo(move: () => void) {
        const before = this.game.moveState();
        const beforeJson = JSON.stringify(before);
        move();
        if (JSON.stringify(this.game.moveState()) === beforeJson) return;
        const label = this.game.events.at(-1)?.message ?? "the last move";
        this.undo = { snapshot: before, label };
    }

    private voteId(vote: VoteState): string {
        return `${vote.forPlayerId}:${vote.turnStartedAt}`;
    }

    /** Players who can vote on an away player's move: everyone connected except them and other away players. */
    private eligibleVoters(): string[] {
        const forId = this.vote?.forPlayerId ?? this.game.activePlayerId;
        return Array.from(this.sessions.keys()).filter((id) => {
            const p = this.game.players.get(id);
            return !!p && !p.isBot && !p.autoPlay && id !== forId;
        });
    }

    /** Opens a vote when an away player is up, and drops a vote that no longer applies. */
    private syncVote() {
        const active = this.game.activePlayerId ? this.game.players.get(this.game.activePlayerId) : undefined;
        const inPlay = this.game.status === "PLAYING" || this.game.status === "FINAL_STEAL";
        const startedAt = this.game.turnStartedAt ?? 0;
        if (!inPlay || !active || this.botActs(active.id) || !active.autoPlay) {
            this.vote = null;
            return;
        }
        if (this.vote && this.vote.forPlayerId === active.id && this.vote.turnStartedAt === startedAt) return;
        this.vote = { forPlayerId: active.id, turnStartedAt: startedAt, endsAt: this.now() + VOTE_MS, ballots: {} };
    }

    /** Makes the move the group picked for the away player (most votes; ties and no votes: random). */
    private async resolveVote() {
        const vote = this.vote;
        this.vote = null;
        const forId = this.game.activePlayerId;
        if (forId) {
            const options = this.game.moveOptions();
            const counts = new Map<string, number>();
            for (const choice of Object.values(vote?.ballots ?? {})) {
                if (options.some(o => o.id === choice)) counts.set(choice, (counts.get(choice) ?? 0) + 1);
            }
            const forName = this.game.players.get(forId)?.name ?? "the away player";
            this.withUndo(() => {
                if (counts.size === 0) {
                    this.game.recordEvent("VOTED_FOR", `Nobody voted, so the game picked for ${forName}.`, null);
                    this.game.playForActivePlayer();
                    return;
                }
                const top = Math.max(...counts.values());
                const winners = [...counts.entries()].filter(([, n]) => n === top).map(([id]) => id);
                const total = [...counts.values()].reduce((a, b) => a + b, 0);
                this.game.recordEvent("VOTED_FOR", `The group voted for ${forName} (${top} of ${total} vote${total === 1 ? "" : "s"}${winners.length > 1 ? ", tie broken at random" : ""}).`, null);
                this.game.applyMoveOption(this.randomItem(winners));
            });
        }
        this.syncVote(); // the next player may be away too
        this.syncTimer();
        await this.persistState();
        this.broadcastState();
        await this.syncDemoDriver();
    }

    /** A turn stuck this long can be moved along by any player, so an away host can't stall the game. */
    private turnIsStuck(): boolean {
        const startedAt = this.game.turnStartedAt;
        return startedAt !== null && this.now() - startedAt >= ANYONE_CAN_NUDGE_MS;
    }

    private send(ws: WebSocket, message: ServerMessage) {
        ws.send(JSON.stringify(message));
    }

    /** State as seen by one player (wrapped gift contents are hidden from everyone but their giver). */
    stateFor(viewerId: string | null): PublicGameState {
        const base = this.game.getState(viewerId, { giversOnOpen: this.giversOnOpen });
        const pingedGiftId = viewerId && base.gifts.find(g => this.game.pinged.get(g.id) === viewerId)?.id;
        return {
            ...base,
            ...(pingedGiftId ? { pingedGiftId } : {}),
            players: base.players.map(p => {
                if (this.demoAfk.has(p.id)) {
                    const asPerson = { ...p };
                    delete asPerson.isBot;
                    return asPerson;
                }
                const extra = {
                    ...(this.reservedSeatIds.has(p.id) ? { invited: true } : {}),
                    ...(this.lobbyReady.has(p.id) && this.game.status === "LOBBY" ? { ready: true } : {}),
                };
                return Object.keys(extra).length ? { ...p, ...extra } : p;
            }),
            ...(this.game.status === "LOBBY" && (!this.demoMode || this.hostingDemoLobby()) ? { notReadyIds: this.notReadyIds(), lobbyStartsAt: this.lobbyStartsAt } : {}),
            ...(this.demoMode && !!viewerId && viewerId === this.game.adminId && this.game.status !== "ENDED" ? { practice: { botIds: [...this.game.players.values()].filter(p => p.isBot).map(p => p.id), afkIds: [...this.demoAfk] } } : {}),
            ...(this.hostingDemoLobby() ? { demoHosting: { arriving: this.demoScript.filter(b => b.kind === "arrive").length } } : {}),
            connectedPlayerIds: this.presentPlayerIds(),
            serverNow: this.now(),
            details: this.details,
            detailsEditors: this.publicDetailsEditors(),
            turnTimer: { limitMs: this.turnTimerMs, current: this.timer ? { ...this.timer } : null },
            giversOnOpen: this.giversOnOpen,
            roomStyle: this.roomStyle,
            delivery: this.deliveryFor(viewerId),
            vote: this.publicVote(viewerId),
            undoLabel: viewerId && this.game.canManage(viewerId) ? this.undo?.label ?? null : null,
            demoMode: this.demoMode,
            demoStopReason: this.demoStopReason,
            demoLobby: this.botHostsLobby() ? {
                waitingSeats: this.demoArrivals.length + this.demoScript.filter(b => b.kind === "arrive").length,
                startsAt: this.demoStartsAt,
                ...(this.demoWithFriends ? {
                    withFriends: true,
                    readyIds: this.demoHumans().filter(p => this.demoReady.has(p.id)).map(p => p.id),
                    canStartNow: !!viewerId && this.canSkipDemoWait(viewerId),
                } : {}),
            } : null,
        };
    }

    /**
     * What `viewerId` may know about getting the gifts delivered, once the game is over: the gifts they
     * brought that went to someone else, the one they took home, whether each is sent, and who has let
     * whom know about them. Only about gifts they brought or took home.
     */
    private deliveryFor(viewerId: string | null): PublicGameState["delivery"] {
        if (!viewerId || !this.game.players.has(viewerId)) return undefined;
        const ended = this.game.status === "ENDED";
        const send = !ended ? [] : this.game.gifts
            .filter(g => g.submittedById === viewerId && g.ownerId !== viewerId)
            .map(g => {
                const to = g.ownerId && this.game.players.has(g.ownerId) ? g.ownerId : null;
                return {
                    giftId: g.id,
                    toPlayerId: to,
                    sent: this.sentGiftIds.has(g.id),
                    told: !!to && this.letKnow.has(letKnowKey(g.id, viewerId, to)),
                    heard: !!to && this.letKnow.has(letKnowKey(g.id, to, viewerId)),
                };
            });
        const won = ended ? this.game.gifts.find(g => g.ownerId === viewerId) : undefined;
        const giver = won?.submittedById && won.submittedById !== viewerId && this.game.players.has(won.submittedById) ? won.submittedById : null;
        return {
            send,
            receive: won ? {
                giftId: won.id,
                sent: this.sentGiftIds.has(won.id),
                told: !!giver && this.letKnow.has(letKnowKey(won.id, viewerId, giver)),
                heard: !!giver && this.letKnow.has(letKnowKey(won.id, giver, viewerId)),
            } : null,
        };
    }

    private publicDetailsEditors(): PublicGameState["detailsEditors"] {
        const now = this.now();
        const out: PublicGameState["detailsEditors"] = {};
        for (const field of DETAILS_FIELDS) {
            const e = this.detailsEditors[field];
            if (e && e.until > now && this.sessions.has(e.playerId)) out[field] = { playerId: e.playerId, until: e.until };
        }
        return out;
    }

    private publicVote(viewerId: string | null): PublicGameState["vote"] {
        if (!this.vote) return null;
        const tally: Record<string, number> = {};
        for (const choice of Object.values(this.vote.ballots)) tally[choice] = (tally[choice] ?? 0) + 1;
        const voters = this.eligibleVoters();
        const canVote = !!viewerId && voters.includes(viewerId);
        // Vote options and tallies can also disclose which swaps are possible.
        if (!this.giversOnOpen && this.game.status === "FINAL_STEAL" && !canVote && viewerId !== this.vote.forPlayerId) return null;
        return {
            id: this.voteId(this.vote),
            forPlayerId: this.vote.forPlayerId,
            endsAt: this.vote.endsAt,
            options: this.game.moveOptions(),
            tally,
            voterCount: voters.length,
            myBallot: viewerId ? this.vote.ballots[viewerId] ?? null : null,
            canVote,
        };
    }

    /** Connected players who've shown a sign of life recently (an action or an answered heartbeat). */
    private presentPlayerIds(): string[] {
        const now = this.now();
        return Array.from(this.sessions.entries())
            .filter(([, session]) => now - this.socketLastSeen(session.ws, session.lastSeen) < QUIET_SESSION_MS)
            .map(([id]) => id);
    }

    broadcastState() {
        this.lastPresenceKey = this.presentPlayerIds().join(",");

        for (const [viewerId, session] of this.sessions) {
            try {
                this.send(session.ws, { type: "STATE_UPDATE", state: this.stateFor(viewerId) });
            } catch (e) {
                console.error("Failed to send to a socket", e);
            }
        }
        if (this.watchers.size) this.sendToWatchers(JSON.stringify({ type: "STATE_UPDATE", state: this.stateFor(null) } satisfies ServerMessage));

        // Handle end transition log
        const status = this.game.status;
        if (this.lastStatus !== "ENDED" && status === "ENDED") {
            console.log("Game Ended!");
        }
        this.lastStatus = status;
    }
}

/** The latest turn a person gets in a demo: however big the table, they're never left waiting long. */
export const DEMO_LATEST_TURN = 4;

/**
 * A demo's turn order: each person playing gets a random turn from the 2nd to the 4th (never the first,
 * so they see a turn played before theirs; more people than that and the rest follow straight after),
 * and the bots, shuffled, fill in around them.
 */
export function demoTurnOrder(botIds: string[], humanIds: string[], random: () => number = Math.random): string[] {
    const shuffle = <T,>(xs: T[]) => {
        const out = [...xs];
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [out[i], out[j]] = [out[j], out[i]];
        }
        return out;
    };
    const bots = shuffle(botIds), humans = shuffle(humanIds);
    if (bots.length === 0) return humans;
    const n = bots.length + humans.length;
    // The spots people may take (0-based): 1 to 3, or as many as it takes, and never past the end.
    const last = Math.min(n - 1, Math.max(DEMO_LATEST_TURN - 1, humans.length));
    const spots = shuffle(Array.from({ length: last }, (_, i) => i + 1)).slice(0, humans.length).sort((a, b) => a - b);
    const order: string[] = [];
    for (let at = 0, h = 0, b = 0; at < n; at++) {
        order.push(h < humans.length && spots[h] === at ? humans[h++] : b < bots.length ? bots[b++] : humans[h++]);
    }
    return order;
}
