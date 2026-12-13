'use client'

import { isPreviewing } from '@/lib/ai/preview'
import { CloudArrowDownIcon, CloudArrowUpIcon, CloudCheckIcon, SignInIcon, SignOutIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useGarden } from '@/lib/store'
import { bindGarden, fmtWhen, syncHost, syncReady, useSync } from '@/lib/sync'

// the sync code never imports the store itself, so it is handed over once here
bindGarden(useGarden)

/** pushes this device's garden a few seconds after the last edit, if you asked for it */
export function AutoSync() {
  const stamp = useGarden((s) => s.garden?.updatedAt)
  const session = useSync((s) => s.session)
  const auto = useSync((s) => s.auto)

  useEffect(() => {
    if (!stamp || !session || !auto) return
    const t = setTimeout(() => {
      if (useSync.getState().status === 'busy' || isPreviewing()) return
      void useSync.getState().upload()
    }, 4000)
    return () => clearTimeout(t)
  }, [stamp, session, auto])

  return null
}

const field = 'w-full rounded-lg border-2 border-ink bg-white px-2.5 py-1.5 text-sm'
const pill = 'flex items-center justify-center gap-1.5 rounded-full border-2 border-ink px-3 py-1.5 text-xs font-semibold'

export function SyncButton() {
  const [open, setOpen] = useState(false)
  const session = useSync((s) => s.session)
  const status = useSync((s) => s.status)
  const error = useSync((s) => s.error)
  const at = useSync((s) => s.at)
  const auto = useSync((s) => s.auto)
  const conflict = useSync((s) => s.conflict)
  const remote = useSync((s) => s.remote)
  const mine = useGarden((s) => s.garden?.id)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const init = useSync((s) => s.init)
  useEffect(() => {
    init()
  }, [init])

  // opening the panel asks the account what it holds, so "Load" is never a guess
  useEffect(() => {
    if (open && session) void useSync.getState().refreshList()
  }, [open, session])

  const ready = syncReady()
  const working = busy || status === 'busy'
  const [mode, setMode] = useState<'in' | 'up'>('in')

  const enter = async (create: boolean) => {
    setBusy(true)
    try {
      await useSync.getState().emailIn(email, password, create)
      setPassword('')
    } catch {
      // the store already holds the plain-English reason
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid="sync"
        aria-label={session ? 'My account' : 'Sign in to keep my garden'}
        aria-pressed={open}
        title={session ? 'Saved to your account' : 'Sign in and keep this garden in your account'}
        onClick={() => setOpen((o) => !o)}
        className={`${pill} ${session ? 'bg-sprout/60' : 'bg-white'} h-10 w-10 p-0 sm:h-auto sm:w-auto sm:px-2 sm:py-1.5`}
      >
        {session ? <CloudCheckIcon size={18} weight="duotone" /> : <SignInIcon size={18} weight="duotone" />}
        <span className="hidden sm:inline">{session ? 'Saved' : 'Sign in'}</span>
      </button>

      {open && (
        <div
          data-testid="sync-panel"
          className="fixed inset-x-0 bottom-[4.1rem] z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-t-2xl border-2 border-ink bg-paper p-3 shadow-[var(--shadow-tile)] md:inset-x-auto md:top-20 md:right-3 md:bottom-auto md:max-h-[calc(100dvh-6rem)] md:w-80 md:rounded-2xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">My account</h2>
              <p className="font-mono text-[10px] opacity-60">{ready ? syncHost() : 'no account server in this build'}</p>
            </div>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-ink bg-white">
              ×
            </button>
          </div>

          {!ready && (
            <p className="rounded-lg border-2 border-ink/20 bg-white p-2 text-[11px] opacity-70">
              This copy of Rootwire was built without account details, so the garden stays on this device. Save a copy from Settings to move it.
            </p>
          )}

          {ready && !session && (
            <>
              <p className="text-[11px] opacity-70">
                Your garden keeps working without an account. Signing in copies it to your own database so you can open it on another device.
              </p>
              <label className="flex flex-col gap-1 text-[11px] font-semibold">
                Email
                <input
                  className={field}
                  type="email"
                  autoComplete="username"
                  value={email}
                  data-testid="sync-email"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-semibold">
                Password
                <input
                  className={field}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  data-testid="sync-password"
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && email && password) void enter(mode === 'up')
                  }}
                />
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={working || !email || !password}
                  onClick={() => {
                    setMode('in')
                    void enter(false)
                  }}
                  className={`${pill} flex-1 bg-leaf text-paper disabled:opacity-40`}
                >
                  {working && mode === 'in' ? 'Signing in…' : 'Sign in'}
                </button>
                <button
                  type="button"
                  disabled={working || !email || !password}
                  onClick={() => {
                    setMode('up')
                    void enter(true)
                  }}
                  className={`${pill} flex-1 bg-white disabled:opacity-40`}
                >
                  {working && mode === 'up' ? 'Creating…' : 'Create account'}
                </button>
              </div>
              <p className="text-[10px] opacity-55">
                First time? Create the account, then check your email for the confirmation link before signing in.
              </p>
            </>
          )}

          {session && (
            <>
              <p className="text-[11px]">
                Signed in as <b>{session.email}</b>
              </p>
              <p className="text-[11px] opacity-60">Last saved {fmtWhen(at)}</p>

              {conflict && (
                <div className="rounded-lg border-2 border-bloom bg-bloom/10 p-2 text-[11px]">
                  <p className="flex items-center gap-1 font-semibold">
                    <WarningCircleIcon size={13} weight="duotone" /> Your account has a newer copy.
                  </p>
                  <p className="mt-0.5 opacity-70">Saved {fmtWhen(conflict.updatedAt)}. Pick which one to keep.</p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button type="button" onClick={() => void useSync.getState().download()} className={`${pill} flex-1 bg-white`}>
                      Use the account copy
                    </button>
                    <button type="button" onClick={() => void useSync.getState().upload()} className={`${pill} flex-1 bg-leaf text-paper`}>
                      Keep this device
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="sync-upload"
                  disabled={working}
                  onClick={() => void useSync.getState().upload()}
                  className={`${pill} bg-sprout/60 disabled:opacity-40`}
                >
                  <CloudArrowUpIcon size={14} weight="duotone" /> Save
                </button>
                <button
                  type="button"
                  data-testid="sync-download"
                  disabled={working}
                  onClick={() => void useSync.getState().download()}
                  className={`${pill} bg-white disabled:opacity-40`}
                >
                  <CloudArrowDownIcon size={14} weight="duotone" /> Load
                </button>
              </div>

              {remote && remote.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="text-[10px] font-bold tracking-wide uppercase opacity-60">On my account</p>
                  {remote.slice(0, 4).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      data-testid="sync-garden"
                      disabled={working}
                      onClick={() => void useSync.getState().loadRemote(r.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl border-2 px-2 py-1.5 text-left disabled:opacity-40 ${
                        r.id === mine ? 'border-leaf bg-leaf/15' : 'border-ink/20 bg-white'
                      }`}
                    >
                      <span className="truncate text-[11px] font-semibold">{r.name}</span>
                      <span className="shrink-0 font-mono text-[10px] opacity-60">{fmtWhen(r.updatedAt)}</span>
                    </button>
                  ))}
                </div>
              )}

              <label className="flex items-center gap-2 text-[11px] font-semibold">
                <input
                  type="checkbox"
                  checked={auto}
                  onChange={(e) => useSync.getState().setAuto(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-leaf)]"
                />
                Keep this device and my account in step
              </label>

              <button type="button" onClick={() => void useSync.getState().out()} className={`${pill} bg-white`}>
                <SignOutIcon size={14} weight="duotone" /> Sign out
              </button>
            </>
          )}

          {error && <p className="rounded-lg border-2 border-bloom bg-bloom/10 p-2 text-[11px]">{error}</p>}
        </div>
      )}
    </>
  )
}
