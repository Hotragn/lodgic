// Shared boards: a link that roommates open to see the same screens, saved buildings, votes and notes.
// No sign-in. Each browser keeps an anonymous visitor id.
import { v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { isBbl, lastFullWinter } from "../shared/records";
import { recordProgram } from "../shared/templates";

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function newSlug(): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

async function boardBySlug(ctx: QueryCtx, slug: string) {
  return ctx.db.query("boards").withIndex("by_slug", (q) => q.eq("slug", slug)).first();
}

async function requireBoard(ctx: QueryCtx, slug: string) {
  const b = await boardBySlug(ctx, slug);
  if (!b) throw new Error("This board doesn't exist or was removed.");
  return b;
}

async function createBoard(ctx: MutationCtx): Promise<{ id: Id<"boards">; slug: string }> {
  for (;;) {
    const slug = newSlug();
    if (!(await boardBySlug(ctx, slug))) {
      const id = await ctx.db.insert("boards", { slug, title: "Our apartment hunt", createdAt: Date.now() });
      return { id, slug };
    }
  }
}

/** Confirming a building opens its record on a board (a new one unless the visitor is already on one). */
export const open = mutation({
  args: { slug: v.optional(v.string()), visitor: v.string(), bbl: v.string(), address: v.string() },
  handler: async (ctx, a) => {
    if (!isBbl(a.bbl)) throw new Error("That is not a valid building id.");
    let board = a.slug ? await boardBySlug(ctx, a.slug) : null;
    const { id, slug } = board ? { id: board._id, slug: board.slug } : await createBoard(ctx);
    const answerId = await ctx.db.insert("answers", {
      boardId: id,
      question: clean(a.address, 120),
      bbls: [a.bbl],
      program: recordProgram(a.bbl, lastFullWinter()),
      status: "done",
      kind: "template",
      author: a.visitor,
      at: Date.now(),
    });
    return { slug, answerId };
  },
});

export const get = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const b = await boardBySlug(ctx, slug);
    return b ? { id: b._id, slug: b.slug, title: b.title, createdAt: b.createdAt } : null;
  },
});

export const rename = mutation({
  args: { slug: v.string(), title: v.string() },
  handler: async (ctx, a) => {
    const b = await requireBoard(ctx, a.slug);
    await ctx.db.patch(b._id, { title: clean(a.title, 60) || "Our apartment hunt" });
  },
});

/** The board's answers, oldest first. Each is a full OpenUI Lang program. */
export const thread = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const b = await boardBySlug(ctx, slug);
    if (!b) return [];
    const rows = await ctx.db.query("answers").withIndex("by_board", (q) => q.eq("boardId", b._id)).order("desc").take(30);
    return rows.reverse().map((r) => ({ id: r._id, question: r.question, bbls: r.bbls, program: r.program, status: r.status, kind: r.kind, error: r.error, model: r.model, metrics: r.metrics, at: r.at, author: r.author }));
  },
});

export const saved = query({
  args: { slug: v.string(), visitor: v.optional(v.string()) },
  handler: async (ctx, { slug, visitor }) => {
    const b = await boardBySlug(ctx, slug);
    if (!b) return [];
    const rows = await ctx.db.query("saved").withIndex("by_board", (q) => q.eq("boardId", b._id)).collect();
    const out = await Promise.all(
      rows.map(async (r) => {
        const votes = await ctx.db.query("votes").withIndex("by_saved", (q) => q.eq("savedId", r._id)).collect();
        const notes = await ctx.db.query("notes").withIndex("by_saved", (q) => q.eq("savedId", r._id)).collect();
        return {
          id: r._id,
          bbl: r.bbl,
          address: r.address,
          zip: r.zip,
          savedAt: r.savedAt,
          lastChecked: r.lastChecked,
          summary: r.lastSummary ? (JSON.parse(r.lastSummary) as Record<string, unknown>) : null,
          news: r.news,
          up: votes.filter((x) => x.value === 1).length,
          down: votes.filter((x) => x.value === -1).length,
          mine: votes.find((x) => x.voter === visitor)?.value ?? 0,
          notes: notes.sort((x, y) => x.at - y.at).map((n) => ({ id: n._id, author: n.author, text: n.text, at: n.at })),
        };
      }),
    );
    return out.sort((x, y) => y.up - y.down - (x.up - x.down) || y.savedAt - x.savedAt);
  },
});

