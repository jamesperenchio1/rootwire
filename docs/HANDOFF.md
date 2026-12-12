# Rootwire: team handoff

This is the shared channel between the commander (Opus) and the builder agents (Sonnet).
**Read all of it before you start. When you finish, append your report under "Reports" at the bottom.**

## Product in one breath
A gardening-first app that anyone can use. You plan your garden in realistic 3D (balcony to hydroponic farm),
drop Arduino/ESP32/Pi smart parts into it, wire them simply, write puzzle-block code, press **play** and
watch water flow, pumps run, gauges move and plants grow or wilt. Then build it for real.
The user said: "dumb-people friendly", "it must know where things go" (a pump goes at the bottom of the
tank), "pipes dead easy to add, remove and change direction", "hose instead of pipe should change the
physics", "coding like connecting puzzles, fill in the blanks, not overwhelming, tabs on the side".
**Do not compromise on quality.** Plain words in the UI, no jargon without a friendly label.

Full plan: `/root/.claude/plans/nuke-this-repo-i-agile-gizmo-of-114ab7e3-43b7-5309-b93c-f5005a55a199.md`

## Repo
- `/home/user/rootwire` — Next.js 16.5 (App Router, Turbopack), React 19.3, Tailwind 4, R3F 9 + drei 10,
  three 0.187, zustand 5 + immer, zod 4, vitest 5, pnpm. Next 16 has breaking changes: check
  `node_modules/next/dist/docs/` before Next-specific code.
- Old reference repo (do NOT edit): `/home/user/growflow`. Port from it, never import from it:
  - `packages/sim/src/autowire.ts`, `erc.ts`, `netlist.ts` — deterministic auto-wiring + electrical checks
  - `packages/sim/src/world.ts`, `program.ts`, `sensors.ts`, `controller.ts`, `simulation.ts` — crop/water model, rule interpreter
  - `packages/codegen/src` — firmware codegen (Arduino C++ / MicroPython)
- Already ported in rootwire: `src/catalog/{plants,parts,boards,methods,types}.ts` (34 parts, 8 boards with pinouts).

## Architecture (as built in M1)
- `src/model/garden.ts` — **the single source of truth (zod)**. `Garden` has `items`, `pipes`, `wires`,
  `program`, `place`, `size`, `kind`, `soil`. Items: `thing` is a things-catalog id, `'plant'`, or an
  electronics catalog id (board/part). Children use `parent` with coordinates relative to the parent.
  **The commander owns this file. If you need a schema change, add only optional/defaulted fields and say so
  in your report.**
- `src/lib/store.ts` — zustand store `useGarden`: `edit(fn)` (immer + undo + autosave to IndexedDB),
  `placing`, `selected`, `tab`, `view`, `growth`, `say(text, bad)` toast. `usePointer` = pointer on ground.
- `src/lib/layout.ts` — sizes, world/local transforms, plant spacing, `containerAt`, `fillContainer`.
- `src/lib/placement.ts` — `preview()` for the ghost + `moveTo()`; pure, tested.
- `src/lib/schedule.ts` — calendar, FAO-56 watering plan, Today tasks. `src/lib/climate.ts` — Open-Meteo.
- `src/catalog/things.ts` — beds/pots/hydro/water/structures. `src/catalog/pests.ts`.
- `src/components/scene/` — `GardenCanvas.tsx` (scene, camera, pointer handling, ghost, selection),
  `ThingModel.tsx`, `plantGeo.ts` (procedural plants), `TreeModel.tsx` (ez-tree), `Ground.tsx`,
  `materials.tsx` (`usePbr('wood'|'soil'|...)` CC0 textures), `ThumbFactory.tsx` (browser-rendered sidebar
  pictures; add your models to it so smart parts get pictures too).
- `src/components/garden/` — `GardenApp.tsx` (layout, keys), `Sidebar.tsx` (left rail tabs + picture grids),
  `Inspector.tsx` (right panel for the selected item), `Topbar.tsx`, `Today.tsx`, `PlantCard.tsx`, `Onboarding.tsx`.
- Design language: paper `#FBF7EE` panels, 2px ink borders, chunky `shadow-[var(--shadow-tile)]`,
  Bricolage display font, rounded-full pills. Phone: rail at bottom, panels as bottom sheets. Keep it.
- Dev helpers: `window.__garden` (store) and `window.__template(kind, place)` exist in the browser.

## Rules for every agent
1. **File ownership**: only edit files your brief lists as yours. For shared files (`GardenCanvas.tsx`,
   `Sidebar.tsx`, `Inspector.tsx`, `store.ts`, `GardenApp.tsx`) make small, surgical edits and re-read the
   file right before editing (another agent may have changed it).
2. **Do not run git commit/push.** The commander commits.
3. Tests: put vitest tests next to the code (`*.test.ts`). `pnpm test` and `npx tsc --noEmit -p .` and
   `pnpm build` must all pass before you report.
4. Visual check: a dev server may already run on port 3300 (`curl -s localhost:3300`). If not, start one on a
   port of your own in the background. Screenshot with Playwright (preinstalled; `require('playwright')`
   in a `.cjs` file; launch args `['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']`).
   Look at your screenshots and fix what looks wrong. Save shots under `/tmp/claude-0/s/609852314683/scratchpad/shots/<milestone>/`.
5. Licences: only MIT/Apache/BSD/CC0/CC-BY code and assets. No AGPL (no Velxio). Credit sources in `public/credits.json`.
6. No secrets in code. The OpenCode key is injected by a proxy; never print or write it.
7. Never put the user's personal details in requests to outside services.
8. Report honestly: what works, what doesn't, what you skipped and why, and any change to shared contracts.

## Shared contracts (keep these stable; extend, don't rename)
- Pipe types catalog: `src/catalog/pipes.ts` exports `pipeTypes: PipeType[]` and `getPipeType(id)`.
  `PipeType = { id, name, kind: 'pipe'|'drip'|'soaker'|'hose'|'sprinkler', innerMm, hazenC, emitterLph?, emitterSpacingM?, maxBar, color, hint }`.
- Smart parts in the garden: `src/catalog/smart.ts` exports `smartParts: SmartPart[]`, `getSmart(id)`.
  `SmartPart = { id, catalogId /* parts.ts or boards.ts id */, name, group: 'boards'|'sensors'|'water'|'lights'|'power', size:{w,d,h}, mount: MountRule, ports?: Port[] /* water ports */, hint }`.
  `MountRule` describes where it belongs (see `src/lib/mount.ts`).
- Mount solver: `src/lib/mount.ts` exports `validSpots(garden, smartId) → Spot[]` and `snapToSpot(...)`.
  `Spot = { parent?: string, x, z, y, rot, label }` ("Bottom of Water tank").
- Hydraulics: `src/lib/hydraulics.ts` exports `solveNetwork(garden, state) → { flows: Record<pipeId, Lpm>, pressures, deliveries: Record<itemId, Lpm> }`.
- Simulation engine (M3): `src/engine/` runs in a Web Worker; `World` state + `step(dt)`; UI subscribes via `src/lib/sim.ts`.

## Reports
(append below: `### <agent name> — <date>` then what you built, files, tests, screenshots, open issues)
