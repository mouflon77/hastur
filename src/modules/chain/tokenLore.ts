/**
 * The story a token tells about itself.
 * FOMO shows the same Dex socials as the launch page. A linked X post or
 * profile bio is the description of what that coin is about.
 */

export type LaunchSocial = {
  type: string
  url: string
  /** Post text or profile bio, when we could read it. */
  text: string | null
}

export type LaunchStory = {
  description: string
  socials: LaunchSocial[]
}

type DexInfo = {
  websites?: Array<{ url?: string }>
  socials?: Array<{ url?: string; type?: string }>
}

const MAX_PER_PASS = 4

/** Pull socials for a few unchecked launches. Skips any whose text we could not read. */
export async function fillLaunchStories(
  launches: Array<{ address: string }>,
): Promise<Map<string, LaunchStory>> {
  const out = new Map<string, LaunchStory>()
  const batch = launches.slice(0, MAX_PER_PASS)
  if (!batch.length) return out

  const byAddr = new Map<string, DexInfo>()
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${batch.map((l) => l.address).join(',')}`,
      { signal: AbortSignal.timeout(12000) },
    )
    if (res.ok) {
      const json = (await res.json()) as {
        pairs?: Array<{ baseToken?: { address?: string }; info?: DexInfo }>
      }
      for (const pair of json.pairs ?? []) {
        const addr = pair.baseToken?.address?.toLowerCase()
        if (!addr || byAddr.has(addr) || !pair.info) continue
        byAddr.set(addr, pair.info)
      }
    }
  } catch {
    return out
  }

  for (const launch of batch) {
    const info = byAddr.get(launch.address.toLowerCase())
    if (!info) {
      out.set(launch.address.toLowerCase(), { description: '', socials: [] })
      continue
    }
    const links = [
      ...(info.socials ?? []).map((s) => ({
        type: (s.type || 'social').toLowerCase(),
        url: s.url?.trim() || '',
      })),
      ...(info.websites ?? []).map((w) => ({
        type: 'website',
        url: w.url?.trim() || '',
      })),
    ].filter((s) => s.url.startsWith('http'))

    const socials: LaunchSocial[] = []
    let description = ''
    let unread = false
    for (const link of links.slice(0, 4)) {
      const target = link.type === 'twitter' ? xTarget(link.url) : null
      let text: string | null = null
      if (target) {
        text = await readX(target)
        if (text == null) unread = true
        else if (!description && text) description = text.slice(0, 480)
      }
      socials.push({ type: link.type, url: link.url, text })
    }
    if (unread && !description) continue
    out.set(launch.address.toLowerCase(), { description, socials })
  }
  return out
}

function xTarget(
  url: string,
): { kind: 'status'; user: string; id: string } | { kind: 'profile'; user: string } | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  const host = parsed.hostname.replace(/^www\./, '')
  if (host !== 'x.com' && host !== 'twitter.com') return null
  const parts = parsed.pathname.split('/').filter(Boolean)
  const user = parts[0]?.replace(/^@/, '')
  if (!user || /^(intent|share|home|search|i)$/i.test(user)) return null
  if (parts[1] === 'status' && parts[2] && /^\d+$/.test(parts[2])) {
    return { kind: 'status', user, id: parts[2] }
  }
  if (parts.length === 1) return { kind: 'profile', user }
  return null
}

async function readX(
  target: { kind: 'status'; user: string; id: string } | { kind: 'profile'; user: string },
): Promise<string | null> {
  const url =
    target.kind === 'status'
      ? `https://api.fxtwitter.com/${encodeURIComponent(target.user)}/status/${target.id}`
      : `https://api.fxtwitter.com/${encodeURIComponent(target.user)}`
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'HasturBot/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as {
      tweet?: { text?: string }
      user?: { description?: string }
    }
    const text = (json.tweet?.text ?? json.user?.description ?? '').replace(/\s+/g, ' ').trim()
    return text
  } catch {
    return null
  }
}
