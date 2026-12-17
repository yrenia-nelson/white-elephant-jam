import type { StealFacts } from "./stealFlair";
import type { ErrorCode } from "./errors";
import type { GameBackup } from "./backup";
import type { PlayerLook } from "./look";
import type { VisibleWrap, Wrap, WrapHint, WrapSound, WrapWeight } from "./wrap";
/**
 * Wire format between the Worker and the browser. The Worker builds these shapes
 * (worker/gameLogic.ts, worker/gameState.ts) and the React app consumes them.
 */
export const ROOM_STYLES = ["classic", "winter", "hearthside", "midnight"] as const;
export type RoomStyle = typeof ROOM_STYLES[number];
export const DEFAULT_ROOM: RoomStyle = "winter";
export const isRoomStyle = (value: unknown): value is RoomStyle => typeof value === "string" && (ROOM_STYLES as readonly string[]).includes(value);

export type Player = {
    id: string;
    name: string;
    isBot?: boolean;
    hasGift?: boolean;
    isAdmin?: boolean;
    isCoAdmin?: boolean;
    /** A co-host the game promoted on its own while no host was around. */
    isStandIn?: boolean;
    /** A seat the host saved for someone who hasn't opened their personal link yet. */
    invited?: boolean;
    /** The host is just running this game: no gift, no seat at the table, no turn. */
    hostOnly?: boolean;
    /** In a real game's lobby: they've pressed "I'm ready" (their gift is in and final). */
    ready?: boolean;
    /** Away: the game makes their moves for them (opens a gift / keeps) until they come back. */
    autoPlay?: boolean;
    /** What they picked for their figure at the table (shared/look.ts). Absent: the automatic look. */
    look?: PlayerLook;
};

export type Gift = {
    id: string;
    description: string;
    submittedById: string | null;
    ownerId: string | null;
    isUnwrapped: boolean;
    stealsLeft: number;
    /** Icon the giver picked (see shared/giftIcons.ts). Hidden until opened, like the description. */
    icon?: string;
    /** The gift in a shop (see shared/product.ts). Hidden until opened, like the description. */
    link?: string;
    /** The shop's photo of it (shown through /img). Hidden until opened, like the description. */
    photo?: string;
    /**
     * How it's wrapped (see shared/wrap.ts). Size and shape are on view once the game starts; the
     * weight and sound only for its giver (everyone else finds out by shaking the gift).
     */
    wrap?: VisibleWrap;
};

export type GameStatus = "LOBBY" | "PLAYING" | "FINAL_STEAL" | "ENDED";

export type GameEvent = {
    id: string;
    timestamp: number;
    type: GameEventType;
    actorId: string | null;
    message: string;
    /** A steal's (or swap's) facts, for how it plays out (shared/stealFlair.ts). Absent on older games. */
    steal?: StealFacts;
};

/** Every kind of activity-log line (also checked at run time, e.g. when a backup is restored). */
export const GAME_EVENT_TYPES = [
    "JOINED",
    "REJOINED",
    "STARTED",
    "FORCE_STARTED",
    "GIFT_ADDED",
    "GIFT_UPDATED",
    "GIFT_REMOVED",
    "UNWRAPPED",
    "STOLEN",
    "SWAPPED",
    "PASSED_FINAL",
    "FORCED_NEXT_TURN",
    "FORCED_END_GAME",
    "CO_ADMIN_UPDATED",
    "SEAT_RELEASED",
    "DEMO_STARTED",
    "DEMO_STOPPED",
    "TURN_DEFERRED",
    "AUTO_PLAY",
    "VOTED_FOR",
    "UNDONE",
    "PLAYER_REMOVED",
    "STAND_IN_HOST",
    "TIMED_OUT",
    "TIMER_CHANGED",
    /** The host switched between playing and just hosting (lobby only). */
    "HOST_ROLE",
    "RESTORED",
    /** Someone's name changed (theirs, or a host fixed it). */
    "RENAMED",
    /** Boomerang mode: every gift is open, and play comes back the other way (the reverse pass begins). */
    "BOOMERANG",
    /** A host turned boomerang mode on or off (lobby only). */
    "BOOMERANG_SET",
    /** A host picked the own-gift rule (lobby only). */
    "OWN_GIFT_SET",
] as const;
export type GameEventType = (typeof GAME_EVENT_TYPES)[number];

