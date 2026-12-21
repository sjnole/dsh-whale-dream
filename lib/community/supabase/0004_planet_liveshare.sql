-- The operator owns one switch, never a list of users or links.
-- With no deployment this stays empty. Only publish an origin after testing both ends.
begin;

create table if not exists public.community_liveshare_service (
  singleton boolean primary key default true check (singleton),
  relay_origin text not null check (
    length(relay_origin) <= 253 and
    relay_origin ~ '^https://([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$'
  ),
  enabled boolean not null default false
);
alter table public.community_liveshare_service enable row level security;
revoke all on public.community_liveshare_service from public, anon, authenticated;
grant select on public.community_liveshare_service to authenticated;

drop policy if exists planet_read_live_service on public.community_liveshare_service;
create policy planet_read_live_service on public.community_liveshare_service
  for select to authenticated using (
    enabled and exists (
      select 1 from public.community_profiles as p
      where p.auth_user_id = (select auth.uid()) and p.status = 'active'
    )
  );

-- Existing moderators may moderate a board. Only an active site administrator
-- can place a post in the cross-board recommendation carousel.
create or replace function public.community_guard_recommendation()
returns trigger language plpgsql security invoker set search_path = public
as $$
begin
  if new.pinned is distinct from old.pinned and auth.role() is distinct from 'service_role'
     and not public.community_is_admin() then
    raise exception 'community_admin_required' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists community_guard_recommendation on public.community_posts;
create trigger community_guard_recommendation before update of pinned on public.community_posts
  for each row execute function public.community_guard_recommendation();
create index if not exists community_recommendations_by_time
  on public.community_posts (created_at desc) where pinned and status = 'published';
commit;
