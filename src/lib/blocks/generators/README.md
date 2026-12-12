# Block generators (hook for M4)

One block program, several outputs. Today there is one generator, `../toRules.ts`, which turns the saved
Blockly workspace JSON into the simulator's Rule IR. M4 adds the real-code ones next to it:

| Generator | Output | Runs in |
|---|---|---|
| `toRules` (done) | `Rule[]` (`src/engine/rules.ts`) | the simulator, beginners |
| `arduino.ts` (M4) | Arduino C++ sketch | avr8js (Uno), exported `.ino` |
| `micropython.ts` (M4) | MicroPython `main.py` | rp2040js (Pico), ESP32/Pico flash |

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
