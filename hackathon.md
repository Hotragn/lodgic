# Hackathon log

- **Project:** Lodgic
- **Event:** Build Break
- **What it does:** Turns a pasted New York apartment listing into screens built from the city's records for that building (heat complaints, inspector violations, owner, comparison with similar buildings), shared live on a board with roommates.
- **Live app:** https://hotragn.github.io/lodgic/
- **Repo:** https://github.com/Hotragn/lodgic
- **Frontend:** GitHub Pages, https://hotragn.github.io/lodgic/
- **Convex deployment:** https://acrobatic-chipmunk-177.convex.cloud
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, firecrawl, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, scheduled functions, crons, realtime queries, registered component
- **Auth:** none
- **AI models:** deepseek-ai/DeepSeek-V4.1-Flash-1017-fast and Qwen/Qwen3-30B-A3B-Instruct-2507 on Nebius Token Factory (first), gemini-3.5-flash-lite, gemini-3.1-flash-lite, openai/gpt-oss-120b and openai/gpt-oss-20b on Groq (fallbacks)
- **Started:** 2026-12-18T13:00:00Z
- **Last updated:** 2026-12-21T04:50:00Z

## Partner evidence

- **Convex:** schema, streaming answers into rows, shared boards, Query tools, nightly re-check cron, rate limiter (`convex/schema.ts`, `convex/answers.ts`, `convex/boards.ts`, `convex/records.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Firecrawl:** wired in but optional, and off without a key: reads pasted listing links from sites that block plain requests only when `FIRECRAWL_API_KEY` is set (`convex/resolve.ts`)
- **Sentry:** live in the deployed app (`VITE_SENTRY_DSN` set on GitHub Pages, `SENTRY_DSN` supported on Convex): browser errors and tracing, server envelopes for data-source failures, answer transactions, repair warnings, cron monitor and a heat-data alert (`src/main.tsx`, `src/components/LiveScreen.tsx`, `convex/lib/sentry.ts`, `convex/crons.ts`)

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

### 2026-12-19 - 652ccc4
Added a model chain (two Gemini models, then Groq) after Gemini's free daily
quota ran out, an answer cache in a Convex table, a stale-copy fallback for
when NYC Open Data is down (it returned HTTP 503 for hours that evening), an
optional Firecrawl reader for listing links, and the evaluation harness
(`convex/lib/llm.ts`, `convex/lib/sources.ts`, `convex/resolve.ts`, `eval/run.ts`).

### 2026-12-20 - abedc6e
Froze the address-resolution task set (40 real tax lots from five community
districts) and ran it through the Convex `resolve.fromText` action: 40 of 40
right on the first candidate. Added a cool-down and one short retry when every
model is rate-limited, and re-counted the README's 311 figures
(`eval/tasks/resolution.json`, `eval/results/resolution.json`, `convex/lib/llm.ts`).

### 2026-12-20 - c518df1
Ran the follow-up evaluation on the final prompt: 40 of 40 tasks right on the
first try, no numbers typed by the model, next to a plain-chat baseline. Notices
from inspectors now read in plain words in more cases, and the prompt keeps last
winter for "will I have heat" questions (`eval/results/generation.json`,
`shared/records.ts`, `shared/prompt.ts`).

### 2026-12-20 - 0fc23d3
Fixes from a final judge review. Each answer now starts from its own filter
values, a streaming answer never shows a blank screen, addresses outside the city
or with a different house number are turned away, a winter picker that controls
nothing is removed, the board card is labelled, and presence forgets closed tabs.
Added a free-form evaluation set that also checks filter state
(`shared/program.ts`, `shared/address.ts`, `convex/answers.ts`, `convex/boards.ts`,
`eval/tasks/generation-freeform.json`).

### 2026-12-20 - abf8e3c
Ran the free-form evaluation on the fixed code (34 of 36), added a `summarize`
command to the eval runner, and added gpt-oss-20b as a last Groq fallback after
both Gemini models and gpt-oss-120b used up their free daily requests
(`eval/results/generation-freeform.json`, `convex/lib/llm.ts`, `eval/run.ts`).

### 2026-12-20 - cf42b27
Moved the ask box below the scrolling record so it no longer covers content,
refreshed the screenshots, linked the saved queries behind the README's 311
counts, and added the GitHub Pages workflow (`src/app.css`, `src/pages/Board.tsx`,
`docs/screens/`, `.github/workflows/pages.yml`).

### 2026-12-20 - 601b18f
Deployed the backend to Convex cloud and the frontend to GitHub Pages, and made
the repository public (`README.md`, `hackathon.md`).

### 2026-12-21 - 58ee29c
Share links now point at the app root with the board in `?b=`, so they open
with HTTP 200 on GitHub Pages instead of going through 404.html
(`src/lib/links.ts`, `src/main.tsx`, `src/pages/Board.tsx`).

### 2026-12-21 - 7a60b7a
Moved the backend to the Convex deployment acrobatic-chipmunk-177 and put a paid
model first in the chain: DeepSeek-V4.1-Flash on Nebius Token Factory, then the
Gemini and Groq free tiers. On that model alone the follow-up set scored 40 of 40
and the free-form set 36 of 36. Monid now looks the building up on Google Maps
and Reddit and keeps only results at the same house number and street
(`convex/lib/llm.ts`, `convex/lib/monid.ts`, `shared/address.ts`,
`eval/results/generation-nebius.json`, `eval/results/generation-freeform-nebius.json`).

### 2026-12-21 - f90f3e3
Fixed sample listings that stopped resolving after the model change: address
extraction runs on Qwen3-30B-A3B-Instruct, falls back to the street address in
the text, and sample listings skip the model. Each generated screen can show the
OpenUI Lang the model wrote, updating live while it streams. Re-ran the address
set against the cloud deployment: 40 of 40 (`convex/resolve.ts`,
`src/pages/Board.tsx`, `eval/results/resolution-cloud-nebius.json`).

### 2026-12-21 - 981253f
Fixes from a judge-panel review: a real record beside the paste box on wide
screens, the first-run tour no longer covers the building name, the Monid card
always includes the newest low-rated reviews and drops sublet ads, and a plainer
line for buildings with one or two complaints (`src/pages/Landing.tsx`,
`src/components/Tour.tsx`, `convex/lib/monid.ts`, `shared/records.ts`).

### 2026-12-21 - d4b1e23
The README opens with a 7-second loop recorded from the live app: a plain chat
answer about heat at 1226 Lincoln Place next to Lodgic's record for the same
building, with the baseline disclosed under it (`docs/screens/chat-vs-lodgic.gif`).
A live smoke test passed: all four samples, the Monid card, the OpenUI Lang panel
and a share link, with no console errors.
