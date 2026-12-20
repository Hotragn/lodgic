// Renders one OpenUI Lang program with Lodgic's library. Query() calls go to Convex actions,
// so a filter tap re-runs a query without asking the model anything.
import { useMemo } from "react";
import { useAction, useMutation } from "convex/react";
import { Renderer, type OpenUIError } from "@openuidev/react-lang";
import * as Sentry from "@sentry/react";
import { api } from "../../convex/_generated/api";
import { lodgicLibrary } from "../openui/library";
import { LodgicContext, type LodgicEnv } from "../openui/context";
import { visitorId } from "../lib/visitor";

type Props = {
  program: string;
  streaming: boolean;
  live: boolean;
  slug?: string;
  savedBbls?: ReadonlySet<string>;
  onAsk?: (q: string) => void;
  onSaved?: () => void;
};

// Query results are kept for a few minutes in the page, so a new answer (which remounts the
// Renderer to start from its own filter values) shows the records it already has at once.
const RESULT_MS = 5 * 60_000;
const results = new Map<string, { at: number; value: Promise<unknown> }>();
function remembered(key: string, load: () => Promise<unknown>): Promise<unknown> {
  const hit = results.get(key);
  if (hit && Date.now() - hit.at < RESULT_MS) return hit.value;
  const value = load();
  results.set(key, { at: Date.now(), value });
  value.catch(() => results.delete(key));
  return value;
}

export function useTools(slug?: string, onSaved?: () => void) {
  const building = useAction(api.records.building);
  const heat = useAction(api.records.heat);
  const problems = useAction(api.records.problems);
  const trend = useAction(api.records.trend);
  const questions = useAction(api.records.questions);
  const talk = useAction(api.records.neighbourTalk);
  const save = useMutation(api.boards.save);
  return useMemo(() => {
    const visitor = visitorId();
    const bblOf = (a: Record<string, unknown>) => String(a.bbl ?? "");
    const saveBuilding = async (bbl: string) => {
      if (!slug) throw new Error("Open a board to save buildings.");
      const info = await building({ bbl, visitor });
      await save({ slug, visitor, bbl, address: info.address, zip: info.zip });
      onSaved?.();
      return { saved: true, address: info.address };
    };
    return {
      saveBuilding,
      provider: {
        building: (a: Record<string, unknown>) => remembered(`building:${bblOf(a)}`, () => building({ bbl: bblOf(a), visitor })),
        heat: (a: Record<string, unknown>) => remembered(`heat:${bblOf(a)}:${a.winter}`, () => heat({ bbl: bblOf(a), winter: a.winter as number | string | undefined, visitor })),
        problems: (a: Record<string, unknown>) => remembered(`problems:${bblOf(a)}`, () => problems({ bbl: bblOf(a), visitor })),
        trend: (a: Record<string, unknown>) => remembered(`trend:${bblOf(a)}`, () => trend({ bbl: bblOf(a), visitor })),
        questions: (a: Record<string, unknown>) => remembered(`questions:${bblOf(a)}`, () => questions({ bbl: bblOf(a), visitor })),
        neighbour_talk: (a: Record<string, unknown>) => remembered(`talk:${bblOf(a)}`, () => talk({ bbl: bblOf(a), visitor })),
        save_building: (a: Record<string, unknown>) => saveBuilding(bblOf(a)),
      } as Record<string, (args: Record<string, unknown>) => Promise<unknown>>,
    };
  }, [building, heat, problems, trend, questions, talk, save, slug, onSaved]);
}

export function LiveScreen({ program, streaming, live, slug, savedBbls, onAsk, onSaved }: Props) {
  const tools = useTools(slug, onSaved);
  const env: LodgicEnv = useMemo(
    () => ({
      visitor: visitorId(),
      savedBbls: savedBbls ?? new Set(),
      save: async (bbl: string) => {
        await tools.saveBuilding(bbl);
      },
      ask: (q: string) => onAsk?.(q),
      live,
    }),
    [savedBbls, tools, onAsk, live],
  );
  return (
    <LodgicContext.Provider value={env}>
      <Renderer
        response={program}
        library={lodgicLibrary}
        isStreaming={streaming}
        toolProvider={tools.provider}
        queryLoader={<span className="visually-hidden">Loading records</span>}
        onAction={(e) => {
          if (e.type === "continue_conversation" && live) onAsk?.(e.humanFriendlyMessage);
        }}
        onError={(errors: OpenUIError[]) => {
          const real = errors.filter((x) => (x as { severity?: string }).severity !== "warning");
          if (real.length && !streaming) Sentry.captureMessage("openui render errors", { level: "warning", extra: { errors: real.slice(0, 5) } });
        }}
      />
    </LodgicContext.Provider>
  );
}
