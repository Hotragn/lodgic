// Renderers for Lodgic's OpenUI components. Every number on screen comes from a Query result.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useIsQueryLoading, useRendererQuery, useStateField, useTriggerAction, type ComponentRenderer } from "@openuidev/react-lang";
import { AlertTriangle, ArrowUpRight, Building2, Check, ChevronDown, CircleAlert, Copy, Heart, Info, MessageCircle, Star } from "lucide-react";
import type { BuildingInfo, HeatRecord, NeighbourTalk, ProblemItem, ProblemsRecord, TrendRecord } from "../../shared/types";
import type { LandlordQuestion } from "../../shared/questions";
import { currentWinter, lastFullWinter, winterOptions, type ProblemCategory, type Severity } from "../../shared/records";
import { fmtDate, fmtLongDay, fmtRange, isoToday, plural, winterShort } from "../../shared/format";
import { useLodgic } from "./context";
import { verdictFor } from "../../shared/verdict";

type R = ComponentRenderer<any>;

const SRC = {
  c311: { label: "NYC 311 complaints via NYC Open Data", url: "https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2010-to-Present/erm2-nwe9" },
  hpd: { label: "City inspector violations via NYC Open Data", url: "https://data.cityofnewyork.us/Housing-Development/Housing-Maintenance-Code-Violations/wvxf-dwi5" },
  pluto: { label: "Tax lot records (PLUTO) and building registrations via NYC Open Data", url: "https://data.cityofnewyork.us/City-Government/Primary-Land-Use-Tax-Lot-Output-PLUTO-/64uk-42ks" },
};

function Source({ src, note }: { src: { label: string; url: string }; note?: string }) {
  return (
    <p className="source">
      {src.label}
      {note ? ` · ${note}` : ""} ·{" "}
      <a href={src.url} target="_blank" rel="noreferrer">
        View records <ArrowUpRight size={12} aria-hidden />
      </a>
    </p>
  );
}

function Skeleton({ h = 20, w = "100%", label }: { h?: number; w?: number | string; label?: string }) {
  const q = useRendererQuery();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);
  // Only the labelled skeleton of a block speaks for it: errors and slow-server notes appear once.
  if (label && !q.isLoading && q.errors.length) {
    return (
      <p className="error-box" role="alert">
        The city's records didn't load. Their servers may be busy.{" "}
        <button className="link-btn" onClick={q.retry} disabled={q.isRetrying}>
          {q.isRetrying ? "Trying again…" : "Try again"}
        </button>
      </p>
    );
  }
  return (
    <div className="skeleton" style={{ height: h, width: w }} role={label ? "status" : undefined} aria-label={label ?? undefined}>
      {label ? <span className="skeleton-label">{slow ? "Still working. The city's servers are slow right now." : label}</span> : null}
    </div>
  );
}

const ready = {
  building: (b: any): b is BuildingInfo => Boolean(b && typeof b.address === "string"),
  heat: (h: any): h is HeatRecord => Boolean(h && Array.isArray(h.days) && typeof h.total === "number"),
  problems: (p: any): p is ProblemsRecord => Boolean(p && p.open && Array.isArray(p.items)),
  trend: (t: any): t is TrendRecord => Boolean(t && Array.isArray(t.years) && t.years.length),
};

function children(renderNode: (v: unknown) => ReactNode, nodes: unknown): ReactNode[] {
  if (!Array.isArray(nodes)) return nodes ? [renderNode(nodes)] : [];
  return nodes.map((n, i) => (
    <div className="enter" key={(n as any)?.componentId ?? (n as any)?.statementId ?? i}>
      {renderNode(n)}
    </div>
  ));
}

// ---------- Layout ----------

export const ScreenView: R = ({ props, renderNode }) => (
  <article className="screen">
    {props.title ? <h2 className="screen-title">{props.title}</h2> : null}
    <div className="screen-body">{children(renderNode, props.children)}</div>
  </article>
);

export const SectionView: R = ({ props, renderNode }) => (
  <section className="card section">
    {props.title ? <h3 className="section-title">{props.title}</h3> : null}
    <div className="stack">{children(renderNode, props.children)}</div>
  </section>
);

