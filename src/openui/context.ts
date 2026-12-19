import { createContext, useContext } from "react";

/** What generated screens need from the page around them: the board, and who is looking. */
export type LodgicEnv = {
  visitor: string;
  savedBbls: ReadonlySet<string>;
  save: (bbl: string) => Promise<void>;
  ask: (question: string) => void;
  /** Answers rendered from history are static: no follow-up taps re-sent. */
  live: boolean;
};

export const LodgicContext = createContext<LodgicEnv>({
  visitor: "anon",
  savedBbls: new Set(),
  save: async () => {},
  ask: () => {},
  live: false,
});

export const useLodgic = () => useContext(LodgicContext);
