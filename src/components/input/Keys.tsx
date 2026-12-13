'use client'
import { useEffect } from 'react'
import { bus } from '@/lib/input/bus'
import {
  copySelection,
  deleteSelection,
  duplicateSelection,
  frame,
  nudgeSelection,
  pasteAt,
  rotateSelection,
  selectAll,
  selectedIds,
  setSpeedIndex,
  stepSpeed,
  togglePlay,
} from '@/lib/input/actions'
import { cameraAxes, nudgeStep } from '@/lib/input/transform'
import { useUi } from '@/lib/input/ui'
import { benchBoardFor } from '@/lib/wiring/circuit'
import { useGarden, usePointer, type Tab } from '@/lib/store'

const TAB_KEYS: Record<string, Tab> = { p: 'plants', b: 'beds', h: 'hydro', i: 'water', u: 'structures', c: 'smart', y: 'today' }
const TAB_ORDER: Tab[] = ['plants', 'beds', 'hydro', 'water', 'structures', 'smart', 'today']
const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

/** the rail is a sheet on phones, so Esc has to close it first there */
const phone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches

/** is the key going to a text box, a Blockly field or something else that wants the keyboard */
export function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null
  if (!el?.closest) return false
  return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .blocklyWidgetDiv, .blocklyHtmlInput, .monaco-editor, [data-keys="own"]')
}

