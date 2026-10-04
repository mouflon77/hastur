const KEY = 'hastur-watch'
const MAX = 40

export function readWatched(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw.filter((id): id is string => typeof id === 'string').slice(0, MAX)
  } catch {
    return []
  }
}

export function writeWatched(ids: string[]): string[] {
  const next = [...new Set(ids)].slice(0, MAX)
  window.localStorage.setItem(KEY, JSON.stringify(next))
  return next
}

export function toggleWatched(id: string): string[] {
  const current = readWatched()
  const next = current.includes(id)
    ? current.filter((item) => item !== id)
    : [id, ...current]
  return writeWatched(next)
}
