import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rootwire',
    short_name: 'Rootwire',
    description: 'Plan your garden in 3D, add smart parts, press play.',
    start_url: '/garden',
    display: 'standalone',
    background_color: '#FBF7EE',
    theme_color: '#2B1D14',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  }
}
