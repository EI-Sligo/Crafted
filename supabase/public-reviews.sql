-- Reviews are public reputation (shown on profiles), not private tool data.
-- Owner-read-only RLS meant a submitted review was invisible on the public
-- profile and to anyone but the owner. Allow public select; writes still
-- only happen through submit_tool_review() (security definer, token-checked).
alter table public.tool_reviews enable row level security;
drop policy if exists tool_reviews_public_read on public.tool_reviews;
create policy tool_reviews_public_read on public.tool_reviews for select
  to anon, authenticated using (true);
grant select on public.tool_reviews to anon, authenticated;
