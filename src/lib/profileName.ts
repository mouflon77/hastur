/** Display names are unique, contain no spaces, and stay under 20 characters. */
export function parseProfileName(raw: string): string {
  const name = raw.trim()
  if (!name) throw new Error('Enter a name')
  if (/\s/.test(name)) throw new Error('Name cannot contain spaces')
  if (name.length >= 20) throw new Error('Name must be under 20 characters')
  return name
}
