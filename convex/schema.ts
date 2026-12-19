import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // A shared shortlist. Anyone with the link can view and edit; no sign-in.
  boards: defineTable({
    slug: v.string(),
    title: v.string(),
    createdAt: v.number(),
  }).index("by_slug", ["slug"]),

  // A building saved to a board.
  saved: defineTable({
    boardId: v.id("boards"),
    bbl: v.string(),
    bin: v.optional(v.string()),
    address: v.string(),
    zip: v.optional(v.string()),
    savedBy: v.string(),
    savedAt: v.number(),
    lastChecked: v.optional(v.number()),
    lastSummary: v.optional(v.string()),
    news: v.optional(v.string()),
  })
    .index("by_board", ["boardId"])
    .index("by_board_bbl", ["boardId", "bbl"]),

  // Who has a board open right now (heartbeat every 20 s).
  presence: defineTable({
    boardId: v.id("boards"),
    visitor: v.string(),
    seen: v.number(),
  })
    .index("by_board", ["boardId"])
    .index("by_board_visitor", ["boardId", "visitor"]),

  votes: defineTable({
    savedId: v.id("saved"),
    voter: v.string(),
    value: v.union(v.literal(1), v.literal(-1)),
  })
    .index("by_saved", ["savedId"])
    .index("by_saved_voter", ["savedId", "voter"]),

  notes: defineTable({
    savedId: v.id("saved"),
    author: v.string(),
    text: v.string(),
    at: v.number(),
  }).index("by_saved", ["savedId"]),

  // One answer (an OpenUI Lang program) on a board's thread. Everyone on the board sees it live.
  answers: defineTable({
    boardId: v.id("boards"),
    question: v.string(),
    bbls: v.array(v.string()),
    program: v.string(),
    status: v.union(v.literal("streaming"), v.literal("done"), v.literal("failed")),
    kind: v.optional(v.union(v.literal("template"), v.literal("model"))),
    error: v.optional(v.string()),
    model: v.optional(v.string()),
    metrics: v.optional(
      v.object({
        prepMs: v.optional(v.number()),
        firstTokenMs: v.optional(v.number()),
        totalMs: v.optional(v.number()),
        repaired: v.optional(v.boolean()),
        fallback: v.optional(v.boolean()),
        edit: v.optional(v.boolean()),
        cached: v.optional(v.boolean()),
        patchChars: v.optional(v.number()),
        errors: v.optional(v.number()),
      }),
    ),
    author: v.string(),
    at: v.number(),
  }).index("by_board", ["boardId"]),

  // Cached results from NYC Open Data, GeoSearch and Monid, keyed by request.
  cache: defineTable({
    key: v.string(),
    value: v.string(),
    source: v.string(),
    fetchedAt: v.number(),
    costUsd: v.optional(v.number()),
  }).index("by_key", ["key"]),

  // Log of external calls, shown as receipts (endpoint, time, cost).
  receipts: defineTable({
    source: v.string(),
    endpoint: v.string(),
    ms: v.number(),
    ok: v.boolean(),
    costUsd: v.optional(v.number()),
    cached: v.boolean(),
    at: v.number(),
  }).index("by_at", ["at"]),
});
