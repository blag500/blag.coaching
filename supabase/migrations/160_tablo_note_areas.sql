-- 160_tablo_note_areas.sql
-- Собствените области на бележките (11.12.2026).
--
-- Седемте вградени (Си, Тяло, Дом, Мотор, Пари, Учене, Друго) остават в кода
-- (src/belezhki/areas.js). Тук са само добавените от собственика: id-то
-- отива в tablo_notes.area, името и цветът се сменят тук, без да се пипат
-- бележките. Изтрита област оставя бележките си без област (прави го
-- страницата, не тригер — да се вижда какво става).

create table if not exists public.tablo_note_areas (
  id         text primary key check (id ~ '^c_[a-z0-9]{4,16}$'),
  label      text not null check (length(label) between 1 and 24),
  color      text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);

alter table public.tablo_note_areas enable row level security;
drop policy if exists "owner areas" on public.tablo_note_areas;
create policy "owner areas" on public.tablo_note_areas
  for all using (public.is_tablo_owner()) with check (public.is_tablo_owner());
