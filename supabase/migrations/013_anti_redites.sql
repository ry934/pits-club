-- 013 : anti-redites. Le bot reçoit ses derniers récits et horoscopes pour ne pas réutiliser les mêmes images,
-- et la mémoire des phrases de bibliothèque déjà utilisées passe de 20 à 40 messages.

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
         where kind = 'debrief' and status = 'sent' and body is not null and meta->>'pen' = 'ai' and day < d
         order by id desc limit 8) x),
    'recent_horoscopes', (select coalesce(jsonb_agg(h.body), '[]') from (
        select body from horoscopes where day < d and day >= d - 10 order by day desc limit 40) h)
  );
end $$;