/**
 * Boomerang mode's reverse pass: once every gift is open, play comes back the other way and everyone
 * holding a gift gets one more move, Steal or Keep, ending on the first player. A steal hands the robbed
 * player the thief's gift, and they move next, out of turn (not taking it straight back: lastSteal).
 * `order` is that pass's turn order, `index` whose scheduled turn it is in it (order.length once it's
 * over); a robbed player answering a steal doesn't move it. `answering`: whoever's up is answering a
 * steal. `answered`: who has answered one (that was their move: their own turn is skipped, unless it's
 * the last one, player 1's last word, whose steal ends the game with no answer). `chain`: the steal
 * chain so far this turn (the thief who began it, then each one robbed).
 */
export type ReversePass = { order: string[]; index: number; answering: boolean; answered: string[]; chain: string[] };

export type LastSteal = {
    giftId: string;
    victimId: string;
};

/** Game state as sent to one player (`STATE_UPDATE`). */
export type GameState = {
    players: Player[];
    gifts: Gift[];
    events: GameEvent[];
    status: GameStatus;
    turnOrder: string[];
    activePlayerId: string | null;
    currentPlayerIndex: number;
    adminId?: string | null;
    coAdminIds?: string[];
    connectedPlayerIds?: string[];
    demoMode?: boolean;
    demoStopReason?: string | null;
    /**
     * A guest demo's lobby: seats for bots not here yet, and when the bot host starts (server clock).
     * With friends: who has said they're ready, and whether you may start without waiting.
     */
    /**
     * A real game's lobby: who the game is still waiting on to press "I'm ready" (every gifter, the
     * host included, and a host who is only hosting; not bots or a seat saved for someone who hasn't
     * opened their link). Absent in practice games and once the game has started.
     */
    notReadyIds?: string[];
    /** A real game's lobby: everyone is ready and the game starts by itself at this time (server clock). */
    lobbyStartsAt?: number | null;
    demoLobby?: { waitingSeats: number; startsAt: number | null; withFriends?: boolean; readyIds?: string[]; canStartNow?: boolean } | null;
    /**
     * A host demo's lobby: you're the host, and `arriving` bots are still on their way. Otherwise it
     * runs like a real lobby (ready-up and the countdown); the bots are ready as they walk in.
     */
    demoHosting?: { arriving: number } | null;
    /** A practice game you host (demo dev tools), for you only: its bots, and the ones you sent AFK (they look like people who went quiet). */
    practice?: { botIds: string[]; afkIds: string[] };
    /** The most recent steal; its victim can't take that gift straight back. */
    lastSteal?: LastSteal | null;
    /** When the current turn began (server clock). */
    turnStartedAt?: number | null;
    /** On rejoining, hide the button for a gift you already pinged this turn. */
    pingedGiftId?: string;
    /**
     * Once the game has ended: who stole most and who was stolen from most (final swaps count), and
     * when play started and finished. Each gift's steal count is stealsPerGift - stealsLeft.
     */
    endStats?: { steals: Record<string, number>; robbed: Record<string, number>; sold?: Record<string, number>; startedAt: number | null; endedAt: number | null };
    /**
     * Getting the real gifts to their winners (this viewer's view only, once the game has ended).
     * `send` lists the gifts they brought that went to someone else; `receive` is the gift they took
     * home. `sent`: its giver has marked it sent. `told`: this viewer has let the other person know
     * (giver: "I have your gift and will get in touch"; winner: "got it, thanks"). `heard`: the other
     * person has let this viewer know. No addresses or contact details: they sort that out themselves.
     */
    delivery?: {
        send: { giftId: string; toPlayerId: string | null; sent: boolean; told: boolean; heard: boolean }[];
        receive: { giftId: string; sent: boolean; told: boolean; heard: boolean } | null;
    };
    /** Server clock when this update was sent, so clients can correct for clock skew. */
    serverNow?: number;
    /** While an away player is up, the other players vote on their move. */
    vote?: MoveVote | null;
    /** The host's practical details for the real-world gifts. */
    details?: GameDetails;
    /** The per-turn time limit, and the clock for the current turn. */
    turnTimer?: TurnTimerState;
    /** Host setting: each gift's giver (submittedById) is shown once it's opened, not only at the end. */
    giversOnOpen?: boolean;
    /** The host picks the 3D room. Light or dark is still personal. */
    roomStyle?: RoomStyle;
    /** Which host is typing in which gift-details field right now (shown as "Ann is editing…"). */
    detailsEditors?: Partial<Record<DetailsField, DetailsEditor>>;
    /**
     * How many steals a gift can take before it locks (a host picks it in the lobby). Absent from an
     * older server: read it as `stealsPerGiftOf(state)`, which falls back to LEGACY_STEALS_PER_GIFT.
     */
    stealsPerGift?: number;
    /** Host setting: after the last gift is opened, play comes back the other way (see ReversePass). */
    boomerang?: boolean;
    /** While (and after) boomerang mode's reverse pass runs. Status is FINAL_STEAL while it's on. */
    reversePass?: ReversePass | null;
    /** Host setting: nobody opens, steals or swaps for the gift they brought (see GameLogic.noOwnGift). */
    noOwnGift?: boolean;
    /** Legal gift IDs for the acting player's final swap. An empty list means keep only. */
    swapTargets?: string[];
    /** Hosts only: the last move, which they can undo (e.g. "Bob stole from Alice."). */
    undoLabel?: string | null;
};

