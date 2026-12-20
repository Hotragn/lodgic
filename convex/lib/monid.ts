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
export type { Mention, NeighbourTalk, Review };

/** What people say about a building outside city records: Reddit threads and Google Maps reviews. */
export class NeighbourTalkSource {
  constructor(private readonly monid: MonidClient) {}

  async lookup(address: string, borough: string): Promise<NeighbourTalk> {
    if (!this.monid.available) return { available: false, reason: "Online reviews and posts aren't switched on in this demo. The city's records work as usual.", mentions: [], reviews: [], receipts: [] };
    const receipts: NeighbourTalk["receipts"] = [];
    const [reddit, google] = await Promise.allSettled([this.reddit(address, borough, receipts), this.google(address, borough, receipts)]);
    return {
      available: true,
      mentions: reddit.status === "fulfilled" ? reddit.value : [],
      reviews: google.status === "fulfilled" ? google.value.reviews : [],
      place: google.status === "fulfilled" ? google.value.place : undefined,
      reason: reddit.status === "rejected" && google.status === "rejected" ? "Monid could not reach these sources just now." : undefined,
      receipts,
    };
  }

  private async reddit(address: string, borough: string, receipts: NeighbourTalk["receipts"]): Promise<Mention[]> {
    const out = await this.monid.run<{ posts?: any[]; data?: any[] }>("scrapecreators", "/reddit/search", { queryParams: { query: `"${address}" ${borough}`, sort: "relevance" } }, 0.004, 0.00188);
    receipts.push({ endpoint: "scrapecreators /reddit/search", priceUsd: 0.00188 });
    const posts = out?.posts ?? out?.data ?? [];
    return posts.slice(0, 6).map((p: any) => ({
      title: String(p.title ?? "").slice(0, 160),
      text: String(p.selftext ?? p.body ?? "").slice(0, 400),
      url: String(p.url ?? (p.permalink ? `https://www.reddit.com${p.permalink}` : "")),
      subreddit: p.subreddit,
      date: p.created_utc ? new Date(p.created_utc * 1000).toISOString().slice(0, 10) : undefined,
    }));
  }

  private async google(address: string, borough: string, receipts: NeighbourTalk["receipts"]): Promise<{ reviews: Review[]; place?: NeighbourTalk["place"] }> {
    const search = await this.monid.run<any>("litescrape", "/google/maps", { queryParams: { q: `${address}, ${borough}, NY` } }, 0.001, 0.00015);
    receipts.push({ endpoint: "litescrape /google/maps", priceUsd: 0.00015 });
    const place = search?.place_results ?? search?.local_results?.[0] ?? search?.results?.[0];
    const placeId = place?.place_id ?? place?.data_id;
    if (!placeId) return { reviews: [] };
    const rev = await this.monid.run<any>("litescrape", "/google/reviews", { queryParams: { place_id: placeId, sort_by: "newestFirst" } }, 0.001, 0.00015);
    receipts.push({ endpoint: "litescrape /google/reviews", priceUsd: 0.00015 });
    const reviews: Review[] = (rev?.reviews ?? []).slice(0, 8).map((r: any) => ({ rating: Number(r.rating) || undefined, text: String(r.snippet ?? r.text ?? "").slice(0, 400), date: r.iso_date?.slice(0, 10) ?? r.date }));
    return { reviews, place: { name: place?.title ?? place?.name, rating: Number(place?.rating) || undefined, count: Number(place?.reviews) || undefined } };
  }
}
