'use client'
/** The Space tab: pick a kind of space, draw its walls to scale, put in doors and windows. */
import { DoorIcon, EraserIcon, FrameCornersIcon, SquaresFourIcon, WallIcon } from '@phosphor-icons/react'
import { SPACE_STYLES, type SpaceStyle, makeSpace, spaceOf, styleOf } from '@/lib/space'
import { type SpaceMode, useSpaceTool } from '@/lib/spaceTool'
import { useGarden } from '@/lib/store'
import { fmtLen, useUnits } from '@/lib/units'

const TOOLS: { mode: SpaceMode; label: string; hint: string; Icon: typeof WallIcon }[] = [
  { mode: 'wall', label: 'Draw wall', hint: 'Click a start, click each corner', Icon: WallIcon },
  { mode: 'door', label: 'Door', hint: 'Click on a wall', Icon: DoorIcon },
  { mode: 'window', label: 'Window', hint: 'Click on a wall', Icon: SquaresFourIcon },
  { mode: 'roller', label: 'Roller door', hint: 'Wide, for pallets and carts', Icon: FrameCornersIcon },
  { mode: 'erase', label: 'Remove', hint: 'Click a wall or an opening', Icon: EraserIcon },
]

export function SpacePanel() {
  const g = useGarden((s) => s.garden)
  const edit = useGarden((s) => s.edit)
  const mode = useSpaceTool((s) => s.mode)
  const setMode = useSpaceTool((s) => s.set)
  if (!g) return null
  const space = spaceOf(g)
  const style = styleOf(g)
  const walls = space?.walls.length ?? 0
  const pick = (st: SpaceStyle) => {
    setMode('off')
    edit((d) => {
      // keep the plot as it is; only the walls, roof and floor change
      // a warehouse needs room for its roller door: a plot too small for the style grows to its usual size
      const want = SPACE_STYLES[st].size
      if (d.size.w < want.w * 0.6 || d.size.d < want.d * 0.6) d.size = { ...want }
      d.space = makeSpace(st, d.size)
      d.kind = SPACE_STYLES[st].kind
    })
  }
  return (
    <div className="col-span-2 flex flex-col gap-2" data-testid="space-panel">
      <div className="rounded-xl border-2 border-ink bg-white p-2 shadow-[var(--shadow-tile)]">
        <div className="font-display mb-1 text-sm font-extrabold">What kind of space</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(SPACE_STYLES) as SpaceStyle[]).map((st) => (
            <button key={st} type="button" data-testid={`space-style-${st}`} onClick={() => pick(st)} className={`rounded-lg border-2 border-ink px-2 py-1.5 text-left text-xs font-bold leading-tight ${style === st ? 'bg-leaf' : 'bg-paper'}`}>
              {SPACE_STYLES[st].label}
              <span className="block text-[10px] font-normal opacity-70">{SPACE_STYLES[st].hint}</span>
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] opacity-70">Picking one replaces the walls, keeps everything you built.</p>
      </div>

      {style !== 'outdoor' && space && (
        <div className="rounded-xl border-2 border-ink bg-white p-2 shadow-[var(--shadow-tile)]">
          <div className="font-display mb-1 text-sm font-extrabold">Your walls, to scale</div>
          <div className="grid grid-cols-2 gap-1.5">
            {TOOLS.map(({ mode: m, label, hint, Icon }) => (
              <button key={m} type="button" data-testid={`space-tool-${m}`} title={hint} onClick={() => setMode(mode === m ? 'off' : m)} className={`flex items-center gap-1.5 rounded-lg border-2 border-ink px-2 py-1.5 text-xs font-bold ${mode === m ? 'bg-ink text-paper' : 'bg-paper'}`}>
                <Icon size={16} weight="bold" />
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] opacity-70">{mode === 'off' ? `${walls} wall${walls === 1 ? '' : 's'}. Pick a tool, then click on the floor or a wall.` : (TOOLS.find((t) => t.mode === mode)?.hint ?? '')}</p>
          <label className="mt-1.5 flex items-center justify-between gap-2 text-xs font-bold">
            Ceiling height {fmtLen(space.height)}
            <input
              type="range"
              min={2}
              max={style === 'warehouse' ? 10 : 4}
              step={0.1}
              value={space.height}
              onChange={(e) =>
                edit(
                  (d) => {
                    d.space = { ...(d.space ?? space), height: Number(e.target.value) }
                  },
                  { coalesce: 'space-height' },
                )
              }
              className="accent-leaf"
            />
          </label>
        </div>
      )}
    </div>
  )
}
