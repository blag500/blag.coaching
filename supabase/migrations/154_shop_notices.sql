-- 154_shop_notices.sql — съобщенията най-горе в магазина (06.12.2026).
--
-- Лентата над началото: „Касата не работи до 14:00“, „Промоция до неделя“.
-- Едно изречение, без код: ред тук. Показва се само докато е в срока си.
-- tone: info (неутрално) | warn (нещо не работи) | good (нещо хубаво).

create table if not exists public.shop_notices (
  id         bigint generated always as identity primary key,
  title      text not null check (char_length(title) between 1 and 120),
  body       text check (body is null or char_length(body) <= 280),
  tone       text not null default 'info' check (tone in ('info', 'warn', 'good')),
  starts_at  timestamptz not null default now(),
  ends_at    timestamptz,
  sort       integer not null default 0,
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
alter table public.shop_notices enable row level security;
drop policy if exists "anyone reads notices" on public.shop_notices;
create policy "anyone reads notices" on public.shop_notices for select using (true);
drop policy if exists "owner writes notices" on public.shop_notices;
create policy "owner writes notices" on public.shop_notices
  for all using (public.is_tablo_owner()) with check (public.is_tablo_owner());
