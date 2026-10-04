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
  resetLinkForSuperFn,
  upsertAdminFn,
} from '#/server/auth'
import { cn } from '#/lib/cn'

export function AdminUsersPanel({ session }: { session: AdminSession }) {
  const listFn = useServerFn(listAdminsFn)
  const upsertFn = useServerFn(upsertAdminFn)
  const deleteFn = useServerFn(deleteAdminFn)
  const resetFn = useServerFn(resetLinkForSuperFn)
  const [resetFor, setResetFor] = useState<string | null>(null)
  const [resetUrl, setResetUrl] = useState<string | null>(null)
  const canManage = session.role === 'super' || session.permissions.manage_admins

  const [admins, setAdmins] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const [editingEmail, setEditingEmail] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AdminRole>('admin')
  const [permissions, setPermissions] = useState<AdminPermissions>(
    defaultPermissions('admin'),
  )

  const isEditing = Boolean(editingEmail)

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

  const sorted = useMemo(
    () =>
      (admins ?? []).slice().sort((a, b) => a.email.localeCompare(b.email)),
    [admins],
  )

  function resetForm() {
    setEditingEmail(null)
    setEmail('')
    setRole('admin')
    setPermissions(defaultPermissions('admin'))
  }

  function startEdit(a: AdminUser) {
    if (a.from_env) return
    setError(null)
    setEditingEmail(a.email)
    setEmail(a.email)
    setRole(a.role)
    setPermissions({ ...a.permissions })
  }

  function onRoleChange(next: AdminRole) {
    setRole(next)
    if (next === 'super') {
      setPermissions(defaultPermissions('super'))
    } else if (role === 'super') {
      // Downgrading from super — keep checkboxes but drop manage_admins default-on
      setPermissions((p) => ({ ...p, manage_admins: false }))
    }
  }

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
          Allowlist emails. Each person chooses their own password. Until they
          do, the shared admin password still signs them in. Reset clears that
          password and gives you a one-time link to send them.
        </p>
      </div>

      <ul className="space-y-2">
        {sorted.map((a) => {
          const active = editingEmail === a.email
          return (
            <li
              key={a.id}
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5',
                active
                  ? 'border-brand/40 bg-brand/10'
                  : 'border-white/8 bg-black/25',
              )}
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
                  {a.has_password ? 'own password' : 'shared password'}
                  {' · '}
                  {ADMIN_PERMISSION_KEYS.filter((k) => a.permissions[k])
                    .map((k) => ADMIN_PERMISSION_LABELS[k])
                    .join(', ') || 'no permissions'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={pending}
                  className="btn-glass text-xs"
                  onClick={() =>
                    start(async () => {
                      setError(null)
                      setResetUrl(null)
                      try {
                        const { token } = await resetFn({
                          data: { email: a.email },
                        })
                        const url = `${window.location.origin}/settings?reset=${encodeURIComponent(token)}`
                        setResetFor(a.email)
                        setResetUrl(url)
                        setAdmins(await listFn())
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Reset failed',
                        )
                      }
                    })
                  }
                >
                  Reset password
                </button>
                {!a.from_env ? (
                  <>
                    <button
                      type="button"
                      disabled={pending}
                      className="btn-glass text-xs"
                      onClick={() => startEdit(a)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={pending || a.email === session.email}
                      className="btn-glass text-xs"
                      title={
                        a.email === session.email
                          ? 'Cannot remove your own access'
                          : undefined
                      }
                      onClick={() =>
                        start(async () => {
                          setError(null)
                          try {
                            await deleteFn({ data: { email: a.email } })
                            if (editingEmail === a.email) resetForm()
                            setAdmins(await listFn())
                          } catch (err) {
                            setError(
                              err instanceof Error
                                ? err.message
                                : 'Remove failed',
                            )
                          }
                        })
                      }
                    >
                      Remove
                    </button>
                  </>
                ) : (
                  <p className="text-[10px] text-muted-foreground">
                    Managed via env
                  </p>
                )}
              </div>
            </li>
          )
        })}
        {admins && sorted.length === 0 ? (
          <li className="text-xs text-muted-foreground">No DB admins yet.</li>
        ) : null}
      </ul>

      {resetUrl && resetFor ? (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">
            Set-password link for {resetFor}. It works once, for 24 hours. Their
            old password no longer signs them in.
          </p>
          <input
            readOnly
            value={resetUrl}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs text-foreground"
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      ) : null}

      <form
        className="space-y-4 border-t border-white/8 pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          start(async () => {
            try {
              await upsertFn({
                data: {
                  email: isEditing ? editingEmail! : email,
                  role,
                  permissions,
                },
              })
              resetForm()
              setAdmins(await listFn())
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Save failed')
            }
          })
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            {isEditing ? `Edit · ${editingEmail}` : 'Add admin'}
          </p>
          {isEditing ? (
            <button
              type="button"
              className="text-[11px] font-semibold text-muted-foreground hover:text-foreground"
              onClick={resetForm}
            >
              Cancel edit
            </button>
          ) : null}
        </div>

        {!isEditing ? (
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="colleague@example.com"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        ) : (
          <p className="rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-muted-foreground">
            {editingEmail}
            <span className="ml-2 text-[10px] uppercase tracking-wide">
              email locked while editing
            </span>
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {(['admin', 'super'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onRoleChange(r)}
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
            Rights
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
          {pending
            ? 'Saving…'
            : isEditing
              ? 'Save changes'
              : 'Add admin'}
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
