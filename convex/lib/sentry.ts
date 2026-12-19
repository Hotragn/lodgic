// Minimal Sentry client for Convex's default runtime: sends events, spans-as-transactions
// and cron check-ins through the envelope endpoint with fetch. Does nothing without SENTRY_DSN.

type Level = "error" | "warning" | "info";

type Dsn = { key: string; host: string; projectId: string; protocol: string };

function parseDsn(dsn: string | undefined): Dsn | null {
  if (!dsn) return null;
  const m = dsn.match(/^(https?):\/\/([^@]+)@([^/]+)\/(\d+)$/);
  return m ? { protocol: m[1], key: m[2], host: m[3], projectId: m[4] } : null;
}

function id(len = 32): string {
  const bytes = new Uint8Array(len / 2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export class SentryReporter {
  private readonly dsn: Dsn | null;
  constructor(dsn = process.env.SENTRY_DSN, private readonly environment = process.env.SENTRY_ENVIRONMENT ?? "production") {
    this.dsn = parseDsn(dsn);
  }

  get enabled(): boolean {
    return this.dsn !== null;
  }

  private async send(items: Array<[Record<string, unknown>, unknown]>, eventId?: string): Promise<void> {
    if (!this.dsn) return;
    const { protocol, host, projectId, key } = this.dsn;
    const header = JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn: `${protocol}://${key}@${host}/${projectId}` });
    const body = [header, ...items.flatMap(([h, p]) => [JSON.stringify(h), JSON.stringify(p)])].join("\n");
    try {
      await fetch(`${protocol}://${host}/api/${projectId}/envelope/?sentry_key=${key}&sentry_version=7`, {
        method: "POST",
        headers: { "content-type": "application/x-sentry-envelope" },
        body,
      });
    } catch {
      // Never let monitoring break the request it monitors.
    }
  }

  async message(message: string, level: Level, tags: Record<string, string> = {}, extra: Record<string, unknown> = {}): Promise<void> {
    const eventId = id();
    await this.send(
      [[{ type: "event" }, { event_id: eventId, level, message, platform: "javascript", environment: this.environment, tags: { runtime: "convex", ...tags }, extra, timestamp: Date.now() / 1000 }]],
      eventId,
    );
  }

  async exception(err: unknown, tags: Record<string, string> = {}, extra: Record<string, unknown> = {}): Promise<void> {
    const e = err instanceof Error ? err : new Error(String(err));
    const eventId = id();
    await this.send(
      [[{ type: "event" }, {
        event_id: eventId,
        level: "error",
        platform: "javascript",
        environment: this.environment,
        tags: { runtime: "convex", ...tags },
        extra,
        exception: { values: [{ type: e.name, value: e.message, stacktrace: e.stack ? { frames: e.stack.split("\n").slice(1, 15).reverse().map((l) => ({ function: l.trim() })) } : undefined }] },
        timestamp: Date.now() / 1000,
      }]],
      eventId,
    );
  }

  /** Records one timed operation as a small transaction, so Sentry Performance shows each data source. */
  async span(op: string, description: string, startMs: number, endMs: number, ok: boolean, data: Record<string, unknown> = {}): Promise<void> {
    const traceId = id();
    const spanId = id(16);
    const eventId = id();
    await this.send(
      [[{ type: "transaction" }, {
        event_id: eventId,
        type: "transaction",
        transaction: `${op} ${description}`,
        platform: "javascript",
        environment: this.environment,
        start_timestamp: startMs / 1000,
        timestamp: endMs / 1000,
        contexts: { trace: { trace_id: traceId, span_id: spanId, op, status: ok ? "ok" : "internal_error", data } },
        tags: { runtime: "convex", source: op },
        spans: [],
      }]],
      eventId,
    );
  }

  /** Cron monitor check-in. */
  async checkIn(slug: string, status: "in_progress" | "ok" | "error", checkInId = id(), durationS?: number): Promise<string> {
    await this.send([[{ type: "check_in" }, { check_in_id: checkInId, monitor_slug: slug, status, duration: durationS, environment: this.environment, monitor_config: { schedule: { type: "crontab", value: "15 9 * * *" }, checkin_margin: 30, max_runtime: 20, timezone: "UTC" } }]]);
    return checkInId;
  }
}

export const sentry = new SentryReporter();
