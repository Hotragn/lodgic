// Model access. Models are tried in order; the next takes over when one errors (503 overload, 429 quota)
// or has not produced a token within FIRST_TOKEN_MS. On Dec 18 Gemini returned HTTP 503 on 8 of 13 first
// attempts; on Dec 19 the free-tier daily quota for gemini-3.5-flash-lite ran out, and on Dec 20 both Gemini
// models and Groq's 100 requests a day for gpt-oss-120b ran out. Hence a chain, led by a paid model on
// Nebius Token Factory (OpenAI-compatible), with the free tiers behind it.
import { sentry } from "./sentry";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type Provider = "gemini" | "nebius" | "groq";
export type ModelChoice = { provider: Provider; model: string };

const list = (v: string | undefined, fallback: string) => (v ?? fallback).split(",").map((m) => m.trim()).filter(Boolean);

/** LLM_CHAIN overrides the order: "nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast,gemini:gemini-3.5-flash-lite". */
function chainFromEnv(): ModelChoice[] {
  const override = process.env.LLM_CHAIN;
  if (override) {
    return list(override, "").map((entry) => {
      const i = entry.indexOf(":");
      return { provider: entry.slice(0, i) as Provider, model: entry.slice(i + 1) };
    }).filter((c) => ["gemini", "nebius", "groq"].includes(c.provider) && c.model);
  }
  return [
    // Paid credits on Nebius: no free-tier daily cap. Skipped when NEBIUS_API_KEY is not set.
    ...(process.env.NEBIUS_API_KEY ? list(process.env.NEBIUS_MODELS, "deepseek-ai/DeepSeek-V4.1-Flash-1017-fast").map((model) => ({ provider: "nebius" as const, model })) : []),
    ...list(process.env.GEMINI_MODELS, "gemini-3.5-flash-lite,gemini-3.1-flash-lite").map((model) => ({ provider: "gemini" as const, model })),
    // Groq's free tier allows 100 requests a day per model, so a second model adds a second allowance.
    ...list(process.env.GROQ_MODELS ?? process.env.GROQ_MODEL, "openai/gpt-oss-120b,openai/gpt-oss-20b").map((model) => ({ provider: "groq" as const, model })),
  ];
}
export const CHAIN: ModelChoice[] = chainFromEnv();

/**
 * Small JSON tasks (pulling the address out of a listing) want a model that answers at once and copies text
 * exactly. DeepSeek-V4.1-Flash reasons first on short prompts and rewrites addresses, so these go to a
 * non-reasoning instruct model on Nebius, then the free tiers.
 */
export const JSON_CHAIN: ModelChoice[] = process.env.LLM_CHAIN
  ? CHAIN
  : [
      ...(process.env.NEBIUS_API_KEY ? [{ provider: "nebius" as const, model: process.env.NEBIUS_JSON_MODEL ?? "Qwen/Qwen3-30B-A3B-Instruct-2507" }] : []),
      ...CHAIN.filter((c) => c.provider !== "nebius"),
    ];

const FIRST_TOKEN_MS = 3500;
const TOTAL_MS = 45_000;

export class ModelError extends Error {
  constructor(readonly provider: string, message: string, readonly status?: number, readonly retryAfterMs?: number) {
    super(message);
  }
}

// A model that answered 429 is skipped until its quota window passes (the daily Gemini quota says so in
// the error body), unless every model is cooling down. Per isolate, which is enough to stop wasted calls.
const cooling = new Map<string, number>();
const RETRY_WAIT_MAX_MS = 6000;

async function retryAfter(res: Response): Promise<number | undefined> {
  const header = Number(res.headers.get("retry-after"));
  if (header > 0) return header * 1000;
  const body = await res.text().catch(() => "");
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return m ? Number(m[1]) * 1000 : undefined;
}

async function* sse(res: Response): AsyncGenerator<any> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        yield JSON.parse(data);
      } catch {
        // ignore keep-alive or partial lines
      }
    }
  }
}

export class LlmClient {
  constructor(
    private readonly geminiKey = process.env.GEMINI_API_KEY,
    private readonly groqKey = process.env.GROQ_API_KEY,
    private readonly nebiusKey = process.env.NEBIUS_API_KEY,
  ) {}

