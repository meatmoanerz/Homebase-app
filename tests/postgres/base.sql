create role anon;
create role authenticated;
create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '11111111-1111-1111-1111-111111111111'::uuid$$;
create table profiles(id uuid primary key);
insert into profiles values(auth.uid()),(gen_random_uuid()),(gen_random_uuid());
create table categories(id uuid primary key default gen_random_uuid(),user_id uuid);
insert into categories(user_id) values(auth.uid());
