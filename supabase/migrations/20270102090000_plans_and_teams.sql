-- Paid plans, and people invited into someone's vault.
-- A plan is only ever written here by the "billing" function, after it asked the payment company itself.
create table private.plans (
  who uuid primary key references auth.users (id) on delete cascade,
  plan text not null check (plan in ('standard', 'pro', 'max')), period text not null check (period in ('month', 'year')),
  status text not null, until timestamptz, late timestamptz,                -- late: since when a payment has been failing
  held text check (held in ('standard', 'pro', 'max')), held_until timestamptz, -- a larger plan that is already paid for, after choosing a smaller one
  sub text not null unique, customer text, updated timestamptz not null default now()
);
create table private.checkouts (id text primary key, who uuid not null references auth.users (id) on delete cascade, at timestamptz not null default now());
create index checkouts_who on private.checkouts (who, at desc);
create table private.team (
  owner uuid not null references auth.users (id) on delete cascade, email text not null, member uuid references auth.users (id) on delete cascade,
  invited timestamptz not null default now(), joined timestamptz, primary key (owner, email), unique (owner, member)
);
create index team_member on private.team (member);
create index team_email on private.team (email) where member is null;
alter table private.plans enable row level security;
alter table private.checkouts enable row level security;
alter table private.team enable row level security;

create function private.plan_size(plan text) returns bigint language sql immutable set search_path = '' as
  $$ select case plan when 'standard' then 100000000000 when 'pro' then 500000000000 when 'max' then 1000000000000 end $$;
create function private.plan_seats(plan text) returns integer language sql immutable set search_path = '' as
  $$ select case plan when 'pro' then 1 when 'max' then 2 else 0 end $$;
-- The plan someone has right now, or nothing. Three days of patience: for a card that fails, and for news that arrives late.
create function private.plan_of(who uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when p.held_until > now() then p.held else p.plan end from private.plans p where p.who = plan_of.who and (
    (p.status in ('active', 'trialing', 'scheduled_cancel') and p.until + interval '3 days' > now()) or (p.status = 'past_due' and p.late + interval '3 days' > now()) or p.held_until > now())
$$;

-- ---- who may open which vault: your own, and those you were invited to while their plan has a place for you
create function private.may_open(person uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select person where person is not null
  union
  select x.owner from (
    select t.owner, t.member, row_number() over (partition by t.owner order by t.joined, t.email) as place from private.team t
      where t.member is not null and t.owner in (select m.owner from private.team m where m.member = person)) x
    where x.member = person and x.place <= private.plan_seats(private.plan_of(x.owner))
$$;
create function private.vaults() returns setof uuid language sql stable security definer set search_path = '' as $$ select private.may_open(auth.uid()) $$;
create function public.vault_may_open(person uuid, vault uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select vault in (select private.may_open(person)) $$;

-- People in a vault work with everything in it, except what its owner keeps private.
create policy "team reads" on public.items for select to authenticated using (owner in (select private.vaults()) and (kind <> 'mine' or id = 'brand'));
create policy "team adds" on public.items for insert to authenticated with check (owner in (select private.vaults()) and kind <> 'mine');
create policy "team changes" on public.items for update to authenticated using (owner in (select private.vaults()) and kind <> 'mine') with check (owner in (select private.vaults()) and kind <> 'mine');
create policy "team removes" on public.items for delete to authenticated using (owner in (select private.vaults()) and kind <> 'mine');
create policy "team sees older files" on storage.objects for select to authenticated
  using (bucket_id = 'vault' and (storage.foldername(name))[1] in (select v::text from private.vaults() v));

-- What the page needs to know about the person using it, in one trip.
create function public.my_vaults() returns jsonb language sql stable security definer set search_path = '' as $$
  with me as (select u.id, u.email from auth.users u where u.id = auth.uid()),
       name as (select u.id, coalesce(nullif(trim(u.raw_user_meta_data ->> 'name'), ''), split_part(u.email, '@', 1)) as name, u.email from auth.users u),
       mine as (select v as id from private.vaults() v)
  select jsonb_build_object(
    'plan', private.plan_of((select id from me)),
    'seats', private.plan_seats(private.plan_of((select id from me))),
    'vaults', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name) order by n.id <> (select id from me), n.name) from mine join name n on n.id = mine.id), '[]'),
    'people', coalesce((select jsonb_object_agg(n.id, n.name) from name n where n.id in (select id from mine) or n.id in (select t.member from private.team t where t.owner in (select id from mine))), '{}'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'email', n.email)) from private.team t join name n on n.id = t.owner where t.member is null and t.email = (select email from me) and t.owner <> (select id from me)), '[]'))
  from me
