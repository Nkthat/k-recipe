-- Public, read-only recipe and ingredient catalogs. User-owned inventory and plans remain in RLS-scoped account tables.
create table if not exists public.ingredient_catalog (
  id text primary key,
  canonical_name text not null unique,
  aliases text[] not null default '{}',
  base_unit text not null check (base_unit in ('g', 'ml', '個', '本', '枚', '袋', '適量')),
  aisle text not null check (aisle in ('野菜', '肉魚', '乳製品卵', '調味料', 'その他')),
  allergen_tags text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.recipe_catalog (
  id text primary key,
  title text not null check (char_length(title) between 1 and 120),
  genre text not null check (genre in ('和食', '洋食', '中華', '和洋折衷')),
  protein text not null check (protein in ('鶏肉', '豚肉', '牛肉', 'ひき肉', '魚介', '豆腐・卵', 'おまかせ')),
  servings integer not null default 2 check (servings between 1 and 10),
  allergens text[] not null default '{}',
  dishes jsonb not null check (jsonb_typeof(dishes) = 'array'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recipe_catalog_active_genre_idx
  on public.recipe_catalog (active, genre, protein);
create index if not exists ingredient_catalog_name_idx
  on public.ingredient_catalog (canonical_name);

alter table public.ingredient_catalog enable row level security;
alter table public.recipe_catalog enable row level security;

drop policy if exists "published recipe catalog is readable" on public.recipe_catalog;
create policy "published recipe catalog is readable"
  on public.recipe_catalog for select to anon, authenticated using (active);
drop policy if exists "ingredient catalog is readable" on public.ingredient_catalog;
create policy "ingredient catalog is readable"
  on public.ingredient_catalog for select to anon, authenticated using (true);

revoke all on public.ingredient_catalog, public.recipe_catalog from public, anon, authenticated;
grant select on public.ingredient_catalog, public.recipe_catalog to anon, authenticated;

insert into public.ingredient_catalog (id, canonical_name, aliases, base_unit, aisle, allergen_tags) values
  ('rice', '米', array['精米', '白米', 'ごはん'], 'g', 'その他', '{}'),
  ('water', '水', array['水道水'], 'ml', 'その他', '{}'),
  ('chicken-thigh', '鶏もも肉', array['鶏肉', 'とりもも'], 'g', '肉魚', '{}'),
  ('pork-slices', '豚こま肉', array['豚肉', '豚薄切り肉'], 'g', '肉魚', '{}'),
  ('salmon', '生鮭', array['鮭', 'サーモン'], 'g', '肉魚', '{}'),
  ('ground-meat', '合いびき肉', array['ひき肉', '合挽肉'], 'g', '肉魚', '{}'),
  ('ground-pork', '豚ひき肉', array['豚挽肉'], 'g', '肉魚', '{}'),
  ('ground-chicken', '鶏ひき肉', array['鶏挽肉'], 'g', '肉魚', '{}'),
  ('beef-slices', '牛こま肉', array['牛肉', '牛薄切り肉'], 'g', '肉魚', '{}'),
  ('tofu', '木綿豆腐', array['豆腐', 'もめん豆腐'], 'g', 'その他', array['大豆']),
  ('egg', '卵', array['鶏卵'], '個', '乳製品卵', array['卵']),
  ('soy-sauce', 'しょうゆ', array['醤油', 'しょう油'], 'ml', '調味料', array['小麦', '大豆']),
  ('miso', 'みそ', array['味噌'], 'g', '調味料', array['大豆']),
  ('mirin', 'みりん', array['本みりん'], 'ml', '調味料', '{}'),
  ('sugar', '砂糖', array['上白糖'], 'g', '調味料', '{}'),
  ('salt', '塩', array['食塩'], 'g', '調味料', '{}'),
  ('sake', '酒', array['料理酒'], 'ml', '調味料', '{}'),
  ('onion', '玉ねぎ', array['玉葱', 'たまねぎ'], '個', '野菜', '{}'),
  ('ginger', 'しょうが', array['生姜'], 'g', '野菜', '{}'),
  ('spinach', 'ほうれん草', array['菠菜'], 'g', '野菜', '{}'),
  ('cabbage', 'キャベツ', array['甘藍'], 'g', '野菜', '{}'),
  ('broccoli', 'ブロッコリー', array['芽花椰菜'], 'g', '野菜', '{}'),
  ('tomato', 'トマト', array['ミニトマト'], 'g', '野菜', '{}'),
  ('lettuce', 'レタス', array['玉レタス'], 'g', '野菜', '{}'),
  ('carrot', 'にんじん', array['人参', 'ニンジン'], 'g', '野菜', '{}'),
  ('cucumber', 'きゅうり', array['胡瓜'], '本', '野菜', '{}'),
  ('daikon', '大根', array['だいこん'], 'g', '野菜', '{}'),
  ('wakame', 'わかめ', array['乾燥わかめ'], 'g', '野菜', '{}'),
  ('sesame', 'ごま', array['白ごま', 'いりごま'], 'g', '調味料', array['ごま']),
  ('curry-powder', 'カレー粉', array['カレーパウダー'], 'g', '調味料', '{}'),
  ('ketchup', 'ケチャップ', array['トマトケチャップ'], 'g', '調味料', '{}'),
  ('cheese', 'チーズ', array['ピザ用チーズ'], 'g', '乳製品卵', array['乳']),
  ('dashi-stock', 'だし汁', array['だし'], 'ml', 'その他', '{}'),
  ('scallion', '長ねぎ', array['長葱', 'ねぎ'], '本', '野菜', '{}'),
  ('green-pepper', 'ピーマン', array['青ピーマン'], '個', '野菜', '{}'),
  ('bean-sprout', 'もやし', array['大豆もやし', '緑豆もやし'], '袋', '野菜', '{}'),
  ('potato-starch', '片栗粉', array['じゃがいもでんぷん'], 'g', '調味料', '{}')
on conflict (id) do update set
  canonical_name = excluded.canonical_name,
  aliases = excluded.aliases,
  base_unit = excluded.base_unit,
  aisle = excluded.aisle,
  allergen_tags = excluded.allergen_tags;

insert into public.recipe_catalog
  (id, title, genre, protein, servings, allergens, dishes, active)
select
  seed.id, seed.title, seed.genre, seed.protein, 2, seed.allergens,
  jsonb_build_array(
    jsonb_build_object(
      'role', '主食', 'name', 'ごはん', 'calories', 250, 'estimatedCost', 45,
      'summary', 'ふっくら炊きます。',
      'ingredients', jsonb_build_array(jsonb_build_object('name', '米', 'amount', '150g'), jsonb_build_object('name', '水', 'amount', '適量')),
      'steps', jsonb_build_array('米を研いで水を加え、通常どおり炊きます。', '炊き上がったら10分蒸らしてほぐします。'),
      'storage', jsonb_build_object('method', '当日', 'days', 0, 'note', '')
    ),
    jsonb_build_object(
      'role', '主菜', 'name', seed.main_name, 'calories', seed.main_calories, 'estimatedCost', seed.main_cost,
      'summary', seed.main_name || 'を家庭で作りやすく仕上げます。',
      'ingredients', seed.main_ingredients,
      'steps', jsonb_build_array(seed.main_step1, seed.main_step2),
      'storage', jsonb_build_object('method', '当日', 'days', 0, 'note', '')
    ),
    jsonb_build_object(
      'role', '副菜', 'name', seed.side_name, 'calories', 70, 'estimatedCost', 55,
      'summary', seed.side_name || 'をさっぱり仕上げます。',
      'ingredients', jsonb_build_array(jsonb_build_object('name', seed.side_ingredient, 'amount', '100g'), jsonb_build_object('name', 'ごま', 'amount', '小さじ1'), jsonb_build_object('name', '塩', 'amount', '少々')),
      'steps', jsonb_build_array('具材を食べやすく切り、必要なら2分ほどゆでます。', '水気を切り、ごまと塩で和えます。'),
      'storage', jsonb_build_object('method', '当日', 'days', 0, 'note', '')
    ),
    jsonb_build_object(
      'role', '汁物', 'name', seed.soup_name, 'calories', 45, 'estimatedCost', 35,
      'summary', seed.soup_name || 'を温かく仕上げます。',
      'ingredients', jsonb_build_array(jsonb_build_object('name', seed.soup_ingredient, 'amount', '40g'), jsonb_build_object('name', 'みそ', 'amount', '大さじ1'), jsonb_build_object('name', 'だし汁', 'amount', '300ml')),
      'steps', jsonb_build_array('具材を食べやすく切り、だし汁で5分煮ます。', '火を弱めてみそを溶き、沸騰直前で止めます。'),
      'storage', jsonb_build_object('method', '当日', 'days', 0, 'note', '')
    )
  ),
  true
from (values
  ('starter-chicken-teriyaki', '鶏の照り焼き献立', '和食', '鶏肉', array['小麦']::text[], '鶏の照り焼き', '[{"name":"鶏もも肉","amount":"300g"},{"name":"しょうゆ","amount":"大さじ1"},{"name":"みりん","amount":"大さじ1"},{"name":"砂糖","amount":"小さじ1"}]'::jsonb, 320, 300, '鶏肉の水気を拭き、厚い部分に切れ目を入れます。', '皮目から中火で5分焼き、裏返して調味料を絡めながら中心まで加熱します。', 'ほうれん草のごま和え', 'ほうれん草', '豆腐のみそ汁', '豆腐'),
  ('starter-pork-ginger', '豚の生姜焼き献立', '和食', '豚肉', array['小麦']::text[], '豚の生姜焼き', '[{"name":"豚こま肉","amount":"250g"},{"name":"玉ねぎ","amount":"1/2個"},{"name":"しょうが","amount":"小さじ2"},{"name":"しょうゆ","amount":"大さじ1"}]'::jsonb, 350, 330, '玉ねぎを薄切りにし、豚肉を食べやすく広げます。', '中火で豚肉を炒め、色が変わったら玉ねぎと調味料を加えて4分炒めます。', 'キャベツのおかか和え', 'キャベツ', 'わかめのみそ汁', 'わかめ'),
  ('starter-salmon-grill', '鮭の塩焼き献立', '和食', '魚介', array[]::text[], '鮭の塩焼き', '[{"name":"生鮭","amount":"2切れ"},{"name":"塩","amount":"小さじ1/4"},{"name":"酒","amount":"小さじ2"}]'::jsonb, 280, 420, '鮭の水気を拭き、塩と酒を振って5分置きます。', '魚焼きグリルを予熱し、片面4分ずつ中心まで焼きます。', 'ブロッコリーのおかか和え', 'ブロッコリー', '大根のみそ汁', '大根'),
  ('starter-taco-rice', 'タコライス献立', '洋食', 'ひき肉', array['乳']::text[], 'タコライス', '[{"name":"合いびき肉","amount":"200g"},{"name":"玉ねぎ","amount":"1/2個"},{"name":"ケチャップ","amount":"大さじ2"},{"name":"カレー粉","amount":"小さじ1"},{"name":"チーズ","amount":"20g"}]'::jsonb, 390, 370, '玉ねぎをみじん切りにし、レタスとトマトを食べやすく切ります。', 'ひき肉と玉ねぎを中火で炒め、調味料を加えて3分煮詰めます。', 'トマトとレタスのサラダ', 'トマト', '野菜スープ', 'にんじん'),
  ('starter-map-tofu', '麻婆豆腐献立', '中華', '豚肉', array['小麦','卵']::text[], '麻婆豆腐', '[{"name":"木綿豆腐","amount":"300g"},{"name":"豚ひき肉","amount":"100g"},{"name":"長ねぎ","amount":"1/3本"},{"name":"みそ","amount":"大さじ1"},{"name":"しょうゆ","amount":"小さじ1"}]'::jsonb, 330, 280, '豆腐を2cm角に切り、長ねぎをみじん切りにします。', 'ひき肉とねぎを炒め、豆腐と調味料を加えて弱めの中火で5分煮ます。', 'きゅうりの中華和え', 'きゅうり', '卵スープ', '卵'),
  ('starter-beef-stir-fry', '牛肉野菜炒め献立', '中華', '牛肉', array['小麦']::text[], '牛肉と野菜の炒め物', '[{"name":"牛こま肉","amount":"220g"},{"name":"ピーマン","amount":"2個"},{"name":"玉ねぎ","amount":"1/2個"},{"name":"しょうゆ","amount":"大さじ1"}]'::jsonb, 360, 480, '牛肉と野菜を食べやすい大きさに切ります。', '強めの中火で牛肉を炒め、野菜を加えて3分炒め、しょうゆで調えます。', 'もやしのナムル', 'もやし', 'わかめスープ', 'わかめ'),
  ('starter-tofu-hamburg', '豆腐ハンバーグ献立', '和洋折衷', '豆腐・卵', array['小麦']::text[], '豆腐ハンバーグ', '[{"name":"木綿豆腐","amount":"200g"},{"name":"鶏ひき肉","amount":"150g"},{"name":"片栗粉","amount":"大さじ1"},{"name":"しょうゆ","amount":"小さじ2"}]'::jsonb, 310, 310, '豆腐の水気を切り、鶏ひき肉と片栗粉を混ぜて小判形にします。', '油を薄く引き、中火で片面4分ずつ焼いて中心まで火を通します。', 'にんじんのきんぴら', 'にんじん', '玉ねぎのみそ汁', '玉ねぎ')
) as seed(id, title, genre, protein, allergens, main_name, main_ingredients, main_calories, main_cost, main_step1, main_step2, side_name, side_ingredient, soup_name, soup_ingredient)
on conflict (id) do update set
  title = excluded.title,
  genre = excluded.genre,
  protein = excluded.protein,
  servings = excluded.servings,
  allergens = excluded.allergens,
  dishes = excluded.dishes,
  active = excluded.active,
  updated_at = now();

comment on table public.ingredient_catalog is 'Canonical ingredient names, common aliases, base units, aisles, and declared allergens.';
comment on table public.recipe_catalog is 'Published, reviewed meal templates used before local LLM generation.';
