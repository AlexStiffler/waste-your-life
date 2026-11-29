begin;

create table wyl_private.leaderboard (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  alias text not null check (char_length(alias) between 2 and 40),
  duration_seconds bigint not null check (duration_seconds > 0),
  achieved_at timestamptz not null
);

create index leaderboard_order
on wyl_private.leaderboard (duration_seconds desc, achieved_at, owner_id);
alter table wyl_private.leaderboard enable row level security;
revoke all on wyl_private.leaderboard from public, anon, authenticated;

create function public.wyl_ranking()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', alias, 'seconds', duration_seconds)
    order by duration_seconds desc, achieved_at, owner_id), '[]'::jsonb)
  from (
    select alias, duration_seconds, achieved_at, owner_id
    from wyl_private.leaderboard
    where achieved_at >= now() - interval '90 days'
    order by duration_seconds desc, achieved_at, owner_id
    limit 10
  ) as leaders;
$$;

create function public.wyl_rank_publish(p_certificate uuid, p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  display_name text := btrim(p_name);
  receipt wyl_private.certificates%rowtype;
begin
  if who is null or coalesce(auth.jwt()->'app_metadata'->>'provider', '') <> 'google' then
    return jsonb_build_object('code', 'unauthenticated');
  end if;

  if display_name is null or char_length(display_name) not between 2 and 40
     or display_name ~ '[[:cntrl:]@]'
     or display_name ~ U&'[\202A-\202E\2066-\2069]' then
    return jsonb_build_object('code', 'invalid_name');
  end if;

  select * into receipt from wyl_private.certificates
  where certificate_id = p_certificate and owner_id = who
    and issued_at >= now() - interval '30 days';
  if not found then return jsonb_build_object('code', 'invalid_certificate'); end if;

  insert into wyl_private.leaderboard as existing (owner_id, alias, duration_seconds, achieved_at)
  values (who, display_name, receipt.validated_duration_seconds, receipt.issued_at)
  on conflict (owner_id) do update set
    alias = excluded.alias,
    duration_seconds = case
      when existing.achieved_at < now() - interval '90 days' then excluded.duration_seconds
      else greatest(existing.duration_seconds, excluded.duration_seconds) end,
    achieved_at = case
      when existing.achieved_at < now() - interval '90 days'
        or excluded.duration_seconds > existing.duration_seconds then excluded.achieved_at
      else existing.achieved_at end
  where existing.alias <> excluded.alias
     or existing.achieved_at < now() - interval '90 days'
     or excluded.duration_seconds > existing.duration_seconds;

  return jsonb_build_object('code', 'ok');
end;
$$;

create function public.wyl_rank_remove()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
begin
  if who is null or coalesce(auth.jwt()->'app_metadata'->>'provider', '') <> 'google' then
    return jsonb_build_object('code', 'unauthenticated');
  end if;
  delete from wyl_private.leaderboard where owner_id = who;
  return jsonb_build_object('code', 'ok');
end;
$$;

revoke execute on function public.wyl_ranking(), public.wyl_rank_publish(uuid,text),
  public.wyl_rank_remove() from public, anon, authenticated;
grant execute on function public.wyl_ranking() to anon, authenticated;
grant execute on function public.wyl_rank_publish(uuid,text), public.wyl_rank_remove() to authenticated;

-- The existing hourly job resolves this function by name.
alter function wyl_private.purge() rename to purge_tracking;
create function wyl_private.purge()
returns void language plpgsql set search_path = '' as $$
begin
  perform wyl_private.purge_tracking();
  delete from wyl_private.leaderboard where achieved_at < now() - interval '90 days';
end;
$$;
revoke execute on function wyl_private.purge() from public, anon, authenticated;

commit;
