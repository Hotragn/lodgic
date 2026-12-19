// Nightly: re-check every saved building for new heat complaints and problems, and watch the city's
// heat data itself (the complaint type was renamed in Dec 2026; zero rows citywide means a data problem).
import { cronJobs } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { Services } from "./lib/context";
import { sentry } from "./lib/sentry";
import { currentWinter } from "../shared/records";
import { HEAT_WHERE, NycOpenData } from "./lib/sources";
import { fmtDay, plural } from "../shared/format";

export const savedToCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("saved").take(300);
    return rows.map((r) => ({ id: r._id, bbl: r.bbl, lastSummary: r.lastSummary ?? null }));
  },
});

export const recordCheck = internalMutation({
  args: { id: v.id("saved"), summary: v.string(), news: v.optional(v.string()) },
  handler: async (ctx, a) => {
    const row = await ctx.db.get(a.id);
    if (!row) return;
    await ctx.db.patch(a.id, { lastChecked: Date.now(), lastSummary: a.summary, ...(a.news ? { news: a.news } : {}) });
  },
});

export const recheckSaved = internalAction({
  args: {},
  handler: async (ctx) => {
    const t0 = Date.now();
    const checkInId = await sentry.checkIn("lodgic-nightly-recheck", "in_progress");
    const s = new Services(ctx);
    let failures = 0;
    try {
      // City-wide sanity check on heat data during heat season.
      const month = new Date().getUTCMonth() + 1;
      if (month >= 10 || month <= 5) {
        const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 19);
        const rows = await s.nyc.query(NycOpenData.COMPLAINTS_311, { $select: "count(*) as n", $where: `${HEAT_WHERE} AND created_date >= '${since}'` }, 0);
        if (Number(rows[0]?.n ?? 0) === 0) await sentry.message("no heat complaints citywide in 3 days during heat season", "error", { check: "heat-data" }, { since });
      }
      const saved = await ctx.runQuery(internal.crons.savedToCheck, {});
      for (const row of saved) {
        try {
          await checkOne(ctx, s, row);
        } catch (err) {
          failures++;
          await sentry.exception(err, { stage: "recheck" }, { bbl: row.bbl });
        }
      }
      await sentry.checkIn("lodgic-nightly-recheck", failures > 0 && failures === saved.length && saved.length > 0 ? "error" : "ok", checkInId, (Date.now() - t0) / 1000);
    } catch (err) {
      await sentry.exception(err, { stage: "recheck" });
      await sentry.checkIn("lodgic-nightly-recheck", "error", checkInId, (Date.now() - t0) / 1000);
    }
  },
});

type Row = { id: Id<"saved">; bbl: string; lastSummary: string | null };

async function checkOne(ctx: ActionCtx, s: Services, row: Row) {
  const winter = currentWinter();
  const info = await s.records.building(row.bbl);
  const [heat, problems] = await Promise.all([s.records.heat(row.bbl, winter, info), s.records.problems(row.bbl, info)]);
  const now = { heat: heat.total, open: problems.open.total, serious: problems.open.C, hazardous: problems.open.B, months: monthlyHeat(heat.days, winter), peer: heat.peer?.percentile ?? null, neighborhood: info.neighborhood ?? info.borough, at: Date.now() };
  const before = row.lastSummary ? (JSON.parse(row.lastSummary) as typeof now) : null;
  let news: string | undefined;
  if (before) {
    const parts = [];
    if (now.heat > before.heat) parts.push(plural(now.heat - before.heat, "heat complaint"));
    if (now.open > before.open) parts.push(plural(now.open - before.open, "new open problem"));
    if (parts.length) news = `New since you saved: ${parts.join(" and ")} (${fmtDay(new Date().toISOString())})`;
  }
  await ctx.runMutation(internal.crons.recordCheck, { id: row.id, summary: JSON.stringify(now), news });
}

/** First check right after a building is saved, so its board card fills in at once. */
export const checkSaved = internalAction({
  args: { id: v.id("saved"), bbl: v.string() },
  handler: async (ctx, a) => {
    try {
      await checkOne(ctx, new Services(ctx), { id: a.id, bbl: a.bbl, lastSummary: null });
    } catch (err) {
      await sentry.exception(err, { stage: "first-check" }, { bbl: a.bbl });
    }
  },
});

/** Eight numbers, Oct to May: heat complaints per month, for the board's sparkline. */
export function monthlyHeat(days: Array<{ date: string; count: number }>, winter: number): number[] {
  const out = new Array(8).fill(0);
  for (const d of days) {
    const [y, m] = d.date.split("-").map(Number);
    const idx = m >= 10 && y === winter ? m - 10 : m <= 5 && y === winter + 1 ? m + 2 : -1;
    if (idx >= 0) out[idx] += d.count;
  }
  return out;
}

const crons = cronJobs();
crons.cron("re-check saved buildings", "15 9 * * *", internal.crons.recheckSaved, {});
export default crons;
