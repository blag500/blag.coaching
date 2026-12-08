-- 157_shop_store_only.sql — „само в обекта“ (08.12.2026).
--
-- Пресните продукти (млечни, яйца, хляб, сандвичи, 158) са с таг store_only: виждат се
-- на сайта, но не влизат в количката. Касата (shop-checkout) ги отказва; тук и
-- седмичните промоции ги прескачат. Тялото е това от 141 с един ред повече.

-- Новите видове от асортимента на обекта: напитки, хладилна витрина, аксесоари.
alter table public.shop_products drop constraint if exists shop_products_category_check;
alter table public.shop_products add constraint shop_products_category_check check (category in
  ('protein', 'creatine', 'amino', 'preworkout', 'vitamins', 'electrolytes', 'snacks', 'pantry', 'drinks', 'fresh', 'gear'));

create or replace function public.rotate_shop_deals(p_from timestamptz default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_local timestamp;
  v_start timestamptz;
  v_end   timestamptz;
  v_n     integer;
begin
  -- Понеделникът 00:00 по София, който идва. Дните се броят в местно време,
  -- иначе седмицата със смяната на часа се изкривява с един час.
  v_local := date_trunc('week', (coalesce(p_from, now()) at time zone 'Europe/Sofia') + interval '1 day');
  if p_from is null and (v_local at time zone 'Europe/Sofia') <= now() then
    v_local := v_local + interval '7 days';
  end if;
  v_start := v_local at time zone 'Europe/Sofia';
  v_end := ((v_local + interval '7 days') at time zone 'Europe/Sofia') - interval '1 second';

  -- Изтеклите отпреди две седмици не трябват.
  delete from shop_deals where ends_at < now() - interval '14 days';

  with last_week as (
    select product_id from shop_deals where ends_at > v_start - interval '8 days' and ends_at <= v_start
  ), priced as (
    select p.id, p.category, p.price_cents as was,
           s.cost_cents as cost,
           (p.price_cents - s.cost_cents)::numeric / p.price_cents as margin,
           -- цел −25 %, закръглено надолу
           case when p.price_cents * 0.75 >= 500
                then floor(p.price_cents * 0.75 / 50) * 50 - 1
                else floor(p.price_cents * 0.75 / 10) * 10 - 1 end as target,
           -- дъното: доставната + 10 %, закръглено нагоре до ,x9
           ceil((ceil(s.cost_cents * 1.10) + 1) / 10.0) * 10 - 1 as floor_cents
    from shop_products p
    join shop_supply s on s.product_id = p.id
    where p.active
      and not ('store_only' = any(p.tags))      -- пресните не пътуват — не са за промоция онлайн
      and p.id not in (select product_id from last_week)
      and p.id not in (select product_id from shop_deals where ends_at > v_start)
  ), picked as (
    select id, category, was, greatest(target, floor_cents)::integer as deal, margin,
           row_number() over (partition by category order by margin desc, id) as rk
    from priced
  ), best as (
    select * from picked
    where rk = 1 and deal <= was * 0.90          -- поне 10 % намаление
    order by margin desc
    limit 6
  )
  insert into shop_deals (product_id, deal_price_cents, was_cents, starts_at, ends_at, sort)
  select id, deal, was, v_start, v_end, row_number() over (order by (1 - deal::numeric / was) desc)
  from best
  on conflict (product_id) do update set deal_price_cents = excluded.deal_price_cents, was_cents = excluded.was_cents,
    starts_at = excluded.starts_at, ends_at = excluded.ends_at, sort = excluded.sort;

  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.rotate_shop_deals(timestamptz) from public, anon, authenticated;
