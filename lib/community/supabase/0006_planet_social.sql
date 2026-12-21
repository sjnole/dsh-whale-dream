-- Shared discovery for signed-in users. No membership write, migration or gate.
begin;

alter table public.community_posts add column if not exists board_pinned boolean not null default false;
create index if not exists community_board_picks on public.community_posts(board_id, created_at desc)
  where status='published' and board_pinned;
create index if not exists community_comment_leaders on public.community_comments(post_id, like_count desc, created_at, id)
  where status='published';
create index if not exists community_media_path_lookup on public.community_post_media(storage_path);
create index if not exists community_recent_notices on public.community_notifications(recipient_id,created_at desc,id desc)
  where type in ('comment','reply','like');

-- Site admins alone may set either flag. The existing global picks remain global.
create or replace function public.community_guard_recommendation()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if (case when tg_op='INSERT' then new.pinned or new.board_pinned
           else new.pinned is distinct from old.pinned or new.board_pinned is distinct from old.board_pinned end)
     and current_user <> 'service_role' and not public.community_is_admin() then
    raise exception 'community_admin_required' using errcode='42501';
  end if;
  return new;
end;
$$;
drop trigger if exists community_guard_recommendation on public.community_posts;
create trigger community_guard_recommendation before insert or update of pinned,board_pinned on public.community_posts
  for each row execute function public.community_guard_recommendation();

create or replace function public.community_planet_stats()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  with published as (
    select id, board_id, author_id from public.community_posts where status='published'
  ), participants as (
    select board_id, author_id from published
    union
    select p.board_id, c.author_id from public.community_comments c join published p on p.id=c.post_id
      where c.status='published'
  ), boards as (
    select b.slug, jsonb_build_object(
      'posts', (select count(*) from published p where p.board_id=b.id),
      'people', (select count(*) from participants a join public.community_profiles u on u.id=a.author_id
                 where a.board_id=b.id and u.status='active')
    ) as data from public.community_boards b where b.status='open'
  )
  select jsonb_build_object(
    'members', (select count(*) from public.community_profiles where status='active'),
    'posts', (select count(*) from published),
    'boards', coalesce((select jsonb_object_agg(slug,data) from boards),'{}'::jsonb)
  ) where (select public.community_current_profile_id()) is not null
$$;

-- One round trip for up to 100 feed rows. Only the detail page can request a
-- full page of comments. An inbox jump can request the page containing a reply.
create or replace function public.community_comment_page(
  p_post_ids uuid[], p_detail boolean default false, p_offset int default 0, p_focus uuid default null
) returns table (
  id uuid, post_id uuid, author_id uuid, nickname text, avatar_path text,
  parent_comment_id uuid, parent_nickname text, body text, created_at timestamptz,
  like_count integer, liked boolean, page_start bigint
) language sql stable security invoker set search_path = ''
as $$
  with targets as (
    select distinct k as post from unnest(p_post_ids[1:case when p_detail then 1 else 100 end]) k
  ), page as (
    select t.post, case when not p_detail then 0
      when p_focus is null then greatest(0,p_offset)
      else (select count(*)/60*60 from public.community_comments f
            join public.community_comments earlier on earlier.post_id=f.post_id
               and (earlier.created_at,earlier.id)<(f.created_at,f.id) and earlier.status='published'
            where f.post_id=t.post and f.id=p_focus and f.status='published') end as start_at
    from targets t join public.community_posts p on t.post=p.id and p.status='published'
    where (select public.community_current_profile_id()) is not null
  )
  select c.id,c.post_id,c.author_id,u.nickname::text,u.avatar_path::text,c.parent_comment_id,
         parent_author.nickname::text,
         case when p_detail then c.body else left(c.body,240) end,c.created_at,c.like_count::integer,
         exists(select 1 from public.community_reactions r where r.target_type='comment'
                and r.target_id=c.id and r.reaction_type='like' and r.profile_id=(select public.community_current_profile_id())),
         p.start_at
  from page p
  cross join lateral (
    select cm.* from public.community_comments cm
      where cm.post_id=p.post and cm.status='published'
      order by case when not p_detail then cm.like_count end desc,cm.created_at,cm.id
      limit case when p_detail then 60 else 3 end offset p.start_at
  ) c
  left join public.community_profiles u on u.id=c.author_id
  left join public.community_comments parent on parent.id=c.parent_comment_id and parent.status='published' and parent.post_id=c.post_id
  left join public.community_profiles parent_author on parent_author.id=parent.author_id
  order by c.post_id,case when not p_detail then c.like_count end desc,c.created_at,c.id
$$;

-- Resolve the real comment from the existing trigger payload, not merely its
-- parent. No new notification history, email or duplicated message bodies.
create or replace function public.community_planet_inbox(p_offset int default 0)
returns table (
  id uuid, type text, actor_id uuid, nickname text, avatar_path text, post_id uuid,
  post_title text, comment_id uuid, snippet text, read_at timestamptz, created_at timestamptz
) language sql stable security invoker set search_path = ''
as $$
  with notices as (
    select n.*, case
      when n.type in ('comment','reply') and n.payload->>'comment_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then (n.payload->>'comment_id')::uuid
      when n.target_type='comment' then n.target_id end as related_id
    from public.community_notifications n
    where n.recipient_id=(select public.community_current_profile_id()) and n.type in ('comment','reply','like')
    order by n.created_at desc,n.id desc limit 30 offset greatest(0,p_offset)
  )
  select n.id,n.type::text,n.actor_id,a.nickname::text,a.avatar_path::text,p.id,p.title::text,
         case when p.id is not null then c.id end,
         case when p.id is not null then left(c.body,120) end,n.read_at,n.created_at
    from notices n
    left join public.community_profiles a on a.id=n.actor_id
    left join public.community_comments c on c.id=n.related_id and c.status='published'
    left join public.community_posts p on p.id=case when n.target_type='post' then n.target_id else c.post_id end and p.status='published'
    order by n.created_at desc,n.id desc
$$;

revoke all on function public.community_planet_stats(),public.community_comment_page(uuid[],boolean,integer,uuid),public.community_planet_inbox(integer) from public,anon;
grant execute on function public.community_planet_stats(),public.community_comment_page(uuid[],boolean,integer,uuid),public.community_planet_inbox(integer) to authenticated;

-- New attachments are separated from legacy public files and avatar URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('community-board-media','community-board-media',false,5242880,
       array['image/jpeg','image/png','image/webp','image/gif','image/avif'])
on conflict(id) do nothing;
drop policy if exists planet_images_select on storage.objects;
create policy planet_images_select on storage.objects for select to authenticated using (
  bucket_id='community-board-media'
  and exists(select 1 from public.community_profiles member where member.auth_user_id=(select auth.uid()) and member.status='active')
  and ((storage.foldername(name))[2]=(select auth.uid())::text or exists (
    select 1 from public.community_post_media m join public.community_posts p on p.id=m.post_id
      where m.storage_path=storage.objects.name and p.status='published'
  ))
);
drop policy if exists planet_images_insert on storage.objects;
create policy planet_images_insert on storage.objects for insert to authenticated with check (
  bucket_id='community-board-media' and (select public.community_can_write())
  and storage.foldername(name)=array['posts',(select auth.uid())::text,'protected']
);
drop policy if exists planet_images_delete on storage.objects;
create policy planet_images_delete on storage.objects for delete to authenticated using (
  bucket_id='community-board-media' and (storage.foldername(name))[2]=(select auth.uid())::text
);
notify pgrst,'reload schema';
commit;
