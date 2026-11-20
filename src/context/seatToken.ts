/**
 * Where this browser keeps its personal-link secret for a game.
 *
 * Normally it lives in localStorage (survives restarts, shared by tabs). But if a personal link for a
 * *different* seat is opened in a browser that already has a seat in that game (say the host checks
 * Nana's link in a new tab), that tab keeps the link in sessionStorage so it doesn't overwrite, and
 * hijack, the browser's own seat.
 */
const deviceKey = (gameId: string) => `white_elephant_token_${gameId}`;
const tabKey = (gameId: string) => `white_elephant_tab_token_${gameId}`;

function safe<T>(fn: () => T, fallback: T): T {
    try {
        return fn();
    } catch {
        return fallback;
    }
}

export function getSeatToken(gameId: string): string {
    return safe(() => sessionStorage.getItem(tabKey(gameId)) || localStorage.getItem(deviceKey(gameId)) || "", "");
}

export function setSeatToken(gameId: string, token: string) {
    safe(() => {
        if (sessionStorage.getItem(tabKey(gameId))) sessionStorage.setItem(tabKey(gameId), token);
        else localStorage.setItem(deviceKey(gameId), token);
    }, undefined);
}

export function clearSeatToken(gameId: string) {
    safe(() => {
        if (sessionStorage.getItem(tabKey(gameId))) sessionStorage.removeItem(tabKey(gameId));
        else localStorage.removeItem(deviceKey(gameId));
    }, undefined);
}

/** Stores a token from a personal link without clobbering a different seat this browser already holds. */
export function adoptLinkToken(gameId: string, token: string) {
    safe(() => {
        const existing = localStorage.getItem(deviceKey(gameId));
        if (!existing || existing === token) {
            sessionStorage.removeItem(tabKey(gameId));
            localStorage.setItem(deviceKey(gameId), token);
        } else {
            sessionStorage.setItem(tabKey(gameId), token);
        }
    }, undefined);
}

/** True when this tab plays a seat from a link opened here (not this browser's own seat). */
export function usingTabToken(gameId: string): boolean {
    return safe(() => !!sessionStorage.getItem(tabKey(gameId)), false);
}

/**
 * Demo games this tab started. A demo is a throwaway game, so its name (often the "Defacto" default)
 * must not become the name this browser offers next time, for example on a real invite.
 */
const demoKey = (gameId: string) => `white_elephant_demo_${gameId}`;

export function markDemoGame(gameId: string) {
    safe(() => sessionStorage.setItem(demoKey(gameId), "1"), undefined);
}

export function isDemoGame(gameId: string): boolean {
    return safe(() => !!sessionStorage.getItem(demoKey(gameId)), false);
}
