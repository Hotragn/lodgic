// Lodgic evaluation. Frozen task sets in eval/tasks/, results written to eval/results/.
//
//   npm run eval -- generation   40 follow-up questions on 8 real buildings, plus a plain-chat baseline
//   npm run eval -- resolution   40 addresses and listings -> the right tax lot, through the running Convex app
//
// Generation uses the same prompt, model chain, patch merge and validation code as the app
// (shared/prompt.ts, convex/lib/llm.ts, shared/program.ts). It needs GEMINI_API_KEY and GROQ_API_KEY.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api";
import { LlmClient } from "../convex/lib/llm";
import { BuildingRecords, NycOpenData, type CacheStore } from "../convex/lib/sources";
import { systemPrompt, userMessage, type PromptBuilding } from "../shared/prompt";
import { applyPatch, checkProgram, cleanProgram, completeLines, modelNumbers, queriedBbls, reachable, rootReady, tidyScreen } from "../shared/program";
import { recordProgram } from "../shared/templates";
import { currentWinter, lastFullWinter } from "../shared/records";

const ROOT = join(import.meta.dirname, "..");
const OUT = join(ROOT, "eval", "results");
mkdirSync(OUT, { recursive: true });

const memory = new Map<string, string>();
const cache: CacheStore = { get: async (k) => memory.get(k) ?? null, set: async (k, v) => void memory.set(k, v), receipt: async () => {} };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function load<T>(name: string): { data: T; sha256: string } {
  const raw = readFileSync(join(ROOT, "eval", "tasks", name), "utf8");
  return { data: JSON.parse(raw) as T, sha256: createHash("sha256").update(raw).digest("hex") };
}

