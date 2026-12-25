CREATE TABLE organizations (org_id text primary key, dataset text not null check(dataset in ('acceptance','showcase')), cursor bigint not null default 0);
CREATE TABLE people(org_id text references organizations, id text, role text not null check(role in ('owner','manager','operator','model','content')), name text not null, prefs jsonb not null, version bigint not null default 1, primary key(org_id,id));
CREATE TABLE sessions(token text primary key,org_id text not null,user_id text not null,expires timestamptz not null, foreign key(org_id,user_id) references people);
CREATE TABLE accounts(org_id text references organizations, id text, name text not null, timezone text default 'UTC',primary key(org_id,id));
CREATE TABLE grants(org_id text,account_id text,user_id text,enabled boolean not null, version bigint not null default 1,updated_at timestamptz default now(),primary key(org_id,account_id,user_id),foreign key(org_id,account_id) references accounts,foreign key(org_id,user_id) references people);
CREATE TABLE layouts(org_id text,user_id text,id text,name text not null,config jsonb not null,version bigint default 1,primary key(org_id,user_id,id),foreign key(org_id,user_id) references people);
CREATE UNIQUE INDEX layout_name on layouts(org_id,user_id,lower(name));
CREATE TABLE documents(org_id text,account_id text,kind text,id text,payload jsonb not null,version bigint not null default 1,author text,created_at timestamptz default now(),updated_at timestamptz default now(),primary key(org_id,account_id,kind,id),foreign key(org_id,account_id) references accounts);
CREATE INDEX documents_due ON documents(org_id,account_id,kind,(payload->>'state'),(payload->>'scheduledAt'));
CREATE UNIQUE INDEX active_shift ON documents(org_id,account_id,(payload->>'userId')) where kind='shifts' and payload->>'state'='open';
CREATE UNIQUE INDEX msg_seq ON documents(org_id,account_id,((payload->>'seq')::bigint)) where kind='messages' and payload ? 'seq';
CREATE UNIQUE INDEX msg_command ON documents(org_id,account_id,(payload->>'commandId')) where kind='messages' and payload ? 'commandId';
CREATE INDEX msg_chat ON documents(org_id,account_id,(payload->>'chatId'),((payload->>'seq')::bigint)) WHERE kind='messages';
CREATE TABLE simulator(org_id text primary key references organizations,snapshot jsonb not null);
CREATE TABLE calls(org_id text,account_id text,command_id text,at timestamptz default now(),lost boolean not null,primary key(org_id,account_id,command_id),foreign key(org_id,account_id) references accounts);
CREATE TABLE requests(org_id text,user_id text,key text,fingerprint text not null,result jsonb not null,primary key(org_id,user_id,key));
CREATE TABLE events(org_id text,id bigint,account_id text,actor text,action text,object_id text,request_id text,outcome text not null,at timestamptz default now(),audience text[],primary key(org_id,id),foreign key(org_id,account_id) references accounts);
CREATE INDEX events_actor ON events(org_id,account_id,at,actor);
CREATE TABLE ledger(org_id text,account_id text,id text,kind text not null,amount_minor bigint not null,occurred_at timestamptz not null,parent_id text,payload jsonb not null,
 primary key(org_id,account_id,id),foreign key(org_id,account_id) references accounts,foreign key(org_id,account_id,parent_id) references ledger deferrable initially deferred,
 check((kind='sale' and amount_minor>0 and parent_id is null) or (kind='refund' and amount_minor<0 and parent_id is not null)));
CREATE INDEX ledger_dates ON ledger(org_id,account_id,occurred_at,id);
CREATE INDEX ledger_parent ON ledger(org_id,account_id,parent_id);
