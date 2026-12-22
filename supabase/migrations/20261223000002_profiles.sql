-- Migration 0002: Profiles, private Discord mapping, sync trigger, and backfill

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  username text not null check (char_length(btrim(username)) between 1 and 80),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  role public.user_role not null default 'member',
  deactivated_at timestamptz,
  deactivated_reason text,
  anonymized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_anonymized_requires_deactivated
    check (anonymized_at is null or deactivated_at is not null)
);

-- Stable Discord ID separated from public profiles to limit cross-correlation.
create table private.discord_accounts (
  profile_id uuid primary key references public.profiles(id) on delete restrict,
  discord_user_id text not null unique,
  last_synced_at timestamptz not null default now()
);

create function private.sync_discord_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_discord_id text;
  v_avatar text;
  v_existing_anon timestamptz;
begin
  if new.provider <> 'discord' then
    return new;
  end if;

  select anonymized_at into v_existing_anon
  from public.profiles
  where id = new.user_id;

  -- Never re-populate PII on an explicitly anonymized account.
  if v_existing_anon is not null then
    return new;
  end if;

  v_username := left(
    coalesce(
      nullif(btrim(new.identity_data->>'full_name'), ''),
      nullif(btrim(new.identity_data->>'name'), ''),
      nullif(btrim(new.identity_data->>'user_name'), ''),
      'writer'
    ),
    80
  );

  v_avatar := case
    when (new.identity_data->>'avatar_url') ~ '^https://' then new.identity_data->>'avatar_url'
    else null
  end;

  v_discord_id := nullif(
    btrim(coalesce(new.provider_id, new.identity_data->>'provider_id', new.identity_data->>'sub')),
    ''
  );

  insert into public.profiles (id, username, avatar_url)
  values (new.user_id, v_username, v_avatar)
  on conflict (id) do update
    set username = case
          when excluded.username = 'writer' and public.profiles.username <> 'writer'
            then public.profiles.username
          else excluded.username
        end,
        avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
        updated_at = now();

  if v_discord_id is not null then
    insert into private.discord_accounts (profile_id, discord_user_id, last_synced_at)
    values (new.user_id, v_discord_id, now())
    on conflict (profile_id) do update
      set discord_user_id = excluded.discord_user_id,
          last_synced_at = now();
  end if;

  return new;
end;
$$;

-- Revocation lives in the SAME migration as function creation (fixes O7).
revoke all on function private.sync_discord_profile() from public, anon, authenticated;

create trigger sync_discord_profile
after insert or update on auth.identities
for each row execute function private.sync_discord_profile();

-- Idempotent backfill for any pre-existing Discord-authenticated users (fixes M1 #5).
insert into public.profiles (id, username, avatar_url)
select
  i.user_id,
  left(coalesce(
    nullif(btrim(i.identity_data->>'full_name'), ''),
    nullif(btrim(i.identity_data->>'name'), ''),
    nullif(btrim(i.identity_data->>'user_name'), ''),
    'writer'
  ), 80),
  case when (i.identity_data->>'avatar_url') ~ '^https://' then i.identity_data->>'avatar_url' else null end
from auth.identities i
where i.provider = 'discord'
on conflict (id) do nothing;

insert into private.discord_accounts (profile_id, discord_user_id)
select
  i.user_id,
  nullif(btrim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub')), '')
from auth.identities i
join public.profiles p on p.id = i.user_id
where i.provider = 'discord'
  and nullif(btrim(coalesce(i.provider_id, i.identity_data->>'provider_id', i.identity_data->>'sub')), '') is not null
on conflict (profile_id) do nothing;
