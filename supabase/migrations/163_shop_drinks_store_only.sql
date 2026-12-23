-- 163_shop_drinks_store_only.sql — напитките са само в обекта (23.12.2026, Р30).
--
-- Единична вода за 0,69 € струва по-малко от доставката си. Целият вид „Напитки“
-- минава на store_only: онлайн го няма, касата го отказва, а rotate_shop_deals()
-- вече го прескача. Промоциите им (текущи и бъдещи) са за онлайн касата — махат се.

update public.shop_products
   set tags = array_append(tags, 'store_only'), updated_at = now()
 where category = 'drinks' and not ('store_only' = any(tags));

delete from public.shop_deals d
 using public.shop_products p
 where p.id = d.product_id and p.category = 'drinks' and d.ends_at > now();
