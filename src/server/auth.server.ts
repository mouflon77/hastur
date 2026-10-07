/**
 * Admin auth helpers — server-only.
 * Client code must only import createServerFn wrappers from `#/server/auth`.
 */
import {
  canManageAdmins,
  clearPasswordHash,
  consumePasswordReset,
  createPasswordReset,
  deleteAdmin,
  findAdminByEmail,
  listAdmins,
  passwordHashForEmail,
  savePasswordHash,
  upsertAdmin,
} from '#/data/queries/admins'
import {
  addMember,
  findMemberByEmail,
  findMemberByName,
  updateMemberName,
} from '#/data/queries/members'
import { parseProfileName } from '#/lib/profileName'
import {
  isOnboardingComplete,
  onboardingOption,
  onboardingStats,
  type OnboardingAnswers,
  type OnboardingQuestionStats,
} from '#/lib/onboarding'
import {
  answersForMember,
  onboardingCounts,
  upsertOnboardingAnswer,
} from '#/data/queries/onboarding'
import {
  bumpLoginCodeAttempt,
  deleteLoginCodes,
  insertLoginCode,
  latestLoginCode,
  LOGIN_CODE_MAX_ATTEMPTS,
  loginCodeSendBlocked,
} from '#/data/queries/loginCodes'
import {
  ADMIN_PERMISSION_KEYS,
  type AdminPermissions,
  type AdminRole,
  type AdminSession,
  type SessionRole,
  normalizeEmail,
} from '#/data/adminTypes'
import {
  clearAdminSession,
  issueAdminSession,
  readAdminSession,
  sessionFromAdmin,
} from '#/server/session.server'
import { getServerEnv } from '#/server/env.server'
import {
  assertPasswordLength,
  hashPassword,
  verifyPassword,
} from '#/server/password.server'

async function adminPasswordConfigured(): Promise<boolean> {
  return Boolean(await getServerEnv('ADMIN_PASSWORD'))
}

async function passwordMatches(input: string): Promise<boolean> {
  const expected = (await getServerEnv('ADMIN_PASSWORD')) ?? ''
  if (!expected) return false
  if (input.length !== expected.length) return false
  let out = 0
  for (let i = 0; i < input.length; i++) {
    out |= input.charCodeAt(i) ^ expected.charCodeAt(i)
  }
  return out === 0
}

export async function requireAdminSession(): Promise<AdminSession> {
  const session = await readAdminSession()
  if (!session || session.role === 'member') throw new Error('Unauthorized')
  const admin = await findAdminByEmail(session.email)
  if (!admin) {
    clearAdminSession()
    throw new Error('Unauthorized')
  }
  return sessionFromAdmin(admin)
}

/** Admin or whitelisted member. */
export async function requireSignedInSession(): Promise<AdminSession> {
  const session = await getAdminSession()
  if (!session) throw new Error('Unauthorized')
  return session
}

export async function requireSuperSession(): Promise<AdminSession> {
  const session = await requireAdminSession()
  if (!canManageAdmins(session)) {
    throw new Error('Forbidden — super admin required')
  }
  return session
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const session = await readAdminSession()
  if (!session) return null
  if (session.role === 'member') {
    const member = await findMemberByEmail(session.email)
    if (!member) {
      clearAdminSession()
      return null
    }
    const answers = await answersForMember(member.id)
    return {
      ...session,
      name: member.name,
      onboarded: isOnboardingComplete(answers),
    }
  }
  const admin = await findAdminByEmail(session.email)
  if (!admin) {
    clearAdminSession()
    return null
  }
  const hash = await passwordHashForEmail(admin.email)
  return sessionFromAdmin({
    ...admin,
    has_password: Boolean(hash?.startsWith('pbkdf2:')),
  })
}

function memberSession(
  email: string,
  name: string | null,
  onboarded: boolean,
): AdminSession {
  const permissions = Object.fromEntries(
    ADMIN_PERMISSION_KEYS.map((key) => [key, false]),
  ) as AdminPermissions
  return {
    email,
    role: 'member',
    permissions,
    has_password: false,
    name,
    onboarded,
  }
}

export async function setProfileName(raw: string): Promise<AdminSession> {
  const session = await requireSignedInSession()
  if (session.role !== 'member') {
    throw new Error('Profile names are for signed-up accounts')
  }
  const name = parseProfileName(raw)
  if (name.toLowerCase() === session.name?.toLowerCase()) return session
  const taken = await findMemberByName(name)
  if (taken && taken.email !== session.email) {
    throw new Error('That name is already taken')
  }
  await updateMemberName(session.email, name)
  const next = memberSession(session.email, name, session.onboarded)
  await issueAdminSession(next)
  return next
}

