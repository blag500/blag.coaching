-- Рецептите: „За пробване“ (23.12.2026) — видени някъде, още неправени.
-- Стоят в свой раздел, извън „Какво да ядем?“, докато не се копират в „Мои“.
alter table public.tablo_recipes add column if not exists to_try boolean not null default false;

-- Първата „за пробване“. Количествата са ориентировъчни (от кадрите на клипа).
insert into public.tablo_recipes (id, title, kind, source, author, url, photo, prep_min, servings, ingredients, steps, macros, tags, notes, by_claude, to_try) values
  (md5('try-mac-kotidzh')::uuid, 'Мак енд чийз с котидж', 'main', 'other', 'Alex Kirov (@alexkirovbb)',
   'https://www.tiktok.com/@alexkirovbb/video/7707592174581370134', '/belezhki/recipes/mac-kotidzh.webp', 15, 4,
   '[{"name":"Макарони","qty":150,"unit":"г","note":"сухи","per100":{"kcal":354,"protein":12.5,"carbs":72,"fat":1.5}},
     {"name":"Котидж","qty":320,"unit":"г","per100":{"kcal":98,"protein":11,"carbs":2.8,"fat":4.7}},
     {"name":"Чедър","qty":150,"unit":"г","per100":{"kcal":405,"protein":25,"carbs":1,"fat":33.6}},
     {"name":"Прясно мляко","qty":200,"unit":"мл","note":"1,5 %","per100":{"kcal":47,"protein":3.4,"carbs":4.8,"fat":1.5}},
     {"name":"Сол, пушен пипер, чесън на прах, черен пипер","qty":0,"unit":"на вкус"}]'::jsonb,
   '["Свари макароните и запази малко от водата.","Пасирай котиджа, чедъра на кубчета, млякото и подправките до гладък сос.","Сложи макароните в тиган и ги залей със соса.","Бъркай около 5 минути на слаб огън, докато се сгъсти. Не го оставяй да заври, котиджът се пресича. Ако стане гъсто, добави от водата."]'::jsonb,
   null, array['много протеин'],
   'Количествата и подправките са ориентировъчни, преценени от клипа. По неговите числа една порция е 398 ккал: 25,9 г протеин, 32,3 г въглехидрати, 17,7 г мазнини.', true, true)
on conflict (id) do nothing;

-- Още три за пробване (23.12). Макросите на багетата са от екрана на автора;
-- при майонезата количествата са ориентировъчни, при пудинга — от коментара му.
insert into public.tablo_recipes (id, title, kind, source, author, url, photo, prep_min, servings, ingredients, steps, macros, tags, notes, by_claude, to_try) values
  (md5('try-vanilov-puding')::uuid, 'Ванилов протеинов пудинг', 'dessert', 'other', 'Томи Борисов (@tomi.borisov)',
   'https://www.tiktok.com/@tomi.borisov/video/7711782074792807702', '/belezhki/recipes/vanilov-puding.webp', 10, 1,
   '[{"name":"Белтъци от кутия","qty":180,"unit":"г","note":"пастьоризирани","per100":{"kcal":50,"protein":10.5,"carbs":0.7,"fat":0.1}},
     {"name":"Скир","qty":150,"unit":"г","per100":{"kcal":63,"protein":11,"carbs":4,"fat":0.2}},
     {"name":"Ванилов протеин","qty":30,"unit":"г","note":"на прах","per100":{"kcal":380,"protein":78,"carbs":7,"fat":5}},
     {"name":"Стевия с еритритол","qty":15,"unit":"г","note":"15–20 г","per100":{"kcal":0,"protein":0,"carbs":0,"fat":0}},
     {"name":"Лимонов сок","qty":1,"unit":"ч.л."}]'::jsonb,
   '["Разбий белтъците с лимоновия сок до твърд сняг.","Добави скира, подсладителя и протеина.","Разбивай още 4–5 минути, докато стане гладко и обемно.","Яж го веднага."]'::jsonb,
   null, array['сладко','много протеин','бързо'],
   'Белтъците остават сурови, затова само пастьоризирани от кутия. В коментарите на един човек кремът му се е втечнил.', true, true),
  (md5('try-mayoneza-yaytsa')::uuid, 'Лека майонеза от варени яйца', 'snack', 'other', 'Alex Kirov (@alexkirovbb)',
   'https://www.tiktok.com/@alexkirovbb/video/7698787707010567446', '/belezhki/recipes/mayoneza-yaytsa.webp', 5, 4,
   '[{"name":"Яйца","qty":110,"unit":"г","note":"2 бр, варени и обелени","per100":{"kcal":155,"protein":12.6,"carbs":1.1,"fat":10.6}},
     {"name":"Зехтин","qty":25,"unit":"г","per100":{"kcal":884,"protein":0,"carbs":0,"fat":100}},
     {"name":"Горчица","qty":10,"unit":"г","per100":{"kcal":66,"protein":4,"carbs":5,"fat":4}},
     {"name":"Лимонов сок","qty":10,"unit":"г","per100":{"kcal":22,"protein":0.4,"carbs":7,"fat":0.2}},
     {"name":"Чесън","qty":6,"unit":"г","note":"2 скилидки","per100":{"kcal":149,"protein":6.4,"carbs":33,"fat":0.5}},
     {"name":"Сол","qty":0,"unit":"на вкус"}]'::jsonb,
   '["Сложи всичко във висока чаша.","Пасирай, докато стане гладко и гъсто."]'::jsonb,
   null, array['сос','бързо'],
   'В клипа няма грамажи, количествата са преценени на око. С тях излиза около 250 ккал на 100 г. Авторът казва „под 200“, за което зехтинът трябва да е около 15 г.', true, true),
  (md5('try-bageta-yaychena')::uuid, 'Багета с яйчена салата и каперси', 'main', 'other', 'Alex Kirov (@alexkirovbb)',
   'https://www.tiktok.com/@alexkirovbb/video/7698787707010567446', '/belezhki/recipes/bageta-yaychena.webp', 10, 2,
   '[{"name":"Яйца","qty":165,"unit":"г","note":"3 бр, варени"},
     {"name":"Лека майонеза от варени яйца","qty":90,"unit":"г"},
     {"name":"Горчица","qty":1,"unit":"ч.л."},
     {"name":"Кисели краставички","qty":50,"unit":"г"},
     {"name":"Багета","qty":200,"unit":"г","note":"ориентировъчно"},
     {"name":"Каперси","qty":0,"unit":"на вкус"},
     {"name":"Зелен лук","qty":0,"unit":"на вкус"},
     {"name":"Сол и черен пипер","qty":0,"unit":"на вкус"}]'::jsonb,
   '["Нарежи яйцата и краставичките на ситно.","Добави майонезата, горчицата, сол и черен пипер и разбъркай.","Препечи багетата и я разрежи по дължина.","Напълни я със салатата и поръси с каперси и зелен лук."]'::jsonb,
   '{"kcal":547,"protein":26.3,"carbs":55.1,"fat":23.1}'::jsonb, array['сандвич'],
   'Салатата и макросите на порция са от екрана в клипа. Грамажът на багетата е преценен.', true, true)
on conflict (id) do nothing;
update public.tablo_recipes set notes = replace(notes, 'около 15 г', 'около 12 г') where id = md5('try-mayoneza-yaytsa')::uuid;
