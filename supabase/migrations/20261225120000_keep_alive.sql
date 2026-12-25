-- Gratis Supabase-projecten gaan na een week zonder activiteit op pauze.
-- .github/workflows/keepalive.yml roept daarom elke dag keep_alive() aan.
create table public.app_heartbeat (
  id int primary key default 1 check (id = 1),
  last_ping timestamptz not null default now()
);
insert into public.app_heartbeat (id) values (1);
alter table public.app_heartbeat enable row level security;
revoke all on public.app_heartbeat from public, anon, authenticated;

create function public.keep_alive() returns timestamptz
language sql security definer set search_path = '' as $$
  update public.app_heartbeat set last_ping = now() where id = 1 returning last_ping;
$$;
revoke execute on function public.keep_alive() from public, anon, authenticated;
grant execute on function public.keep_alive() to anon, authenticated;
