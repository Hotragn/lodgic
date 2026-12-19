// Questions to ask a landlord or broker, built only from this building's records.
import { fmtDate } from "./format";
// Each question carries the record it comes from, so nothing on the checklist is the model's opinion.

export type QuestionInput = {
  heat?: { label: string; total: number; longestStreak: number; streakStart?: string; peer?: { percentile: number } | null };
  problems?: {
    open: { total: number; B: number; C: number };
    categories: Array<{ label: string; category: string; open: number; lastThreeYears: number }>;
    peer?: { percentile: number } | null;
  };
  building?: { registered: boolean; yearBuilt?: number };
};

export type LandlordQuestion = { id: string; question: string; because: string; source: string };

const SRC_311 = "NYC 311 complaints via NYC Open Data";
const SRC_HPD = "City inspector violations via NYC Open Data";
const SRC_REG = "Building registrations via NYC Open Data";

export function landlordQuestions(input: QuestionInput): LandlordQuestion[] {
  const out: LandlordQuestion[] = [];
  const { heat, problems, building } = input;

  if (heat && heat.total > 0) {
    out.push({
      id: "heat-fix",
      question: "What was repaired in the heating system after last winter, and can I see the work order?",
      because: `${heat.label}: ${heat.total} heat or hot water complaint${heat.total === 1 ? "" : "s"} to 311${heat.peer && heat.peer.percentile >= 75 ? ", more than most similar buildings nearby" : ""}.`,
      source: SRC_311,
    });
  }
  if (heat && heat.longestStreak >= 3) {
    out.push({
      id: "heat-streak",
      question: "If the heat goes out, who do I call at night and how fast is it usually fixed?",
      because: `No-heat reports came in on ${heat.longestStreak} days in a row${heat.streakStart ? `, starting ${fmtDate(heat.streakStart)}` : ""}.`,
      source: SRC_311,
    });
  }
  if (problems && problems.open.C > 0) {
    out.push({
      id: "open-c",
      question: "The city has open problems it calls immediately hazardous here. Which apartments do they affect, and when will they be cleared?",
      because: `${problems.open.C} open problem${problems.open.C === 1 ? "" : "s"} the city calls immediately hazardous.`,
      source: SRC_HPD,
    });
  }
  const by = (cat: string) => problems?.categories.find((c) => c.category === cat);
  const pests = by("pests");
  if (pests && pests.lastThreeYears > 0) {
    out.push({
      id: "pests",
      question: "How often is the building treated for pests, and was this apartment treated before move-in?",
      because: `${pests.lastThreeYears} pest problem${pests.lastThreeYears === 1 ? "" : "s"} in the last three years.`,
      source: SRC_HPD,
    });
  }
  const mold = by("mold");
  const leaks = by("leaks");
  if ((mold && mold.lastThreeYears > 0) || (leaks && leaks.lastThreeYears > 0)) {
    const n = (mold?.lastThreeYears ?? 0) + (leaks?.lastThreeYears ?? 0);
    out.push({
      id: "water",
      question: "Has this apartment had leaks or mold, and what was done about the source?",
      because: `${n} mold, leak or plumbing problem${n === 1 ? "" : "s"} in the last three years.`,
      source: SRC_HPD,
    });
  }
  const lead = by("lead");
  if ((lead && lead.lastThreeYears > 0) || (building?.yearBuilt && building.yearBuilt < 1960)) {
    out.push({
      id: "lead",
      question: "Can you share the lead paint disclosure and the last lead inspection for this apartment?",
      because: lead && lead.lastThreeYears > 0 ? `${lead.lastThreeYears} lead paint problem${lead.lastThreeYears === 1 ? "" : "s"} in the last three years.` : `The building was built in ${building!.yearBuilt}, before 1960.`,
      source: lead && lead.lastThreeYears > 0 ? SRC_HPD : "Tax lot records (PLUTO) via NYC Open Data",
    });
  }
  if (building && !building.registered) {
    out.push({
      id: "registration",
      question: "The building has no current registration with the city. Who is the managing agent, and how do I reach them for repairs?",
      because: "The city has no current owner registration for this building.",
      source: SRC_REG,
    });
  }
  if (!out.length) {
    out.push({
      id: "baseline",
      question: "Who handles repairs, and what is the usual response time for urgent ones like heat or leaks?",
      because: "The city's records show no recent heat complaints or open problems here. Still worth knowing before you sign.",
      source: `${SRC_311}; ${SRC_HPD}`,
    });
  }
  return out;
}
