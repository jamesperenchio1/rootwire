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

### water-builder: Milestone 2b (pipes, hoses, real hydraulics)
**Files (new)**: `src/catalog/pipes.ts` (9 types: PVC 16/20/25, drip-16 w/ 2 L/h per 30 cm, micro-4 w/ 4 L/h dripper, soaker, hose-13, hose-19, sprinkler; `getPipeType`, `PICKER_GROUPS`), `src/catalog/ports.ts` (Port/PumpSpec, `portsFor`, `setSmartWaterLookup`, tap/tank/barrel/bed/pot/plant ports), `src/lib/pipes.ts` (+test), `src/lib/hydraulics.ts` (+test), `src/lib/connect.ts` (Connect tool logic, toast text), `src/lib/useWater.ts`, `src/components/scene/Pipes.tsx`, `src/components/garden/PipeInspector.tsx` (`PipeInspector`, `ConnectBar`, `ConnectWaterButton`).
**Shared-file edits (surgical)**: `store.ts` (`selectedPipe`, `connecting`, `selectPipe`, `connect`; `edit()` now calls `reattachPipes(d)` so pipes follow moved/rotated/removed items from ANY edit, incl. smart-part moves), `GardenCanvas.tsx` (`<Pipes/>`, connect clicks, no item drag while connecting), `Inspector.tsx` + `Sidebar.tsx` (Connect water buttons; Water tab top button), `GardenApp.tsx` (ConnectBar, PipeInspector, Esc/Delete keys).
**Contract changes**: `garden.ts` Pipe gets optional `auto?: boolean` (auto-routed pipes re-route when an end moves; dragging a bend sets false). Tee branch convention: PipeEnd `{ item: <pipeId>, port: <fittingId> }`. `PipeType` has extra optional fields `soakLphPerM`, `kFactor`, `drawM`. Ports use parts-builder's shape `{name, role:'in'|'out', x,y,z, dir?}`; smart parts register through `setSmartWaterLookup` (done in smart.ts). Item.y (parts-builder) is honoured.
**API**: `connectPipe(g, from, to, kind?) -> Pipe` (mutates draft), `portEnd`, `flipPipe`, `retypePipe`, `deletePipe`, `addFitting`, `removeFitting`, `addDrippers`, `splitAtTee(g, pipeId, t, target?)`, `moveBend`, `insertBend`, `removeBend`, `setEnd`, `reattachPipes(g)`, `routeGround`, `pipeLength`, `pointAt`. Hydraulics: `solveNetwork(g, state)` with `state = { on: {[pumpOrValveOrTapId]: bool}, tapBar?, level?, valves? }`, `allOn(g)`; returns `flows` (L/min into each pipe), `pressures` (bar, `pipeId:from|to` and fitting ids), `deliveries` (L/min per bed/pot/tank/plant), `wasted`, per-pipe `pipes[id]` (velocity, emitted, delivers, evenness), `pumps[id]` (operating point), plain-English `warnings`, `converged`.
**How it works**: damped Newton on node heads (sparse min-degree solve), so tees, loops and several sources work. Pump = quadratic/linear curve from `PumpSpec`; tap = 3 bar fixed head (state.tapBar); tank/barrel outlets = gravity head from fill level (default 70%). Hazen-Williams per pipe + minor losses per bend/tee/valve + elevation. Pipes are ONE-WAY (from -> to): a flipped pipe carries nothing and a warning says "points the wrong way". Drip emitters are pressure-compensating (rated at >= 3 m head); drip/soaker flow is credited to the bed whose footprint the line lies in; hose/PVC ends are open orifices. Hose vs PVC vs soaker give different results (tests assert it).
**Tests**: 28 new (pipes 16, hydraulics 12): HW hand calc, hose vs PVC vs soaker, pump curve intersection, emitter counts, tee split, uneven drippers, can't-lift warning, wrong-way warning, reattach/detach. `pnpm test` (88 pass), `npx tsc --noEmit -p .` clean, `pnpm build` passes.
**Screenshots** (`/tmp/claude-0/s/609852314683/scratchpad/shots/m2b/`): `b-glow-sources.png`, `c-glow-targets.png` (connect flow), `d-hose.png` (hose tap -> bed), `e-drip-selected.png` (drip line from pump in tank along a bed, selected, inspector + bend handles), `f-flipped.png` (flipped pipe with wrong-way warning).
**Open issues / notes**: (1) 2D view renders blank in headless Chrome even without pipes (pre-existing, not investigated), so pipes were only checked in 3D. (2) Destination = another pipe (merge) is not supported; instead a pipe can be a *source*: tap a pipe while connecting to branch off it (adds a tee). (3) Hand valve open/closed lives in `state.valves`, there is no UI toggle yet; smart `valve-solenoid` opens when `state.on[id]` is true (M3 engine should feed that). (4) Pipe drawing is exaggerated for visibility (`drawM`). (5) Flow numbers are steady-state; tank level is a state input, not simulated. (6) Real clicks on glow markers/pipes were only tested via `window.__connect.pickItem` (dev helper) plus the UI buttons, not by Playwright mouse clicks on the canvas; bend-handle dragging is untested visually.

