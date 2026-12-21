// Data sources. Each external call is timed, cached and reported (receipt + Sentry span).
import {
  CATEGORY_LABEL,
  SEVERITY_LABEL,
  SIZE_BAND_LABEL,
  bblParts,
  categorize,
  longestStreak,
  median,
  peerSentence,
  percentileRank,
  plainDescription,
  sizeBand,
  winterRange,
  whoOwnsWhatUrl,
  type ProblemCategory,
  type Severity,
} from "../../shared/records";
import { sentry } from "./sentry";
import type { BuildingInfo, Candidate, HeatRecord, PeerResult, ProblemItem, ProblemsRecord, TrendRecord } from "../../shared/types";
export type { BuildingInfo, Candidate, HeatRecord, PeerResult, ProblemItem, ProblemsRecord, TrendRecord };

export interface CacheStore {
  get(key: string, maxAgeMs: number): Promise<string | null>;
  set(key: string, value: string, source: string, costUsd?: number): Promise<unknown>;
  receipt(r: { source: string; endpoint: string; ms: number; ok: boolean; cached: boolean; costUsd?: number }): Promise<unknown>;
}

export class SourceError extends Error {
  constructor(readonly source: string, message: string, readonly status?: number) {
    super(message);
  }
}

const HOUR = 3_600_000;
/** The comparison with nearby buildings is a nice-to-have; the building's own record is not held up for it. */
const PEER_MS = 9_000;

function capped<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export abstract class HttpSource {
  protected abstract readonly name: string;
  constructor(protected readonly cache: CacheStore) {}

  protected async getJson<T>(url: string, endpoint: string, opts: { maxAgeMs?: number; timeoutMs?: number; init?: RequestInit; costUsd?: number } = {}): Promise<T> {
    const key = `${this.name}:${url}:${opts.init?.body ?? ""}`;
    const maxAge = opts.maxAgeMs ?? 12 * HOUR;
    const hit = await this.cache.get(key, maxAge);
    if (hit !== null) {
      await this.cache.receipt({ source: this.name, endpoint, ms: 0, ok: true, cached: true });
      return JSON.parse(hit) as T;
    }
    const start = Date.now();
    const canRetry = !opts.init?.method || opts.init.method === "GET"; // never repeat a paid POST
    let ok = false;
    let lastErr: SourceError | null = null;
    try {
      for (let attempt = 0; attempt < (canRetry ? 2 : 1); attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 700));
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12_000);
        try {
          const res = await fetch(url, { ...opts.init, signal: ctrl.signal });
          if (!res.ok) throw new SourceError(this.name, `${this.name} returned HTTP ${res.status}`, res.status);
          const data = (await res.json()) as T;
          ok = true;
          await this.cache.set(key, JSON.stringify(data), this.name, opts.costUsd);
          return data;
        } catch (err) {
          const msg = err instanceof Error && err.name === "AbortError" ? `${this.name} timed out` : (err as Error).message;
          lastErr = err instanceof SourceError ? err : new SourceError(this.name, msg);
          if (lastErr.status && lastErr.status < 500 && lastErr.status !== 429) break; // a bad request will not improve
        } finally {
          clearTimeout(timer);
        }
      }
      // The city's servers are busy: an older copy beats an empty screen.
      const stale = await this.cache.get(key, 30 * 24 * HOUR);
      if (stale !== null) {
        await sentry.message(`${this.name} failed, served cached copy`, "warning", { source: this.name, endpoint }, { error: lastErr?.message });
        return JSON.parse(stale) as T;
      }
      await sentry.exception(lastErr ?? new SourceError(this.name, "unknown error"), { source: this.name, endpoint });
      throw lastErr ?? new SourceError(this.name, "unknown error");
    } finally {
      const end = Date.now();
      await this.cache.receipt({ source: this.name, endpoint, ms: end - start, ok, cached: false, costUsd: ok ? opts.costUsd : undefined });
      await sentry.span(`source.${this.name}`, endpoint, start, end, ok);
    }
  }
}


