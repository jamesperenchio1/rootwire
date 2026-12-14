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

### Simulation engine contract (M3a, engine-builder)
Code: `src/engine/*` (pure TS, no DOM, runs in a Worker), UI store `src/lib/sim.ts` (`useSim`). Types: `src/engine/types.ts` (`Snapshot`, `ItemState`, `Gauge`, `SimEvent`), IR: `src/engine/rules.ts`.

**Store (`useSim`)**: `load(garden, opts?)`, `play(speed?)`, `pause()`, `toggle()`, `setSpeed(s)`, `reset()`, `setTime(ms)`, `poke(itemId, patch)`, `setRules(rules)`, `stop()`; state `ready, running, speed, snap?: Snapshot, log: SimEvent[] (newest last, capped 300), error?, mode`. Speeds: `1 | 60 | 3600 | 86400` (= sim seconds per real second: real time, 1 min/s, 1 h/s, 1 day/s; `SIM_SPEEDS` lists labels). `load` takes `LoadOptions { seed?, startMs?, weather?: { hourly?: HourlyWeather, days?: DailyWeather[] }, options?: { gardener, gardenerHour, noise }, rules?, levels? }`. Re-call `load` after the garden is edited (state restarts). Tests: `makeSim({ sync: true, manual: true })` + `tick(ms)`.
Weather: pass `hourly` (Open-Meteo hourly arrays: `{ startMs, tempC[], rhPct[], rainMm[], cloudPct?[], windKmh?[], et0Mm?[] }`) or the daily forecast already cached by `climate.ts` (`days: Day[]` is structurally accepted); with neither the engine makes typical weather from latitude and date. Garden `place.timezone` sets the clock.

**Snapshot** (`~100 ms of wall time`, plain JSON, small): `{ v:1, time (UTC ms), clock 'HH:MM' (local), date, day (sim days since start), speed, running, weather {tempC, rhPct, rainMmH, cloud 0..1, windKmh, solarWm2, et0MmH, isDay, sunElevation, sunAzimuth, source}, items: Record<itemId, ItemState>, flows: Record<pipeId, L/min>, events: SimEvent[] (new since last snapshot), gauges: Gauge[], warnings: string[], totals {mainsL, rainL, runoffL, pumpedL, energyWh, cropG, harvested}, steps }`. `totals.cropG` is the fresh crop standing on the ripe plants right now (grams, what a harvest would pick); `totals.harvested` is the number of pickings recorded in `garden.harvested` (the sim never edits the garden, so this is read from the garden the world was built from).
`ItemState` (only the fields that apply are present): soil bed/pot `moisture` (0..100, ~10 wilting point, ~70 field capacity, 100 saturated), `waterL`, `puddleL`, `ppfd`; tank/barrel/DWC bucket `level` (0..1), `volumeL`, `ec`, `ph`, `tempC`, `puddleL`; plant `wilt` (0 fine .. 1 wilted), `growth` (0..1, same scale as `growthOf`), `health`, `stage`, `yieldG`, `dead`, `problem` (plain words); pump/valve/light/air pump `on`, `duty` (share of the step on), `flowLpm`, `burnt`; light `ppfd`; relay `on`/`duty`; board `powered`, `pins` (name -> 0..1); PSU `amps`/`maxAmps`; tap `on`; sensor `value`+`unit` (+`value2`/`unit2` for temp+humidity), `status` ('ok' or why there is no reading), `fault`; tent/greenhouse `tempC`. `Gauge` = `{ item, label, value, unit?, frac?, tone: 'ok'|'low'|'high'|'bad' }` for floating labels (every sensor and tank). Use `flows[pipeId] > 0` to animate water; pump on-ness is `items[id].on`.
`ItemState.yieldG` (plant) is fresh grams standing on that plant: 0 at sowing, rising with `PlantState.harvestG` and saturating at the catalogue `yieldG` (`world.ts: readyGrams`, biomass × harvest index, first 5 % of the plant is not crop). Harvesting is a **garden edit**, not a sim action: `schedule.ts: pickPlant(garden, itemId, grams)` (called inside `useGarden.edit`) appends `{ id, itemId, plantId, g, at }` to `garden.harvested`, removes an annual's item (a perennial keeps its item and restarts its cycle), and prunes `garden.done` older than 30 days.
**SimEvent**: `{ seq, t, clock, day, text (plain English), tone: 'info'|'good'|'warn'|'bad', item? }`, e.g. "Submersible pump ran 20 s (2.7 L) — Raised bed 1 moisture 22% → 25%.", "Water tank is low (12%). Time to refill it.", "3 tomato plants in raised bed 1 are wilting: soil too dry.".

**Worker protocol** (`engine/worker.ts`, types `ToWorker`/`FromWorker`): in: `load{garden,...LoadOptions}`, `play{speed?}`, `pause`, `setSpeed{speed}`, `setTime{ms}` (forward simulates the gap, backward restarts there), `poke{id,patch}`, `rules{rules}`, `reset`, `snapshot`; out: `ready`, `snapshot{snap}`, `error{message}`. `Poke` (control.ts): `on: true|false|null` (force a pump/valve/light/tap by hand; null gives control back), `level`, `fault: 'stuck'|'dead'|'drift'|'noisy'|null` (sensors), `fill` (0..1 tank/bucket), `moisture` (0..100 bed/pot), `repair`; special ids `'@weather'` `{rainMmH, tempC, rhPct, cloud, hours}` (override for N hours, default 3) and `'@options'` `{gardener, noise, gardenerHour}`.

