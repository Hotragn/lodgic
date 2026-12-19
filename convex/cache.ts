import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";

export const get = internalQuery({
  args: { key: v.string(), maxAgeMs: v.number() },
  handler: async (ctx, { key, maxAgeMs }) => {
    const row = await ctx.db.query("cache").withIndex("by_key", (q) => q.eq("key", key)).first();
    return row && Date.now() - row.fetchedAt < maxAgeMs ? row.value : null;
  },
});

export const set = internalMutation({
  args: { key: v.string(), value: v.string(), source: v.string(), costUsd: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("cache").withIndex("by_key", (q) => q.eq("key", args.key)).first();
    if (row) await ctx.db.patch(row._id, { value: args.value, fetchedAt: Date.now(), costUsd: args.costUsd });
    else await ctx.db.insert("cache", { ...args, fetchedAt: Date.now() });
  },
});

export const receipt = internalMutation({
  args: { source: v.string(), endpoint: v.string(), ms: v.number(), ok: v.boolean(), cached: v.boolean(), costUsd: v.optional(v.number()) },
  handler: async (ctx, r) => {
    await ctx.db.insert("receipts", { ...r, at: Date.now() });
  },
});

/** Recent external calls, newest first: the "receipts" drawer in the app. */
export const recentReceipts = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("receipts").withIndex("by_at").order("desc").take(40);
    return rows.map(({ source, endpoint, ms, ok, cached, costUsd, at }) => ({ source, endpoint, ms, ok, cached, costUsd, at }));
  },
});
