// Answering a question: the model writes an OpenUI Lang program (or a patch to the current one),
// streamed into the board's answer row so every open phone renders the same screen as it arrives.
import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { limiter } from "./limits";
import { Services } from "./lib/context";
import { LlmClient, type ChatMessage } from "./lib/llm";
import { sentry } from "./lib/sentry";
import { systemPrompt, userMessage, type PromptBuilding } from "../shared/prompt";
import { applyPatch, checkProgram, cleanProgram, completeLines, queriedBbls, rootReady, tidyScreen } from "../shared/program";
import { currentWinter, isBbl, lastFullWinter } from "../shared/records";
import { looksLikeAddress } from "../shared/address";

const PATCH_EVERY_MS = 300;
const PREP_MS = 1500;

export const ask = mutation({
  args: { slug: v.string(), visitor: v.string(), question: v.string(), bbls: v.array(v.string()) },
  handler: async (ctx, a) => {
    const question = a.question.replace(/\s+/g, " ").trim().slice(0, 300);
    if (!question) throw new Error("Ask a question first.");
    const board = await ctx.db.query("boards").withIndex("by_slug", (q) => q.eq("slug", a.slug)).first();
    if (!board) throw new Error("This board doesn't exist or was removed.");
    const busy = await ctx.db.query("answers").withIndex("by_board", (q) => q.eq("boardId", board._id)).order("desc").first();
    if (busy?.status === "streaming" && Date.now() - busy.at < 60_000) throw new Error("Another answer is still arriving on this board. One moment.");
    await limiter.limit(ctx, "answer", { key: a.visitor, throws: true });
    await limiter.limit(ctx, "answerGlobal", { key: "all", throws: true });
    const base = busy && busy.status !== "failed" ? busy.program : "";
    const answerId = await ctx.db.insert("answers", {
      boardId: board._id,
      question,
      bbls: a.bbls.filter(isBbl).slice(0, 2),
      program: base,
      status: "streaming",
      kind: "model",
      author: a.visitor,
      at: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.answers.compose, { answerId, base });
    return answerId;
  },
});

export const context = internalQuery({
  args: { answerId: v.id("answers") },
  handler: async (ctx, { answerId }) => {
    const answer = await ctx.db.get(answerId);
    if (!answer) return null;
    const saved = await ctx.db.query("saved").withIndex("by_board", (q) => q.eq("boardId", answer.boardId)).take(8);
    return { answer, saved: saved.map((s) => ({ bbl: s.bbl, address: s.address })) };
  },
});

export const patch = internalMutation({
  args: {
    answerId: v.id("answers"),
    program: v.optional(v.string()),
    status: v.optional(v.union(v.literal("streaming"), v.literal("done"), v.literal("failed"))),
    bbls: v.optional(v.array(v.string())),
    model: v.optional(v.string()),
    error: v.optional(v.string()),
    metrics: v.optional(v.any()),
  },
  handler: async (ctx, { answerId, ...fields }) => {
    const row = await ctx.db.get(answerId);
    if (!row || row.status !== "streaming") return; // stopped or already finished
    const update: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(fields)) if (val !== undefined) update[k] = val;
    await ctx.db.patch(answerId, update);
  },
});

export const stop = mutation({
  args: { answerId: v.id("answers") },
  handler: async (ctx, { answerId }) => {
    const row = await ctx.db.get(answerId);
    if (row?.status === "streaming") await ctx.db.patch(answerId, { status: "done", error: "Stopped." });
  },
});

/** Pulls an address out of "compare with 410 W 47th St" so the model gets a real building id for it. */
function otherAddress(question: string): string | null {
  const m = /(?:compare(?:\s+it)?\s+(?:with|to|against)|vs\.?|versus|against)\s+(.+)$/i.exec(question);
  const candidate = (m?.[1] ?? question).replace(/[?.!]+$/, "").trim();
  return looksLikeAddress(candidate) ? candidate : null;
}

