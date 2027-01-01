create table public.world_food_candidates (
 source_id text primary key check (source_id ~ '^Q[1-9][0-9]*$'),
 title text not null check (char_length(title) between 1 and 200),
 source_url text not null check (source_url = 'https://www.wikidata.org/wiki/' || source_id),
 license text not null check (license = 'CC0-1.0'),
 regions text[] not null default '{}',
 status text not null default 'pending' check (status in ('pending','rejected','reviewed')),
 created_at timestamptz not null default now()
);
alter table public.world_food_candidates enable row level security;
revoke all on public.world_food_candidates from public, anon, authenticated;
grant select, insert, update on public.world_food_candidates to service_role;
