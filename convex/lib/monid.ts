// Monid: one key for thousands of data endpoints (https://monid.ai). Optional: without MONID_API_KEY
// these sources report { available: false } and the app runs on NYC Open Data alone.
import { HttpSource, SourceError, type CacheStore } from "./sources";

type RunResult = { status?: string; runId?: string; id?: string; output?: unknown; cost?: { value?: number }; costUsd?: number; errorCode?: string; providerResponse?: { httpStatus?: number } };

export class MonidClient extends HttpSource {
  protected readonly name = "monid";
  constructor(cache: CacheStore, private readonly key = process.env.MONID_API_KEY) {
    super(cache);
  }

  get available(): boolean {
    return Boolean(this.key);
  }

  /** Runs one catalog endpoint. Results are cached for a day, so a repeat lookup costs nothing. */
  async run<T>(provider: string, endpoint: string, input: Record<string, unknown>, maxCost: number, priceUsd: number): Promise<T> {
    if (!this.key) throw new SourceError("monid", "Monid is not configured");
    const headers = { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" };
    const first = await this.getJson<RunResult>("https://api.monid.ai/v1/run", `${provider}${endpoint}`, {
      maxAgeMs: 24 * 3_600_000,
      timeoutMs: 25_000,
      costUsd: priceUsd,
      init: { method: "POST", headers, body: JSON.stringify({ provider, endpoint, input, maxCost }) },
    });
    let result = first;
    const runId = first.runId ?? first.id;
    for (let i = 0; runId && result.status && !["COMPLETED", "FAILED", "BLOCKED", "TIMED_OUT", "STOPPED"].includes(result.status) && i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await fetch(`https://api.monid.ai/v1/runs/${runId}`, { headers });
      result = (await res.json()) as RunResult;
    }
    if (result.status && result.status !== "COMPLETED") throw new SourceError("monid", `Monid run ${result.status}${result.errorCode ? ` (${result.errorCode})` : ""}`);
    if ((result.providerResponse?.httpStatus ?? 200) >= 400) throw new SourceError("monid", `Provider returned HTTP ${result.providerResponse?.httpStatus}`);
    return result.output as T;
  }
}

import type { Mention, NeighbourTalk, Review } from "../../shared/types";
import { mentionsAddress, shortAddress } from "../../shared/address";
export type { Mention, NeighbourTalk, Review };

/** What people say about a building outside city records: Reddit threads and Google Maps reviews. */
/**
 * Four of the newest reviews, but never only the happy ones: the lowest-rated recent review (3 stars or
 * fewer) is always included, so the cards don't contradict the overall rating.
 */
function balanced(reviews: Review[]): Review[] {
  const low = reviews.filter((r) => (r.rating ?? 5) <= 3).slice(0, 2);
  const rest = reviews.filter((r) => !low.includes(r));
  return [...rest.slice(0, 4 - low.length), ...low].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
}

/** Shortens at a word boundary and marks the cut. */
function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, t.lastIndexOf(" ", max - 1) > max * 0.6 ? t.lastIndexOf(" ", max - 1) : max - 1).replace(/[\s,;:.]+$/, "")}…`;
}

export class NeighbourTalkSource {
  constructor(private readonly monid: MonidClient) {}

  async lookup(address: string, borough: string): Promise<NeighbourTalk> {
    if (!this.monid.available) return { available: false, reason: "Online reviews and posts aren't switched on in this demo. The city's records work as usual.", mentions: [], reviews: [], receipts: [] };
    if (!/^\s*\d/.test(address)) return { available: true, reason: "We need a street address to look this building up online.", mentions: [], reviews: [], receipts: [] };
    const receipts: NeighbourTalk["receipts"] = [];
    const [reddit, google] = await Promise.allSettled([this.reddit(address, receipts), this.google(address, borough, receipts)]);
    return {
      available: true,
      mentions: reddit.status === "fulfilled" ? reddit.value : [],
      reviews: google.status === "fulfilled" ? google.value.reviews : [],
      place: google.status === "fulfilled" ? google.value.place : undefined,
      reason: reddit.status === "rejected" && google.status === "rejected" ? "Monid could not reach these sources just now." : undefined,
      receipts,
    };
  }

  private async reddit(address: string, receipts: NeighbourTalk["receipts"]): Promise<Mention[]> {
    // People write "439 W 48th St", not "439 West 48th Street"; search that form, then keep only posts
    // that name the house number and the street, so unrelated threads never reach the screen.
    const out = await this.monid.run<{ posts?: any[]; data?: any[] }>("scrapecreators", "/reddit/search", { queryParams: { query: `"${shortAddress(address)}"`, sort: "relevance" } }, 0.004, 0.00188);
    receipts.push({ endpoint: "scrapecreators /reddit/search", priceUsd: 0.00188 });
    const posts = out?.posts ?? out?.data ?? [];
    return posts
      .filter((p: any) => mentionsAddress(`${p.title ?? ""} ${p.selftext ?? p.body ?? ""}`, address))
      // Sublet and lease-takeover ads name the address but say nothing about living there.
      .filter((p: any) => !/lease ?takeover|sublet|sublease|for rent|\bad\b|promo|introducing/i.test(`${p.subreddit ?? ""} ${p.title ?? ""}`))
      .slice(0, 6)
      .map((p: any) => ({
        title: String(p.title ?? "").slice(0, 160),
        text: clip(String(p.selftext ?? p.body ?? ""), 320),
        url: String(p.permalink ? `https://www.reddit.com${p.permalink}` : (p.url ?? "")),
        subreddit: p.subreddit,
        date: p.created_utc ? new Date(p.created_utc * 1000).toISOString().slice(0, 10) : undefined,
      }));
  }

  private async google(address: string, borough: string, receipts: NeighbourTalk["receipts"]): Promise<{ reviews: Review[]; place?: NeighbourTalk["place"] }> {
    // "<address> apartments" finds a building's own Google listing when it has one; nearby buildings
    // can come back too, so keep only a result at this house number on this street.
    const search = await this.monid.run<any>("litescrape", "/google/maps", { queryParams: { q: `${address} apartments, ${borough}, NY`, type: "search", gl: "us" } }, 0.001, 0.00015);
    receipts.push({ endpoint: "litescrape /google/maps", priceUsd: 0.00015 });
    const candidates: any[] = [search?.place_results, ...(search?.local_results ?? [])].filter(Boolean);
    const place = candidates.find((c) => mentionsAddress(`${c.address ?? ""} ${c.title ?? ""}`, address));
    const placeId = place?.place_id;
    const count = Number(place?.reviews) || 0;
    const info = { name: place?.title ?? place?.name, rating: Number(place?.rating) || undefined, count: count || undefined };
    // Most buildings are on Google Maps as a plain address with no reviews; don't pay to ask for none.
    if (!placeId || count === 0) return { reviews: [], place: info };
    const rev = await this.monid.run<any>("litescrape", "/google/reviews", { queryParams: { place_id: placeId, sort_by: "newestFirst", num: 20 } }, 0.001, 0.00015);
    receipts.push({ endpoint: "litescrape /google/reviews", priceUsd: 0.00015 });
    const reviews: Review[] = (rev?.reviews ?? [])
      .map((r: any) => ({ rating: Number(r.rating) || undefined, text: clip(String(r.snippet ?? r.extracted_snippet?.original ?? ""), 320), date: r.iso_date?.slice(0, 10) }))
      .filter((r: Review) => r.text.trim().length > 0);
    return { reviews: balanced(reviews), place: info };
  }
}