export const ColumnView: R = ({ props, renderNode }) => {
  const kids = Array.isArray(props.children) ? props.children : [];
  return (
    <div className="compare-col" style={{ gridRow: `span ${Math.max(1, kids.length)}` }}>
      {children(renderNode, kids)}
    </div>
  );
};

export const CompareView: R = ({ props, renderNode }) => {
  const cols = Array.isArray(props.columns) ? props.columns.slice(0, 2) : [];
  const [tab, setTab] = useState(0);
  const names = cols.map((c: any, i: number) => {
    const first = Array.isArray(c?.props?.children) ? c.props.children[0] : undefined;
    const addr = first?.props?.building?.address;
    return typeof addr === "string" ? addr : i === 0 ? "First building" : "Second building";
  });
  return (
    <div className="compare" data-tab={tab}>
      {cols.length === 2 ? (
        <div className="segmented compare-tabs" role="tablist" aria-label="Which building">
          {names.map((n: string, i: number) => (
            <button key={i} role="tab" aria-selected={tab === i} className="segment" onClick={() => setTab(i)}>
              {n}
            </button>
          ))}
        </div>
      ) : null}
      <div className="compare-grid">
        {cols.map((c: unknown, i: number) => (
          <div key={i} className="compare-slot" data-index={i}>
            {renderNode(c)}
          </div>
        ))}
        {cols.length === 1 ? (
          <div className="compare-slot" data-index={1}>
            <Skeleton h={180} label="Getting the second building's record…" />
          </div>
        ) : null}
      </div>
    </div>
  );
};

// ---------- Building ----------

export const BuildingCardView: R = ({ props }) => {
  const b = props.building;
  const env = useLodgic();
  const [busy, setBusy] = useState(false);
  if (!ready.building(b)) {
    return (
      <div className="building-card">
        <Skeleton h={34} w="70%" label="Building size · Owner" />
        <Skeleton h={18} w="45%" />
      </div>
    );
  }
  const saved = env.savedBbls.has(b.bbl);
  const facts = [b.neighborhood ? `${b.neighborhood}, ${b.borough}` : b.borough, b.units ? plural(b.units, "apartment") : null, b.yearBuilt ? `built ${b.yearBuilt}` : null, b.floors ? plural(b.floors, "floor") : null].filter(Boolean);
  return (
    <header className="building-card">
      <div className="building-head">
        <div>
          <h3 className="building-address">{b.address}</h3>
          <p className="building-facts">{facts.join(" · ")}</p>
        </div>
        <button
          className={`btn ${saved ? "btn-saved" : "btn-secondary"}`}
          disabled={busy || !env.live}
          aria-pressed={saved}
          onClick={async () => {
            if (saved) return;
            setBusy(true);
            try {
              await env.save(b.bbl);
            } finally {
              setBusy(false);
            }
          }}
        >
          {saved ? <Check size={18} aria-hidden /> : <Heart size={18} aria-hidden />}
          {saved ? "Saved" : busy ? "Saving…" : "Save"}
        </button>
      </div>
      <p className="owner-line">
        {b.owner ? (
          <>
            Registered owner: {String(b.owner).replace(/\.+$/, "")}.{" "}
          </>
        ) : b.registered ? (
          <>The registration on file doesn't name a corporate owner. </>
        ) : (
          <>The city has no current owner registration for this building. </>
        )}
        <a href={b.whoOwnsWhat} target="_blank" rel="noreferrer">
          See their buildings on JustFix Who Owns What <ArrowUpRight size={12} aria-hidden />
        </a>
      </p>
    </header>
  );
};

export const VerdictView: R = ({ props }) => {
  const { building: b, heat, problems } = props;
  if (!ready.building(b) || !ready.heat(heat) || !ready.problems(problems)) {
    return <Skeleton h={60} label="Writing the summary…" />;
  }
  const v = verdictFor(b, heat, problems);
  return (
    <p className="verdict" data-severity={v.severity} data-tour="verdict">
      {v.text}
    </p>
  );
};

// ---------- Filters (state only, no model call) ----------

function NoAiCaption() {
  const loading = useIsQueryLoading();
  return <span className="no-ai" aria-live="polite">{loading ? "Updating…" : "Updates instantly, no AI needed"}</span>;
}

