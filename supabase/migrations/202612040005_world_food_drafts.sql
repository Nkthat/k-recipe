create table public.world_food_drafts (
 input_hash text primary key check (input_hash ~ '^[0-9a-f]{64}$'),
 source_id text not null references public.world_food_candidates(source_id),
 version text not null,
 model text not null,
 status text not null default 'needs_review' check (status = 'needs_review'),
 source jsonb not null check (jsonb_typeof(source) = 'object' and source->>'source_id' = source_id),
 draft jsonb not null check (jsonb_typeof(draft) = 'object'),
 created_at timestamptz not null default now()
);
create index world_food_drafts_source_idx on public.world_food_drafts(source_id);
alter table public.world_food_drafts enable row level security;
revoke all on public.world_food_drafts from public, anon, authenticated;
grant select, insert on public.world_food_drafts to service_role;
