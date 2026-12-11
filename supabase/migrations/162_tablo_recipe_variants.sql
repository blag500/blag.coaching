-- Бележките: „Къстъм“ във всяка рецепта — начините да я направиш някой път.
-- [{ text, at, tried?, tried_at? }]
alter table public.tablo_recipes add column if not exists variants jsonb not null default '[]'::jsonb;