export type TurnTimerState = {
    /** 0 = no limit. */
    limitMs: number;
    /** The current turn's clock (null when there's no limit, or the turn isn't timed: bots, away players). */
    current: {
        /** Identifies the turn, so "+1 min" can't land on the next one. */
        turnKey: string;
        /** Server time when the turn runs out (ignore while paused). */
        deadline: number;
        /** Set while a host has paused this turn's clock: time left when paused. */
        pausedRemaining: number | null;
    } | null;
};

/** Turn time limits a host can pick (0 = off). */
export const TURN_TIMER_OPTIONS_MS = [0, 60_000, 120_000, 180_000, 300_000] as const;
/** What "+1 min" adds. */
export const TURN_TIMER_EXTEND_MS = 60_000;

export type DetailsField = "budget" | "notes" | "topic";
export const DETAILS_FIELDS: readonly DetailsField[] = ["budget", "notes", "topic"];

export type DetailsEditor = {
    playerId: string;
    /** Server time after which the indicator goes away if they've stopped typing. */
    until: number;
};

/** How long "Ann is editing…" lingers after their last keystroke (or focus). */
export const DETAILS_EDITING_TTL_MS = 8_000;

export type GameDetails = {
    /** e.g. "$25" */
    budget: string;
    /** How the real gifts get handed over, e.g. "Bring it wrapped to the office party on Dec 18". */
    notes: string;
    /** One line everyone sees in a banner, e.g. where the call is ("Discord: https://discord.gg/abc"). */
    topic: string;
};

/**
 * A move that can be made for a player: open a (random) wrapped gift, steal a specific opened gift
 * (on the final turn: swap for it), or keep (final turn only).
 */
export type MoveOption = { id: string; kind: "unwrap" | "steal" | "keep"; giftId?: string };

export type MoveVote = {
    /** Ballots name the vote they're for, so a late click can't count toward the next one. */
    id: string;
    forPlayerId: string;
    /** Server time when the vote closes (it closes early once everyone has voted). */
    endsAt: number;
    options: MoveOption[];
    /** Votes per option id. */
    tally: Record<string, number>;
    /** How many players can vote. */
    voterCount: number;
    /** This viewer's vote, if any. */
    myBallot: string | null;
    canVote: boolean;
};

/** After this many steals a gift is locked with its owner, unless the host picked another number. */
export const STEALS_PER_GIFT = 2;
/** What a game saved before the host could pick (when every game had 3) plays with. */
export const LEGACY_STEALS_PER_GIFT = 3;
/**
 * Steal limits a host can pick in the lobby. No "unlimited": a robbed player goes again and only
 * the gift just taken is off limits, so three players could steal round in a circle for ever. The
 * lock is what makes every game end.
 */
export const STEALS_PER_GIFT_OPTIONS = [1, 2, 3, 4, 5] as const;
/** A steal limit as given (a stored game, a host's pick), or null if it isn't one of the options. */
export function sanitizeStealsPerGift(raw: unknown): number | null {
    return typeof raw === "number" && (STEALS_PER_GIFT_OPTIONS as readonly number[]).includes(raw) ? raw : null;
}
/** This game's steal limit (an older server doesn't send one: it's the default). */
export const stealsPerGiftOf = (state: { stealsPerGift?: number } | null | undefined): number =>
    sanitizeStealsPerGift(state?.stealsPerGift) ?? LEGACY_STEALS_PER_GIFT;
