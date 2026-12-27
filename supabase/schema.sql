-- Orbit Tap — global leaderboard schema for Supabase (Postgres).
--
-- Apply once in Supabase Dashboard → SQL Editor (paste this file → Run).
-- The script is idempotent: running it again updates the functions/policies safely.
--
-- Model: one row per device holding that device's best run. Clients can only
-- read rows and call submit_score(); direct inserts/updates/deletes are denied
-- by grants + RLS. submit_score() validates the score against the scoring
-- curves in src/difficulty.ts so implausible edits are rejected server-side.

create table if not exists public.leaderboard (
  device_id uuid primary key,
  name text not null,
  score bigint not null,
  time_s double precision not null,
  stars integer not null,
  level integer not null,
  platform text not null,
  achieved_at timestamptz not null default now(),
  constraint leaderboard_name_len check (char_length(name) between 2 and 12),
  constraint leaderboard_score_range check (score >= 0),
  constraint leaderboard_time_range check (time_s >= 0 and time_s <= 86400),
  constraint leaderboard_stars_range check (stars >= 0 and stars <= 100000),
  constraint leaderboard_level_range check (level between 1 and 11),
  constraint leaderboard_platform_valid check (platform in ('web', 'android'))
);

create index if not exists leaderboard_rank_idx
  on public.leaderboard (score desc, time_s desc, achieved_at asc);
create index if not exists leaderboard_achieved_idx
  on public.leaderboard (achieved_at desc);

alter table public.leaderboard enable row level security;

revoke all on table public.leaderboard from public, anon, authenticated;
grant select on table public.leaderboard to anon, authenticated;

drop policy if exists "Leaderboard is readable by everyone" on public.leaderboard;
create policy "Leaderboard is readable by everyone"
  on public.leaderboard
  for select
  to anon, authenticated
  using (true);

-- Exact survival points integral: 10 * ∫ multiplier(t) dt, matching
-- survivalRateAt()/multiplierAt() in src/difficulty.ts (tier every 15 s, capped at 10).
create or replace function public.expected_survival_points(p_time double precision)
returns double precision
language sql
immutable
set search_path = public
as $$
  select 10 * (
    15 * m * (1 + (m - 1) / 8.0)
    + (t - 15 * m) * (1 + 0.25 * m)
  )
  from (
    select t, least(10, floor(t / 15)::int) as m
    from (
      select greatest(0, least(coalesce(p_time, 0), 86400))::double precision as t
    ) x
  ) y;
$$;

-- Maximum number of stars that can spawn by time t: first at 2.4 s, then at
-- least every 1.4 s (STAR spawn logic in src/game.ts + starIntervalAt in difficulty.ts).
create or replace function public.max_stars_for_time(p_time double precision)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when coalesce(p_time, 0) < 2.4 then 0
    else 1 + floor((least(p_time, 86400) - 2.4) / 1.4)::int
  end;
$$;

