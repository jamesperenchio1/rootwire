'use client'
import { CloudIcon, CopyIcon, FolderOpenIcon, PencilSimpleIcon, PlusIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { useUi } from '@/lib/input/ui'
import { createGarden, switchGarden } from '@/lib/library'
import { deleteProject, duplicateProject, listProjects, type ProjectMeta, renameProject, saveProject } from '@/lib/projects'
import { useGarden } from '@/lib/store'
import { fmtWhen, syncReady, useSync } from '@/lib/sync'
import { KIND_INFO, type GardenKind } from '@/model/garden'

const pill = 'flex min-h-9 items-center justify-center gap-1 rounded-full border-2 border-ink px-2.5 text-xs font-semibold disabled:opacity-40'
const btn = `${pill} bg-white hover:bg-sprout/40`

/** open a stored project in place of the one on screen (the one on screen is saved first, and a reload opens the new one) */
export async function switchTo(id: string): Promise<boolean> {
  const ok = await switchGarden(id).catch(() => false)
  if (!ok) useGarden.getState().say('That project could not be read.', true)
  return ok
}

/** every project on this device, plus the ones on the account when signed in */
export function ProjectList({ onOpen }: { onOpen?: () => void }) {
  const current = useGarden((s) => s.garden?.id)
  const stamp = useGarden((s) => s.garden?.updatedAt)
  const [list, setList] = useState<ProjectMeta[]>()
  const [renaming, setRenaming] = useState<{ id: string; name: string }>()
  const session = useSync((s) => s.session)
  const remote = useSync((s) => s.remote)
  const syncing = useSync((s) => s.status === 'busy')

  const refresh = useCallback(() => void listProjects().then(setList), [])
  // the open project's autosave lands 300 ms after an edit, so the list follows it
  useEffect(() => {
    const t = setTimeout(refresh, 400)
    return () => clearTimeout(t)
  }, [refresh, stamp])
  useEffect(() => {
    useSync.getState().init()
  }, [])
  useEffect(() => {
    if (session) void useSync.getState().refreshList()
  }, [session])

  const open = async (id: string) => {
    if (await switchTo(id)) onOpen?.()
  }
  const local = new Set(list?.map((m) => m.id))
  const cloudOnly = (remote ?? []).filter((r) => !local.has(r.id))

  if (!list) return <div className="py-6 text-center font-mono text-xs opacity-60">Reading projects…</div>
  return (
    <div className="flex flex-col gap-4">
      {list.length === 0 && <p className="text-sm opacity-70">No projects on this device yet.</p>}
      <ul className="flex flex-col divide-y-2 divide-ink/10 overflow-hidden rounded-[var(--radius-tile)] border-2 border-ink bg-white" data-testid="project-list">
        {list.map((m) => (
          <li key={m.id} data-testid={`project-row-${m.id}`} className={`flex flex-wrap items-center gap-2 p-3 ${m.id === current ? 'bg-sprout/30' : ''}`}>
            <div className="min-w-0 flex-1">
              {renaming?.id === m.id ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault()
                    const name = renaming.name.trim()
                    if (!name) return
                    if (m.id === current) {
                      useGarden.getState().edit((d) => void (d.name = name), { label: 'Rename project' })
                      // save now rather than waiting for the autosave, so the list shows the new name
                      const g = useGarden.getState().garden
                      if (g) await saveProject(g)
                    } else await renameProject(m.id, name)
                    setRenaming(undefined)
                    refresh()
                  }}
                >
                  <input autoFocus aria-label="Project name" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} onBlur={() => setRenaming(undefined)} className="w-full rounded-lg border-2 border-ink px-2 py-1 text-sm" />
                </form>
              ) : (
                <div className="truncate font-display text-base font-bold">
                  {m.name}
                  {m.id === current && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 align-middle font-sans text-[10px] font-semibold text-paper">open</span>}
                </div>
              )}
              <div className="truncate text-xs opacity-70">
                {KIND_INFO[m.kind as GardenKind]?.label ?? m.kind} · {m.summary}
                {m.place ? ` · ${m.place}` : ''}
              </div>
              <div className="font-mono text-[10px] opacity-50">edited {fmtWhen(Date.parse(m.updatedAt))}</div>
            </div>
            <div className="flex gap-1">
              {m.id !== current && (
                <button type="button" className={btn} onClick={() => open(m.id)}>
                  <FolderOpenIcon size={14} /> Open
                </button>
              )}
              <button type="button" className={btn} aria-label={`Rename ${m.name}`} onClick={() => setRenaming({ id: m.id, name: m.name })}>
                <PencilSimpleIcon size={14} />
              </button>
              <button
                type="button"
                className={btn}
                aria-label={`Duplicate ${m.name}`}
                onClick={async () => {
                  if (m.id === current) {
                    const g = useGarden.getState().garden
                    if (g) await saveProject(g)
                  }
                  await duplicateProject(m.id)
                  refresh()
                }}
              >
                <CopyIcon size={14} />
              </button>
              <button
                type="button"
                className={btn}
                aria-label={`Delete ${m.name}`}
                disabled={m.id === current}
                title={m.id === current ? 'Open another project to delete this one' : 'Delete from this device'}
                onClick={async () => {
                  if (!confirm(`Delete “${m.name}” from this device?${session ? ' A copy saved to your account stays there.' : ' This cannot be undone.'}`)) return
                  await deleteProject(m.id)
                  refresh()
                }}
              >
                <TrashIcon size={14} />
              </button>
            </div>
          </li>
        ))}
      </ul>

      {syncReady() && (
        <section className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold">
            <CloudIcon size={16} /> On your account
          </h3>
          {!session ? (
            <p className="text-xs opacity-70">Sign in from the cloud button in the top bar to open projects saved from other devices.</p>
          ) : remote === undefined ? (
            <p className="font-mono text-xs opacity-60">Asking your account…</p>
          ) : cloudOnly.length === 0 ? (
            <p className="text-xs opacity-70">Everything on your account is already on this device.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {cloudOnly.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-xl border-2 border-ink/20 bg-white px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{r.name}</div>
                    <div className="font-mono text-[10px] opacity-50">saved {fmtWhen(r.updatedAt)}</div>
                  </div>
                  <button
                    type="button"
                    className={btn}
                    disabled={syncing}
                    onClick={async () => {
                      const g = useGarden.getState().garden
                      if (g) await saveProject(g).catch(() => {})
                      await useSync.getState().loadRemote(r.id)
                      refresh()
                      if (useGarden.getState().garden?.id === r.id) onOpen?.()
                    }}
                  >
                    <FolderOpenIcon size={14} /> Open here
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

/** the projects screen, over the app */
export function ProjectsSheet() {
  const on = useUi((s) => s.projects)
  const close = () => useUi.getState().setProjects(false)
  useEffect(() => {
    if (!on) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [on])
  if (!on) return null
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 md:items-center md:p-6" onPointerDown={(e) => e.target === e.currentTarget && close()} data-testid="projects-sheet">
      <div role="dialog" aria-modal="true" aria-label="Projects" className="flex max-h-[88dvh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-t-3xl border-2 border-ink bg-paper p-5 shadow-[var(--shadow-tile)] md:rounded-3xl">
        <header className="flex items-center gap-2">
          <h2 className="flex-1 font-display text-2xl font-extrabold">Projects</h2>
          <button
            type="button"
            className={`${pill} bg-ink text-paper hover:bg-ink/80`}
            onClick={() => {
              close()
              useGarden.getState().startOver()
            }}
          >
            <PlusIcon size={14} weight="bold" /> New project
          </button>
          <button type="button" aria-label="Close" className={`${btn} w-9 px-0`} onClick={close}>
            <XIcon size={16} />
          </button>
        </header>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold opacity-70">Quick start, empty:</span>
          {(Object.keys(KIND_INFO) as GardenKind[]).map((k) => (
            <button key={k} type="button" data-testid={`new-garden-${k}`} className={btn} onClick={() => void createGarden(k).then(close)}>
              <PlusIcon size={12} weight="bold" /> {KIND_INFO[k].label}
            </button>
          ))}
        </div>
        <ProjectList onOpen={close} />
      </div>
    </div>
  )
}