/** every keyboard shortcut of the garden screen. The list people see lives in lib/input/keymap.ts */
export function useInputKeys() {
  useEffect(() => {
    // after a mouse click on a button, hand the keyboard back to the garden (so Space plays instead of clicking again)
    const blur = (e: MouseEvent) => {
      if (e.detail > 0 && (e.target as HTMLElement)?.closest?.('button')) (document.activeElement as HTMLElement | null)?.blur?.()
    }
    document.addEventListener('click', blur, true)

    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const s = useGarden.getState()
      const ui = useUi.getState()
      const mod = e.metaKey || e.ctrlKey
      const k = e.key
      const lower = k.length === 1 ? k.toLowerCase() : k
      const typing = isTyping(e.target)

      // Escape works everywhere, even in boxes: close the sheets
      if (k === 'Escape') {
        if (ui.menu) return void ui.closeMenu()
        if (ui.help) return void ui.setHelp(false)
        if (ui.quick) return void ui.setQuick(undefined)
        if (typing) return
        if (s.brain) return
        if (s.bench) return // the bench closes itself in order
        if (bus.cancelDrag()) return
        if (s.connecting) return void s.connect(undefined)
        if (s.placing) return void s.place(undefined)
        if (s.selectedPipe) return void s.selectPipe(undefined)
        if (ui.info) return void ui.setInfo(undefined)
        // the left rail is a panel, not a dialog: on a computer Esc drops the selection first and
        // only closes the panel on the next press; on a phone the panel is a sheet, so it goes first
        if (s.selection.length && !phone()) return void s.select(undefined)
        if (s.tab) return void s.openTab(s.tab)
        if (s.selection.length) return void s.select(undefined)
        return
      }
      if (typing) return
      if (s.brain) return // the brain editor has its own keys (Blockly)
      if (ui.help || ui.quick) return

      // undo and redo work everywhere, including the wiring bench
      if (mod && lower === 'z') {
        e.preventDefault()
        return void (e.shiftKey ? s.redo() : s.undo())
      }
      if (mod && lower === 'y') {
        e.preventDefault()
        return void s.redo()
      }
      if (mod && lower === 'k') {
        e.preventDefault()
        return void ui.setQuick({})
      }
      if (s.bench) return // the bench handles the rest

      if (mod) {
        if (e.altKey) return
        if (lower === 'a') return void (e.preventDefault(), selectAll())
        if (lower === 'c') return void (selectedIds().length && (e.preventDefault(), copySelection()))
        if (lower === 'x') return void (selectedIds().length && (e.preventDefault(), copySelection(true)))
        if (lower === 'd') return void (e.preventDefault(), duplicateSelection())
        if (lower === 'v') {
          e.preventDefault()
          const p = usePointer.getState()
          return void (p.on ? pasteAt(p.x, p.z) : pasteAt())
        }
        return
      }
      const hasSel = s.selection.length > 0

      if (k === 'Delete' || k === 'Backspace') {
        if (deleteSelection()) e.preventDefault()
        return
      }
      if (k === '?' ) return void (e.preventDefault(), ui.setHelp(true))
      if (k === '/') return void (e.preventDefault(), ui.setQuick({}))

      // while a thing is on the pointer, R turns the ghost
      if (s.placing && (lower === 'r' || lower === 'q' || lower === 'e')) {
        e.preventDefault()
        const step = lower === 'r' ? (e.shiftKey ? -Math.PI / 2 : Math.PI / 2) : lower === 'q' ? Math.PI / 12 : -Math.PI / 12
        return void s.setPlaceRot((((s.placeRot + step) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))
      }
      if (lower === 'r' && hasSel) return void (e.preventDefault(), rotateSelection(e.shiftKey ? -Math.PI / 2 : Math.PI / 2))
      if (lower === 'q' && hasSel) return void (e.preventDefault(), rotateSelection(Math.PI / 12))
      if (lower === 'e' && hasSel) return void (e.preventDefault(), rotateSelection(-Math.PI / 12))

      if (ARROWS[k] && hasSel && !s.selectedPipe) {
        e.preventDefault()
        const [ax, ay] = ARROWS[k] as [number, number]
        const step = nudgeStep(e)
        let up: [number, number] = [0, -1]
        let right: [number, number] = [1, 0]
        if (s.view === '3d' && bus.camera) {
          const f = bus.camera.forward()
          const a = cameraAxes(f.x, f.z)
          up = a.up
          right = a.right
        }
        return void nudgeSelection((right[0] * ax + up[0] * ay) * step, (right[1] * ax + up[1] * ay) * step)
      }

      if (e.altKey) return
      if (k === ' ' ) {
        const t = e.target as HTMLElement
        if (t.closest?.('button, a, summary, [role=button]')) return
        e.preventDefault()
        return void togglePlay()
      }
      if (k >= '1' && k <= '4') return void setSpeedIndex(Number(k) - 1)
      if (k === '[') return void stepSpeed(-1)
      if (k === ']') return void stepSpeed(1)
      if (lower === 't') return void s.setView(s.view === '3d' ? '2d' : '3d')
      if (lower === 'g') return void s.setGrowth(s.growth === 'now' ? 'grown' : 'now')
      if (lower === 'f') return void frame(hasSel ? s.selection : undefined)
      if (k === 'Home') return void (e.preventDefault(), bus.camera?.home())
      if (k === 'Enter' && s.selected) {
        const it = s.garden?.items.find((i) => i.id === s.selected)
        frame([s.selected])
        if (it?.thing === 'plant' && it.plantId) useUi.getState().setInfo(it.plantId)
        return
      }
      if (lower === 'n') return void s.connect({})
      if (lower === 'k' && s.selected && s.garden) {
        const b = benchBoardFor(s.garden, s.selected)
        if (b) s.openBench(b)
        else s.say('Pick a sensor, pump or board first, then press K to wire it.', true)
        return
      }
      const tab = TAB_KEYS[lower]
      if (tab) return void s.openTab(tab)
      if (k === 'Tab' && !(e.target as HTMLElement)?.closest?.('button, a, [role=button]')) {
        e.preventDefault()
        const i = s.tab ? TAB_ORDER.indexOf(s.tab) : -1
        const n = (i + (e.shiftKey ? -1 : 1) + TAB_ORDER.length) % TAB_ORDER.length
        useGarden.setState({ tab: TAB_ORDER[n] })
      }
    }
    window.addEventListener('keydown', on)
    return () => {
      window.removeEventListener('keydown', on)
      document.removeEventListener('click', blur, true)
    }
  }, [])
}
