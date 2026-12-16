/**
 * Which build of the app this is, so an open page can tell when a newer one has been deployed.
 *
 * BUILD_ID is set by the build (vite.config.ts `define`); in dev and tests it is "dev", and dev never
 * asks anyone to update. PROTOCOL is the version of the messages between page and server: bump it, and
 * MIN_CLIENT_PROTOCOL with it, when a change means an older page can't play correctly any more. Pages
 * below the minimum reload at once; pages that are merely older reload at a quiet moment.
 */
declare const __BUILD_ID__: string | undefined;
export const BUILD_ID: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
// 7: gift pings, including their preset pitch ids and end-of-game sales.
// 8: boomerang mode's way back steals (the robbed player moves next); the reverse pass has no swappedAway.
export const PROTOCOL = 8;
export const MIN_CLIENT_PROTOCOL = 8;

/** What `/version` answers. */
export type VersionInfo = { build: string; protocol: number; minProtocol: number };

/** What an open page should do about the deployed version. */
export function updateNeeded(info: VersionInfo, mine = { build: BUILD_ID, protocol: PROTOCOL }): "none" | "soft" | "required" {
    if (mine.protocol < info.minProtocol) return "required";
    if (mine.build === "dev" || info.build === "dev" || info.build === mine.build) return "none";
    return "soft";
}

/** A build ID ("<commit>-<deploy time in base 36>") as its commit and when it was built; null for "dev". */
export function describeBuild(build: string): { commit: string; builtAt: Date | null } | null {
    const m = /^([0-9a-f]{7,40})(?:-([0-9a-z]+))?$/.exec(build);
    if (!m) return null;
    const ms = m[2] ? parseInt(m[2], 36) : NaN;
    return { commit: m[1], builtAt: Number.isFinite(ms) ? new Date(ms) : null };
}
