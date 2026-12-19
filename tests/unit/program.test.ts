import { describe, expect, it } from "vitest";
import { applyPatch, checkProgram, cleanProgram, completeLines, modelNumbers, queriedBbls } from "../../shared/program";
import { recordProgram } from "../../shared/templates";
import { systemPrompt, userMessage } from "../../shared/prompt";

const BASE = recordProgram("1010580011", 2025);

describe("the first record screen", () => {
  it("is a valid OpenUI Lang program for the library", () => {
    const c = checkProgram(BASE);
    expect(c.errors).toEqual([]);
    expect(c.unresolved).toEqual([]);
    expect(c.ok).toBe(true);
  });
  it("queries only the building it was opened for", () => {
    expect(queriedBbls(BASE)).toEqual(["1010580011"]);
  });
});

describe("patching in place", () => {
  it("merges a follow-up patch by statement name and keeps the rest", () => {
    const patch = `root = Screen("Pests and mold", [card, verdict, filters, list, next])
$category = "pests"
next = FollowUps(["Show mold instead"])`;
    const merged = applyPatch(BASE, patch);
    const c = checkProgram(merged);
    expect(c.ok).toBe(true);
    expect(merged).toContain('$category = "pests"');
    expect(merged).toContain('Query("problems", {bbl: "1010580011"}');
    expect(merged).not.toContain("heatCal = HeatCalendar"); // dropped from root, so no longer reachable
  });
  it("flags a reference to a statement that was never written", () => {
    const c = checkProgram(`root = Screen("X", [card, ghost])\nb = Query("building", {bbl: "1010580011"}, {})\ncard = BuildingCard(b)`);
    expect(c.ok).toBe(false);
    expect(c.unresolved).toContain("ghost");
  });
  it("flags an unknown component", () => {
    const c = checkProgram(`root = Screen("X", [t])\nt = Table([])`);
    expect(c.ok).toBe(false);
  });
});

describe("streaming helpers", () => {
  it("keeps only complete lines while a response streams", () => {
    expect(completeLines('root = Screen("A", [x])\nx = Note("hel')).toBe('root = Screen("A", [x])');
    expect(completeLines("root = Scr")).toBe("");
  });
  it("strips code fences and chatter", () => {
    expect(cleanProgram("Here you go:\n```openui\nroot = Screen(\"A\", [])\n```\nDone.")).toBe('root = Screen("A", [])');
  });
});

describe("numbers the model typed", () => {
  it("ignores ids, winters in state and tool args, and allowed address digits", () => {
    const p = `root = Screen("Heat at 439 West 48th", [n])\n$winter = 2025\nh = Query("heat", {bbl: "1010580011", winter: $winter}, {days: []})\nn = Note("Over 40 complaints", "info")`;
    expect(modelNumbers(p, ["439", "48"])).toEqual(["40"]);
  });
});

describe("system prompt", () => {
  it("lists every Lodgic component and tool, and drops OpenUI's form guidance", () => {
    const p = systemPrompt("fresh");
    for (const name of ["Screen(", "HeatCalendar(", "Compare(", "FollowUps(", '"heat"', '"save_building"']) expect(p).toContain(name);
    expect(p).not.toContain("## Forms");
    expect(p.length).toBeLessThan(18_000);
  });
  it("edit mode asks for patches", () => {
    expect(systemPrompt("edit")).toMatch(/edit/i);
  });
  it("puts the building ids and the current program in the user message", () => {
    const m = userMessage({ question: "Any pests?", winter: 2025, thisWinter: 2026, buildings: [{ bbl: "1010580011", address: "439 West 48th Street" }], saved: [], program: BASE });
    expect(m).toContain('bbl "1010580011"');
    expect(m).toContain("Current program");
    expect(m).toContain("2026");
  });
});