/** NYC Planning Labs GeoSearch: free, keyless address search for the five boroughs. */
export class GeoSearch extends HttpSource {
  protected readonly name = "geosearch";
  async search(text: string, size = 5): Promise<Candidate[]> {
    type F = { features: Array<{ properties: any; geometry?: { coordinates?: [number, number] } }> };
    const url = `https://geosearch.planninglabs.nyc/v2/search?text=${encodeURIComponent(text)}&size=${size}`;
    const d = await this.getJson<F>(url, "/v2/search", { maxAgeMs: 7 * 24 * HOUR, timeoutMs: 6000 });
    const seen = new Set<string>();
    const out: Candidate[] = [];
    for (const f of d.features ?? []) {
      const p = f.properties ?? {};
      const pad = p.addendum?.pad ?? {};
      if (!pad.bbl || seen.has(pad.bbl + pad.bin)) continue;
      seen.add(pad.bbl + pad.bin);
      out.push({
        label: String(p.label ?? p.name).replace(/, USA$/, ""),
        bbl: String(pad.bbl),
        bin: pad.bin ? String(pad.bin) : undefined,
        borough: p.borough ?? "",
        zip: p.postalcode,
        neighborhood: p.neighbourhood,
        lon: f.geometry?.coordinates?.[0],
        lat: f.geometry?.coordinates?.[1],
      });
    }
    return out;
  }
}

/** NYC Open Data (Socrata SODA). An app token raises rate limits but is optional. */
export class NycOpenData extends HttpSource {
  protected readonly name = "nyc-open-data";
  static readonly VIOLATIONS = "wvxf-dwi5";
  static readonly COMPLAINTS_311 = "erm2-nwe9";
  static readonly PLUTO = "64uk-42ks";
  static readonly REGISTRATIONS = "tesw-yqqr";
  static readonly CONTACTS = "feu5-w2e2";

  query<T = Record<string, string>>(dataset: string, params: Record<string, string>, maxAgeMs = 6 * HOUR): Promise<T[]> {
    const qs = new URLSearchParams(params);
    const token = process.env.NYC_APP_TOKEN;
    const init: RequestInit | undefined = token ? { headers: { "X-App-Token": token } } : undefined;
    return this.getJson<T[]>(`https://data.cityofnewyork.us/resource/${dataset}.json?${qs}`, `/resource/${dataset}`, { maxAgeMs, timeoutMs: 15_000, init });
  }
}

/** Heat complaint types. NYC renamed "HEAT/HOT WATER" to "Heat/Hot Water" on 2026-12-01, so match case-insensitively. */
export const HEAT_WHERE = "upper(complaint_type) in ('HEAT/HOT WATER','HEATING')";

export class BuildingRecords {
  constructor(private readonly nyc: NycOpenData) {}

  async building(bbl: string, hint?: { bin?: string; label?: string; lat?: number; lon?: number; neighborhood?: string }): Promise<BuildingInfo> {
    const { boro, block, lot } = bblParts(bbl);
    const [pluto, regs] = await Promise.all([
      this.nyc.query(NycOpenData.PLUTO, { bbl, $limit: "1" }, 7 * 24 * HOUR),
      this.nyc.query(NycOpenData.REGISTRATIONS, { $where: `boroid='${boro}' AND block='${block}' AND lot='${lot}'`, $order: "lastregistrationdate DESC", $limit: "5" }, 24 * HOUR),
    ]);
    const p = pluto[0] ?? {};
    const reg = regs.find((r) => !hint?.bin || r.bin === hint.bin) ?? regs[0];
    let owner: string | undefined;
    if (reg?.registrationid) {
      const contacts = await this.nyc.query(NycOpenData.CONTACTS, { registrationid: reg.registrationid, $limit: "20" }, 24 * HOUR);
      // Only the registered corporate owner is shown. Individual officers' names are never displayed.
      owner = contacts.find((c) => c.type === "CorporateOwner" && c.corporationname)?.corporationname ?? undefined;
    }
    owner = owner ?? (p.ownername && !/^[A-Z]+,?\s+[A-Z]+$/.test(p.ownername) ? p.ownername : undefined);
    const boroughName = ["", "Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"][Number(boro)];
    const street = reg ? `${reg.housenumber} ${reg.streetname}` : p.address;
    return {
      bbl,
      bin: hint?.bin ?? reg?.bin,
      address: titleCase(hint?.label?.split(",")[0] ?? street ?? "Unknown address"),
      borough: boroughName,
      zip: p.zipcode ?? reg?.zip,
      neighborhood: hint?.neighborhood,
      yearBuilt: num(p.yearbuilt) || undefined,
      units: num(p.unitsres) || undefined,
      floors: Math.round(num(p.numfloors)) || undefined,
      owner: owner ? titleCase(owner) : undefined,
      registered: Boolean(reg),
      whoOwnsWhat: whoOwnsWhatUrl(bbl),
      lat: hint?.lat ?? (num(p.latitude) || undefined),
      lon: hint?.lon ?? (num(p.longitude) || undefined),
    };
  }

