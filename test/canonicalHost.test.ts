import { describe, expect, it } from "vitest";
import { canonicalUrl, CANONICAL_ORIGIN, MOVED_HOSTS } from "../src/canonicalHost";

const OLD = "https://white-elephant-jam.cc.workers.dev";
const NEW = "https://whiteelephantjam.com";
const seats: Record<string, string> = { abc1234: "secret-token" };
const seatFor = (g: string) => seats[g] ?? "";

describe("moving off the old workers.dev address to whiteelephantjam.com", () => {
    it("goes to the .com", () => {
        expect(CANONICAL_ORIGIN).toBe(NEW);
        expect([...MOVED_HOSTS]).toEqual(["white-elephant-jam.cc.workers.dev"]);
    });

    it("leaves the .com, its www (the server sends that on), staging and local dev alone", () => {
        for (const href of [`${NEW}/?game=abc1234`, "https://www.whiteelephantjam.com/", "https://white-elephant-jam-staging.cc.workers.dev/?game=abc1234", "http://localhost:5173/?game=abc1234"]) {
            expect(canonicalUrl(href, seatFor)).toBeNull();
        }
    });

    it("keeps the path, query and hash (How to play's sections too)", () => {
        expect(canonicalUrl(`${OLD}/about?x=1`, seatFor)).toBe(`${NEW}/about?x=1`);
        expect(canonicalUrl(`${OLD}/`, seatFor)).toBe(`${NEW}/`);
        expect(canonicalUrl(`${OLD}/rules#steals`, seatFor)).toBe(`${NEW}/rules#steals`);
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
