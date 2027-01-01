-- Read-only post-migration checks. Run after migrations 001 and 002.

select 'ingredient_catalog' as table_name, count(*) as row_count from public.ingredient_catalog
union all
select 'recipe_catalog', count(*) from public.recipe_catalog
union all
select 'user_profiles', count(*) from public.user_profiles
union all
select 'meal_plans', count(*) from public.meal_plans
union all
select 'saved_recipes', count(*) from public.saved_recipes
union all
select 'pantry_items', count(*) from public.pantry_items
union all
select 'user_app_state', count(*) from public.user_app_state
order by table_name;

select genre, count(*) as active_recipe_count
from public.recipe_catalog
where active
group by genre
order by genre;

with used_ingredients as (
  select distinct ingredient ->> 'name' as ingredient_name
  from public.recipe_catalog recipe
  cross join lateral jsonb_array_elements(recipe.dishes) dish
  cross join lateral jsonb_array_elements(dish -> 'ingredients') ingredient
  where recipe.active
), known_names as (
  select canonical_name as ingredient_name from public.ingredient_catalog
  union
  select alias as ingredient_name
  from public.ingredient_catalog
  cross join lateral unnest(aliases) as names(alias)
)
select used_ingredients.ingredient_name as missing_ingredient
from used_ingredients
left join known_names using (ingredient_name)
where known_names.ingredient_name is null
order by missing_ingredient;

select tablename as table_name, rowsecurity as rls_enabled
from pg_tables
where schemaname = 'public'
  and tablename in ('user_profiles', 'meal_plans', 'saved_recipes', 'pantry_items', 'user_app_state',
                    'ingredient_catalog', 'recipe_catalog')
order by table_name;

select tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('user_profiles', 'meal_plans', 'saved_recipes', 'pantry_items', 'user_app_state',
                    'ingredient_catalog', 'recipe_catalog')
order by tablename, policyname;
