-- Lore gate fields for early narrative quality
alter table narratives
  add column if not exists lore_score integer not null default 0 check (lore_score between 0 and 100),
  add column if not exists lore_type text,
  add column if not exists coin_hook text;

create index if not exists narratives_lore_score_desc on narratives (lore_score desc);
