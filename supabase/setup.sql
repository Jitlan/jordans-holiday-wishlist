-- Gift claims for the holiday wish list.
-- Paste this whole file into Supabase: SQL Editor -> New query -> Run.
-- Safe to run again.
--
-- The table holds only an opaque item id per claimed gift and a random token
-- from the browser that claimed it. Item names never reach the database.
-- Visitors can't read or write the table directly; they can only call the
-- three functions below.

create table if not exists public.wishlist_claims (
  item_id    text primary key check (char_length(item_id) between 1 and 64),
  token      text not null check (char_length(token) between 16 and 128),
  claimed_at timestamptz not null default now()
);

alter table public.wishlist_claims enable row level security;
revoke all on public.wishlist_claims from anon, authenticated;

-- Which gifts are claimed, and which of those this browser claimed.
create or replace function public.list_gift_claims(p_token text default '')
returns table (item_id text, mine boolean)
language sql
stable
security definer
set search_path = public
as $$
  select c.item_id, (c.token = coalesce(p_token, '')) as mine
  from public.wishlist_claims c;
$$;

-- Claim a gift. Returns false if someone else already has it.
create or replace function public.claim_gift(p_item text, p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_item is null or p_token is null
     or char_length(p_item) not between 1 and 64
     or char_length(p_token) not between 16 and 128 then
    return false;
  end if;
  if (select count(*) from public.wishlist_claims) >= 500 then
    return false;
  end if;
  insert into public.wishlist_claims (item_id, token)
  values (p_item, p_token)
  on conflict (item_id) do nothing;
  return found;
end;
$$;

-- Release a claim. Only the browser that made it can undo it.
create or replace function public.unclaim_gift(p_item text, p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.wishlist_claims
  where item_id = p_item and token = p_token;
  return found;
end;
$$;

revoke all on function public.list_gift_claims(text) from public;
revoke all on function public.claim_gift(text, text) from public;
revoke all on function public.unclaim_gift(text, text) from public;
grant execute on function public.list_gift_claims(text) to anon, authenticated;
grant execute on function public.claim_gift(text, text) to anon, authenticated;
grant execute on function public.unclaim_gift(text, text) to anon, authenticated;
