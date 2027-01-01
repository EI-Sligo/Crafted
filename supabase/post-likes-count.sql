-- Keep posts.likes_count in sync with post_likes for every user.
-- (Client-side count updates only worked for the post owner under RLS,
-- so other people's likes vanished on reload.)
create unique index if not exists unique_post_like on public.post_likes(post_id, user_id);
create or replace function public.sync_post_likes_count()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.posts p
     set likes_count = (select count(*) from public.post_likes l where l.post_id = p.id)
   where p.id = coalesce(new.post_id, old.post_id);
  return coalesce(new, old);
end $$;
drop trigger if exists trg_sync_post_likes_count on public.post_likes;
create trigger trg_sync_post_likes_count
  after insert or delete on public.post_likes
  for each row execute function public.sync_post_likes_count();
update public.posts p
   set likes_count = (select count(*) from public.post_likes l where l.post_id = p.id);
notify pgrst, 'reload schema';
-- protect_paid_placement_flags() resets likes_count on user updates; allow
-- the nested update from the likes trigger (depth > 1) through.
create or replace function public.protect_paid_placement_flags()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') in ('service_role', '') then
    return new;
  end if;
  if tg_table_name = 'marketplace_items' then
    if tg_op = 'INSERT' then
      new.is_boosted := false; new.boost_expires_at := null; new.status := 'draft';
      if new.tier in ('boosted', 'premium', 'featured') then new.tier := 'standard'; end if;
    else
      new.is_boosted := old.is_boosted; new.boost_expires_at := old.boost_expires_at;
      new.tier := old.tier; new.status := old.status; new.seller_id := old.seller_id; new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'jobs' then
    if tg_op = 'INSERT' then
      new.is_featured := false; new.status := 'draft'; new.applications_count := 0;
    else
      new.is_featured := old.is_featured; new.status := old.status; new.tier := old.tier;
      new.applications_count := old.applications_count; new.employer_id := old.employer_id; new.created_at := old.created_at;
    end if;
  elsif tg_table_name = 'posts' then
    if tg_op = 'UPDATE' then
      new.user_id := old.user_id;
      if pg_trigger_depth() <= 1 then
        new.likes_count := old.likes_count;
      end if;
      new.views_count := old.views_count; new.comments_count := old.comments_count; new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;
update public.posts p set likes_count = (select count(*) from public.post_likes l where l.post_id = p.id);
notify pgrst, 'reload schema';
