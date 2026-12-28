-- In 001 and 002 the fingerprint included the account, but the key did not.
-- A NULL grant_version marks those existing records until an exact, authorised retry.
alter table requests
  drop constraint requests_pkey,
  add column account_id text,
  add column grant_version bigint,
  add check (account_id is null or grant_version is not null),
  add foreign key (org_id, account_id, user_id) references grants(org_id, account_id, user_id),
  add constraint requests_scope unique nulls not distinct (org_id, user_id, key, account_id);

-- Personal commands have no grant. Invalidate those on a membership change.
-- Keep consumed keys even when the response must never be shown again.
alter table requests alter column result drop not null;
