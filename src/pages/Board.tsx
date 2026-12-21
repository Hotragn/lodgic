import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, ArrowUp, Check, Code2, Link2, MessageSquare, Square, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { peerSentence } from "../../shared/records";
import { rememberBoard, visitorId } from "../lib/visitor";
import { LiveScreen } from "../components/LiveScreen";
import { Footer, TopBar } from "../components/TopBar";
import { Tour } from "../components/Tour";
import { NotFound } from "./NotFound";
import { shareUrl } from "../lib/links";

type Answer = NonNullable<ReturnType<typeof useThread>>[number];
const useThread = (slug: string) => useQuery(api.boards.thread, { slug });

function friendly(err: unknown): string {
  const m = String((err as Error)?.message ?? err);
  if (/RateLimited|rate limit/i.test(m)) return "You've asked a lot in a short time. Try again in a minute.";
  if (/still arriving/.test(m)) return "Another answer is still arriving on this board. One moment.";
  if (/doesn't exist/.test(m)) return "This board doesn't exist or was removed.";
  return "We couldn't send that. Check your connection and try again.";
}

/** The statements this answer added or changed: what the model wrote, in OpenUI Lang. */
function writtenLines(program: string, base: string): string[] {
  const before = new Set(base.split("\n").map((l) => l.trim()).filter(Boolean));
  return program.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() && !before.has(l.trim()));
}

function timing(a: Answer): string | null {
  if (a.kind === "template") return "Built from the city's records. No AI needed for this screen.";
  const m = a.metrics as { firstTokenMs?: number; totalMs?: number; fallback?: boolean; edit?: boolean; cached?: boolean } | undefined;
  if (!m?.totalMs || !a.model) return null;
  if (m.cached) return `Same question as an earlier visitor, so we reused that screen (first written by ${a.model}). Every number is fetched fresh.`;
  const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  return `Screen ${m.edit ? "edited" : "written"} by ${a.model}${m.fallback ? " (backup model)" : ""} · first part in ${s(m.firstTokenMs ?? m.totalMs)} · done in ${s(m.totalMs)}`;
}

