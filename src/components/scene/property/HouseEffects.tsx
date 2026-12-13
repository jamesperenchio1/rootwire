'use client'
/**
 * Finishing passes for the house on capable machines: ambient occlusion (the soft dark where walls meet floors and
 * furniture stands on the rug), a gentle bloom on lit lamps, filmic (AgX) tone mapping and edge smoothing. Off on
 * the low quality setting and while walking on a phone-class tier; the scene looks right without them.
 */
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing'
import { useQuality } from '@/lib/quality'

export function HouseEffects() {
  const tier = useQuality((s) => s.tier)
  if (tier === 'low') return null
  const high = tier === 'high'
  return (
    <EffectComposer multisampling={0}>
      <N8AO aoRadius={0.9} distanceFalloff={0.6} intensity={high ? 2.4 : 1.8} quality={high ? 'medium' : 'performance'} halfRes={!high} />
      <Bloom mipmapBlur intensity={0.35} luminanceThreshold={0.9} luminanceSmoothing={0.2} />
      <ToneMapping />
      <SMAA />
    </EffectComposer>
  )
}
