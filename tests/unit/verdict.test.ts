import { describe, expect, it } from "vitest";
import { verdictFor } from "../../shared/verdict";
import { lastFullWinter } from "../../shared/records";
import { extractVerbatimAddress, looksLikeAddress } from "../../shared/address";
import { landlordQuestions } from "../../shared/questions";
import { fmtRange, inTen } from "../../shared/format";
import type { BuildingInfo, HeatRecord, ProblemsRecord } from "../../shared/types";

const b: BuildingInfo = { bbl: "3013890016", address: "1226 Lincoln Place", borough: "Brooklyn", units: 31, registered: true, whoOwnsWhat: "" };
const heat = (total: number, pct?: number): HeatRecord => ({
  winter: lastFullWinter(), label: "", total, days: [], daysWithComplaints: 0, longestStreak: 0, allTime: total,
  peer: pct === undefined ? null : { percentile: pct, sentence: "", peerLabel: "", peerCount: 100, ratePer10Units: 0, medianPer10Units: 0 },
});
const problems = (C: number, B = 0, pct?: number): ProblemsRecord => ({
  open: { total: C + B, A: 0, B, C }, lastThreeYears: { total: C + B, A: 0, B, C }, allTime: C + B, categories: [], items: [], oldestOpenSerious: C ? "2022-03-04" : undefined,
  peer: pct === undefined ? null : { percentile: pct, sentence: "", peerLabel: "", peerCount: 100, ratePer10Units: 0, medianPer10Units: 0 },
});

describe("verdict line", () => {
  it("leads with open serious problems and adds heat when it stands out", () => {
    const v = verdictFor(b, heat(357, 100), problems(17));
    expect(v.severity).toBe("serious");
    expect(v.text).toBe("17 problems the city calls immediately hazardous are still open, the oldest from Mar 2022. And 357 heat complaints last winter, more than almost all similar buildings nearby.");
  });
  it("calls out heat when nothing serious is open", () => {
    expect(verdictFor(b, heat(52, 93), problems(0)).text).toBe("Heat is the thing to ask about here: 52 heat complaints last winter, more than 9 in 10 similar buildings nearby.");
  });
  it("without a comparison, only claims what the count shows", () => {
    expect(verdictFor(b, heat(40), problems(0)).text).toContain("at least one for every home");
  });
  it("is calm for a quiet building", () => {
    const v = verdictFor(b, heat(0, 30), problems(0, 0, 20));
    expect(v.severity).toBe("fine");
    expect(v.text).toMatch(/^Nothing stands out/);
  });
  it("never uses judging words", () => {
    for (const v of [verdictFor(b, heat(357, 100), problems(17)), verdictFor(b, heat(0, 30), problems(0))]) expect(v.text).not.toMatch(/bad|avoid|red flag|slumlord|nightmare/i);
  });
});

describe("addresses in listings", () => {
  it("spots typed addresses, including Queens hyphenated numbers", () => {
    expect(looksLikeAddress("410 W 47th St")).toBe(true);
    expect(looksLikeAddress("21-52 Crescent Street, Queens")).toBe(true);
    expect(looksLikeAddress("Sunny 2BR near the park")).toBe(false);
  });
  it("accepts a model's address only if it is in the listing text", () => {
    const listing = "Bright studio at 439 West 48th Street, Hell's Kitchen. $2,600.";
    expect(extractVerbatimAddress(listing, "439 West 48th Street")).toBe("439 West 48th Street");
    expect(extractVerbatimAddress(listing, "441 West 48th Street")).toBeNull();
  });
});

describe("landlord questions", () => {
  it("every question carries the record it comes from", () => {
    const qs = landlordQuestions({ heat: { label: "Winter 2025–26", total: 52, longestStreak: 4, streakStart: "2026-01-09", peer: { percentile: 90 } }, problems: { open: { total: 3, B: 2, C: 1 }, categories: [{ label: "Pests", category: "pests", open: 1, lastThreeYears: 3 }], peer: null }, building: { registered: true, yearBuilt: 1923 } });
    expect(qs.length).toBeGreaterThanOrEqual(4);
    for (const q of qs) {
      expect(q.because.length).toBeGreaterThan(10);
      expect(q.source).toMatch(/NYC Open Data/);
      expect(`${q.question} ${q.because}`).not.toMatch(/HPD|class [ABC]\b|BBL/);
    }
  });
});

describe("formatting", () => {
  it("formats runs of days", () => {
    expect(fmtRange("2026-01-09", "2026-01-14")).toBe("Jan 9–14");
    expect(fmtRange("2026-01-30", "2026-02-02")).toBe("Jan 30–Feb 2");
  });
  it("rounds 'k in 10' down so it never overstates", () => {
    expect([inTen(99), inTen(75), inTen(9)]).toEqual([9, 7, 0]);
  });
});
