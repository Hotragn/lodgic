import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAction, useMutation } from "convex/react";
import Lenis from "lenis";
import { ArrowRight, Building2, Check, Loader2 } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { BuildingInfo, Candidate } from "../../shared/types";
import { recordProgram } from "../../shared/templates";
import { lastFullWinter } from "../../shared/records";
import { fmtDate, plural } from "../../shared/format";
import { SAMPLES, isSample } from "../lib/samples";
import { lastBoard, rememberBoard, visitorId } from "../lib/visitor";
import { Footer, TopBar } from "../components/TopBar";
import { LiveScreen } from "../components/LiveScreen";

type Found = { candidates: Candidate[]; address?: string | null; note?: string };

const PREVIEW_BBL = "1010580011"; // 439 West 48th Street, the Hell's Kitchen sample

function titleCase(s: string) {
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n, x) => n + x.toLowerCase());
}

function friendlyError(err: unknown): string {
  const m = String((err as Error)?.message ?? err);
  if (/rate/i.test(m)) return "You've asked a lot in a short time. Try again in a minute.";
  return "The city's records didn't load. Their servers may be busy. Try again.";
}

export function Landing() {
  const navigate = useNavigate();
  const fromText = useAction(api.resolve.fromText);
  const buildingInfo = useAction(api.records.building);
  const open = useMutation(api.boards.open);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<null | "finding" | "reading" | "opening">(null);
  const [found, setFound] = useState<Found | null>(null);
  const [pick, setPick] = useState(0);
  const [info, setInfo] = useState<BuildingInfo | null>(null);
  const [showOthers, setShowOthers] = useState(false);
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis();
    let raf = 0;
    const loop = (t: number) => {
      lenis.raf(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, []);

  const chosen = found?.candidates[pick];
  useEffect(() => {
    setInfo(null);
    if (!chosen) return;
    let live = true;
    buildingInfo({ bbl: chosen.bbl, visitor: visitorId(), bin: chosen.bin, label: chosen.label, neighborhood: chosen.neighborhood })
      .then((b) => live && setInfo(b))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [chosen, buildingInfo]);

  async function find(input: string) {
    const t = input.trim();
    if (!t) return;
    setError(null);
    setFound(null);
    setPick(0);
    setShowOthers(false);
    setBusy(/^https?:\/\//.test(t) ? "reading" : "finding");
    try {
      const r = await fromText({ text: t, visitor: visitorId() });
      setFound(r as Found);
      if (!r.candidates.length) setShowOthers(true);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    if (!chosen) return;
    setBusy("opening");
    try {
      const address = info?.address ?? titleCase(chosen.label.split(",")[0]);
      const { slug } = await open({ slug: lastBoard() ?? undefined, visitor: visitorId(), bbl: chosen.bbl, address });
      rememberBoard(slug);
      navigate(`/b/${slug}`);
    } catch (err) {
      setError(friendlyError(err));
      setBusy(null);
    }
  }

  const facts = info ? [info.units ? plural(info.units, "apartment") : null, info.yearBuilt ? `built ${info.yearBuilt}` : null, info.floors ? plural(info.floors, "floor") : null].filter(Boolean).join(" · ") : "";

  return (
    <>
      <TopBar>
        <a className="btn btn-quiet" href="#how">
          How it works
        </a>
        {lastBoard() ? (
          <a className="btn btn-secondary" href={`/b/${lastBoard()}`}>
            Your board
          </a>
        ) : null}
      </TopBar>
      <main className="landing">
        <div className="hero-wrap">
        <section className="hero column">
          <p className="eyebrow">New York City · live city records</p>
          <h1 className="display">Know a New York building before you sign the lease.</h1>
          <p className="subline">Paste a listing. See the building's heat record, its problems in plain words, and how it compares with similar buildings, all from the city's own records.</p>

          {!found ? (
            <form
              className="paste-box"
              onSubmit={(e) => {
                e.preventDefault();
                find(text);
              }}
            >
              <label htmlFor="paste" className="visually-hidden">
                Listing text, link or address
              </label>
              <textarea
                id="paste"
                ref={boxRef}
                value={text}
                rows={3}
                placeholder="Paste a StreetEasy, Craigslist or Zillow listing, or type an address like 350 W 50th St"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    find(text);
                  }
                }}
              />
              <div className="paste-foot">
                <span className="caption">Works for all five boroughs</span>
                <button className="btn btn-primary" type="submit" disabled={!text.trim() || busy !== null}>
                  {busy ? <Loader2 size={18} className="spin" aria-hidden /> : null}
                  {busy === "reading" ? "Reading the listing…" : busy === "finding" ? "Finding the building…" : "Check this building"}
                  {!busy ? <ArrowRight size={18} aria-hidden /> : null}
                </button>
              </div>
            </form>
          ) : (
            <div className="confirm enter">
              <p className="quote">
                <span className="quote-text">“{text.length > 90 ? `${text.slice(0, 90)}…` : text}”</span>
                {isSample(text) ? <span className="pill pill-fine">Sample listing, written by us for a real building</span> : null}
                <button
                  className="btn btn-quiet"
                  onClick={() => {
                    setFound(null);
                    setTimeout(() => boxRef.current?.focus(), 0);
                  }}
                >
                  Edit
                </button>
              </p>
              <div className="card confirm-card">
                {chosen ? (
                  <>
                    <h2 className="h3 muted">Is this the building?</h2>
                    <p className="confirm-address">{info?.address ?? titleCase(chosen.label.split(",")[0])}</p>
                    <p className="building-facts">{[chosen.neighborhood, chosen.borough, chosen.zip].filter(Boolean).join(", ").replace(/, (\d{5})$/, " $1")}</p>
                    <p className="caption">{info ? facts || " " : "Building size…"}</p>
                    {found.address ? (
                      <p className="caption">
                        Found in your listing: <mark>“{found.address}”</mark>
                      </p>
                    ) : null}
                    <div className="row">
                      <button className="btn btn-primary" onClick={confirm} disabled={busy === "opening"}>
                        {busy === "opening" ? <Loader2 size={18} className="spin" aria-hidden /> : <Check size={18} aria-hidden />}
                        Yes, this building
                      </button>
                      <button className="btn btn-quiet" onClick={() => setShowOthers(!showOthers)} aria-expanded={showOthers}>
                        Pick another
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="body">{found.note ?? "We couldn't find an address in that listing. Listings often leave it out until you ask. Type the address if you have it, or ask the broker for it."}</p>
                )}
                {showOthers ? (
                  <div className="others">
                    {found.candidates.length > 1 ? (
                      <>
                        <p className="h3">Did you mean one of these?</p>
                        <ul role="list" className="radio-list">
                          {found.candidates.slice(0, 4).map((c, i) =>
                            i === pick ? null : (
                              <li key={c.bbl + i}>
                                <button className="radio-row" onClick={() => setPick(i)}>
                                  <Building2 size={16} aria-hidden />
                                  <span>{titleCase(c.label.split(",")[0])}</span>
                                  <span className="caption">{[c.neighborhood, c.borough].filter(Boolean).join(", ")}</span>
                                </button>
                              </li>
                            ),
                          )}
                        </ul>
                      </>
                    ) : null}
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (manual.trim()) {
                          setText(manual);
                          find(manual);
                        }
                      }}
                    >
                      <label className="visually-hidden" htmlFor="manual">
                        Or type the address
                      </label>
                      <input id="manual" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Street address and borough, like 31-10 Steinway St, Queens" />
                      <button className="btn btn-secondary" type="submit" disabled={!manual.trim() || busy !== null}>
                        Use this address
                      </button>
                    </form>
                  </div>
                ) : null}
              </div>
            </div>
          )}
          {error ? (
            <p className="error-box" role="alert">
              {error}
            </p>
          ) : null}

          <div className="samples">
            <span className="caption">No listing handy? Try one:</span>
            <div className="chip-row scroll-x">
              {SAMPLES.map((s) => (
                <button
                  key={s.id}
                  className="chip"
                  disabled={busy !== null}
                  onClick={() => {
                    setText(s.text);
                    find(s.text);
                  }}
                >
                  <Building2 size={14} aria-hidden />
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </section>
        <figure className="hero-shot" aria-label="An example record">
          <img
            src={`${import.meta.env.BASE_URL}example-record.webp`}
            width={1400}
            height={926}
            alt="Lodgic's record for 1226 Lincoln Place, Brooklyn: 17 immediately hazardous problems still open, and 357 heat complaints last winter shown as a calendar of mostly blue days, more than almost all similar buildings nearby."
          />
          <figcaption className="caption">1226 Lincoln Place, Brooklyn, from the city's records on Dec 21, 2026. Tap "2BR in Crown Heights" to open it live.</figcaption>
        </figure>
        </div>

        <section id="how" className="steps column">
          {[
            ["Paste a listing.", "Or type the address. We find the building it's in."],
            ["Check it's the right one.", "One tap to confirm before we show anything."],
            ["Ask, compare, save.", "Every answer gets its own screen. Save buildings to a board your roommates can see."],
          ].map(([t, d], i) => (
            <div className="step" key={t}>
              <span className="step-num">{i + 1}</span>
              <h3>{t}</h3>
              <p className="body-sm">{d}</p>
            </div>
          ))}
        </section>

        <section className="preview column-wide">
          <h2>What you'll see</h2>
          <p className="caption">A real record for 439 West 48th Street, pulled {fmtDate(new Date().toISOString())}.</p>
          <div className="preview-frame" aria-label="Example record screen">
            <LiveScreen program={recordProgram(PREVIEW_BBL, lastFullWinter())} streaming={false} live={false} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
