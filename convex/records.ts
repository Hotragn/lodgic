// Tools for OpenUI Query(): each returns plain JSON that the generated screen binds to.
// The model writes which tool to call with which building id; these functions supply every number.
import { v } from "convex/values";
import { action } from "./_generated/server";
import { Services } from "./lib/context";
import { limiter } from "./limits";
import { isBbl, currentWinter } from "../shared/records";
import { landlordQuestions } from "../shared/questions";

const bblArg = { bbl: v.string(), visitor: v.optional(v.string()) };

async function guard(ctx: any, bbl: string, visitor?: string) {
  if (!isBbl(bbl)) throw new Error("That is not a valid building id.");
  await limiter.limit(ctx, "records", { key: visitor ?? "anon", throws: true });
}

export const building = action({
  args: { ...bblArg, bin: v.optional(v.string()), label: v.optional(v.string()), lat: v.optional(v.number()), lon: v.optional(v.number()), neighborhood: v.optional(v.string()) },
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    return new Services(ctx).records.building(a.bbl, { bin: a.bin, label: a.label, lat: a.lat, lon: a.lon, neighborhood: a.neighborhood });
  },
});

export const heat = action({
  args: { ...bblArg, winter: v.optional(v.union(v.number(), v.string())) },
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    const s = new Services(ctx);
    const info = await s.records.building(a.bbl);
    const winter = Number(a.winter) || currentWinter();
    return s.records.heat(a.bbl, winter, info);
  },
});

export const problems = action({
  args: bblArg,
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    const s = new Services(ctx);
    const info = await s.records.building(a.bbl);
    return s.records.problems(a.bbl, info);
  },
});

export const trend = action({
  args: bblArg,
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    return new Services(ctx).records.trend(a.bbl);
  },
});

export const questions = action({
  args: bblArg,
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    const s = new Services(ctx);
    const info = await s.records.building(a.bbl);
    const [heat, problems] = await Promise.all([s.records.heat(a.bbl, currentWinter(), info), s.records.problems(a.bbl, info)]);
    // In early winter, last winter's complete record is the fairer basis for a question.
    const lastWinter = heat.total < 3 ? await s.records.heat(a.bbl, currentWinter() - 1, info) : heat;
    return { items: landlordQuestions({ heat: lastWinter, problems, building: info }) };
  },
});

export const neighbourTalk = action({
  args: bblArg,
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    const s = new Services(ctx);
    const info = await s.records.building(a.bbl);
    return s.talk.lookup(info.address, info.borough);
  },
});

/** A compact summary the model sees, so it can choose what to emphasise. It never sees raw rows. */
export const summary = action({
  args: bblArg,
  handler: async (ctx, a) => {
    await guard(ctx, a.bbl, a.visitor);
    const s = new Services(ctx);
    const info = await s.records.building(a.bbl);
    const [heatNow, heatLast, problems] = await Promise.all([
      s.records.heat(a.bbl, currentWinter(), info),
      s.records.heat(a.bbl, currentWinter() - 1, info),
      s.records.problems(a.bbl, info),
    ]);
    return {
      bbl: a.bbl,
      address: info.address,
      borough: info.borough,
      units: info.units ?? null,
      yearBuilt: info.yearBuilt ?? null,
      heatThisWinter: heatNow.total,
      heatLastWinter: heatLast.total,
      heatLastWinterPeerPercentile: heatLast.peer?.percentile ?? null,
      openHazardous: problems.open.B + problems.open.C,
      openImmediatelyHazardous: problems.open.C,
      topOpenCategories: problems.categories.filter((c) => c.open > 0).slice(0, 3).map((c) => c.label),
    };
  },
});
