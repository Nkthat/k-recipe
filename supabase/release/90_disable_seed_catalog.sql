-- Optional rollback for catalog content only. Does not delete data or user accounts.
-- Run only after deploying the previous application version or disabling generation.
begin;
update public.recipe_catalog
set active = false, updated_at = now()
where id like 'starter-%';
commit;