**Rule IR** (`src/engine/rules.ts`, JSON, fully documented in the file header). `Rule = { id, name?, enabled?, board?, when: Trigger, if?: Condition[], do: Action[], cooldownS? }`.
`Trigger`: `{type:'sensor', sensor:Ref, op:'<'|'<='|'>'|'>='|'=='|'!=', value, release?}` | `{type:'time', at:'HH:MM', days?}` | `{type:'every', everyS}` | `{type:'window', from, to}` | `{type:'start'}` | `{type:'always'}`. `Ref = { item: itemId, channel? }`; channels: soil `moisture`; DHT22/SHT45 `temperature`,`humidity`; light `lux`; float `level` (1 = water above the low mark, 0 = low); level sensor `percent`,`distance`; pH `ph`; EC `ec`; water thermometer `temperature`; rain `rain`,`raining`. `Condition`: `{kind:'sensor',sensor,op,value}` | `{kind:'time',from,to}` | `{kind:'not',cond}` | `{kind:'any',conds}`. `Action`: `{do:'run', target:Ref, forS, level?}` (timed, exact even at fast speeds) | `{do:'on'|'off', target}` (latched) | `{do:'hold', target}` (on while trigger and conditions hold) | `{do:'notify', text, tone?}`.
Where rules live: `garden.program.blocks['@rules'] = { rules: Rule[] }` (or `blocks[boardId] = { workspace?, rules }`). `collectRules(garden)`, `setRules(draftGarden, rules)`. With no rules anywhere, `defaultRules(garden)` builds them from `garden.intents` (auto-water -> "when soil < 35% run the pump N s, cooldown 10 min", or a 07:00 timer if the kit had no soil sensor; light -> 06:00-22:00; watch-tank -> notify when low). Helpers for kits/Blockly: `autoWaterRules`, `lightRules`, `watchTankRules`. Safety built in: pumps/valves are cut after 30 min of continuous running; a dead/unreadable sensor makes its triggers false.

**Electronics rules of the road** (so wiring and kits behave): wires are read pin-exact (names as in `catalog/parts.ts`/`boards.ts`). A pump runs only if + and - reach a supply (`V+`/`V-` of a PSU, or `OUT+`/`OUT-` of a buck fed by one) and every relay (`IN` from a board GPIO, `VCC` ≥ 4.5 V, `GND` shared with the board) / MOSFET in between is closed; fuses count as plain wire. Sensors need VCC in range, GND shared with the board, and their signal pin on a capable board pin (analog needs an ADC1 pin, not input-only is fine for sensors; ADC2 pins fail while Wi-Fi is on). Items with no wires at all use logical links (kit intents, else the nearest board within 25 m). Wrong wiring produces plain-English `warnings` and events ("Pump is wired backwards", "always on", "supply overloaded", "burnt out"). Boards are assumed USB powered, supplies plugged in.
**Determinism**: same garden + `seed` + `startMs` + same pokes = same run (sensor noise is a hash of seed, item, step). Plants of one kind planted the same day in one bed are simulated as a cohort (one state, many plant items) so farms stay fast; each item still gets its own snapshot entry (wilting is staggered slightly per plant).
**Notes for others**: `engine/worker.ts` sets `globalThis.process = { env: {} }` because `lib/hydraulics.ts` reads `process.env.HDBG` (M2b: guard that read with `typeof process !== 'undefined'` if the file is ever edited). The sim never edits the garden; it reads `items`, `pipes`, `wires`, `program`, `intents`, `soil`, `place`.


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

### engine-builder — M3a (world engine)
Done: `src/engine/*` (world, step, weather, soil, plants, electronics, rules, events, snapshot, control, runner, worker) and `src/lib/sim.ts` (`useSim`). Contracts are in "Simulation engine contract" above. Tests: `src/engine/engine.test.ts` (32) and `sim.test.ts` (9), covering soil dry/wet, tank to pump to bed mass balance (within 1%), rain filling, wilt/recover, rule fires pump, relay chain, determinism, safety cut-off, farm 30 sim days in about 0.5 s.
Notes: no pre-existing file was changed, including `garden.ts`; rules are stored in `program.blocks['@rules']`. `lib/hydraulics.ts` reads `process.env.HDBG` (worker shim in `engine/worker.ts`). Kit default pipe `drip-16` delivers little to the bed, so default auto-water runs are long (up to 600 s). Some kits skip the soil sensor, so a 07:00 timer rule is used. `Rule.board` is informational only. Virtual gardener on by default (`poke('@options',{gardener:false})`). Re-`load` after garden edits (no hot-swap). Fuses count as wire (no blow model). Worker verified by build bundling only, no worker-message test.

