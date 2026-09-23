-- Teach flow: bind examples to CA + store approved understanding line
alter table match_examples
  add column if not exists coin_address text;

alter table match_examples
  add column if not exists understanding text;
