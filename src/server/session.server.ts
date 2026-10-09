/**
 * Signed admin session cookie (HMAC-SHA256 via Web Crypto).
 * Server-only — do not import from client modules.
 */
import {
  deleteCookie,
  getCookie,
  getRequest,
  setCookie,
} from '@tanstack/react-start/server'
import type { AdminRole, AdminSession, SessionRole } from '#/data/adminTypes'
import { defaultPermissions, parsePermissions } from '#/data/adminTypes'
import { isAcceptableHandle } from '#/lib/profileName'
import { getServerEnv } from '#/server/env.server'

const COOKIE = 'hastur_admin'
const TTL_SEC = 60 * 60 * 24 * 14 // 14 days

async function sessionSecret(): Promise<string> {
  return (
    (await getServerEnv('ADMIN_SESSION_SECRET')) ||
    (await getServerEnv('ADMIN_PASSWORD')) ||
    'hastur-dev-insecure-session'
  )
}

async function hmac(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(await sessionSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload),
  )
  return bufferToBase64Url(sig)
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function base64UrlToJson<T>(raw: string): T | null {
  try {
    const pad = raw.length % 4 === 0 ? '' : '='.repeat(4 - (raw.length % 4))
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/') + pad
    return JSON.parse(atob(b64)) as T
  } catch {
    return null
  }
}

function jsonToBase64Url(value: unknown): string {
  const json = JSON.stringify(value)
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

type TokenBody = {
  email: string
  role: SessionRole
  permissions: AdminSession['permissions']
  name?: string | null
  exp: number
}

function sessionRole(role: string | undefined): SessionRole {
  if (role === 'super') return 'super'
  if (role === 'advisor') return 'advisor'
  if (role === 'member') return 'member'
  if (role === 'admin') return 'admin'
  return 'member'
}

function isSecureRequest(): boolean {
  try {
    return getRequest().url.startsWith('https:')
  } catch {
    return false
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return out === 0
}

export async function issueAdminSession(session: AdminSession): Promise<void> {
  const body: TokenBody = {
    email: session.email,
    role: session.role,
    permissions: session.permissions,
    name: session.name,
    exp: Math.floor(Date.now() / 1000) + TTL_SEC,
  }
  const payload = jsonToBase64Url(body)
  const sig = await hmac(payload)
  const token = `${payload}.${sig}`
  setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: TTL_SEC,
    secure: isSecureRequest(),
  })
}

export function clearAdminSession(): void {
  deleteCookie(COOKIE, { path: '/' })
}

export async function readAdminSession(): Promise<AdminSession | null> {
  const token = getCookie(COOKIE)
  if (!token) return null
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = await hmac(payload)
  if (!timingSafeEqual(sig, expected)) return null
  const body = base64UrlToJson<TokenBody>(payload)
  if (!body?.email || !body.exp) return null
  if (body.exp < Math.floor(Date.now() / 1000)) return null
  const role = sessionRole(body.role)
  const permissions =
    role === 'member'
      ? parsePermissions({}, 'admin')
      : parsePermissions(body.permissions, role)
  if (role === 'member') {
    for (const key of Object.keys(permissions) as Array<keyof typeof permissions>) {
      permissions[key] = false
    }
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  return {
    email: body.email.trim().toLowerCase(),
    role,
    permissions,
    has_password: false,
    name: name || null,
    onboarded: role !== 'member',
  }
}

export function sessionFromAdmin(admin: {
  email: string
  role: AdminRole
  permissions: AdminSession['permissions']
  has_password?: boolean
  name?: string | null
}): AdminSession {
  const handle =
    admin.name && isAcceptableHandle(admin.name, admin.email) ? admin.name : null
  return {
    email: admin.email,
    role: admin.role,
    permissions:
      admin.role === 'admin' ? admin.permissions : defaultPermissions(admin.role),
    has_password: Boolean(admin.has_password),
    name: handle,
    onboarded: true,
  }
}