$$;

-- ---- for the "team" function
create function public.team_list(vault uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('plan', private.plan_of(vault), 'seats', private.plan_seats(private.plan_of(vault)),
    'people', coalesce((select jsonb_agg(jsonb_build_object('email', t.email, 'name', u.raw_user_meta_data ->> 'name', 'joined', t.joined, 'invited', t.invited, 'active', t.member is not null and vault in (select private.may_open(t.member))) order by t.joined nulls last, t.invited)
      from private.team t left join auth.users u on u.id = t.member where t.owner = vault), '[]'))
$$;
-- One at a time, so two invitations can't both take the last place.
create function public.team_invite(vault uuid, address text) returns text language plpgsql security definer set search_path = '' as $$
declare who text := lower(trim(address)); seats integer := private.plan_seats(private.plan_of(vault));
begin
  perform pg_advisory_xact_lock(727276);
  if seats = 0 then return 'plan'; end if;
  if exists (select 1 from auth.users u where u.id = vault and u.email = who) then return 'self'; end if;
  if exists (select 1 from private.team t where t.owner = vault and t.email = who and t.member is not null) then return 'there'; end if;
  if (select count(*) from private.team t where t.owner = vault and t.email <> who) >= seats then return 'full'; end if;
  insert into private.team (owner, email) values (vault, who) on conflict (owner, email) do update set invited = now();
  return case when exists (select 1 from auth.users u where u.email = who and u.email_confirmed_at is not null) then 'known' else 'new' end;
end $$;
-- Only the person with the invited address can say yes, and only while there is a place.
create function public.team_join(person uuid, vault uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727276);
  if (select count(*) from private.team t where t.owner = vault and t.member is not null and t.member <> person) >= private.plan_seats(private.plan_of(vault)) then return false; end if;
  update private.team t set member = person, joined = now() from auth.users u where t.owner = vault and t.member is null and u.id = person and u.email_confirmed_at is not null and t.email = u.email;
  return found;
end $$;
create function public.team_leave(vault uuid, address text default null, person uuid default null) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from private.team t where t.owner = vault and ((address is not null and t.email = lower(trim(address))) or (person is not null and (t.member = person or (t.member is null and t.email = (select u.email from auth.users u where u.id = person)))));
  return found;
end $$;

-- ---- for the "billing" function
create function public.plan_get(person uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('now', private.plan_of(person), 'people', (select count(*) from private.team t where t.owner = person), 'founder', person is not distinct from private.founder(),
    'row', (select to_jsonb(p) from private.plans p where p.who = person), 'checkout', (select c.id from private.checkouts c where c.who = person and c.at > now() - interval '2 days' order by c.at desc limit 1))
$$;
create function public.plan_checkout(person uuid, checkout text) returns void language sql security definer set search_path = '' as
  $$ delete from private.checkouts where at < now() - interval '30 days'; insert into private.checkouts (id, who) values (checkout, person) on conflict (id) do nothing $$;
create function public.plan_owner(subscription text, checkout text default null) returns uuid language sql stable security definer set search_path = '' as
  $$ select coalesce((select p.who from private.plans p where p.sub = subscription), (select c.who from private.checkouts c where c.id = checkout)) $$;
-- Saves what the payment company says about a subscription. A smaller plan starts when the larger one, already paid for, has run out.
create function public.plan_set(person uuid, new_plan text, new_period text, new_status text, new_until timestamptz, subscription text, buyer text) returns boolean language plpgsql security definer set search_path = '' as $$
declare was private.plans; live text[] := array['active', 'trialing', 'scheduled_cancel', 'past_due'];
begin
  perform pg_advisory_xact_lock(727277);
  select * into was from private.plans p where p.who = person;
  -- News about an old subscription must not touch the one that replaced it.
  if was.sub is not null and was.sub <> subscription and was.status = any (live) and not new_status = any (live) then return false; end if;
  insert into private.plans as p (who, plan, period, status, until, late, sub, customer) values (person, new_plan, new_period, new_status, new_until, case when new_status = 'past_due' then now() end, subscription, buyer)
  on conflict (who) do update set plan = excluded.plan, period = excluded.period, status = excluded.status, until = excluded.until, sub = excluded.sub, customer = coalesce(excluded.customer, p.customer), updated = now(),
    late = case when excluded.status = 'past_due' then coalesce(p.late, now()) end,
    held = case when p.sub = excluded.sub and p.status = any (live) and excluded.status = any (live) and private.plan_size(excluded.plan) < private.plan_size(p.plan) then p.plan when p.sub = excluded.sub and private.plan_size(excluded.plan) < private.plan_size(p.held) then p.held end,
    held_until = case when p.sub = excluded.sub and p.status = any (live) and excluded.status = any (live) and private.plan_size(excluded.plan) < private.plan_size(p.plan) then p.until when p.sub = excluded.sub and private.plan_size(excluded.plan) < private.plan_size(p.held) then p.held_until end;
  return true;
end $$;
-- Where the payment company is set up, kept once it has been done.
create function public.billing_place(spot jsonb default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if spot is not null then insert into private.settings (name, value) values ('billing_place', spot::text) on conflict (name) do update set value = excluded.value; end if;
  return (select s.value::jsonb from private.settings s where s.name = 'billing_place');
end $$;

-- ---- room: a plan has its own; everyone without one shares what is free
alter table private.blobs add column maker uuid;
create or replace function public.blob_space(who uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare first boolean := coalesce(who = private.founder(), false); plan text := private.plan_of(who); mine bigint; everyone bigint; others bigint; old bigint; most bigint; free bigint;
begin
  select coalesce(sum(b.size), 0) into mine from private.blobs b where b.owner = who;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) into old from storage.objects o where o.bucket_id = 'vault' and (storage.foldername(o.name))[1] = who::text;
  if plan is not null then
    most := private.plan_size(plan);
    return jsonb_build_object('used', mine + old, 'max', most, 'left', greatest(most - mine - old, 0));
  end if;
  select coalesce(sum(b.size), 0), coalesce(sum(b.size) filter (where b.owner is distinct from private.founder()), 0) into everyone, others
    from private.blobs b where not exists (select 1 from private.plans p where p.who = b.owner); -- paid for, or left over from a plan: not part of what is shared
  most := private.setting(case when first then 'big_whole' else 'big_room' end);
  free := least(most - mine - old, private.setting('big_whole') - everyone);
  if not first then free := least(free, private.setting('big_others') - others); end if;
  return jsonb_build_object('used', mine + old, 'max', most, 'left', greatest(free, 0));
end $$;
drop function public.blob_reserve(uuid, text, bigint);
create function public.blob_reserve(who uuid, blob text, bytes bigint, maker uuid default null) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727275); -- one at a time, so two uploads can't both take the last of the room
  if bytes < 0 or bytes > (public.blob_space(who) ->> 'left')::bigint then return false; end if;
  insert into private.blobs (owner, id, size, maker) values (who, blob, bytes, blob_reserve.maker);
  return true;
end $$;
-- Someone invited can take back what they uploaded themselves. Everything else in the vault only its owner can delete for good.
create function public.blob_may_drop(person uuid, who uuid, blob text) returns boolean language sql stable security definer set search_path = '' as
  $$ select person = who or exists (select 1 from private.blobs b where b.owner = who and b.id = blob and b.maker = person) $$;
-- A plan also holds more things.
create or replace function private.enough_items() returns trigger language plpgsql security definer set search_path = '' as $$
declare first boolean := new.owner is not distinct from private.founder(); paid boolean := private.plan_of(new.owner) is not null; most integer := case when paid then 30000 else 4000 end;
begin
  if tg_op = 'INSERT' and not first
    and (select count(*) from (select 1 from public.items i where i.owner = new.owner limit most) x) >= most
    and not exists (select 1 from public.items i where i.owner = new.owner and i.kind = new.kind and i.id = new.id) then
    raise exception 'This vault holds as many items as it can';
  end if;
  if pg_column_size(new.data) > 4000 and (select sum(pg_column_size(i.data)) from public.items i where i.owner = new.owner) > (case when first or paid then 150000000 else 30000000 end) then
    raise exception 'This vault holds as much as it can';
  end if;
  return new;
end $$;

do $$ declare f text; begin
  foreach f in array array['private.plan_size(text)', 'private.plan_seats(text)', 'private.plan_of(uuid)', 'private.may_open(uuid)', 'private.vaults()', 'public.vault_may_open(uuid, uuid)', 'public.my_vaults()', 'public.team_list(uuid)', 'public.team_invite(uuid, text)', 'public.team_join(uuid, uuid)', 'public.team_leave(uuid, text, uuid)',
    'public.plan_get(uuid)', 'public.plan_checkout(uuid, text)', 'public.plan_owner(text, text)', 'public.plan_set(uuid, text, text, text, timestamptz, text, text)', 'public.billing_place(jsonb)', 'public.blob_reserve(uuid, text, bigint, uuid)', 'public.blob_may_drop(uuid, uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f like 'public.%' and f <> 'public.my_vaults()' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
grant execute on function private.vaults(), public.my_vaults() to authenticated;
