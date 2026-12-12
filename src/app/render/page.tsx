import type { Metadata } from 'next'
import { Render } from './Render'

export const metadata: Metadata = { title: 'Render', robots: { index: false } }

export default function RenderPage() {
  return <Render />
}
