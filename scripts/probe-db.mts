import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (!m) continue
    if (!process.env[m[1]!]) process.env[m[1]!] = m[2] ?? ''
  }
}

function projectRef(url?: string) {
  return url?.match(/https?:\/\/([a-z0-9]+)\.supabase\.co/i)?.[1] ?? null
}

async function tryConnect(label: string, connectionString: string) {
  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 8000,
  })
  try {
    await client.connect()
    const r = await client.query('select current_database() as db, current_user as usr')
    await client.end()
    return { ok: true as const, label, row: r.rows[0] }
  } catch (e) {
    try {
      await client.end()
    } catch {
      /* ignore */
    }
    return {
      ok: false as const,
      label,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

async function main() {
  loadEnv()
  const ref = projectRef(process.env.SUPABASE_URL)
  const password = process.env.SUPABASE_DB_PASSWORD?.trim()
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const candidates: Array<[string, string]> = []

  if (process.env.DATABASE_URL) {
    candidates.push(['DATABASE_URL', process.env.DATABASE_URL])
  }
  if (ref && password) {
    for (const region of ['eu-west-1', 'eu-west-2', 'us-east-1', 'us-west-1', 'ap-southeast-1']) {
      candidates.push([
        `pooler-session-${region}`,
        `postgresql://postgres.${ref}:${encodeURIComponent(password)}@aws-0-${region}.pooler.supabase.com:5432/postgres`,
      ])
      candidates.push([
        `pooler-tx-${region}`,
        `postgresql://postgres.${ref}:${encodeURIComponent(password)}@aws-0-${region}.pooler.supabase.com:6543/postgres`,
      ])
    }
    candidates.push([
      'direct-db',
      `postgresql://postgres:${encodeURIComponent(password)}@db.${ref}.supabase.co:5432/postgres`,
    ])
  }
  if (ref && service) {
    candidates.push([
      'direct-service-role-as-pass',
      `postgresql://postgres:${encodeURIComponent(service)}@db.${ref}.supabase.co:5432/postgres`,
    ])
  }

  if (!candidates.length) {
    console.error('No connection candidates — set SUPABASE_DB_PASSWORD')
    process.exit(2)
  }

  for (const [label, cs] of candidates) {
    process.stdout.write(`try ${label}… `)
    const r = await tryConnect(label, cs)
    if (r.ok) {
      console.log('OK', r.row)
      console.log('CONNECTION_OK', label)
      // stash working URL for migrate
      fs.writeFileSync(
        'scripts/.db-url.tmp',
        cs,
        'utf8',
      )
      process.exit(0)
    }
    console.log('fail:', r.error.slice(0, 120))
  }
  process.exit(1)
}

main()
