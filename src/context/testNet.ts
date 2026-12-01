/**
 * Test-only network faults for the game's WebSocket: lag, jitter, held-back messages and dropped
 * connections. Used by e2e/lag.spec.ts through `window.__wejNet`, which Playwright sets with
 * addInitScript before the page loads.
 *
 * Only ever reached behind `import.meta.env.DEV` (see GameContext.tsx), so production builds
 * leave it out entirely: `npm run build` and grep dist/ for "__wejNet" to check.
 *
 * Messages keep their order in each direction, like a real socket: each one is delivered at
 * max(previous delivery, now + base + random jitter). Independent random delays would reorder
 * frames, which TCP never does, and would invent bugs that can't happen.
 */

export interface WejNet {
    /** Delay before each message the page sends reaches the server. */
    outMs?: number;
    outJitterMs?: number;
    /** Delay before each message from the server reaches the page. */
    inMs?: number;
    inJitterMs?: number;
    /** Set by the hook: drop the current connection now (the page sees an abnormal close, 1006). */
    drop?: () => void;
    /** Set by the hook: hold back incoming messages for `ms`, then deliver them all, in order. */
    hold?: (ms: number) => void;
    /** Set by the hook: send a raw message on the current socket, bypassing the UI (with the out lag). */
    send?: (msg: unknown) => void;
    /** Set by the hook: the last STATE_UPDATE's state the page actually received. */
    lastState?: unknown;
    /** Set by the hook: every ERROR message the page received. */
    errors?: { code?: string; message?: string }[];
    /** Set by the hook: how many sockets this page has opened. */
    opened?: number;
    /** Set by the hook: this page's player id (from JOINED). */
    me?: string;
}

declare global {
    interface Window { __wejNet?: WejNet }
}

const delay = (base = 0, jitter = 0) => Math.max(0, base + Math.random() * jitter);

type Handler<E> = ((ev: E) => void) | null;

let current: FaultySocket | null = null;

class FaultySocket {
    onopen: Handler<Event> = null;
    onmessage: Handler<MessageEvent> = null;
    onerror: Handler<Event> = null;
    onclose: Handler<CloseEvent> = null;

    private real: WebSocket;
    private outAt = 0;
    private inAt = 0;
    private heldUntil = 0;
    private dropped = false;

    constructor(url: string, private net: WejNet) {
        this.real = new WebSocket(url);
        // Every incoming event, the close included, waits its turn behind the messages before it.
        this.real.onopen = e => this.incoming(() => this.onopen?.(e));
        this.real.onmessage = e => this.incoming(() => {
            // Only what the page's current socket hears (the page ignores a replaced one, too).
            if (current === this) {
                try {
                    const data = JSON.parse(e.data as string);
                    if (data?.type === "STATE_UPDATE") net.lastState = data.state;
                    if (data?.type === "JOINED") net.me = data.playerId;
                    if (data?.type === "ERROR") (net.errors ??= []).push({ code: data.code, message: data.message });
                } catch { /* not ours to judge */ }
            }
            this.onmessage?.(e);
        });
        this.real.onerror = e => this.incoming(() => this.onerror?.(e));
        this.real.onclose = e => this.incoming(() => this.onclose?.(e));
    }

    get readyState() { return this.dropped ? WebSocket.CLOSED : this.real.readyState; }
    get url() { return this.real.url; }

    send(data: string) {
        const at = Math.max(this.outAt, Date.now() + delay(this.net.outMs, this.net.outJitterMs));
        this.outAt = at;
        window.setTimeout(() => {
            // A message sent just before a drop is lost with the connection, as on a real network.
            if (!this.dropped && this.real.readyState === WebSocket.OPEN) this.real.send(data);
        }, at - Date.now());
    }

    close(code?: number, reason?: string) {
        this.real.close(code, reason);
    }

    hold(ms: number) {
        this.heldUntil = Math.max(this.heldUntil, Date.now() + ms);
    }

    /** The connection dies under the page: no clean close frame, just an abnormal close. */
    drop() {
        if (this.dropped) return;
        this.dropped = true;
        const real = this.real;
        real.onopen = real.onmessage = real.onerror = real.onclose = null;
        try { real.close(); } catch { /* already gone */ }
        const ev = new CloseEvent("close", { code: 1006, reason: "", wasClean: false });
        window.setTimeout(() => this.onclose?.(ev), 0);
    }

    private incoming(deliver: () => void) {
        if (this.dropped) return;
        const at = Math.max(this.inAt, this.heldUntil, Date.now() + delay(this.net.inMs, this.net.inJitterMs));
        this.inAt = at;
        window.setTimeout(() => { if (!this.dropped) deliver(); }, at - Date.now());
    }
}

/** A WebSocket with the page's test network faults applied (or a plain one, if none are set). */
export function openTestSocket(url: string): WebSocket {
    const net = window.__wejNet;
    if (!net) return new WebSocket(url);
    const sock = new FaultySocket(url, net);
    current = sock;
    net.opened = (net.opened ?? 0) + 1;
    net.drop = () => sock.drop();
    net.hold = ms => sock.hold(ms);
    net.send = msg => sock.send(JSON.stringify(msg));
    return sock as unknown as WebSocket;
}
