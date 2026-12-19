// The first screen for a confirmed building is a fixed program, so it appears at once and never fails.
// Every later question is answered by the model, which edits this program in place.
export function recordProgram(bbl: string, winter: number): string {
  return `root = Screen("The record", [card, verdict, picker, heatCal, filters, list, next])
$winter = ${winter}
$category = "all"
b = Query("building", {bbl: "${bbl}"}, {})
heat = Query("heat", {bbl: "${bbl}", winter: $winter}, {days: []})
probs = Query("problems", {bbl: "${bbl}"}, {items: []})
card = BuildingCard(b)
verdict = Verdict(b, heat, probs)
picker = WinterPicker("winter", $winter)
heatCal = HeatCalendar(heat)
filters = ProblemFilter("category", $category)
list = ProblemList(probs, $category)
next = FollowUps(["Will I have heat this winter?", "Any pests or mold?", "Is it getting better or worse?", "What should I ask the landlord?"])`;
}