export const save = mutation({
  args: { slug: v.string(), visitor: v.string(), bbl: v.string(), address: v.string(), zip: v.optional(v.string()) },
  handler: async (ctx, a) => {
    if (!isBbl(a.bbl)) throw new Error("That is not a valid building id.");
    const b = await requireBoard(ctx, a.slug);
    const existing = await ctx.db.query("saved").withIndex("by_board_bbl", (q) => q.eq("boardId", b._id).eq("bbl", a.bbl)).first();
    if (existing) return existing._id;
    const count = (await ctx.db.query("saved").withIndex("by_board", (q) => q.eq("boardId", b._id)).collect()).length;
    if (count >= 24) throw new Error("A board holds up to 24 buildings.");
    const id = await ctx.db.insert("saved", { boardId: b._id, bbl: a.bbl, address: clean(a.address, 120), zip: a.zip, savedBy: a.visitor, savedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.crons.checkSaved, { id, bbl: a.bbl });
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("saved") },
  handler: async (ctx, { id }) => {
    for (const x of await ctx.db.query("votes").withIndex("by_saved", (q) => q.eq("savedId", id)).collect()) await ctx.db.delete(x._id);
    for (const x of await ctx.db.query("notes").withIndex("by_saved", (q) => q.eq("savedId", id)).collect()) await ctx.db.delete(x._id);
    await ctx.db.delete(id);
  },
});

export const vote = mutation({
  args: { id: v.id("saved"), visitor: v.string(), value: v.union(v.literal(1), v.literal(-1)) },
  handler: async (ctx, a) => {
    const prior = await ctx.db.query("votes").withIndex("by_saved_voter", (q) => q.eq("savedId", a.id).eq("voter", a.visitor)).first();
    if (prior && prior.value === a.value) await ctx.db.delete(prior._id); // tapping again takes the vote back
    else if (prior) await ctx.db.patch(prior._id, { value: a.value });
    else await ctx.db.insert("votes", { savedId: a.id, voter: a.visitor, value: a.value });
  },
});

export const note = mutation({
  args: { id: v.id("saved"), author: v.string(), text: v.string() },
  handler: async (ctx, a) => {
    const text = clean(a.text, 500);
    if (!text) return;
    await ctx.db.insert("notes", { savedId: a.id, author: clean(a.author, 40) || "Someone", text, at: Date.now() });
  },
});

/** Best effort when a page closes, so "2 here now" doesn't count a tab that's gone. */
export const leave = mutation({
  args: { slug: v.string(), visitor: v.string() },
  handler: async (ctx, a) => {
    const b = await boardBySlug(ctx, a.slug);
    if (!b) return;
    const row = await ctx.db.query("presence").withIndex("by_board_visitor", (q) => q.eq("boardId", b._id).eq("visitor", a.visitor)).first();
    if (row) await ctx.db.delete(row._id);
  },
});

/** Heartbeat for "2 here now". */
export const here = mutation({
  args: { slug: v.string(), visitor: v.string() },
  handler: async (ctx, a) => {
    const b = await boardBySlug(ctx, a.slug);
    if (!b) return;
    const row = await ctx.db.query("presence").withIndex("by_board_visitor", (q) => q.eq("boardId", b._id).eq("visitor", a.visitor)).first();
    if (row) await ctx.db.patch(row._id, { seen: Date.now() });
    else await ctx.db.insert("presence", { boardId: b._id, visitor: a.visitor, seen: Date.now() });
  },
});

export const presence = query({
  args: { slug: v.string(), now: v.number() },
  handler: async (ctx, { slug, now }) => {
    const b = await boardBySlug(ctx, slug);
    if (!b) return 0;
    const rows = await ctx.db.query("presence").withIndex("by_board", (q) => q.eq("boardId", b._id)).collect();
    return rows.filter((r) => now - r.seen < 30_000).length;
  },
});
