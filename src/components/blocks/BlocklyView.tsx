'use client'
/** Mounts Blockly (client only) with the Rootwire theme. Everything Blockly-specific lives here and in blocks.ts. */
import * as Blockly from 'blockly'
import { useEffect, useImperativeHandle, useRef } from 'react'
import { fromRules } from '@/lib/blocks/fromRules'
import type { GardenParts } from '@/lib/blocks/parts'
import type { Rule } from '@/engine/rules'
import type { Garden } from '@/model/garden'
import type { BlockJson, WorkspaceJson } from '@/lib/blocks/types'
import { defineGardenBlocks, registerExtras, setGardenParts } from './blocks'
import { editorCss, rootwireTheme } from './theme'
import { buildToolbox, type ToolboxMode } from './toolbox'

export interface BlocklyApi {
  /** current program as serialised JSON */
  save: () => WorkspaceJson
  /** drop rules in as new stacks below what is there; returns nothing */
  append: (rules: Rule[], garden: Garden) => void
  /** flash a block (for a warning) */
  focus: (blockId: string) => void
  undo: () => void
  redo: () => void
  canUndo: () => boolean
  canRedo: () => boolean
  clear: () => void
}

interface Props {
  initial: WorkspaceJson
  parts: GardenParts
  mode: ToolboxMode
  phone: boolean
  onChange: (ws: WorkspaceJson) => void
  apiRef: React.Ref<BlocklyApi>
}

let cssDone = false
function ensureCss() {
  if (cssDone || typeof document === 'undefined') return
  cssDone = true
  const el = document.createElement('style')
  el.dataset.rw = 'blocks'
  el.textContent = editorCss()
  document.head.appendChild(el)
}

export default function BlocklyView({ initial, parts, mode, phone, onChange, apiRef }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const wsRef = useRef<Blockly.WorkspaceSvg | null>(null)
  const changeRef = useRef(onChange)
  changeRef.current = onChange
  const partsRef = useRef(parts)
  partsRef.current = parts

  useImperativeHandle(
    apiRef,
    () => ({
      save: () => Blockly.serialization.workspaces.save(wsRef.current as Blockly.Workspace) as WorkspaceJson,
      append(rules, garden) {
        const ws = wsRef.current
        if (!ws) return
        const stacks = fromRules(rules, { garden }).blocks?.blocks ?? []
        registerExtras({ blocks: { blocks: stacks } })
        // below everything that is already there
        let y = 30
        for (const b of ws.getTopBlocks(false)) y = Math.max(y, b.getRelativeToSurfaceXY().y + b.getHeightWidth().height + 40)
        Blockly.Events.setGroup(true)
        for (const s of stacks) {
          const st = s as BlockJson
          st.x = 30
          st.y = y
          const block = Blockly.serialization.blocks.append(st as never, ws) as Blockly.BlockSvg
          y += block.getHeightWidth().height + 40
        }
        Blockly.Events.setGroup(false)
        const first = ws.getTopBlocks(true).at(-1)
        if (first) ws.centerOnBlock(first.id, true)
      },
      focus(id) {
        const ws = wsRef.current
        const b = ws?.getBlockById(id)
        if (!ws || !b) return
        ws.centerOnBlock(id, true)
        ;(b as Blockly.BlockSvg).select()
      },
      undo: () => wsRef.current?.undo(false),
      redo: () => wsRef.current?.undo(true),
      canUndo: () => !!wsRef.current && (wsRef.current as unknown as { getUndoStack(): unknown[] }).getUndoStack().length > 0,
      canRedo: () => !!wsRef.current && (wsRef.current as unknown as { getRedoStack(): unknown[] }).getRedoStack().length > 0,
      clear: () => wsRef.current?.clear(),
    }),
    [],
  )

  // mount once
  // biome-ignore lint/correctness/useExhaustiveDependencies: Blockly is created once; later props go through refs and effects below
  useEffect(() => {
    ensureCss()
    defineGardenBlocks()
    setGardenParts(partsRef.current)
    registerExtras(initial)
    const el = host.current
    if (!el) return
    const ws = Blockly.inject(el, {
      toolbox: buildToolbox(partsRef.current, mode) as never,
      theme: rootwireTheme,
      renderer: 'zelos',
      sounds: false,
      trashcan: true,
      zoom: { controls: true, wheel: false, startScale: phone ? 0.7 : 0.95, maxScale: 1.6, minScale: 0.5, scaleSpeed: 1.15, pinch: true },
      move: { scrollbars: true, drag: true, wheel: true },
      grid: { spacing: 24, length: 2, colour: 'rgba(20,17,15,0.12)', snap: true },
    })
    wsRef.current = ws
    if (typeof window !== 'undefined') Object.assign(window, { __blocks: { ws, Blockly } })
    let loading = true
    Blockly.serialization.workspaces.load(initial as never, ws)
    loading = false
    let t: ReturnType<typeof setTimeout> | undefined
    // the flyout's scrollbar would stay on screen after the flyout closes: show it only while the flyout is open
    const syncFlyoutBar = () => {
      const run = () => {
        const fly = el.querySelector('.blocklyFlyout')
        const open = !!fly && getComputedStyle(fly).display !== 'none'
        for (const bar of el.querySelectorAll<SVGElement>('.blocklyFlyoutScrollbar')) bar.style.display = open ? '' : 'none'
      }
      run()
      setTimeout(run, 120)
      setTimeout(run, 500)
    }
    const listener = (e: Blockly.Events.Abstract) => {
      if (e.isUiEvent) syncFlyoutBar()
      if (loading || e.isUiEvent) return
      clearTimeout(t)
      t = setTimeout(() => changeRef.current(Blockly.serialization.workspaces.save(ws) as WorkspaceJson), 350)
    }
    ws.addChangeListener(listener)
    const settle = [60, 400, 1200].map((ms) => setTimeout(() => Blockly.svgResize(ws), ms))
    const ro = new ResizeObserver(() => Blockly.svgResize(ws))
    ro.observe(el)
    return () => {
      clearTimeout(t)
      for (const x of settle) clearTimeout(x)
      ro.disconnect()
      ws.dispose()
      wsRef.current = null
    }
  }, [])

  // garden changed: refresh dropdown lists and block lists
  useEffect(() => {
    setGardenParts(parts)
    const ws = wsRef.current
    if (!ws) return
    ws.updateToolbox(buildToolbox(parts, mode) as never)
    setTimeout(() => Blockly.svgResize(ws), 100)
  }, [parts, mode])

  return <div ref={host} className="rw-blockly absolute inset-0" data-testid="blockly" />
}

