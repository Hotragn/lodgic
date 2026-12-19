import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { BuildingRecords, GeoSearch, NycOpenData, type CacheStore } from "./sources";
import { MonidClient, NeighbourTalkSource } from "./monid";

/** Wires the data sources to Convex: cache and receipts live in tables. */
export class Services {
  readonly cache: CacheStore;
  readonly geo: GeoSearch;
  readonly nyc: NycOpenData;
  readonly records: BuildingRecords;
  readonly monid: MonidClient;
  readonly talk: NeighbourTalkSource;

  constructor(ctx: ActionCtx) {
    this.cache = {
      get: (key, maxAgeMs) => ctx.runQuery(internal.cache.get, { key, maxAgeMs }),
      set: (key, value, source, costUsd) => ctx.runMutation(internal.cache.set, { key, value, source, costUsd }),
      receipt: (r) => ctx.runMutation(internal.cache.receipt, r),
    };
    this.geo = new GeoSearch(this.cache);
    this.nyc = new NycOpenData(this.cache);
    this.records = new BuildingRecords(this.nyc);
    this.monid = new MonidClient(this.cache);
    this.talk = new NeighbourTalkSource(this.monid);
  }
}
