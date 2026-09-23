import { useServerFn } from '@tanstack/react-start'
import { useEffect, useMemo, useState, useTransition } from 'react'
import {
  ADMIN_PERMISSION_KEYS,
  ADMIN_PERMISSION_LABELS,
  type AdminPermissionKey,
  type AdminPermissions,
  type AdminRole,
  type AdminSession,
  type AdminUser,
  defaultPermissions,
} from '#/data/adminTypes'
import {
  deleteAdminFn,
  listAdminsFn,
  upsertAdminFn,
} from '#/server/auth'
import { cn } from '#/lib/cn'

export function AdminUsersPanel({ session }: { session: AdminSession }) {
  const listFn = useServerFn(listAdminsFn)
  const upsertFn = useServerFn(upsertAdminFn)
  const deleteFn = useServerFn(deleteAdminFn)
  const canManage = session.role === 'super' || session.permissions.manage_admins

  const [admins, setAdmins] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AdminRole>('admin')
  const [permissions, setPermissions] = useState<AdminPermissions>(
    defaultPermissions('admin'),
  )

  useEffect(() => {
    if (!canManage) return
    start(async () => {
      try {
        setAdmins(await listFn())
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load admins')
      }
    })
  }, [canManage, listFn])

  useEffect(() => {
    setPermissions(defaultPermissions(role))
  }, [role])

  const sorted = useMemo(
    () =>
      (admins ?? []).slice().sort((a, b) => a.email.localeCompare(b.email)),
    [admins],
  )

  if (!canManage) {
    return (
      <div className="panel space-y-2 p-5">
        <h2 className="text-sm font-semibold tracking-tight">Admin users</h2>
        <p className="text-xs text-muted-foreground">
          Signed in as <span className="text-foreground">{session.email}</span> (
          {session.role}). Only super admins can manage the allowlist.
        </p>
      </div>
    )
  }

  return (
    <div className="panel space-y-5 p-5 md:p-6">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Admin users</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Allowlist emails for Settings. Env super:{' '}
          <code className="text-foreground">SUPER_ADMIN_EMAIL</code>. Permission
          checkboxes are saved now; per-panel enforcement can be tightened later.
        </p>
      </div>

      <ul className="space-y-2">
        {sorted.map((a) => (
          <li
            key={a.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {a.email}
                {a.from_env ? (
                  <span className="ml-2 text-[10px] font-bold tracking-wide text-brand uppercase">
                    env super
                  </span>
                ) : null}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {a.role}
                {' · '}
                {ADMIN_PERMISSION_KEYS.filter((k) => a.permissions[k]).length}/
                {ADMIN_PERMISSION_KEYS.length} permissions
              </p>
            </div>
            {!a.from_env ? (
              <button
                type="button"
                disabled={pending}
                className="btn-glass text-xs"
                onClick={() =>
                  start(async () => {
                    setError(null)
                    try {
                      await deleteFn({ data: { email: a.email } })
                      setAdmins(await listFn())
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'Remove failed',
                      )
                    }
                  })
                }
              >
                Remove
              </button>
            ) : null}
          </li>
        ))}
        {admins && sorted.length === 0 ? (
          <li className="text-xs text-muted-foreground">No DB admins yet.</li>
        ) : null}
      </ul>

      <form
        className="space-y-4 border-t border-white/8 pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          start(async () => {
            try {
              await upsertFn({
                data: { email, role, permissions },
              })
              setEmail('')
              setRole('admin')
              setPermissions(defaultPermissions('admin'))
              setAdmins(await listFn())
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Save failed')
            }
          })
        }}
      >
        <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          Add / update admin
        </p>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="colleague@example.com"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
        />
        <div className="flex flex-wrap gap-2">
          {(['admin', 'super'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-xs font-bold tracking-wide',
                role === r
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 text-muted-foreground',
              )}
            >
              {r}
            </button>
          ))}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
            Access (later enforcement)
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ADMIN_PERMISSION_KEYS.map((key) => (
              <PermissionCheck
                key={key}
                permKey={key}
                checked={permissions[key]}
                disabled={role === 'super' && key === 'manage_admins'}
                onChange={(v) =>
                  setPermissions((p) => ({ ...p, [key]: v }))
                }
              />
            ))}
          </div>
        </fieldset>

        <button type="submit" disabled={pending} className="btn-amber">
          {pending ? 'Saving…' : 'Save admin'}
        </button>
        {error ? <p className="text-xs text-risk">{error}</p> : null}
      </form>
    </div>
  )
}

function PermissionCheck({
  permKey,
  checked,
  disabled,
  onChange,
}: {
  permKey: AdminPermissionKey
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2 rounded-lg border border-white/8 bg-black/20 px-2.5 py-2 text-xs',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="font-medium text-foreground">
          {ADMIN_PERMISSION_LABELS[permKey]}
        </span>
      </span>
    </label>
  )
}