create or replace function public.normalize_name(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
$$;

-- Sanitize + validate a player name. Returns NULL when valid, otherwise an
-- error code ('invalid_name' | 'name_blocked'). Mirrored in src/scoreValidation.ts.
create or replace function public.check_name(p_name text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_name text := public.normalize_name(p_name);
begin
  if char_length(v_name) < 2 or char_length(v_name) > 12 then
    return 'invalid_name';
  end if;
  if v_name !~ '^[[:alnum:] _.-]+$' then
    return 'invalid_name';
  end if;
  if v_name ~* '(anjing|bangsat|bajingan|kontol|memek|ngentot|ngewe|peler|jembut|coli|titit|puki|babi|fuck|shit|bitch|cunt|dick|pussy|asshole|slut|whore|nigger|faggot)' then
    return 'name_blocked';
  end if;
  return null;
end;
$$;

-- Submit a run. Keeps only the best run per device and returns the stored
-- entry plus its current rank.
create or replace function public.submit_score(
  p_device uuid,
  p_name text,
  p_score bigint,
  p_time double precision,
  p_stars integer,
  p_platform text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name_error text;
  v_name text := public.normalize_name(p_name);
  v_platform text := lower(coalesce(p_platform, 'web'));
  v_expected double precision;
  v_min double precision;
  v_max double precision;
  v_max_stars integer;
  v_level integer;
  v_prev public.leaderboard%rowtype;
  v_row public.leaderboard%rowtype;
  v_updated boolean := false;
  v_rank bigint;
begin
  if p_device is null then
    raise exception 'invalid_device' using errcode = '22023';
  end if;

  v_name_error := public.check_name(p_name);
  if v_name_error is not null then
    raise exception '%', v_name_error using errcode = '22023';
  end if;

  if p_score is null or p_score < 0 or p_score > 50000000 then
    raise exception 'invalid_score' using errcode = '22023';
  end if;
  if p_time is null or p_time < 0 or p_time > 86400 then
    raise exception 'invalid_time' using errcode = '22023';
  end if;
  if p_stars is null or p_stars < 0 or p_stars > 100000 then
    raise exception 'invalid_stars' using errcode = '22023';
  end if;
  if v_platform not in ('web', 'android') then
    raise exception 'invalid_platform' using errcode = '22023';
  end if;

  v_expected := public.expected_survival_points(p_time);
  v_max_stars := public.max_stars_for_time(p_time);
  if p_stars > v_max_stars + 1 then
    raise exception 'invalid_stars' using errcode = '22023';
  end if;

  -- Survival points are deterministic for a given time; each star is worth
  -- 20..70 points depending on the tier when it was collected. The ±2 slack
  -- absorbs floating point rounding.
  v_min := floor(v_expected) + 20.0 * p_stars - 2;
  v_max := ceil(v_expected) + 70.0 * p_stars + 2;
  if p_score < v_min or p_score > v_max then
    raise exception 'score_out_of_range' using errcode = '22023';
  end if;

  v_level := least(11, floor(p_time / 15)::int + 1);

  select * into v_prev from public.leaderboard where device_id = p_device;
  if found and v_prev.score >= p_score then
    v_row := v_prev;
    v_updated := false;
  else
    insert into public.leaderboard as l
      (device_id, name, score, time_s, stars, level, platform, achieved_at)
    values
      (p_device, v_name, p_score, p_time, p_stars, v_level, v_platform, now())
    on conflict (device_id) do update
      set name = excluded.name,
          score = excluded.score,
          time_s = excluded.time_s,
          stars = excluded.stars,
          level = excluded.level,
          platform = excluded.platform,
          achieved_at = excluded.achieved_at
      where excluded.score > l.score
    returning * into v_row;

    if v_row.device_id is not null then
      v_updated := true;
    else
      select * into v_row from public.leaderboard where device_id = p_device;
    end if;
  end if;

  select count(*) + 1 into v_rank
  from public.leaderboard
  where score > v_row.score
     or (score = v_row.score and time_s > v_row.time_s)
     or (score = v_row.score and time_s = v_row.time_s and achieved_at < v_row.achieved_at);

  return jsonb_build_object(
    'updated', v_updated,
    'rank', v_rank,
    'entry', jsonb_build_object(
      'device_id', v_row.device_id,
      'name', v_row.name,
      'score', v_row.score,
      'time_s', v_row.time_s,
      'stars', v_row.stars,
      'level', v_row.level,
      'platform', v_row.platform,
      'achieved_at', v_row.achieved_at
    )
  );
end;
$$;

-- Leaderboard page: top entries plus the caller's own rank (even if outside top N).
-- p_days = NULL → all-time; p_days = 7 → runs achieved in the last 7 days.
create or replace function public.get_leaderboard(
  p_limit integer default 50,
  p_days integer default null,
  p_device uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with filtered as (
    select
      device_id, name, score, time_s, stars, level, platform, achieved_at,
      rank() over (order by score desc, time_s desc, achieved_at asc) as rank
    from public.leaderboard
    where p_days is null
       or achieved_at >= now() - make_interval(days => greatest(1, least(p_days, 3650)))
  ),
  top as (
    select * from filtered
    order by rank asc
    limit greatest(1, least(coalesce(p_limit, 50), 100))
  )
  select jsonb_build_object(
    'entries', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'rank', t.rank,
          'name', t.name,
          'score', t.score,
          'time_s', t.time_s,
          'stars', t.stars,
          'level', t.level,
          'platform', t.platform,
          'achieved_at', t.achieved_at,
          'is_me', (p_device is not null and t.device_id = p_device)
        )
        order by t.rank
      )
      from top t
    ), '[]'::jsonb),
    'total', (select count(*) from filtered),
    -- Device ids are never exposed: only the caller learns their own rank.
    'me', (
      select jsonb_build_object(
        'rank', f.rank,
        'name', f.name,
        'score', f.score,
        'time_s', f.time_s,
        'stars', f.stars,
        'level', f.level,
        'platform', f.platform,
        'achieved_at', f.achieved_at
      )
      from filtered f
      where p_device is not null and f.device_id = p_device
      limit 1
    )
  );
$$;

revoke all on function public.expected_survival_points(double precision) from public;
revoke all on function public.max_stars_for_time(double precision) from public;
revoke all on function public.normalize_name(text) from public;
revoke all on function public.check_name(text) from public;
revoke all on function public.submit_score(uuid, text, bigint, double precision, integer, text) from public;
revoke all on function public.get_leaderboard(integer, integer, uuid) from public;
grant execute on function public.submit_score(uuid, text, bigint, double precision, integer, text) to anon, authenticated;
grant execute on function public.get_leaderboard(integer, integer, uuid) to anon, authenticated;
grant execute on function public.expected_survival_points(double precision) to anon, authenticated;
grant execute on function public.max_stars_for_time(double precision) to anon, authenticated;
