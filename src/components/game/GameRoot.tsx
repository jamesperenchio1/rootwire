'use client'
import { useEffect } from 'react'
import { gameGate } from '@/game/gate'
import { startGameLoop } from '@/game/loop'
import { setEditGate } from '@/lib/store'
import { FarmPanel } from './FarmPanel'
import { GameHud } from './GameHud'

/** wires the game into the app once: the edit gate, the loop, and the screens. Does nothing in a free garden. */
export function GameRoot() {
  useEffect(() => {
    setEditGate(gameGate)
    const stop = startGameLoop()
    return () => {
      stop()
      setEditGate(undefined)
    }
  }, [])
  return (
    <>
      <GameHud />
      <FarmPanel />
    </>
  )
}
