import { describe, expect, it } from "vitest";
import { categorize, currentWinter, isBbl, lastFullWinter, longestStreak, peerSentence, percentileRank, plainDescription, sizeBand, winterRange, whoOwnsWhatUrl, bblParts } from "../../shared/records";

describe("winters", () => {
  it("a winter runs Oct 1 to May 31 of the next year", () => {
    expect(winterRange(2025)).toEqual({ from: "2025-10-01T00:00:00", to: "2026-05-31T23:59:59", label: "Winter 2025–26" });
  });
  it("in December the current winter is this year's and the last full one is last year's", () => {
    const dec = new Date("2026-12-19T12:00:00Z");
    expect(currentWinter(dec)).toBe(2026);
    expect(lastFullWinter(dec)).toBe(2025);
  });
  it("in March the current winter started the year before", () => {
    const mar = new Date("2027-03-02T12:00:00Z");
    expect(currentWinter(mar)).toBe(2026);
    expect(lastFullWinter(mar)).toBe(2025);
  });
  it("in summer the last full winter is the one that just ended", () => {
    const jul = new Date("2026-07-15T12:00:00Z");
    expect(lastFullWinter(jul)).toBe(2025);
  });
});

describe("longestStreak", () => {
  it("finds the longest run of consecutive days", () => {
    expect(longestStreak(["2026-01-01", "2026-01-02", "2026-01-05", "2026-01-06", "2026-01-07"])).toEqual({ length: 3, start: "2026-01-05", end: "2026-01-07" });
  });
  it("handles month boundaries and duplicates", () => {
    expect(longestStreak(["2026-01-31", "2026-02-01", "2026-02-01T10:00:00"])).toEqual({ length: 2, start: "2026-01-31", end: "2026-02-01" });
  });
  it("returns zero for no days", () => {
    expect(longestStreak([]).length).toBe(0);
  });
});

describe("peer comparison", () => {
  it("ranks with ties counted half", () => {
    expect(percentileRank(5, [1, 2, 5, 9])).toBe(63);
    expect(percentileRank(0, [0, 0, 0, 0])).toBe(50);
  });
  it("words the comparison without overstating", () => {
    expect(peerSentence(95, "heat complaints", "buildings like it")).toBe("More heat complaints than 9 in 10 buildings like it.");
    expect(peerSentence(100, "heat complaints", "buildings like it")).toContain("almost all");
    expect(peerSentence(10, "heat complaints", "buildings like it")).toBe("Fewer heat complaints than 3 in 4 buildings like it.");
  });
  it("says plainly when there were none", () => {
    expect(peerSentence(44, "heat complaints", "buildings like it", 0.8)).toBe("No heat complaints here in this period. Most buildings like it had none either.");
  });
  it("bands building sizes", () => {
    expect([sizeBand(6), sizeBand(20), sizeBand(150)]).toEqual(["small", "mid", "large"]);
  });
});

describe("plain words for city notices", () => {
  it.each([
    ["§ 27-2031 ADM CODE PROVIDE HOT WATER AT ALL HOURS", "No hot water, or not hot enough"],
    ["§ 27-2018 ADM CODE ABATE THE NUISANCE CONSISTING OF MICE IN THE ENTIRE APARTMENT", "Mice or rats"],
    ["AND DEPT. RULES AND REGULATIONS. REMOVE THE ENCUMBRANCE OBSTRUCTING EGRESS FROM FIRE ESCAPES", "Fire escape blocked or unsafe"],
    ["§ 27-2056.6 ADM CODE CORRECT THE LEAD-BASED PAINT HAZARD", "Peeling lead paint"],
    [": PROPERLY REPAIR THE BROKEN GLASS PANE AT LOWER WINDOW SASH IN THE KITCHEN", "Broken window or window frame, kitchen"],
    ["HMC ADM CODE: § 27-2017.4 ABATE THE INFESTATION CONSISTING OF VERMIN OBSERVED FLIES", "Insects or other vermin"],
    ["§ 27-2011 ADM CODE REMOVE THE ACCUMULATION OF REFUSE AND/OR RUBBISH AND MAINTAIN IN A CLEAN CONDITION", "Garbage or rubbish building up"],
    ["566 (B) 27-2021.4 HMC: ABATE THE NUISANCE CONSISTING OF PESTS. EVIDENCE OF BEETLES", "Insects or other vermin"],
    ["(B) HMC POST A PROPER NOTICE REGARDING RENT STABILIZATION LAW IN THE BUILDING", "Rent-stabilization notice not posted"],
    ["§ 27-2005 ADM CODE REPLACE WITH NEW THE MISSING ESCUTCHEON PLATE AT RADIATOR PIPE IN THE BATHROOM", "Missing pipe cover plate, bathroom"],
  ])("%s", (raw, plain) => {
    expect(plainDescription(raw)).toBe(plain);
  });
  it("never shows a city code for unknown notices", () => {
    const s = plainDescription("§ 27-2005 ADM CODE SOMETHING UNUSUAL HAPPENED");
    expect(s).not.toMatch(/§|ADM CODE/);
    expect(s.length).toBeLessThanOrEqual(90);
    for (const raw of ["HMC ADM CODE: § 27-2046.1 SOMETHING ELSE ENTIRELY", "MDL § 78 SOMETHING ELSE ENTIRELY", "RCNY § 25-101 SOMETHING ELSE ENTIRELY", "566 (B) 27-2046.1 HMC: SOMETHING ELSE ENTIRELY", "(B) HMC SOMETHING ELSE ENTIRELY", "SOMETHING ELSE ENTIRELY. AT 3RD STORY, 2ND APARTMENT FROM NORTH"]) {
      expect(plainDescription(raw)).toBe("Something else entirely");
    }
  });
  it("sorts notices into the filter categories", () => {
    expect(categorize("ROACHES IN KITCHEN")).toBe("pests");
    expect(categorize("LEAD-BASED PAINT")).toBe("lead");
    expect(categorize("PROVIDE HOT WATER")).toBe("heat");
  });
});

describe("building ids", () => {
  it("accepts only 10-digit borough-block-lot ids", () => {
    expect(isBbl("1010580011")).toBe(true);
    expect(isBbl("6010580011")).toBe(false);
    expect(isBbl("101058001")).toBe(false);
    expect(isBbl("1010580011' OR 1=1")).toBe(false);
  });
  it("splits a BBL", () => {
    expect(bblParts("3013890016")).toEqual({ boro: "3", block: "1389", lot: "16" });
  });
  it("links to Who Owns What by BBL", () => {
    expect(whoOwnsWhatUrl("3013890016")).toBe("https://whoownswhat.justfix.org/en/bbl/3013890016");
  });
});
