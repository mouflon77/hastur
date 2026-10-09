/** A public handle: no spaces, no email address, under 20 characters. */
export function parseProfileName(raw: string): string {
  const name = raw.trim()
  if (!name) throw new Error('Enter a handle')
  if (/\s/.test(name)) throw new Error('Handle cannot contain spaces')
  if (name.includes('@')) throw new Error('Use a handle, not an email address')
  if (name.length >= 20) throw new Error('Handle must be under 20 characters')
  return name
}

/** Missing names and email-shaped names have to be replaced on the next sign-in. */
export function isAcceptableHandle(
  name: string | null | undefined,
  email?: string | null,
): boolean {
  if (!name) return false
  if (/\s/.test(name) || name.includes('@') || name.length >= 20) return false
  if (email && name.toLowerCase() === email.trim().toLowerCase()) return false
  return true
}

export function needsProfileHandle(session: {
  name: string | null
  email: string
} | null): boolean {
  if (!session) return false
  return !isAcceptableHandle(session.name, session.email)
}
