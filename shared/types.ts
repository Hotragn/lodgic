// Shapes of the records each tool returns. Shared by the Convex backend and the browser.
import type { ProblemCategory, Severity } from "./records";

export type Candidate = {
  label: string;
  bbl: string;
  bin?: string;
  borough: string;
  zip?: string;
  neighborhood?: string;
  lat?: number;
  lon?: number;
};

export type BuildingInfo = {
  bbl: string;
  bin?: string;
  address: string;
  borough: string;
  zip?: string;
  neighborhood?: string;
  yearBuilt?: number;
  units?: number;
  floors?: number;
  owner?: string;
  registered: boolean;
  whoOwnsWhat: string;
  lat?: number;
  lon?: number;
};

export type HeatRecord = {
  winter: number;
  label: string;
  total: number;
  days: Array<{ date: string; count: number }>;
  daysWithComplaints: number;
  longestStreak: number;
  streakStart?: string;
  streakEnd?: string;
  lastComplaint?: string;
  allTime: number;
  peer: PeerResult | null;
};

export type PeerResult = {
  percentile: number;
  sentence: string;
  peerLabel: string;
  peerCount: number;
  ratePer10Units: number;
  medianPer10Units: number;
};

export type ProblemItem = {
  date: string;
  severity: Severity;
  severityLabel: string;
  category: ProblemCategory;
  categoryLabel: string;
  text: string;
  open: boolean;
  closedOn?: string;
  raw: string;
  apartment?: string;
};

export type ProblemsRecord = {
  open: { total: number; A: number; B: number; C: number };
  lastThreeYears: { total: number; A: number; B: number; C: number };
  allTime: number;
  categories: Array<{ category: ProblemCategory; label: string; open: number; lastThreeYears: number }>;
  items: ProblemItem[];
  oldestOpenSerious?: string;
  peer: PeerResult | null;
};

export type TrendRecord = {
  years: number[];
  series: Array<{ name: string; values: number[] }>;
};

export type Mention = { title: string; text: string; url: string; subreddit?: string; date?: string };
export type Review = { rating?: number; text: string; date?: string };
export type NeighbourTalk = {
  available: boolean;
  reason?: string;
  mentions: Mention[];
  reviews: Review[];
  place?: { name?: string; rating?: number; count?: number };
  receipts: Array<{ endpoint: string; priceUsd: number }>;
};