export async function getMyOnboarding(): Promise<OnboardingAnswers> {
  const session = await requireSignedInSession()
  if (session.role !== 'member') return {}
  const member = await findMemberByEmail(session.email)
  if (!member) return {}
  return answersForMember(member.id)
}

export async function saveOnboardingAnswer(input: {
  questionId: string
  optionId: string
}): Promise<AdminSession> {
  const session = await requireSignedInSession()
  if (session.role !== 'member') {
    throw new Error('Onboarding is for signed-up profiles')
  }
  const choice = onboardingOption(input.questionId, input.optionId)
  const member = await findMemberByEmail(session.email)
  if (!member) throw new Error('Account not found')
  await upsertOnboardingAnswer(member.id, choice.questionId, choice.optionId)
  const answers = await answersForMember(member.id)
  const next = memberSession(
    session.email,
    member.name,
    isOnboardingComplete(answers),
  )
  await issueAdminSession(next)
  return next
}

export async function onboardingStatsForAdmin(): Promise<OnboardingQuestionStats[]> {
  await requireAdminSession()
  const rows = await onboardingCounts()
  return onboardingStats(
    rows.map((row) => ({
      question_id: row.question_id,
      option_id: row.option_id,
      count: Number(row.count) || 0,
    })),
  )
}

async function accessRole(email: string): Promise<SessionRole | null> {
  const admin = await findAdminByEmail(email)
  if (admin) return admin.role
  const member = await findMemberByEmail(email)
  if (member) return 'member'
  return null
}

function randomLoginCode(): string {
  const digits: string[] = []
  while (digits.length < 8) {
    const buf = new Uint8Array(16)
    crypto.getRandomValues(buf)
    for (const byte of buf) {
      if (digits.length === 8) break
      if (byte >= 250) continue
      digits.push(String(byte % 10))
    }
  }
  return digits.join('')
}