export function Board() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const visitor = visitorId();
  const board = useQuery(api.boards.get, { slug });
  const thread = useThread(slug);
  const saved = useQuery(api.boards.saved, { slug, visitor });
  const [now, setNow] = useState(() => Math.floor(Date.now() / 6000) * 6000);
  const here = useQuery(api.boards.presence, { slug, now });
  const heartbeat = useMutation(api.boards.here);
  const leave = useMutation(api.boards.leave);
  const ask = useMutation(api.answers.ask);
  const stop = useMutation(api.answers.stop);
  const rename = useMutation(api.boards.rename);
  const open = useMutation(api.boards.open);

  const [view, setView] = useState<"screen" | "board">("screen");
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (board) rememberBoard(slug);
  }, [board, slug]);

  useEffect(() => {
    const beat = () => {
      heartbeat({ slug, visitor }).catch(() => {});
      setNow(Math.floor(Date.now() / 6000) * 6000);
    };
    beat();
    const t = setInterval(beat, 12_000);
    const bye = () => leave({ slug, visitor }).catch(() => {});
    window.addEventListener("pagehide", bye);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", bye);
      bye();
    };
  }, [heartbeat, leave, slug, visitor]);

  const latest = thread?.at(-1);
  const current = (selected && thread?.find((a) => a.id === selected)) || latest;
  const isLatest = current?.id === latest?.id;
  const [showCode, setShowCode] = useState(false);
  const written = useMemo(() => {
    if (!thread || !current || current.kind === "template") return [];
    const i = thread.findIndex((a) => a.id === current.id);
    const base = thread.slice(0, i).reverse().find((a) => a.status !== "failed")?.program ?? "";
    return writtenLines(current.program, base);
  }, [thread, current]);
  const streaming = latest?.status === "streaming";
  const savedBbls = useMemo(() => new Set((saved ?? []).map((s) => s.bbl)), [saved]);

  // A new answer arriving (from anyone on the board) brings the screen back to the newest one.
  useEffect(() => {
    setSelected(null);
  }, [latest?.id]);

  const send = useCallback(
    async (q: string) => {
      const text = q.trim();
      if (!text || !latest) return;
      setError(null);
      setView("screen");
      setSelected(null);
      try {
        await ask({ slug, visitor, question: text, bbls: latest.bbls });
        setQuestion("");
      } catch (err) {
        setError(friendly(err));
      }
    },
    [ask, latest, slug, visitor],
  );

  const onSaved = useCallback(() => {
    setToast("Saved to your board. Anyone with the link can see it.");
    setTimeout(() => setToast(null), 4000);
  }, []);

  const copyLink = async () => {
    await navigator.clipboard?.writeText(slug ? shareUrl(window.location.origin, import.meta.env.BASE_URL, slug) : window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (board === null) return <NotFound message="This board doesn't exist or was removed." />;
  if (board === undefined || thread === undefined) {
    return (
      <>
        <TopBar />
        <main className="column">
          <p className="caption loading-line">Opening the board…</p>
        </main>
      </>
    );
  }

  const isCompare = /Compare\(/.test(current?.program ?? "");

  return (
    <>
      <TopBar>
        <span className="presence caption" aria-live="polite">
          <span className="dot" aria-hidden />
          {(here ?? 1) > 1 ? `${here} here now` : "Just you here"}
        </span>
        <button className="btn btn-secondary" onClick={() => setView(view === "board" ? "screen" : "board")} aria-pressed={view === "board"} data-tour="board">
          {view === "board" ? (
            <>
              <span className="when-wide">Back to the screen</span>
              <span className="when-narrow">Back</span>
            </>
          ) : (
            `Board · ${saved?.length ?? 0}`
          )}
        </button>
        <button className="btn btn-quiet" onClick={copyLink} aria-label={copied ? "Link copied" : "Share board"}>
          {copied ? <Check size={18} aria-hidden /> : <Link2 size={18} aria-hidden />}
          <span className="when-wide">{copied ? "Link copied" : "Share board"}</span>
        </button>
      </TopBar>

      {view === "board" ? (
        <BoardView
          slug={slug}
          title={board.title}
          onRename={(t) => rename({ slug, title: t })}
          saved={saved ?? []}
          onOpen={async (bbl, address) => {
            await open({ slug, visitor, bbl, address });
            setView("screen");
          }}
          onCopy={copyLink}
          copied={copied}
        />
      ) : (
        <main className="workspace">
          <div className="workspace-scroll">
          <div className="column-wide">
            <div className="thread-head">
              <button className="btn btn-quiet back" onClick={() => navigate("/")}>
                <ArrowLeft size={18} aria-hidden /> New search
              </button>
              {thread.length > 1 ? (
                <nav className="history scroll-x" aria-label="Earlier answers on this board">
                  {thread.map((a, i) => (
                    <button key={a.id} className="chip history-chip" aria-pressed={a.id === current?.id} onClick={() => setSelected(a.id)} title={a.question}>
                      {i + 1}. {a.question.length > 34 ? `${a.question.slice(0, 34)}…` : a.question}
                    </button>
                  ))}
                </nav>
              ) : null}
            </div>

            {current ? (
              <div className="asked">
                <p className="asked-q">
                  <MessageSquare size={16} aria-hidden /> {current.kind === "template" ? `Record for ${current.question}` : current.question}
                </p>
                <p className="caption">
                  {current.status === "streaming" ? "Writing the screen…" : timing(current)}
                  {!isLatest ? " · An earlier answer. " : ""}
                  {!isLatest ? (
                    <button className="link-btn" onClick={() => setSelected(null)}>
                      Back to the newest
                    </button>
                  ) : null}
                </p>
                {written.length && current.status !== "failed" ? (
                  <div className="lang">
                    <button className="link-btn lang-toggle" aria-expanded={showCode} onClick={() => setShowCode((v) => !v)}>
                      <Code2 size={14} aria-hidden /> {showCode ? "Hide" : "See"} the OpenUI Lang the model wrote ({written.length} {written.length === 1 ? "line" : "lines"})
                    </button>
                    {showCode ? (
                      <pre className="lang-code mono" aria-live="off">
                        {written.join("\n")}
                        {current.status === "streaming" ? <span className="lang-caret" aria-hidden /> : null}
                      </pre>
                    ) : null}
                    {showCode ? <p className="caption">Every number on the screen comes from a Query() to the city's data. The model only picks components and wires them.</p> : null}
                  </div>
                ) : null}
                {current.status === "failed" ? (
                  <p className="error-box" role="alert">
                    {current.error ?? "That answer didn't come out right."}{" "}
                    <button className="link-btn" onClick={() => send(current.question)}>
                      Ask again
                    </button>
                  </p>
                ) : null}
              </div>
            ) : null}

            {current ? (
              <div className={`screen-wrap${current.status === "streaming" ? " is-streaming" : ""}`}>
                <LiveScreen
                  key={current.id}
                  program={current.program}
                  streaming={current.status === "streaming"}
                  live={isLatest && !streaming}
                  slug={slug}
                  savedBbls={savedBbls}
                  onAsk={send}
                  onSaved={onSaved}
                />
              </div>
            ) : null}
          </div>
          </div>

          <form
            className="askbox"
            data-tour="ask"
            onSubmit={(e) => {
              e.preventDefault();
              send(question);
            }}
          >
            {error ? (
              <p className="askbox-error" role="alert">
                {error}
              </p>
            ) : null}
            <label htmlFor="ask" className="visually-hidden">
              Ask about this building
            </label>
            <textarea
              id="ask"
              ref={inputRef}
              rows={1}
              value={question}
              maxLength={300}
              placeholder={isCompare ? "Ask about these two buildings" : window.innerWidth < 560 ? "Ask about this building" : "Ask about this building, or compare it with another"}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send(question);
                }
              }}
            />
            {streaming && latest ? (
              <button type="button" className="send stop" aria-label="Stop" onClick={() => stop({ answerId: latest.id as Id<"answers"> })}>
                <Square size={16} aria-hidden />
              </button>
            ) : (
              <button type="submit" className="send" aria-label="Ask" disabled={!question.trim()}>
                <ArrowUp size={18} aria-hidden />
              </button>
            )}
          </form>
          <Tour />
        </main>
      )}
      {toast ? (
        <div className="toast" role="status">
          {toast}{" "}
          <button className="link-btn" onClick={copyLink}>
            {copied ? "Link copied" : "Copy link"}
          </button>
        </div>
      ) : null}
      {view === "board" ? <Footer /> : null}
    </>
  );
}

