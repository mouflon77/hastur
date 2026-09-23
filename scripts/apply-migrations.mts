/**
 * Apply supabase/migrations/*.sql to the linked project.
 *
 * Prefers DATABASE_URL / SUPABASE_DB_URL if set.
 * Else builds a pooler URL from SUPABASE_DB_PASSWORD + project ref in SUPABASE_URL.
 *
 * Usage:
 *   set SUPABASE_DB_PASSWORD=your-db-password
 *   npx tsx scripts/apply-migrations.mts
 */
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'

function loadEnv() {
  const envPath = path.resolve(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (!m) continue
    const key = m[1]!
    let val = m[2] ?? ''
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) process.env[key] = val
  }
}

function projectRefFromUrl(url: string | undefined): string | null {
  if (!url) return null
  const m = url.match(/https?:\/\/([a-z0-9]+)\.supabase\.co/i)
  return m?.[1] ?? null
}

function resolveConnectionString(): string {
  const direct =
    process.env.DATABASE_URL?.trim() ||
    process.env.SUPABASE_DB_URL?.trim() ||
    process.env.SUPABASE_DATABASE_URL?.trim()
  if (direct) return direct

  const password = process.env.SUPABASE_DB_PASSWORD?.trim()
  const ref = projectRefFromUrl(process.env.SUPABASE_URL)
  if (!password || !ref) {
    throw new Error(
      'Set DATABASE_URL or SUPABASE_DB_PASSWORD (Database settings → Database password).',
    )
  }

  const region = process.env.SUPABASE_POOLER_REGION?.trim() || 'eu-west-1'
  // Session mode on pooler (port 5432) — works for DDL
  return `postgresql://postgres.${ref}:${encodeURIComponent(password)}@aws-0-${region}.pooler.supabase.com:5432/postgres`
}

async function main() {
  loadEnv()
  const connectionString = resolveConnectionString()
  const dir = path.resolve(process.cwd(), 'supabase/migrations')
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  })
  await client.connect()
  console.log(`Connected. Applying ${files.length} migrations…`)

  await client.query(`
    create table if not exists schema_migrations (
      id text primary key,
      applied_at timestamptz not null default now()
    );
  `)

  for (const file of files) {
    const id = file
    const already = await client.query(
      'select 1 from schema_migrations where id = $1',
      [id],
    )
    if (already.rowCount) {
      console.log(`skip  ${id}`)
      continue
    }
    const sql = fs.readFileSync(path.join(dir, file), 'utf8')
    console.log(`apply ${id}`)
    await client.query('begin')
    try {
      await client.query(sql)
      await client.query('insert into schema_migrations (id) values ($1)', [id])
      await client.query('commit')
    } catch (e) {
      await client.query('rollback')
      throw e
    }
  }

  const tables = await client.query(`
    select table_name
    from information_schema.tables
    where table_schema = 'public'
    order by 1
  `)
  console.log(
    'Public tables:',
    tables.rows.map((r) => r.table_name).join(', '),
  )
  await client.end()
  console.log('Done.')
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
