# Hackathon log

- **Project:** Lodgic
- **Event:** Build Break
- **What it does:** Turns a pasted New York apartment listing into screens built from the city's records for that building (heat complaints, inspector violations, owner, comparison with similar buildings), shared live on a board with roommates.
- **Live app:** not deployed
- **Repo:** none
- **Frontend:** not deployed
- **Convex deployment:** not deployed
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, firecrawl, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, scheduled functions, crons, realtime queries, registered component
- **Auth:** none
- **AI models:** gemini-3.5-flash-lite, gemini-3.1-flash-lite, openai/gpt-oss-120b (Groq)
- **Started:** 2026-12-18T13:00:00Z
- **Last updated:** 2026-12-19T22:12:21Z

## Partner evidence

- **Convex:** schema, streaming answers into rows, shared boards, Query tools, nightly re-check cron, rate limiter (`convex/schema.ts`, `convex/answers.ts`, `convex/boards.ts`, `convex/records.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Firecrawl:** reads pasted listing links from sites that block plain requests, when `FIRECRAWL_API_KEY` is set (`convex/resolve.ts`)
- **Sentry:** browser errors and tracing, server envelopes for data-source failures, answer transactions, repair warnings, cron monitor and a heat-data alert (`src/main.tsx`, `src/components/LiveScreen.tsx`, `convex/lib/sentry.ts`, `convex/crons.ts`)

## Log

### 2026-12-19 - ceb0f54
Work began on Dec 18 (13:00 UTC); Git history starts at this commit because the
machine was restored on Dec 19. Built the OpenUI component library for building
records, the system prompt, and the answer pipeline: a mutation rate-limits and
inserts an answer row, a scheduled action streams the model's OpenUI Lang into
that row, merging follow-up patches into the current screen, then validates and
repairs it. Added shared boards with saved buildings, votes, notes and presence,
Query tools over NYC Open Data with a cache table, a nightly re-check cron with
a Sentry monitor, and unit tests. Convex features: schema, indexes, queries,
mutations, actions, scheduled functions, crons, rate-limiter component
(`convex/answers.ts`, `convex/boards.ts`, `convex/records.ts`, `convex/crons.ts`,
`src/openui/library.tsx`).
