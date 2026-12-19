// Lodgic's OpenUI component library. The model composes screens from these components.
// Rule built into every description: data props take Query results; the model never writes numbers.
import { action, createLibrary, defineComponent, reactive } from "@openuidev/react-lang";
import { z } from "zod/v4";
import * as V from "./views";

const data = (tool: string) => z.any().describe(`The result of Query("${tool}", ...). Pass the Query statement's name.`);

const BuildingCard = defineComponent({
  name: "BuildingCard",
  description: "Header for one building: address, size, year built, registered owner, and a Save button. Put it first for each building.",
  props: z.object({ building: data("building") }),
  component: V.BuildingCardView,
});

const Verdict = defineComponent({
  name: "Verdict",
  description: "One plain-language line summarising the building's records, computed from the data. Place right after BuildingCard.",
  props: z.object({ building: data("building"), heat: data("heat"), problems: data("problems") }),
  component: V.VerdictView,
});

const WinterPicker = defineComponent({
  name: "WinterPicker",
  description: "Lets the user pick which winter (heating season) to show. Bind to a $winter variable that heat Queries use.",
  props: z.object({ name: z.string(), winter: reactive(z.number().optional()) }),
  component: V.WinterPickerView,
});

const HeatCalendar = defineComponent({
  name: "HeatCalendar",
  description: "Day-by-day calendar of heat and hot-water complaints for one winter, with longest streak and the comparison with similar buildings.",
  props: z.object({ heat: data("heat"), title: z.string().optional() }),
  component: V.HeatCalendarView,
});

const ProblemFilter = defineComponent({
  name: "ProblemFilter",
  description: "Chips to filter problems by type: all, heat, pests, mold, leaks, lead, fire, doors, electric. Bind to a $category variable.",
  props: z.object({ name: z.string(), category: reactive(z.string().optional()) }),
  component: V.ProblemFilterView,
});

const OpenOnlyToggle = defineComponent({
  name: "OpenOnlyToggle",
  description: "Toggle to show only problems that are still open. Bind to a $openOnly variable.",
  props: z.object({ name: z.string(), openOnly: reactive(z.boolean().optional()) }),
  component: V.OpenOnlyToggleView,
});

const SeverityBars = defineComponent({
  name: "SeverityBars",
  description: "Open problems by how serious the city says they are, in plain words, with the comparison with similar buildings.",
  props: z.object({ problems: data("problems") }),
  component: V.SeverityBarsView,
});

const ProblemList = defineComponent({
  name: "ProblemList",
  description: "The building's problems from city inspections over the last three years, newest first, in plain words. Optional category and openOnly come from $variables.",
  props: z.object({ problems: data("problems"), category: z.string().optional(), openOnly: z.boolean().optional(), limit: z.number().optional() }),
  component: V.ProblemListView,
});

const TrendChart = defineComponent({
  name: "TrendChart",
  description: "Six-year trend of heat complaints, other complaints and violations. Use for 'is it getting better or worse?'.",
  props: z.object({ trend: data("trend") }),
  component: V.TrendChartView,
});

const LandlordChecklist = defineComponent({
  name: "LandlordChecklist",
  description: "Questions to ask the landlord or broker, each built from this building's records with its source. User can tick and copy them.",
  props: z.object({ questions: data("questions") }),
  component: V.LandlordChecklistView,
});

const NeighbourTalk = defineComponent({
  name: "NeighbourTalk",
  description: "What people say online about the building (Reddit threads, Google Maps reviews) via Monid, with a cost receipt. Use when asked about reviews, noise, management or 'what do tenants say'.",
  props: z.object({ talk: data("neighbour_talk") }),
  component: V.NeighbourTalkView,
});

const Note = defineComponent({
  name: "Note",
  description: "A short sentence of guidance in your own words. Never put numbers, dates or names in it; components show those.",
  props: z.object({ text: z.string(), tone: z.enum(["info", "caution", "good"]).optional() }),
  component: V.NoteView,
});

const Button = defineComponent({
  name: "Button",
  description: "A button that runs an action, e.g. @Run(saveMutation) or @ToAssistant(\"question\").",
  props: z.object({ label: z.string(), action: action(), variant: z.enum(["primary", "secondary"]).optional() }),
  component: V.ButtonView,
});

const FollowUps = defineComponent({
  name: "FollowUps",
  description: "Two to four short next questions the user can tap. Each becomes the user's next question.",
  props: z.object({ items: z.array(z.string()) }),
  component: V.FollowUpsView,
});

const Section = defineComponent({
  name: "Section",
  description: "A titled group of components.",
  props: z.object({
    title: z.string(),
    children: z.array(z.union([BuildingCard.ref, Verdict.ref, WinterPicker.ref, HeatCalendar.ref, ProblemFilter.ref, OpenOnlyToggle.ref, SeverityBars.ref, ProblemList.ref, TrendChart.ref, LandlordChecklist.ref, NeighbourTalk.ref, Note.ref, Button.ref])),
  }),
  component: V.SectionView,
});

const blocks = [BuildingCard.ref, Verdict.ref, WinterPicker.ref, HeatCalendar.ref, ProblemFilter.ref, OpenOnlyToggle.ref, SeverityBars.ref, ProblemList.ref, TrendChart.ref, LandlordChecklist.ref, NeighbourTalk.ref, Note.ref, Button.ref, Section.ref] as const;

const Column = defineComponent({
  name: "Column",
  description: "One building's column inside Compare.",
  props: z.object({ children: z.array(z.union(blocks)) }),
  component: V.ColumnView,
});

const Compare = defineComponent({
  name: "Compare",
  description: "Two buildings side by side: exactly two Columns, one per building, with the same components in the same order.",
  props: z.object({ columns: z.array(Column.ref) }),
  component: V.CompareView,
});

const Screen = defineComponent({
  name: "Screen",
  description: "The whole answer. Title names what the answer is about in a few plain words, like 'The record', 'Heat, winter by winter' or 'Side by side'. Never put numbers in it.",
  props: z.object({ title: z.string(), children: z.array(z.union([...blocks, Compare.ref, FollowUps.ref])) }),
  component: V.ScreenView,
});

export const lodgicLibrary = createLibrary({
  root: "Screen",
  components: [Screen, Compare, Column, Section, BuildingCard, Verdict, WinterPicker, HeatCalendar, ProblemFilter, OpenOnlyToggle, SeverityBars, ProblemList, TrendChart, LandlordChecklist, NeighbourTalk, Note, Button, FollowUps],
});

/** Tools the generated screen may call. Names and argument shapes are part of the prompt. */
export const TOOL_DOCS = [
  `Query("building", {bbl: "<bbl>"}, {}) -> address, borough, year built, homes, owner`,
  `Query("heat", {bbl: "<bbl>", winter: $winter}, {days: []}) -> heat and hot-water complaints for the winter starting in that year`,
  `Query("problems", {bbl: "<bbl>"}, {categories: [], items: []}) -> city inspection problems (violations)`,
  `Query("trend", {bbl: "<bbl>"}, {series: []}) -> six-year trend`,
  `Query("questions", {bbl: "<bbl>"}, {items: []}) -> landlord questions built from records`,
  `Query("neighbour_talk", {bbl: "<bbl>"}, {mentions: [], reviews: []}) -> Reddit and Google Maps via Monid`,
  `Mutation("save_building", {bbl: "<bbl>"}) -> saves the building to the shared shortlist`,
];
