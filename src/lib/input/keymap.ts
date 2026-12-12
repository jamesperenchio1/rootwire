/**
 * Every keyboard shortcut and mouse gesture in one list: the Keyboard shortcuts sheet reads it, and buttons
 * use `hint()` to show the key in their tooltip. (The handlers live in components/input/Keys.tsx.)
 */
export type Group = 'Select & edit' | 'Move & turn' | 'Copy & paste' | 'Camera' | 'Play' | 'Panels' | 'Mouse & touch' | 'Wiring bench'

export interface Shortcut {
  id: string
  /** key combos as shown to people, "Mod" = Ctrl on Windows/Linux, Command on Mac */
  keys: string[]
  label: string
  group: Group
}

export const SHORTCUTS: Shortcut[] = [
  // select & edit
  { id: 'undo', keys: ['Mod+Z'], label: 'Undo', group: 'Select & edit' },
  { id: 'redo', keys: ['Mod+Shift+Z', 'Mod+Y'], label: 'Redo', group: 'Select & edit' },
  { id: 'delete', keys: ['Delete', 'Backspace'], label: 'Delete the selection', group: 'Select & edit' },
  { id: 'escape', keys: ['Esc'], label: 'Cancel, close, then deselect', group: 'Select & edit' },
  { id: 'selectAll', keys: ['Mod+A'], label: 'Select everything', group: 'Select & edit' },
  { id: 'inspect', keys: ['Enter'], label: 'Zoom to the selection and open its card', group: 'Select & edit' },
  // move & turn
  { id: 'rotate', keys: ['R'], label: 'Turn 90° (also while placing)', group: 'Move & turn' },
  { id: 'rotateBack', keys: ['Shift+R'], label: 'Turn −90°', group: 'Move & turn' },
  { id: 'rotateFine', keys: ['Q', 'E'], label: 'Turn 15° left or right', group: 'Move & turn' },
  { id: 'nudge', keys: ['Arrows'], label: 'Nudge the selection one grid step', group: 'Move & turn' },
  { id: 'nudgeBig', keys: ['Shift+Arrows'], label: 'Nudge 10 steps', group: 'Move & turn' },
  { id: 'nudgeFine', keys: ['Alt+Arrows'], label: 'Nudge 1 cm', group: 'Move & turn' },
  // copy & paste
  { id: 'copy', keys: ['Mod+C'], label: 'Copy', group: 'Copy & paste' },
  { id: 'cut', keys: ['Mod+X'], label: 'Cut', group: 'Copy & paste' },
  { id: 'paste', keys: ['Mod+V'], label: 'Paste at the pointer', group: 'Copy & paste' },
  { id: 'duplicate', keys: ['Mod+D'], label: 'Duplicate next to it', group: 'Copy & paste' },
  { id: 'altdrag', keys: ['Alt+drag'], label: 'Drag a copy', group: 'Copy & paste' },
  // camera
  { id: 'pan', keys: ['W', 'A', 'S', 'D'], label: 'Slide the view (when nothing is selected)', group: 'Camera' },
  { id: 'panArrows', keys: ['Arrows'], label: 'Slide the view (when nothing is selected)', group: 'Camera' },
  { id: 'zoom', keys: ['+', '−'], label: 'Zoom in and out', group: 'Camera' },
  { id: 'frame', keys: ['F'], label: 'Frame the selection (or the whole garden)', group: 'Camera' },
  { id: 'home', keys: ['Home'], label: 'Reset the view', group: 'Camera' },
  { id: 'toggleView', keys: ['T'], label: 'Switch 3D and 2D', group: 'Camera' },
  { id: 'toggleGrowth', keys: ['G'], label: 'Plants now or fully grown', group: 'Camera' },
  // play
  { id: 'play', keys: ['Space'], label: 'Play or pause the garden', group: 'Play' },
  { id: 'speed', keys: ['1', '2', '3', '4'], label: 'Speed: real time, minute, hour, day per second', group: 'Play' },
  { id: 'speedStep', keys: ['[', ']'], label: 'Slower or faster', group: 'Play' },
  // panels
  { id: 'quick', keys: ['Mod+K', '/'], label: 'Search everything and start placing it', group: 'Panels' },
  { id: 'help', keys: ['?'], label: 'This sheet', group: 'Panels' },
  { id: 'tabPlants', keys: ['P'], label: 'Plants', group: 'Panels' },
  { id: 'tabBeds', keys: ['B'], label: 'Beds & pots', group: 'Panels' },
  { id: 'tabHydro', keys: ['H'], label: 'Hydro', group: 'Panels' },
  { id: 'tabWater', keys: ['I'], label: 'Water & pipes (irrigation)', group: 'Panels' },
  { id: 'tabBuild', keys: ['U'], label: 'Build (structures)', group: 'Panels' },
  { id: 'tabSmart', keys: ['C'], label: 'Smart parts (circuits)', group: 'Panels' },
  { id: 'tabToday', keys: ['Y'], label: 'Today', group: 'Panels' },
  { id: 'tabCycle', keys: ['Tab', 'Shift+Tab'], label: 'Next or previous panel', group: 'Panels' },
  { id: 'wire', keys: ['K'], label: 'Wire the selected board or part', group: 'Panels' },
  { id: 'connect', keys: ['N'], label: 'Connect water (pipes)', group: 'Panels' },
  // mouse
  { id: 'm-click', keys: ['Click'], label: 'Select. Click empty ground to deselect', group: 'Mouse & touch' },
  { id: 'm-shift', keys: ['Shift+click'], label: 'Add to or remove from the selection', group: 'Mouse & touch' },
  { id: 'm-box', keys: ['Drag on ground (2D)', 'Shift+drag (3D)'], label: 'Box-select', group: 'Mouse & touch' },
  { id: 'm-dbl', keys: ['Double-click'], label: 'Zoom to it (plants open their card)', group: 'Mouse & touch' },
  { id: 'm-right', keys: ['Right-click', 'Long-press'], label: 'Menu with everything you can do', group: 'Mouse & touch' },
  { id: 'm-drag', keys: ['Drag'], label: 'Move (snaps to the grid and to neighbours; hold Alt for free)', group: 'Mouse & touch' },
  { id: 'm-orbit', keys: ['Drag ground', 'Right-drag'], label: 'Look around (3D)', group: 'Mouse & touch' },
  { id: 'm-pan', keys: ['Middle-drag', 'Mod+drag', 'Two fingers'], label: 'Slide the view', group: 'Mouse & touch' },
  { id: 'm-wheel', keys: ['Wheel', 'Pinch'], label: 'Zoom toward the pointer', group: 'Mouse & touch' },
  { id: 'm-ring', keys: ['Drag the ring'], label: 'Turn the selected item (snaps every 15°)', group: 'Mouse & touch' },
  { id: 'm-handle', keys: ['Drag a handle'], label: 'Resize beds, rows, paths and fences', group: 'Mouse & touch' },
  // bench
  { id: 'b-wire', keys: ['Drag pin to pin', 'Tap, tap'], label: 'Make a wire', group: 'Wiring bench' },
  { id: 'b-del', keys: ['Delete'], label: 'Remove the selected wires', group: 'Wiring bench' },
  { id: 'b-box', keys: ['Shift+drag'], label: 'Box-select wires', group: 'Wiring bench' },
  { id: 'b-fit', keys: ['F'], label: 'Fit everything on screen', group: 'Wiring bench' },
  { id: 'b-zoom', keys: ['Wheel', '+', '−'], label: 'Zoom', group: 'Wiring bench' },
  { id: 'b-right', keys: ['Right-click a wire'], label: 'Wire menu: colour, remove', group: 'Wiring bench' },
  { id: 'b-esc', keys: ['Esc'], label: 'Cancel a wire, then close the bench', group: 'Wiring bench' },
]

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** "Mod+Shift+Z" -> "⌘⇧Z" on a Mac, "Ctrl+Shift+Z" elsewhere */
export function pretty(combo: string, mac = isMac()): string {
  return combo
    .split('+')
    .map((k) => {
      if (k === 'Mod') return mac ? '⌘' : 'Ctrl'
      if (k === 'Shift') return mac ? '⇧' : 'Shift'
      if (k === 'Alt') return mac ? '⌥' : 'Alt'
      return k
    })
    .join(mac ? '' : '+')
}

/** the first key of a shortcut, ready for a tooltip: `title={\`Undo ${hint('undo')}\`}` */
export function hint(id: string, mac = isMac()): string {
  const s = SHORTCUTS.find((x) => x.id === id)
  return s ? `(${pretty(s.keys[0] as string, mac)})` : ''
}

export const titled = (label: string, id: string) => `${label} ${hint(id)}`.trim()