/** FNV-1a, 52 bits: a short, stable key for the answer cache. */
function hash(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffn;
  }
  return h.toString(36);
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export const compose = internalAction({
  args: { answerId: v.id("answers"), base: v.string() },
  handler: async (ctx, { answerId, base }) => {
    const started = Date.now();
    const loaded = await ctx.runQuery(internal.answers.context, { answerId });
    if (!loaded) return;
    const { answer, saved } = loaded;
    const s = new Services(ctx);
    const winter = lastFullWinter();

    // Buildings in play: the ones on screen, plus one named in the question. Looked up in parallel and
    // capped, so a slow city server delays the answer by at most PREP_MS.
    const other = otherAddress(answer.question);
    const [infos, hits] = await Promise.all([
      Promise.all(answer.bbls.map((bbl) => withTimeout(s.records.building(bbl), PREP_MS))),
      other ? withTimeout(s.geo.search(other, 1), PREP_MS) : Promise.resolve(null),
    ]);
    const buildings: PromptBuilding[] = answer.bbls.map((bbl, i) => ({ bbl, address: infos[i]?.address ?? saved.find((x) => x.bbl === bbl)?.address ?? "the building on screen" }));
    const hit = hits?.[0];
    if (hit && !buildings.some((b) => b.bbl === hit.bbl)) buildings.push({ bbl: hit.bbl, address: hit.label.split(",")[0] });
    // A short summary helps the model choose what to emphasise. Skipped if it is not already cached.
    await Promise.all(
      buildings.map(async (b, i) => {
        const info = infos[i];
        if (!info) return;
        const heat = await withTimeout(s.records.heat(b.bbl, winter, info), 600);
        b.facts = { homes: info.units ?? null, built: info.yearBuilt ?? null, heatComplaintsThisWinter: heat?.total ?? null, heatPeerPercentile: heat?.peer?.percentile ?? null };
      }),
    );
    const prepMs = Date.now() - started;

    const edit = base.trim().length > 0;
    const system = systemPrompt(edit ? "edit" : "fresh");
    const user = userMessage({ question: answer.question, winter, thisWinter: currentWinter(), buildings, saved: saved.filter((x) => !buildings.some((b) => b.bbl === x.bbl)), program: edit ? base : undefined, talk: Boolean(process.env.MONID_API_KEY) });
    const messages: ChatMessage[] = [{ role: "user", content: user }];
    const llm = new LlmClient();

    let text = "";
    let model = "";
    let fallback = false;
    let firstTokenMs: number | undefined;
    let lastPatch = 0;
    let lastProgram = base;
    const render = (raw: string) => {
      const p = cleanProgram(raw);
      return edit ? applyPatch(base, p) : p;
    };

    // Same question, same buildings, same current screen: reuse the earlier answer instead of a model call.
    const cacheKey = `answer:v1:${edit ? "e" : "f"}:${hash(user)}`;
    const cacheHit = await s.cache.get(cacheKey, 7 * 24 * 3_600_000).catch(() => null);
    const cached = cacheHit ? (JSON.parse(cacheHit) as { program: string; model: string }) : null;

    try {
      if (cached) {
        model = cached.model;
        firstTokenMs = Date.now() - started;
      } else for await (const delta of llm.stream(system, messages, (c, fb) => {
        model = c.provider === "nebius" ? `${c.model.split("/").pop()} on Nebius` : c.model;
        fallback = fb;
      })) {
        if (firstTokenMs === undefined) firstTokenMs = Date.now() - started;
        text += delta;
        if (Date.now() - lastPatch > PATCH_EVERY_MS) {
          const lines = completeLines(text);
          if (lines) {
            const program = render(lines);
            if (program !== lastProgram && rootReady(program)) {
              lastProgram = program;
              await ctx.runMutation(internal.answers.patch, { answerId, program });
            }
          }
          lastPatch = Date.now();
        }
      }

      let program = cached ? cached.program : render(text);
      let check = checkProgram(program);
      let repaired = false;
      if (!check.ok) {
        await sentry.message("generated program needs repair", "warning", { model, edit: String(edit) }, { errors: check.errors, unresolved: check.unresolved });
        const problems = [...check.errors.map((e) => `${e.code}: ${e.message}`), ...check.unresolved.map((u) => `unresolved reference: ${u}`)].join("\n");
        let fix = "";
        for await (const d of llm.stream(systemPrompt("edit"), [
          { role: "user", content: `${user}\n\nYour program:\n${program}\n\nIt has these problems:\n${problems}\n\nWrite only the statements that fix them.` },
        ], () => {})) fix += d;
        const fixed = applyPatch(program, cleanProgram(fix));
        const recheck = checkProgram(fixed);
        repaired = true;
        if (recheck.ok || recheck.errors.length < check.errors.length) {
          program = fixed;
          check = recheck;
        }
      }
      program = tidyScreen(program, answer.question);
      const known = new Set([...buildings.map((b) => b.bbl), ...saved.map((x) => x.bbl)]);
      const invented = queriedBbls(program).filter((b) => !known.has(b));
      const totalMs = Date.now() - started;
      const metrics = { prepMs, firstTokenMs, totalMs, repaired, fallback, edit, cached: Boolean(cached), patchChars: cleanProgram(text).length, errors: check.errors.length + check.unresolved.length };
      if (!check.result.root || invented.length) {
        await sentry.message("answer failed validation", "error", { model }, { errors: check.errors, invented });
        await ctx.runMutation(internal.answers.patch, { answerId, program: base, status: "failed", error: "That answer didn't come out right. Ask again.", model, metrics });
      } else {
        await ctx.runMutation(internal.answers.patch, { answerId, program, status: "done", model, bbls: queriedBbls(program).length ? queriedBbls(program).slice(0, 2) : answer.bbls, metrics });
        if (!cached && check.ok) await s.cache.set(cacheKey, JSON.stringify({ program, model }), "answer");
      }
      await sentry.span("answer.compose", answer.question.slice(0, 80), started, Date.now(), check.ok, { model, firstTokenMs, totalMs, repaired, fallback, edit });
    } catch (err) {
      await sentry.exception(err, { stage: "compose", model });
      await ctx.runMutation(internal.answers.patch, {
        answerId,
        program: base,
        status: "failed",
        error: String((err as Error)?.message ?? "").includes("Rate") ? "You've asked a lot in a short time. Try again in a minute." : "We couldn't write that answer just now. The records above are unchanged. Try again.",
        model,
        metrics: { firstTokenMs, totalMs: Date.now() - started, fallback },
      });
    }
  },
});

export type AnswerId = Id<"answers">;
