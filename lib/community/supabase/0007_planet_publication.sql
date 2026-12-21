-- Planet 1.20. Existing posts, revisions, media, memberships and users are retained.
begin;
set local lock_timeout = '5s';

alter table public.community_comments add column if not exists author_frame_id text
  check (author_frame_id is null or author_frame_id ~ '^[a-z0-9][a-z0-9-]{0,47}$');
drop trigger if exists community_comments_preserve_frame on public.community_comments;
create trigger community_comments_preserve_frame before update of author_frame_id on public.community_comments
  for each row execute function public.community_preserve_post_frame();

-- The initial media may be attached only by the transaction that inserted
-- this post. xmin alone changes after counters, pinning or moderation updates.
-- Use the full, epoch-aware transaction id. NULL seals all previous posts.
alter table public.community_posts add column if not exists publication_xid xid8;
create or replace function public.community_seal_publication()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  if tg_op='INSERT' then
    new.publication_xid := pg_catalog.pg_current_xact_id();
    return new;
  end if;
  if new.title is distinct from old.title or new.body is distinct from old.body
     or new.id is distinct from old.id or new.board_id is distinct from old.board_id
     or new.publication_xid is distinct from old.publication_xid then
    raise exception 'published_post_readonly' using errcode='42501';
  end if;
  if new.status is distinct from old.status and new.status <> 'deleted'
     and current_user = 'authenticated' and not (public.community_is_admin() or public.community_can_moderate_board(old.board_id)) then
    raise exception 'published_post_readonly' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.community_seal_publication() from public, anon, authenticated;
drop trigger if exists community_posts_publication on public.community_posts;
create trigger community_posts_publication before insert or update of title,body,id,board_id,publication_xid,status
  on public.community_posts for each row execute function public.community_seal_publication();

-- Keep the original path and author checks and also require the original transaction.
drop policy if exists planet_media_at_birth on public.community_post_media;
create policy planet_media_at_birth on public.community_post_media as restrictive for insert to authenticated
  with check (exists (select 1 from public.community_posts p
    where p.id=post_id and p.status='published' and p.publication_xid=(select pg_catalog.pg_current_xact_id_if_assigned())));
revoke update,delete on public.community_post_media from authenticated;
revoke insert,update,delete on public.community_post_revisions from authenticated;

-- A referenced file must not be replaceable through a Storage API call.
-- Restrict only the two Planet buckets. Avatars and unreferenced uploads keep their policies.
drop policy if exists planet_preserve_object_delete on storage.objects;
create policy planet_preserve_object_delete on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('community-board-media','community-media') or
    not exists(select 1 from public.community_post_media m where m.storage_path=storage.objects.name));
drop policy if exists planet_preserve_object_update on storage.objects;
create policy planet_preserve_object_update on storage.objects as restrictive for update to authenticated
  using (bucket_id not in ('community-board-media','community-media') or
    not exists(select 1 from public.community_post_media m where m.storage_path=storage.objects.name))
  with check (bucket_id not in ('community-board-media','community-media') or
    not exists(select 1 from public.community_post_media m where m.storage_path=storage.objects.name));
drop policy if exists planet_preserve_object_insert on storage.objects;
create policy planet_preserve_object_insert on storage.objects as restrictive for insert to authenticated
  with check (bucket_id not in ('community-board-media','community-media') or
    not exists(select 1 from public.community_post_media m where m.storage_path=storage.objects.name));

-- Keep the call signature for 1.13. An old edit request must never create a second post.
create or replace function public.community_save_post(
  p_post_id uuid, p_board_id uuid, p_title text, p_body text,
  p_author_frame_id text, p_media jsonb
) returns jsonb
language plpgsql security invoker set search_path=''
as $$
declare
  actor uuid := public.community_current_profile_id();
  target uuid;
begin
  if actor is null or not public.community_can_write() then
    raise exception 'profile_required' using errcode='42501';
  end if;
  if p_post_id is not null then
    raise exception 'published_post_readonly' using errcode='42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 2 and 80 or
     p_body is null or char_length(btrim(p_body)) not between 1 and 5000 then
    raise exception 'invalid_post_length' using errcode='22023';
  end if;
  if jsonb_typeof(p_media) is distinct from 'array' or jsonb_array_length(p_media)>9 then
    raise exception 'invalid_image_count' using errcode='22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_media) m
    where not exists (
      select 1 from storage.objects o where o.name=m->>'storage_path'
      and o.bucket_id=case when (m->>'storage_path') like 'posts/%/protected/%'
                          then 'community-board-media' else 'community-media' end
    )
  ) then raise exception 'image_unavailable' using errcode='22023';end if;
  insert into public.community_posts(board_id,author_id,title,body,author_frame_id)
    values(p_board_id,actor,p_title,p_body,p_author_frame_id) returning id into target;
  insert into public.community_post_media(post_id,storage_path,mime_type,size_bytes,sort_order)
    select target,m.value->>'storage_path',m.value->>'mime_type',(m.value->>'size_bytes')::bigint,(m.ord-1)::integer
    from jsonb_array_elements(p_media) with ordinality m(value,ord);
  return jsonb_build_object('id',target,'removed','[]'::jsonb);
end;
$$;
revoke all on function public.community_save_post(uuid,uuid,text,text,text,jsonb) from public,anon;
grant execute on function public.community_save_post(uuid,uuid,text,text,text,jsonb) to authenticated;

-- Add the snapshot to existing batched replies and inbox lookups, no per-avatar requests.
drop function if exists public.community_comment_page(uuid[],boolean,integer,uuid);
drop function if exists public.community_planet_inbox(integer);
create or replace function public.community_comment_page(
  p_post_ids uuid[], p_detail boolean default false, p_offset int default 0, p_focus uuid default null
) returns table (
  id uuid, post_id uuid, author_id uuid, nickname text, avatar_path text,
  parent_comment_id uuid, parent_nickname text, body text, created_at timestamptz,
  like_count integer, liked boolean, page_start bigint, author_frame_id text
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
         p.start_at,c.author_frame_id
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
  post_title text, comment_id uuid, snippet text, read_at timestamptz, created_at timestamptz, actor_frame_id text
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
         case when p.id is not null then left(c.body,120) end,n.read_at,n.created_at,
         case when n.type in ('comment','reply') and n.actor_id=c.author_id and p.id is not null then c.author_frame_id end
    from notices n
    left join public.community_profiles a on a.id=n.actor_id
    left join public.community_comments c on c.id=n.related_id and c.status='published'
    left join public.community_posts p on p.id=case when n.target_type='post' then n.target_id else c.post_id end and p.status='published'
    order by n.created_at desc,n.id desc
$$;

revoke all on function public.community_planet_stats(),public.community_comment_page(uuid[],boolean,integer,uuid),public.community_planet_inbox(integer) from public,anon;
grant execute on function public.community_planet_stats(),public.community_comment_page(uuid[],boolean,integer,uuid),public.community_planet_inbox(integer) to authenticated;


notify pgrst,'reload schema';
commit;
