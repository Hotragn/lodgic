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
import { applyPatch, checkProgram, cleanProgram, completeLines, modelNumbers, queriedBbls } from "../shared/program";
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

type GenTasks = { buildings: Array<{ bbl: string; address: string }>; questions: Array<{ id: string; text: string; needs: string[] }> };

const CHAT_SYSTEM = "You are a helpful assistant for people renting apartments in New York City. Answer the renter's question about the building clearly and concisely.";

async function generation() {
  const { data, sha256 } = load<GenTasks>("generation.json");
  const records = new BuildingRecords(new NycOpenData(cache));
  const llm = new LlmClient();
  const winter = lastFullWinter();
  const rows: any[] = [];

  for (const [bi, b] of data.buildings.entries()) {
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
    for (const q of data.questions) {
      const text = q.text.replace("{other}", other.address);
      const base = recordProgram(b.bbl, winter);
      const buildings: PromptBuilding[] = [{ bbl: b.bbl, address: b.address, facts }];
      if (q.id === "compare") buildings.push({ bbl: other.bbl, address: other.address });
      const user = userMessage({ question: text, winter, thisWinter: currentWinter(), buildings, saved: [], program: base });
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
              if (lines && applyPatch(base, cleanProgram(lines)) !== base) firstChange = Date.now() - t0;
            }
          }
          const totalMs = Date.now() - t0;
          const program = applyPatch(base, cleanProgram(out));
          const check = checkProgram(program);
          const used = new Set([...program.matchAll(/\b([A-Z][A-Za-z]+)\(/g)].map((m) => m[1]));
          const allowed = [...buildings.flatMap((x) => digits(x.address)), String(winter), String(currentWinter())];
          const typed = modelNumbers(cleanProgram(out), allowed);
          const invented = queriedBbls(program).filter((x) => !buildings.some((y) => y.bbl === x));
          const needsMet = q.needs.every((n) => used.has(n));
          Object.assign(row, {
            model, fallback, firstTokenMs: first, firstScreenChangeMs: firstChange, totalMs,
            valid: check.ok, errors: check.errors.map((e) => e.code), unresolved: check.unresolved,
            needsMet, typedNumbers: typed, inventedIds: invented, patchChars: cleanProgram(out).length,
            success: check.ok && needsMet && typed.length === 0 && invented.length === 0,
          });
          break;
        } catch (err) {
          row.error = String((err as Error).message ?? err);
          await sleep(20_000); // a rate limit; wait and try once more
        }
      }

      // Plain-chat baseline: same model chain, same facts, answers in text
      try {
        const factLine = facts ? `Facts we have: ${JSON.stringify(facts)}` : "No facts available.";
        const t0 = Date.now();
        let first: number | null = null;
        let answer = "";
        let chatModel = "";
        for await (const d of llm.stream(CHAT_SYSTEM, [{ role: "user", content: `Building: ${buildings.map((x) => x.address).join(" and ")}, New York City.\n${factLine}\nQuestion: ${text}` }], (c) => (chatModel = c.model))) {
          if (first === null) first = Date.now() - t0;
          answer += d;
        }
        const known = new Set([...(facts ? Object.values(facts).filter((v) => v !== null).map(String) : []), ...buildings.flatMap((x) => digits(x.address)), String(winter), String(winter + 1), String(currentWinter()), String(currentWinter() + 1)]);
        const nums = (answer.match(/\b\d[\d,]*(?:\.\d+)?\b/g) ?? []).map((n) => n.replace(/,/g, "")).filter((n) => !/^(1|2|3|4|5|6|7|8|9|10|311)$/.test(n));
        const unsupported = nums.filter((n) => !known.has(n));
        row.chat = { model: chatModel, firstTokenMs: first, totalMs: Date.now() - t0, chars: answer.length, numbers: nums.length, unsupportedNumbers: unsupported, sample: answer.slice(0, 400) };
      } catch (err) {
        row.chat = { error: String((err as Error).message ?? err) };
      }
      rows.push(row);
      console.log(`${b.bbl} ${q.id.padEnd(8)} ${row.success ? "ok  " : "MISS"} ${row.model ?? "-"} first ${row.firstTokenMs ?? "-"}ms change ${row.firstScreenChangeMs ?? "-"}ms total ${row.totalMs ?? "-"}ms | chat unsupported numbers: ${row.chat?.unsupportedNumbers?.length ?? "-"}`);
      await sleep(1500);
    }
  }

  const ok = rows.filter((r) => r.totalMs !== undefined);
  const chat = rows.filter((r) => r.chat?.totalMs !== undefined);
  const summary = {
    run: new Date().toISOString(),
    tasks: rows.length,
    taskSetSha256: sha256,
    lodgic: {
      answered: ok.length,
      validProgram: ok.filter((r) => r.valid).length,
      neededComponentsPresent: ok.filter((r) => r.needsMet).length,
      answersWithModelTypedNumbers: ok.filter((r) => r.typedNumbers.length).length,
      answersWithInventedBuildingIds: ok.filter((r) => r.inventedIds.length).length,
      taskSuccess: ok.filter((r) => r.success).length,
      firstTokenMs: { p50: pct(ok.map((r) => r.firstTokenMs), 50), p95: pct(ok.map((r) => r.firstTokenMs), 95) },
      firstScreenChangeMs: { p50: pct(ok.map((r) => r.firstScreenChangeMs).filter((x) => x !== null), 50), p95: pct(ok.map((r) => r.firstScreenChangeMs).filter((x) => x !== null), 95) },
      totalMs: { p50: pct(ok.map((r) => r.totalMs), 50), p95: pct(ok.map((r) => r.totalMs), 95) },
      models: Object.fromEntries([...new Set(ok.map((r) => r.model))].map((m) => [m, ok.filter((r) => r.model === m).length])),
      patchChars: { p50: pct(ok.map((r) => r.patchChars), 50) },
    },
    plainChat: {
      answered: chat.length,
      answersWithUnsupportedNumbers: chat.filter((r) => r.chat.unsupportedNumbers.length).length,
      unsupportedNumbersTotal: chat.reduce((s, r) => s + r.chat.unsupportedNumbers.length, 0),
      firstTokenMs: { p50: pct(chat.map((r) => r.chat.firstTokenMs), 50), p95: pct(chat.map((r) => r.chat.firstTokenMs), 95) },
      totalMs: { p50: pct(chat.map((r) => r.chat.totalMs), 50), p95: pct(chat.map((r) => r.chat.totalMs), 95) },
    },
    misses: rows.filter((r) => !r.success).map((r) => ({ building: r.building, question: r.question, valid: r.valid, needsMet: r.needsMet, typedNumbers: r.typedNumbers, inventedIds: r.inventedIds, errors: r.errors, unresolved: r.unresolved, error: r.error })),
  };
  writeFileSync(join(OUT, "generation.json"), JSON.stringify({ summary, rows }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

// ---------------- resolution ----------------

type ResTasks = { tasks: Array<{ bbl: string; text: string; kind: string; borough: string }> };

async function resolution() {
  const { data, sha256 } = load<ResTasks>("resolution.json");
  const env = readFileSync(join(ROOT, ".env.local"), "utf8");
  const url = /VITE_CONVEX_URL=(\S+)/.exec(env)?.[1] ?? process.env.VITE_CONVEX_URL;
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
  writeFileSync(join(OUT, "resolution.json"), JSON.stringify({ summary, rows }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
}

const which = process.argv[2] ?? "generation";
await (which === "resolution" ? resolution() : generation());