export const WinterPickerView: R = ({ props }) => {
  const field = useStateField<number | undefined>(props.name ?? "winter", props.winter);
  const options = winterOptions(new Date(), 5);
  const value = Number(field.value) || lastFullWinter();
  return (
    <div className="filter-bar" data-tour="filters">
      <label className="chip chip-select">
        <span className="visually-hidden">Winter</span>
        <select value={value} onChange={(e) => field.setValue(Number(e.target.value))}>
          {options.map((w) => (
            <option key={w} value={w}>
              Winter {winterShort(w)}
              {w === currentWinter() ? " (so far)" : ""}
            </option>
          ))}
        </select>
      </label>
      <NoAiCaption />
    </div>
  );
};

const FILTERS: Array<{ id: "all" | ProblemCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "heat", label: "Heat" },
  { id: "pests", label: "Pests" },
  { id: "mold", label: "Mold" },
  { id: "leaks", label: "Leaks" },
  { id: "lead", label: "Lead" },
  { id: "fire", label: "Fire safety" },
];

export const ProblemFilterView: R = ({ props }) => {
  const field = useStateField<string | undefined>(props.name ?? "category", props.category);
  const value = (field.value as string) || "all";
  return (
    <div className="filter-bar" role="group" aria-label="Show problems about" data-tour="filters">
      <div className="chip-row">
        {FILTERS.map((f) => (
          <button key={f.id} className="chip" aria-pressed={value === f.id} onClick={() => field.setValue(f.id)}>
            {value === f.id ? <Check size={14} aria-hidden /> : null}
            {f.label}
          </button>
        ))}
      </div>
      <NoAiCaption />
    </div>
  );
};

export const OpenOnlyToggleView: R = ({ props }) => {
  const field = useStateField<boolean | undefined>(props.name ?? "openOnly", props.openOnly);
  const on = Boolean(field.value);
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => field.setValue(e.target.checked)} />
      <span className="switch-track" aria-hidden />
      Open only
    </label>
  );
};

// ---------- Heat ----------

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function step(n: number): number {
  return n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4;
}

type Cell = { date: string; count: number; future: boolean; order: number } | null;

function winterMonths(winter: number, counts: Map<string, number>, today: string) {
  const months: Array<{ label: string; cells: Cell[] }> = [];
  let order = 0;
  for (let i = 0; i < 8; i++) {
    const m = (9 + i) % 12; // Oct..May, 0-based
    const y = m >= 9 ? winter : winter + 1;
    const first = new Date(Date.UTC(y, m, 1)).getUTCDay();
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const cells: Cell[] = Array.from({ length: first }, () => null);
    for (let d = 1; d <= days; d++) {
      const date = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ date, count: counts.get(date) ?? 0, future: date > today, order: order++ });
    }
    months.push({ label: MONTH_NAMES[m], cells });
  }
  return { months, total: order };
}

function PeerCard({ heat }: { heat: HeatRecord }) {
  const p = heat.peer;
  const isCurrent = heat.winter === currentWinter();
  const severity = !p || heat.total <= 2 ? "fine" : p.percentile >= 75 ? "serious" : p.percentile >= 50 ? "ask" : "fine";
  return (
    <div className="card peer-card">
      <h3>Compared with similar buildings</h3>
      <p className="stat">{heat.total.toLocaleString("en-US")}</p>
      <p className="caption">heat complaints, {isCurrent ? "this winter so far" : heat.winter === lastFullWinter() ? `last winter (${winterShort(heat.winter)})` : `winter ${winterShort(heat.winter)}`}</p>
      {p ? (
        <>
          <div className="peer-strip" role="img" aria-label={`This building sits at about the ${p.percentile}th percentile; typical is the middle.`}>
            <span className="peer-track" />
            <span className="peer-typical" style={{ left: "50%" }} />
            <span className="peer-dot" data-severity={severity} style={{ left: `${Math.min(98, Math.max(2, p.percentile))}%` }} />
          </div>
          <div className="peer-labels caption">
            <span>fewest</span>
            <span>typical</span>
            <span>most</span>
          </div>
          <p className="body-sm">{p.sentence}</p>
          <p className="caption">
            Per home, against {p.peerCount.toLocaleString("en-US")} buildings, same winter.
          </p>
        </>
      ) : (
        <p className="body-sm">We couldn't compare with nearby buildings just now. The city's servers may be busy, or there are too few buildings of this size nearby.</p>
      )}
      <p className="caption">{plural(heat.allTime, "heat complaint")} on record since 2010.</p>
    </div>
  );
}

