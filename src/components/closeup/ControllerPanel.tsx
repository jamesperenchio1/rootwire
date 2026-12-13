'use client'
/**
 * Close-up of a controller board: what it is wired to, what those parts are doing right now, and the rules it follows,
 * in plain words. The rules themselves are made in the block editor (recipes, timers, schedules); this is the
 * hands-on side: watch it work, force a switch by hand, and jump into the editor.
 */
import { PuzzlePieceIcon, PowerIcon } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { collectRules, RULES_KEY, type Rule, setRules } from '@/engine/rules'
import { parseRule } from '@/lib/blocks/english'
import { type ActuatorChoice, partsOf, type SensorChoice } from '@/lib/blocks/parts'
import { describeRule } from '@/lib/blocks/say'
import { boardsReached } from '@/lib/blocks/validate'
import { usePlay } from '@/lib/play'
import { useSim } from '@/lib/sim'
import { useGarden } from '@/lib/store'
import { useCloseUp } from '@/lib/closeup'
import type { Item } from '@/model/garden'

const btn = 'flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-white/30 bg-white/10 px-3 py-1.5 text-sm font-bold hover:bg-white/20 disabled:opacity-40'

export function ControllerPanel({ it, live }: { it: Item; live: boolean }) {
  const g = useGarden((s) => s.garden)
  const snap = usePlay((s) => s.snap)
  const poke = useSim((s) => s.poke)
  const openBrain = useGarden((s) => s.openBrain)
  const close = useCloseUp((s) => s.close)
  const mine = useMemo(() => {
    if (!g) return { sensors: [] as SensorChoice[], actuators: [] as ActuatorChoice[], rules: [] as { id: string; text: string; mine: boolean }[], nameOf: (_: string) => '' }
    const p = partsOf(g)
    const all = collectRules(g) ?? []
    // rules this board runs: tagged with it, or (untagged) switching something it is wired to
    const wired = (item: string) => boardsReached(g, item).includes(it.id)
    const runs = (r: Rule) => r.board === it.id || (!r.board && r.do.some((a) => a.do !== 'notify' && wired(a.target.item)))
    const rules = all.filter(runs)
    // parts it is wired to, plus the ones its rules read or switch (parts with no wires are linked by the kit)
    const used = new Set<string>()
    for (const r of rules) {
      if (r.when.type === 'sensor') used.add(r.when.sensor.item)
      for (const c of r.if ?? []) if (c.kind === 'sensor') used.add(c.sensor.item)
      for (const a of r.do) if (a.do !== 'notify') used.add(a.target.item)
    }
    const reaches = (item: string) => wired(item) || used.has(item)
    const sensors = p.sensors.filter((s) => reaches(s.item))
    const actuators = p.actuators.filter((a) => reaches(a.item))
    const typed = new Set(((g.program.blocks[RULES_KEY] as { rules?: Rule[] } | undefined)?.rules ?? []).map((r) => r.id))
    return { sensors, actuators, rules: rules.map((r) => ({ id: r.id, text: describeRule(g, r, p), mine: typed.has(r.id) })), nameOf: p.nameOf }
  }, [g, it.id])
  const st = snap?.items[it.id]
  const edit = useGarden((s) => s.edit)
  const [typed, setTyped] = useState('')
  const parsed = useMemo(() => (g && typed.trim() ? parseRule(g, typed, it.id) : undefined), [g, typed, it.id])
  /** write the board's own rules (the ones made here), keep everything else, and hand them to a running sim */
  const commit = (fn: (mine: Rule[]) => Rule[]) => {
    edit((d) => {
      const mine = ((d.program.blocks[RULES_KEY] as { rules?: Rule[] } | undefined)?.rules ?? []).slice()
      setRules(d, fn(mine))
    })
    const g1 = useGarden.getState().garden
    if (g1 && useSim.getState().ready) useSim.getState().setRules(collectRules(g1) ?? [])
  }
  return (
    <div className="grid min-h-0 flex-1 gap-5 overflow-auto p-6 md:grid-cols-2" data-testid="controller-panel">
      <div className="flex flex-col gap-3">
        <div className="text-xs font-semibold tracking-wide uppercase opacity-70">Sensors wired to this board</div>
        {mine.sensors.length === 0 && <p className="rounded-xl bg-white/10 p-3 text-sm opacity-80">No sensors are wired to this board yet. Wire them on the bench, or let a kit do it.</p>}
        {mine.sensors.map((s) => {
          const v = snap?.items[s.item]
          const value = v?.value ?? (s.channel === 'ph' ? v?.ph : s.channel === 'ec' ? v?.ec : s.channel === 'moisture' ? v?.moisture : undefined)
          return (
            <div key={s.value} className="flex items-baseline justify-between rounded-xl bg-white/10 px-3 py-2" data-testid="ctl-sensor">
              <span className="text-sm">{s.label}</span>
              <span className="font-mono text-lg font-bold tabular-nums">{value === undefined ? '--' : `${+value.toFixed(2)} ${s.unit}`}</span>
            </div>
          )
        })}
        <div className="mt-2 text-xs font-semibold tracking-wide uppercase opacity-70">Switches and pumps it drives</div>
        {mine.actuators.length === 0 && <p className="rounded-xl bg-white/10 p-3 text-sm opacity-80">Nothing is wired to be switched by this board yet.</p>}
        {mine.actuators.map((a) => {
          const v = snap?.items[a.item]
          return (
            <div key={a.item} className="rounded-xl bg-white/10 p-3" data-testid="ctl-actuator">
              <div className="flex items-center gap-3">
                <PowerIcon size={22} weight="bold" className={v?.on ? 'text-[#7CFFB2]' : 'opacity-40'} />
                <span className="flex-1 text-sm font-bold">{a.label}</span>
                <span className="font-mono text-xs opacity-70">{v?.on ? 'on' : 'off'}</span>
              </div>
              {live && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <button type="button" className={btn} onClick={() => poke(a.item, { on: true })}>
                    Force on
                  </button>
                  <button type="button" className={btn} onClick={() => poke(a.item, { on: false })}>
                    Force off
                  </button>
                  <button type="button" className={btn} onClick={() => poke(a.item, { on: null })}>
                    Automatic
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex flex-col gap-3">
        <div className="text-xs font-semibold tracking-wide uppercase opacity-70">What this board does</div>
        {mine.rules.length === 0 ? (
          <p className="rounded-xl bg-white/10 p-3 text-sm opacity-80">No rules yet. The block editor has ready-made ones: water when dry, lights on a timer, keep the pH down, keep the feed strong.</p>
        ) : (
          <ol className="flex flex-col gap-2" data-testid="ctl-rules">
            {mine.rules.map((r) => (
              <li key={r.id} className="flex items-start gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm leading-snug">
                <span className="flex-1">{r.text}</span>
                {r.mine && (
                  <button type="button" aria-label="Delete this rule" data-testid="ctl-delete" onClick={() => commit((m) => m.filter((x) => x.id !== r.id))} className="rounded-full border border-white/40 px-2 text-xs font-bold hover:bg-white/10">
                    Delete
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
        <div className="mt-2 flex flex-col gap-2 rounded-2xl bg-white/10 p-3">
          <label htmlFor="ctl-english" className="text-xs font-semibold tracking-wide uppercase opacity-70">
            Say what it should do
          </label>
          <input
            id="ctl-english"
            data-testid="ctl-english"
            data-keys="own"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="if pH is above 6.2, dose pH down for 3 seconds"
            className="rounded-xl border-2 border-white/30 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/40"
          />
          {parsed && !parsed.ok && <p className="text-xs text-[#FFB347]">{parsed.error}</p>}
          {parsed?.ok && g && (
            <>
              <p className="text-sm text-[#7CFFB2]" data-testid="ctl-readback">
                {describeRule(g, parsed.rule)}
              </p>
              <button
                type="button"
                data-testid="ctl-add"
                className={`${btn} self-start bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`}
                onClick={() => {
                  const rule = parsed.rule
                  commit((m) => [...m, rule])
                  setTyped('')
                }}
              >
                Add this rule
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          data-testid="ctl-edit"
          className={`${btn} mt-1 self-start bg-[#7CFFB2] text-black hover:bg-[#7CFFB2]`}
          onClick={() => {
            close()
            openBrain(it.id)
          }}
        >
          <PuzzlePieceIcon size={18} weight="bold" /> Edit the rules (blocks, recipes, timers)
        </button>
        {st?.problem && <p className="text-sm text-[#FFB347]">{st.problem}</p>}
      </div>
    </div>
  )
}
