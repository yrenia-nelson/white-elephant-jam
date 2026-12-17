import type { Gift, GameEvent, GameEventType, GameState as PublicGameState, GameStatus, LastSteal, MoveOption, Player as PublicPlayer, ReversePass } from "../shared/protocol";
import { canPing, LEGACY_STEALS_PER_GIFT, STEALS_PER_GIFT, STEALS_PER_GIFT_OPTIONS, sanitizeStealsPerGift } from "../shared/protocol";
import { sanitizeGiftIcon } from "../shared/giftIcons";
import { hashString, soundsFragile, type StealFacts } from "../shared/stealFlair";
import { guessWrap, sameWrap, sanitizeWrap, soundOf, type Wrap, type WrapSound, type WrapWeight } from "../shared/wrap";
import { sanitizeGiftDescription, sanitizePlayerName } from "../shared/text";
import { sanitizePhotoUrl, sanitizeProductLink } from "../shared/product";
import { sameLook, sanitizeLook } from "../shared/look";

export type { Gift, GameEvent, GameEventType, GameStatus, LastSteal, ReversePass };
export { sanitizePlayerName };

/** A player as stored on the server (the public view adds hasGift/isAdmin/isCoAdmin). */
export type Player = Pick<PublicPlayer, "id" | "name" | "isBot" | "autoPlay" | "look">;

type StealSource = "player" | "vote" | "auto";

