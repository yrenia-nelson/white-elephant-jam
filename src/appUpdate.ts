import { useEffect, useState } from 'react';
import { updateNeeded, type VersionInfo } from '../shared/version';

/**
 * Bringing open pages onto a new deploy, gently.
 *
 * Deploys don't drop players any more (Durable Objects keep their WebSockets across a code update), so
 * pages find out themselves: they ask `/version` when they open, every couple of minutes, and when the
 * tab comes back into view. A newer build reloads the page at a quiet moment: right away if the tab is
 * in the background, otherwise once nobody has been typing or holding anything for a few seconds, and
 * never while there's unsaved text (anything marked data-unsaved). The seat is remembered, so a reload
 * puts the player straight back at the table. A page too old to play (shared/version.ts) reloads at once.
 */
export type UpdateLevel = "none" | "soft" | "required";

const CHECK_EVERY_MS = 2 * 60_000;
const QUIET_FOR_MS = 4000;
const RELOADED_FOR = "white_elephant_reloaded_for";

/** Anything can ask for an update (the game server refusing an old page, a missing code chunk). */
export function requestAppUpdate(level: Exclude<UpdateLevel, "none">, reason: string = level) {
    window.dispatchEvent(new CustomEvent("app-update", { detail: { level, reason } }));
}

const busy = () => {
    const el = document.activeElement as HTMLElement | null;
    const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    return typing || !!document.querySelector('[data-unsaved="true"]');
};

export function useAppUpdate() {
    const [level, setLevel] = useState<UpdateLevel>("none");
    const [reason, setReason] = useState("");
    // False once we've already reloaded for this reason and still look old: then a button, not a loop.
    const [auto, setAuto] = useState(true);

    useEffect(() => {
        let alive = true;
        const raise = (next: Exclude<UpdateLevel, "none">, why: string) => {
            // One automatic reload per new build: if the page still looks old afterwards (a cache
            // somewhere), reloading again won't help, so don't loop.
            let again = false;
            try {
                again = sessionStorage.getItem(RELOADED_FOR) === why;
            } catch { /* private mode */ }
            if (again && next === "soft") return;
            setAuto(!again);
            setReason(why);
            setLevel(prev => (prev === "required" ? prev : next));
        };
        const check = async () => {
            try {
                const res = await fetch("/version", { cache: "no-store" });
                if (!res.ok) return;
                const info = (await res.json()) as VersionInfo;
                const need = updateNeeded(info);
                if (alive && need !== "none") raise(need, `build:${info.build}`);
            } catch { /* offline: try next time */ }
        };
        const onVisible = () => { if (document.visibilityState === "visible") void check(); };
        const onAsk = (e: Event) => {
            const d = (e as CustomEvent<{ level: Exclude<UpdateLevel, "none">; reason: string }>).detail;
            raise(d.level, d.reason);
        };
        // A code chunk from the old build is gone after a deploy: load the new build instead of breaking.
        const onPreloadError = (e: Event) => {
            e.preventDefault();
            raise("required", "chunk");
        };
        void check();
        const timer = window.setInterval(check, CHECK_EVERY_MS);
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("online", onVisible);
        window.addEventListener("app-update", onAsk);
        window.addEventListener("vite:preloadError", onPreloadError);
        return () => {
            alive = false;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
            window.removeEventListener("online", onVisible);
            window.removeEventListener("app-update", onAsk);
            window.removeEventListener("vite:preloadError", onPreloadError);
        };
    }, []);

    // Wait for a quiet moment, then reload.
    useEffect(() => {
        if (level === "none" || !auto) return;
        let quietSince = 0, pressed = false;
        const down = () => { pressed = true; quietSince = 0; };
        const up = () => { pressed = false; };
        window.addEventListener("pointerdown", down, true);
        window.addEventListener("pointerup", up, true);
        window.addEventListener("pointercancel", up, true);
        const reload = () => {
            try { sessionStorage.setItem(RELOADED_FOR, reason); } catch { /* private mode */ }
            window.location.reload();
        };
        const tick = () => {
            if (level === "required" || document.visibilityState === "hidden") return reload();
            if (pressed || busy()) { quietSince = 0; return; }
            const now = Date.now();
            if (!quietSince) quietSince = now;
            else if (now - quietSince >= QUIET_FOR_MS) reload();
        };
        const timer = window.setInterval(tick, level === "required" ? 1500 : 500);
        document.addEventListener("visibilitychange", tick);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", tick);
            window.removeEventListener("pointerdown", down, true);
            window.removeEventListener("pointerup", up, true);
            window.removeEventListener("pointercancel", up, true);
        };
    }, [level, reason, auto]);

    return { level, auto, reload: () => window.location.reload() };
}
