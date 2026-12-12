'use client'
/**
 * The brain editor: puzzle blocks that compile to the simulator's rules (see src/lib/blocks).
 * Desktop: a big panel on the right so the garden stays visible while you try it. Phone: full screen.
 */
import {
  ArrowArcLeftIcon,
  ArrowArcRightIcon,
  BellRingingIcon,
  BookOpenTextIcon,
  CodeIcon,
  CheckCircleIcon,
  DropIcon,
  FanIcon,
  FlaskIcon,
  InfoIcon,
  PauseIcon,
  PlayIcon,
  SunIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyKit } from '@/lib/kits'
import { startSim } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { benchBoardFor } from '@/lib/wiring/circuit'
import { collectRules } from '@/engine/rules'
import { partsOf } from '@/lib/blocks/parts'
import { loadProgram, saveProgram } from '@/lib/blocks/program'
import { RECIPES, type RecipeResult, similarRule } from '@/lib/blocks/recipes'
import { autoName, describeRules } from '@/lib/blocks/say'
import { toRules } from '@/lib/blocks/toRules'
import type { WorkspaceJson } from '@/lib/blocks/types'
import { validate } from '@/lib/blocks/validate'
import { CodeView } from '@/components/code/CodeView'
import type { BlocklyApi } from './BlocklyView'
import type { ToolboxMode } from './toolbox'

const BlocklyView = dynamic(() => import('./BlocklyView'), { ssr: false, loading: () => <div className="absolute inset-0 flex items-center justify-center font-mono text-sm opacity-60">Loading blocks…</div> })

const RECIPE_ICON = { drop: DropIcon, sun: SunIcon, bell: BellRingingIcon, flask: FlaskIcon, fan: FanIcon }
const onPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
const hasAdvanced = (ws: WorkspaceJson) => JSON.stringify(ws).match(/"type":"(?!rw_)[a-z_]+"/) !== null

export function BrainEditor() {
  const brain = useGarden((s) => s.brain)
  const loaded = useGarden((s) => !!s.garden)
  if (!brain || !loaded) return null
  return <Editor key={brain.board ?? '@garden'} board={brain.board} />
}
export default BrainEditor

