-- 014 : débrief du mois (dernier jour ouvré, 17 h) et Takes du mois dans les données du bot.

alter table bot_log drop constraint if exists bot_log_kind_check;
alter table bot_log add constraint bot_log_kind_check check (kind in ('debrief', 'extra', 'reminder', 'test', 'monthly'));
insert into settings (key, value) values ('monthly_enabled', 'true') on conflict (key) do nothing;

create or replace function bot_payload(secret text, p_log bigint default null, p_day date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare lg bot_log; d date;
begin
  if secret is distinct from (select value from app_secrets where key = 'bot') then raise exception 'secret invalide'; end if;
  if p_log is not null then select * into lg from bot_log where id = p_log; end if;
  d := coalesce(lg.day, p_day, (now() at time zone 'Europe/Paris')::date);
  return jsonb_build_object(
    'log', to_jsonb(lg),
    'day', d,
    'settings', (select jsonb_object_agg(key, value) from settings),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'display_name', display_name, 'color', color, 'active', active)), '[]') from players),
    'races', (select coalesce(jsonb_agg(jsonb_build_array(to_char(ts, 'YYYY-MM-DD"T"HH24:MI:SS'), p1, p2, p3, p4, source) order by ts), '[]') from races),
    'closures', (select coalesce(jsonb_agg(day), '[]') from session_closures),
    'takes', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'author', p.name, 'text', t.raw_text, 'rule', t.rule, 'label', t.rule_label,
                'probability', t.probability, 'points', t.points_if_won, 'status', t.status, 'revealed', t.revealed)), '[]')
              from takes t join players p on p.id = t.author_id where t.day = d),
    'recent_meta', (select coalesce(jsonb_agg(meta), '[]') from (select meta from bot_log where meta is not null order by id desc limit 40) m),
    -- Derniers récits envoyés et derniers horoscopes : l'IA les reçoit pour ne pas se répéter.
    'recent_stories', (select coalesce(jsonb_agg(x.story), '[]') from (
        select split_part(body, E'\n\n*Classement', 1) story from bot_log
         where kind in ('debrief', 'monthly') and status = 'sent' and body is not null and meta->>'pen' = 'ai' and day < d
         order by id desc limit 8) x),
    'recent_horoscopes', (select coalesce(jsonb_agg(h.body), '[]') from (
        select body from horoscopes where day < d and day >= d - 10 order by day desc limit 40) h),
    -- Takes du mois (débrief mensuel)
    'month_takes', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'day', t.day, 'author', p.name, 'text', t.raw_text, 'rule', t.rule, 'label', t.rule_label,
                'probability', t.probability, 'points', t.points_if_won, 'status', t.status, 'revealed', t.revealed)), '[]')
              from takes t join players p on p.id = t.author_id
             where date_trunc('month', t.day) = date_trunc('month', d) and t.day <= d)
  );
end $$;

create or replace function bot_tick()
returns void language plpgsql security definer set search_path = public as $$
declare
  loc timestamp := now() at time zone 'Europe/Paris';
  today date := (now() at time zone 'Europe/Paris')::date;
  s jsonb;
  paused boolean;
  last_race timestamp;
  lid bigint;
  rtime time;
  mlast date;
begin
  perform pg_advisory_xact_lock(424242);          -- clic « Clôturer » et tick de la minute : jamais deux débriefs
  update bot_state set last_tick = now() where id = 1;
  -- Filet : une session jamais clôturée ne garde pas ses Takes cachés le lendemain.
  update takes set revealed = true, updated_at = now() where day < today and not revealed;

  -- Filet : un message resté « en attente » plus d'1 min 30 (fonction Vercel coupée, IA bloquée) est relancé une fois.
  for lid in select id from bot_log
     where status = 'pending' and error is null and kind in ('debrief', 'extra', 'reminder', 'monthly')
       and created_at < now() - interval '90 seconds' and created_at > now() - interval '30 minutes'
  loop
    update bot_log set error = 'relance automatique' where id = lid;
    perform bot_call(lid);
  end loop;

  select jsonb_object_agg(key, value) into s from settings;
  paused := coalesce((s->>'bot_paused')::boolean, false);

  -- Débrief du mois : dernier jour ouvré du mois, entre 17 h et 17 h 45 (indépendant des jours de session)
  mlast := (date_trunc('month', today) + interval '1 month - 1 day')::date;
  while extract(isodow from mlast) in (6, 7) loop mlast := mlast - 1; end loop;
  if coalesce((s->>'monthly_enabled')::boolean, true) and today = mlast
     and loc::time >= '17:00' and loc::time < '17:45'
     and exists (select 1 from races where date_trunc('month', ts) = date_trunc('month', today::timestamp))
     and not exists (select 1 from bot_log where kind = 'monthly' and not manual and date_trunc('month', day) = date_trunc('month', today::timestamp)) then
    insert into bot_log (kind, day, status) values ('monthly', today, case when paused then 'skipped' else 'pending' end)
      returning id into lid;
    if not paused then perform bot_call(lid); end if;
  end if;

  if not coalesce(s->'bot_days', '[1,2,3,4,5]'::jsonb) @> to_jsonb(extract(isodow from loc)::int) then return; end if;

  -- Rappel des Takes (une fois, dans les 45 min qui suivent l'heure réglée, avant la clôture des Takes)
  rtime := coalesce(s->>'reminder_time', '12:00')::time;
  if coalesce((s->>'reminder_enabled')::boolean, true) and coalesce((s->>'takes_enabled')::boolean, true)
     and loc::time >= rtime and loc::time < rtime + interval '45 minutes'
     and loc::time < coalesce(s->>'takes_deadline', '13:00')::time
     and not exists (select 1 from bot_log where day = today and kind = 'reminder' and not manual) then
    insert into bot_log (kind, day, status) values ('reminder', today, case when paused then 'skipped' else 'pending' end)
      returning id into lid;
    if not paused then perform bot_call(lid); end if;
  end if;

  -- Débrief : seulement quand la session du jour est clôturée
  if not exists (select 1 from session_closures where day = today) then return; end if;
  select max(ts) into last_race from races where ts::date = today;
  if last_race is null then return; end if;

  update takes set revealed = true, updated_at = now() where day = today and not revealed;

  if not coalesce((s->>'debrief_enabled')::boolean, true) then return; end if;
  if not exists (select 1 from bot_log where day = today and kind = 'debrief' and not manual) then
    insert into bot_log (kind, day, upto_ts, status) values ('debrief', today, last_race, case when paused then 'skipped' else 'pending' end)
      returning id into lid;
  elsif not exists (select 1 from bot_log where day = today and kind in ('debrief', 'extra') and upto_ts >= last_race)
        and (select count(*) from bot_log where day = today and kind = 'extra') < 3 then
    -- des courses ont été jouées après le premier débrief : « prolongations »
    insert into bot_log (kind, day, upto_ts, status) values ('extra', today, last_race, case when paused then 'skipped' else 'pending' end)
      returning id into lid;
  else
    return;
  end if;
  if not paused then perform bot_call(lid); end if;
end $$;

