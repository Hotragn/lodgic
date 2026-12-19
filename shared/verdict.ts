// The verdict line under the address. Written by code from the three records, so its numbers are always right.
import type { BuildingInfo, HeatRecord, ProblemsRecord } from "./types";
import { currentWinter, lastFullWinter } from "./records";
import { fmtMonthYear, inTen, plural, winterShort } from "./format";

export function verdictFor(b: BuildingInfo, heat: HeatRecord, problems: ProblemsRecord): { text: string; severity: "fine" | "ask" | "serious" } {
  const heatPct = heat.peer?.percentile;
  const probPct = problems.peer?.percentile;
  const isCurrent = heat.winter === currentWinter();
  const when = isCurrent ? "this winter so far" : heat.winter === lastFullWinter() ? "last winter" : `in winter ${winterShort(heat.winter)}`;
  if (problems.open.C > 0) {
    const oldest = problems.oldestOpenSerious ? `, the oldest from ${fmtMonthYear(problems.oldestOpenSerious)}` : "";
    const lead = `${plural(problems.open.C, "problem")} the city calls immediately hazardous ${problems.open.C === 1 ? "is" : "are"} still open${oldest}.`;
    const heatHigh = heatPct !== undefined ? heatPct >= 75 && heat.total > 0 : heat.total >= Math.max(5, b.units ?? 0);
    const extra = heatHigh ? ` And ${plural(heat.total, "heat complaint")} ${when}${heatPct !== undefined ? `, more than ${heatPct >= 99 ? "almost all" : `${inTen(heatPct)} in 10`} similar buildings nearby` : ""}.` : "";
    return { text: lead + extra, severity: "serious" };
  }
  if (heatPct !== undefined && heatPct >= 75 && heat.total > 0) {
    return { text: `Heat is the thing to ask about here: ${plural(heat.total, "heat complaint")} ${when}, more than ${heatPct >= 99 ? "almost all" : `${inTen(heatPct)} in 10`} similar buildings nearby.`, severity: "ask" };
  }
  if (heatPct === undefined && heat.total >= Math.max(5, b.units ?? 0)) {
    return { text: `Heat is the thing to ask about here: ${plural(heat.total, "heat complaint")} ${when}, at least one for every home in the building.`, severity: "ask" };
  }
  if (probPct !== undefined && probPct >= 75 && problems.open.B > 0) {
    return { text: `${plural(problems.open.B, "open problem")} the city calls hazardous, more than ${inTen(probPct)} in 10 similar buildings nearby.`, severity: "ask" };
  }
  if ((b.units ?? 0) < 6 && heat.allTime + problems.allTime < 3) {
    return { text: "The city has few records for this building, so there isn't much to compare yet.", severity: "fine" };
  }
  if ((heatPct ?? 50) < 50 && (probPct ?? 50) < 50) {
    return { text: "Nothing stands out. Fewer complaints than most similar buildings nearby, and no serious problems open.", severity: "fine" };
  }
  return { text: `Nothing serious is open. ${problems.open.B > 0 ? `${plural(problems.open.B, "open problem")} the city calls hazardous, ` : "Heat complaints and open problems are "}about typical for similar buildings nearby.`, severity: problems.open.B > 0 ? "ask" : "fine" };
}

