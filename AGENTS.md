<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

## Working on Lodgic

- **What it is:** a React + Vite app on a Convex backend. The model answers questions about NYC buildings in OpenUI Lang using Lodgic's own components (`src/openui/library.tsx`). Every number on screen comes from a `Query()` tool backed by NYC Open Data (`convex/records.ts`), never from the model.
- **After changing a component's props or description,** run `npm run spec` to regenerate `shared/generated/spec.json` and `schema.json`; the server builds the prompt and validates programs from those files.
- **Prompt, tools and examples:** `shared/prompt.ts`. Validation, patch merge and the "numbers the model typed" check: `shared/program.ts`. Keep both free of React and Node-only APIs; they run in Convex, the browser and the eval.
- **Answer pipeline:** `convex/answers.ts` (`ask` mutation, then the `compose` action streams into the `answers` row).
- **Data sources:** `convex/lib/sources.ts`. Heat complaints must be matched case-insensitively (`HEAT_WHERE`); the city renamed the type on 2026-12-01.
- **Wording:** no city codes on screen (no BBL, HPD, "class C"), no judging words about owners, only the registered corporate owner's name.
- **Checks:** `npm run typecheck`, `npm test`, `npm run test:e2e` (dev servers running), `npm run eval -- generation|resolution`.
- **Secrets** go in Convex env (`npx convex env set`), never in the repo or the browser.
