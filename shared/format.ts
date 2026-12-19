// Date and number formatting used on screen. Dates from the city arrive as YYYY-MM-DD.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parts(iso: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

/** "2026-01-12" -> "Jan 12, 2026" */
export function fmtDate(iso?: string): string {
  const p = iso ? parts(iso) : null;
  return p ? `${MONTHS[p.m - 1]} ${p.d}, ${p.y}` : "";
}

/** "2026-01-12" -> "Jan 12" */
export function fmtDay(iso?: string): string {
  const p = iso ? parts(iso) : null;
  return p ? `${MONTHS[p.m - 1]} ${p.d}` : "";
}

/** "2026-01-12" -> "January 2026"-style short form "Jan 2026" */
export function fmtMonthYear(iso?: string): string {
  const p = iso ? parts(iso) : null;
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : "";
}

/** "2026-01-12" -> "Mon, Jan 12, 2026" */
export function fmtLongDay(iso: string): string {
  const p = parts(iso);
  if (!p) return "";
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  return `${WEEKDAYS[wd]}, ${MONTHS[p.m - 1]} ${p.d}, ${p.y}`;
}

/** A run of days "Jan 9–14" or "Jan 30–Feb 2". */
export function fmtRange(from?: string, to?: string): string {
  const a = from ? parts(from) : null;
  const b = to ? parts(to) : null;
  if (!a || !b) return "";
  if (from === to) return fmtDay(from);
  return a.m === b.m ? `${MONTHS[a.m - 1]} ${a.d}–${b.d}` : `${fmtDay(from)}–${fmtDay(to)}`;
}

/** 2025 -> "2025–26" */
export function winterShort(startYear: number): string {
  return `${startYear}–${String(startYear + 1).slice(2)}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** "k in 10" phrasing for a percentile, rounded down so it never overstates. */
export function inTen(pct: number): number {
  return Math.max(0, Math.min(9, Math.floor(pct / 10)));
}

export function isoToday(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}
