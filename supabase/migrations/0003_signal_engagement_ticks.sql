-- Virality snapshots: each Refresh stores engagement for indexed signals
create table if not exists signal_engagement_ticks (
  id uuid primary key default gen_random_uuid(),
  signal_id uuid not null references signals(id) on delete cascade,
  engagement numeric not null default 0,
  observed_at timestamptz not null default now()
);

create index if not exists signal_engagement_ticks_signal_observed
  on signal_engagement_ticks (signal_id, observed_at);
