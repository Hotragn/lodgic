// Checking and repairing generated OpenUI Lang programs, shared by the server and the eval.
import { createParser, mergeStatements, type LibraryJSONSchema, type ParseResult } from "@openuidev/lang-core";
import schema from "./generated/schema.json";

const parser = createParser(schema as unknown as LibraryJSONSchema, "Screen");

/** Strips code fences and chatter a model may add around the program. */
export function cleanProgram(text: string): string {
  let s = text.replace(/\r/g, "");
  const fence = /```[a-zA-Z-]*\n([\s\S]*?)(```|$)/.exec(s);
  if (fence) s = fence[1];
  return s
    .split("\n")
    .filter((l) => /^\s*(\$?[A-Za-z_][\w]*\s*=|\s)/.test(l) && !/^\s*\/\//.test(l))
    .join("\n")
    .trim();
}

/** Only complete lines: used while a response is still streaming. */
export function completeLines(text: string): string {
  const i = text.lastIndexOf("\n");
  return i < 0 ? "" : text.slice(0, i);
}

export type Check = {
  ok: boolean;
  statements: number;
  errors: Array<{ code: string; message: string; statementId?: string }>;
  unresolved: string[];
  result: ParseResult;
};

export function checkProgram(program: string): Check {
  const result = parser.parse(program);
  const errors = (result.meta.errors ?? []).map((e: any) => ({ code: String(e.code ?? e.type ?? "error"), message: String(e.message ?? e), statementId: e.statementId }));
  const unresolved = (result.meta.unresolved ?? []) as string[];
  return { ok: Boolean(result.root) && errors.length === 0 && unresolved.length === 0, statements: result.meta.statementCount ?? 0, errors, unresolved, result };
}

/** Merges a patch into the current program by statement name (OpenUI incremental editing). */
export function applyPatch(current: string, patch: string): string {
  if (!current.trim()) return patch;
  if (!patch.trim()) return current;
  return mergeStatements(current, patch, "root");
}

/**
 * Numbers the model typed into user-visible strings (titles, notes, labels, follow-ups).
 * Building ids and the winter year are allowed. Target: zero, because every number on screen
 * should come from a Query result.
 */
export function modelNumbers(program: string, allowed: string[] = []): string[] {
  const allow = new Set(allowed);
  const found: string[] = [];
  for (const line of program.split("\n")) {
    if (/^\s*\$\w+\s*=/.test(line)) continue; // $winter = 2026 and other defaults
    if (/=\s*(Query|Mutation)\(/.test(line)) continue; // tool arguments carry ids
    for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
      for (const n of m[1].matchAll(/\d[\d,.]*%?/g)) if (!allow.has(n[0])) found.push(n[0]);
    }
  }
  return found;
}

/** Ids of buildings the program queries, to catch invented ids. */
export function queriedBbls(program: string): string[] {
  return [...new Set([...program.matchAll(/bbl:\s*"(\d+)"/g)].map((m) => m[1]))];
}

/**
 * While an answer streams, a new root can arrive before the parts it lists. Rendering it then
 * shows an empty screen for a moment, so the stream waits until the root's first part exists.
 */
export function rootReady(program: string): boolean {
  const root = /^root\s*=\s*\w+\((?:"(?:[^"\\]|\\.)*"\s*,\s*)?\[\s*([A-Za-z_]\w*)/m.exec(program);
  if (!root) return true;
  return new RegExp(`^${root[1]}\\s*=`, "m").test(program);
}

/** The statements the screen actually shows: root and everything it refers to. A merged program keeps old, unused ones. */
export function reachable(program: string): string[] {
  const byName = new Map<string, string>();
  for (const m of program.matchAll(/^(\$?\w+)\s*=\s*(.*)$/gm)) byName.set(m[1], m[2]);
  const seen = new Set<string>();
  const todo = ["root"];
  while (todo.length) {
    const name = todo.pop()!;
    if (seen.has(name) || !byName.has(name)) continue;
    seen.add(name);
    const body = byName.get(name)!.replace(/"(?:[^"\\]|\\.)*"/g, "");
    for (const ref of body.match(/\$?[A-Za-z_]\w*/g) ?? []) if (byName.has(ref)) todo.push(ref);
  }
  return [...seen].map((n) => byName.get(n)!);
}

/**
 * Small fixes to a finished screen that the model sometimes gets wrong: a winter picker on a screen
 * that shows no heat (it would control nothing), and a follow-up chip that repeats the question just asked.
 */
export function tidyScreen(program: string, question: string): string {
  let out = program;
  if (!reachable(out).some((st) => /Query\("heat"[^)]*\$winter/.test(st))) {
    const pickers = new Set([...out.matchAll(/^(\w+)\s*=\s*WinterPicker\(/gm)].map((m) => m[1]));
    out = out.replace(/^(root\s*=\s*\w+\((?:"(?:[^"\\]|\\.)*"\s*,\s*)?\[)([^\]]*)(\].*)$/m, (_l, head: string, kids: string, tail: string) => {
      const kept = kids.split(",").map((k) => k.trim()).filter((k) => k && !pickers.has(k));
      return `${head}${kept.join(", ")}${tail}`;
    });
  }
  const asked = question.trim().toLowerCase().replace(/[?.!\s]+$/, "");
  out = out.replace(/^(\w+\s*=\s*FollowUps\(\[)(.*)(\]\))\s*$/m, (line, a: string, items: string, z: string) => {
    const kept = [...items.matchAll(/"(?:[^"\\]|\\.)*"/g)].map((m) => m[0]).filter((q) => q.slice(1, -1).toLowerCase().replace(/[?.!\s]+$/, "") !== asked);
    return kept.length ? `${a}${kept.join(", ")}${z}` : line;
  });
  return out;
}