function Editor({ board }: { board?: string }) {
  const garden = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const say = useGarden((s) => s.say)
  const closeBrain = useGarden((s) => s.closeBrain)
  const openBench = useGarden((s) => s.openBench)
  const running = useSim((s) => s.running)
  const log = useSim((s) => s.log)
  const simReady = useSim((s) => s.ready)

  const first = useRef(garden ? loadProgram(garden, board) : undefined)
  const remainder = useRef(first.current?.remainder ?? [])
  const api = useRef<BlocklyApi>(null)
  const [mode, setMode] = useState<ToolboxMode>(() => (first.current && hasAdvanced(first.current.workspace) ? 'all' : 'simple'))
  const [recipes, setRecipes] = useState(false)
  const [reading, setReading] = useState(() => !onPhone())
  const [phone] = useState(onPhone)
  /** the board whose code the Advanced view shows (a brain for the whole garden shows its first board) */
  const codeBoard = board ?? garden?.items.find((i) => i.thing.startsWith('board-'))?.id
  const [code, setCode] = useState(() => !!(codeBoard && garden && Object.keys(garden.program.source).some((k) => k === codeBoard || k.startsWith(`${codeBoard}:`))))
  const parts = useMemo(() => (garden ? partsOf(garden) : undefined), [garden])
  const [compiled, setCompiled] = useState(() => (garden && first.current ? toRules(first.current.workspace, { boardId: board }) : { rules: [], issues: [], hats: [] }))
  const [undoState, setUndo] = useState({ u: false, r: false })
  const lastSaved = useRef('')
  /** recipe whose twin already exists: the card then offers "Add another anyway" */
  const [twin, setTwin] = useState<string>()

  const boardName = parts && board ? parts.nameOf(board) : undefined

  /** compile a workspace, store it in the garden (one undo step per change) and hand the rules to a running sim */
  const commit = useCallback(
    (ws: WorkspaceJson) => {
      const g0 = useGarden.getState().garden
      if (!g0) return
      const p = partsOf(g0)
      const res = toRules(ws, { boardId: board, name: (r) => autoName(g0, r, p) })
      setCompiled(res)
      setUndo({ u: api.current?.canUndo() ?? false, r: api.current?.canRedo() ?? false })
      const key = JSON.stringify([ws, res.rules])
      if (key === lastSaved.current) return
      lastSaved.current = key
      const rest = remainder.current
      remainder.current = []
      edit((d) => saveProgram(d, board, ws, res.rules, rest))
      const g1 = useGarden.getState().garden
      if (g1 && useSim.getState().ready) useSim.getState().setRules(collectRules(g1) ?? res.rules)
    },
    [board, edit],
  )
  const flush = useCallback(() => {
    const ws = api.current?.save()
    if (ws) commit(ws)
  }, [commit])
  const close = useCallback(() => {
    flush()
    closeBrain()
  }, [flush, closeBrain])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target as HTMLElement).closest('input, textarea, select, .blocklyWidgetDiv, .blocklyDropDownDiv')) close()
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [close])

  const warnings = useMemo(() => (garden && parts ? validate(garden, compiled.rules, compiled.issues, board, parts) : []), [garden, parts, compiled, board])
  const sentences = useMemo(() => (garden ? describeRules(garden, compiled.rules) : []), [garden, compiled.rules])
  const recipeResults = useMemo(() => (garden ? RECIPES.map((r) => [r, r.build(garden, board)] as const) : []), [garden, board])
  const advancedCount = compiled.issues.filter((i) => i.kind === 'advanced').length

  if (!garden || !parts || !first.current) return null

  const drop = (id: string, name: string, res: RecipeResult, force = false) => {
    if (!res.ok) return
    if (!force) {
      for (const rule of res.rules) {
        const at = similarRule(garden, compiled.rules, rule)
        const hat = at >= 0 ? compiled.hats[at] : undefined
        if (at >= 0) {
          setTwin(id)
          setRecipes(false)
          if (hat) api.current?.focus(hat)
          say('You already have this. Change its numbers here.')
          return
        }
      }
    }
    setTwin(undefined)
    api.current?.append(res.rules, garden)
    say(`Added "${name}". ${res.note ?? ''}`.trim())
    setRecipes(false)
    setTimeout(flush, 500)
  }
  const tryIt = () => {
    flush()
    const sim = useSim.getState()
    if (running) {
      sim.pause()
      return
    }
    if (!compiled.rules.length) say('Add a When and a Do block first, then try it.', true)
    startSim(3600)
    if (!useGarden.getState().garden) return
    sim.setSpeed(3600)
    sim.play(3600)
    if (phone) {
      closeBrain()
      say('Playing at one hour per second. Open the brain again to change it.')
    }
  }
  const events = log.slice(-3)

  const seg = (on: boolean) => `min-h-10 px-3 text-sm font-bold md:min-h-9 ${on ? 'bg-ink text-paper' : 'bg-white hover:bg-sprout/40'}`
  const pill = 'flex min-h-10 items-center gap-1.5 rounded-full border-2 border-ink px-3 py-1 text-sm font-bold md:min-h-9'

  return (
    <div
      role="dialog"
      aria-label="Brain editor"
      data-testid="brain-editor"
      className={`fixed inset-0 z-40 flex flex-col border-ink bg-paper md:left-auto ${code ? 'md:w-[min(1320px,94vw)]' : 'md:w-[min(840px,66vw)]'} md:border-l-2 md:shadow-[-6px_0_0_0_rgba(20,17,15,0.12)]`}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b-2 border-ink bg-paper px-3 py-2">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="line-clamp-2 font-display text-lg leading-tight font-extrabold md:text-xl" data-testid="brain-title">
            {boardName ? `Brain for ${boardName}` : 'Brain for your garden'}
          </h2>
          <p className="hidden text-xs opacity-60 md:block">Snap blocks together: When something happens, Do something.</p>
        </div>
        <div className="flex overflow-hidden rounded-full border-2 border-ink" role="group" aria-label="How many blocks">
          <button type="button" className={seg(mode === 'simple')} onClick={() => setMode('simple')} aria-pressed={mode === 'simple'} data-testid="mode-simple">
            Simple
          </button>
          <button type="button" className={seg(mode === 'all')} onClick={() => setMode('all')} aria-pressed={mode === 'all'} data-testid="mode-all">
            All blocks
          </button>
        </div>
        <button type="button" onClick={() => setRecipes((o) => !o)} aria-expanded={recipes} data-testid="recipes-toggle" className={`${pill} ${recipes ? 'bg-sun' : 'bg-white'}`}>
          <BookOpenTextIcon size={18} weight="bold" /> Recipes
        </button>
        {codeBoard && (
          <button
            type="button"
            onClick={() => {
              flush()
              setCode((o) => !o)
            }}
            aria-pressed={code}
            data-testid="show-code"
            className={`${pill} ${code ? 'bg-sun' : 'bg-white'}`}
          >
            <CodeIcon size={18} weight="bold" /> {phone ? (code ? 'Blocks' : 'Code') : 'Advanced: show code'}
          </button>
        )}
        <div className="flex gap-1">
          <button type="button" aria-label="Undo block change" disabled={!undoState.u} onClick={() => { api.current?.undo(); setUndo({ u: api.current?.canUndo() ?? false, r: api.current?.canRedo() ?? false }) }} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-35 md:h-9 md:w-9">
            <ArrowArcLeftIcon size={18} weight="bold" />
          </button>
          <button type="button" aria-label="Redo block change" disabled={!undoState.r} onClick={() => { api.current?.redo(); setUndo({ u: api.current?.canUndo() ?? false, r: api.current?.canRedo() ?? false }) }} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white disabled:opacity-35 md:h-9 md:w-9">
            <ArrowArcRightIcon size={18} weight="bold" />
          </button>
        </div>
        <button type="button" onClick={tryIt} data-testid="try-it" className={`${pill} ${running ? 'bg-sun' : 'bg-leaf'} shadow-[var(--shadow-tile)] active:translate-y-px`}>
          {running ? <PauseIcon size={18} weight="fill" /> : <PlayIcon size={18} weight="fill" />}
          {running ? 'Pause' : 'Try it'}
        </button>
        <button type="button" onClick={close} aria-label="Close the brain editor" data-testid="brain-close" className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white md:h-9 md:w-9">
          <XIcon size={18} weight="bold" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className={`relative min-h-0 flex-1 ${phone && code ? 'hidden' : ''}`}>
        <BlocklyView initial={first.current.workspace} parts={parts} mode={mode} phone={phone} onChange={commit} apiRef={api} />
        {compiled.rules.length === 0 && compiled.issues.length === 0 && (
          <div className="pointer-events-none absolute right-4 bottom-4 left-24 z-10 rounded-2xl border-2 border-dashed border-ink/40 bg-paper/90 p-3 text-center text-sm font-semibold" data-testid="empty-hint">
            Drag a <b className="rounded bg-[#5FD38D] px-1">When</b> block here, then snap a <b className="rounded bg-[#6CB8FF] px-1">Do</b> block under it.
            <br />
            Or open <b>Recipes</b> for a ready-made one.
          </div>
        )}
        {recipes && (
          <div className="absolute inset-x-2 top-2 z-20 max-h-[85%] overflow-auto rounded-3xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:inset-x-auto md:right-2 md:w-[min(430px,92%)]" data-testid="recipes">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold">Recipes</h3>
              <button type="button" aria-label="Close recipes" onClick={() => setRecipes(false)} className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-ink bg-white md:h-8 md:w-8">
                <XIcon size={14} weight="bold" />
              </button>
            </div>
            <p className="mb-2 text-xs opacity-70">One tap drops a ready stack that uses the parts in your garden. Change any blank after.</p>
            <div className="flex flex-col gap-2">
              {recipeResults.map(([r, res]) => {
                const Icon = RECIPE_ICON[r.icon]
                return (
                  <div key={r.id} className={`flex flex-col gap-1.5 rounded-2xl border-2 border-ink p-2.5 ${res.ok ? 'bg-white' : 'bg-white/60'}`} data-testid={`recipe-${r.id}`}>
                    <div className="flex items-start gap-2">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-ink bg-sprout/60">
                        <Icon size={20} weight="bold" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-display text-base leading-tight font-extrabold">{r.name}</div>
                        <div className="text-xs opacity-70">{r.hint}</div>
                      </div>
                      {res.ok && (
                        <button type="button" onClick={() => drop(r.id, r.name, res, twin === r.id)} data-testid={`drop-${r.id}`} className="min-h-10 shrink-0 rounded-full border-2 border-ink bg-leaf px-3 text-sm font-bold shadow-[var(--shadow-tile)] active:translate-y-px md:min-h-9">
                          {twin === r.id ? 'Add another anyway' : 'Add'}
                        </button>
                      )}
                    </div>
                    {res.ok && res.note && <div className="text-xs opacity-70">{res.note}</div>}
                    {!res.ok && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="flex-1 basis-40 font-semibold text-copper">{res.missing}</span>
                        {res.kit && (
                          <button
                            type="button"
                            className="min-h-10 rounded-full border-2 border-ink bg-sprout/60 px-3 text-xs font-bold md:min-h-8"
                            onClick={() => {
                              const k = res.kit
                              if (!k) return
                              let r2: ReturnType<typeof applyKit> | undefined
                              edit((d) => {
                                r2 = applyKit(d, k.id, k.target)
                              })
                              if (r2) say(r2.say, !r2.ok)
                            }}
                          >
                            Add the parts
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
      {code && codeBoard && (
        <div className="min-h-0 flex-1 border-t-2 border-ink md:max-w-[52%] md:min-w-[400px] md:border-t-0 md:border-l-2" data-testid="code-pane">
          <CodeView board={codeBoard} />
        </div>
      )}
      </div>

      <section className="border-t-2 border-ink bg-[#FFFDF7]" aria-label="What this program does" data-testid="readback">
        <button type="button" onClick={() => setReading((o) => !o)} className="flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left text-sm font-bold" aria-expanded={reading}>
          <InfoIcon size={18} weight="bold" />
          <span className="flex-1">
            What it does
            <span className="ml-2 font-normal opacity-60">
              {compiled.rules.length ? `${compiled.rules.length} rule${compiled.rules.length > 1 ? 's' : ''}` : 'nothing yet'}
              {warnings.some((w) => w.level !== 'info') ? ` · ${warnings.filter((w) => w.level !== 'info').length} to look at` : ''}
            </span>
          </span>
          <span className="text-xs opacity-60">{reading ? 'Hide' : 'Show'}</span>
        </button>
        {reading && (
          <div className="max-h-[30vh] overflow-auto px-3 pb-2 md:max-h-[26vh]">
            {sentences.length > 0 && (
              <ul className="flex flex-col gap-1 text-sm" data-testid="sentences">
                {sentences.map((s, i) => (
                  <li key={`${i}-${s}`} className="flex gap-1.5">
                    <CheckCircleIcon size={16} weight="fill" className="mt-0.5 shrink-0 text-leaf" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            )}
            {warnings.length > 0 && (
              <ul className="mt-1.5 flex flex-col gap-1" data-testid="warnings">
                {warnings.map((w) => (
                  <li key={w.text} className={`flex flex-wrap items-center gap-1.5 rounded-xl border-2 border-ink px-2 py-1 text-xs font-semibold ${w.level === 'bad' ? 'bg-bloom/25' : w.level === 'warn' ? 'bg-sun/40' : 'bg-white'}`}>
                    {w.level === 'info' ? <InfoIcon size={15} weight="bold" /> : <WarningIcon size={15} weight="fill" />}
                    <button type="button" className="min-h-8 flex-1 basis-48 text-left" onClick={() => w.blockId && api.current?.focus(w.blockId)}>
                      {w.text}
                    </button>
                    {w.fix?.kind === 'wire' && (
                      <button
                        type="button"
                        className="min-h-10 rounded-full border-2 border-ink bg-leaf px-2.5 text-xs font-bold md:min-h-8"
                        onClick={() => {
                          flush()
                          const fix = w.fix
                          const b = fix?.kind === 'wire' ? benchBoardFor(garden, fix.item) ?? board : undefined
                          if (b) openBench(b)
                          else say('Add a brain board first, then you can wire this to it.', true)
                        }}
                      >
                        Open Wire it
                      </button>
                    )}
                    {w.fix?.kind === 'recipes' && (
                      <button type="button" className="min-h-10 rounded-full border-2 border-ink bg-sun px-2.5 text-xs font-bold md:min-h-8" onClick={() => setRecipes(true)}>
                        Recipes
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {advancedCount > 0 && mode === 'simple' && <p className="mt-1 text-xs opacity-60">Some advanced blocks are saved but hidden here. Switch to "All blocks" to see them.</p>}
            {simReady && events.length > 0 && (
              <div className="mt-2 border-t-2 border-dashed border-ink/20 pt-1.5" data-testid="brain-events">
                <div className="text-[11px] font-bold tracking-wide uppercase opacity-60">Happening now</div>
                {events.map((e) => (
                  <div key={e.seq} className="text-xs">
                    <span className="font-mono opacity-60">{e.clock}</span> {e.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
