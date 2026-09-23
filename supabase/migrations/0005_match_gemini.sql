-- Gemini toggle on match brain
alter table match_brain
  add column if not exists use_gemini boolean not null default true;
