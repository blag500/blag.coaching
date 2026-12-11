-- 161_tablo_recipes.sql
-- Рецептурникът в бележките (/belezhki/, 11.12.2026): идеи какво да ядем.
--
-- Отделно от public.recipes (приложението, клиентите, Чийт Код на сайта):
-- тук е личната книга на собственика — неговите, тези от Чийт Код и чуждите,
-- които праща. Чете и пише само собственикът (is_tablo_owner).
--
-- Съставка: {name, qty, unit, note?, per100?{kcal,protein,carbs,fat}}. Когато
-- всяка мерима съставка има per100, страницата смята макросите сама и ги
-- мени с порциите; иначе ги чете от macros (на порция).
-- „Сготвих го“ брои (cooked, cooked_at) — от него „Какво да ядем?“ знае
-- кое отдавна не е правено.

create table if not exists public.tablo_recipes (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(title) between 1 and 120),
  kind        text not null default 'main' check (kind in ('breakfast', 'main', 'dessert', 'snack', 'drink')),
  source      text not null default 'own' check (source in ('own', 'cheatcode', 'other')),
  author      text,
  url         text,
  photo       text,
  prep_min    int check (prep_min is null or prep_min between 0 and 1440),
  servings    numeric not null default 1 check (servings > 0),
  ingredients jsonb not null default '[]'::jsonb,
  steps       jsonb not null default '[]'::jsonb,
  macros      jsonb,
  tags        text[] not null default '{}',
  notes       text,
  fav         boolean not null default false,
  cooked      int not null default 0,
  cooked_at   timestamptz,
  by_claude   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.tablo_recipes enable row level security;
drop policy if exists "owner recipes" on public.tablo_recipes;
create policy "owner recipes" on public.tablo_recipes
  for all using (public.is_tablo_owner()) with check (public.is_tablo_owner());

