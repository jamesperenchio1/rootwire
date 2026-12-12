'use client'
/** One part on the bench: real Wokwi artwork where there is some, else a clean drawn card, with pin pads. */
import { memo, useEffect, useRef } from 'react'
import type { CNode } from '@/lib/wiring/circuit'
import { getSmart } from '@/catalog/smart'
import { padLabel } from '@/lib/wiring/pins'
import type { CardGeom, PinSpot } from './geom'
import { loadWokwi } from './geom'

export interface PadState {
  wired: boolean
  problem: boolean
  pending: boolean
  /** a drag is hovering over this pin */
  target: boolean
}

const CLS_COLOR: Record<string, string> = {
  power: '#D7263D',
  ground: '#14110F',
  sda: '#1FBF5B',
  scl: '#9AA0A6',
  analog: '#FFC21A',
  pwm: '#D9822B',
  digital: '#1A8CFF',
  onewire: '#1A8CFF',
  load: '#D9822B',
  other: '#9AA0A6',
}

function ArtView({ geom }: { geom: CardGeom }) {
  const ref = useRef<HTMLDivElement>(null)
  const art = geom.art
  useEffect(() => {
    if (!art || !ref.current) return
    let dead = false
    const host = ref.current
    void loadWokwi(art.tag).then(() => {
      if (dead) return
      const el = document.createElement(art.tag)
      el.style.cssText = `transform:scale(${art.scale});transform-origin:0 0;display:block;pointer-events:none`
      host.replaceChildren(el)
    })
    return () => {
      dead = true
      host.replaceChildren()
    }
  }, [art])
  if (!art) return null
  return <div ref={ref} style={{ position: 'absolute', left: 16, top: art.top, width: art.w, height: art.h, pointerEvents: 'none' }} />
}

interface Props {
  node: CNode
  geom: CardGeom
  x: number
  y: number
  state: Record<string, PadState>
  highlight: boolean
  onCardDown: (e: React.PointerEvent, id: string) => void
  onPinDown: (e: React.PointerEvent, node: string, pin: PinSpot) => void
  onPinHover: (e: React.PointerEvent | undefined, node: string, pin: PinSpot) => void
}

export const PartCard = memo(function PartCard({ node, geom, x, y, state, highlight, onCardDown, onPinDown, onPinHover }: Props) {
  const sm = getSmart(node.smartId)
  const helper = !!sm?.helper
  const art = geom.art
  const side = (p: PinSpot) => (p.anchor.x <= 0.5 ? 'left' : p.anchor.x >= geom.w - 0.5 ? 'right' : 'art')
  return (
    <>
    <div
      data-card={node.id}
      onPointerDown={(e) => onCardDown(e, node.id)}
      className={`absolute rounded-2xl border-2 border-ink bg-paper shadow-[var(--shadow-tile)] ${highlight ? 'ring-4 ring-leaf' : ''}`}
      style={{ left: x, top: y, width: geom.w, height: geom.h, touchAction: 'none', cursor: 'grab', zIndex: 1 }}
    >
      {/* header */}
      <div className="flex items-center gap-2 px-3" style={{ height: geom.head, paddingRight: 10 }}>
        <span className="h-6 w-6 shrink-0 rounded-md border-2 border-ink" style={{ background: sm?.color ?? '#ccc' }} />
        <div className="min-w-0">
          <div className={`font-display leading-tight font-extrabold ${helper ? 'line-clamp-2 text-[13px]' : 'truncate text-[15px]'}`}>{node.label}</div>
          {!art && !helper && <div className="truncate font-mono text-[10px] opacity-60">{sm?.hint}</div>}
        </div>
      </div>
      {art && <ArtView geom={geom} />}
      {/* pins */}
      {geom.pins.map((p) => {
        const s = side(p)
        return (
          <div key={p.name}>
            {!art && (
              <span
                className="pointer-events-none absolute truncate font-mono text-[12px] font-semibold"
                style={{ top: p.anchor.y - 8, ...(s === 'left' ? { left: 14, textAlign: 'left' } : { right: 14, textAlign: 'right' }), maxWidth: geom.w / 2 - 22 }}
              >
                {padLabel(p.name, p.meta)}
              </span>
            )}
            {art && s === 'art' && null}
            {art && p.anchor.out.y > 0 && p.anchor.y > art.top + art.h && (
              <span className="pointer-events-none absolute font-mono text-[11px] font-semibold" style={{ left: p.anchor.x + 10, top: p.anchor.y - 8 }}>
                {p.name}
              </span>
            )}
          </div>
        )
      })}
    </div>
    <div style={{ position: 'absolute', left: x, top: y, width: geom.w, height: geom.h, zIndex: 3, pointerEvents: 'none' }}>
      {geom.pins.map((p) => {
        const st = state[p.name]
        const col = CLS_COLOR[p.meta.cls] ?? '#999'
        const wired = st?.wired
        const R = p.r
        return (
            <button
              key={p.name}
              type="button"
              data-pin={p.name}
              data-node={node.id}
              aria-label={p.meta.friendly}
              onPointerDown={(e) => onPinDown(e, node.id, p)}
              onPointerEnter={(e) => onPinHover(e, node.id, p)}
              onPointerLeave={() => onPinHover(undefined, node.id, p)}
              className="absolute rounded-full"
              style={{ left: p.anchor.x - 15, top: p.anchor.y - 15, width: 30, height: 30, touchAction: 'none', cursor: 'crosshair', pointerEvents: 'auto' }}
            >
              <span
                className="absolute rounded-full border-2 border-ink transition-transform"
                style={{
                  left: 15 - R,
                  top: 15 - R,
                  width: R * 2,
                  height: R * 2,
                  background: wired ? col : '#fff',
                  boxShadow: st?.problem ? '0 0 0 3px #D7263D' : st?.pending || st?.target ? '0 0 0 4px #1FBF5B' : undefined,
                  transform: st?.pending || st?.target ? 'scale(1.35)' : undefined,
                  opacity: art && !wired && !st?.problem && !st?.pending && !st?.target ? 0.55 : 1,
                }}
              />
            </button>
        )
      })}
    </div>
    </>
  )
})
