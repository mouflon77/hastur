-- Match brain: editable brief + learning examples for lore ↔ coin linking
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