-- Началото: петте ястия от Чийт Код (средният размер; стъпките на боулите,
-- гриса и чийзкейка са написани от съставките — сверяват се) и трите на
-- собственика от приложението. Стабилни id-та — миграцията се пуска повторно.
insert into public.tablo_recipes (id, title, kind, source, photo, prep_min, servings, ingredients, steps, tags, notes, by_claude) values
  (md5('cc-kremche')::uuid, 'Анаболно кремче', 'breakfast', 'cheatcode', '/cheatcode/yagodi.jpg', 7, 1, '[{"name": "Овесени трици", "qty": 100, "unit": "г", "per100": {"kcal": 246, "protein": 17.3, "carbs": 66.2, "fat": 7}}, {"name": "Какао", "qty": 20, "unit": "г", "per100": {"kcal": 228, "protein": 19.6, "carbs": 57.9, "fat": 13.7}}, {"name": "Вода", "qty": 500, "unit": "мл", "per100": {"kcal": 0, "protein": 0, "carbs": 0, "fat": 0}}, {"name": "Подсладител", "qty": 0, "unit": "на вкус"}]'::jsonb, '["Слагаш 500 мл вода да заври в тенджера.", "Смесваш сухите съставки — триците и какаото.", "Добавяш сухата смес към врящата вода и бъркаш през цялото време.", "Добавяш подсладител на вкус.", "Оставяш да изври толкова вода, колкото искаш: повече — по-кремообразно.", "За глазура: протеин и вода 1:1, заливаш отгоре."]'::jsonb, array['без добавена захар', 'сладко']::text[], 'Глазури от менюто: замразени ягоди 100 г, банан 100 г, протеинова 30 г, тахан 20 г. Размери: малка 50/10, средна 100/20, голяма 150/30 г трици/какао.', true),
  (md5('cc-kayma')::uuid, 'Телешки боул', 'main', 'cheatcode', '/cheatcode/kayma.jpg', 25, 1, '[{"name": "Телешка кайма", "qty": 250, "unit": "г", "per100": {"kcal": 156, "protein": 22.51, "carbs": 0.5, "fat": 6.96}, "note": "сурова"}, {"name": "Ориз", "qty": 100, "unit": "г", "per100": {"kcal": 339, "protein": 8.5, "carbs": 75, "fat": 0}, "note": "сух"}, {"name": "Доматено пюре", "qty": 125, "unit": "мл", "per100": {"kcal": 20, "protein": 1, "carbs": 3.9, "fat": 0}}, {"name": "Подправки", "qty": 0, "unit": "на вкус", "note": "чубрица, черен и червен пипер, кимион, чесън, лют пипер"}]'::jsonb, '["Сваряваш ориза.", "Запържваш каймата в незалепващ тиган без олио, докато покафенее.", "Добавяш доматеното пюре и подправките и оставяш да къкри няколко минути.", "Сервираш каймата върху ориза."]'::jsonb, array['без олио', 'много протеин']::text[], 'Размери: малка 150/75/100, средна 250/100/125, голяма 350/150/175 (кайма/ориз/пюре).', true),
  (md5('cc-gris')::uuid, 'Грис на стероиди', 'breakfast', 'cheatcode', '/cheatcode/gris-oba.jpg', 15, 1, '[{"name": "Оризов грис", "qty": 80, "unit": "г", "per100": {"kcal": 348, "protein": 6.6, "carbs": 79, "fat": 0.6}, "note": "сух"}, {"name": "Банан", "qty": 100, "unit": "г", "per100": {"kcal": 89, "protein": 1.1, "carbs": 22.8, "fat": 0.3}}, {"name": "Бисквити без захар", "qty": 30, "unit": "г", "per100": {"kcal": 425, "protein": 8, "carbs": 67, "fat": 15}, "note": "натрошени"}]'::jsonb, '["Сваряваш гриса.", "Нарязваш банана отгоре.", "Натрошаваш бисквитите върху него."]'::jsonb, array['без добавена захар', 'сладко']::text[], '100 г сух грис стават около 500 г сварен. Отгоре по желание: протеинова глазура 30 г, замразени горски плодове 100 г или дарк чоко поръска (какао с малко мляко).', true),
  (md5('cc-pile')::uuid, 'Пилешки боул', 'main', 'cheatcode', null, 25, 1, '[{"name": "Пилешко филе", "qty": 200, "unit": "г", "per100": {"kcal": 120, "protein": 22.5, "carbs": 0, "fat": 2.6}, "note": "сурово"}, {"name": "Ориз", "qty": 100, "unit": "г", "per100": {"kcal": 339, "protein": 8.5, "carbs": 75, "fat": 0}, "note": "сух"}, {"name": "Доматено пюре", "qty": 125, "unit": "мл", "per100": {"kcal": 20, "protein": 1, "carbs": 3.9, "fat": 0}}, {"name": "Подправки", "qty": 0, "unit": "на вкус"}]'::jsonb, '["Сваряваш ориза.", "Нарязваш пилето и го запичаш в незалепващ тиган без олио.", "Добавяш доматеното пюре и подправките и оставяш да къкри.", "Сервираш върху ориза."]'::jsonb, array['без олио', 'много протеин']::text[], 'Чернова в Чийт Код (без снимка).', true),
  (md5('cc-cheesecake')::uuid, 'Чийзкейк в чаша', 'dessert', 'cheatcode', null, 10, 1, '[{"name": "Скир", "qty": 150, "unit": "г", "per100": {"kcal": 64, "protein": 11, "carbs": 4, "fat": 0.2}}, {"name": "Котидж", "qty": 100, "unit": "г", "per100": {"kcal": 98, "protein": 11, "carbs": 3.4, "fat": 4.3}}, {"name": "Бисквити без захар", "qty": 30, "unit": "г", "per100": {"kcal": 425, "protein": 8, "carbs": 67, "fat": 15}, "note": "натрошени"}]'::jsonb, '["Натрошаваш бисквитите на дъното на чашата.", "Разбъркваш скира с котиджа и подсладител на вкус.", "Заливаш бисквитите с крема."]'::jsonb, array['без добавена захар', 'сладко', 'много протеин']::text[], 'Отгоре по желание: замразени ягоди или горски плодове 100 г, протеинова глазура 30 г. Чернова в Чийт Код.', true),
  (md5('own-palachinki')::uuid, 'Палачинки с банан', 'breakfast', 'own', null, null, 1, '[{"name": "Яйца", "qty": 150, "unit": "г", "per100": {"kcal": 155, "protein": 13, "carbs": 1.1, "fat": 11}}, {"name": "Банан", "qty": 200, "unit": "г", "per100": {"kcal": 89, "protein": 1.1, "carbs": 22.8, "fat": 0.3}}, {"name": "Брашно", "qty": 90, "unit": "г", "per100": {"kcal": 364, "protein": 10, "carbs": 76, "fat": 1}}, {"name": "Мляко", "qty": 90, "unit": "мл", "per100": {"kcal": 42, "protein": 3.4, "carbs": 5, "fat": 1}}]'::jsonb, '[]'::jsonb, array['сладко']::text[], null, true),
  (md5('own-pasta4')::uuid, 'Паста 4 сирена', 'main', 'own', null, null, 1, '[{"name": "Паста", "qty": 250, "unit": "г", "per100": {"kcal": 354, "protein": 12, "carbs": 72.1, "fat": 1.5}}, {"name": "Сметана за готвене Халта", "qty": 200, "unit": "мл", "per100": {"kcal": 256, "protein": 2.6, "carbs": 6.4, "fat": 25}}, {"name": "Едамер", "qty": 200, "unit": "г", "per100": {"kcal": 319, "protein": 26, "carbs": 2, "fat": 23}}, {"name": "Фикс Пикантина 4 сирена", "qty": 60, "unit": "г", "per100": {"kcal": 100, "protein": 20, "carbs": 42, "fat": 10}}, {"name": "Доматена паста Поми", "qty": 60, "unit": "г", "per100": {"kcal": 105, "protein": 4.6, "carbs": 19, "fat": 1}}]'::jsonb, '[]'::jsonb, array[]::text[], null, true),
  (md5('own-dip')::uuid, 'Кашкавален дип със сметана', 'snack', 'own', null, null, 1, '[{"name": "Сметана Халта", "qty": 100, "unit": "мл", "per100": {"kcal": 256, "protein": 2.6, "carbs": 5, "fat": 25}}, {"name": "Едамер", "qty": 100, "unit": "г", "per100": {"kcal": 319, "protein": 26, "carbs": 2, "fat": 23}}]'::jsonb, '[]'::jsonb, array[]::text[], 'Записан в приложението като „100 гр сметана ; 100 гр ементал“.', true)
on conflict (id) do nothing;