/** How long the other players get to vote on an away player's move. */
export const VOTE_MS = 30_000;
/** A host gets a "this turn is stuck" prompt after this long. */
export const STALL_PROMPT_MS = 60_000;
/** After this long on one turn, any player can move it along (so an away host can't stall the game). */
export const ANYONE_CAN_NUDGE_MS = 120_000;
/** With every host offline this long, a connected player is made a stand-in host. */
export const STAND_IN_HOST_AFTER_MS = 120_000;

/** Messages the server sends. */
export type ServerMessage =
    | { type: "STATE_UPDATE"; state: GameState }
    | { type: "JOINED"; playerId: string; playerToken: string; name: string }
    /** Answers WATCH: this socket watches the game from outside (it gets STATE_UPDATEs, but holds no seat). */
    | { type: "WATCHING" }
    /** A player's personal link token (the secret that is their identity in this game). */
    | { type: "SEAT_LINK"; playerId: string; token: string }
    /** A model's icon suggestion for a gift description (null: no idea). Sent only to whoever asked. */
    | { type: "ICON_SUGGESTION"; description: string; /** Best first; empty when there's nothing to suggest. */ icons: string[] }
    /** Someone shook a wrapped gift: everyone sees it wobble (and, a heavy one, the shaker strain at it). */
    | { type: "GIFT_SHAKEN"; giftId: string; playerId: string; heavy?: true }
    /** What the shaker felt. Sent only to them. */
    | { type: "SHAKE_RESULT"; giftId: string; weight: WrapWeight; sound?: WrapSound; line: string }
    /**
     * Table gestures in world coordinates, relayed live. Accepted gift pings go back to their sender
     * too. Only the per-turn limit and award eligibility survive hibernation, never the pitch.
     */
    | ({ type: "PRESENCE"; playerId: string } & PresenceOut)
    /** A big table's hovering (over PRESENCE_HOVER_MAX_PLAYERS), gathered: each player's latest spot. */
    | { type: "PRESENCE_BATCH"; moves: Array<{ playerId: string; p: [number, number, number]; pointer: "mouse" | "touch" }> }
    /** Where wrapped gifts came to rest on the table (sent on joining, so everyone sees the same pile). */
    | { type: "POSES"; poses: GiftPose[] }
    /**
     * A demo bot thinking out loud on its turn: looking at a gift (or the pile) and muttering. On its
     * turn it also says roughly when its next beat comes (`nextMs`), whether it gives the gift a shake
     * first, and, on its last thought, the move that follows (`act`): everyone's screen walks its
     * pointer there in time, the way a person's would.
     */
    | { type: "BOT_THINKING"; playerId: string; giftId: string | null; line: string; nextMs?: number; shake?: true; heavy?: true; act?: BotAct }
    /** The model's guess at a gift's wrapping. Sent only to whoever asked. */
    | { type: "WRAP_SUGGESTION"; description: string; wrap: Wrap | null }
    /** Answers PREVIEW_LINK: the product's name and photo from the shop's page (null when it wouldn't say). */
    | { type: "LINK_PREVIEW"; url: string; title: string | null; photo: string | null; wrap?: WrapHint }
    /** `code` is set when the client needs to act on the error (see shared/errors.ts); `message` is for people. */
    | { type: "ERROR"; message: string; code?: ErrorCode }
    /** A host's backup of the whole game (see shared/backup.ts). Sent only to the host who asked. */
    | { type: "BACKUP"; backup: GameBackup }
    | { type: "PONG" };
/**
 * How long the unwrap reveal runs on everyone's screen (the client's stages fit inside it). The server
 * waits this long after an unwrap before an auto-played or bot turn moves, so nobody's moment is cut off.
 */
export const UNWRAP_REVEAL_MS = 7_800;
/**
 * A steal's moment on everyone's screen, from the move to its banner clearing (the theft at the table,
 * then the banner held long enough to read, a little longer when the gift locks). Bots and auto-play wait
 * it out, as they do an unwrap. The client's steal beats (src/components/stealBeats.ts) fit inside it.
 */
export const STEAL_MOMENT_MS = 7_600;
/** The "Boomerang!" moment as the reverse pass begins: bots and auto-play wait it out, like an unwrap. */
export const BOOMERANG_MOMENT_MS = 4_500;
/** In boomerang mode's reverse pass, a timed turn gets this share of the host's turn limit. */
export const REVERSE_PASS_TIMER_SHARE = 0.5;
/** With nobody around to vote, how long an away player's turn waits before a gift is opened for them. */
export const AUTO_PLAY_DELAY_MS = 2_000;

