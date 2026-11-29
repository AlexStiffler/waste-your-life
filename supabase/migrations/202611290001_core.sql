begin;

create schema wyl_private;
revoke all on schema wyl_private from public, anon, authenticated;

create table wyl_private.global_stats (
  id boolean primary key default true check (id),
  total_wasted_seconds bigint not null default 0 check (total_wasted_seconds >= 0),
  total_certificates_issued bigint not null default 0 check (total_certificates_issued >= 0),
  tracking_enabled boolean not null default true
);
insert into wyl_private.global_stats default values;

create table wyl_private.visitor_sessions (
  browser_id uuid primary key,
  session_id uuid not null unique,
  token_hash bytea not null,
  last_seen timestamptz not null,
  last_sequence bigint not null default 0,
  validated_seconds bigint not null default 0,
  visible boolean not null
);
create index sessions_last_seen on wyl_private.visitor_sessions (last_seen);
create index visible_sessions_last_seen on wyl_private.visitor_sessions (last_seen) where visible;

create table wyl_private.saved_sessions (
  browser_id uuid not null references wyl_private.visitor_sessions (browser_id) on delete cascade,
  session_id uuid not null,
  last_seen timestamptz not null,
  last_sequence bigint not null,
  validated_seconds bigint not null,
  primary key (browser_id, session_id)
);
create index saved_sessions_last_seen on wyl_private.saved_sessions (last_seen);

create table wyl_private.registration_budget (
  minute timestamptz primary key,
  requests integer not null
);

create table wyl_private.certificates (
  certificate_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  request_id uuid not null,
  validated_duration_seconds bigint not null check (validated_duration_seconds > 0),
  issued_at timestamptz not null,
  unique (owner_id, request_id)
);
create index certificates_issued_at on wyl_private.certificates (issued_at);
create index certificates_owner_last on wyl_private.certificates (owner_id, issued_at desc);

alter table wyl_private.global_stats enable row level security;
alter table wyl_private.visitor_sessions enable row level security;
alter table wyl_private.saved_sessions enable row level security;
alter table wyl_private.registration_budget enable row level security;
alter table wyl_private.certificates enable row level security;
revoke all on all tables in schema wyl_private from public, anon, authenticated;

create function wyl_private.snapshot(p_code text, p_sequence bigint default null)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', p_code,
    'sequence', p_sequence,
    'total', g.total_wasted_seconds::text,
    'active', a.count,
    'interval', case when a.count >= 250 then 120 when a.count >= 80 then 90 else 60 end
  )
  from wyl_private.global_stats g
  cross join lateral (
    select count(*) from wyl_private.visitor_sessions
    where visible and last_seen > statement_timestamp() - interval '180 seconds'
  ) a
  where g.id;
$$;

create function public.wyl_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select wyl_private.snapshot(case when tracking_enabled then 'ok' else 'paused' end)
  from wyl_private.global_stats where id;
$$;

