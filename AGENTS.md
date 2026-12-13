<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Rootwire

Gardening planner: build a garden in 3D, drop in Arduino/ESP32/Pi parts, wire them on a
bench, program with puzzle blocks, press play and watch water, power and plants react.
Everything runs in the browser — no API routes, no server state.

Next 16.5 App Router · React 19 · Tailwind 4 (Turbopack) · R3F 9 + drei · three ·
zustand + immer · zod · vitest · pnpm.

## Commands

- `pnpm install`, then pnpm only (`packageManager: pnpm@10.28.0`). The README's npm/yarn/bun
  and `next/font`/Geist lines are create-next-app boilerplate and are not true here.
- `pnpm dev --port 3300` — the e2e scripts assume `http://localhost:3300` (`BASE` overrides);
  nothing in the repo sets the port.
- `pnpm test` = `vitest run`. One file: `pnpm test src/lib/pipes.test.ts`. `pnpm test -u`
  after an intentional generator change (snapshots in `src/lib/blocks/generators/__snapshots__`).
- `npx tsc --noEmit -p .` — the only typecheck. There is no lint or format script: biome is a
  devDependency but has no config file, so `pnpm lint` / `pnpm exec biome check` are not the gate.
- `pnpm e2e` = `node e2e/all.cjs`; a single flow is `node e2e/<name>.cjs`. Playwright is **not**
  a dependency — `e2e/lib.cjs` does `require('playwright')`, so it must already exist in the
  environment, and the app must already be running.
- `NEXT_DIST_DIR=.next-qa pnpm build` to build while a dev server owns `.next`; plain
  `pnpm build` overwrites it.

## Assets are fetched at install/build, not committed

`predev`/`prebuild` run `scripts/fetch-assets.mjs` (ambientCG textures + Poly Haven HDRI into
`public/textures`, `public/hdri`) and `scripts/fetch-emu-assets.mjs` (avr-gcc-wasm copy into
`public/avr`, MicroPython UF2 into `public/emu`). All four dirs are gitignored, so the first
`pnpm dev`/`pnpm build` after a clone needs network; `pnpm assets` fetches without starting
anything. `ROOTWIRE_NO_AVR=1` skips the GPL avr-gcc (Uno code mode then falls back to rules).

## Architecture, the parts that aren't guessable

- `src/model/garden.ts` — the zod `Garden` is the entire persisted document (items, pipes,
  wires, program, place). Extend with optional/defaulted fields only; never rename. Bad data in
  IndexedDB is silently dropped by `Garden.safeParse` and the user lands back on onboarding.
- `src/lib/store.ts` — `useGarden`. Every garden write goes through `edit()`: immer produce →
  `reattachPipes` + `pruneWiring` → IndexedDB autosave (`rootwire:garden`) → undo entry.
  Mutating `garden` any other way skips all four. Long drags use `beginGesture`/`endGesture`.
- `src/engine/` — deterministic simulation, pure TS, no DOM, runs in `engine/worker.ts`. The UI
  never imports it for state: it goes through `src/lib/sim.ts` (`useSim`). Rule IR is
  `engine/rules.ts`; rules are stored in `garden.program.blocks['@rules']`.
- Tested cores that UI only wraps: `src/lib/{pipes,hydraulics,mount,kits,schedule}.ts`,
  `src/lib/wiring/*` (auto-wire, ERC, checks), `src/lib/blocks/*` (Blockly ↔ Rule IR ↔
  Arduino/MicroPython). `src/engine/emu/` boots the real firmware in avr8js / rp2040js.
- `components/garden/` is the app shell (sidebar, inspector, topbar); `components/scene/` is the
  R3F canvas; `components/{bench,blocks,play,code,input}/` are full-screen overlays. `/garden`
  is the app, `/` is the landing page, `/render` is a dev-only thumbnail page.

## Gotchas

- `vitest.config.ts` includes only `src/**/*.test.ts` and has no jsdom: tests are pure TS beside
  the code. Anything that needs React, the canvas or real clicks belongs in `e2e/`.
- Pico emulator tests skip silently unless `public/emu/rp2-pico.uf2` exists (`pnpm assets`); the
  Uno emulator test really compiles C++ via `@horang-corp/avr-gcc-wasm`, so it is slow.
- Perf rule: per-frame sim values come from `usePlay.getState().snap?…` inside `useFrame` (the
  `src/components/scene/SimFx.tsx` idiom), everything else from narrow `usePlay(s => …)` /
  `useGarden(s => …)` selectors. Never subscribe a component to the whole snapshot or garden
  (`useLive()` only reports whether a snapshot exists).
- Dev/test hooks on `window` are load-bearing for e2e: `__garden` (+`__template`), `__three`,
  `__lib`, `__sim` / `__play` / `__startSim`, `__wiring`, `__connect`. Keep them in place.
