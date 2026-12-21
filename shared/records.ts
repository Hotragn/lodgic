// Pure, dependency-free logic shared by the Convex backend and the browser.
// Everything a screen shows as a number is computed here or in the data layer, never by the model.

export type Severity = "A" | "B" | "C";

export const SEVERITY_LABEL: Record<Severity, string> = {
  A: "Non-hazardous",
  B: "Hazardous",
  C: "Immediately hazardous",
};

export type ProblemCategory =
  | "heat"
  | "pests"
  | "mold"
  | "leaks"
  | "lead"
  | "fire"
  | "doors"
  | "electric"
  | "other";

export const CATEGORY_LABEL: Record<ProblemCategory, string> = {
  heat: "Heat and hot water",
  pests: "Pests",
  mold: "Mold",
  leaks: "Leaks and plumbing",
  lead: "Lead paint",
  fire: "Fire safety",
  doors: "Doors, locks and windows",
  electric: "Electrical",
  other: "Other repairs",
};

const CATEGORY_RULES: Array<[ProblemCategory, RegExp]> = [
  ["lead", /\blead\b|lead-based|lead based/i],
  ["heat", /\bheat|hot water|boiler|radiator|temperature/i],
  ["pests", /roach|mice|mouse|rat\b|rats\b|rodent|vermin|bedbug|bed bug|insect|pest|\bflies\b/i],
  ["mold", /\bmold|mould|mildew/i],
  ["leaks", /leak|plumbing|water supply|faucet|toilet|drain|sink|bathtub|basin|sewage|water closet/i],
  ["fire", /smoke detector|smoke alarm|carbon monoxide|fire|sprinkler|egress|fire escape/i],
  ["doors", /door|lock|window guard|window|entrance|self-closing|intercom/i],
  ["electric", /electric|wiring|outlet|lighting|light fixture/i],
];

export function categorize(text: string): ProblemCategory {
  for (const [cat, re] of CATEGORY_RULES) if (re.test(text)) return cat;
  return "other";
}

// Plain phrases for the most common inspection findings. Order matters: first match wins.
const PLAIN_RULES: Array<[RegExp, string]> = [
  [/lead.based paint|lead paint/i, "Peeling lead paint"],
  [/escutcheon/i, "Missing pipe cover plate"],
  [/rent stabiliz/i, "Rent-stabilization notice not posted"],
  [/vacated by the department|vacate order/i, "Part of the building is under a city vacate order"],
  [/adjust door|door jamb/i, "Door that doesn't close or fit"],
  [/intercom|buzzer|\bbell\b/i, "Broken intercom or buzzer"],
  [/radiator cover|cover (?:for|on) (?:the )?(?:baseboard )?radiator|cover on baseboard radiator/i, "Missing or loose radiator cover"],
  [/uncapped gas|supply of gas|gas line/i, "Gas supply problem"],
  [/cold water/i, "Not enough cold water"],
  [/post (?:and maintain )?a proper notice|post a sign/i, "Required notice not posted"],
  [/adequate supply of heat|heat to the apartment|heat in the apartment|no heat/i, "Not enough heat"],
  [/hot water/i, "No hot water, or not hot enough"],
  [/heating system|boiler/i, "Heating system or boiler problem"],
  [/mice|mouse|rodent|\brats?\b/i, "Mice or rats"],
  [/roach/i, "Cockroaches"],
  [/bed ?bug/i, "Bedbugs"],
  [/vermin|insect|\bflies\b|beetle|infestation|\bpests?\b/i, "Insects or other vermin"],
  [/refuse|rubbish|garbage/i, "Garbage or rubbish building up"],
  [/mold|mould/i, "Mold"],
  [/leak/i, "Leak"],
  [/smoke detect|smoke alarm/i, "Missing or broken smoke alarm"],
  [/carbon monoxide/i, "Missing or broken carbon monoxide alarm"],
  [/window guard/i, "Missing or broken window guards"],
  [/fire escape|egress/i, "Fire escape blocked or unsafe"],
  [/self.closing|entrance door|door.*lock|lock.*door/i, "Broken door or lock"],
  [/plaster|paint with light colored paint/i, "Damaged walls or ceiling"],
  [/window/i, "Broken window or window frame"],
  [/water closet|toilet/i, "Broken toilet"],
  [/faucet|sink|basin|bathtub|plumbing|drain/i, "Plumbing problem"],
  [/electric|wiring|outlet|light fixture|lighting/i, "Electrical problem"],
  [/floor/i, "Damaged floor"],
  [/cabinet/i, "Damaged kitchen cabinet"],
  [/tiles?\b/i, "Broken tiles"],
  [/refit .*door|defective (?:\w+ )?door/i, "Door that doesn't close or fit"],
  [/registration|register/i, "Building registration not filed"],
  [/stair|handrail|banister/i, "Damaged stairs or handrail"],
  [/ceiling/i, "Damaged ceiling"],
];

