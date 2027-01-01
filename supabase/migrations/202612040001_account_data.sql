-- Apply through Supabase CLI or SQL editor after enabling Supabase Auth.
-- The migration intentionally creates only user-scoped tables and never stores service-role credentials.

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  servings smallint not null default 2 check (servings between 1 and 10),
  allergens text[] not null default '{}',
  allergen_note text not null default '' check (char_length(allergen_note) <= 200),
  preferences text not null default '' check (char_length(preferences) <= 300),
  conditions jsonb not null default '{}' check (jsonb_typeof(conditions) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists meal_plans_user_created_idx on public.meal_plans(user_id, created_at desc);

create table if not exists public.saved_recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_key text not null check (char_length(source_key) between 1 and 300),
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object'),
  created_at timestamptz not null default now(),
  unique (user_id, source_key)
);

create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  normalized_name text not null check (char_length(normalized_name) between 1 and 120),
  display_name text not null check (char_length(display_name) between 1 and 120),
  quantity numeric(12, 3) check (quantity is null or quantity >= 0),
  unit text check (unit is null or char_length(unit) <= 24),
  purchased boolean not null default false,
  in_stock boolean not null default true,
  expires_at date,
  updated_at timestamptz not null default now(),
  unique (user_id, normalized_name)
);

-- Browser sync envelope used by the current client. RLS scopes the complete local state,
-- pantry names, checked shopping rows, and bounded plan history to a single authenticated user.
create table if not exists public.user_app_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schema_version smallint not null default 1 check (schema_version = 1),
  app_state jsonb not null check (jsonb_typeof(app_state) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;
alter table public.meal_plans enable row level security;
alter table public.saved_recipes enable row level security;
alter table public.pantry_items enable row level security;
alter table public.user_app_state enable row level security;

drop policy if exists "users manage own profile" on public.user_profiles;
drop policy if exists "users manage own meal plans" on public.meal_plans;
drop policy if exists "users manage own saved recipes" on public.saved_recipes;
drop policy if exists "users manage own pantry" on public.pantry_items;
drop policy if exists "users manage own app state" on public.user_app_state;

create policy "users manage own profile" on public.user_profiles
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users manage own meal plans" on public.meal_plans
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users manage own saved recipes" on public.saved_recipes
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users manage own pantry" on public.pantry_items
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users manage own app state" on public.user_app_state
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.user_profiles, public.meal_plans, public.saved_recipes, public.pantry_items, public.user_app_state from public, anon, authenticated;
grant select, insert, update, delete on public.user_profiles, public.meal_plans, public.saved_recipes, public.pantry_items, public.user_app_state to authenticated;

create or replace function public.set_k_recipe_account_data_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.set_k_recipe_account_data_updated_at() from public, anon, authenticated;

drop trigger if exists user_profiles_set_updated_at on public.user_profiles;
drop trigger if exists meal_plans_set_updated_at on public.meal_plans;
drop trigger if exists pantry_items_set_updated_at on public.pantry_items;
drop trigger if exists user_app_state_set_updated_at on public.user_app_state;
create trigger user_profiles_set_updated_at before update on public.user_profiles
  for each row execute function public.set_k_recipe_account_data_updated_at();
create trigger meal_plans_set_updated_at before update on public.meal_plans
  for each row execute function public.set_k_recipe_account_data_updated_at();
create trigger pantry_items_set_updated_at before update on public.pantry_items
  for each row execute function public.set_k_recipe_account_data_updated_at();
create trigger user_app_state_set_updated_at before update on public.user_app_state
  for each row execute function public.set_k_recipe_account_data_updated_at();