async function hashLoginCode(email: string, code: string): Promise<string> {
  const pepper =
    (await getServerEnv('ADMIN_SESSION_SECRET')) ||
    (await getServerEnv('ADMIN_PASSWORD')) ||
    'hastur-dev-insecure-session'
  const data = new TextEncoder().encode(`${pepper}:${email}:${code}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function hashesMatch(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return out === 0
}

/** Anyone with an email can request a code. Admins and new profiles share this path. */
export async function requestLoginCode(email: string): Promise<{ ok: true }> {
  const key = await getServerEnv('RESEND_API_KEY')
  const from = await getServerEnv('RESEND_FROM')
  if (!key || !from) throw new Error('Sign-in email is not set up yet')
  const normalized = normalizeEmail(email)
  if (await loginCodeSendBlocked(normalized)) return { ok: true }
  const code = randomLoginCode()
  await insertLoginCode(normalized, await hashLoginCode(normalized, code))
  try {
    const { sendLoginCodeEmail } = await import('#/server/resend.server')
    await sendLoginCodeEmail(normalized, code)
  } catch (err) {
    await deleteLoginCodes(normalized)
    throw err
  }
  return { ok: true }
}

export async function verifyLoginCode(input: {
  email: string
  code: string
}): Promise<AdminSession> {
  const normalized = normalizeEmail(input.email)
  const code = input.code.replace(/\s/g, '')
  const row = await latestLoginCode(normalized)
  const fail = (): never => {
    throw new Error('That code is wrong or expired')
  }
  if (!row) fail()
  if (Date.parse(row!.expires_at) < Date.now() || row!.attempts >= LOGIN_CODE_MAX_ATTEMPTS) {
    await deleteLoginCodes(normalized)
    fail()
  }
  const attempts = await bumpLoginCodeAttempt(row!.id)
  const expected = row!.code_hash
  const actual = await hashLoginCode(normalized, code)
  if (!hashesMatch(expected, actual)) {
    if (attempts >= LOGIN_CODE_MAX_ATTEMPTS) await deleteLoginCodes(normalized)
    fail()
  }
  await deleteLoginCodes(normalized)
  let role = await accessRole(normalized)
  if (!role) {
    await addMember(normalized, 'signup')
    role = 'member'
  }
  if (role === 'member') {
    const member = await findMemberByEmail(normalized)
    const answers = member ? await answersForMember(member.id) : {}
    const session = memberSession(
      normalized,
      member?.name ?? null,
      isOnboardingComplete(answers),
    )
    await issueAdminSession(session)
    return session
  }
  const admin = await findAdminByEmail(normalized)
  if (!admin) fail()
  const session = sessionFromAdmin(admin!)
  await issueAdminSession(session)
  return session
}

export async function loginAdmin(input: {
  email: string
  password: string
}): Promise<AdminSession> {
  const admin = await findAdminByEmail(input.email)
  if (!admin) throw new Error('Invalid email or password')
  const hash = await passwordHashForEmail(admin.email)
  if (hash?.startsWith('pending:')) {
    throw new Error('Use the set-password link from an admin')
  }
  if (hash) {
    if (!(await verifyPassword(input.password, hash))) {
      throw new Error('Invalid email or password')
    }
    const session = sessionFromAdmin({ ...admin, has_password: true })
    await issueAdminSession(session)
    return session
  }
  if (!(await adminPasswordConfigured())) {
    throw new Error(
      'No password on this email yet. Ask an admin for a set-password link.',
    )
  }
  if (!(await passwordMatches(input.password))) {
    throw new Error('Invalid email or password')
  }
  const session = sessionFromAdmin({ ...admin, has_password: false })
  await issueAdminSession(session)
  return session
}

export async function setOwnPassword(input: {
  currentPassword: string
  nextPassword: string
}): Promise<AdminSession> {
  const session = await requireAdminSession()
  const admin = await findAdminByEmail(session.email)
  if (!admin) throw new Error('Unauthorized')
  const hash = await passwordHashForEmail(admin.email)
  const currentOk = hash
    ? await verifyPassword(input.currentPassword, hash)
    : await passwordMatches(input.currentPassword)
  if (!currentOk) throw new Error('Current password is wrong')
  assertPasswordLength(input.nextPassword)
  await savePasswordHash(admin.email, await hashPassword(input.nextPassword))
  const next = sessionFromAdmin({ ...admin, has_password: true })
  await issueAdminSession(next)
  return next
}

export async function setPasswordFromReset(input: {
  token: string
  password: string
}): Promise<AdminSession> {
  assertPasswordLength(input.password)
  const email = await consumePasswordReset(input.token)
  if (!email) throw new Error('This reset link is invalid or expired')
  const admin = await findAdminByEmail(email)
  if (!admin) throw new Error('Email is not on the allowlist')
  await savePasswordHash(email, await hashPassword(input.password))
  const session = sessionFromAdmin({ ...admin, has_password: true })
  await issueAdminSession(session)
  return session
}

export async function resetLinkForSuper(email: string): Promise<{ token: string }> {
  await requireSuperSession()
  const admin = await findAdminByEmail(email)
  if (!admin) throw new Error('Email is not on the allowlist')
  await clearPasswordHash(admin.email)
  const token = await createPasswordReset(admin.email)
  return { token }
}

export async function logoutAdmin(): Promise<void> {
  clearAdminSession()
}

export async function listAdminsForSuper(): Promise<
  Awaited<ReturnType<typeof listAdmins>>
> {
  await requireSuperSession()
  return listAdmins()
}

export async function upsertAdminForSuper(input: {
  email: string
  role: AdminRole
  permissions?: Partial<AdminPermissions>
}) {
  const actor = await requireSuperSession()
  const permissions = sanitizePermissions(input.role, input.permissions)
  return upsertAdmin({
    email: input.email,
    role: input.role,
    permissions,
    createdBy: actor.email,
  })
}

export async function listMembersForSuper() {
  await requireSuperSession()
  const { listMembers } = await import('#/data/queries/members')
  return listMembers()
}

export async function addMemberForSuper(email: string) {
  const actor = await requireSuperSession()
  const { addMember } = await import('#/data/queries/members')
  if (await findAdminByEmail(email)) {
    throw new Error('That email is already an admin')
  }
  return addMember(email, actor.email)
}

export async function deleteMemberForSuper(email: string) {
  await requireSuperSession()
  const { deleteMember } = await import('#/data/queries/members')
  await deleteMember(email)
}

export async function deleteAdminForSuper(email: string) {
  const actor = await requireSuperSession()
  if (normalizeEmail(email) === actor.email) {
    throw new Error('Cannot remove your own admin access')
  }
  await deleteAdmin(email)
}

function sanitizePermissions(
  role: AdminRole,
  patch?: Partial<AdminPermissions>,
): Partial<AdminPermissions> {
  const out: Partial<AdminPermissions> = {}
  if (!patch) return out
  for (const key of ADMIN_PERMISSION_KEYS) {
    if (typeof patch[key] === 'boolean') out[key] = patch[key]
  }
  if (role === 'super') out.manage_admins = true
  return out
}
