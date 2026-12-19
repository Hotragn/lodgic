import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "./_generated/api";

// Limits for the open demo (no sign-in). Keys are an anonymous visitor id kept in the browser.
export const limiter = new RateLimiter(components.rateLimiter, {
  answer: { kind: "token bucket", rate: 20, period: HOUR, capacity: 6 },
  answerGlobal: { kind: "token bucket", rate: 600, period: HOUR, capacity: 60 },
  records: { kind: "token bucket", rate: 120, period: MINUTE, capacity: 60 },
  resolve: { kind: "token bucket", rate: 30, period: HOUR, capacity: 10 },
});
