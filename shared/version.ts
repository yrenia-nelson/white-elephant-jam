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
export const PROTOCOL = 2;
export const MIN_CLIENT_PROTOCOL = 2;

/** What `/version` answers. */
export type VersionInfo = { build: string; protocol: number; minProtocol: number };

/** What an open page should do about the deployed version. */
export function updateNeeded(info: VersionInfo, mine = { build: BUILD_ID, protocol: PROTOCOL }): "none" | "soft" | "required" {
    if (mine.protocol < info.minProtocol) return "required";
    if (mine.build === "dev" || info.build === "dev" || info.build === mine.build) return "none";
    return "soft";
}
