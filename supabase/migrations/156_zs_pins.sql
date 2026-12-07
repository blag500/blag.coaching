-- 156_zs_pins.sql
-- Кодът за клавиатурата (07.12.2026). Вторият начин да влезеш, до личния QR:
-- клиентът отваря „Влез“ на телефона (сканира QR-а на витрината), натиска
-- „Код за клавиатурата“ и получава 6 цифри, които въвежда на клавиатурата до
-- вратата. SMS се праща само при регистрацията, както досега, а не за
-- всяко влизане.
--
-- Кодът важи 2 минути и отваря веднъж. Телефонът трябва да е регистриран
-- (zs_devices), затова влизането пак е вързано с номер и час.
-- В базата стои само SHA-256 на кода. Пише и чете само функцията zs-access,
-- а собственикът може само да чете.

create table if not exists public.zs_pins (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.zs_customers(id) on delete cascade,
  device_id    uuid not null references public.zs_devices(id) on delete cascade,
  code_hash    text not null,
  expires_at   timestamptz not null,
  used_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists zs_pins_code on public.zs_pins (code_hash) where used_at is null;
create index if not exists zs_pins_device on public.zs_pins (device_id, created_at desc);

alter table public.zs_pins enable row level security;
drop policy if exists "owner reads" on public.zs_pins;
create policy "owner reads" on public.zs_pins for select using (public.is_tablo_owner());
