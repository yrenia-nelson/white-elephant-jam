/**
 * The game's one-line topic ("Call's on Discord: https://discord.gg/abc"): plain text, where only
 * https:// links become links. Shared by the banner (browser) and the tests.
 *
 * Safety: a link is only ever built from the parsed URL (never the raw text), only for https with a
 * real host and no user:password@ part, and it is always shown with its real host name, so the
 * words around it can't pretend it goes somewhere else.
 */

export type TopicService = "Discord" | "Teams" | "Slack" | "Zoom" | "Google Meet";

export type TopicPart =
    | { kind: "text"; text: string }
    | {
        kind: "link";
        /** The parsed URL's href: always https. */
        href: string;
        /** The real host, as the browser will see it (an IDN lookalike shows as xn--…). */
        host: string;
        /** What to show: host plus a shortened path, e.g. "discord.gg/abc123". */
        label: string;
        service: TopicService | null;
    };

/** Hosts (and their subdomains) that get a "Join on …" tag. Matched on whole labels, never substrings. */
const SERVICE_DOMAINS: [string, TopicService][] = [
    ["discord.gg", "Discord"],
    ["discord.com", "Discord"],
    ["discordapp.com", "Discord"],
    ["teams.microsoft.com", "Teams"],
    ["teams.live.com", "Teams"],
    ["teams.cloud.microsoft", "Teams"],
    ["slack.com", "Slack"],
    ["zoom.us", "Zoom"],
    ["zoom.com", "Zoom"],
    ["zoomgov.com", "Zoom"],
    ["meet.google.com", "Google Meet"],
];

/** Where each service's icon is served from this site: `/topic-icon/<slug>` (worker/topicIcon.ts). */
export const TOPIC_SERVICE_ICONS: Record<TopicService, string> = {
    "Discord": "discord",
    "Teams": "teams",
    "Slack": "slack",
    "Zoom": "zoom",
    "Google Meet": "meet",
};

export function serviceForHost(host: string): TopicService | null {
    const h = host.toLowerCase().replace(/\.$/, "");
    for (const [domain, service] of SERVICE_DOMAINS) {
        if (h === domain || h.endsWith(`.${domain}`)) return service;
    }
    return null;
}

const MAX_LABEL_LEN = 40;
// Punctuation around a link that belongs to the sentence: "(join us at https://x.com/abc.)"
const LEADING = /^[([{<'"«“‘]+/;
const TRAILING_CHARS = ".,;:!?)]}>'\"»”’";

/** Splits "(https://x.com/a_(b))." into "(", "https://x.com/a_(b)", ")." (a closing bracket the link opened stays). */
function peel(piece: string): [string, string, string] {
    const lead = piece.match(LEADING)?.[0] ?? "";
    let core = piece.slice(lead.length);
    let end = core.length;
    const count = (ch: string, upTo: number) => core.slice(0, upTo).split(ch).length - 1;
    while (end > 0 && TRAILING_CHARS.includes(core[end - 1])) {
        const ch = core[end - 1];
        if (ch === ")" && count("(", end) >= count(")", end)) break;
        end--;
    }
    const trail = core.slice(end);
    core = core.slice(0, end);
    return [lead, core, trail];
}

/** A token that is a safe https link, or null. */
export function parseTopicLink(token: string): Extract<TopicPart, { kind: "link" }> | null {
    // Prefix check first: the URL parser also accepts "https:/x" and "https:\\x" as https.
    if (!/^https:\/\/[^/\\]/i.test(token)) return null;
    let url: URL;
    try {
        url = new URL(token);
    } catch {
        return null;
    }
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname;
    // A real public name: has a dot, isn't a bare IP-ish or empty label.
    if (!host || !host.includes(".") || host.startsWith(".") || host.includes("..")) return null;
    const shownHost = host.replace(/^www\./, "");
    let rest = `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`;
    try {
        rest = decodeURI(rest);
    } catch { /* keep it encoded */ }
    // The host is never cut; only the path after it is.
    const room = Math.max(0, MAX_LABEL_LEN - shownHost.length);
    const path = Array.from(rest);
    const label = shownHost + (path.length > room ? `${path.slice(0, Math.max(1, room - 1)).join("")}…` : rest);
    return { kind: "link", href: url.href, host, label, service: serviceForHost(host) };
}

/** Splits a topic into text and links. Joining every part's text/raw token gives back the topic. */
export function parseTopic(topic: string): TopicPart[] {
    const parts: TopicPart[] = [];
    const pushText = (text: string) => {
        if (!text) return;
        const last = parts[parts.length - 1];
        if (last?.kind === "text") last.text += text;
        else parts.push({ kind: "text", text });
    };
    for (const piece of topic.split(/(\s+)/)) {
        if (!piece) continue;
        const [lead, core, trail] = peel(piece);
        const link = /\s/.test(piece) ? null : parseTopicLink(core);
        if (link) {
            pushText(lead);
            parts.push(link);
            pushText(trail);
        } else {
            pushText(piece);
        }
    }
    return parts;
}
