/** Hooks the 3D scene registers so keys and menus (outside the canvas) can drive the camera and the drag. */
export interface CameraApi {
  /** world direction the camera looks along on the ground */
  forward: () => { x: number; z: number }
  /** slide the view by metres (world x, z) */
  pan: (dx: number, dz: number) => void
  zoom: (factor: number) => void
  /** frame these items, or the whole garden when none */
  frame: (ids?: string[]) => void
  home: () => void
  /** screen pixel -> ground point (undefined when the ray misses) */
  ground: (clientX: number, clientY: number) => { x: number; z: number } | undefined
  /** where the canvas is on the page */
  rect: () => DOMRect | undefined
  /** world point -> page pixels */
  toScreen: (x: number, y: number, z: number) => { x: number; y: number } | undefined
}

export const bus: { camera?: CameraApi; cancelDrag: () => boolean; /** when the last box selection ended (ms) */ lastBoxAt: number } = {
  camera: undefined,
  cancelDrag: () => false,
  lastBoxAt: -1e9,
}
