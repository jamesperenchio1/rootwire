import type { Metadata } from 'next'
import { GardenApp } from '@/components/garden/GardenApp'

export const metadata: Metadata = { title: 'My garden · Rootwire' }

export default function GardenPage() {
  return <GardenApp />
}