create function public.wyl_start(p_browser uuid, p_token text, p_session uuid, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  existing wyl_private.visitor_sessions%rowtype;
  saved wyl_private.saved_sessions%rowtype;
  stamp timestamptz;
  digest bytea;
  budget integer;
  known_browser boolean;
begin
  if p_browser is null or p_session is null or p_active is null or
     p_token is null or length(p_token) <> 64 or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('code', 'invalid');
  end if;
  if not (select tracking_enabled from wyl_private.global_stats where id) then
    return wyl_private.snapshot('paused');
  end if;
  digest := sha256(decode(p_token, 'hex'));
  perform pg_advisory_xact_lock(18041, hashtext(p_browser::text));
  select * into existing from wyl_private.visitor_sessions where browser_id = p_browser for update;
  known_browser := found;
  stamp := clock_timestamp();
  if known_browser then
    if existing.token_hash <> digest then
      return jsonb_build_object('code', 'invalid');
    end if;
    if existing.session_id = p_session and existing.last_seen > stamp - interval '24 hours' then
      return wyl_private.snapshot('ok', existing.last_sequence);
    end if;
    if existing.visible and existing.last_seen > stamp - interval '180 seconds'
       or existing.last_seen > stamp - interval '1 second' then
      return jsonb_build_object('code', 'conflict');
    end if;
  end if;
  insert into wyl_private.registration_budget as b (minute, requests)
  values (date_trunc('minute', stamp), 1)
  on conflict (minute) do update set requests = b.requests + 1 where b.requests < 450
  returning requests into budget;
  if budget is null then return jsonb_build_object('code', 'rate_limited'); end if;

  -- Retain bounded prior-tab totals for a handoff, including while a tab is at Google.
  if known_browser and existing.last_seen > stamp - interval '24 hours' then
    delete from wyl_private.saved_sessions
    where browser_id = p_browser and session_id = p_session
    returning * into saved;
    if saved.last_seen <= stamp - interval '24 hours' then saved := null; end if;
    if existing.validated_seconds > 0 then
      insert into wyl_private.saved_sessions
      values (p_browser, existing.session_id, existing.last_seen, existing.last_sequence, existing.validated_seconds);
      delete from wyl_private.saved_sessions
      where browser_id = p_browser and session_id in (
        select session_id from wyl_private.saved_sessions
        where browser_id = p_browser order by last_seen desc, session_id offset 6
      );
    end if;
  end if;

  insert into wyl_private.visitor_sessions as s (browser_id, session_id, token_hash, last_seen, visible)
  values (p_browser, p_session, digest, stamp, p_active)
  on conflict (browser_id) do update set
    session_id = excluded.session_id, last_seen = excluded.last_seen, visible = excluded.visible,
    last_sequence = coalesce(saved.last_sequence, 0),
    validated_seconds = coalesce(saved.validated_seconds, 0);
  return wyl_private.snapshot('ok', coalesce(saved.last_sequence, 0));
exception when unique_violation then
  return jsonb_build_object('code', 'conflict');
end;
$$;

create function public.wyl_heartbeat(
  p_browser uuid, p_token text, p_session uuid, p_sequence bigint, p_seconds integer, p_active boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  existing wyl_private.visitor_sessions%rowtype;
  stamp timestamptz;
  gap numeric;
  accepted integer;
begin
  if p_browser is null or p_session is null or p_token is null or length(p_token) <> 64
     or p_token !~ '^[0-9a-f]{64}$' or p_sequence is null or p_sequence < 1
     or p_seconds is null or p_seconds < 0 or p_seconds > 135 or p_active is null then
    return jsonb_build_object('code', 'invalid');
  end if;
  if not (select tracking_enabled from wyl_private.global_stats where id) then
    return wyl_private.snapshot('paused');
  end if;
  select * into existing from wyl_private.visitor_sessions where browser_id = p_browser for update;
  stamp := clock_timestamp();
  if not found or existing.session_id <> p_session or existing.last_seen <= stamp - interval '24 hours' then
    return jsonb_build_object('code', 'expired');
  end if;
  if existing.token_hash <> sha256(decode(p_token, 'hex')) then
    return jsonb_build_object('code', 'invalid');
  end if;

  gap := extract(epoch from (stamp - existing.last_seen));
  if gap < 1 then return jsonb_build_object('code', 'rate_limited'); end if;
  if p_sequence = existing.last_sequence then
    return wyl_private.snapshot('duplicate', existing.last_sequence);
  end if;
  if p_sequence <> existing.last_sequence + 1 then return jsonb_build_object('code', 'sequence'); end if;
  if p_seconds > floor(gap) + 2 then return jsonb_build_object('code', 'invalid'); end if;

  accepted := case when existing.visible then least(p_seconds, floor(gap)::integer, 135) else 0 end;
  update wyl_private.visitor_sessions set
    last_seen = stamp, last_sequence = p_sequence, visible = p_active,
    validated_seconds = validated_seconds + accepted
  where browser_id = p_browser;
  if accepted > 0 then
    update wyl_private.global_stats set total_wasted_seconds = total_wasted_seconds + accepted where id;
  end if;
  return wyl_private.snapshot('ok', p_sequence);
end;
$$;

create function wyl_private.certificate_result(c wyl_private.certificates)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('code', 'ok', 'id', c.certificate_id,
    'seconds', c.validated_duration_seconds, 'issuedAt', c.issued_at);
$$;

create function public.wyl_issue(p_browser uuid, p_token text, p_session uuid, p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  existing wyl_private.visitor_sessions%rowtype;
  receipt wyl_private.certificates%rowtype;
begin
  if who is null or coalesce(auth.jwt()->'app_metadata'->>'provider', '') <> 'google' then
    return jsonb_build_object('code', 'unauthenticated');
  end if;
  if p_browser is null or p_token is null or length(p_token) <> 64 or p_token !~ '^[0-9a-f]{64}$'
     or p_session is null or p_request is null then
    return jsonb_build_object('code', 'invalid');
  end if;
  if not (select tracking_enabled from wyl_private.global_stats where id) then
    return jsonb_build_object('code', 'paused');
  end if;
  perform pg_advisory_xact_lock(18042, hashtext(who::text));
  select * into receipt from wyl_private.certificates where owner_id = who and request_id = p_request;
  if found then
    if receipt.session_id <> p_session then return jsonb_build_object('code', 'invalid'); end if;
    return wyl_private.certificate_result(receipt);
  end if;
  if exists (select 1 from wyl_private.certificates where owner_id = who and issued_at > now() - interval '1 minute') then
    return jsonb_build_object('code', 'rate_limited');
  end if;
  select * into existing from wyl_private.visitor_sessions where browser_id = p_browser for share;
  if not found or existing.session_id <> p_session or existing.last_seen <= now() - interval '24 hours'
     or existing.token_hash <> sha256(decode(p_token, 'hex')) then
    return jsonb_build_object('code', 'invalid');
  end if;
  if existing.validated_seconds < 1 then return jsonb_build_object('code', 'too_soon'); end if;

  insert into wyl_private.certificates (owner_id, session_id, request_id, validated_duration_seconds, issued_at)
  values (who, p_session, p_request, existing.validated_seconds, clock_timestamp())
  returning * into receipt;
  update wyl_private.global_stats set total_certificates_issued = total_certificates_issued + 1 where id;
  return wyl_private.certificate_result(receipt);
end;
$$;

create function wyl_private.purge()
returns void language plpgsql set search_path = '' as $$
begin
  delete from wyl_private.visitor_sessions where last_seen <= now() - interval '24 hours';
  delete from wyl_private.saved_sessions where last_seen <= now() - interval '24 hours';
  delete from wyl_private.certificates where issued_at <= now() - interval '30 days';
  delete from wyl_private.registration_budget where minute <= now() - interval '1 hour';
  delete from auth.users where id in (
    select u.id from auth.users u
    where u.raw_app_meta_data->>'provider' = 'google'
      and coalesce(u.last_sign_in_at, u.created_at) <= now() - interval '180 days'
      and not exists (select 1 from wyl_private.certificates c where c.owner_id = u.id)
    order by coalesce(u.last_sign_in_at, u.created_at)
    limit 250
    for update of u skip locked
  );
end;
$$;

revoke execute on all functions in schema wyl_private from public, anon, authenticated;
revoke execute on function public.wyl_stats(),
  public.wyl_start(uuid, text, uuid, boolean),
  public.wyl_heartbeat(uuid, text, uuid, bigint, integer, boolean),
  public.wyl_issue(uuid, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.wyl_stats(),
  public.wyl_start(uuid, text, uuid, boolean),
  public.wyl_heartbeat(uuid, text, uuid, bigint, integer, boolean) to anon, authenticated;
grant execute on function public.wyl_issue(uuid, text, uuid, uuid) to authenticated;

commit;
