# Block generators

One block program, several outputs. All of them read the same Rule IR (`src/engine/rules.ts`, the reference semantics):

| Generator | Output | Runs in |
|---|---|---|
| `../toRules.ts` | `Rule[]` | the simulator's rule runner (default, beginners) |
| `arduino.ts` | Arduino C++ `.ino` (Uno, ESP32) | avr8js in Play for the Uno; exported `.ino` for both |
| `micropython.ts` | MicroPython `main.py` (Pico, ESP32) | rp2040js in Play for the Pico; exported for both |

`codeFor(garden, boardId, { lang })` is the one call the UI and the emulator use: it returns the user's hand-edited source
(`program.source[key]`, see `sourceKey`) or the generated code, plus the resolved hardware (`hw.ts`: pins from the wiring
bench, per-part sensor and relay details) and plain-English issues. Emulator side: `src/engine/emu/` (`prepare.ts` builds the
programs for Play, `hub.ts` runs them inside the engine step). Snapshots of every kit and recipe are in `__snapshots__/`;
`pnpm test -u` after an intentional generator change.

## Contract

A generator is a pure function of the **serialised workspace** (`WorkspaceJson`, `Blockly.serialization.workspaces.save`)
plus the garden (to know which board pin each sensor/actuator uses, via `src/lib/wiring`). Never read the DOM, so
generators can be unit tested. See `index.ts` for the `BlockGenerator` interface and `GENERATORS` registry.

- Our blocks (`rw_*`, ids in `../types.ts` `B`) map 1:1 to Rule IR parts; a firmware generator may walk the
  workspace directly or compile the Rule IR (`toRules`) and emit the loop from that. The reference semantics
  are in the header of `src/engine/rules.ts`; firmware must match them.
- Stock Blockly blocks (Logic, Numbers, Memory: `controls_if`, `math_*`, `variables_*`) are the "Advanced"
  blocks. They are stored but skipped by `toRules`; the real-code generators are where they come alive
  (Blockly ships Python and JavaScript generators; C++ needs a small `CodeGenerator` subclass).
- The editor shows generated code side by side in Advanced mode (`garden.program.mode === 'code'`);
  hand edits go to `garden.program.source[boardId]`.