  async heat(bbl: string, winter: number, info?: BuildingInfo): Promise<HeatRecord> {
    const w = winterRange(winter);
    const [byDay, allTime] = await Promise.all([
      this.nyc.query(NycOpenData.COMPLAINTS_311, {
        $select: "date_trunc_ymd(created_date) as d, count(*) as n",
        $where: `bbl='${bbl}' AND ${HEAT_WHERE} AND created_date between '${w.from}' and '${w.to}'`,
        $group: "d",
        $order: "d",
        $limit: "400",
      }),
      this.nyc.query(NycOpenData.COMPLAINTS_311, { $select: "count(*) as n", $where: `bbl='${bbl}' AND ${HEAT_WHERE}` }, 24 * HOUR),
    ]);
    const days = byDay.map((r) => ({ date: r.d.slice(0, 10), count: num(r.n) }));
    const total = days.reduce((s, d) => s + d.count, 0);
    const streak = longestStreak(days.map((d) => d.date));
    const peer = info?.zip && info.units ? await capped(this.heatPeer(info.zip, info.units, winter, total), PEER_MS) : null;
    return {
      winter,
      label: w.label,
      total,
      days,
      daysWithComplaints: days.length,
      longestStreak: streak.length,
      streakStart: streak.start,
      streakEnd: streak.end,
      lastComplaint: days.at(-1)?.date,
      allTime: num(allTime[0]?.n),
      peer,
    };
  }

  /** Heat complaints per 10 homes, against buildings of a similar size in the same ZIP code, same winter. */
  private async heatPeer(zip: string, units: number, winter: number, total: number): Promise<PeerResult | null> {
    const w = winterRange(winter);
    const [counts, sizes] = await Promise.all([
      this.nyc.query(NycOpenData.COMPLAINTS_311, {
        $select: "bbl, count(*) as n",
        $where: `incident_zip='${zip}' AND ${HEAT_WHERE} AND created_date between '${w.from}' and '${w.to}' AND bbl IS NOT NULL`,
        $group: "bbl",
        $limit: "5000",
      }, 24 * HOUR),
      this.plutoSizes(zip),
    ]);
    return this.peerFrom(counts, sizes, units, total, "heat complaints");
  }

  private plutoSizes(zip: string) {
    return this.nyc.query(NycOpenData.PLUTO, { $select: "bbl, unitsres", $where: `zipcode='${zip}' AND unitsres >= 3`, $limit: "6000" }, 7 * 24 * HOUR);
  }

  private peerFrom(counts: Record<string, string>[], sizes: Record<string, string>[], units: number, value: number, what: string): PeerResult | null {
    const band = sizeBand(units);
    const countBy = new Map(counts.map((c) => [String(Math.round(num(c.bbl))), num(c.n)]));
    const rates: number[] = [];
    for (const s of sizes) {
      const u = num(s.unitsres);
      if (u < 3 || sizeBand(u) !== band) continue;
      const key = String(Math.round(num(s.bbl)));
      rates.push(((countBy.get(key) ?? 0) / u) * 10);
    }
    if (rates.length < 8) return null;
    const rate = (value / units) * 10;
    const pct = percentileRank(rate, rates);
    const peerLabel = `buildings with ${SIZE_BAND_LABEL[band]} in the same ZIP code`;
    const zeroShare = value === 0 ? rates.filter((r) => r === 0).length / rates.length : undefined;
    return { percentile: pct, sentence: peerSentence(pct, what, peerLabel, zeroShare, value), peerLabel, peerCount: rates.length, ratePer10Units: round1(rate), medianPer10Units: round1(median(rates)) };
  }

