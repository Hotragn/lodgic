// Address helpers. The model may propose an address, but code decides whether to trust it.

const STREET = /\b\d{1,5}[A-Z]?(-\d{1,4})?\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+)?[A-Za-z0-9.' ]{2,40}?\b(?:street|st|avenue|ave|av|road|rd|boulevard|blvd|place|pl|parkway|pkwy|drive|dr|lane|ln|terrace|ter|court|ct|square|sq|broadway|way|concourse)\b\.?/i;

export function looksLikeAddress(s: string): boolean {
  return STREET.test(s.trim());
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[.,#]/g, " ").replace(/\s+/g, " ").trim();
}

/** Returns the address only if it occurs in the source text (ignoring case and punctuation). */
export function extractVerbatimAddress(source: string, proposed: unknown): string | null {
  if (typeof proposed !== "string" || !proposed.trim()) {
    const m = source.match(STREET);
    return m ? m[0].trim() : null;
  }
  const p = norm(proposed);
  if (!/\d/.test(p)) return null;
  return norm(source).includes(p) ? proposed.trim() : null;
}

/** The house number at the start of the first street address in the text: "311", "21-52". */
export function houseNumber(text: string): string | null {
  const m = text.match(STREET);
  if (!m) return null;
  return /^\d{1,5}[A-Z]?(?:-\d{1,4})?/i.exec(m[0])?.[0] ?? null;
}

/** GeoSearch also returns near misses on the same street name. Keep only the house number that was typed. */
export function matchesHouseNumber(typed: string, candidateLabel: string): boolean {
  const want = houseNumber(typed);
  if (!want) return true;
  const got = /^\s*(\d{1,5}[A-Z]?(?:-\d{1,4})?)/i.exec(candidateLabel)?.[1];
  const flat = (s: string) => s.replace(/-/g, "").toLowerCase();
  return Boolean(got) && flat(got!) === flat(want);
}

// Places people paste that GeoSearch would otherwise fuzzy-match to a similar street in the five boroughs.
const ELSEWHERE = /\b(washington,?\s+d\.?c\.?|new jersey|jersey city|hoboken|newark|yonkers|westchester|long island|nassau county|connecticut|boston|philadelphia|chicago|los angeles|san francisco)\b/i;
const OTHER_STATE = /,\s*(?:DC|NJ|CT|MA|PA|CA|IL|TX|FL|WA|DE|MD|VA|NH|VT|RI|ME)\b(?:\s+\d{5})?\s*$/;

/** True when the text clearly names a place outside New York City. */
export function outsideNyc(text: string): boolean {
  return ELSEWHERE.test(text) || OTHER_STATE.test(text.trim());
}
