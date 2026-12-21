import { describe, expect, it } from "vitest";
import { houseNumber, matchesHouseNumber, outsideNyc } from "../../shared/address";

describe("house numbers", () => {
  it.each([
    ["1600 Pennsylvania Ave NW, Washington DC", "1600"],
    ["21-52 Crescent Street, Queens", "21-52"],
    ["Sunny 1BR! Bright unit at 311 E 92nd St, Manhattan.", "311"],
    ["439 W 48th St", "439"],
  ])("%s", (text, n) => {
    expect(houseNumber(text)).toBe(n);
  });

  it("keeps a candidate only when its house number is the one typed", () => {
    expect(matchesHouseNumber("1600 Pennsylvania Ave", "317 PENNSYLVANIA AVENUE, Brooklyn, NY")).toBe(false);
    expect(matchesHouseNumber("1600 Pennsylvania Ave", "1600 PENNSYLVANIA AVENUE, Brooklyn, NY")).toBe(true);
    expect(matchesHouseNumber("21-52 Crescent St", "21-52 CRESCENT STREET, Queens, NY")).toBe(true);
    expect(matchesHouseNumber("2152 Crescent St", "21-52 CRESCENT STREET, Queens, NY")).toBe(true);
  });
});

describe("places outside New York City", () => {
  it.each([
    "1600 Pennsylvania Ave NW, Washington DC",
    "100 Washington St, Hoboken, NJ 07030",
    "12 Main Street, Jersey City",
    "45 Elm St, Boston, MA",
  ])("flags %s", (text) => {
    expect(outsideNyc(text)).toBe(true);
  });

  it.each([
    "137 Montgomery Ave, Staten Island",
    "1 Slosson Terrace, Staten Island",
    "350 W 50th St, New York, NY",
    "88 Washington Avenue, Brooklyn",
    "12 Court St, Brooklyn",
    "600 W 162nd St, Washington Heights",
  ])("lets %s through", (text) => {
    expect(outsideNyc(text)).toBe(false);
  });
});

describe("addresses in posts", () => {
  it("shortens addresses the way people write them", async () => {
    const { shortAddress } = await import("../../shared/address");
    expect(shortAddress("439 West 48th Street")).toBe("439 W 48th St");
    expect(shortAddress("4705 Center Boulevard")).toBe("4705 Center Blvd");
    expect(shortAddress("21-52 Crescent Street")).toBe("21-52 Crescent St");
  });

  it("keeps posts that name the building and drops the rest", async () => {
    const { mentionsAddress } = await import("../../shared/address");
    expect(mentionsAddress("4705 center blvd honest opinion", "4705 Center Boulevard")).toBe(true);
    expect(mentionsAddress("TFC vs. 4705 Rockrose", "4705 Center Boulevard")).toBe(false);
    expect(mentionsAddress("Maximilian vs 4705 Center Blvd", "4705 Center Boulevard")).toBe(true);
    expect(mentionsAddress("Korea Post package stuck in NYC", "439 West 48th Street")).toBe(false);
    expect(mentionsAddress("Anyone lived at 439 W 48th St?", "439 West 48th Street")).toBe(true);
    expect(mentionsAddress("14705 Center Blvd", "4705 Center Boulevard")).toBe(false);
    expect(mentionsAddress("2152 Crescent St in Astoria", "21-52 Crescent Street")).toBe(true);
  });

  it("does not treat Long Island City as outside the city", () => {
    expect(outsideNyc("4705 Center Boulevard, Long Island City, NY 11109")).toBe(false);
    expect(outsideNyc("12 Main Street, Long Island")).toBe(true);
  });
});