  async problems(bbl: string, info?: BuildingInfo): Promise<ProblemsRecord> {
    const since = new Date(Date.now() - 3 * 365 * 86_400_000).toISOString().slice(0, 10);
    const [openRows, recentRows, allTime] = await Promise.all([
      this.nyc.query(NycOpenData.VIOLATIONS, { $select: "class, novdescription, inspectiondate, apartment", $where: `bbl='${bbl}' AND violationstatus='Open'`, $order: "inspectiondate DESC", $limit: "2000" }),
      this.nyc.query(NycOpenData.VIOLATIONS, { $select: "class, novdescription, inspectiondate, apartment, violationstatus, currentstatusdate", $where: `bbl='${bbl}' AND inspectiondate >= '${since}'`, $order: "inspectiondate DESC", $limit: "2000" }),
      this.nyc.query(NycOpenData.VIOLATIONS, { $select: "count(*) as n", $where: `bbl='${bbl}'` }, 24 * HOUR),
    ]);
    const tally = (rows: Record<string, string>[]) => {
      const t = { total: rows.length, A: 0, B: 0, C: 0 };
      for (const r of rows) if (r.class === "A" || r.class === "B" || r.class === "C") t[r.class]++;
      return t;
    };
    const catOpen = new Map<ProblemCategory, number>();
    const catRecent = new Map<ProblemCategory, number>();
    for (const r of openRows) catOpen.set(categorize(r.novdescription), (catOpen.get(categorize(r.novdescription)) ?? 0) + 1);
    for (const r of recentRows) catRecent.set(categorize(r.novdescription), (catRecent.get(categorize(r.novdescription)) ?? 0) + 1);
    const categories = (Object.keys(CATEGORY_LABEL) as ProblemCategory[])
      .map((c) => ({ category: c, label: CATEGORY_LABEL[c], open: catOpen.get(c) ?? 0, lastThreeYears: catRecent.get(c) ?? 0 }))
      .filter((c) => c.open + c.lastThreeYears > 0)
      .sort((a, b) => b.open - a.open || b.lastThreeYears - a.lastThreeYears);
    const items: ProblemItem[] = recentRows.slice(0, 120).map((r) => {
      const sev = (["A", "B", "C"].includes(r.class) ? r.class : "A") as Severity;
      const cat = categorize(r.novdescription);
      return {
        date: (r.inspectiondate ?? "").slice(0, 10),
        severity: sev,
        severityLabel: SEVERITY_LABEL[sev],
        category: cat,
        categoryLabel: CATEGORY_LABEL[cat],
        text: plainDescription(r.novdescription),
        open: r.violationstatus === "Open",
        closedOn: r.violationstatus === "Open" ? undefined : (r.currentstatusdate ?? "").slice(0, 10) || undefined,
        raw: (r.novdescription ?? "").replace(/\s+/g, " ").trim().slice(0, 400),
        apartment: r.apartment || undefined,
      };
    });
    const open = tally(openRows);
    let peer: PeerResult | null = null;
    if (info?.zip && info.units) {
      const both = await capped(
        Promise.all([
          this.nyc.query(NycOpenData.VIOLATIONS, { $select: "bbl, count(*) as n", $where: `zip='${info.zip}' AND violationstatus='Open' AND class in ('B','C')`, $group: "bbl", $limit: "5000" }, 24 * HOUR),
          this.plutoSizes(info.zip),
        ]),
        PEER_MS,
      );
      peer = both ? this.peerFrom(both[0], both[1], info.units, open.B + open.C, "open hazardous problems") : null;
    }
    const oldestOpenSerious = openRows.filter((r) => r.class === "C").map((r) => (r.inspectiondate ?? "").slice(0, 10)).filter(Boolean).sort()[0];
    return { open, lastThreeYears: tally(recentRows), allTime: num(allTime[0]?.n), categories, items, oldestOpenSerious, peer };
  }

  async trend(bbl: string): Promise<TrendRecord> {
    const thisYear = new Date().getUTCFullYear();
    const years = Array.from({ length: 6 }, (_, i) => thisYear - 5 + i);
    const [complaints, violations] = await Promise.all([
      this.nyc.query(NycOpenData.COMPLAINTS_311, {
        $select: "date_extract_y(created_date) as y, upper(complaint_type) as t, count(*) as n",
        $where: `bbl='${bbl}' AND created_date >= '${years[0]}-01-01T00:00:00'`,
        $group: "y, t",
        $limit: "1000",
      }, 24 * HOUR),
      this.nyc.query(NycOpenData.VIOLATIONS, {
        $select: "date_extract_y(inspectiondate) as y, count(*) as n",
        $where: `bbl='${bbl}' AND inspectiondate >= '${years[0]}-01-01'`,
        $group: "y",
      }, 24 * HOUR),
    ]);
    const heat = years.map((y) => complaints.filter((c) => num(c.y) === y && /HEAT/.test(c.t)).reduce((s, c) => s + num(c.n), 0));
    const other = years.map((y) => complaints.filter((c) => num(c.y) === y && !/HEAT/.test(c.t)).reduce((s, c) => s + num(c.n), 0));
    const viol = years.map((y) => num(violations.find((v) => num(v.y) === y)?.n));
    return { years, series: [{ name: "Heat complaints", values: heat }, { name: "Other complaints", values: other }, { name: "Violations issued", values: viol }] };
  }
}

function num(s: unknown): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Llc|Inc|Lp|Ny|Nyc|Hdfc)\b/g, (m) => m.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n, s2) => n + s2.toLowerCase())
    .replace(/(^|\s)(\d+) (Street|Avenue|Road|Place|Drive|Terrace|Lane)\b/g, (_, pre, n, kind) => `${pre}${n}${ordinal(Number(n))} ${kind}`);
}

function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return "th";
  return ["th", "st", "nd", "rd"][n % 10] ?? "th";
}