function pct(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

const digits = (s: string) => s.match(/\d+/g) ?? [];

// ---------------- generation ----------------

type GenTasks = { buildings: Array<{ bbl: string; address: string }>; questions: Array<{ id: string; text: string; needs: string[]; forbid?: string[]; vars?: Record<string, string | boolean> }> };

const CHAT_SYSTEM = "You are a helpful assistant for people renting apartments in New York City. Answer the renter's question about the building clearly and concisely.";

// The value a $variable has on the finished screen: set by the patch, or kept from the record screen.
function varValue(program: string, name: string): string | null {
  return new RegExp(`^\\$${name}\\s*=\\s*"?([\\w.-]+)"?`, "m").exec(program)?.[1] ?? null;
}

async function generation(file = "generation.json", withChat = true) {
  const { data, sha256 } = load<GenTasks>(file);
  const records = new BuildingRecords(new NycOpenData(cache));
  const llm = new LlmClient();
  const winter = lastFullWinter();
  const rows: any[] = [];

  // EVAL_QUESTIONS=landlord,trend EVAL_BUILDINGS=2 runs a slice for spot checks; it writes generation-slice.json.
  const onlyQ = process.env.EVAL_QUESTIONS?.split(",");
  const nB = Number(process.env.EVAL_BUILDINGS ?? data.buildings.length);
  const slice = Boolean(onlyQ || process.env.EVAL_BUILDINGS);
  for (const [bi, b] of data.buildings.slice(0, nB).entries()) {
    // The same short summary the app gives the model; skipped if the city's API is down.
    let facts: PromptBuilding["facts"];
    try {
      const info = await records.building(b.bbl);
      const heat = await records.heat(b.bbl, winter, info);
      facts = { homes: info.units ?? null, built: info.yearBuilt ?? null, heatComplaintsLastWinter: heat.total, heatPeerPercentile: heat.peer?.percentile ?? null };
    } catch {
      facts = undefined;
    }
    const other = data.buildings[(bi + 1) % data.buildings.length];
    for (const q of data.questions.filter((x) => !onlyQ || onlyQ.includes(x.id))) {
      const text = q.text.replace("{other}", other.address);
      const base = recordProgram(b.bbl, winter);
      const buildings: PromptBuilding[] = [{ bbl: b.bbl, address: b.address, facts }];
      if (q.text.includes("{other}")) buildings.push({ bbl: other.bbl, address: other.address });
      const user = userMessage({ question: text, winter, thisWinter: currentWinter(), buildings, saved: [], program: base, talk: Boolean(process.env.MONID_API_KEY) });
      const row: any = { building: b.bbl, question: q.id, factsGiven: Boolean(facts) };

      // Lodgic: generated screen (edit of the first record screen)
      for (let attempt = 0; attempt < 2; attempt++) {
        const t0 = Date.now();
        let out = "";
        let first: number | null = null;
        let firstChange: number | null = null;
        let model = "";
        let fallback = false;
        try {
          for await (const d of llm.stream(systemPrompt("edit"), [{ role: "user", content: user }], (c, fb) => ((model = c.model), (fallback = fb)))) {
            if (first === null) first = Date.now() - t0;
            out += d;
            if (firstChange === null) {
              const lines = completeLines(out);
              const merged = lines ? applyPatch(base, cleanProgram(lines)) : base;
              if (merged !== base && rootReady(merged)) firstChange = Date.now() - t0;
            }
          }
          const totalMs = Date.now() - t0;
          const program = applyPatch(base, cleanProgram(out));
          const check = checkProgram(program);
          const allowed = [...buildings.flatMap((x) => digits(x.address)), String(winter), String(currentWinter())];
          const typed = modelNumbers(cleanProgram(out), allowed);
          // The app's one repair round (convex/answers.ts): send the problems back, merge the fix.
          let final = program;
          let finalCheck = check;
          let repairMs: number | null = null;
          if (!check.ok) {
            const r0 = Date.now();
            const problems = [...check.errors.map((e) => `${e.code}: ${e.message}`), ...check.unresolved.map((u) => `unresolved reference: ${u}`)].join("\n");
            let fix = "";
            for await (const d of llm.stream(systemPrompt("edit"), [{ role: "user", content: `${user}\n\nYour program:\n${program}\n\nIt has these problems:\n${problems}\n\nWrite only the statements that fix them.` }], () => {})) fix += d;
            const fixed = applyPatch(program, cleanProgram(fix));
            const recheck = checkProgram(fixed);
            if (recheck.ok || recheck.errors.length < check.errors.length) {
              final = fixed;
              finalCheck = recheck;
            }
            repairMs = Date.now() - r0;
          }
          final = tidyScreen(final, text);
          // Only what the screen shows counts: a patch leaves the earlier screen's unused statements in the program.
          const usedFinal = new Set(reachable(final).flatMap((st) => [...st.matchAll(/\b([A-Z][A-Za-z]+)\(/g)].map((m) => m[1])));
          const needsMetFinal = q.needs.every((n) => usedFinal.has(n));
          const forbidden = (q.forbid ?? []).filter((n) => usedFinal.has(n));
          const wantVars = Object.entries(q.vars ?? {}).map(([name, want]) => {
            const expected = want === "default" ? String(winter) : want === "current" ? String(currentWinter()) : String(want);
            const got = varValue(final, name);
            return { name, expected, got, ok: got === expected };
          });
          const inventedFinal = queriedBbls(final).filter((x) => !buildings.some((y) => y.bbl === x));
          delete row.error;
          Object.assign(row, {
            model, fallback, firstTokenMs: first, firstScreenChangeMs: firstChange, totalMs,
            validFirstTry: check.ok, valid: finalCheck.ok, repairMs,
            errors: check.errors.map((e) => e.code), unresolved: check.unresolved,
            needsMet: needsMetFinal, forbidden, vars: wantVars, typedNumbers: typed, inventedIds: inventedFinal, patchChars: cleanProgram(out).length,
            success: finalCheck.ok && needsMetFinal && forbidden.length === 0 && wantVars.every((v) => v.ok) && typed.length === 0 && inventedFinal.length === 0,
            patch: cleanProgram(out),
          });
          break;
        } catch (err) {
          row.error = String((err as Error).message ?? err);
          await sleep(30_000); // usually a rate limit; wait and try once more
        }
      }

      // Plain-chat baseline: same model chain, same facts, answers in text
      if (withChat) try {
        const factLine = facts ? `Facts we have: ${JSON.stringify(facts)}` : "No facts available.";
        const t0 = Date.now();
        let first: number | null = null;
        let answer = "";
        let chatModel = "";
        for await (const d of llm.stream(CHAT_SYSTEM, [{ role: "user", content: `Building: ${buildings.map((x) => x.address).join(" and ")}, New York City.\n${factLine}\nQuestion: ${text}` }], (c) => (chatModel = c.model))) {
          if (first === null) first = Date.now() - t0;
          answer += d;
        }
        // A claim about this building's record: a count next to a record word ("12 heat complaints", "3 open violations").
        const known = new Set(facts ? Object.values(facts).filter((v) => v !== null).map(String) : []);
        const claims = [...answer.matchAll(/\b(\d[\d,]*)\s+(?:[A-Za-z-]+\s+){0,2}(complaints?|violations?|reports?|calls?|days|problems|issues|apartments|units|homes)\b/gi)].map((m) => m[0]);
        const unsupported = claims.filter((c) => !known.has(c.match(/\d[\d,]*/)![0].replace(/,/g, "")));
        row.chat = { model: chatModel, firstTokenMs: first, totalMs: Date.now() - t0, chars: answer.length, recordClaims: claims, unsupportedNumbers: unsupported, answer };
      } catch (err) {
        row.chat = { error: String((err as Error).message ?? err) };
      }
      rows.push(row);
      console.log(`${b.bbl} ${q.id.padEnd(8)} ${row.success ? "ok  " : "MISS"} ${row.model ?? "-"} first ${row.firstTokenMs ?? "-"}ms change ${row.firstScreenChangeMs ?? "-"}ms total ${row.totalMs ?? "-"}ms | chat record claims ${row.chat?.recordClaims?.length ?? "-"}, unsourced ${row.chat?.unsupportedNumbers?.length ?? "-"}`);
      await sleep(Number(process.env.EVAL_PACE_MS ?? 4000));
    }
  }

  const summary = summarize(rows, sha256, new Date().toISOString());
  writeFileSync(join(OUT, process.env.EVAL_OUT ?? (slice ? file.replace(".json", "-slice.json") : file)), JSON.stringify({ summary, rows }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

/** The summary block of a generation results file. Also used by `summarize` to recompute an existing file. */
function summarize(rows: any[], sha256: string, run: string) {
  // A one-statement patch (say `$winter = 2026`) only completes when the stream ends, so the screen
  // changes at the end of the answer. Count that as its first visible change.
  for (const r of rows) {
    if (r.totalMs === undefined || r.firstScreenChangeMs !== null || !r.patch) continue;
    const base = recordProgram(r.building, lastFullWinter());
    if (applyPatch(base, r.patch) !== base) r.firstScreenChangeMs = r.totalMs;
  }
  const ok = rows.filter((r) => r.totalMs !== undefined);
  // A timer that runs across the test machine sleeping reads in minutes or hours. Those rows stay in
  // the file, flagged, and are left out of the timing percentiles only.
  for (const r of ok) if (r.totalMs > 600_000) r.clockJump = true;
  const timed = ok.filter((r) => !r.clockJump);
  const chat = rows.filter((r) => r.chat?.totalMs !== undefined);
  return {
    run,
    tasks: rows.length,
    taskSetSha256: sha256,
    lodgic: {
      answered: ok.length,
      validFirstTry: ok.filter((r) => r.validFirstTry).length,
      validAfterRepair: ok.filter((r) => r.valid).length,
      factsGiven: rows.filter((r) => r.factsGiven).length,
      neededComponentsPresent: ok.filter((r) => r.needsMet).length,
      answersWithModelTypedNumbers: ok.filter((r) => r.typedNumbers.length).length,
      answersWithInventedBuildingIds: ok.filter((r) => r.inventedIds.length).length,
      taskSuccess: ok.filter((r) => r.success).length,
      timedAnswers: timed.length,
      excludedClockJumps: ok.length - timed.length,
      firstTokenMs: { p50: pct(timed.map((r) => r.firstTokenMs), 50), p95: pct(timed.map((r) => r.firstTokenMs), 95) },
      firstScreenChangeMs: { p50: pct(timed.map((r) => r.firstScreenChangeMs).filter((x) => x !== null), 50), p95: pct(timed.map((r) => r.firstScreenChangeMs).filter((x) => x !== null), 95), answersWithoutAVisibleChange: timed.filter((r) => r.firstScreenChangeMs === null).length },
      totalMs: { p50: pct(timed.map((r) => r.totalMs), 50), p95: pct(timed.map((r) => r.totalMs), 95) },
      models: Object.fromEntries([...new Set(ok.map((r) => r.model))].map((m) => [m, ok.filter((r) => r.model === m).length])),
      patchChars: { p50: pct(ok.map((r) => r.patchChars), 50) },
    },
    plainChat: {
      answered: chat.length,
      answersWithRecordClaims: chat.filter((r) => r.chat.recordClaims.length).length,
      answersWithUnsourcedRecordClaims: chat.filter((r) => r.chat.unsupportedNumbers.length).length,
      unsourcedRecordClaimsTotal: chat.reduce((s, r) => s + r.chat.unsupportedNumbers.length, 0),
      firstTokenMs: { p50: pct(chat.map((r) => r.chat.firstTokenMs), 50), p95: pct(chat.map((r) => r.chat.firstTokenMs), 95) },
      totalMs: { p50: pct(chat.map((r) => r.chat.totalMs), 50), p95: pct(chat.map((r) => r.chat.totalMs), 95) },
    },
    misses: rows.filter((r) => !r.success).map((r) => ({ building: r.building, question: r.question, validFirstTry: r.validFirstTry, valid: r.valid, forbidden: r.forbidden, vars: r.vars?.filter((v: { ok: boolean }) => !v.ok), needsMet: r.needsMet, typedNumbers: r.typedNumbers, inventedIds: r.inventedIds, errors: r.errors, unresolved: r.unresolved, error: r.error })),
  };
}

// ---------------- resolution ----------------

type ResTasks = { tasks: Array<{ bbl: string; text: string; kind: string; borough: string }> };

async function resolution() {
  const { data, sha256 } = load<ResTasks>("resolution.json");
  const env = readFileSync(join(ROOT, ".env.local"), "utf8");
  const url = process.env.EVAL_CONVEX_URL ?? /VITE_CONVEX_URL=(\S+)/.exec(env)?.[1] ?? process.env.VITE_CONVEX_URL;
  if (!url) throw new Error("Run `npx convex dev` first, or set VITE_CONVEX_URL.");
  const client = new ConvexHttpClient(url);
  const rows: any[] = [];
  for (const [i, t] of data.tasks.entries()) {
    const t0 = Date.now();
    try {
      const r = await client.action(api.resolve.fromText, { text: t.text, visitor: `eval-${i}` });
      const top = r.candidates[0]?.bbl;
      const inTop3 = r.candidates.slice(0, 3).some((c: { bbl: string }) => c.bbl === t.bbl);
      rows.push({ ...t, ms: Date.now() - t0, top, correct: top === t.bbl, inTop3, found: r.candidates.length > 0, note: r.note });
    } catch (err) {
      rows.push({ ...t, ms: Date.now() - t0, error: String((err as Error).message ?? err).slice(0, 200) });
    }
    const last = rows.at(-1);
    console.log(`${t.kind.padEnd(8)} ${last.correct ? "ok  " : last.inTop3 ? "top3" : "MISS"} ${t.text.slice(0, 60)}`);
  }
  const by = (k: string) => rows.filter((r) => r.kind === k);
  const summary = {
    run: new Date().toISOString(),
    taskSetSha256: sha256,
    tasks: rows.length,
    top1Correct: rows.filter((r) => r.correct).length,
    inTop3: rows.filter((r) => r.inTop3).length,
    typedAddresses: { tasks: by("address").length, top1Correct: by("address").filter((r) => r.correct).length },
    listings: { tasks: by("listing").length, top1Correct: by("listing").filter((r) => r.correct).length },
    ms: { p50: pct(rows.map((r) => r.ms), 50), p95: pct(rows.map((r) => r.ms), 95) },
    misses: rows.filter((r) => !r.correct).map((r) => ({ text: r.text, expected: r.bbl, got: r.top ?? null, inTop3: r.inTop3 ?? false, error: r.error, note: r.note })),
  };
  writeFileSync(join(OUT, process.env.EVAL_OUT ?? "resolution.json"), JSON.stringify({ summary, rows }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

const which = process.argv[2] ?? "generation";
// EVAL_CHAT=0 skips the plain-chat baseline; EVAL_OUT names the results file (default: the task file's name).
const chat = process.env.EVAL_CHAT !== "0";
if (which === "summarize") {
  // npm run eval -- summarize generation-freeform.json: recompute the summary of a results file with the current rules.
  const name = process.argv[3];
  const path = join(OUT, name);
  const d = JSON.parse(readFileSync(path, "utf8"));
  d.summary = summarize(d.rows, d.summary.taskSetSha256, d.summary.run);
  writeFileSync(path, JSON.stringify({ summary: d.summary, rows: d.rows }, null, 2) + "\n");
  console.log(JSON.stringify(d.summary, null, 2));
} else {
  await (which === "resolution" ? resolution() : which === "freeform" ? generation("generation-freeform.json", false) : generation("generation.json", chat));
}
