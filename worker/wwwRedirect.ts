/**
 * www.whiteelephantjam.com, sent on to whiteelephantjam.com (same path and query). Its own tiny
 * Worker (wrangler.www.jsonc) so the game is only ever played on one address: each browser keeps a
 * player's seat for one address, and two would split it.
 */
export const CANONICAL_HOST = "whiteelephantjam.com";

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