  private request(choice: ModelChoice, system: string, messages: ChatMessage[], signal: AbortSignal, json = false): Promise<Response> {
    if (choice.provider === "gemini") {
      if (!this.geminiKey) throw new ModelError("gemini", "GEMINI_API_KEY is not set");
      const body = {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig: { temperature: 0.2, ...(json ? { responseMimeType: "application/json" } : {}) },
      };
      return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${choice.model}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "x-goog-api-key": this.geminiKey, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
    }
    const openAi = choice.provider === "nebius"
      ? { url: "https://api.tokenfactory.nebius.com/v1/chat/completions", key: this.nebiusKey, name: "NEBIUS_API_KEY" }
      : { url: "https://api.groq.com/openai/v1/chat/completions", key: this.groqKey, name: "GROQ_API_KEY" };
    if (!openAi.key) throw new ModelError(choice.provider, `${openAi.name} is not set`);
    const body = {
      model: choice.model,
      stream: true,
      temperature: 0.2,
      // gpt-oss reasons before it answers; keep that short. Other models don't take the field.
      ...(choice.model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}),
      ...(json ? { response_format: { type: "json_object" } } : {}),
      messages: [{ role: "system", content: system }, ...messages],
    };
    return fetch(openAi.url, {
      method: "POST",
      headers: { authorization: `Bearer ${openAi.key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  }

  private async *streamFrom(choice: ModelChoice, system: string, messages: ChatMessage[], signal: AbortSignal, json: boolean): AsyncGenerator<string> {
    const res = await this.request(choice, system, messages, signal, json);
    if (!res.ok) {
      const wait = res.status === 429 ? await retryAfter(res) : undefined;
      if (wait) cooling.set(choice.model, Date.now() + wait);
      throw new ModelError(choice.provider, `${choice.provider} returned HTTP ${res.status}`, res.status, wait);
    }
    for await (const ev of sse(res)) {
      let delta = "";
      if (choice.provider === "gemini") {
        for (const part of ev.candidates?.[0]?.content?.parts ?? []) if (part.text && !part.thought) delta += part.text;
      } else {
        delta = ev.choices?.[0]?.delta?.content ?? "";
      }
      if (delta) yield delta;
    }
  }

  /**
   * Streams text, starting with the primary model and switching to the fallback if the primary fails
   * or is silent past FIRST_TOKEN_MS. Reports which model answered through onModel.
   */
  async *stream(system: string, messages: ChatMessage[], onModel: (c: ModelChoice, fallback: boolean) => void): AsyncGenerator<string> {
    const total = new AbortController();
    const totalTimer = setTimeout(() => total.abort(), TOTAL_MS);
    try {
      for (let round = 0; round < 2; round++) {
        const ready = CHAIN.filter((c) => (cooling.get(c.model) ?? 0) <= Date.now());
        const chain = ready.length ? ready : CHAIN;
        let soonest = Infinity;
        for (const [i, choice] of chain.entries()) {
          const isFallback = choice !== CHAIN[0];
          const isLast = i === chain.length - 1;
          const ctrl = new AbortController();
          const onTotal = () => ctrl.abort();
          total.signal.addEventListener("abort", onTotal);
          let started = false;
          const firstTimer = setTimeout(() => !started && ctrl.abort(), FIRST_TOKEN_MS);
          try {
            const it = this.streamFrom(choice, system, messages, ctrl.signal, false);
            for await (const delta of it) {
              if (!started) {
                started = true;
                clearTimeout(firstTimer);
                onModel(choice, isFallback);
              }
              yield delta;
            }
            if (started) return;
            throw new ModelError(choice.provider, `${choice.provider} returned no text`);
          } catch (err) {
            if (started) throw err; // a failure mid-stream is not retried: the client repairs what arrived
            console.warn(`model ${choice.model} failed before first token: ${String((err as Error)?.message ?? err)}`);
            await sentry.message(`model ${choice.provider} failed before first token`, "warning", { provider: choice.provider, model: choice.model }, { error: String((err as Error)?.message ?? err) });
            if (err instanceof ModelError && err.status === 429) soonest = Math.min(soonest, err.retryAfterMs ?? 3000);
            if (isLast) {
              // Every model is rate-limited. If one frees up within a few seconds, wait once and go again.
              if (round === 0 && soonest <= RETRY_WAIT_MAX_MS) {
                await new Promise((r) => setTimeout(r, soonest + 250));
                break;
              }
              throw err instanceof ModelError ? err : new ModelError(choice.provider, String(err));
            }
          } finally {
            clearTimeout(firstTimer);
            total.signal.removeEventListener("abort", onTotal);
          }
        }
      }
    } finally {
      clearTimeout(totalTimer);
    }
  }

  /** Small JSON task (address extraction). Same fallback order, no streaming to the client. */
  async json<T>(system: string, user: string): Promise<T> {
    let lastErr: unknown;
    const ready = JSON_CHAIN.filter((c) => (cooling.get(c.model) ?? 0) <= Date.now());
    for (const choice of ready.length ? ready : JSON_CHAIN) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      try {
        let text = "";
        for await (const d of this.streamFrom(choice, system, [{ role: "user", content: user }], ctrl.signal, true)) text += d;
        return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")) as T;
      } catch (err) {
        lastErr = err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }
}
