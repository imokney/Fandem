-- Additive migration. Demo identities are never inserted into logins.
alter table organizations drop constraint organizations_dataset_check;
alter table organizations add constraint dataset_kind check(dataset in ('acceptance','showcase','staging','production'));
alter table organizations add column name text not null default 'Fandem', add column timezone text not null default 'UTC', add column require_mfa boolean not null default false;
alter table people add column active boolean not null default true, add column denied text[] not null default '{}';
alter table accounts add column archived boolean not null default false, add column channel text not null default 'demo' check(channel in ('demo','training','csv','none','disconnected'));
create table environment_guard(singleton boolean primary key default true check(singleton), environment text not null, storage_id text not null);
create table logins(
 id text primary key, email text not null unique check(email=lower(email)), name text not null,
 password_hash text not null, factor text, last_step bigint, recovery text[] not null default '{}',
 confirmed_at timestamptz not null default now(), bootstrap boolean not null default false
);
create unique index one_founder on logins(bootstrap) where bootstrap;
create table login_sessions(
 token text primary key, id text unique not null, user_id text not null references logins,
 org_id text, mfa boolean not null, confirmed_at timestamptz not null default now(),
 created_at timestamptz not null default now(), touched_at timestamptz not null default now(),
 expires timestamptz not null, foreign key(org_id,user_id) references people(org_id,id)
);
create index user_devices on login_sessions(user_id,org_id);
create table invitations(
 id text primary key, token text not null unique, email text not null, purpose text not null check(purpose in ('founder','invite','reset')),
 org_id text references organizations, role text, accounts text[] not null default '{}', denied text[] not null default '{}',
 rate int not null default 0 check(rate between 0 and 10000), issuer text,
 created_at timestamptz not null default now(), expires timestamptz not null,
 redeemed timestamptz, revoked timestamptz, delivery text not null default 'pending'
);
create unique index one_open_invite on invitations(coalesce(org_id,''),email,purpose) where redeemed is null and revoked is null;
create unique index one_registration on invitations(purpose) where purpose='founder' and redeemed is null and revoked is null;
create table challenges(token text primary key,user_id text not null references logins,pending_factor text,expires timestamptz not null,org_id text references organizations,session_id text);
create table attempts(bucket text primary key,started timestamptz not null default now(),hits integer not null default 1);
create table identity_audit(id bigserial primary key, at timestamptz not null default now(), org_id text, actor text, action text not null, outcome text not null, request_id text not null, reason text);
create index identity_audit_by_org on identity_audit(org_id,at desc);
create index thread_messages on documents(org_id,account_id,(payload->>'chatId'),created_at,id) where kind='messages';
create index pending_commands on documents(org_id,account_id,(payload->>'state')) where kind='commands';
create index assignments on grants(org_id,user_id,account_id) where enabled;
create table provider_receipts(org_id text,account_id text,command_id text,entry jsonb not null,primary key(org_id,account_id,command_id),foreign key(org_id,account_id) references accounts);
create function active_org() returns text language sql stable as $$
 select nullif(current_setting('fandem.org',true),'')
$$;
