import { describe, expect, it } from "vitest";
import { applyPatch, checkProgram, cleanProgram, completeLines, modelNumbers, queriedBbls, rootReady, tidyScreen } from "../../shared/program";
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

describe("streaming holds a new root until its first part exists", () => {
  const base = `root = Screen("The record", [card, verdict, next])\ncard = BuildingCard(b)\nverdict = Verdict(b, heat, probs)\nnext = FollowUps(["Any pests?"])`;
  it("is ready when the first child is defined", () => {
    expect(rootReady(base)).toBe(true);
  });
  it("waits while the new root points at parts that haven't arrived", () => {
    const partial = applyPatch(base, `root = Screen("Side by side", [cmp, picker, next])`);
    expect(rootReady(partial)).toBe(false);
    expect(rootReady(applyPatch(partial, `cmp = Compare([colA, colB])`))).toBe(true);
  });
});

describe("tidy a finished screen", () => {
  const talk = `root = Screen("What people say", [card, talk, picker, next])\nb = Query("building", {bbl: "3012340056"}, {})\nt = Query("neighbour_talk", {bbl: "3012340056"}, {mentions: []})\ncard = BuildingCard(b)\ntalk = NeighbourTalk(t)\npicker = WinterPicker("winter", $winter)\nnext = FollowUps(["What do tenants say?", "Any pests?"])`;
  it("drops a winter picker when nothing on screen uses $winter", () => {
    expect(tidyScreen(talk, "x")).toContain(`root = Screen("What people say", [card, talk, next])`);
  });
  it("keeps the picker when a heat query is on screen", () => {
    const heat = `root = Screen("Heat", [card, picker, cal])\nh = Query("heat", {bbl: "1", winter: $winter}, {days: []})\ncal = HeatCalendar(h)\npicker = WinterPicker("winter", $winter)`;
    expect(tidyScreen(heat, "x")).toBe(heat);
  });
  it("ignores a heat query left over from the earlier screen", () => {
    const merged = applyPatch(recordProgram("3012340056", 2025), `root = Screen("What people say", [card, talk, picker, next])\nt = Query("neighbour_talk", {bbl: "3012340056"}, {mentions: []})\ntalk = NeighbourTalk(t)`);
    expect(tidyScreen(merged, "x")).toContain(`root = Screen("What people say", [card, talk, next])`);
  });
  it("drops a follow-up that repeats the question just asked", () => {
    expect(tidyScreen(talk, "What do tenants say?")).toContain(`next = FollowUps(["Any pests?"])`);
  });
});
