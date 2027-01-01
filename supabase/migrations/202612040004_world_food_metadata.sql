alter table public.world_food_candidates
 add column ingredient_labels text[] not null default '{}',
 add column title_ja text,
 add column meal_role text not null default 'unknown' check (meal_role in ('unknown','main','side','soup','staple','other'));
-- P527 labels are unverified component hints, not allergen or recipe facts.
