import { describe, expect, it } from "vitest";
import { canonicalUrl } from "../src/canonicalHost";

const OLD = "https://white-elephant-jam.cc.workers.dev";
const seats: Record<string, string> = { abc1234: "secret-token" };
const seatFor = (g: string) => seats[g] ?? "";

describe("moving off the old workers.dev address", () => {
    it("leaves the new address and local dev alone", () => {
        expect(canonicalUrl("https://whiteelephantjam.com/?game=abc1234", seatFor)).toBeNull();
        expect(canonicalUrl("http://localhost:5173/?game=abc1234", seatFor)).toBeNull();
    });

    it("keeps the path and query", () => {
        expect(canonicalUrl(`${OLD}/about?x=1`, seatFor)).toBe("https://whiteelephantjam.com/about?x=1");
        expect(canonicalUrl(`${OLD}/`, seatFor)).toBe("https://whiteelephantjam.com/");
    });

    it("brings this browser's seat along as a personal link", () => {
        expect(canonicalUrl(`${OLD}/?game=ABC1234`, seatFor)).toBe("https://whiteelephantjam.com/?game=ABC1234&seat=secret-token");
    });

    it("adds nothing for a game this browser has no seat in", () => {
        expect(canonicalUrl(`${OLD}/?game=zzz9999`, seatFor)).toBe("https://whiteelephantjam.com/?game=zzz9999");
    });

    it("keeps a personal link's own seat", () => {
        expect(canonicalUrl(`${OLD}/?game=abc1234&seat=other`, seatFor)).toBe("https://whiteelephantjam.com/?game=abc1234&seat=other");
    });
});