export const HeatCalendarView: R = ({ props }) => {
  const heat = props.heat;
  const [picked, setPicked] = useState<string | null>(null);
  const today = isoToday();
  const counts = useMemo(() => new Map<string, number>(ready.heat(heat) ? heat.days.map((d) => [d.date, d.count]) : []), [heat]);
  if (!ready.heat(heat)) {
    return (
      <div className="heat-layout">
        <div className="card">
          <Skeleton h={24} w="50%" label="City complaints" />
          <Skeleton h={150} />
        </div>
        <div className="card">
          <Skeleton h={120} />
        </div>
      </div>
    );
  }
  const isCurrent = heat.winter === currentWinter();
  const title = props.title || (isCurrent ? "This winter so far" : heat.winter === lastFullWinter() ? "Heat last winter" : `Heat in winter ${winterShort(heat.winter)}`);
  const { months, total } = winterMonths(heat.winter, counts, today);
  const stagger = total ? Math.min(6, 900 / total) : 0;
  const pickedCount = picked ? counts.get(picked) ?? 0 : 0;
  const summary = heat.daysWithComplaints
    ? `${plural(heat.daysWithComplaints, "day")} with reports of no heat or hot water.${heat.longestStreak >= 2 ? ` Longest run: ${heat.longestStreak} days in a row, ${fmtRange(heat.streakStart, heat.streakEnd)}.` : ""}`
    : "No reports of missing heat or hot water that winter.";
  return (
    <div className="heat-layout">
      <figure className="card heat-card">
        <h3>{title}</h3>
        <p className="body-sm heat-summary">{summary}</p>
        <div className="heat-months" aria-hidden>
          {months.map((m, mi) => (
            <div className="heat-month" key={m.label}>
              <span className="caption">{m.label}</span>
              <div className="heat-grid">
                {mi === 0
                  ? ["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                      <span key={`h${i}`} className="heat-wd">
                        {d}
                      </span>
                    ))
                  : null}
                {m.cells.map((c, i) =>
                  c ? (
                    <span
                      key={c.date}
                      className="heat-cell"
                      data-step={c.future ? undefined : step(c.count)}
                      data-future={c.future || undefined}
                      data-picked={picked === c.date || undefined}
                      style={{ animationDelay: `${Math.round(c.order * stagger)}ms` }}
                      title={c.future ? undefined : `${fmtLongDay(c.date)} · ${plural(c.count, "report")} of no heat or hot water`}
                      onClick={() => !c.future && setPicked(c.date)}
                    />
                  ) : (
                    <span key={`e${i}`} className="heat-cell heat-blank" />
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
        <ul className="visually-hidden">
          {heat.days.map((d) => (
            <li key={d.date}>
              {fmtLongDay(d.date)}: {plural(d.count, "report")} of no heat or hot water
            </li>
          ))}
        </ul>
        <div className="heat-foot">
          <div className="heat-legend" aria-label="Reports of no heat or hot water per day">
            {["None", "1", "2", "3–4", "5 or more"].map((l, i) => (
              <span key={l} className="legend-item">
                <span className="heat-cell" data-step={i || undefined} />
                {l}
              </span>
            ))}
          </div>
          <p className="caption picked-line" aria-live="polite">
            {picked ? `${fmtLongDay(picked)} · ${plural(pickedCount, "report")} of no heat or hot water` : isCurrent ? "Season in progress. Heat season runs Oct 1 to May 31." : "Tap a day for its count."}
          </p>
        </div>
        <Source src={SRC.c311} />
      </figure>
      <PeerCard heat={heat} />
    </div>
  );
};

// ---------- Problems ----------

const SEV_GROUPS: Array<{ sev: Severity; key: "serious" | "ask" | "fine"; label: string; meaning: string; Icon: typeof AlertTriangle }> = [
  { sev: "C", key: "serious", label: "Serious", meaning: "The city calls these immediately hazardous.", Icon: AlertTriangle },
  { sev: "B", key: "ask", label: "Worth asking about", meaning: "The city calls these hazardous.", Icon: CircleAlert },
  { sev: "A", key: "fine", label: "Minor", meaning: "The city calls these non-hazardous.", Icon: Check },
];

export const SeverityBarsView: R = ({ props }) => {
  const p = props.problems;
  if (!ready.problems(p)) return <Skeleton h={90} label="Violations" />;
  return (
    <div className="card severity-card">
      <h3>Open problems</h3>
      <ul role="list" className="severity-rows">
        {SEV_GROUPS.map((g) => (
          <li key={g.sev}>
            <span className={`pill pill-${g.key}`}>
              <g.Icon size={12} aria-hidden /> {g.label}
            </span>
            <span className="stat-sm">{p.open[g.sev].toLocaleString("en-US")}</span>
            <span className="caption">{g.meaning}</span>
          </li>
        ))}
      </ul>
      {p.peer ? <p className="body-sm">{p.peer.sentence}</p> : null}
      <Source src={SRC.hpd} />
    </div>
  );
};

function ProblemRow({ item }: { item: ProblemItem }) {
  return (
    <li className="problem-row" data-tint={item.open && item.severity === "C" ? "serious" : undefined}>
      <div className="problem-main">
        <span className="body-sm">{item.text}</span>
        <details className="city-wording">
          <summary>City's wording</summary>
          <p className="caption">{item.raw}</p>
        </details>
      </div>
      <div className="problem-meta">
        <time className="caption" dateTime={item.date}>
          Found {fmtDate(item.date)}
          {item.apartment ? ` · Apt ${item.apartment}` : ""}
        </time>
        {item.open ? <span className={`status status-${item.severity}`}>Open</span> : <span className="caption">{item.closedOn ? `Closed on ${fmtDate(item.closedOn)}` : "Closed"}</span>}
      </div>
    </li>
  );
}

function ProblemGroup({ group, items, openCount, defaultOpen }: { group: (typeof SEV_GROUPS)[number]; items: ProblemItem[]; openCount: number; defaultOpen: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(defaultOpen);
  const visible = expanded ? items : items.slice(0, 3);
  return (
    <div className="problem-group" data-severity={group.key}>
      <button className="problem-group-head" aria-expanded={shown} onClick={() => setShown(!shown)}>
        <group.Icon size={16} aria-hidden className={`ico-${group.key}`} />
        <span className="h3">{group.label}</span>
        <span className={`pill pill-${group.key}`}>{openCount} open</span>
        <ChevronDown size={16} aria-hidden className="group-chevron" data-open={shown || undefined} />
        <span className="caption">{group.meaning}</span>
      </button>
      {shown ? (
        items.length ? (
          <>
            <ul role="list" className="problem-rows">
              {visible.map((it, i) => (
                <ProblemRow key={`${it.date}-${i}`} item={it} />
              ))}
            </ul>
            {items.length > 3 ? (
              <button className="btn-quiet btn" onClick={() => setExpanded(!expanded)}>
                {expanded ? "Show less" : `Show ${items.length - 3} more`}
              </button>
            ) : null}
          </>
        ) : (
          <p className="caption empty-group">None in this group.</p>
        )
      ) : null}
    </div>
  );
}

export const ProblemListView: R = ({ props }) => {
  const p = props.problems;
  if (!ready.problems(p)) {
    return (
      <div className="card">
        <Skeleton h={24} w="40%" label="Violations" />
        <Skeleton h={36} />
        <Skeleton h={36} />
        <Skeleton h={36} />
      </div>
    );
  }
  const cat = typeof props.category === "string" && props.category !== "all" ? props.category : null;
  const openOnly = props.openOnly === true;
  const items = p.items.filter((it) => (!cat || it.category === cat) && (!openOnly || it.open)).sort((a, b) => Number(b.open) - Number(a.open) || b.date.localeCompare(a.date));
  const limit = typeof props.limit === "number" && props.limit > 0 ? props.limit : Infinity;
  const catLabel = cat ? FILTERS.find((f) => f.id === cat)?.label.toLowerCase() : null;
  return (
    <section className="card problems-card">
      <h3>Problems the city has on file{catLabel ? `: ${catLabel}` : ""}</h3>
      <p className="caption">{openOnly ? "Every problem still open, however old." : "Every problem still open, however old, and everything inspectors found in the last three years."}</p>
      {items.length === 0 ? (
        <p className="body-sm empty-group">{openOnly || cat ? "None match this filter." : "The city has no problems on file for this building in these years."}</p>
      ) : (
        SEV_GROUPS.map((g) => {
          const group = items.filter((it) => it.severity === g.sev).slice(0, limit);
          const openCount = cat ? group.filter((it) => it.open).length : p.open[g.sev];
          return <ProblemGroup key={g.sev} group={g} items={group} openCount={openCount} defaultOpen={g.sev !== "A"} />;
        })
      )}
      <Source src={SRC.hpd} />
    </section>
  );
};

// ---------- Trend: small multiples, one measure per chart, shared years ----------

export const TrendChartView: R = ({ props }) => {
  const t = props.trend;
  const [hover, setHover] = useState<{ s: number; i: number } | null>(null);
  if (!ready.trend(t)) return <Skeleton h={140} label="Six years of records" />;
  const colors = ["var(--heat-3)", "var(--fine-dot)", "var(--ask-dot)"];
  return (
    <section className="card trend-card">
      <h3>Six years of records</h3>
      <p className="caption">Each chart has its own scale. The current year is partial.</p>
      <div className="trend-multiples">
        {t.series.map((s, si) => {
          const max = Math.max(1, ...s.values);
          return (
            <figure key={s.name} className="trend-one">
              <figcaption className="label">{s.name}</figcaption>
              <svg viewBox="0 0 120 60" className="trend-svg" role="img" aria-label={`${s.name} by year: ${t.years.map((y, i) => `${y} ${s.values[i]}`).join(", ")}`}>
                <line x1="0" y1="52" x2="120" y2="52" stroke="var(--line)" strokeWidth="1" />
                {s.values.map((v, i) => {
                  const h = Math.max(v > 0 ? 2 : 1, (v / max) * 44);
                  const x = i * 20 + 3;
                  return (
                    <g key={i} onMouseEnter={() => setHover({ s: si, i })} onMouseLeave={() => setHover(null)}>
                      <rect x={i * 20} y="0" width="20" height="60" fill="transparent" />
                      <rect x={x} y={52 - h} width="14" height={h} rx="2" fill={v > 0 ? colors[si] : "var(--heat-0)"} opacity={hover && hover.s === si && hover.i !== i ? 0.45 : 1} />
                    </g>
                  );
                })}
              </svg>
              <div className="trend-axis caption">
                <span>{t.years[0]}</span>
                <span>{t.years.at(-1)}</span>
              </div>
              <p className="caption trend-read" aria-live="polite">
                {hover && hover.s === si ? `${t.years[hover.i]}: ${s.values[hover.i].toLocaleString("en-US")}` : `${t.years.at(-1)} so far: ${(s.values.at(-1) ?? 0).toLocaleString("en-US")}`}
              </p>
            </figure>
          );
        })}
      </div>
      <Source src={SRC.c311} note="and city inspector violations" />
    </section>
  );
};

// ---------- Landlord checklist ----------

export const LandlordChecklistView: R = ({ props }) => {
  const items: LandlordQuestion[] = Array.isArray(props.questions?.items) ? props.questions.items : [];
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  if (!props.questions || !Array.isArray(props.questions.items)) return <Skeleton h={120} label="Building questions from the records" />;
  const copy = async () => {
    const text = items.map((q, i) => `${i + 1}. ${q.question}\n   Because: ${q.because}`).join("\n");
    await navigator.clipboard?.writeText(`Questions to ask before you sign\n\n${text}\n\nAsk for answers in writing.`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <section className="card checklist-card">
      <div className="row-between">
        <h3>Questions to ask before you sign</h3>
        <button className="btn btn-secondary btn-sm" onClick={copy}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? "Copied" : "Copy all"}
        </button>
      </div>
      <p className="caption">Each question comes from this building's own records.</p>
      <ul role="list" className="checklist">
        {items.map((q) => (
          <li key={q.id}>
            <label className="check-row">
              <input type="checkbox" checked={Boolean(done[q.id])} onChange={(e) => setDone({ ...done, [q.id]: e.target.checked })} />
              <span>
                <span className="body-sm question">{q.question}</span>
                <span className="caption because">
                  Because: {q.because} <em>{q.source}</em>
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="caption">Ask for answers in writing.</p>
    </section>
  );
};

// ---------- Monid: what people say online ----------

export const NeighbourTalkView: R = ({ props }) => {
  const t = props.talk as NeighbourTalk | undefined;
  if (!t || typeof t.available !== "boolean") return <Skeleton h={100} label="Reddit · Google Maps via Monid" />;
  const reviews = t.reviews.slice(0, 4);
  const mentions = t.mentions.slice(0, 5);
  return (
    <section className="card talk-card">
      <h3>What people say online</h3>
      <p className="caption">People's opinions, separate from city records.</p>
      {!t.available ? (
        <p className="body-sm muted-box">
          <Info size={16} aria-hidden /> {t.reason ?? "This layer is off right now."}
        </p>
      ) : (
        <>
          {t.place?.rating ? (
            <p className="talk-rating">
              <span className="talk-score">{t.place.rating.toFixed(1)}</span>
              <span className="talk-stars" aria-hidden>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={16} className={n <= Math.round(t.place!.rating!) ? "on" : ""} />
                ))}
              </span>
              <span className="body-sm">
                out of 5 on Google Maps{t.place.count ? `, from ${plural(t.place.count, "review")}` : ""}
              </span>
            </p>
          ) : null}
          {reviews.length + mentions.length === 0 ? <p className="body-sm">{t.reason ?? "We didn't find anything about this building online."}</p> : null}
          <div className={`talk-cols${reviews.length && mentions.length ? " two" : ""}`}>
            {reviews.length ? (
              <div>
                <h4 className="screen-title talk-head">Newest Google reviews</h4>
                <ul role="list" className="talk-reviews">
                  {reviews.map((r, i) => (
                    <li key={`r${i}`} className="talk-review">
                      <span className="talk-meta">
                        {r.rating ? <b>{r.rating}/5</b> : null}
                        {r.date ? <span>{fmtDate(r.date)}</span> : null}
                      </span>
                      <p className="body-sm">{r.text}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {mentions.length ? (
              <div>
                <h4 className="screen-title talk-head">Threads on Reddit</h4>
                <ul role="list" className="talk-threads">
                  {mentions.map((m, i) => (
                    <li key={`m${i}`}>
                      <span className="talk-meta">
                        <MessageCircle size={13} aria-hidden />
                        {m.subreddit ? <span>r/{m.subreddit}</span> : null}
                        {m.date ? <span>{fmtDate(m.date)}</span> : null}
                      </span>
                      <p className="body-sm">
                        {m.url ? (
                          <a href={m.url} target="_blank" rel="noreferrer">
                            {m.title || "Thread"}
                          </a>
                        ) : (
                          m.title
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </>
      )}
      {t.receipts.length ? (
        <p className="source mono">
          Fetched via Monid from {t.receipts.map((r) => `${r.endpoint} ($${r.priceUsd.toFixed(5)})`).join(", ")} · total ${t.receipts.reduce((a, r) => a + r.priceUsd, 0).toFixed(4)}
        </p>
      ) : null}
    </section>
  );
};

// ---------- Small pieces ----------

export const NoteView: R = ({ props }) => (
  <p className="note" data-tone={props.tone ?? "info"}>
    {props.tone === "caution" ? <CircleAlert size={16} aria-hidden /> : props.tone === "good" ? <Check size={16} aria-hidden /> : <Info size={16} aria-hidden />}
    <span>{props.text}</span>
  </p>
);

export const ButtonView: R = ({ props }) => {
  const trigger = useTriggerAction();
  const env = useLodgic();
  return (
    <button className={`btn ${props.variant === "secondary" ? "btn-secondary" : "btn-primary"}`} disabled={!env.live} onClick={() => trigger(props.label, undefined, props.action)}>
      {props.label}
    </button>
  );
};

export const FollowUpsView: R = ({ props }) => {
  const trigger = useTriggerAction();
  const env = useLodgic();
  const items: string[] = Array.isArray(props.items) ? props.items.filter((s: unknown) => typeof s === "string" && s.trim()).slice(0, 4) : [];
  if (!items.length) return null;
  return (
    <nav className="followups" aria-label="Ask next">
      <span className="label">Ask next:</span>
      {items.map((q) => (
        <button key={q} className="chip" disabled={!env.live} onClick={() => trigger(q)}>
          <Building2 size={14} aria-hidden />
          {q}
        </button>
      ))}
    </nav>
  );
};