- Phones are a first-class target (767px breakpoint, `onPhone()`): rail at the bottom, panels as
  bottom sheets, 40px minimum tap targets enforced in `src/app/globals.css`. `e2e/phone.cjs`
  checks this.
- Tailwind 4 has no config file. Design tokens (`--color-*`, `--edge`, `--shadow-tile`,
  `--radius-tile`, the three font families) live in the `@theme` block of `src/app/globals.css`
  and are used as arbitrary values; fonts come from `@fontsource-variable/*` in `layout.tsx`.
- Headless e2e runs software GL: launch Chromium with
  `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` and expect slow shots.
- Licences: MIT/Apache/BSD/CC0/CC-BY only, no AGPL; credit anything new in `public/credits.json`.
  The avr-gcc wasm tools are GPL-3.0 and flagged as an open decision in `docs/HANDOFF.md`.
- `src/lib/hydraulics.ts` reads `process.env.HDBG`; `engine/worker.ts` shims `process` for it.
  Keep the `typeof process !== 'undefined'` guard instead of assuming a DOM env.

`docs/HANDOFF.md` holds the detailed contracts (Snapshot shape, worker protocol, rule IR
semantics, wiring rules of the road) plus historical milestone reports. Read the contract
sections before changing engine or sim data shapes; the "Rules for every agent" and report
sections describe a past parallel run, not current process.

## Property studio (house projects)

A garden with `kind: 'property'` carries `garden.property` (`src/model/property.ts`): lot, buildings → floors →
node/wall graph, rooms (node loops), openings; zones and features outdoors. Furniture and landscape plants are
ordinary `Item`s whose `thing` is a `catalog/design` object id or an `lp-*` landscape plant id (`Item.floor` puts
them on a floor).

- Change the design through `applyOps` (`src/lib/property/ops.ts`, zod `Op` union) — UI buttons call
  `runOps(ops, label)` in `src/lib/studio.ts` (one labelled undo step); drags use `beginGesture`/`endGesture`
  around `lib/property/build.ts` mutators. The assistant and the review fixes produce the same ops.
- 3D: `components/scene/property/` builds merged meshes from pure `lib/property/mesh.ts` (walls with cut-outs,
  floors, roofs per footprint) and `archetypes.ts` (furniture parts) / `plantForms.ts`. View state (exterior /
  dollhouse / cutaway, floor level, hour) is `useHouseView` (`window.__houseView`), never saved.
- 2D: `components/plan/PlanView.tsx` is an SVG editor shown instead of the canvas in 2D for property projects.
  Studio rail and panels: `components/studio/`. Walk mode collides with walls/fences/pools via `lib/property/collide.ts`.
- Review: `lib/review` (pure rules → findings with optional fix ops). Assistant: `/api/design` (server, uses
  `ASSISTANT_API_KEY`, see `.env.example`) + `lib/ai/design.ts` (context, schema prompt, validation, offline
  parser). Proposals preview by swapping the store's garden with `lib/ai/preview.ts`, which locks `edit`/undo
  until accept/reject — keep that lock if you add new write paths.
- Locally, Node's `fetch` ignores `HTTPS_PROXY`; run the dev server with `NODE_USE_ENV_PROXY=1` to reach the model
  through a proxy. `e2e/property.cjs` covers plan drawing, catalogue placement, review fixes and the assistant.

## Accounts and sync (optional)

The garden is local-first: IndexedDB, no account needed. Signing in copies it to Postgres so it
can be opened elsewhere. `supabase/migrations/` holds the table (`rootwire_gardens`, document in
a `doc jsonb`, RLS by `auth.uid()`); it is applied by hand to the self-hosted instance, which is
shared with other apps — never assume you own that database, and never touch `auth` config.

- Config comes from `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  (`.env.local`, gitignored). No server actions, no SDK: `src/lib/sync.ts` calls GoTrue and
  PostgREST directly, so it runs and unit-tests in node with a fake `fetch`.
- The URL is `https://supabase.gingerbrosshop.com`, a Cloudflare Tunnel hostname that reaches the
  same gateway from anywhere (the cloudflared ingress rule lives in the dashboard, not in the
  repo). It used to be a Tailscale address, which only worked on that network; `syncHost()` is
  shown in the panel so a misconfigured build is visible, and `window.__sync = { url, key }`
  overrides the config for a test run.
- `bindGarden(useGarden)` is called once in `SyncPanel.tsx` instead of importing the store, which
  keeps `sync.ts` free of an import cycle with `store.ts`.
- Uploads are upserts on garden id; a remote copy with a newer `updatedAt` raises a conflict
  instead of being overwritten.