function shuffled<T>(items: T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** A gift's shop link and photo, cleaned (either may be empty). */
export function sanitizeProduct(raw: unknown): { link: string; photo: string } {
    const p = raw && typeof raw === "object" ? raw as { link?: unknown; photo?: unknown } : {};
    const link = sanitizeProductLink(p.link);
    // A photo only comes with a link: it's the shop's picture of that product.
    return { link, photo: link ? sanitizePhotoUrl(p.photo) : "" };
}

function setProduct(gift: Gift, product: { link: string; photo: string }) {
    if (product.link) gift.link = product.link; else delete gift.link;
    if (product.photo) gift.photo = product.photo; else delete gift.photo;
}

/** What happens in play (moves, and what the host or the clock does to a turn): the game ends with one of these. */
const PLAY_EVENTS = new Set<string>(["STARTED", "FORCE_STARTED", "UNWRAPPED", "STOLEN", "SWAPPED", "PASSED_FINAL", "FORCED_NEXT_TURN", "FORCED_END_GAME", "TURN_DEFERRED", "AUTO_PLAY", "VOTED_FOR", "UNDONE", "TIMED_OUT", "BOOMERANG"]);

export class GameLogic {
    players: Map<string, Player> = new Map();
    gifts: Gift[] = [];
    events: GameEvent[] = [];
    status: GameStatus = "LOBBY";
    adminId: string | null = null;
    coAdminIds: Set<string> = new Set();
    /** Co-hosts the game promoted on its own because no host was around (not picked by the host). */
    standInIds: Set<string> = new Set();
    /**
     * False when the host only runs the game: they keep every host power but bring no gift, have
     * no seat at the table and take no turn. Co-hosts and everyone else always play.
     */
    hostPlays = true;
    /** How many steals a gift can take before it locks. A host can change it in the lobby only. */
    stealsPerGift: number = STEALS_PER_GIFT;
    /**
     * Boomerang mode (a host's choice in the lobby): once every gift is open, play comes back the
     * other way and everyone gets one more move, Steal or Keep, ending on the first player. A steal on
     * the way back hands the robbed player the thief's gift, and they move next (out of turn).
     * The pass runs under the FINAL_STEAL status, with `reversePass` set.
     */
    boomerang = false;
    reversePass: ReversePass | null = null;
    /**
     * Who can end up with the gift they brought (a host's choice in the lobby). Always: no swap hands
     * someone the gift they brought. With `noOwnGift` on, nobody opens, steals or swaps for their own
     * gift either (unless it's the only move left, so the game can't get stuck).
     */
    noOwnGift = false;

    turnOrder: string[] = [];
    currentPlayerIndex: number = 0;
    activePlayerId: string | null = null;
    lastSteal: LastSteal | null = null;
    /** The gift opened by the last move (a steal of it next is "snatched before they could hold it"). */
    lastUnwrappedGiftId: string | null = null;
    /** Who made the first move: they get the final swap-or-keep (even if turns get reshuffled later). */
    firstMoverId: string | null = null;
    /** When the current turn began; drives the host's "this turn is stuck" tools. */
    turnStartedAt: number | null = null;
    /** For the end-of-game awards: steals (final swaps included) made by and suffered by each player. */
    tally: { steals: Record<string, number>; robbed: Record<string, number>; sold: Record<string, number> } = { steals: {}, robbed: {}, sold: {} };
    /** Gift -> holder, only until the next turn. The gesture and pitch are never replayed. */
    readonly pinged = new Map<string, string>();

    pingGift(playerId: string, giftId: string): boolean {
        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || !this.players.has(playerId) || !canPing(this, playerId, gift) || this.pinged.has(giftId)) return false;
        this.pinged.set(giftId, playerId);
        return true;
    }

    /** When play began, for "the game took 14 minutes". */
    startedAt: number | null = null;
    private readonly maxEvents = 250;

    /**
     * Whose turn just ended, and when. Gifts they were still holding get a moment to land (their screen
     * runs that gift's physics), so everyone sees it come to rest in the same place. Memory only.
     */
    turnEnded: { playerId: string; at: number } | null = null;

    /**
     * Whose turn it is. The same player again is the same turn (a move that kept it theirs), unless
     * `newTurn`: their next turn straight after this one (the last opener first on boomerang mode's way
     * back, or the first player opening the last gift and then taking the final turn), which starts a
     * fresh turn and clock.
     */
    private setActive(playerId: string | null, newTurn = false) {
        const same = playerId === this.activePlayerId;
        if (!same || playerId === null || newTurn) {
            this.pinged.clear();
            // Turn starts also identify confirmations, timers and votes, even for two
            // consecutive turns taken in the same millisecond.
            this.turnStartedAt = playerId ? Math.max(Date.now(), (this.turnStartedAt ?? 0) + 1) : null;
            if (this.activePlayerId && (!same || newTurn)) this.turnEnded = { playerId: this.activePlayerId, at: Date.now() };
        }
        this.activePlayerId = playerId;
    }

    // Helper to generate UUIDs, can be overridden for testing if needed
    generateId(): string {
        return crypto.randomUUID();
    }

    addPlayer(id: string, name: string, isBot = false) {
        if (this.players.has(id)) return;
        const safeName = sanitizePlayerName(name) || (isBot ? "Bot" : "Player");
        this.players.set(id, isBot ? { id, name: safeName, isBot: true } : { id, name: safeName });
        if (!this.adminId) {
            this.adminId = id;
        }
    }

    addGift(description: string, submittedById?: string, icon?: unknown, wrap?: unknown, product?: unknown): Gift {
        if (this.status !== "LOBBY") throw new Error("Cannot add gift after game started");
        if (submittedById && !this.isGifter(submittedById) && this.players.has(submittedById)) {
            throw new Error("You are just hosting, so you don't bring a gift. To play too, switch to playing first.");
        }
        if (submittedById && this.gifts.some(g => g.submittedById === submittedById)) {
            throw new Error("You already added a gift.");
        }
        const safeDescription = sanitizeGiftDescription(description);
        if (!safeDescription) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift: Gift = {
            id: this.generateId(),
            description: safeDescription,
            submittedById: submittedById ?? null,
            ownerId: null,
            isUnwrapped: false,
            stealsLeft: this.stealsPerGift
        };
        const safeIcon = sanitizeGiftIcon(icon);
        if (safeIcon) gift.icon = safeIcon;
        gift.wrap = sanitizeWrap(wrap) ?? guessWrap(safeDescription).wrap;
        setProduct(gift, sanitizeProduct(product));
        this.gifts.push(gift);
        if (submittedById) {
            const playerName = this.players.get(submittedById)?.name ?? "A player";
            this.recordEvent("GIFT_ADDED", `${playerName} added a gift to the pile.`, submittedById);
        }
        return gift;
    }

    /** Returns whether anything about the gift changed. */
    updateGift(giftId: string, description: string, submittedById: string, icon?: unknown, wrap?: unknown, product?: unknown): boolean {
        if (this.status !== "LOBBY") throw new Error("Cannot edit gift after game started");
        const safeDescription = sanitizeGiftDescription(description);
        if (!safeDescription) {
            throw new Error("Gift description cannot be empty.");
        }

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift) throw new Error("Gift not found");
        if (gift.submittedById !== submittedById) {
            throw new Error("You can only edit your own gift.");
        }
        const safeIcon = sanitizeGiftIcon(icon);
        // No wrap sent (an older client): keep the current one unless the gift itself changed.
        const safeWrap = sanitizeWrap(wrap)
            ?? (gift.description === safeDescription && gift.wrap ? gift.wrap as Wrap : guessWrap(safeDescription).wrap);
        // No product sent (an older client): keep the link and photo it has.
        const safeProduct = product === undefined ? { link: gift.link ?? "", photo: gift.photo ?? "" } : sanitizeProduct(product);
        if (gift.description === safeDescription && (gift.icon ?? "") === safeIcon && sameWrap(gift.wrap as Wrap | undefined, safeWrap)
            && (gift.link ?? "") === safeProduct.link && (gift.photo ?? "") === safeProduct.photo) {
            return false;
        }

        gift.description = safeDescription;
        if (safeIcon) gift.icon = safeIcon;
        else delete gift.icon;
        gift.wrap = safeWrap;
        setProduct(gift, safeProduct);
        const playerName = this.players.get(submittedById)?.name ?? "A player";
        this.recordEvent("GIFT_UPDATED", `${playerName} updated their gift.`, submittedById);
        return true;
    }

    removeGift(giftId: string, submittedById: string) {
        if (this.status !== "LOBBY") throw new Error("Cannot retract gift after game started");

        const giftIndex = this.gifts.findIndex(g => g.id === giftId);
        if (giftIndex < 0) throw new Error("Gift not found");
        if (this.gifts[giftIndex].submittedById !== submittedById) {
            throw new Error("You can only retract your own gift.");
        }

        this.gifts.splice(giftIndex, 1);
        const playerName = this.players.get(submittedById)?.name ?? "A player";
        this.recordEvent("GIFT_REMOVED", `${playerName} retracted their gift.`, submittedById);
    }

    recordEvent(type: GameEventType, message: string, actorId: string | null = null, steal?: StealFacts) {
        this.events.push({
            id: this.generateId(),
            timestamp: Date.now(),
            type,
            actorId,
            message,
            ...(steal ? { steal } : {}),
        });
        if (this.events.length > this.maxEvents) {
            this.events = this.events.slice(this.events.length - this.maxEvents);
        }
    }

    private isAdminLike(playerId: string): boolean {
        return this.adminId === playerId || this.coAdminIds.has(playerId);
    }

    canManage(playerId: string): boolean {
        return this.isAdminLike(playerId);
    }

    /** True for everyone who brings a gift and takes turns (all players but a host who only hosts). */
    isGifter(playerId: string): boolean {
        return this.players.has(playerId) && (this.hostPlays || playerId !== this.adminId);
    }

    /** The players who bring gifts and take turns, in join order. */
    gifterIds(): string[] {
        return Array.from(this.players.keys()).filter(id => this.isGifter(id));
    }

    /**
     * Lobby only: the host chooses to play (bring a gift, take turns) or just run the game. Stepping
     * out of play takes their gift off the pile.
     */
    setHostPlays(requesterId: string, plays: boolean) {
        if (requesterId !== this.adminId) throw new Error("Only the host can choose whether they play.");
        if (this.status !== "LOBBY") throw new Error("Once the game has started, the host cannot switch between playing and hosting.");
        if (this.hostPlays === plays) return;
        this.hostPlays = plays;
        const name = this.players.get(requesterId)?.name ?? "The host";
        if (!plays) {
            const hadGift = this.gifts.some(g => g.submittedById === requesterId);
            this.gifts = this.gifts.filter(g => g.submittedById !== requesterId);
            this.recordEvent("HOST_ROLE", hadGift
                ? `${name} is just hosting this time, so their gift left the pile.`
                : `${name} is just hosting this time (no gift, no turn).`, requesterId);
        } else {
            this.recordEvent("HOST_ROLE", `${name} is playing too.`, requesterId);
        }
    }

    setCoAdmin(requesterId: string, targetId: string, enabled: boolean) {
        if (this.adminId !== requesterId) throw new Error("Only the host can choose co-hosts.");
        if (!this.players.has(targetId)) throw new Error("Player not found");
        if (targetId === this.adminId) throw new Error("The host cannot also be a co-host.");
        // The host's own choice either way: a stand-in they confirm becomes a regular co-host.
        this.standInIds.delete(targetId);
        const alreadyCoAdmin = this.coAdminIds.has(targetId);
        if ((enabled && alreadyCoAdmin) || (!enabled && !alreadyCoAdmin)) {
            return;
        }
        const requesterName = this.players.get(requesterId)?.name ?? "Admin";
        const targetName = this.players.get(targetId)?.name ?? "Player";
        if (enabled) {
            this.coAdminIds.add(targetId);
            this.recordEvent("CO_ADMIN_UPDATED", `${requesterName} made ${targetName} a co-host.`, requesterId);
        } else {
            this.coAdminIds.delete(targetId);
            this.recordEvent("CO_ADMIN_UPDATED", `${requesterName} removed ${targetName} as co-host.`, requesterId);
        }
    }

    /** Gives a player co-host powers because no host is around (see GameState.checkHostPresence). */
    /**
     * A new name for a player: their own, or anyone's for a host or co-host the host chose (not the
     * host's, unless it's the host). Names stay unique, ignoring case: a released seat is taken back
     * by typing its name. Returns false when nothing changed.
     */
    renamePlayer(requesterId: string, targetId: string, rawName: unknown): boolean {
        const target = this.players.get(targetId);
        if (!target || target.isBot) throw new Error("Player not found");
        const isSelf = requesterId === targetId;
        if (!isSelf) {
            if (!this.isAdminLike(requesterId) || this.standInIds.has(requesterId)) throw new Error("Only the host, or a co-host that the host chose, can change someone else's name.");
            if (targetId === this.adminId) throw new Error("Only the host can change the host's name.");
        }
        const name = sanitizePlayerName(rawName);
        if (!name) throw new Error("Type a name.");
        if (name === target.name) return false;
        const lower = name.toLowerCase();
        for (const [id, p] of this.players) {
            if (id !== targetId && sanitizePlayerName(p.name).toLowerCase() === lower) throw new Error("Someone in this game already has that name.");
        }
        const before = target.name;
        target.name = name;
        const requesterName = this.players.get(requesterId)?.name ?? "A host";
        this.recordEvent("RENAMED", isSelf ? `${before} is now ${name}.` : `${requesterName} changed ${before}'s name to ${name}.`, requesterId);
        return true;
    }

    /**
     * A player picks their figure's look (shared/look.ts), for themselves only, at any point in the
     * game: anything unknown in it is dropped, and nothing (or null) goes back to the automatic look.
     * Not logged: it's on show at the table. Returns false when nothing changed.
     */
    setLook(playerId: string, raw: unknown): boolean {
        const player = this.players.get(playerId);
        if (!player || player.isBot) throw new Error("Player not found");
        const look = sanitizeLook(raw);
        if (sameLook(look, player.look)) return false;
        if (look) player.look = look; else delete player.look;
        return true;
    }

    promoteStandInHost(playerId: string) {
        if (!this.players.has(playerId) || this.isAdminLike(playerId)) return;
        this.coAdminIds.add(playerId);
        this.standInIds.add(playerId);
        const name = this.players.get(playerId)?.name ?? "A player";
        this.recordEvent("STAND_IN_HOST", `The host is away, so ${name} is standing in as host.`, playerId);
    }

    /**
     * A host picks how many steals a gift can take before it locks: one of STEALS_PER_GIFT_OPTIONS,
     * in the lobby only. Gifts already in the pile take the new number. Returns whether it changed.
     */
    setStealsPerGift(raw: unknown, requesterId: string): boolean {
        if (!this.canManage(requesterId)) throw new Error("Only a host or co-host can change how many steals a gift can take.");
        if (this.status !== "LOBBY") throw new Error("The number of steals per gift can't change once the game has started.");
        const n = sanitizeStealsPerGift(raw);
        if (n === null) throw new Error(`Pick from ${STEALS_PER_GIFT_OPTIONS[0]} to ${STEALS_PER_GIFT_OPTIONS.at(-1)} steals per gift.`);
        if (n === this.stealsPerGift) return false;
        this.stealsPerGift = n;
        for (const gift of this.gifts) gift.stealsLeft = n;
        return true;
    }

    /** A host turns boomerang mode on or off, in the lobby only. Returns whether it changed. */
    setBoomerang(on: boolean, requesterId: string): boolean {
        if (!this.canManage(requesterId)) throw new Error("Only a host or co-host can turn boomerang mode on or off.");
        if (this.status !== "LOBBY") throw new Error("Boomerang mode can't change once the game has started.");
        if (on === this.boomerang) return false;
        this.boomerang = on;
        const name = this.players.get(requesterId)?.name ?? "The host";
        this.recordEvent("BOOMERANG_SET", on
            ? `${name} turned on boomerang mode: after everyone's turn, play comes back the other way.`
            : `${name} turned off boomerang mode.`, requesterId);
        return true;
    }

    /** A host picks whether anyone may open, steal or swap for their own gift, in the lobby only. Returns whether it changed. */
    setNoOwnGift(on: boolean, requesterId: string): boolean {
        if (!this.canManage(requesterId)) throw new Error("Only a host or co-host can change the own-gift rule.");
        if (this.status !== "LOBBY") throw new Error("The own-gift rule can't change once the game has started.");
        if (on === this.noOwnGift) return false;
        this.noOwnGift = on;
        const name = this.players.get(requesterId)?.name ?? "The host";
        this.recordEvent("OWN_GIFT_SET", on
            ? `${name} set the own-gift rule: nobody opens, steals or swaps for the gift they brought.`
            : `${name} set the own-gift rule: you may take your own gift back, but nobody can hand it to you.`, requesterId);
        return true;
    }

    /** `waitingOn`: names of players who haven't said they're ready yet (only Force Start skips them). */
    startGame(customOrder?: string[], requesterId?: string, force = false, opts: { waitingOn?: string[]; /** Log it as a plain start (a demo skips the checks, but nobody forced anything). */ plainStart?: boolean } = {}) {
        if (this.status !== "LOBBY") return;
        if (requesterId && !this.isAdminLike(requesterId)) {
            throw new Error("Only a host or co-host can start the game.");
        }
        const gifters = this.gifterIds();
        if (!force) {
            if (gifters.length < 2) throw new Error(this.hostPlays
                ? "The game needs 2 or more players to start."
                : "The game needs 2 or more players with gifts to start (the host is just hosting).");
            if (this.gifts.length < gifters.length) throw new Error("Every player must add a gift before the game starts.");
            const waitingOn = opts.waitingOn ?? [];
            if (waitingOn.length > 0) {
                const names = waitingOn.length <= 3 ? waitingOn.join(", ") : `${waitingOn.slice(0, 3).join(", ")} and ${waitingOn.length - 3} more`;
                throw new Error(`Waiting for ${names} to say they're ready. (Force Start in Host tools starts anyway.)`);
            }
        }
        if (gifters.length === 0) throw new Error("The game needs 1 or more players to start.");

        // Work out the turn order first so a bad request can't leave the game half-started.
        let turnOrder: string[];
        if (Array.isArray(customOrder)) {
            // Keep known players once each, in the requested order, then append anyone left out.
            const seen = new Set<string>();
            turnOrder = [];
            for (const id of customOrder) {
                if (typeof id === "string" && this.isGifter(id) && !seen.has(id)) {
                    seen.add(id);
                    turnOrder.push(id);
                }
            }
            for (const id of gifters) {
                if (!seen.has(id)) turnOrder.push(id);
            }
        } else {
            turnOrder = shuffled(gifters);
        }

        this.status = "PLAYING";
        this.turnOrder = turnOrder;
        // Every gift starts play with the game's full count of steals (nothing can have used one yet).
        for (const gift of this.gifts) gift.stealsLeft = this.stealsPerGift;
        // Shuffle the pile so a gift's position doesn't reveal who added it.
        this.gifts = shuffled(this.gifts);

        this.currentPlayerIndex = 0;
        this.lastSteal = null;
        this.lastUnwrappedGiftId = null;
        this.firstMoverId = null;
        this.reversePass = null;
        this.tally = { steals: {}, robbed: {}, sold: {} };
        this.startedAt = Date.now();
        // Picks the first player who can actually move (with no gifts at all, the game just ends).
        this.advanceTurn();
        if (requesterId) {
            const requesterName = this.players.get(requesterId)?.name ?? "A player";
            this.recordEvent(
                force && !opts.plainStart ? "FORCE_STARTED" : "STARTED",
                force && !opts.plainStart ? `${requesterName} force-started the game.` : `${requesterName} started the game.`,
                requesterId
            );
        }
    }

    /**
     * Older "Force Next Turn" action. It used to drop the player for good (they never got a gift);
     * now it means "move them to the back", or "keep for them" on the final turn.
     */
    forceAdvanceTurn(requesterId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only a host or co-host can move the game to the next turn.");
        if (this.status === "FINAL_STEAL") this.playForActivePlayer();
        else this.deferTurn(requesterId);
    }

    forceEndGame(requesterId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only a host or co-host can end the game.");
        if (this.status === "ENDED") return;
        this.status = "ENDED";
        this.setActive(null);
        this.lastSteal = null;
        const requesterName = this.players.get(requesterId)?.name ?? "A player";
        this.recordEvent("FORCED_END_GAME", `${requesterName} force-ended the game.`, requesterId);
    }

    /**
     * Practice tool: `playerId` jumps the line to go next (straight after the turn being played now).
     * Only someone still waiting for a turn can.
     */
    moveUpNext(playerId: string) {
        if (this.status !== "PLAYING") throw new Error("You can only go next while the game is on.");
        if (this.activePlayerId === playerId) throw new Error("It's your turn already.");
        if (this.gifts.some(g => g.ownerId === playerId)) throw new Error("You've had your turn.");
        const index = this.turnOrder.indexOf(playerId);
        if (index < 0) throw new Error("You're just hosting.");
        if (index <= this.currentPlayerIndex) throw new Error("You've had your turn.");
        if (index === this.currentPlayerIndex + 1) return; // next already
        this.turnOrder.splice(index, 1);
        this.turnOrder.splice(this.currentPlayerIndex + 1, 0, playerId);
    }

    /**
     * The same jump (`moveUpNext`), made in a `moveState()` kept for undo: an undo puts that whole
     * turn order back, so without this it would quietly send the player back to their old spot.
     * They land straight after the turn the undo goes back to. A snapshot where they aren't
     * waiting further back than that (their own turn, next already, played, not in line) is left alone.
     */
    moveUpNextInSnapshot(snapshot: ReturnType<GameLogic["moveState"]>, playerId: string) {
        if (snapshot.status !== "PLAYING" || snapshot.activePlayerId === playerId) return;
        if (snapshot.gifts.some(g => g.ownerId === playerId)) return;
        const index = snapshot.turnOrder.indexOf(playerId);
        if (index <= snapshot.currentPlayerIndex + 1) return;
        snapshot.turnOrder.splice(index, 1);
        snapshot.turnOrder.splice(snapshot.currentPlayerIndex + 1, 0, playerId);
    }

    /**
     * Host tool for a stuck turn: the active player goes to the back of the line and plays later.
     * `override` lets a non-host do it once a turn has been stuck long enough (an away host).
     */
    deferTurn(requesterId: string, override = false) {
        if (!override && !this.isAdminLike(requesterId)) throw new Error("Only a host or co-host can send a player to the back of the line.");
        if (this.status === "FINAL_STEAL") throw new Error("On the final turn, a player cannot go to the back of the line. Pick for them, or remove them instead.");
        if (this.status !== "PLAYING" || !this.activePlayerId) return;
        const deferredId = this.activePlayerId;
        const index = this.turnOrder.indexOf(deferredId);
        if (index < 0) return;
        // Is anyone else still waiting for a turn? If not, "go last" would hand it straight back.
        const someoneElseWaiting = this.turnOrder.slice(this.currentPlayerIndex)
            .some(id => id !== deferredId && !this.gifts.some(g => g.ownerId === id) && this.hasLegalMove(id));
        if (!someoneElseWaiting) {
            throw new Error("Nobody else is waiting, so this player cannot go to the back of the line. Mark them away instead.");
        }
        this.turnOrder.splice(index, 1);
        if (index < this.currentPlayerIndex) this.currentPlayerIndex--;
        this.turnOrder.push(deferredId);
        // lastSteal stays: whoever was just robbed still can't take that gift straight back later.
        const requesterName = this.players.get(requesterId)?.name ?? "A player";
        const deferredName = this.players.get(deferredId)?.name ?? "A player";
        this.recordEvent("TURN_DEFERRED", `${requesterName} moved ${deferredName} to the back of the line.`, requesterId);
        this.setActive(null);
        this.advanceTurn();
    }

    /**
     * Makes a move for the active player: opens a random wrapped gift (or steals, if none are left),
     * or keeps on the final turn. Used for players on auto-play.
     */
    playForActivePlayer() {
        const targetId = this.activePlayerId;
        if (!targetId || (this.status !== "PLAYING" && this.status !== "FINAL_STEAL")) return;
        if (this.status === "FINAL_STEAL") {
            this.passFinalSteal(targetId, false);
            return;
        }
        const wrapped = this.unwrappable(targetId);
        if (wrapped.length > 0) {
            this.unwrapGift(targetId, wrapped[Math.floor(Math.random() * wrapped.length)].id, false);
            return;
        }
        const stealable = this.gifts.filter(g => this.isStealable(targetId, g));
        if (stealable.length > 0) {
            this.stealGift(targetId, stealable[Math.floor(Math.random() * stealable.length)].id, "auto");
        }
    }

    /** The moves the active player could make right now (what the group votes on when they're away). */
    moveOptions(): MoveOption[] {
        const playerId = this.activePlayerId;
        if (!playerId || (this.status !== "PLAYING" && this.status !== "FINAL_STEAL")) return [];
        const options: MoveOption[] = [];
        if (this.status === "FINAL_STEAL") options.push({ id: "keep", kind: "keep" });
        else if (this.unwrappable(playerId).length > 0) options.push({ id: "unwrap", kind: "unwrap" });
        for (const g of this.gifts) {
            if (this.isStealable(playerId, g)) options.push({ id: `steal:${g.id}`, kind: "steal", giftId: g.id });
        }
        return options;
    }

    /** Makes one of `moveOptions()` for the active player. Returns false if it's no longer possible. */
    applyMoveOption(optionId: string): boolean {
        const playerId = this.activePlayerId;
        const option = this.moveOptions().find(o => o.id === optionId);
        if (!playerId || !option) return false;
        if (option.kind === "keep") this.passFinalSteal(playerId, false);
        else if (option.kind === "steal") this.stealGift(playerId, option.giftId!, "vote");
        else {
            const wrapped = this.unwrappable(playerId);
            this.unwrapGift(playerId, wrapped[Math.floor(Math.random() * wrapped.length)].id, false);
        }
        return true;
    }

    /** The parts of the state a move changes (used for undo). */
    moveState() {
        return structuredClone({
            gifts: this.gifts,
            status: this.status,
            turnOrder: this.turnOrder,
            currentPlayerIndex: this.currentPlayerIndex,
            activePlayerId: this.activePlayerId,
            lastSteal: this.lastSteal,
            lastUnwrappedGiftId: this.lastUnwrappedGiftId,
            firstMoverId: this.firstMoverId,
            tally: this.tally,
            reversePass: this.reversePass,
        });
    }

    /** Puts back a `moveState()`. Players, hosts and the activity log are left as they are. */
    restoreMoveState(snapshot: ReturnType<GameLogic["moveState"]>) {
        this.gifts = structuredClone(snapshot.gifts);
        this.status = snapshot.status;
        this.turnOrder = snapshot.turnOrder.filter(id => this.players.has(id));
        this.currentPlayerIndex = snapshot.currentPlayerIndex;
        this.lastSteal = snapshot.lastSteal ? { ...snapshot.lastSteal } : null;
        this.lastUnwrappedGiftId = snapshot.lastUnwrappedGiftId ?? null;
        this.firstMoverId = snapshot.firstMoverId ?? null;
        this.reversePass = snapshot.reversePass ? structuredClone(snapshot.reversePass) : null;
        this.tally = structuredClone({ steals: snapshot.tally?.steals ?? {}, robbed: snapshot.tally?.robbed ?? {}, sold: snapshot.tally?.sold ?? {} });
        const active = snapshot.activePlayerId && this.players.has(snapshot.activePlayerId) ? snapshot.activePlayerId : null;
        this.setActive(null); // restart the turn clock
        this.setActive(active);
    }

    /**
     * Puts a player on (or takes them off) auto-play. They stay in the game and get a gift; the game
     * just moves for them. Hosts can do this for anyone; with `override` (the turn has been stuck
     * a long time) any player can do it for the player whose turn it is.
     */
    setAutoPlay(requesterId: string, targetId: string, enabled: boolean, override = false) {
        const target = this.players.get(targetId);
        if (!target) throw new Error("Player not found");
        const isSelf = requesterId === targetId;
        if (!isSelf && !this.isAdminLike(requesterId) && !(override && targetId === this.activePlayerId)) {
            throw new Error("Only a host or co-host can do that.");
        }
        if (this.status === "ENDED") return;
        // A host who only hosts takes no turns, so there's nothing to play for them.
        if (enabled && !this.isGifter(targetId)) return;
        if (!!target.autoPlay === enabled) return;
        if (enabled) target.autoPlay = true;
        else delete target.autoPlay;
        const requesterName = this.players.get(requesterId)?.name ?? "A player";
        this.recordEvent("AUTO_PLAY", enabled
            ? (isSelf ? `${target.name} stepped away. Everyone else votes on their moves until they're back.` : `${requesterName} marked ${target.name} away. Everyone else votes on their moves until they're back.`)
            : `${target.name} is back and playing again.`, requesterId);
    }

    /**
     * A late arrival mid-game: they bring a gift (into the wrapped pile) and take a turn after
     * everyone already in line. Not on the final turn, when everyone has already played.
     */
    addLatePlayer(id: string, name: string, giftDescription: string, icon?: unknown, wrap?: unknown) {
        if (this.status !== "PLAYING") throw new Error("Cannot add players now: the game is on its final turn or over");
        const safeGift = sanitizeGiftDescription(giftDescription);
        if (!safeGift) throw new Error("A late arrival must bring a gift. Type the gift that they brought.");
        this.addPlayer(id, name);
        const safeIcon = sanitizeGiftIcon(icon);
        this.gifts.push({ id: this.generateId(), description: safeGift, submittedById: id, ownerId: null, isUnwrapped: false, stealsLeft: this.stealsPerGift, ...(safeIcon ? { icon: safeIcon } : {}), wrap: sanitizeWrap(wrap) ?? guessWrap(safeGift).wrap });
        this.turnOrder.push(id);
    }

    /** A player leaving the lobby takes their seat and gift with them (the host keeps theirs). */
    leaveLobby(playerId: string) {
        if (this.status !== "LOBBY" || playerId === this.adminId) return;
        const player = this.players.get(playerId);
        if (!player) return;
        this.coAdminIds.delete(playerId);
        this.standInIds.delete(playerId);
        this.players.delete(playerId);
        this.gifts = this.gifts.filter(g => g.submittedById !== playerId);
        this.recordEvent("PLAYER_REMOVED", `${player.name} left the lobby.`, playerId);
    }

    /** Lobby only (like kicking someone from a table before it starts): the player and their gift are removed. */
    removePlayer(requesterId: string, targetId: string) {
        if (!this.isAdminLike(requesterId)) throw new Error("Only a host or co-host can remove players.");
        if (this.status !== "LOBBY") throw new Error("Cannot remove players once the game has started. Mark them away instead.");
        const target = this.players.get(targetId);
        if (!target) throw new Error("Player not found");
        if (targetId === requesterId) throw new Error("You cannot remove yourself.");
        if (targetId === this.adminId) throw new Error("Nobody can remove the host.");
        const requesterName = this.players.get(requesterId)?.name ?? "Admin";
        this.coAdminIds.delete(targetId);
        this.standInIds.delete(targetId);
        this.players.delete(targetId);
        this.gifts = this.gifts.filter(g => g.submittedById !== targetId);
        this.recordEvent("PLAYER_REMOVED", `${requesterName} removed ${target.name}.`, requesterId);
    }

    // Only an accepted move of their own brings an away player back. Do this before
    // recording the move so it stays the newest event, even when it ends the game.
    private returnIfAway(playerId: string) {
        if (this.players.get(playerId)?.autoPlay) this.setAutoPlay(playerId, playerId, false);
    }

    unwrapGift(playerId: string, giftId: string, chosen = true) {
        // During the final turn the first player already holds a gift: they may only swap or keep.
        if (this.status !== "PLAYING") return;
        if (playerId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.ownerId || gift.isUnwrapped) return;
        if (!this.canUnwrap(playerId, gift)) {
            throw new Error("That's the gift you brought. Open a different one, or steal one.");
        }

        if (chosen) this.returnIfAway(playerId);
        this.firstMoverId ??= playerId;
        gift.ownerId = playerId;
        gift.isUnwrapped = true;
        this.lastSteal = null;
        this.lastUnwrappedGiftId = gift.id;
        const playerName = this.players.get(playerId)?.name ?? "A player";
        this.recordEvent("UNWRAPPED", `${playerName} unwrapped a gift.`, playerId);

        this.advanceTurn();
    }

    /**
     * True when `playerId` may open this wrapped gift (ignores whose turn it is). With `noOwnGift`, not
     * the gift they brought, unless there's nothing else to open and nothing to steal.
     */
    canUnwrap(playerId: string, gift: Gift): boolean {
        if (gift.isUnwrapped || gift.ownerId) return false;
        if (!this.noOwnGift || gift.submittedById !== playerId) return true;
        const otherWrapped = this.gifts.some(g => !g.isUnwrapped && !g.ownerId && g.submittedById !== playerId);
        return !otherWrapped && !this.gifts.some(g => this.isStealable(playerId, g));
    }

    /** The wrapped gifts `playerId` may open right now. */
    unwrappable(playerId: string): Gift[] {
        return this.gifts.filter(g => this.canUnwrap(playerId, g));
    }

    /** True when `playerId` may steal `gift` right now (ignores whose turn it is). */
    isStealable(playerId: string, gift: Gift): boolean {
        if (!gift.isUnwrapped || !gift.ownerId || gift.ownerId === playerId || gift.stealsLeft <= 0) {
            return false;
        }
        // With the own-gift rule on, nobody takes back the gift they brought.
        if (this.noOwnGift && gift.submittedById === playerId) return false;
        if (this.lastSteal && this.lastSteal.giftId === gift.id && this.lastSteal.victimId === playerId) {
            return false;
        }
        if (this.status === "FINAL_STEAL") {
            // A final swap needs a gift to hand over.
            const mine = this.gifts.find(g => g.ownerId === playerId);
            if (!mine) return false;
            // The last word's swap never hands someone the gift they brought. On boomerang's way back it
            // may: a steal there is a trade they didn't choose (and nobody takes their own: noOwnGift above).
            if (!this.reversePass) {
                if (mine.submittedById && mine.submittedById === gift.ownerId) return false;
            }
            // Frozen stays frozen: a locked gift stays with whoever holds it, last word included.
            if (mine.stealsLeft <= 0) return false;
        }
        return true;
    }

    /** A vote can sell a gift without earning the absent player credit for choosing it. */
    private countSteal(thiefId: string, victimId: string, giftId: string, source: StealSource) {
        if (source !== "auto" && this.pinged.get(giftId) === victimId) {
            this.tally.sold[victimId] = (this.tally.sold[victimId] ?? 0) + 1;
        }
        if (source === "player") this.tally.steals[thiefId] = (this.tally.steals[thiefId] ?? 0) + 1;
        this.tally.robbed[victimId] = (this.tally.robbed[victimId] ?? 0) + 1;
    }

    /**
     * What's worth knowing about a steal for how it plays out (shared/stealFlair.ts), as it happens:
     * call it once the gift has changed hands, before the steal is counted.
     */
    private stealFacts(thiefId: string, victimId: string, gift: Gift, swap: boolean): StealFacts {
        const n = Object.values(this.tally.robbed).reduce((a, b) => a + b, 0);
        const revenge = this.events.some(e => (e.type === "STOLEN" || e.type === "SWAPPED") && e.actorId === victimId && e.steal?.fromId === thiefId);
        return {
            giftId: gift.id,
            fromId: victimId,
            n,
            seed: hashString(`${this.startedAt ?? 0}:${this.turnOrder.join(",")}`),
            heat: Math.max(1, this.stealsPerGift - gift.stealsLeft),
            ...(gift.stealsLeft <= 0 ? { locks: true as const } : {}),
            ...(revenge ? { revenge: true as const } : {}),
            ...(!swap && this.lastUnwrappedGiftId === gift.id ? { fresh: true as const } : {}),
            ...(victimId === this.adminId ? { host: true as const } : {}),
            ...(swap ? { swap: true as const } : {}),
            ...(swap && this.reversePass ? { wayBack: true as const } : {}),
            ...(gift.wrap?.size ? { size: gift.wrap.size } : {}),
            ...(soundsFragile(gift.description) ? { fragile: true as const } : {}),
        };
    }

    stealGift(thiefId: string, giftId: string, source: StealSource = "player") {
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") return;
        if (thiefId !== this.activePlayerId) return;

        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift) return;
        if (this.lastSteal && this.lastSteal.giftId === gift.id && this.lastSteal.victimId === thiefId) {
            throw new Error("Someone just took this gift from you, so you cannot steal it back now. Steal a different gift, or unwrap a new one.");
        }
        if (!this.isStealable(thiefId, gift)) return;

        if (source === "player") this.returnIfAway(thiefId);
        const victimId = gift.ownerId!;
        this.firstMoverId ??= thiefId;
        const thiefName = this.players.get(thiefId)?.name ?? "A player";
        const victimName = this.players.get(victimId)?.name ?? "another player";

        if (this.status === "FINAL_STEAL") {
            // Final turn: the first player swaps their gift for any eligible opened gift, then the game ends.
            // In boomerang mode's reverse pass, it's a steal: the robbed player gets the thief's gift and moves next.
            const thiefGift = this.gifts.find(g => g.ownerId === thiefId)!;
            gift.ownerId = thiefId;
            gift.stealsLeft--;
            const facts = this.stealFacts(thiefId, victimId, gift, true);
            this.countSteal(thiefId, victimId, giftId, source);
            thiefGift.ownerId = victimId;
            this.lastUnwrappedGiftId = null;
            if (this.reversePass) {
                const pass = this.reversePass;
                // Answering a steal uses up your own turn later on the way back (player 1's last word aside).
                if (pass.answering && !pass.answered.includes(thiefId)) pass.answered.push(thiefId);
                pass.chain = pass.answering ? [...pass.chain, victimId] : [thiefId, victimId];
                // Player 1's last word: a steal on the way back's last turn ends the game, with no answer.
                if (!pass.answering && pass.index === pass.order.length - 1) {
                    this.lastSteal = null;
                    pass.answering = false;
                    pass.chain = [];
                    pass.index = pass.order.length;
                    this.status = "ENDED";
                    this.setActive(null);
                    this.recordEvent("SWAPPED", `${thiefName} stole from ${victimName} to end the game, and ${victimName} gets ${thiefName}'s gift.`, thiefId, facts);
                    return;
                }
                // The robbed player can't take it straight back (they can steal anything else, or keep).
                this.lastSteal = { giftId: gift.id, victimId };
                if (this.gifts.some(g => this.isStealable(victimId, g))) {
                    this.recordEvent("SWAPPED", `${thiefName} stole from ${victimName}, who gets ${thiefName}'s gift and goes next.`, thiefId, facts);
                    pass.answering = true;
                    this.setActive(victimId, true);
                    return;
                }
                // Nothing they could steal: keeping is their only move, so play goes on.
                this.recordEvent("SWAPPED", `${thiefName} stole from ${victimName}, who gets ${thiefName}'s gift and has nothing left to steal.${this.chainLine()}`, thiefId, facts);
                pass.answering = false;
                pass.chain = [];
                this.nextReverseTurn();
                return;
            }
            this.lastSteal = null;
            this.status = "ENDED";
            this.setActive(null);
            this.recordEvent("SWAPPED", `${thiefName} swapped gifts with ${victimName} to end the game.`, thiefId, facts);
            return;
        }

        gift.ownerId = thiefId;
        gift.stealsLeft--;
        const facts = this.stealFacts(thiefId, victimId, gift, false);
        this.countSteal(thiefId, victimId, giftId, source);
        this.lastSteal = { giftId: gift.id, victimId };
        this.lastUnwrappedGiftId = null;
        this.recordEvent("STOLEN", `${thiefName} stole from ${victimName}.`, thiefId, facts);

        // The victim goes next (out of the normal turn order).
        this.setActive(victimId);
        if (!this.hasLegalMove(victimId)) {
            // Nothing else to do (no wrapped gifts, nothing else stealable): waive the steal-back block.
            this.lastSteal = null;
            if (!this.hasLegalMove(victimId)) {
                // Still stuck (everything is locked): move on rather than freezing the game.
                this.advanceTurn();
            }
        }
    }

    /** True when `playerId` could unwrap or steal something right now. */
    hasLegalMove(playerId: string): boolean {
        if (this.gifts.some(g => !g.isUnwrapped && !g.ownerId)) return true; // (one of them is always openable: see canUnwrap)
        return this.gifts.some(g => this.isStealable(playerId, g));
    }

    advanceTurn() {
        // Next scheduled player who still needs a gift and can actually do something.
        // (Players can already hold a gift if they were robbed earlier and picked again. With a
        // force-started game there may be fewer gifts than players, so some players get skipped.)
        for (let i = this.currentPlayerIndex; i < this.turnOrder.length; i++) {
            const scheduledPlayerId = this.turnOrder[i];
            const hasGift = this.gifts.some(g => g.ownerId === scheduledPlayerId);
            if (!hasGift && this.hasLegalMove(scheduledPlayerId)) {
                this.currentPlayerIndex = i;
                this.setActive(scheduledPlayerId);
                return;
            }
        }
        this.currentPlayerIndex = this.turnOrder.length;

        // Everyone has had their turn: the first player gets a final swap-or-keep.
        const firstPlayerId = this.firstMoverId ?? this.turnOrder[0];
        if (this.status === "PLAYING" && this.boomerang) {
            // Boomerang mode: play comes back the other way instead (it ends on the first player).
            if (this.startReversePass(firstPlayerId)) return;
        } else if (this.status === "PLAYING" && firstPlayerId && this.gifts.some(g => g.ownerId === firstPlayerId)) {
            this.status = "FINAL_STEAL";
            this.setActive(firstPlayerId, true);
            return;
        }

        this.status = "ENDED";
        this.setActive(null);
    }

    /**
     * Boomerang mode: every gift is open and everyone has had their turn, so play comes back the other
     * way. Everyone holding a gift gets one move, in reverse turn order, ending on the first player
     * (who has the final word). False when there's nobody to play it (the game just ends).
     */
    private startReversePass(firstPlayerId: string | undefined): boolean {
        const order = [...this.turnOrder].reverse().filter(id => this.gifts.some(g => g.ownerId === id));
        if (firstPlayerId && order.includes(firstPlayerId)) {
            order.splice(order.indexOf(firstPlayerId), 1);
            order.push(firstPlayerId);
        }
        if (order.length === 0) return false;
        this.status = "FINAL_STEAL";
        this.lastSteal = null;
        this.reversePass = { order, index: -1, answering: false, answered: [], chain: [] };
        this.recordEvent("BOOMERANG", "Boomerang! After everyone's turn, play comes back the other way, and everyone gets one more move.");
        this.nextReverseTurn();
        return true;
    }

    /** A steal chain on the way back (two steals or more), as one line for the feed: " Steal chain: C → A → B." */
    private chainLine(): string {
        const chain = this.reversePass?.chain ?? [];
        if (chain.length < 3) return "";
        const names = chain.map(id => this.players.get(id)?.name ?? "A player");
        // A long one is cut to its ends, with how many steals it was (one fewer than the names: the last one kept or stopped).
        if (names.length > 6) return ` Steal chain: ${names.slice(0, 3).join(" → ")} → … → ${names.slice(-2).join(" → ")} (${names.length - 1} steals).`;
        return ` Steal chain: ${names.join(" → ")}.`;
    }

    /**
     * The next player in the way back's order (after a steal's robbed player has answered it). Someone
     * with no steal to make (only locked gifts, or theirs is locked) is passed over: their only move is
     * to keep. So is someone who already answered a steal (that was their move), unless it's the last
     * turn (player 1's last word). After the last one, the game is over.
     */
    private nextReverseTurn() {
        const pass = this.reversePass!;
        for (pass.index++; pass.index < pass.order.length; pass.index++) {
            const id = pass.order[pass.index];
            if (!this.players.has(id) || !this.gifts.some(g => g.ownerId === id)) continue;
            if (pass.answered.includes(id) && pass.index < pass.order.length - 1) continue;
            if (!this.gifts.some(g => this.isStealable(id, g))) continue;
            this.setActive(id, true);
            return;
        }
        pass.index = pass.order.length;
        this.status = "ENDED";
        this.setActive(null);
    }

    passFinalSteal(playerId: string, chosen = true) {
        if (this.status !== "FINAL_STEAL") return;
        if (this.activePlayerId !== playerId) return;
        if (chosen) this.returnIfAway(playerId);

        if (this.reversePass) {
            // On the way back: keeping is a move too (answering a steal with it uses up your turn), and play goes on.
            const pass = this.reversePass;
            this.lastSteal = null;
            if (pass.answering && !pass.answered.includes(playerId)) pass.answered.push(playerId);
            const name = this.players.get(playerId)?.name ?? "A player";
            this.recordEvent("PASSED_FINAL", `${name} kept their gift.${pass.answering ? this.chainLine() : ""}`, playerId);
            pass.answering = false;
            pass.chain = [];
            this.nextReverseTurn();
            return;
        }

        // The first player chooses to keep their gift.
        this.status = "ENDED";
        this.lastSteal = null;
        this.setActive(null);
        const playerName = this.players.get(playerId)?.name ?? "A player";
        this.recordEvent("PASSED_FINAL", `${playerName} kept their gift and ended the game.`, playerId);
    }

    /**
     * Shaking a wrapped gift on the pile: only on your turn (everyone else can look, not touch).
     * Returns what it weighs and what you hear.
     */
    shakeGift(playerId: string, giftId: string): { weight: WrapWeight; sound: WrapSound } {
        if (this.status !== "PLAYING" && this.status !== "FINAL_STEAL") throw new Error("Gifts can be shaken once the game starts.");
        if (playerId !== this.activePlayerId) throw new Error("You can shake a gift only on your turn.");
        const gift = this.gifts.find(g => g.id === giftId);
        if (!gift || gift.isUnwrapped || gift.ownerId) throw new Error("You can shake only the wrapped gifts on the pile.");
        const wrap = (gift.wrap as Wrap | undefined) ?? guessWrap(gift.description).wrap;
        return { weight: wrap.weight, sound: soundOf(wrap) };
    }

    /**
     * Public state for one viewer. While the game is in progress, the contents of wrapped
     * gifts are hidden from everyone except the person who brought that gift, and nobody
     * is told who brought anyone else's gift.
     */
    /**
     * What `viewerId` may see. Who brought which gift stays private (each player sees only their own)
     * until the game ends, or, with `giversOnOpen`, until that gift is opened.
     */
    getState(viewerId: string | null = null, opts: { giversOnOpen?: boolean } = {}): Omit<PublicGameState, "connectedPlayerIds" | "demoMode" | "demoStopReason"> {
        const revealAll = this.status === "ENDED";
        const inLobby = this.status === "LOBBY";
        // Never send the giver-specific reason. The decision maker needs only legal moves.
        const swapTargets = viewerId && viewerId === this.activePlayerId && this.status === "FINAL_STEAL"
            ? this.gifts.filter(g => this.isStealable(viewerId, g)).map(g => g.id)
            : undefined;
        const gifts = this.gifts.map((g, index) => {
            const isMine = viewerId !== null && g.submittedById === viewerId;
            return {
                ...g,
                // In the lobby each gift arrives next to a "<name> added a gift" event, so a real ID
                // would let players track whose gift is whose after the start. Others get a placeholder.
                id: inLobby && !isMine ? `pending-${index}` : g.id,
                description: revealAll || g.isUnwrapped || isMine ? g.description : "",
                // The icon gives the gift away too, so it's hidden the same way.
                icon: revealAll || g.isUnwrapped || isMine ? g.icon : undefined,
                // So would the shop's link and photo.
                link: revealAll || g.isUnwrapped || isMine ? g.link : undefined,
                photo: revealAll || g.isUnwrapped || isMine ? g.photo : undefined,
                // The wrapping is on view once the game starts (in the lobby it would tie each gift to the
                // "<name> added a gift" event). Its weight and sound come from shaking it, so only the giver has them.
                wrap: !g.wrap ? undefined
                    : isMine || revealAll || g.isUnwrapped ? g.wrap
                    : inLobby ? undefined
                    : { size: g.wrap.size, shape: g.wrap.shape },
                submittedById: isMine || revealAll || (opts.giversOnOpen && g.isUnwrapped) ? g.submittedById : null,
            };
        });
        return {
            players: Array.from(this.players.values()).map(p => ({
                ...p,
                name: sanitizePlayerName(p.name) || (p.isBot ? "Bot" : "Player"),
                hasGift: this.gifts.some(g => g.ownerId === p.id || g.submittedById === p.id),
                isAdmin: p.id === this.adminId,
                isCoAdmin: this.coAdminIds.has(p.id),
                ...(this.standInIds.has(p.id) ? { isStandIn: true } : {}),
                ...(this.isGifter(p.id) ? {} : { hostOnly: true as const })
            })),
            gifts,
            events: this.events,
            status: this.status,
            turnOrder: this.turnOrder,
            activePlayerId: this.activePlayerId,
            currentPlayerIndex: this.currentPlayerIndex,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds),
            lastSteal: this.lastSteal,
            turnStartedAt: this.turnStartedAt,
            stealsPerGift: this.stealsPerGift,
            ...(this.boomerang ? { boomerang: true } : {}),
            ...(this.reversePass ? { reversePass: this.reversePass } : {}),
            ...(this.noOwnGift ? { noOwnGift: true } : {}),
            ...(swapTargets ? { swapTargets } : {}),
            ...(revealAll ? {
                endStats: {
                    steals: { ...this.tally.steals },
                    robbed: { ...this.tally.robbed },
                    sold: { ...this.tally.sold },
                    startedAt: this.startedAt,
                    // The last move, not the last line in the log (someone coming back to the results, a rename).
                    endedAt: [...this.events].reverse().find(e => PLAY_EVENTS.has(e.type))?.timestamp ?? null,
                },
            } : {}),
        };
    }

    // Persistable state for storage
    toState() {
        return {
            players: Array.from(this.players.entries()),
            gifts: this.gifts,
            events: this.events,
            status: this.status,
            turnOrder: this.turnOrder,
            currentPlayerIndex: this.currentPlayerIndex,
            activePlayerId: this.activePlayerId,
            adminId: this.adminId,
            coAdminIds: Array.from(this.coAdminIds),
            standInIds: Array.from(this.standInIds),
            lastSteal: this.lastSteal,
            turnStartedAt: this.turnStartedAt,
            firstMoverId: this.firstMoverId,
            tally: this.tally,
            startedAt: this.startedAt,
            ...(this.hostPlays ? {} : { hostPlays: false }),
            stealsPerGift: this.stealsPerGift,
            ...(this.boomerang ? { boomerang: true } : {}),
            ...(this.reversePass ? { reversePass: this.reversePass } : {}),
            ...(this.noOwnGift ? { noOwnGift: true } : {}),
        };
    }

    fromState(state: any) {
        const source = (state && typeof state === "object") ? state : {};
        const rawPlayers = Array.isArray(source.players) ? source.players : [];
        this.players = new Map(
            rawPlayers
                .filter((entry: any) => Array.isArray(entry) && typeof entry[0] === "string")
                .map((entry: any) => {
                    const id = entry[0];
                    const rawPlayer = (entry[1] && typeof entry[1] === "object") ? entry[1] : {};
                    const safeName = sanitizePlayerName(rawPlayer.name ?? "") || "Player";
                    const look = rawPlayer.isBot ? null : sanitizeLook(rawPlayer.look);
                    return [id, {
                        id,
                        name: safeName,
                        ...(rawPlayer.isBot ? { isBot: true } : {}),
                        ...(rawPlayer.autoPlay ? { autoPlay: true } : {}),
                        ...(look ? { look } : {})
                    } satisfies Player] as const;
                })
        );
        this.gifts = (Array.isArray(source.gifts) ? source.gifts : []).map((gift: any) => ({
            ...gift,
            submittedById: gift.submittedById ?? null
        }));
        this.events = Array.isArray(source.events) ? source.events : [];
        this.status = source.status === "LOBBY" || source.status === "PLAYING" || source.status === "FINAL_STEAL" || source.status === "ENDED"
            ? source.status
            : "LOBBY";
        this.turnOrder = Array.isArray(source.turnOrder)
            ? source.turnOrder.filter((id: unknown): id is string => typeof id === "string" && this.players.has(id))
            : [];
        this.currentPlayerIndex = Number.isInteger(source.currentPlayerIndex) && source.currentPlayerIndex >= 0
            ? source.currentPlayerIndex
            : 0;
        this.activePlayerId = typeof source.activePlayerId === "string" && this.players.has(source.activePlayerId)
            ? source.activePlayerId
            : null;
        this.adminId = typeof source.adminId === "string" && this.players.has(source.adminId)
            ? source.adminId
            : (this.players.size > 0 ? Array.from(this.players.keys())[0] : null);
        this.firstMoverId = typeof source.firstMoverId === "string" && this.players.has(source.firstMoverId) ? source.firstMoverId : null;
        this.turnStartedAt = typeof source.turnStartedAt === "number" && this.activePlayerId ? source.turnStartedAt : (this.activePlayerId ? Date.now() : null);
        const counts = (raw: unknown): Record<string, number> => Object.fromEntries(
            Object.entries(raw && typeof raw === "object" ? raw : {}).filter(([, n]) => Number.isInteger(n) && (n as number) > 0)) as Record<string, number>;
        this.pinged.clear();
        this.tally = { steals: counts(source.tally?.steals), robbed: counts(source.tally?.robbed), sold: counts(source.tally?.sold) };
        this.startedAt = typeof source.startedAt === "number" ? source.startedAt : null;
        // Older games never had a host who only hosts.
        this.hostPlays = source.hostPlays !== false;
        // Games saved before hosts could pick it lock gifts after the default number of steals.
        this.stealsPerGift = sanitizeStealsPerGift(source.stealsPerGift) ?? LEGACY_STEALS_PER_GIFT;
        this.boomerang = source.boomerang === true;
        this.noOwnGift = source.noOwnGift === true;
        this.reversePass = sanitizeReversePass(source.reversePass, id => this.players.has(id));
        const rawLastSteal = source.lastSteal;
        this.lastSteal = rawLastSteal && typeof rawLastSteal.giftId === "string" && typeof rawLastSteal.victimId === "string"
            ? { giftId: rawLastSteal.giftId, victimId: rawLastSteal.victimId }
            : null;
        this.coAdminIds = new Set(
            (Array.isArray(source.coAdminIds) ? source.coAdminIds : [])
                .filter((id: unknown): id is string => typeof id === "string" && id !== this.adminId && this.players.has(id))
        );
        this.standInIds = new Set(
            (Array.isArray(source.standInIds) ? source.standInIds : [])
                .filter((id: unknown): id is string => typeof id === "string" && this.coAdminIds.has(id))
        );
    }
}

/** A stored reverse pass, cleaned (null if it isn't one). `known` says which player ids still exist. */
export function sanitizeReversePass(raw: unknown, known: (playerId: string) => boolean): ReversePass | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as { order?: unknown; index?: unknown; answering?: unknown; answered?: unknown; chain?: unknown };
    if (!Array.isArray(r.order) || !Number.isInteger(r.index)) return null;
    const ids = (v: unknown) => (Array.isArray(v) ? v : []).filter((id): id is string => typeof id === "string" && known(id));
    const order = ids(r.order);
    const index = Math.max(-1, Math.min(order.length, r.index as number));
    // (An older pass's swappedAway is dropped: the way back's steals use the steal-back block, lastSteal.)
    return { order, index, answering: r.answering === true, answered: ids(r.answered), chain: ids(r.chain) };
}
