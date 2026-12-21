// Turns a pasted listing, a link or a typed address into candidate buildings the user confirms.
import { v } from "convex/values";
import { action } from "./_generated/server";
import { Services } from "./lib/context";
import { LlmClient } from "./lib/llm";
import { limiter } from "./limits";
import { sentry } from "./lib/sentry";
import { extractVerbatimAddress, looksLikeAddress, matchesHouseNumber, outsideNyc } from "../shared/address";

const EXTRACT_SYSTEM = `You read New York City apartment listings. Return JSON only:
{"address": string|null, "unit": string|null, "borough": string|null, "rent": number|null, "bedrooms": number|null}
Rules: "address" must be copied exactly as it appears in the text (house number and street). If the listing gives only a neighborhood or cross streets, return null for address. Never guess a house number.`;

/** Listing sites often block plain server requests (StreetEasy and Zillow returned 403 in our probe). */
async function directText(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (Lodgic listing reader)" } });
    if (!res.ok) return "";
    const html = await res.text();
    return html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 12000);
  } catch {
    return "";
  } finally {
    clearTimeout(t);
  }
}

/** Firecrawl renders the page like a browser and returns its main text. Optional: needs FIRECRAWL_API_KEY. */
async function firecrawlText(url: string): Promise<string> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return "";
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  let ok = false;
  try {
    const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
    });
    if (!res.ok) throw new Error(`firecrawl returned HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { markdown?: string } };
    ok = true;
    return (body.data?.markdown ?? "").replace(/\s+/g, " ").slice(0, 12000);
  } catch (err) {
    await sentry.exception(err, { source: "firecrawl" });
    return "";
  } finally {
    clearTimeout(t);
    await sentry.span("source.firecrawl", "/v2/scrape", started, Date.now(), ok);
  }
}

async function pageText(url: string): Promise<{ text: string; via: "direct" | "firecrawl" | null }> {
  const direct = await directText(url);
  if (looksLikeAddress(direct)) return { text: direct, via: "direct" };
  const rendered = await firecrawlText(url);
  if (rendered) return { text: rendered, via: "firecrawl" };
  return direct ? { text: direct, via: "direct" } : { text: "", via: null };
}

export const fromText = action({
  args: { text: v.string(), visitor: v.optional(v.string()) },
  handler: async (ctx, { text, visitor }) => {
    await limiter.limit(ctx, "resolve", { key: visitor ?? "anon", throws: true });
    const s = new Services(ctx);
    const input = text.trim().slice(0, 8000);
    let source = input;
    let fetched = false;
    if (/^https?:\/\/\S+$/.test(input)) {
      const page = await pageText(input);
      source = page.text;
      fetched = source.length > 0;
      if (!fetched) return { candidates: [], note: "That site doesn't let us read its pages. Copy the listing text and paste it here instead." };
    }
    let address: string | null = null;
    let unit: string | null = null;
    let extracted: Record<string, unknown> = {};
    // Our sample listings always carry a plain street address; never spend a model call on them.
    if (/^Sample listing\./.test(source)) {
      address = extractVerbatimAddress(source, null);
    } else if (looksLikeAddress(source) && source.length < 120) {
      address = extractVerbatimAddress(source, null) ?? source;
    } else {
      try {
        extracted = await new LlmClient().json<Record<string, unknown>>(EXTRACT_SYSTEM, source);
        // Accept the model's address only when it appears verbatim in the listing.
        // If the model reworded it ("21-52 Crescent Street, Astoria"), fall back to the street address in the text.
        address = extractVerbatimAddress(source, extracted.address) ?? extractVerbatimAddress(source, null);
        unit = typeof extracted.unit === "string" ? extracted.unit : null;
      } catch {
        address = extractVerbatimAddress(source, null);
      }
    }
    if (!address) return { candidates: [], note: "We could not find a street address in that listing. Ask the broker for it, or type it here." };
    if (outsideNyc(source)) return { candidates: [], address, note: "That address is outside New York City. Lodgic covers the five boroughs only." };
    const borough = typeof extracted.borough === "string" ? extracted.borough : "";
    const found = await s.geo.search(borough && !address.toLowerCase().includes(borough.toLowerCase()) ? `${address}, ${borough}` : address, 5);
    const candidates = found.filter((c) => matchesHouseNumber(address!, c.label));
    return {
      candidates,
      address,
      unit,
      listing: { rent: typeof extracted.rent === "number" ? extracted.rent : null, bedrooms: typeof extracted.bedrooms === "number" ? extracted.bedrooms : null },
      note: candidates.length ? undefined : found.length ? "We couldn't find that house number on that street in New York City. Check the number and try again." : "That address did not match a New York City building. Lodgic covers the five boroughs.",
    };
  },
});
