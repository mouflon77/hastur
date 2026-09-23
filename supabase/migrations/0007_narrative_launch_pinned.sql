-- Manual lore↔coin pins survive auto rematch
alter table narrative_launches
  add column if not exists pinned boolean not null default false;