### wiring-builder — M2c (wiring bench, auto-wire, 3D cables)
**Built**
- `src/lib/wiring/`: `circuit.ts` (garden to Circuit view, board assignment), `netlist.ts`, `erc.ts`, `autowire.ts` (ported from growflow sim logic, no imports from it), `apply.ts` (`autowireGarden(g, boardId)`, `pruneWiring`, `clearWires`, helpers placed by the mount solver), `checks.ts` (`checksFor`, `applyFix`, plain-English problems with one-tap fixes), `pins.ts` (friendly pin names, wire colour convention), `route.ts` (3D cable paths), `index.ts`.
- `src/components/bench/` (Bench, PartCard, ChecksPanel, arrange, geom, curve, wokwiMap): full-screen "Wire it" overlay, real Wokwi art for Uno, ESP32, DHT22, HC-SR04 (others get drawn cards), drag or tap-tap wires, wire popover (recolour/delete), pin hover names, auto layout + drag, Auto-wire/Undo/Tidy/Fit/Remove-all, checks panel with "All good", mobile bottom sheet.
- `src/components/scene/Cables.tsx`: tube cables with sag; long runs drop to the ground and run along it.
- Kits (`src/lib/kits.ts`) now call auto-wire for their board. Inspector "Connected to" now reads real wires; smart-part Inspector has a "Wire it" button.
**Engine compatibility**: auto-wire output follows the engine rules (relay IN from a GPIO, VCC from 5V, GND shared; PSU V+ -> fuse -> COM, NO -> pump +, pump - -> PSU V-; sensors on VCC and shared GND, analog on ADC1). `src/lib/wiring/sim.test.ts` applies the auto-water kit, runs the engine, and asserts the pump runs with zero electronics warnings.
**Contract changes**: `garden.ts` `Item.params?` (optional record, used for I2C addresses); `SmartPart.helper?`; new catalog part `fuse-12v-inline` and 4 hidden helper smart parts (pull-up, gate resistor, diode, fuse); `store.ts` gains `bench`, `openBench`, and `edit()` calls `pruneWiring`; Sidebar hides helpers; GardenApp mounts `<Bench/>` and ignores shortcuts while it is open; `<Cables/>` added to GardenCanvas. `Wire` schema unchanged. Dev helper `window.__wiring`.
**Tests**: autowire 14, checks 10, route 5, sim 1. `pnpm test` (159), `npx tsc --noEmit -p .`, `pnpm build` all pass.
**Screenshots** (`/tmp/claude-0/s/609852314683/scratchpad/shots/m2c/`): `2-bench.png`, `4-checks.png`, `7-hover.png`, `8-autowired.png` (All good), `10-bad-wire.png`, `12-phone.png`, `13-phone-checks.png`, `14-3d-overview.png`, `15-3d-cables.png`, `16-3d-box.png`.
**Open issues**: wires can cross Wokwi art; only 4 parts have Wokwi art (Pico/Pi use drawn cards); no AC/mains auto-wiring (gives an "electrician" note); only a 12 V PSU exists; 3D cable routes through tanks/boxes are approximate; helper parts get default box models in 3D; with several boards, parts go to the nearest board; one pre-existing `console.warn` in `bench/geom.ts` if Wokwi art fails to load.