type SavedRow = NonNullable<ReturnType<typeof useQuery<typeof api.boards.saved>>>[number];

function BoardView({ slug, title, onRename, saved, onOpen, onCopy, copied }: { slug: string; title: string; onRename: (t: string) => void; saved: SavedRow[]; onOpen: (bbl: string, address: string) => Promise<void>; onCopy: () => void; copied: boolean }) {
  const [name, setName] = useState(title);
  useEffect(() => setName(title), [title]);
  const navigate = useNavigate();
  return (
    <main className="board column-wide">
      <div className="board-head">
        <label className="visually-hidden" htmlFor="board-title">
          Rename board
        </label>
        <input id="board-title" className="board-title" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== title && onRename(name)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        <p className="caption">Anyone with the link can see, vote and add notes. No sign-in.</p>
        <button className="btn btn-secondary board-copy" onClick={onCopy}>
          {copied ? <Check size={18} aria-hidden /> : <Link2 size={18} aria-hidden />}
          {copied ? "Link copied" : "Copy link"}
        </button>
      </div>
      {saved.length === 0 ? (
        <div className="card empty">
          <h2>Nothing saved yet</h2>
          <p>Check a building and tap Save. It shows up here for everyone with this link.</p>
          <button className="btn btn-primary" onClick={() => navigate("/")}>
            Check a building
          </button>
        </div>
      ) : (
        <ul role="list" className="board-grid">
          {saved.map((s) => (
            <BoardCard key={s.id} row={s} slug={slug} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </main>
  );
}

function BoardCard({ row, onOpen }: { row: SavedRow; slug: string; onOpen: (bbl: string, address: string) => Promise<void> }) {
  const visitor = visitorId();
  const vote = useMutation(api.boards.vote);
  const note = useMutation(api.boards.note);
  const remove = useMutation(api.boards.remove);
  const [notesOpen, setNotesOpen] = useState(false);
  const [text, setText] = useState("");
  const [author, setAuthor] = useState(() => localStorage.getItem("lodgic.name") ?? "");
  const [flash, setFlash] = useState(false);
  const sig = `${row.up}/${row.down}/${row.notes.length}/${row.news ?? ""}`;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 1500);
    return () => clearTimeout(t);
  }, [sig]);

  const sum = row.summary as { heat?: number; serious?: number; hazardous?: number; months?: number[]; peer?: number | null; neighborhood?: string } | null;
  const sev = !sum ? null : (sum.serious ?? 0) > 0 ? "serious" : (sum.hazardous ?? 0) > 0 || (sum.peer ?? 0) >= 75 ? "ask" : "fine";
  const sevLabel = sev === "serious" ? `Serious · ${sum?.serious} open` : sev === "ask" ? "Worth asking about" : sev === "fine" ? "Nothing serious open" : null;
  const months = sum?.months ?? [];
  const max = Math.max(1, ...months);

  return (
    <li className={`card board-card${flash ? " flash" : ""}`}>
      <h3>{row.address}</h3>
      <p className="caption">{sum?.neighborhood ?? "\u00a0"}</p>
      {sevLabel ? <span className={`pill pill-${sev}`}>{sevLabel}</span> : <span className="caption">Checking the records…</span>}
      {sum && typeof sum.heat === "number" ? (
        <p className="body-sm">
          This winter so far: {sum.heat === 0 ? "no heat complaints." : `${sum.heat.toLocaleString()} heat complaint${sum.heat === 1 ? "" : "s"}.`}
          {sum.heat > 0 && sum.peer !== null && sum.peer !== undefined ? ` ${peerSentence(sum.peer, "heat complaints", "similar buildings nearby")}` : ""}
        </p>
      ) : null}
      {months.length && months.some((m) => m > 0) ? (
        <figure className="spark-wrap">
          <div className="spark" role="img" aria-label={`Heat complaints by month this winter, October to May: ${months.join(", ")}`}>
            {months.map((m, i) => (
              <span key={i} style={{ height: m ? `${Math.max(3, (m / max) * 32)}px` : "2px" }} data-zero={m === 0 || undefined} />
            ))}
          </div>
          <figcaption className="caption">By month, Oct to May</figcaption>
        </figure>
      ) : null}
      {flash ? <p className="caption">Updated just now</p> : null}
      {row.news ? <p className="news">{row.news}</p> : null}
      <div className="card-actions">
        <button className="vote" aria-pressed={row.mine === 1} aria-label={`Vote for ${row.address}`} onClick={() => vote({ id: row.id, visitor, value: 1 })}>
          <ThumbsUp size={16} aria-hidden /> {row.up}
        </button>
        <button className="vote" aria-pressed={row.mine === -1} aria-label={`Vote against ${row.address}`} onClick={() => vote({ id: row.id, visitor, value: -1 })}>
          <ThumbsDown size={16} aria-hidden /> {row.down}
        </button>
        <button className="vote" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>
          <MessageSquare size={16} aria-hidden /> {row.notes.length} {row.notes.length === 1 ? "note" : "notes"}
        </button>
        <span className="spacer" />
        <button className="btn btn-quiet" onClick={() => onOpen(row.bbl, row.address)}>
          Open record →
        </button>
      </div>
      {notesOpen ? (
        <div className="notes">
          <ul role="list">
            {row.notes.map((n) => (
              <li key={n.id}>
                <span className="label">{n.author}</span> <span className="body-sm">{n.text}</span>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              localStorage.setItem("lodgic.name", author);
              note({ id: row.id, author: author || "Someone", text }).then(() => setText(""));
            }}
          >
            {!localStorage.getItem("lodgic.name") ? <input aria-label="Your name (optional)" placeholder="Your name (optional)" value={author} onChange={(e) => setAuthor(e.target.value)} /> : null}
            <input aria-label="Add a note" placeholder="Add a note…" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn btn-secondary" type="submit" disabled={!text.trim()}>
              Post
            </button>
          </form>
          <button className="btn btn-quiet danger" onClick={() => remove({ id: row.id })}>
            <Trash2 size={16} aria-hidden /> Remove from board
          </button>
        </div>
      ) : null}
    </li>
  );
}
