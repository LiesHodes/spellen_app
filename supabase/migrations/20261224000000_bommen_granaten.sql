-- 1000 Bommen & Granaten: groepen, spelers, competities, potjes en beurten.
--
-- Toegang: er zijn geen accounts. Een groep heeft een willekeurige code van 12
-- tekens (60 bits); wie de code heeft, mag de groep lezen en bewerken. De
-- tabellen zelf zijn dicht (RLS aan, geen policies): alles loopt via de functies
-- onderaan, die altijd eerst de code controleren.
--
-- Synchronisatie: elke wijziging verhoogt bg_groups.version en zet dat nummer
-- als rev op de rij. Toestellen vragen alleen rijen op die nieuwer zijn.

create table public.bg_groups (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (char_length(name) between 1 and 60),
  settings jsonb not null default '{}',
  version bigint not null default 1,
  created_at timestamptz not null default now()
);

create table public.bg_players (
  id uuid primary key,
  group_id uuid not null references public.bg_groups on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  color smallint not null default 0 check (color between 0 and 7),
  archived boolean not null default false,
  deleted boolean not null default false,
  rev bigint not null
);

create table public.bg_competitions (
  id uuid primary key,
  group_id uuid not null references public.bg_groups on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  deleted boolean not null default false,
  rev bigint not null
);

create table public.bg_games (
  id uuid primary key,
  group_id uuid not null references public.bg_groups on delete cascade,
  competition_id uuid references public.bg_competitions,
  variant text not null check (variant in ('old', 'new')),
  rules jsonb not null,               -- momentopname, zodat oude potjes niet veranderen
  player_ids uuid[] not null check (cardinality(player_ids) between 2 and 10),
  status text not null default 'active' check (status in ('active', 'finished')),
  started_at timestamptz not null default now(),
  deleted boolean not null default false,
  rev bigint not null
);

create table public.bg_turns (
  id uuid primary key,
  group_id uuid not null references public.bg_groups on delete cascade,
  game_id uuid not null references public.bg_games on delete cascade,
  seq integer not null check (seq >= 0),
  player_id uuid not null references public.bg_players,
  card text not null check (char_length(card) <= 20),
  dice jsonb not null,
  saved jsonb,
  island boolean,
  scanned boolean not null default false,
  created_at timestamptz not null default now(),
  deleted boolean not null default false,
  rev bigint not null
);

create index bg_players_sync on public.bg_players (group_id, rev);
create index bg_competitions_sync on public.bg_competitions (group_id, rev);
create index bg_games_sync on public.bg_games (group_id, rev);
create index bg_games_competition on public.bg_games (competition_id);
create index bg_turns_sync on public.bg_turns (group_id, rev);
create index bg_turns_player on public.bg_turns (player_id);
-- Twee telefoons kunnen niet dezelfde beurt invoeren.
create unique index bg_turns_once on public.bg_turns (game_id, seq) where not deleted;

create table public.bg_scan_usage (
  group_id uuid not null references public.bg_groups on delete cascade,
  day date not null,
  scans integer not null default 0,
  primary key (group_id, day)
);
create index bg_scan_usage_day on public.bg_scan_usage (day);

alter table public.bg_groups enable row level security;
alter table public.bg_players enable row level security;
alter table public.bg_competitions enable row level security;
alter table public.bg_games enable row level security;
alter table public.bg_turns enable row level security;
alter table public.bg_scan_usage enable row level security;
revoke all on public.bg_groups, public.bg_players, public.bg_competitions,
  public.bg_games, public.bg_turns, public.bg_scan_usage from public, anon, authenticated;

-- 12 tekens zonder verwarrende letters/cijfers, uit de veilige generator.
create function public.bg_new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 tekens
  -- Bytes 6 en 8 van een uuid v4 bevatten vaste bits; sla die over.
  raw bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  picks constant int[] := array[0,1,2,3,4,5,10,11,12,13,14,15];
  result text := '';
  i int;
begin
  foreach i in array picks loop
    result := result || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
  end loop;
  return result;
end $$;

create function public.bg_create_group(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g public.bg_groups;
begin
  -- Rem op misbruik: de aanmaakfunctie is openbaar.
  if (select count(*) from public.bg_groups where created_at > now() - interval '1 day') >= 50 then
    raise exception 'TOO_MANY_GROUPS';
  end if;
  insert into public.bg_groups (code, name) values (public.bg_new_code(), trim(p_name)) returning * into g;
  return jsonb_build_object('code', g.code, 'name', g.name);
end $$;

-- Alles wat nieuwer is dan p_since; null als de code niet bestaat.
create function public.bg_load(p_code text, p_since bigint default 0) returns jsonb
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
                from public.bg_turns x where x.group_id = g.id and x.rev > p_since))
  from public.bg_groups g where g.code = p_code
$$;

create function public.bg_valid_dice(d jsonb, need_eight boolean) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(d) = 'object'
    and not exists (select 1 from jsonb_each_text(d) e
      where e.key not in ('coin','diamond','saber','monkey','parrot','skull') or e.value !~ '^[0-8]$')
    and (not need_eight or (select sum(case when e.value ~ '^[0-8]$' then e.value::int end) from jsonb_each_text(d) e) = 8)
$$;

