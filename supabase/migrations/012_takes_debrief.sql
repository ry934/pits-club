-- 012 : Takes plus malins (apprentissage des surnoms) et débrief Slack fiable.
--  * learn_alias : quand un pilote précise qui est « Cyp » ou « Bapt » dans un Take, le surnom est retenu ;
--  * bot_tick : un débrief resté en attente plus d'1 min 30 est relancé une fois (la fonction Vercel ignore
--    les entrées déjà envoyées, donc jamais de doublon sur Slack).

create or replace function learn_alias(p_player text, p_alias text)
returns void language plpgsql security definer set search_path = public as $$
declare a text := btrim(coalesce(p_alias, ''));
begin
  if current_player_id() is null then raise exception 'Réservé aux pilotes'; end if;
  if length(a) < 2 or length(a) > 30 then return; end if;
  -- Un surnom déjà porté par un autre pilote n'est pas réattribué.
  if exists (select 1 from players where name <> p_player
             and (lower(name) = lower(a) or lower(coalesce(display_name, '')) = lower(a)
                  or exists (select 1 from unnest(aliases) x where lower(x) = lower(a)))) then return; end if;
  update players set aliases = array_append(aliases, a)
   where name = p_player and not hidden
     and lower(name) <> lower(a)
     and not exists (select 1 from unnest(aliases) x where lower(x) = lower(a));
end $$;
revoke all on function learn_alias(text, text) from public, anon;
grant execute on function learn_alias(text, text) to authenticated;

-- Laisse à la fonction Vercel le temps de finir (IA bornée à 20 s + envoi Slack) sans couper la connexion.
create or replace function bot_call(p_log bigint)
returns void language plpgsql security definer set search_path = public as $$
declare secret text; url text;
begin
  select value into secret from app_secrets where key = 'bot';
  select value #>> '{}' into url from settings where key = 'bot_url';
  if secret is null or url is null then
    update bot_log set status = 'failed', error = 'Configuration incomplète (secret ou URL)' where id = p_log;
    return;
  end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('log_id', p_log),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-bot-secret', secret),
    timeout_milliseconds := 60000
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
begin
  perform pg_advisory_xact_lock(424242);          -- clic « Clôturer » et tick de la minute : jamais deux débriefs
  update bot_state set last_tick = now() where id = 1;
  -- Filet : une session jamais clôturée ne garde pas ses Takes cachés le lendemain.
  update takes set revealed = true, updated_at = now() where day < today and not revealed;

  -- Filet : un message resté « en attente » plus d'1 min 30 (fonction Vercel coupée, IA bloquée) est relancé une fois.
  for lid in select id from bot_log
     where status = 'pending' and error is null and kind in ('debrief', 'extra', 'reminder')
       and created_at < now() - interval '90 seconds' and created_at > now() - interval '30 minutes'
  loop
    update bot_log set error = 'relance automatique' where id = lid;
    perform bot_call(lid);
  end loop;

  select jsonb_object_agg(key, value) into s from settings;
  if not coalesce(s->'bot_days', '[1,2,3,4,5]'::jsonb) @> to_jsonb(extract(isodow from loc)::int) then return; end if;
  paused := coalesce((s->>'bot_paused')::boolean, false);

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

