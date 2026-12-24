-- Scannen gebeurt voortaan op het toestel. Groepen delen de voorbeelden waarmee
-- de camera stenen en kaarten herkent; de scanlimieten zijn niet meer nodig.

drop function public.bg_claim_scan(text, int, int);
drop table public.bg_scan_usage;

create table public.bg_samples (
  id uuid primary key,
  group_id uuid not null references public.bg_groups on delete cascade,
  kind text not null check (kind in ('die', 'card')),
  label text not null check (char_length(label) between 1 and 20),
  data text not null check (char_length(data) <= 6200), -- klein kleurvlakje, geen foto
  created_at timestamptz not null default now(),
  deleted boolean not null default false,
  rev bigint not null
);
create index bg_samples_sync on public.bg_samples (group_id, rev);
alter table public.bg_samples enable row level security;
revoke all on public.bg_samples from public, anon, authenticated;

create or replace function public.bg_load(p_code text, p_since bigint default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', g.version,
    'group', jsonb_build_object('name', g.name, 'settings', g.settings),
    'players', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_players x where x.group_id = g.id and x.rev > p_since),
    'competitions', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_competitions x where x.group_id = g.id and x.rev > p_since),
    'games', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_games x where x.group_id = g.id and x.rev > p_since),
    'turns', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_turns x where x.group_id = g.id and x.rev > p_since),
    'samples', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_samples x where x.group_id = g.id and x.rev > p_since))
  from public.bg_groups g where g.code = p_code
$$;

-- Voegt voorbeelden toe en/of wist ze, in één keer.
create function public.bg_push_samples(p_code text, p_add jsonb, p_remove uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare gid uuid; v bigint;
begin
  update public.bg_groups set version = version + 1 where code = p_code returning id, version into gid, v;
  if gid is null then raise exception 'UNKNOWN_CODE'; end if;
  if jsonb_typeof(p_add) <> 'array' or jsonb_array_length(p_add) > 200 then raise exception 'INVALID'; end if;
  update public.bg_samples set deleted = true, data = '', rev = v where group_id = gid and id = any (p_remove);
  insert into public.bg_samples (id, group_id, kind, label, data, rev)
  select (e->>'id')::uuid, gid, e->>'kind', e->>'label', e->>'data', v from jsonb_array_elements(p_add) e
  on conflict (id) do nothing;
  if (select count(*) from public.bg_samples where group_id = gid and not deleted) > 300 then raise exception 'INVALID'; end if;
  return jsonb_build_object('version', v);
end $$;
revoke execute on function public.bg_push_samples(text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.bg_push_samples(text, jsonb, uuid[]) to anon, authenticated;
