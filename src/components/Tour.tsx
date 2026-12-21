// First-run coach marks on the record screen: three short steps, skippable, never blocking the page.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

const STEPS = [
  { target: "verdict", title: "The short version.", body: "This line sums up the city's records for the building. Every number in it comes from those records." },
  { target: "filters", title: "Tap to change what you see.", body: "Pick a winter or a type of problem. It updates instantly, without asking the AI." },
  { target: "ask", title: "Ask, compare, share.", body: "Ask anything, or type \"compare with\" and another address. Save buildings to a board your roommates can see." },
];

const KEY = "lodgic.onboarded";

export function Tour() {
  const [step, setStep] = useState<number | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      if (localStorage.getItem(KEY)) return;
    } catch {
      return;
    }
    // Wait for the record to render before pointing at it.
    const t = setInterval(() => {
      if (document.querySelector('[data-tour="verdict"]')) {
        clearInterval(t);
        setStep(0);
        // Shown once per browser: a later answer or reload never brings it back over the screen.
        try {
          localStorage.setItem(KEY, "1");
        } catch {
          /* ignore */
        }
      }
    }, 400);
    const giveUp = setTimeout(() => clearInterval(t), 20_000);
    return () => {
      clearInterval(t);
      clearTimeout(giveUp);
    };
  }, []);

  useLayoutEffect(() => {
    if (step === null) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${STEPS[step].target}"]`);
    document.querySelectorAll(".tour-ring").forEach((n) => n.classList.remove("tour-ring"));
    if (!el) {
      setPos(null);
      return;
    }
    el.classList.add("tour-ring");
    if (STEPS[step].target !== "ask") el.scrollIntoView({ block: "center", behavior: "smooth" });
    const place = () => {
      // Above the target when it fits under the top bar, so the card doesn't cover what comes next; else below.
      const r = el.getBoundingClientRect();
      const h = card.current?.offsetHeight ?? 180;
      // Below the target, so it never covers the building's name and address above the verdict.
      const above = STEPS[step].target === "ask" && r.top - 12 - h > 72;
      const top = above ? r.top - 12 - h : Math.min(r.bottom + 12, window.innerHeight - h - 12);
      setPos({ top, left: Math.min(Math.max(12, r.left), window.innerWidth - 296) });
    };
    place();
    const t = setTimeout(place, 450);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true, capture: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, { capture: true });
    };
  }, [step]);

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && end();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  function end() {
    document.querySelectorAll(".tour-ring").forEach((n) => n.classList.remove("tour-ring"));
    setStep(null);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
  }

  if (step === null) return null;
  const s = STEPS[step];
  return (
    <div ref={card} className="tour card" role="dialog" aria-label={`Tour, step ${step + 1} of ${STEPS.length}`} style={pos ? { top: pos.top, left: pos.left } : undefined}>
      <p className="caption">
        {step + 1} of {STEPS.length}
      </p>
      <p className="tour-title">{s.title}</p>
      <p className="body-sm">{s.body}</p>
      <div className="row">
        <button className="btn btn-primary btn-sm" onClick={() => (step + 1 < STEPS.length ? setStep(step + 1) : end())} autoFocus>
          {step + 1 < STEPS.length ? "Next" : "Done"}
        </button>
        <button className="btn btn-quiet btn-sm" onClick={end}>
          Skip
        </button>
      </div>
    </div>
  );
}