/** Turns a long, coded city violation notice into a short phrase in plain words. */
export function plainDescription(raw: string): string {
  const text = (raw || "").replace(/\s+/g, " ").trim();
  for (const [re, phrase] of PLAIN_RULES) if (re.test(text)) return withPlace(phrase, text);
  // Drop a leading code reference in any of the city's forms: "§ 27-2005 ADM CODE", "HMC ADM CODE: § 27-2017.4",
  // "MDL § 78", "566 (B) 27-2021.4 HMC:", "(B) HMC".
  let s = text
    .replace(/^\d{1,4}\s*(?=\([a-z]\))/i, "")
    .replace(/^\([a-z]\)\s*/i, "")
    .replace(/^[\d\-.]+\s*(?=(?:hmc|adm|mdl|rcny)\b)/i, "")
    .replace(/^(?:hmc|mdl|rcny)\b[\s:.]*(?!§)(?=[a-z])/i, "");
  s = s.replace(/^(?:(?:hmc|mdl|rcny|hpd|adm\.?|admin|code)[\s:.]*)*§\s*[\d\-.,\s]+(?:(?:adm\.?|admin|code|hmc|mdl|rcny|hpd)\b[\s:.]*)*/i, "");
  s = s.replace(/^&.{0,100}?§\s*[\d.\-]+\s*:\s*/i, "").replace(/^&\s*\d+\s*m\/d law\s*/i, "");
  s = s.replace(/^(and )?(dept\.? )?rules and regulations\.?\s*/i, "").replace(/^[\s:;.,-]+/, "");
  s = s.replace(/\s*located at.*$/i, "").replace(/\s*in the entire apartment.*$/i, "").split(/\.\s/)[0];
  s = s.toLowerCase();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (s.length > 90) s = s.slice(0, 87).replace(/\s+\S*$/, "") + "…";
  return s || "Repair needed";
}

/** Adds where it was found when the notice says so: "in the kitchen", "in the public hall". */
function withPlace(phrase: string, text: string): string {
  const m = /\b(kitchen|bathroom|bedroom|living room|public hall|stairs|cellar|basement|roof|lobby|foyer)\b/i.exec(text);
  return m ? `${phrase}, ${m[1].toLowerCase()}` : phrase;
}

/** A heating season runs Oct 1 to May 31. "2025" means Oct 1, 2025 to May 31, 2026. */
export function winterRange(startYear: number): { from: string; to: string; label: string } {
  return {
    from: `${startYear}-10-01T00:00:00`,
    to: `${startYear + 1}-05-31T23:59:59`,
    label: `Winter ${startYear}–${String(startYear + 1).slice(2)}`,
  };
}

/** The current heating season if we are in one, else the last completed one. */
export function currentWinter(now = new Date()): number {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return m >= 10 ? y : m <= 5 ? y - 1 : y - 1;
}

/** The most recent heating season that has ended: what a renter means by "last winter". */
export function lastFullWinter(now = new Date()): number {
  const m = now.getUTCMonth() + 1;
  const inSeason = m >= 10 || m <= 5;
  return inSeason ? currentWinter(now) - 1 : currentWinter(now);
}

export function winterOptions(now = new Date(), count = 4): number[] {
  const cur = currentWinter(now);
  return Array.from({ length: count }, (_, i) => cur - i);
}

/** Longest run of consecutive days that each had at least one complaint. */
export function longestStreak(days: string[]): { length: number; start?: string; end?: string } {
  const sorted = [...new Set(days.map((d) => d.slice(0, 10)))].sort();
  let best = { length: 0, start: undefined as string | undefined, end: undefined as string | undefined };
  let runStart = sorted[0];
  let run = sorted.length ? 1 : 0;
  for (let i = 1; i <= sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const consecutive = cur !== undefined && Date.parse(cur) - Date.parse(prev) === 86_400_000;
    if (consecutive) {
      run++;
    } else {
      if (run > best.length) best = { length: run, start: runStart, end: prev };
      runStart = cur;
      run = 1;
    }
  }
  return best;
}

export type SizeBand = "small" | "mid" | "large";
export function sizeBand(units: number): SizeBand {
  return units < 20 ? "small" : units < 100 ? "mid" : "large";
}
export const SIZE_BAND_LABEL: Record<SizeBand, string> = {
  small: "3 to 19 homes",
  mid: "20 to 99 homes",
  large: "100 or more homes",
};

/** Share of peers with a strictly lower rate, as a whole percent (0 to 100). */
export function percentileRank(value: number, peers: number[]): number {
  if (!peers.length) return 0;
  const below = peers.filter((p) => p < value).length;
  const equal = peers.filter((p) => p === value).length;
  return Math.round(((below + equal / 2) / peers.length) * 100);
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** A plain sentence comparing a building with its peers. */
export function peerSentence(pct: number, what: string, peerLabel: string, zeroShare?: number, count?: number): string {
  // One or two reports can rank above half of buildings where most have none; say it plainly instead of alarming.
  if (count !== undefined && count > 0 && count <= 2 && pct < 90) return `Only ${count} here, about typical for ${peerLabel}.`;
  if (zeroShare !== undefined) return `No ${what} here in this period. ${zeroShare >= 0.5 ? "Most" : zeroShare >= 0.25 ? "Some" : "Few"} ${peerLabel} had none either.`;
  if (pct >= 90) return `More ${what} than ${pct >= 99 ? "almost all" : "9 in 10"} ${peerLabel}.`;
  if (pct >= 75) return `More ${what} than 3 in 4 ${peerLabel}.`;
  if (pct >= 50) return `More ${what} than half of ${peerLabel}.`;
  if (pct >= 25) return `Fewer ${what} than half of ${peerLabel}.`;
  return `Fewer ${what} than 3 in 4 ${peerLabel}.`;
}

export type BuildingRef = { bbl: string; bin?: string };

export function bblParts(bbl: string): { boro: string; block: string; lot: string } {
  const s = bbl.padStart(10, "0");
  return { boro: s.slice(0, 1), block: String(Number(s.slice(1, 6))), lot: String(Number(s.slice(6))) };
}

export function isBbl(s: unknown): s is string {
  return typeof s === "string" && /^[1-5]\d{9}$/.test(s);
}

export function whoOwnsWhatUrl(bbl: string): string {
  return `https://whoownswhat.justfix.org/en/bbl/${bbl}`;
}
