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
