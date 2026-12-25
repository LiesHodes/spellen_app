-- Toestellen bewaren alleen de nieuwste potjes voluit. Van oudere krijgen ze een kort verslag,
-- genoeg voor alle statistieken. De beurten zelf blijven gewoon in bg_turns staan.

-- Eén beurt in het verslag; zelfde vorm als toLog in docs/js/pack.js. '?' = past niet, dan haalt de app het potje heel op.
create function public.bg_log_turn(t public.bg_turns, pids uuid[]) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    (array_position(pids, t.player_id) - 1)::text
    || chr(96 + array_position(array['chest','pirate','guardian','animals','coin','diamond','skull1','skull2',
         'ship2','ship3','ship4','shipwreck','peace','zombie'], t.card))
    || (t.dice->>'coin') || (t.dice->>'diamond') || (t.dice->>'saber') || (t.dice->>'monkey') || (t.dice->>'parrot') || (t.dice->>'skull')
    || case when t.island is null then '0' when t.island then '1' else '2' end
    || case when t.saved is null then '' else
         (t.saved->>'coin') || (t.saved->>'diamond') || (t.saved->>'saber') || (t.saved->>'monkey') || (t.saved->>'parrot') || (t.saved->>'skull') end,
    '?')
$$;

-- Eerste keer laden: alles, met beurten van de nieuwste potjes en verslagen van de rest.
create function public.bg_load_start(p_code text, p_recent int default 10) returns jsonb
language sql stable security definer set search_path = '' as $$
  with g as (select * from public.bg_groups where code = p_code),
  games as (
    select x.*, row_number() over (order by date_trunc('milliseconds', x.started_at) desc, x.id::text collate "C" desc) as nr
    from public.bg_games x join g on x.group_id = g.id where not x.deleted)
  select jsonb_build_object(
    'version', g.version,
    'group', jsonb_build_object('name', g.name, 'settings', g.settings),
    'players', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_players x where x.group_id = g.id and not x.deleted),
    'competitions', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_competitions x where x.group_id = g.id and not x.deleted),
    'games', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev' - 'nr'), '[]') from games x),
    'turns', (select coalesce(jsonb_agg(to_jsonb(t) - 'group_id' - 'rev'), '[]')
                from public.bg_turns t join games x on x.id = t.game_id where x.nr <= p_recent and not t.deleted),
    'logs', (select coalesce(jsonb_object_agg(l.id, l.log), '{}') from (
                select x.id, string_agg(public.bg_log_turn(t, x.player_ids), ',' order by t.seq) as log
                from public.bg_turns t join games x on x.id = t.game_id
                where x.nr > p_recent and not t.deleted group by x.id) l),
    'samples', (select coalesce(jsonb_agg(to_jsonb(x) - 'group_id' - 'rev'), '[]')
                from public.bg_samples x where x.group_id = g.id and not x.deleted))
  from g
$$;

-- Alle beurten van één potje, om een oud potje weer heel te maken.
create function public.bg_load_game(p_code text, p_game uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select coalesce(jsonb_agg(to_jsonb(t) - 'group_id' - 'rev' order by t.seq), '[]')
          from public.bg_turns t where t.game_id = p_game and t.group_id = g.id and not t.deleted)
  from public.bg_groups g where g.code = p_code
$$;

revoke execute on function public.bg_log_turn(public.bg_turns, uuid[]), public.bg_load_start(text, int),
  public.bg_load_game(text, uuid) from public, anon, authenticated;
grant execute on function public.bg_load_start(text, int), public.bg_load_game(text, uuid) to anon, authenticated;
