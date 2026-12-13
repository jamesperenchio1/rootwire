/**
 * What a ray hit means.
 *
 * Plants are drawn as instanced meshes, so one object stands for thousands of items: the mesh
 * carries `userData.itemIds` (one id per instance) and the hit carries `instanceId`. Everything
 * else still puts `userData.itemId` on its group. Both end up as a real item id, which is the
 * contract the pointer handlers, `pickAt` and the inspector already rely on.
 */
import type { Object3D } from 'three'

export function itemIdOf(o: Object3D | null, instanceId?: number): string | undefined {
  let cur: Object3D | null = o
  let guard = 0
  while (cur && guard++ < 64) {
    if (cur.userData?.itemId) return cur.userData.itemId as string
    const ids = cur.userData?.itemIds as string[] | undefined
    if (ids && instanceId !== undefined) {
      const id = ids[instanceId]
      if (id) return id
    }
    cur = cur.parent
  }
  return undefined
}

/** the pipe a hit belongs to, if any (pipes put `userData.pipeId` on their group) */
export function pipeIdOf(o: Object3D | null): string | undefined {
  let cur: Object3D | null = o
  let guard = 0
  while (cur && guard++ < 64) {
    if (cur.userData?.pipeId) return cur.userData.pipeId as string
    cur = cur.parent
  }
  return undefined
}