### qa-builder: M1 + M2 mouse-driven QA (2026-12-12)
**Method**: real Playwright mouse and keyboard at 1440x900 and 390x844 (touch). A dev hook `window.__three()` (R3F state, set in `CameraHold`) and `window.__lib` (`worldPos, sizeOf, validSpots, spotWorld, portWorld, pointAt`) let the tests turn world points into screen pixels, then click them with the mouse. Run everything with `pnpm e2e` (app on `BASE`, default http://localhost:3300), or one flow: `node e2e/<name>.cjs`. Flows: `onboarding, view2d, plants, smart, water, kit, edit, phone` (`e2e/lib.cjs` holds helpers, `e2e/all.cjs` runs them). Shots: `/tmp/claude-0/s/609852314683/scratchpad/shots/qa/`.

**Root cause of the blank 2D view**: the scene fog. 2D puts the orthographic camera 100 m up, and the fog starts at `span*2+8` m and ends at `span*7+40` m, so the whole ground sat inside the fog and rendered as one flat fog colour. Fix: fog only in 3D (`GardenCanvas.tsx`). Verified on backyard, balcony, farm (`2d-*.png`, and `view2d.cjs` samples the canvas for flat colour).

**Bugs found and fixed**
- 2D blank (above).
- Beds & pots / Hydro / Water / Build sheets could not scroll, so bottom tiles (e.g. "Raised bed") were unreachable on a phone: the tile grid had no height limit (`Sidebar.tsx`).
- Phone: picking a tile left the sheet covering the garden, so you could not tap it. The sheet now folds away when you pick something (`usePick` in `Sidebar.tsx`). The picker sheet and the Inspector no longer show together (`store.ts` `select`/`openTab`). The Inspector covered the Plants sheet before.
- Phone: sheets overlapped the tab bar by 5 px (now `bottom-[4.1rem]`, also for Inspector/PipeInspector).
- Phone tap targets were 22-36 px (3D/2D, undo, settings, close buttons, chips, sliders, info buttons, sheet buttons). Now at least 40 px via `globals.css` plus small component edits. `phone.cjs` checks this on every tab, the Inspector and Settings.
- Phone: placing bar and toast wrapped into 3-line pills and the toast covered the Inspector's Delete button. Bars are now width-capped and rounded-3xl; toast sits at the top on phones.
- Red "can't go here" ghost label for smart parts rendered as a one-word-per-line column (`GardenCanvas.tsx` `SmartGhost`).
- Pipes were 4 px thick and nearly impossible to click: added an invisible fatter hit tube (`Pipes.tsx`). Clicking a pipe with the mouse now selects it.
- Next dev badge sat on the phone tab bar: `devIndicators: false`.
- Plant tile names were cut off ("Tomato (indeter...") now two lines.
- `hydraulics.ts` guarded `process.env` (asked by commander).

**Zoom to spot** (`ZoomToSpots` in `GardenCanvas.tsx`): when you pick a smart part and its glowing spots are under 16 px on screen, the camera eases (0.9 s) toward the nearest cluster of spots, only ever closer, never closer than 1.1 m. Any pointer-down or wheel on the garden stops it. Verified with the submersible pump (`smart-desktop-3-hover-spot.png`).

**Works (all green in `pnpm e2e`)**: onboarding keeps the location when choosing kind or "Start with an example"; tomato into a bed (spaced, not overlapping); tomato on bare ground makes a patch; pump with no tank gives a red ghost and the toast "Pumps go in a tank. Add a water tank first."; pump click on the glow lands in the tank bottom; Connect water tap -> bed; click pipe; flip, hose, tee, undo/redo, delete, Delete key; "Auto-water this bed" (tank + pump + sensor + box + pipe, looks right, `kit-desktop-3-close.png`); drag, R, Esc, Delete, undo.

**Open / not fixed**
- Phone top bar has no Redo and no Now/Grown toggle (no room). Undo exists.
- "Auto-water this bed" stays offered after it ran, so a second tap adds a second set.
- A pale-blue rectangle showed over the sky in phone screenshots when the Inspector opens (full-page screenshot only, gone after a repaint, looks like a headless compositor artifact, not reproduced in a clip screenshot taken later). Worth a look on a real phone.
- play-builder's "Play your garden" button covers the bottom of phone sheets/Inspector (messaged them).
- Dragging picks the item up under the pointer on the ground plane, not at its own height, so the grab point shifts a little for tall items.
- Plant thumbnails/photos need Wikipedia, which is not reachable in the test sandbox (placeholders only).
- `pnpm build` not run while the dev server is using `.next` (would clobber it); `pnpm test` 159 pass, `tsc` clean.

### blocks-builder: M3c (puzzle-block brains, Blockly to Rule IR)
**Built**: `blockly` 13.5.1 (Apache-2.0, client only via dynamic import). Pure logic in `src/lib/blocks/` (no Blockly import, unit tested): `types.ts` (block ids `B`, serialised-workspace types), `parts.ts` (sensor channels + switchable parts from the garden, plain names, "Soil in Raised bed"), `toRules.ts` (workspace JSON -> `Rule[]` + friendly `issues`), `fromRules.ts` (`Rule[]` -> workspace JSON; ids/names/`level`/`maxRunS`/odd weekdays ride in block `data`, so the round trip is exact), `say.ts` (plain-English read-back), `validate.ts` (wiring/missing part/impossible number/loose block warnings), `recipes.ts` (5 recipes, plain "Needs ..." + kit button when parts are missing), `program.ts` (load/save in `garden.program.blocks[boardId] = { workspace, rules }`; first open seeds from `defaultRules`/stored rules; `brainBoardFor`), `generators/` (README + `BlockGenerator` interface + registry, hook for M4 Arduino/MicroPython).
UI `src/components/blocks/`: `BrainEditor.tsx` (right panel on desktop so the garden stays visible, full screen on phone; Simple / All blocks toggle, Recipes drawer, undo/redo, Try it = `startSim(3600)`, read-back + warnings + live "Happening now"), `BlocklyView.tsx`, `blocks.ts` (garden blocks: When sensor/time/every/between/start/always; Check and/time/only-if/not/any-of; Do run/turn/keep on/tell me/wait), `toolbox.ts` (side tabs When, Check, Do, Time; All adds Logic, Numbers, Memory = stock Blockly blocks, labelled "Advanced: needs real code mode", saved but skipped by `toRules`), `theme.ts` (Zelos renderer, paper `#FBF7EE`, 2px ink, Bricolage, coloured icon chips), `icons.ts` (Phosphor, MIT).
**Shared-file edits**: `store.ts` (`brain`, `openBrain(boardId?)`, `closeBrain`), `GardenApp.tsx` (renders `<BrainEditor/>`, key handler ignores keys while the editor is open), `Inspector.tsx` ("Make it smart (puzzle blocks)" on boards and on boxes holding a board; "Brain" button in the kit-done row of beds/pots/tents/tanks), `Sidebar.tsx` (same button at the top of the Smart parts tab when a board exists).
**Behaviour notes**: every change (350 ms debounce) goes through `useGarden.edit` (undo works) and `useSim.setRules` if a sim is live (PlayBar then also reloads the world). Sensor hold rules get a small gap (`release`) so fans do not flicker. Dropdowns are filled from the garden; a part that was deleted stays selectable as "A part that was removed" and gets a warning. No Garden schema change.
**Open issues**: "Fan when hot" needs a part named fan: there is no fan smart part yet (the recipe says so). Time fields are hour + minute dropdowns (5-minute steps; other minutes are kept). The Memory tab uses Blockly's stock variable dialog (browser prompt). No code side-by-side view yet (M4). Blockly bundle is big (~1 MB) but only loads when the editor opens.
**Tests**: `src/lib/blocks/blocks.test.ts` (26: round trip of every block type, issues, kit seeding, save/load, recipes, validation). E2E `e2e/blocks.cjs`. Screenshots in `/tmp/claude-0/s/609852314683/scratchpad/shots/m3c/`.

### play-builder — M3b (press play)
**Built**: `src/lib/play.ts` (`usePlay`: snapshot mirror that survives re-loads, feed open state, `flyTo`, gardener flag; `startSim/reloadSim/stopSim/resetSim`; dev helpers `window.__sim`, `__play`, `__startSim(speed, startMs)`), `src/components/play/{PlayBar,EventFeed,LiveStats}.tsx`, `src/components/scene/{SimFx,Gauges}.tsx`, `e2e/play.cjs`.
- **Play bar**: phone docks under the top bar (bottom is rail + sheets; hidden while placing/connecting); desktop bottom centre, event feed above it (shifts left when the brain editor is open). Play/Pause, speed pills, clock/date/day, weather chip, What-if menu (rain, 2-day heatwave, refill tanks, virtual gardener on/off), Start again, Stop (back to planning). Pressing Play loads the garden with the cached climate days and starts at the store's speed. Editing while playing re-loads after 700 ms from the same moment (`startMs = snap.time`) and keeps speed/paused; moisture and tank levels restart.
- **Feed**: newest first, tone colours/icons, warnings on top, collapsible; tapping an event with an item selects it and flies the camera there. The list freezes while the pointer is over it so rows do not move under your finger.
- **3D** (all reading the snapshot inside `useFrame`, no React re-renders): water dashes riding pipes (speed from flow, one instanced mesh per flowing pipe), drops and splashes at drippers, hose sputter, sprinkler spray, soil skin pale/dusty to dark/glossy, puddle decals, tank/barrel/bucket water that follows `level` (tanks turn see-through while playing; `ThingModel` got a `live` prop that drops the fixed blue block), plants scale from sim `growth`, droop/lean/yellow with `wilt`, brown when dead (8 shared materials, so a farm stays cheap), trees scale + tiny lean; pumps vibrate, status LEDs plus halos that keep their pixel size, light bars get a lit face, a visible cone and a real spot light (first 4 only), boards show power and blinking pin LEDs, sun/moon/sky/fog from the snapshot, rain lines. Effects clock freezes while paused.
- **Gauges**: drei Html pills over each `Gauge` (value, unit, bar by tone), stacked when close, hidden when zoomed far out, nearest 5 on phones.
- **Inspector**: "Live now" card (moisture with words, level, running state, growth/health/wilt, sensor reading, power). Auto-water/Light/Watch kits now show "set up" instead of the button once their intent exists (QA note).
- **Shared edits**: `Pipes.tsx` exports `pipeCurve`; `GardenCanvas.tsx` (PlantNode/SmartBody wrappers, SimSun vs Sun, SimFx and Gauges, ThingFx); `ThingModel.tsx` (`live` prop on tank, barrel, bucket); `Inspector.tsx` (LiveStats, kit done state); `GardenApp.tsx` (`<PlayBar/>`).
- **Checks**: `pnpm test`, `npx tsc --noEmit -p .`, `pnpm build` pass. `node e2e/play.cjs desktop|phone` pass (pump run in the feed, flows > 0, bed moisture rises, gauges, event tap selects and shows live numbers, rain what-if, pause, stop). Shots in `.../shots/m3b/`: `{desktop,phone}-2-watering.png` (close frame mid-watering), `-3-feed-open`, `-4-event-fly`, `-5-rain`.
- **Notes for main**: (1) the kit's 60 L tank is drained in about 2 sim hours by the XL bed (+9 moisture points), so default auto-water on a big bed looks under-sized (tank, or drip-16 delivery). (2) A December start at 4 C kills tomatoes and beans by frost in a few sim days, which is realistic but a harsh first impression; consider starting plays on a mild spring day when no weather is loaded. (3) Not tuned: 60 fps on real GPUs (software GL only here), 2D view has no live effects (3D only), plants in a cohort share timing so they wilt as a group.

### code-builder: M4 (real code: Arduino and MicroPython generators, emulators, code view)

**Built**
- Generators (`src/lib/blocks/generators/`): `arduino.ts` (Uno, ESP32) and `micropython.ts` (Pico, ESP32) from the Rule IR, `hw.ts` (pins from `buildCircuit`, autowired clone for "(kit link)" parts), `codeFor.ts` (hand-edited `program.source` wins). Readable output: header with the rule sentences and wiring, `PIN_*` constants, settings, calibration, non-blocking `millis()`/ms timing, cooldowns, timers (NTP on ESP32/Pico W with `WIFI_SSID`, else counting from `BOOT_CLOCK`), safety cut-off, status line every 10 s. Per-part code: soil analog with calibration, rain, float switch with pull-up, DHT22 (inline reader on Uno, library on ESP32, `dht` module on MicroPython), BH1750, ultrasonic level; relay active-low/high from part data. Snapshot per kit x board/language and per recipe (`__snapshots__/`). Every recipe and "everything" garden is compiled with the real avr-gcc (Uno); ESP32 code is syntax-checked with g++ against stub headers; MicroPython with `py_compile`.
- Emulators (`src/engine/emu/`): `avr.ts` (avr8js: timers, ADC, ports, USART, DHT22 wire protocol), `rp2040.ts` (rp2040js + official MicroPython UF2, program pasted over USB CDC; paste echo is filtered out of serial), `bridge.ts` (engine to pins: soil volts, rain, float, DHT22; relay pin duty to actuator level), `hub.ts` (`EmuHub`, one per world, runs inside `step`), `prepare.ts` (`prepareEmu`: boards in code mode to programs, boot clock set to the world's local start time, plain-English fallback notes), `browserCompile.ts` (avr-gcc-wasm in a module Worker served from `/avr`), `build.ts`.
- Engine contract changes (surgical): `Snapshot.serial?`, `World.emu/serialOut`, `LoadOptions.emu/emuPrograms`, `step.ts` hook (only when `emu.enabled` and `dt <= 5`; overrides relay-driven actuator levels, other boards stay on rules), `runner.ts` (`EMU_MAX_SPEED = 1`: hub disabled above 1x, 50 ms steps while enabled, restart on reset/rewind), `worker.ts` (messages go through a promise queue; builds the hub), `sim.ts` (`useSim.serial`, capped 400 lines; builds the hub in sync mode), `play.ts` (`loadGarden`: prepares programs when `program.mode === 'code'`; `usePlay.emuNotes/emuBusy`).
- UI: `src/components/code/CodeView.tsx` + `highlight.ts` (own tokenizer, no dependency): colours, Copy, Download, language switch (ESP32), Edit (stores `program.source[key]`, shows "This is your own code now", "Back to blocks" deletes it), "Run this code in Play" checkbox (`program.mode`), emulator note, issues, Serial monitor drawer. `BrainEditor.tsx`: "Advanced: show code" pill (desktop: side by side, panel widens; phone: pill becomes Blocks/Code tab).
- Assets: `scripts/fetch-emu-assets.mjs` (copies the AVR compiler to `public/avr`, downloads MicroPython `RPI_PICO-20260406-v1.28.0.uf2` to `public/emu`; fails soft; hooked to `assets/predev/prebuild`; both dirs gitignored). Credits in `public/credits.json` under `real-code`.

**Spike evidence (Uno)**: `@horang-corp/avr-gcc-wasm` 0.2.0 compiles a sketch to Intel HEX in the browser in about 1.35 s (5,988 bytes) and the real worker path works in the app (e2e: sketch compiled, pump ON line on the serial monitor). The hex runs in avr8js 0.21.1 at about 3.3x real time in plain node, so Uno code is real-time only. Pico: rp2040js 1.4.3 boots official MicroPython v1.28.0, runs the pasted program, GPIO/ADC bridge works; also real-time only (fallback to rules above 1x with a visible note).
**Licence flag for main**: the avr-gcc wasm tools (cc1plus, binutils) are GPL-3.0-or-later; avr-libc is BSD. Shipping them from `public/avr` needs a source offer, which conflicts with "MIT/Apache/BSD only". It is lazy (loaded only when an Uno runs in code mode), isolated in `public/avr`, credited, and removable: `ROOTWIRE_NO_AVR=1` skips it, then Uno code mode falls back to rules with "the code did not compile" and Download still works. Decision needed.

**Checks**: `pnpm test` 251+ pass, `npx tsc --noEmit -p .` clean, `pnpm build` passes. `node e2e/code.cjs` (desktop and phone): code view, edit warning, back to blocks, run Uno code, serial output. Pico verified once against the production build (serial "pump ON", status lines). Shots in `/tmp/claude-0/s/609852314683/scratchpad/shots/m4/`.
**Limits / open issues**
- ESP32 is not emulated (code is real, Play uses rules, UI says so). The Pico 2 W (RP2350) is run as an RP2040 Pico. BH1750, ultrasonic and light sensors are not emulated: such boards fall back to rules with a reason.
- Real code runs at 1x only. "Try it" in the brain editor plays at 3600x, so it uses rules; the code panel says so. Raising speed back to 1x resumes the emulator, but its own clock restarts from the compiled `BOOT_CLOCK` (the board "rebooted" at sim start), so timers can differ from the world clock after fast-forward.
- Editing blocks while code mode is on re-generates the code (unless hand-edited); Play re-loads the world after 700 ms like any edit, which recompiles the Uno sketch (about 1.5 s) and reboots the board.
- `public/avr` is 54 MB (gitignored, built at deploy).

## Track: tools, inventory, controllers (thread "Add hand tools, inventory and controllers")

Last updated 2026-12-14 05:55Z. Everything below is merged to main (last track commit bfb813f, rebased/merged with later main).

### Done
- Dosers (smart parts `doser-ph-down/up/nutrient`, catalog `src/catalog/smart.ts`), engine `src/engine/dosing.ts` pours generic products via `addProduct`/`syncMeters`. Recipes keep-ph / raise-ph / feed-ec in `src/lib/blocks/recipes.ts` (`doseRecipe`). BOM rows carry a `spec` (bom.ts, wiringDoc, ExportSheet).
- Hand tools: `src/lib/tools.ts` (15 tools, `useTools` store, persists `rootwire:tools`), hotbar + Inventory in `src/components/play/ToolBelt.tsx`. Keys: 1-9/0, [ ], F use, X put down, R pour size, Tab/I inventory. Meters have noise and pH-pen drift; bottles pour honestly (clamped to free space).
- Care: `src/lib/care.ts` prune/train/dig up/cutting/plant out; yield bonus via `careMul` in engine.
- Walk: ladders (`ladder` thing, climb by walking into one), crouch (C), no free flight (`src/lib/walk.ts`).
- Controller close-up `src/components/closeup/ControllerPanel.tsx`: live sensors, force switches, rules in plain English, type a rule in English (`src/lib/blocks/english.ts` `parseRule`).
- Tests: 610 unit tests + tsc were green at last full run.

### In progress
- /simplify cleanup pass over the above (findings gathered, applying the safe ones). Not started on anything risky.

### Next, in order
1. Finish /simplify fixes (DONE: ToolBelt uses `isTyping`, one shared `isReservoir` in smart.ts, unused DOSE_INFO.short removed). Remaining: dedupe `say`/Reading objects in tools.ts; drop dead `focus`/`back` orbit state in walk.ts/PovRig (bigger, check with rebuild thread).
2. More English rule phrasings (and/or conditions, "when the tank is low top up", pump on/off by name).
3. Hotbar polish (held-item visuals in first person, tooltips).
4. Cloud-save end to end test (BLOCKED on email confirmation, see below). Option: add Sign in with Google (Supabase Google provider, needs a Google OAuth client set up in the Supabase dashboard, then a button in `SyncPanel.tsx` calling `/auth/v1/authorize?provider=google`). Offered to James, not yet decided.
5. Parts list / wiring export of a finished plan: verify once more after the rebuild thread's UI changes.

### Known issues / risks
- walk.ts `stepPose` now applies gravity to every pose; anything that sets `pose.y` directly (tweens) is pulled to eye height next step. Not audited against all callers.
- `tools.ts` derives tank capacity as volumeL / level, which breaks on an empty tank (jug refuses). Better: expose capacity from the engine.
- Engine dosing target cache (`targets` WeakMap) does not invalidate if the garden is edited mid-run.
- `window.__tools` debug global is still exposed (used by e2e).
- /code-review was run; /simplify fixes still being applied.

### Cloud saves (BLOCKED on email confirmation, James said skip for now)
- Table `rootwire_gardens` with RLS exists on Supabase project ref `zlpnxnexlxdkhsygbtnr` (migration applied). Env `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY` set in Vercel (prod + preview); prod redeployed; anon REST returns 200.
- App only does email + password (`src/lib/sync.ts`, `SyncPanel.tsx`); no Google SSO.
- A test user was signed up but its email is unconfirmed (confirmation mail never arrived). To finish: confirm the email, or turn off "Confirm email" in Supabase Auth settings, then sign in on rootwire.vercel.app, save a garden, reopen in a fresh browser context. The Supabase project is shared with another app (pt_* tables): don't touch those.

### How to test
- `pnpm dev --port 3300`; `npx tsc --noEmit -p .`; `npx vitest run`.
- Browser: Playwright from repo node_modules, `CHROMIUM_PATH=/opt/pw-browsers/chromium NODE_PATH=$PWD/node_modules`; helpers `e2e/lib.cjs` (`open`, `openGarden`); globals `window.__garden`, `__walk`, `__tools`, `__sim`, `__play`.
- Push: `git pull --no-rebase origin main` then `git push origin HEAD:main`.
## Track: UX shell, start flow, menus, cabling, close-ups, units, tutorial (hydro pivot)

Updated 2026-12-14. Owner thread: "Rebuild as a lean hydroponics simulator". Goal from James: a lean hydroponics simulator for DIYers and farms (planner first, playable too, desktop only). No XP or money. Merge straight to main, no PRs. Pre-pivot app = commit 81d0e1e.

### Done (all on main)
- Archive of game layer (ambient sound, coach, play bar, autoplay) in `archive/` (excluded from tsconfig); slim `src/components/play/SimBar.tsx` replaces it.
- Zoom: `src/components/scene/SmoothZoom.tsx` (proportional wheel zoom toward cursor; OrbitControls has `enableZoom={false}`).
- Start flow: `components/garden/Onboarding.tsx` (system + space + size) -> `lib/builder.ts` opens HydroPanel/TentPanel preview (edit before placing).
- Menus: Systems, Crops, Plumbing, Electronics, Space (`Sidebar.tsx`, keys in `input/Keys.tsx` TAB_KEYS).
- Close-ups (Among-Us style full-screen panels): `components/closeup/CloseUp.tsx` + `lib/closeup.ts`. Plants (signs, grade, treatments), reservoirs (meter, dosing), devices/appliances (setpoint, maintenance), seed tray dome, controllers. Gauge green bands come from the crops fed.
- Cabling screen (2D bench): `components/bench/Bench.tsx` right-angle routing, tags C1.., cable schedule list, hover highlight.
- Hand-routed cables in 3D (commit daf473b): `Wire.clips` (optional) in `model/garden.ts`; `cablePath` routes through clips; `scene/Cables.tsx` (click cable = pick, click again = add clip, drag amber dot, double-click removes, "Tidy" clears). Click is routed via `clickCable()` from GardenCanvas's ground onClick (R3F only raycasts objects with handlers; see `noop` in Cables.tsx).
- Settings gear (Topbar): units, "Simulated world" (city/real weather, fault rate, tap water), Replay the quick tour.
- Units: `lib/units.ts` (fmtTemp/fmtVol/fmtFlow/fmtLen, `useUnits`). Engine and saved data stay metric.
- First-run quick tour (commit 59dd32f): `components/garden/Tutorial.tsx`, `lib/tutorial.ts`; ticks steps by watching state (build, run, tank close-up, cabling).

### In progress / next, in order
0. (James, 2026-12-14, do first, in this order) (a) DONE: export sheet already had parts+pins+wiring+sketches; added a hydro 'Nutrients, media and testing' group to `lib/bom.ts` (nutrients, pH adjusters, meters, net pots). (b) DONE: assistant action `BUILD_HYDRO` (method + sites/rows/length/spacing/flow/reservoir) in `lib/agent.ts`, prompt in `app/api/assistant/route.ts`, context now sends hydroMethods + space size; tested in `agent.test.ts`. (c) polish pass: first round DONE (start -> DWC/NFT preview -> place -> run -> inspect verified in browser; hydro panel + inspector now follow the unit switch). Still to polish: after Run the placed plants look empty/tiny at day 1 (they start from seed, consider starting as seedlings or showing planted markers); more unit spots; see 'Known bugs'. Original list: (a) parts list + wiring export from a finished plan (check `components/*/ExportSheet*` and `lib/` export code), (b) let the DeepSeek assistant (AgentPanel) design and place systems via the builder/template code, (c) full play-through polish pass in a real browser fixing rough edges everywhere. Update this file after each.
1. Finish unit conversion in: PipeInspector, Inspector (tank litres), PlantCard, PlantStatus, Today, ExportSheet, ToolBelt, SpaceTool labels.
2. Hand-routed pipes: pipes already have bends (drag yellow dots, click selected pipe to add one). Missing: wall/clip snapping and a Tidy button like cables.
3. Cables: also show clips in the 2D Cabling screen; some cables still route behind small boxes there.
4. Cleanup: delete dead orbit-focus code (walk.ts focus/back/angle, PovRig, GardenCanvas, WalkHud); one Esc/overlay stack; make top-up pH log-averaged in `engine/control.ts`.
5. Export: parts list + wiring diagram export polish; cloud account saves check.
6. Keep asking James design questions via the coordinator.

### Known bugs / rough edges
- Zoom-to-cursor can push the camera inside glass shells at high zoom (greenhouse/balcony); clicks then miss small things.
- Tutorial only shows after a garden exists; Escape does not deselect a picked cable (click empty ground does).
- Reservoir kinds come from `RESERVOIRS` in `catalog/smart.ts`; bucket/tower must stay listed there.

### How to test
- `pnpm test` (672 pass), `npx tsc --noEmit -p .`.
- Dev server: `pnpm dev --port 3300` (dies between turns; restart and poll `curl localhost:3300/garden`).
- Browser: Playwright with `executablePath: '/opt/pw-browsers/chromium'`, args `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`, run with `NODE_PATH=$(pwd)/node_modules`. e2e: `CHROMIUM_PATH=/opt/pw-browsers/chromium SHOTS=/tmp/shots node e2e/onboarding.cjs` (also smart, tent). Helpers in `e2e/lib.cjs` (`openGarden`, `clickWorld`, `toScreen`); `window.__three()`, `__garden`, `__template(kind)`.
- Push: `git fetch origin main && git merge origin/main && git push origin claude/project-thread-mkeffk:main` (James authorized merging to main).

## Track: 3D visuals and spaces (thread "Make plants, water and spaces look real")

### Done (all on main)
- Plant shader (`src/components/scene/plantGeo.ts`, `addLook`): veined folded leaves, symptoms (yellowing, burn, spots, mildew, pests, purple, bolt, wilt, rot, dead), growth unfold, training (tied/scrog/low-stress/topped) and pruning. Per-instance attrs aSymA..D; sim `signs` map through `src/lib/look.ts`. Gallery: `/look?plant=<id>&only=a,b`.
- Water: `scene/water.ts`, tank water tinted by EC/algae, flowing pipes go glassy with a water core (SimFx, Pipes).
- Spaces: `src/lib/space.ts`, `scene/Space.tsx`, `SpaceTool.tsx`, `garden/SpacePanel.tsx`. Room/warehouse/greenhouse/outdoor, draw walls, doors, windows, roller doors. `spaceOf` is cached so legacy gardens keep stable wall ids.
- Light map: `src/lib/lightmap.ts`, `scene/LightMap.tsx`, `garden/LightLegend.tsx`.
- Appliance models: `scene/Appliances.tsx` (dehumidifier, humidifier, AC, heater, fan, seed tray with dome from the sim).

- Roots (`scene/Roots.tsx`): white root mass in DWC buckets and along NFT channels when you inspect them; turns slimy brown from sim root-rot / pathogen (`useSick` in ThingModel). NFT film now also shows while the sim runs.
- Light map takes any number of lamps (lamp data in a float texture, up to 2048).

### In progress / next, in order
1. Roots in bato buckets, towers and soil pots (only DWC and NFT so far). 2. Seedlings/clones: plants in a seed tray use normal growth scale; no dedicated cutting model yet. 3. Light-map legend gradient stops do not match the shader ramp exactly.

### Known issues
- `e2e/kit.cjs` fails: the click lands on a kale plant standing on the bed (upstream layout), not a visuals bug.

### How to test
App on :3300, `node e2e/space.cjs`, `/look` gallery, `window.__look`, `window.__space`, `window.__three()`. Start sim at noon with `window.__startSim(1, Date.UTC(2026,5,21,10,0))`.
