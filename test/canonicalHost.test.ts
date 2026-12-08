import { describe, expect, it } from "vitest";
import { canonicalUrl as moveFor, MOVED_HOSTS } from "../src/canonicalHost";

const OLD = "https://whiteelephantjam.com";
const NEW = "https://white-elephant-jam.cc.workers.dev";
const seats: Record<string, string> = { abc1234: "secret-token" };
const seatFor = (g: string) => seats[g] ?? "";

describe("both addresses serve the game", () => {
    it("moves nobody: the .com, its www, workers.dev, staging and local dev all stay put", () => {
        expect(MOVED_HOSTS.size).toBe(0);
        for (const href of [`${OLD}/?game=abc1234`, "https://www.whiteelephantjam.com/", `${NEW}/?game=abc1234`, "https://white-elephant-jam-staging.cc.workers.dev/", "http://localhost:5173/"]) {
            expect(moveFor(href, seatFor)).toBeNull();
        }
    });
});

// The move itself, for when an address's pages should go elsewhere again (named in MOVED_HOSTS).
const MOVING = new Set(["whiteelephantjam.com", "www.whiteelephantjam.com"]);
const canonicalUrl = (href: string, seats: (g: string) => string) => moveFor(href, seats, MOVING, NEW);

describe("moving an address's pages to another, when one is named", () => {
    it("leaves the workers.dev address, staging and local dev alone", () => {
        expect(canonicalUrl(`${NEW}/?game=abc1234`, seatFor)).toBeNull();
        expect(canonicalUrl("https://white-elephant-jam-staging.cc.workers.dev/?game=abc1234", seatFor)).toBeNull();
        expect(canonicalUrl("http://localhost:5173/?game=abc1234", seatFor)).toBeNull();
    });

    it("keeps the path and query", () => {
        expect(canonicalUrl(`${OLD}/about?x=1`, seatFor)).toBe(`${NEW}/about?x=1`);
        expect(canonicalUrl(`${OLD}/`, seatFor)).toBe(`${NEW}/`);
    });

    it("moves www too", () => {
        expect(canonicalUrl("https://www.whiteelephantjam.com/?game=zzz9999", seatFor)).toBe(`${NEW}/?game=zzz9999`);
    });

    it("brings this browser's seat along as a personal link", () => {
        expect(canonicalUrl(`${OLD}/?game=ABC1234`, seatFor)).toBe(`${NEW}/?game=ABC1234&seat=secret-token`);
    });

    it("adds nothing for a game this browser has no seat in", () => {
        expect(canonicalUrl(`${OLD}/?game=zzz9999`, seatFor)).toBe(`${NEW}/?game=zzz9999`);
    });

    it("keeps a personal link's own seat", () => {
        expect(canonicalUrl(`${OLD}/?game=abc1234&seat=other`, seatFor)).toBe(`${NEW}/?game=abc1234&seat=other`);
    });
});
