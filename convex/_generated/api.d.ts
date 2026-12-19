/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as answers from "../answers.js";
import type * as boards from "../boards.js";
import type * as cache from "../cache.js";
import type * as crons from "../crons.js";
import type * as lib_context from "../lib/context.js";
import type * as lib_llm from "../lib/llm.js";
import type * as lib_monid from "../lib/monid.js";
import type * as lib_sentry from "../lib/sentry.js";
import type * as lib_sources from "../lib/sources.js";
import type * as limits from "../limits.js";
import type * as records from "../records.js";
import type * as resolve from "../resolve.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  answers: typeof answers;
  boards: typeof boards;
  cache: typeof cache;
  crons: typeof crons;
  "lib/context": typeof lib_context;
  "lib/llm": typeof lib_llm;
  "lib/monid": typeof lib_monid;
  "lib/sentry": typeof lib_sentry;
  "lib/sources": typeof lib_sources;
  limits: typeof limits;
  records: typeof records;
  resolve: typeof resolve;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
