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
  kind?: 'status' | 'profile' | null
  status_id?: string | null
  occurred_at?: string | null
  engagement?: number | null
}

export type LaunchStory = {
  description: string
  socials: LaunchSocial[]
}

type DexInfo = {
  websites?: Array<{ url?: string }>
  socials?: Array<{ url?: string; type?: string }>
}

const MAX_PER_PASS = 8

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
    let unread = false
    for (const link of links.slice(0, 4)) {
      const target = xTarget(link.url)
      let text: string | null = null
      let occurred_at: string | null = null
      let engagement: number | null = null
      if (target) {
        const read = await readX(target)
        if (read == null) unread = true
        else {
          text = read.text
          occurred_at = read.occurredAt
          engagement = read.engagement
        }
      }
      const kind =
        target?.kind === 'status'
          ? text
            ? 'status'
            : null
          : target?.kind === 'profile'
            ? 'profile'
            : null
      socials.push({
        type: target ? 'twitter' : link.type,
        url: link.url,
        text,
        kind,
        status_id: target?.kind === 'status' ? target.id : null,
        occurred_at,
        engagement,
      })
    }
    const noted = annotateSocials(socials)
    if (unread && !noted.description) continue
    out.set(launch.address.toLowerCase(), noted)
  }
  return out
}

/** Prefer a linked X post over a profile bio, and mark which kind each link is. */
export function annotateSocials(socials: LaunchSocial[]): LaunchStory {
  let statusText = ''
  let otherText = ''
  const next = socials.map((social) => {
    const target = xTarget(social.url)
    const kind =
      target?.kind === 'status'
        ? social.text
          ? 'status'
          : social.kind ?? null
        : target?.kind === 'profile'
          ? 'profile'
          : social.kind ?? null
    if (kind === 'status' && social.text && !statusText) statusText = social.text
    if (kind !== 'status' && social.text && !otherText) otherText = social.text
    return {
      ...social,
      type: target ? 'twitter' : social.type,
      kind,
      status_id: target?.kind === 'status' ? target.id : social.status_id ?? null,
    }
  })
  return {
    description: (statusText || otherText).slice(0, 480),
    socials: next,
  }
}

export function xTarget(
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
): Promise<{ text: string; occurredAt: string | null; engagement: number | null } | null> {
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
      tweet?: {
        text?: string
        created_timestamp?: number
        likes?: number
        retweets?: number
        replies?: number
        quotes?: number
      }
      user?: { description?: string }
    }
    const rawText = (json.tweet?.text ?? json.user?.description ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    const meaningfulCheck = rawText
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/\b0x[a-fA-F0-9]{20,64}\b/g, ' ')
      .replace(/\b[1-9A-HJ-NP-Za-km-z]{30,46}\b/g, ' ')
      .trim()
    if (!meaningfulCheck) return null
    const text = rawText
    const stamp = Number(json.tweet?.created_timestamp)
    const occurredAt =
      Number.isFinite(stamp) && stamp > 0
        ? new Date(stamp > 1e12 ? stamp : stamp * 1000).toISOString()
        : null
    const engagement = json.tweet
      ? (json.tweet.likes ?? 0) +
        (json.tweet.retweets ?? 0) * 3 +
        (json.tweet.replies ?? 0) +
        (json.tweet.quotes ?? 0) * 2
      : null
    return { text, occurredAt, engagement }
  } catch {
    return null
  }
}
