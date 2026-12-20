// The system prompt: OpenUI's generated language guide for Lodgic's components, plus Lodgic's tools,
// examples and rules. Built at request time on the server (no React needed).
import { generateSystemPrompt, type LibrarySpec, type ToolSpec } from "@openuidev/lang-core";
import spec from "./generated/spec.json";

const bbl = { type: "object", properties: { bbl: { type: "string", description: "The building id given in the context, exactly as written" } }, required: ["bbl"] };

export const TOOLS: ToolSpec[] = [
  { name: "building", description: "Address, borough, homes, year built, registered owner.", inputSchema: bbl, outputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
  {
    name: "heat",
    description: "Heat and hot-water complaints to 311 for one winter (Oct 1 to May 31), day by day, with the comparison with similar buildings. Pass winter: $winter.",
    inputSchema: { type: "object", properties: { bbl: bbl.properties.bbl, winter: { description: "Start year of the winter; bind to $winter" } }, required: ["bbl", "winter"] },
    outputSchema: { type: "object", properties: { days: { type: "array" } } },
    annotations: { readOnlyHint: true },
  },
  { name: "problems", description: "Problems city inspectors found (violations), last three years, by seriousness and type.", inputSchema: bbl, outputSchema: { type: "object", properties: { items: { type: "array" } } }, annotations: { readOnlyHint: true } },
  { name: "trend", description: "Six years of heat complaints, other complaints and violations.", inputSchema: bbl, outputSchema: { type: "object", properties: { series: { type: "array" } } }, annotations: { readOnlyHint: true } },
  { name: "questions", description: "Questions to ask the landlord, each built from this building's records.", inputSchema: bbl, outputSchema: { type: "object", properties: { items: { type: "array" } } }, annotations: { readOnlyHint: true } },
  { name: "neighbour_talk", description: "What people say online (Reddit, Google Maps reviews), fetched through Monid. Opinions, not city records.", inputSchema: bbl, outputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
  { name: "save_building", description: "Saves a building to the shared board. Use as a Mutation run by a Button.", inputSchema: bbl, outputSchema: { type: "object" }, annotations: { destructiveHint: false } },
];

const RECORD = `root = Screen("The record", [card, verdict, picker, heatCal, filters, list, next])
$winter = 2025
$category = "all"
b = Query("building", {bbl: "3012340056"}, {})
heat = Query("heat", {bbl: "3012340056", winter: $winter}, {days: []})
probs = Query("problems", {bbl: "3012340056"}, {items: []})
card = BuildingCard(b)
verdict = Verdict(b, heat, probs)
picker = WinterPicker("winter", $winter)
heatCal = HeatCalendar(heat)
filters = ProblemFilter("category", $category)
list = ProblemList(probs, $category)
next = FollowUps(["Will I have heat this winter?", "Any pests or mold?", "Is it getting better or worse?", "What should I ask the landlord?"])`;

const COMPARE = `root = Screen("Side by side", [picker, cmp, save, next])
$winter = 2025
bA = Query("building", {bbl: "3012340056"}, {})
hA = Query("heat", {bbl: "3012340056", winter: $winter}, {days: []})
pA = Query("problems", {bbl: "3012340056"}, {items: []})
bB = Query("building", {bbl: "1010820027"}, {})
hB = Query("heat", {bbl: "1010820027", winter: $winter}, {days: []})
pB = Query("problems", {bbl: "1010820027"}, {items: []})
cmp = Compare([colA, colB])
colA = Column([BuildingCard(bA), Verdict(bA, hA, pA), HeatCalendar(hA), SeverityBars(pA)])
colB = Column([BuildingCard(bB), Verdict(bB, hB, pB), HeatCalendar(hB), SeverityBars(pB)])
picker = WinterPicker("winter", $winter)
saveA = Mutation("save_building", {bbl: "3012340056"})
saveB = Mutation("save_building", {bbl: "1010820027"})
save = Button("Save both to the board", Action([@Run(saveA), @Run(saveB)]), "secondary")
next = FollowUps(["Which one had more heat outages?", "Show open problems only", "What should I ask the landlord?"])`;

const PATCH = `// Edit example. Current program is the record screen above. User: "any pests?"
root = Screen("Pests", [card, verdict, filters, toggle, list, next])
$category = "pests"
$openOnly = false
toggle = OpenOnlyToggle("openOnly", $openOnly)
list = ProblemList(probs, $category, $openOnly)
next = FollowUps(["What about mold?", "What should I ask the landlord?", "Compare with another building"])

// Edit example. Same current program. User: "what should I ask the landlord?" The checklist needs a new Query, so the patch defines it.
root = Screen("Questions for the landlord", [card, verdict, ask, next])
qs = Query("questions", {bbl: "3012340056"}, {items: []})
ask = LandlordChecklist(qs)
next = FollowUps(["Any pests or mold?", "Is it getting better or worse?"])`;

const TALK = `root = Screen("What people say", [card, talk, note, next])
b = Query("building", {bbl: "3012340056"}, {})
t = Query("neighbour_talk", {bbl: "3012340056"}, {mentions: [], reviews: []})
card = BuildingCard(b)
talk = NeighbourTalk(t)
note = Note("These are people's opinions. The city's records are on the record screen.", "info")
next = FollowUps(["Back to the city records", "What should I ask the landlord?"])`;

export const RULES = [
  "You build one screen that answers a renter's question about New York City buildings, using only the components and tools listed.",
  "Every number, date, count and name on screen must come from a Query result passed to a component. Never write a number, date, count, percentage or name inside a string you write: not in Screen titles, Notes, Button labels or FollowUps. The only numbers you write are building ids (bbl strings from the context) and the $winter value from the context.",
  "Use the building ids from the context exactly. Never invent an id. If the question is about a building that is not in the context, show the current building and a Note asking for that building's address.",
  "Start a building screen with BuildingCard, then Verdict. Show the heat calendar with a WinterPicker bound to $winter whenever heat is relevant. Put the WinterPicker right before what it controls (the HeatCalendar, or the Compare), and leave it out when the screen shows no heat.",
  "For a comparison, use one Compare with exactly two Columns that hold the same components in the same order, and one shared WinterPicker outside the Compare.",
  "Pick the components that answer the question. Heat or cold: HeatCalendar and TrendChart. Pests, mold, leaks, lead: ProblemFilter bound to $category with ProblemList; set $category to the one kind asked about, or keep \"all\" when the question names more than one. Getting better or worse: TrendChart. What to ask: LandlordChecklist. Reviews, noise, management, what tenants say: NeighbourTalk.",
  "When you edit, every name you use must already be in the current program or be defined in your patch. TrendChart, LandlordChecklist and NeighbourTalk need their own Query (trend, questions, neighbour_talk) if the current program has none.",
  "Every statement name is used once. A Query and the component that shows it need different names, for example tr = Query(\"trend\", ...) and trendChart = TrendChart(tr).",
  "End every screen with FollowUps: two to four short questions the renter might ask next about these buildings. Never repeat the question just asked.",
  "If the question is not about NYC buildings or their records, answer with a Screen holding one Note that says you can only answer questions about NYC buildings and their city records, and FollowUps.",
  "Never judge the owner or the building with words like bad, avoid, red flag or slumlord. Notes describe what to look at, not verdicts. Keep Notes to one short sentence, and use them rarely.",
  "Write root first, then the $variables, then Queries, then components in screen order, so the screen streams top to bottom.",
];

export type PromptKind = "fresh" | "edit";

const FILTERS = `## Filters (no model call)

$winter, $category and $openOnly are filters the renter changes by tapping. Bind them to WinterPicker, ProblemFilter and OpenOnlyToggle, and pass them on: $winter into every heat Query's args, $category and $openOnly into ProblemList. A tap re-runs the Query or re-filters the list at once, without asking you.`;

/** OpenUI's generic sections about forms and select boxes don't apply to Lodgic's library. */
function trim(prompt: string): string {
  const drop = ["## Interactive Filters", "## Forms", "## Data Workflow"];
  const parts = prompt.split(/(?=^## )/m);
  const kept = parts.filter((part) => !drop.some((d) => part.startsWith(d)));
  const at = kept.findIndex((part) => part.startsWith("## Available Tools"));
  if (at >= 0) kept.splice(at, 0, FILTERS + "\n\n");
  return kept.join("");
}

export function systemPrompt(kind: PromptKind): string {
  return trim(generateSystemPrompt({
    library: spec as unknown as LibrarySpec,
    promptOptions: {
      preamble: "You are Lodgic. You turn a renter's question about a New York City building into a screen built from the city's own records.",
      tools: TOOLS,
      toolExamples: kind === "edit" ? [RECORD, COMPARE, PATCH] : [RECORD, COMPARE, TALK],
      additionalRules: RULES,
      toolCalls: true,
      bindings: true,
      builtinFunctions: false,
      editMode: kind === "edit",
    },
  }));
}

export type PromptBuilding = { bbl: string; address: string; facts?: Record<string, unknown> };

/** The user message: the question plus the facts the model needs to choose what to show. */
export function userMessage(input: { question: string; winter: number; thisWinter?: number; buildings: PromptBuilding[]; saved: Array<{ bbl: string; address: string }>; program?: string; talk?: boolean }): string {
  const lines = [
    `Question: ${input.question}`,
    `$winter default (last full winter): ${input.winter}${input.thisWinter && input.thisWinter !== input.winter ? `. The current winter, still in progress, is ${input.thisWinter}; set $winter to it only if the renter asks what has happened so far this winter. A question about the coming months (\"will I have heat this winter?\") is best answered with the last full winter, so keep the default` : ""}`,
    `Buildings in this question (use these ids):`,
    ...input.buildings.map((b) => `- ${b.address}: bbl "${b.bbl}"${b.facts ? `; summary ${JSON.stringify(b.facts)}` : ""}`),
  ];
  if (input.talk === false) lines.push(`Online reviews and posts are switched off here: don't use NeighbourTalk or neighbour_talk, and don't suggest questions about what people say online.`);
  if (input.saved.length) lines.push(`Also saved on this board:`, ...input.saved.map((s) => `- ${s.address}: bbl "${s.bbl}"`));
  if (input.program) lines.push(``, `Current program (write only the statements that change):`, input.program);
  return lines.join("\n");
}