/** What a demo bot's turn ends in: open a wrapped gift, steal (or swap for) an opened one, keep its own. */
export type BotAct = "unwrap" | "steal" | "keep";
export type PresenceOut = {
    kind: PresenceKind;
    pointer: "mouse" | "touch";
    p?: [number, number, number];
    giftId?: string;
    poses?: GiftPose[];
    rip?: RipShare;
    tug?: TugShare;
    emote?: ReactionId;
    pitch?: PitchId;
};
export type PresenceKind = "move" | "tap" | "grab" | "hold" | "drop" | "leave" | "poses" | "point" | "rip" | "tug" | "emote" | "ping";

/** A pitch travels as an id only. The first is the one-tap default. */
export const PITCHES = [
    { id: "take", line: "Take me!" },
    { id: "limited", line: "Limited edition!" },
    { id: "better", line: "Better than it looks" },
    { id: "trust", line: "Trust me" },
    { id: "treasure", line: "A real treasure" },
] as const;
export type PitchId = (typeof PITCHES)[number]["id"];
export const isPitch = (v: unknown): v is PitchId => typeof v === "string" && PITCHES.some(p => p.id === v);
export const PING_BURST = 2;
export const PING_PER_SECOND = 0.5;
export const PING_SHOW_MS = 4_000;

/** Based only on public information. Never test the giver or reveal whether a swap is legal. */
export function canPing(game: Pick<GameState, "status" | "turnOrder" | "activePlayerId">, playerId: string | null, gift: Gift) {
    return !!playerId && !!game.activePlayerId && game.activePlayerId !== playerId
        && (game.status === "PLAYING" || game.status === "FINAL_STEAL")
        && gift.isUnwrapped && gift.ownerId === playerId && gift.stealsLeft > 0 && game.turnOrder.includes(playerId);
}

/**
 * The reactions a player can send from the table (an `emote` presence, with one of these as `emote`):
 * a big emoji over their head, and their figure acts it out, for everyone (watchers too). Players with a
 * seat only. Relayed live, never stored or logged.
 */
export const REACTIONS = [
    { id: "cry", emoji: "😭", label: "Crying" },
    { id: "mad", emoji: "😡", label: "Mad" },
    { id: "laugh", emoji: "😂", label: "Laughing" },
    { id: "shock", emoji: "😱", label: "Shocked" },
    { id: "love", emoji: "😍", label: "Love it" },
    { id: "clap", emoji: "👏", label: "Clapping" },
] as const;
export type ReactionId = (typeof REACTIONS)[number]["id"];
export const isReaction = (v: unknown): v is ReactionId => typeof v === "string" && REACTIONS.some(r => r.id === v);
/** Each player's budget for reactions (server and their own screen): a few at once, then one every two seconds. */
export const REACTION_BURST = 3;
export const REACTION_PER_SECOND = 0.5;
/**
 * The thief snatching the gift by hand (a `tug` presence, with the gift's id), from the thief only:
 * `tug` while they're at it, with `x`, how far they've pulled it (0 to 1), and `at`, where their hand
 * is while they hold it (for everyone to see it yanked); `yank` once it's ripped
 * free. Everyone else's splash follows. The one robbed has no say: it's a show of the steal that's
 * already happened, not a second chance.
 */
export type TugShare = { s: "tug" | "yank"; x?: number; /** Where their hand is, from where they took hold (in full pulls), while they hold it. */ at?: [number, number] };
/** However long the thief takes over it, a steal's moment runs at most this much past STEAL_MOMENT_MS. */
export const TUG_EXTRA_MAX_MS = 12_000;
/** While the thief's at it, the moment runs on at least this long past their last word (in case they go quiet). */
export const TUG_KEEP_MS = 3_000;
/** From the yank to the end of the steal's moment (STEAL_MOMENT_MS less the snatch beat). */
export const STEAL_AFTER_YANK_MS = 6_600;
/**
 * The opener ripping their gift open themselves (a `rip` presence, with the gift's id), for everyone
 * else's reveal to follow: `bow` (at the bow, pulling it as far as `to`, the bow's offset), `hold` (they've got to the paper and are at it), `tear` (how much is off,
 * `pr`, 0 to 1; and, on a box torn live, the bit of paper they're holding, `at`, and where they're
 * pulling it, `to`, in the gift's own space) and `done` (it's all off: the lid comes next).
 *
 * Then the lid: `lid` (at it, pulling it as far as `to`, its offset) and `open` (it's off).
 *
 * A gift bag or sack is tipped out instead: `pr` is how far over it is (to where it spills; it can go
 * back), and `side` which way it's turned.
 */
