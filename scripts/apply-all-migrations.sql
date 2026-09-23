-- Hastur Pulse + Feed schema
create extension if not exists pg_trgm;

create type category as enum ('social', 'news', 'sports');
create type narrative_stage as enum ('early', 'forming', 'accelerating');
create type lifecycle_stage as enum ('launched', 'graduated', 'ath', 'dust');
create type venue as enum ('pumpfun', 'pons');
create type signal_source as enum ('x', 'tiktok', 'news', 'sports');

create table signals (
  id uuid primary key default gen_random_uuid(),
  source signal_source not null,
  source_id text not null,
  body text not null,
  url text,
  entities text[] not null default '{}',
  engagement integer not null default 0,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (source, source_id)
);

create table narratives (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  thesis text not null,
  category category not null,
  stage narrative_stage not null default 'early',
  attention integer not null default 0 check (attention between 0 and 100),
  gap integer not null default 0 check (gap between 0 and 100),
  velocity integer not null default 0,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table launches (
  id uuid primary key default gen_random_uuid(),
  venue venue not null,
  chain text not null,
  address text not null,
  name text not null,
  symbol text not null,
  uri text,
  lifecycle_stage lifecycle_stage not null default 'launched',
  launched_at timestamptz not null,
  graduated_at timestamptz,
  ath_usd numeric,
  ath_at timestamptz,
  dust_at timestamptz,
  first_price_usd numeric,
  final_price_usd numeric,
  final_mcap_usd numeric,
  created_at timestamptz not null default now(),
  unique (venue, address)
);

create table launch_ticks (
  id uuid primary key default gen_random_uuid(),
  launch_id uuid not null references launches(id) on delete cascade,
  price_usd numeric not null,
  mcap_usd numeric,
  observed_at timestamptz not null default now()
);

create table lifecycle_settings (
  id integer primary key default 1 check (id = 1),
  ath_multiple numeric not null default 2,
  dust_drawdown_pct numeric not null default 90,
  dust_idle_hours integer not null default 24,
  dust_max_mcap_usd numeric not null default 1000,
  tick_interval_minutes integer not null default 15,
  updated_at timestamptz not null default now()
);

insert into lifecycle_settings (id) values (1);

create table narrative_signals (
  narrative_id uuid not null references narratives(id) on delete cascade,
  signal_id uuid not null references signals(id) on delete cascade,
  primary key (narrative_id, signal_id)
);

create table narrative_launches (
  narrative_id uuid not null references narratives(id) on delete cascade,
  launch_id uuid not null references launches(id) on delete cascade,
  primary key (narrative_id, launch_id)
);

-- Rapid read indexes
create index signals_occurred_at_desc on signals (occurred_at desc);
create index signals_entities_gin on signals using gin (entities);
create index signals_body_fts on signals using gin (to_tsvector('simple', body));

create index narratives_attention_desc on narratives (attention desc);
create index narratives_gap_desc on narratives (gap desc);
create index narratives_updated_at_desc on narratives (updated_at desc);

create index launches_lifecycle_stage on launches (lifecycle_stage);
create index launches_symbol_lower on launches (lower(symbol));
create index launches_name_trgm on launches using gin (name gin_trgm_ops);
create index launches_symbol_trgm on launches using gin (symbol gin_trgm_ops);

create index launch_ticks_launch_observed on launch_ticks (launch_id, observed_at desc);

-- RLS: public read, service-role write
alter table signals enable row level security;
alter table narratives enable row level security;
alter table launches enable row level security;
alter table launch_ticks enable row level security;
alter table lifecycle_settings enable row level security;
alter table narrative_signals enable row level security;
alter table narrative_launches enable row level security;

create policy "public read signals" on signals for select using (true);
create policy "public read narratives" on narratives for select using (true);
create policy "public read launches" on launches for select using (true);
create policy "public read launch_ticks" on launch_ticks for select using (true);
create policy "public read lifecycle_settings" on lifecycle_settings for select using (true);
create policy "public read narrative_signals" on narrative_signals for select using (true);
create policy "public read narrative_launches" on narrative_launches for select using (true);

-- Lore gate fields for early narrative quality
alter table narratives
  add column if not exists lore_score integer not null default 0 check (lore_score between 0 and 100),
  add column if not exists lore_type text,
  add column if not exists coin_hook text;

create index if not exists narratives_lore_score_desc on narratives (lore_score desc);

-- Virality snapshots: each Refresh stores engagement for indexed signals
create table if not exists signal_engagement_ticks (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references signals(id) on delete cascade,
  engagement numeric not null default 0,
  observed_at timestamptz not null default now()
);

create index if not exists signal_engagement_ticks_signal_observed
  on signal_engagement_ticks (signal_id, observed_at);

-- Match brain: editable brief + learning examples for lore â†” coin linking
create table if not exists match_brain (
  id integer primary key default 1 check (id = 1),
  prompt text not null,
  min_score integer not null default 18,
  updated_at timestamptz not null default now()
);

create table if not exists match_examples (
  id uuid primary key default gen_random_uuid(),
  label text not null check (label in ('good', 'bad')),
  lore_text text not null,
  coin_symbol text not null,
  coin_name text not null default '',
  note text,
  created_at timestamptz not null default now()
);

create index if not exists match_examples_created_at_desc
  on match_examples (created_at desc);

alter table match_brain enable row level security;
alter table match_examples enable row level security;

create policy "public read match_brain" on match_brain for select using (true);
create policy "public read match_examples" on match_examples for select using (true);

-- Gemini toggle on match brain
alter table match_brain
  add column if not exists use_gemini boolean not null default true;

-- Teach flow: bind examples to CA + store approved understanding line
alter table match_examples
  add column if not exists coin_address text;

alter table match_examples
  add column if not exists understanding text;

-- Manual loreâ†”coin pins survive auto rematch
alter table narrative_launches
  add column if not exists pinned boolean not null default false;

