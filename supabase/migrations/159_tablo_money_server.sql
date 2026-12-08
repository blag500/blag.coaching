-- 159_tablo_money_server.sql — „Пари“ се смятат в базата, всеки час (08.12.2026).
--
-- Досега ги смяташе D:\blag-ai\pari\build.py на лаптопа (149): затворен лаптоп —
-- спрели числа. Сега входът е тук, а функцията tablo-money смята и пише
-- tablo_money на :12, пет минути след снимката на invest-sync.
--
-- tablo_money_input държи извлечението (card), ръчното (vhod) и правилата
-- (rules: графикът напред, видовете разходи). Без политики — чете и пише само
-- service role. Repo-то е публично: тук няма данни, качва ги
-- `python D:\blag-ai\pari\upload.py` от компютъра.

create table if not exists public.tablo_money_input (
  id          text primary key,
  vhod        jsonb not null,
  card        jsonb not null,
  rules       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table public.tablo_money_input enable row level security;
revoke all on public.tablo_money_input from anon, authenticated;

create or replace function public.fire_tablo_money()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url     := 'https://eiltoadzaqbuqdilsfpi.supabase.co/functions/v1/tablo-money',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-bot-secret', (select value from public.app_secrets where name = 'reminder')
    ),
    timeout_milliseconds := 30000
  );
end;
$$;
revoke all on function public.fire_tablo_money() from public, anon, authenticated;

select cron.unschedule('tablo-money') where exists (select 1 from cron.job where jobname = 'tablo-money');
select cron.schedule('tablo-money', '12 * * * *', $$select public.fire_tablo_money()$$);
