<p align="center"><img src="public/logo.svg" alt="Lodgic" height="40"></p>

<h1 align="center">Know a New York building before you sign the lease.</h1>

<p align="center">Paste an apartment listing. Lodgic finds the building and shows its heat record, its problems in plain words, and how it compares with similar buildings nearby, all from the city's own records. Ask a follow-up and the screen rebuilds itself around the answer.</p>

<p align="center"><b>Live demo:</b> <a href="https://hotragn.github.io/lodgic/">https://hotragn.github.io/lodgic/</a> · <b>Code:</b> <a href="https://github.com/Hotragn/lodgic">https://github.com/Hotragn/lodgic</a> · <b>Video:</b> <a href="https://youtu.be/-sUEQQFBvjA">60s demo</a> · Built for <a href="https://www.burnthechat.com">Burn The Chat</a> (OpenUI) and Convex Build Break</p>

<p align="center"><img src="docs/screens/chat-vs-lodgic.gif" alt="Split screen. Left, a plain chat answer about heat at 1226 Lincoln Place streams in as a paragraph. Right, Lodgic's live record for the same building: a verdict line, a winter heat calendar with 357 complaints and a comparison with similar buildings" width="860"></p>
<p align="center"><sub>Same building, same question. Left: the plain-chat answer from our evaluation (gemini-3.5-flash-lite, given the building's summary). Right: the live app, recorded on December 21, 2026.</sub></p>

## The problem

New York tenants file hundreds of thousands of heat complaints every winter: 341,824 to 311 between October 2025 and May 2026, and 24,627 in the first 17 days of December 2026 alone (NYC Open Data, dataset `erm2-nwe9`, counted by us on December 20, 2026; the queries and their saved responses are in [`eval/data/heat-complaint-counts.json`](eval/data/heat-complaint-counts.json); recent counts grow a little as late reports arrive). The building you are about to rent has a public record of all of it, plus every problem a city inspector found and who owns it. But that record lives in four datasets with tax-lot ids and codes like "class C", and nobody reads it before signing.

A chat answer is a paragraph about a building. It can't show which nights the heat was out, or let you tap back to last winter. A renter needs to see the winter at a glance, tap to a different winter, filter to pests, put two buildings side by side and send the result to a roommate.

## What it does

1. **Paste a listing, a link or an address.** Lodgic pulls the street address out of the text (the model may only return an address that appears word for word in the listing), looks it up in NYC GeoSearch and asks you to confirm the building.
2. **See the record at once.** The first screen is built from the city's data without a model call: a one-line verdict, a day-by-day heat calendar for last winter, a comparison with buildings of the same size in the same ZIP code, and every problem inspectors found in the last three years, rewritten in plain words ("Mice or rats", "Peeling lead paint") with the city's wording one tap away.
3. **Ask anything.** "Any pests or mold?", "Is it getting better or worse?", "What should I ask the landlord?", "Compare it with 21-52 Crescent Street". The model answers by editing the screen in place, in OpenUI Lang, while it streams.
4. **Tap without waiting.** The winter picker, problem filters and open-only switch change what the screen shows instantly. They re-run data queries; they never ask the model.
5. **Share a board.** Every search lives on a board with a link. Roommates who open it see the same screens arrive live, save buildings, vote and leave notes. No sign-in. Each night Lodgic re-checks saved buildings and flags new heat complaints or problems.

<p align="center"><img src="docs/screens/compare.png" alt="Two buildings side by side, each with its heat calendar and open problems" width="860"></p>

<p align="center"><img src="docs/screens/board.png" alt="A shared board with two saved buildings, votes and notes" width="860"></p>

## How OpenUI does the work

Lodgic has its own small component library (18 components) defined with `@openuidev/react-lang`: `Screen`, `BuildingCard`, `Verdict`, `HeatCalendar`, `WinterPicker`, `ProblemFilter`, `ProblemList`, `SeverityBars`, `TrendChart`, `LandlordChecklist`, `Compare`, `FollowUps` and a few more ([`src/openui/library.tsx`](src/openui/library.tsx)). The system prompt is generated from that library with `generateSystemPrompt`, plus Lodgic's tools, examples and rules ([`shared/prompt.ts`](shared/prompt.ts)).

The model never writes a number. A typical answer looks like this:

```
root = Screen("Pests and mold", [card, verdict, filters, toggle, list, next])
$category = "pests"
$openOnly = false
toggle = OpenOnlyToggle("openOnly", $openOnly)
list = ProblemList(probs, $category, $openOnly)
next = FollowUps(["Show mold instead", "What should I ask the landlord?"])
```

- **`Query()` for every number.** Components receive tool results (`Query("heat", {bbl, winter: $winter})`), which the browser fetches from Convex actions. The model chooses what to show; the city's data decides what it says. The verdict line is computed by code from the three records.
- **`$variables` for instant filters.** `$winter`, `$category` and `$openOnly` are bound to pickers. A tap re-runs the query or re-filters the list with no model call; the screen says "Updates instantly, no AI needed".
- **Incremental edits.** Follow-ups use edit mode: the model writes only the statements that change, and the server merges them into the current program with `mergeStatements`. Comparing two buildings turns the one-column record into two columns in place.
- **`Mutation()` and `@Run`.** In a comparison the model can add a "Save both to the board" button that runs two `save_building` mutations (it did in 3 of 8 comparisons in the eval). Every building card also has its own Save.
- **Validation and repair.** Every program is parsed with `createParser` against the library's JSON schema. If a statement is broken, the model is asked once to rewrite only the broken statements; a program that queries a building id the server didn't give it is rejected.
- **No blank frames, no stale state.** While an answer streams, a new `root` isn't shown until the first part it lists has arrived, so the old screen stays up instead of flashing empty. Each answer mounts its own `Renderer`, so it starts from the filter values it declares rather than the ones tapped on the previous screen; query results are kept in the page for five minutes, so that costs no reload. When the answer is done, code removes a `WinterPicker` that would control nothing and any follow-up chip that repeats the question just asked ([`shared/program.ts`](shared/program.ts)).

## How it works

```
 browser (React, Vite)                      Convex                                   outside
 ─────────────────────                      ──────                                   ───────
 paste box ──────────── resolve.fromText ──▶ action: read link, extract address ───▶ GeoSearch, Nebius Qwen3 (JSON)
 board page ◀── useQuery(boards.thread) ─── answers table (one row per screen)
 ask box ────────────── answers.ask ───────▶ mutation: rate limit, insert row,
                                             schedule compose
                                             action compose: prompt + model chain ──▶ Nebius, Gemini, Groq (stream)
                                               every 300 ms: merge complete lines,
                                               patch the row ──▶ every open phone re-renders
 Renderer(Query) ────── records.heat etc. ─▶ actions with cache table ─────────────▶ NYC Open Data (311, violations,
                                                                                      PLUTO, registrations),
                                                                                      Monid (Google Maps, Reddit)
 board cards ◀───────── boards.saved ─────── crons: nightly re-check, heat-data check ▶ Sentry cron monitor
```

- **Streaming through Convex.** The model's output is written into the board's `answers` row as it arrives (complete lines only, every 300 ms). Every browser on the board renders that row through a live `useQuery`, so a roommate on another phone sees the screen build at the same moment.
- **Model chain.** DeepSeek-V4.1-Flash (the `-fast` endpoint) on [Nebius Token Factory](https://tokenfactory.nebius.com) first, on paid credits, so a busy day doesn't run into a free-tier cap. Then gemini-3.5-flash-lite, gemini-3.1-flash-lite, and openai/gpt-oss-120b and gpt-oss-20b on Groq. The next model takes over on an error or if no token arrives within 3.5 s. A model that hits its quota is skipped until the quota window it reports has passed, and if every model is rate-limited for only a few seconds, Lodgic waits once and tries again. We added Nebius after the free tiers ran out twice: on Dec 19 Gemini 3.5-flash-lite's daily quota, and on Dec 20 both Gemini models and Groq's 100 requests a day for gpt-oss-120b. Pulling the address out of a listing is a different job: it goes to Qwen3-30B-A3B-Instruct on Nebius, because DeepSeek reasons before it answers on short prompts and rewords addresses, and Lodgic only accepts an address copied word for word from the listing.
- **Answer cache.** The same question on the same screen reuses the earlier program; the numbers are still fetched fresh.
- **City data.** Results are cached in a Convex table. When NYC Open Data is down (it returned HTTP 503 for hours on Dec 19), Lodgic retries once and then serves the last good copy.
- **Abuse limits.** `@convex-dev/rate-limiter` caps answers per visitor and overall, since the demo has no sign-in.

Convex features used: schema and indexes, queries, mutations, actions, scheduled functions, crons, realtime queries, the rate-limiter component.

### Sentry

Sentry is wired in but optional: nothing is sent until `SENTRY_DSN` (backend) and `VITE_SENTRY_DSN` (browser) are set. Once they are, the browser uses `@sentry/react` (errors, tracing, replay on error) and reports OpenUI render errors. The Convex backend sends Sentry envelopes directly ([`convex/lib/sentry.ts`](convex/lib/sentry.ts)): an exception for every failed data source, a transaction per answer with model, first-token time, fallback and repair flags, a warning whenever a program needs repair, a cron monitor check-in for the nightly re-check, and an error if the city's heat complaints drop to zero citywide during heat season. That last one exists because NYC renamed the complaint type from "HEAT/HOT WATER" to "Heat/Hot Water" on Dec 1, 2026; a case-sensitive query would have silently shown every building as warm.

### Monid: what people say online

Ask "what do tenants say online?" and the model adds a `NeighbourTalk` component with its own `Query("neighbour_talk")`. The Convex action calls three [Monid](https://monid.ai) endpoints: a Google Maps search for the building's own listing (`litescrape /google/maps`, kept only if it has the same house number and street), its newest reviews (`litescrape /google/reviews`, only when it has any), and Reddit (`scrapecreators /reddit/search` on the short form people type, such as "47-05 Center Blvd", keeping only posts that name the building). The card shows the rating, the newest reviews and the threads, apart from the city's records and labelled as opinions, with a receipt line listing each Monid endpoint and its price: $0.0022 for one building. Results are cached for a day. Most walk-up buildings have no Google listing of their own and no threads; then the card says it found nothing instead of showing a neighbour's reviews. The Long Island City sample (47-05 Center Boulevard: 3.3 out of 5 from 80 reviews, five Reddit threads) shows what it looks like when there is something.

With `FIRECRAWL_API_KEY` set, pasted listing links from sites that block plain requests are read through Firecrawl. Without the Monid or Firecrawl keys, those layers are off, the app says so in plain words, and everything else works.

## Evaluation

Three frozen task sets in [`eval/tasks/`](eval/tasks/), run on December 20, 2026. Raw results, including every generated patch and every plain-chat answer, are in [`eval/results/`](eval/results/). Run them with `npm run eval -- generation`, `npm run eval -- freeform` and `npm run eval -- resolution`.

**Finding the building** (`resolution.json`, 40 tasks). 40 real tax lots with three or more homes, 8 from each of five community districts (Upper East Side, Parkchester, Crown Heights, Woodhaven, St. George), picked with a fixed seed from MapPLUTO. 30 are typed addresses in the styles people use ("437 E 74th St, Manhattan"), 10 are short listing texts with the address inside. Each goes through the app's own `resolve.fromText` action.

| | Result |
|---|---|
| Right building as the first candidate | 40 / 40 (typed addresses 30 / 30, listing texts 10 / 10) |
| Time to candidates, typed addresses | p50 156 ms, p95 485 ms |
| Time to candidates, listing texts (a model pulls the address out) | p50 597 ms, p95 690 ms |

After adding two guards (a candidate must have the house number that was typed, and an address that names a place outside the city is turned away), we ran the set again: still 40 / 40 ([`resolution-recheck.json`](eval/results/resolution-recheck.json)). Its timings aren't comparable: GeoSearch answers were cached from the first run, and the listing texts shared the model with another session (p50 2.2 s, slowest 9.4 s).

The addresses come from the city's own address file, reformatted. Real listings are messier, and listing links that need Firecrawl weren't part of this run.

**Answering follow-ups** (`generation.json`, 40 tasks). 8 real buildings across four boroughs, 5 questions each: "Will I have heat this winter?", "Any pests or mold?", "Is it getting better or worse?", "What should I ask the landlord?" and a comparison with the next building in the list. Each task starts from the first record screen and runs the same prompt, model chain, patch merge and checks as the app. This run used the prompt as of commit `c518df1`, before the review fixes below. A task succeeds when the merged program is valid, contains the components that question needs (for example `HeatCalendar` for heat, `Compare` for a comparison), has no number the model typed itself, and queries no building id it wasn't given.

| | Lodgic |
|---|---|
| Task success | 40 / 40 |
| Valid program on the first try (no repair round needed) | 40 / 40 |
| Answers with a number the model typed | 0 |
| Answers querying a building id the model wasn't given | 0 |
| First token | p50 838 ms, p95 2,463 ms |
| First visible change to the screen | p50 938 ms, p95 2,860 ms |
| Whole answer | p50 1,198 ms, p95 3,312 ms |
| Size of an answer (the patch) | p50 297 characters |
| Models that answered | gemini-3.5-flash-lite 22, gemini-3.1-flash-lite 11, gpt-oss-120b on Groq 7 |

The machine running the eval went to sleep during one comparison, and that row's timer reads 58 minutes. It stays in the results file and in the percentiles above; as the single slowest answer it sits above every p95, so it does not move them. One other answer arrived in a single write, so it has no separate first-change time; the first-change row is over the other 39. Apart from that one, the slowest answer took 12.0 s: its first change reached the screen at 2.0 s, then Gemini took ten more seconds to finish a 265-character patch.

Comparisons offered the "Save both to the board" button (a generated `Mutation`) in 3 of 8 answers. For the heat question the model kept last winter, the full one, in all 8.

**After the final review.** A judge-panel review on December 20 found follow-ups that kept the previous screen's filters, screens with a winter picker that controlled nothing, and a pests-or-mold answer that showed pests only. We fixed those (see [`shared/program.ts`](shared/program.ts) and the prompt rules), made the check stricter, and wrote a second, free-form task set ([`generation-freeform.json`](eval/tasks/generation-freeform.json)): 12 questions that aren't the app's own chips, on 3 buildings. Each also checks the filter state the answer should leave: `$category` for "any mold?", `$openOnly` for "only the open problems", last winter for "will I be cold this winter?" and the current one for "has the heat gone out so far this winter?", and no online-reviews component while reviews are switched off. The stricter check also counts only components the screen actually shows, not statements left over from the previous screen.

| Free-form set, after the fixes | |
|---|---|
| Task success | 34 / 36 |
| Valid program on the first try | 35 / 35 answered |
| Numbers typed by the model, invented building ids | 0, 0 |
| First visible change to the screen | p50 841 ms, p95 6,060 ms |
| Model | gpt-oss-120b on Groq for all 35 (both Gemini models were out of free quota) |

The two misses: one question got no answer because Groq's rate limit was hit, and for "Is there a pest or mold problem here?" on one building the model set the filter to pests instead of all. One answer to "Will I be cold this winter?" returned the record screen unchanged; it passes, since that screen already shows last winter's heat, but it isn't a new screen. We couldn't re-run the original 40 tasks on the fixed code the same day: both Gemini models and Groq's gpt-oss-120b had used up their free daily requests. A 5-task check of gpt-oss-20b, now the last model in the chain, passed 5 of 5 ([`probe-gpt-oss-20b.json`](eval/results/probe-gpt-oss-20b.json)).

**On Nebius, December 21.** After moving the chain's first model to DeepSeek-V4.1-Flash on Nebius Token Factory, we ran both follow-up sets again on the current code with that model alone (`LLM_CHAIN=nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast`), and the address set against the live Convex deployment.

| Current code, Nebius only | Follow-ups (40) | Free-form (36) |
|---|---|---|
| Task success | 40 / 40 | 36 / 36 |
| Valid program on the first try | 40 / 40 | 36 / 36 |
| Numbers typed by the model, invented building ids | 0, 0 | 0, 0 |
| First visible change to the screen | p50 936 ms, p95 1,716 ms | p50 904 ms, p95 2,162 ms |
| Whole answer | p50 982 ms, p95 1,944 ms | p50 933 ms, p95 2,279 ms |

Finding the building, run against the live deployment: 40 / 40 right first time (typed addresses 30 / 30, listing texts 10 / 10), p50 248 ms, p95 1,003 ms, measured from our machine over the internet. Files: [`generation-nebius.json`](eval/results/generation-nebius.json), [`generation-freeform-nebius.json`](eval/results/generation-freeform-nebius.json), [`resolution-cloud-nebius.json`](eval/results/resolution-cloud-nebius.json).

**Plain-chat baseline.** The same model chain answered the same 40 questions as plain text, given the same short summary Lodgic gives the model (homes, year built, last winter's heat complaints and how that ranks against similar buildings). Its answers were quick (first token p50 498 ms, whole answer p50 1,008 ms) and mostly accurate about what they were given: 34 of 40 repeated a figure from the summary, and the one figure we flagged ("over 4 complaints per apartment") was its own correct arithmetic. Two answers read the comparison backwards: for buildings with 226 and 304 heat complaints it said "heat is very reliable in this building" and "ranks in the top 2 percent of buildings for heating reliability". Our summary gave the percentile without saying which way is worse, so part of that is on us. But that summary is all it can know. It can't show which days the heat was out, which problems are still open or how the building changed over the years; it can't be filtered, and nobody can tap through it.

**Cost.** Each answer sends a prompt of about 19,700 characters (the generated system prompt plus the current screen; 19,708 to 19,782 across the 40 follow-up tasks, measured in [`eval/data/prompt-size.md`](eval/data/prompt-size.md)) and gets back a patch of about 300. The December 20 runs used free tiers; the live demo and the December 21 runs use Nebius credits. Winter pickers and filters cost nothing either, since they never call the model.

**What isn't measured yet:** answers from real users, listing pages fetched through Firecrawl, and how roommates use a shared board.

## Run it locally

Needs Node 20+ and at least one model key: Nebius (recommended), Gemini or Groq.

```bash
git clone https://github.com/Hotragn/lodgic.git && cd lodgic
npm install
npx convex dev --once            # creates a local or cloud Convex deployment and writes .env.local
npx convex env set NEBIUS_API_KEY <key>     # and/or GEMINI_API_KEY, GROQ_API_KEY
npx convex env set MONID_API_KEY <key>      # optional: what people say online
npm run dev                      # Convex + Vite on http://localhost:5173
```

Optional keys are listed in [`.env.example`](.env.example). Tests: `npm test` (unit), `npm run test:e2e` (browser, needs the dev servers running).

## Project layout

```
src/openui/        library.tsx (component definitions), views.tsx (renderers), context.ts
src/pages/         Landing (paste, confirm), Board (screen, ask box, shared board)
src/components/    LiveScreen (Renderer + Convex tool provider), Tour, TopBar
convex/            answers.ts (streaming compose), boards.ts, records.ts (Query tools),
                   resolve.ts, crons.ts, lib/ (data sources, model chain, Sentry, Monid)
shared/            prompt, program checks, records logic, verdict, plain-words rules
eval/              frozen tasks, runner, results
tests/             unit tests (Vitest), browser tests (Playwright)
```

## Limits

- New York City only. The records cover buildings with three or more homes best; small houses often have little or nothing on file.
- Records lag by a few days, and 311 complaints are reports, not findings. Lodgic keeps complaints (what people reported) and violations (what inspectors found) apart and never merges their counts.
- Lodgic shows the registered corporate owner only, never the names of individual officers.
- It doesn't give legal advice, and it doesn't judge owners. It shows what's on file and how it compares.

## Credits

Data: [NYC Open Data](https://opendata.cityofnewyork.us) (311 service requests, housing maintenance code violations, multiple dwelling registrations, PLUTO) and [NYC Planning Labs GeoSearch](https://geosearch.planninglabs.nyc). Owner links go to [JustFix's Who Owns What](https://whoownswhat.justfix.org); the [nycdb](https://github.com/nycdb/nycdb) project showed us how these datasets fit together. Fonts: Public Sans, Newsreader, IBM Plex Mono.

Lodgic isn't affiliated with the City of New York or JustFix.

## License

MIT, see [LICENSE](LICENSE).