### parts-builder: M2a smart parts (2026-12-12)
**Built**
- `src/catalog/smart.ts`: 23 `SmartPart`s (boards: Uno, ESP32 DevKitC, Pico 2 W, Pi 5, Pi 4; sensors: soil, DHT22, SHT45, BH1750, float, ultrasonic level, pH, EC/TDS, water temp, rain; water: submersible pump, inline pump, solenoid valve, air pump + stone; lights: LED bar; power: relay, MOSFET driver, 12 V PSU, buck, weatherproof box). `getSmart`, `smartParts`, `SMART_GROUPS`. Registers water ports/pump specs with `setSmartWaterLookup` (water-builder's contract). `Item.thing` of a placed smart part = `SmartPart.id` (not the catalog id); `getSmart(id).catalogId` gives the parts.ts/boards.ts id.
- New catalog parts in `parts.ts`: `dht22`, `yl-83-rain`, `pump-diaphragm-12v`, `enclosure-ip65`. Pi 4/5 already existed with a 40-pin header.
- `src/lib/mount.ts`: `validSpots`, `snapToSpot` (returns `{ok,spot}|{ok:false,reason}`, options `ignore/maxDist/strict`), `whyNot`, `spotWorld`, `portWorld`, `itemsFor`, `placeSmart`, `moveSmart`, `freeGroundNear`. All mount rules from the brief are data on `SmartPart.mount` (`MountRule`). 29 tests in `mount.test.ts`, 5 in `kits.test.ts`.
- 3D: `PartModel.tsx` (all non-board models), `BoardModel.tsx` (extruded PCB, headers with pins, USB/jacks, chips, to real mm sizes), `wokwiTexture.ts`.
- UI: "Smart parts" tab (circuit icon, group chips, picture grid), pulsing green rings plus label at every valid spot while placing or dragging, red ghost plus reason for an invalid place, Inspector for smart parts (picture, name, one-sentence purpose, what it measures/does, "Connected to <board>" or "Not connected to a board yet" by walking `garden.wires`, Turn, Delete), boxes and tanks list the parts inside as buttons.
- Kits: `src/lib/kits.ts` (`applyKit(draft, 'auto-water'|'light'|'watch-tank', targetId)`, `KITS`, `kitsFor`). Inspector buttons: "Auto-water this bed/pot", "Light this bed/tent", "Watch my tank". Auto-water adds a clear tank (or reuses one within 3 m), pump on the tank bottom, soil sensor, box with ESP32 plus relay, calls `connectPipe` pump to bed, sets `watering='auto'`, records an intent. Adding a kit = one function plus a `KITS` entry.

**Wokwi art**: works. `@wokwi/elements` (MIT) is installed; `wokwiTexture.ts` mounts the Lit element off-screen, copies its shadow-root SVG plus adopted CSS into a standalone SVG, rasterises it via `<img>` to a canvas, and returns a `CanvasTexture`. Real artwork is used for the Uno (`wokwi-arduino-uno`), ESP32 (`wokwi-esp32-devkit-v1`, the closest they have to the DevKitC, 30-pin) and DHT22. Pico 2 W and Pi 4/5 have no Wokwi element, so they are detailed geometry only (castellated pads, RP2350, wireless can, 2x20 header, USB/Ethernet blocks). The JSN-SR04T and soil probe are geometry.

**Files**: new `src/catalog/smart.ts`, `src/lib/{mount,kits}.ts` (+tests), `src/components/scene/{PartModel,BoardModel,wokwiTexture}.ts(x)`. Edited (small): `model/garden.ts`, `catalog/parts.ts`, `lib/layout.ts` (`sizeOf` knows smart parts), `lib/placement.ts` (`Placing` gains `{kind:'smart'}`), `lib/store.ts` (`Tab` gains `'smart'`), `GardenCanvas.tsx`, `ThingModel.tsx`, `ThumbFactory.tsx`, `Sidebar.tsx`, `Inspector.tsx`, `GardenApp.tsx` (placing bar text), `public/credits.json`, `package.json`.

**Contract changes**: `Item.y?: number` (height above parent base or ground), `Garden.intents?: {id,kind,target?,items,at}[]` (both optional). `Spot` has extra optional `h` (stake height) and `box` (an enclosure is added first). `Placing` union has `smart`. Children of a thing: plants render at the parent's plant surface; smart children render at `Item.y` from the parent's base.

**Behaviour notes**: tank/barrel/bucket turn see-through when selected (or a part inside is selected) and hold smart parts; the 'clear' look always shows them. A black tank with a pump stays opaque until selected. The enclosure walls are tinted translucent so boards show from low angles.

**Screenshots** (`/tmp/claude-0/s/609852314683/scratchpad/shots/m2a/`): `thumbs-Boards|Sensors|Water|Power.png` (the sidebar pictures; `1-smart-tab.png` is the tab), `2-placing-pump-spots.png` (glowing spot with label), `3-pump-in-tank.png` + `3z-crop.png`/`3-pump-in-clear-tank.png` (pump, pH probe, float, level sensor visible in a clear tank), `4a-placing-soil.png`, `4z-soil-zoom.png` (soil sensor), `5b-board-box-new.png` (auto box beside tank), `5-board-in-box.png` + `5z-crop.png` (Uno, relay, PSU in the box), `6-auto-water-kit.png`, `6a-inspector-bed.png`, `8-everything.png`. I did not screenshot the Light-tent and Watch-tank kits (covered by unit tests), nor the red-ghost drag state or the Lights tab thumbnail.

**Checks**: `pnpm test` 88 pass, `npx tsc --noEmit -p .` clean, `pnpm build` passes.

**Open issues**
- 2D view renders only a blank background in my runs even on the stock backyard template (no console error; I did not investigate, it looked unrelated to my changes, please verify).
- The camera is far for tiny parts: part spots are small rings from the default view; there is no "zoom to spot" yet.
- Rotated hosts: ground spots beside a host use its footprint, tested only with 0 and 90 degrees.
- Sidebar thumbnails render one at a time (several seconds each under software GL) and are cached in localStorage; a thumb cached before artwork loads would stay art-less (I wait for the art before capture).
- Dragging a smart part near plants in a pot is by nearest spot, no free placement within a bed.
- No wires yet (M2c): the Inspector's "connected to" reads `garden.wires`, so it shows "Not connected" until then.
