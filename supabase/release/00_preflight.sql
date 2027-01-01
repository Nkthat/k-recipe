-- Read-only preflight. Run in Supabase Dashboard > SQL Editor before either migration.
-- First confirm the Dashboard project name/ref is the intended development project.

select current_database() as database_name, current_user as sql_editor_role;

-- If this returns a relation, inspect CLI history with `supabase migration list --remote`.
select to_regclass('supabase_migrations.schema_migrations') as cli_migration_ledger;

with target_tables(table_name) as (
  values
    ('user_profiles'), ('meal_plans'), ('saved_recipes'), ('pantry_items'),
    ('user_app_state'), ('ingredient_catalog'), ('recipe_catalog')
)
select target_tables.table_name,
       to_regclass(format('public.%I', target_tables.table_name)) is not null as already_exists
from target_tables
order by target_tables.table_name;

-- If any target exists, inspect its columns and constraints before applying migrations.
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in ('user_profiles', 'meal_plans', 'saved_recipes', 'pantry_items',
                     'user_app_state', 'ingredient_catalog', 'recipe_catalog')
order by table_name, ordinal_position;

-- Existing public tables and row counts. This does not read row contents.
select table_name
from information_schema.tables
where table_schema = 'public' and table_type = 'BASE TABLE'
order by table_name;
