import type { Metadata } from 'next'
import { Look } from './Look'

export const metadata: Metadata = { title: 'Plant look', robots: { index: false } }

export default function LookPage() {
  return <Look />
}