-- Maakt of wijzigt één rij. p_kind: group | player | competition | game | turn.
create function public.bg_push(p_code text, p_kind text, p_row jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
  v bigint;
  rid uuid := (p_row->>'id')::uuid;
  pids uuid[];
  game public.bg_games;
  n int;
begin
  -- De rijvergrendeling zet gelijktijdige schrijvers van een groep achter elkaar.
  update public.bg_groups set version = version + 1 where code = p_code returning id, version into gid, v;
  if gid is null then raise exception 'UNKNOWN_CODE'; end if;
  if pg_column_size(p_row) > 8000 then raise exception 'INVALID'; end if;

  if p_kind = 'group' then
    update public.bg_groups set name = trim(p_row->>'name'), settings = coalesce(p_row->'settings', '{}') where id = gid;

  elsif p_kind = 'player' then
    insert into public.bg_players as t (id, group_id, name, color, archived, rev)
    values (rid, gid, trim(p_row->>'name'), coalesce((p_row->>'color')::int, 0), coalesce((p_row->>'archived')::boolean, false), v)
    on conflict (id) do update set name = excluded.name, color = excluded.color, archived = excluded.archived, rev = v
      where t.group_id = gid;

  elsif p_kind = 'competition' then
    insert into public.bg_competitions as t (id, group_id, name, archived, created_at, rev)
    values (rid, gid, trim(p_row->>'name'), coalesce((p_row->>'archived')::boolean, false), coalesce((p_row->>'created_at')::timestamptz, now()), v)
    on conflict (id) do update set name = excluded.name, archived = excluded.archived, rev = v
      where t.group_id = gid;

  elsif p_kind = 'game' then
    pids := array(select jsonb_array_elements_text(p_row->'player_ids'))::uuid[];
    if (select count(*) from public.bg_players where group_id = gid and id = any (pids)) <> cardinality(pids)
      or (p_row->>'competition_id' is not null and not exists (
        select 1 from public.bg_competitions where group_id = gid and id = (p_row->>'competition_id')::uuid)) then
      raise exception 'INVALID';
    end if;
    -- Spelers en regels liggen na de start vast.
    insert into public.bg_games as t (id, group_id, competition_id, variant, rules, player_ids, status, started_at, deleted, rev)
    values (rid, gid, (p_row->>'competition_id')::uuid, p_row->>'variant', p_row->'rules', pids,
      coalesce(p_row->>'status', 'active'), coalesce((p_row->>'started_at')::timestamptz, now()), coalesce((p_row->>'deleted')::boolean, false), v)
    on conflict (id) do update set competition_id = excluded.competition_id, status = excluded.status, deleted = excluded.deleted, rev = v
      where t.group_id = gid;

  elsif p_kind = 'turn' then
    select * into game from public.bg_games where id = (p_row->>'game_id')::uuid and group_id = gid;
    if game.id is null or not coalesce((p_row->>'player_id')::uuid = any (game.player_ids), false)
      or not coalesce(public.bg_valid_dice(p_row->'dice', true), false)
      or (jsonb_typeof(p_row->'saved') = 'object' and not public.bg_valid_dice(p_row->'saved', false)) then
      raise exception 'INVALID';
    end if;
    begin
      insert into public.bg_turns as t (id, group_id, game_id, seq, player_id, card, dice, saved, island, scanned, created_at, deleted, rev)
      values (rid, gid, game.id, (p_row->>'seq')::int, (p_row->>'player_id')::uuid, p_row->>'card', p_row->'dice',
        case when jsonb_typeof(p_row->'saved') = 'object' then p_row->'saved' end, (p_row->>'island')::boolean,
        coalesce((p_row->>'scanned')::boolean, false), coalesce((p_row->>'created_at')::timestamptz, now()),
        coalesce((p_row->>'deleted')::boolean, false), v)
      on conflict (id) do update set card = excluded.card, dice = excluded.dice, saved = excluded.saved,
        island = excluded.island, scanned = excluded.scanned, deleted = excluded.deleted, rev = v
        where t.group_id = gid and t.game_id = game.id;
    exception when unique_violation then
      raise exception 'TURN_TAKEN';
    end;
  else
    raise exception 'INVALID';
  end if;

  if p_kind <> 'group' then
    get diagnostics n = row_count;
    if n = 0 then raise exception 'INVALID'; end if; -- id hoort bij een andere groep
  end if;
  return jsonb_build_object('version', v);
end $$;

-- Nieuwe code; de oude werkt daarna niet meer.
create function public.bg_rotate_code(p_code text) returns text
language sql security definer set search_path = '' as $$
  update public.bg_groups set code = public.bg_new_code() where code = p_code returning code
$$;

-- Alleen voor de scanfunctie: telt een scan en bewaakt de daglimieten.
create function public.bg_claim_scan(p_code text, p_group_limit int, p_total_limit int) returns text
language plpgsql security definer set search_path = '' as $$
declare gid uuid; n int;
begin
  select id into gid from public.bg_groups where code = p_code;
  if gid is null then return 'unknown_code'; end if;
  perform pg_advisory_xact_lock(hashtext('bg_claim_scan'));
  if (select coalesce(sum(scans), 0) from public.bg_scan_usage where day = current_date) >= p_total_limit then
    return 'limit';
  end if;
  select scans into n from public.bg_scan_usage where group_id = gid and day = current_date;
  if coalesce(n, 0) >= p_group_limit then return 'limit'; end if;
  insert into public.bg_scan_usage as u (group_id, day, scans) values (gid, current_date, 1)
  on conflict (group_id, day) do update set scans = u.scans + 1;
  return 'ok';
end $$;

revoke execute on function public.bg_new_code(), public.bg_valid_dice(jsonb, boolean),
  public.bg_create_group(text), public.bg_load(text, bigint), public.bg_push(text, text, jsonb),
  public.bg_rotate_code(text), public.bg_claim_scan(text, int, int) from public, anon, authenticated;
grant execute on function public.bg_create_group(text), public.bg_load(text, bigint),
  public.bg_push(text, text, jsonb), public.bg_rotate_code(text) to anon, authenticated;
grant execute on function public.bg_claim_scan(text, int, int) to service_role;
