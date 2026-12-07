/**
 * www.whiteelephantjam.com, sent on to the game's main address (same path and query): for now that's
 * the workers.dev one, since some workplaces won't let whiteelephantjam.com through (see
 * src/canonicalHost.ts). Its own tiny Worker (wrangler.www.jsonc) so the game is only ever played on one
 * address: each browser keeps a player's seat for one address, and two would split it. (Nobody plays on
 * www, so no seats live there and a plain redirect loses nothing.)
 */
export const CANONICAL_HOST = "white-elephant-jam.cc.workers.dev";

export default {
    fetch(request: Request): Response {
        const url = new URL(request.url);
        url.protocol = "https:";
        url.host = CANONICAL_HOST;
        // 301 for page loads; 308 keeps the method for anything else (a form or an API call).
        const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
        return new Response(null, { status, headers: { location: url.toString(), "cache-control": "public, max-age=86400" } });
    },
};