export type RipShare = { s: "bow" | "hold" | "tear" | "done" | "lid" | "open"; pr: number; at?: [number, number, number]; to?: [number, number, number]; side?: 1 | -1 };
/** The opener shares their rip at most this often while they're at it (and once a second regardless). */
export const RIP_SEND_MS = 100;
/** Each opener's budget for rip messages (the server's and their own screen's). */
export const RIP_BURST = 12;
export const RIP_PER_SECOND = 12;
/** However long the opener rips, the unwrap's moment runs at most this much past UNWRAP_REVEAL_MS. */
export const RIP_EXTRA_MAX_MS = 75_000;
/** While they're ripping, the moment runs on at least this long past their last word (in case they go quiet). */
export const RIP_KEEP_MS = 5_000;
/** From the paper all off to the end of the reveal: the lid and what's inside (UNWRAP_REVEAL_MS less the lid's beat). */
export const REVEAL_AFTER_RIP_MS = 4_800;
/** From the lid off to the end of the reveal: what's inside (UNWRAP_REVEAL_MS less the open beat). */
export const REVEAL_AFTER_LID_MS = 3_500;
/**
 * A wrapped gift's place on the table: position and rotation (a quaternion). Whoever moves gifts runs
 * their physics and sends these; everyone else shows exactly that. `rest` marks its final place.
 */
export type GiftPose = { id: string; p: [number, number, number]; q: [number, number, number, number]; rest?: true };
/** At most this many gifts in one message (the one in your hands and what it knocks into). */
export const MAX_POSES_PER_MESSAGE = 16;

/**
 * Above this many players, plain pointer hovering isn't passed on as it comes: the server gathers it and
 * sends everyone's together every HOVER_BATCH_MS (whoever's up still goes straight through: their figure
 * walks after it). Passed on one by one, 60 people hovering would be ~42,000 messages a second.
 */
export const PRESENCE_HOVER_MAX_PLAYERS = 16;
/** Whether a table this size passes plain hovering on as it comes (see PRESENCE_HOVER_MAX_PLAYERS). */
export const hoverShared = (players: number) => players <= PRESENCE_HOVER_MAX_PLAYERS;
/** How often a big table's gathered hovering goes out (~7 a second). */
export const HOVER_BATCH_MS = 150;
/**
 * Pointing on purpose (hold P, or long-press): a `point` is passed on at once at any table size (a big
 * table's plain hovering is gathered first), shown big with the pointer's name, for this long after its last update.
 */
export const POINT_SHOW_MS = 3_000;
/** A point is re-sent at most this often while it's held (it moves with the pointer). */
export const POINT_SEND_MS = 250;
/** Each player's budget for points (the server's and their own screen's): a burst, then this many a second. */
export const POINT_BURST = 16;
export const POINT_PER_SECOND = 4;
export type TokenBucket = { tokens: number; updatedAt: number };
/**
 * A token bucket: refills at `perSecond` up to `burst`; true (and one token spent) when there's one to
 * spend at `now` (ms). Mutates the bucket. Shared by the server's limits and a screen's own.
 */
export function takeToken(bucket: TokenBucket, now: number, burst: number, perSecond: number): boolean {
    bucket.tokens = Math.min(burst, bucket.tokens + (Math.max(0, now - bucket.updatedAt) / 1000) * perSecond);
    bucket.updatedAt = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
}

/** A demo's table sizes to choose from: the people at the table, you included. */
export const DEMO_SEAT_OPTIONS = [5, 10, 16, 24] as const;
export const DEFAULT_DEMO_SEATS = 5;
/** The fewest and most bots a demo has (the most stays well under a game's player limit). */
export const DEMO_MIN_BOTS = 4;
export const DEMO_MAX_BOTS = 23;
/**
 * How many bots a demo seats for the table size asked for: everyone but you. Anything missing or
 * not a whole number is the default; it never goes below the default or above DEMO_MAX_BOTS.
 */
export function demoBotCount(seats: unknown): number {
    if (typeof seats !== "number" || !Number.isInteger(seats)) return DEMO_MIN_BOTS;
    return Math.max(DEMO_MIN_BOTS, Math.min(DEMO_MAX_BOTS, seats - 1));
}
