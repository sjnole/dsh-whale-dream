-- Apply after 0001 and 0002. Storage uploads precede this transaction.
-- Existing grants and RLS remain active for every table touched below.
begin;
create or replace function public.community_save_post(
  p_post_id uuid, p_board_id uuid, p_title text, p_body text,
  p_author_frame_id text, p_media jsonb
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  actor uuid := public.community_current_profile_id();
  target uuid := p_post_id;
  before_post public.community_posts%rowtype;
  previous jsonb := '[]'::jsonb;
  removed text[] := array[]::text[];
begin
  if actor is null or not public.community_can_write() then
    raise exception 'profile_required' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 2 and 80 or
     p_body is null or char_length(btrim(p_body)) not between 1 and 5000 then
    raise exception 'invalid_post_length' using errcode = '22023';
  end if;
  if jsonb_typeof(p_media) is distinct from 'array' or jsonb_array_length(p_media) > 9 then
    raise exception 'invalid_image_count' using errcode = '22023';
  end if;

  if target is null then
    insert into public.community_posts (board_id,author_id,title,body,author_frame_id)
      values (p_board_id, actor, p_title, p_body, p_author_frame_id) returning id into target;
  else
    select * into before_post from public.community_posts
      where id = target and author_id = actor and status = 'published' and board_id = p_board_id for update;
    if not found then raise exception 'post_unavailable' using errcode = '42501'; end if;
    if before_post.title is distinct from p_title or before_post.body is distinct from p_body then
      insert into public.community_post_revisions(post_id,editor_id,title,body)
        values (target,actor,before_post.title,before_post.body);
      update public.community_posts set title = p_title, body = p_body where id = target;
    end if;
    select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order),'[]'::jsonb)
      into previous from public.community_post_media m where m.post_id = target;
    select coalesce(array_agg(m->>'storage_path'),array[]::text[]) into removed
      from jsonb_array_elements(previous) m where not exists (
        select 1 from jsonb_array_elements(p_media) n where n->>'storage_path' = m->>'storage_path'
      );
  end if;

  if (select coalesce(jsonb_agg(m.value->>'storage_path' order by m.ord),'[]'::jsonb)
      from jsonb_array_elements(previous) with ordinality m(value,ord))
    is distinct from
     (select coalesce(jsonb_agg(n.value->>'storage_path' order by n.ord),'[]'::jsonb)
      from jsonb_array_elements(p_media) with ordinality n(value,ord)) then
    delete from public.community_post_media where post_id = target;
    -- Reject invalid/foreign paths via table constraints and community_post_media_insert.
    insert into public.community_post_media
      (post_id,storage_path,mime_type,size_bytes,sort_order,width,height,thumb_path,thumb_width,thumb_height)
    select target,n.value->>'storage_path',coalesce(old.value->>'mime_type',n.value->>'mime_type'),
      coalesce((old.value->>'size_bytes')::bigint,(n.value->>'size_bytes')::bigint),
      (n.ord-1)::integer,(old.value->>'width')::integer,(old.value->>'height')::integer,
      old.value->>'thumb_path',(old.value->>'thumb_width')::integer,(old.value->>'thumb_height')::integer
    from jsonb_array_elements(p_media) with ordinality n(value,ord)
    left join jsonb_array_elements(previous) old(value) on old.value->>'storage_path'=n.value->>'storage_path';
  end if;
  return jsonb_build_object('id',target,'removed',removed);
end;
$$;
revoke all on function public.community_save_post(uuid,uuid,text,text,text,jsonb) from public, anon;
grant execute on function public.community_save_post(uuid,uuid,text,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
