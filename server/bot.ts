/**
 * Fonction serveur Vercel : le bot Slack de Pits Club et les appels à l'IA.
 *
 * Appels possibles (POST, JSON) :
 * - par la base (planificateur, chaque minute) : en-tête x-bot-secret + { log_id } → rédige et poste le message ;
 * - par un pilote connecté (Authorization: Bearer <jeton>) : { action: 'parse-take', text } → règle vérifiable ;
 *   { action: 'horoscope', force? } → horoscopes IA du jour (générés une fois, puis lus en base ; force réservé aux admins) ;
 * - par un admin connecté : { action: 'status' | 'preview' | 'send', kind?, day?, salt? }.
 *
 * Variables d'environnement (Vercel > Settings > Environment Variables) :
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY  (déjà présentes)
 *   BOT_SECRET          secret affiché par le script SQL 006
 *   SLACK_WEBHOOK_URL   adresse du webhook Slack du canal dédié
 *   GEMINI_API_KEY      (facultatif) Takes en texte libre et plume IA (clé Google AI Studio, commence par « AIza »)
 *   GEMINI_MODEL_PEN, GEMINI_MODEL_PARSE  (facultatif) pour changer de modèle sans toucher au code
 */
import {
  aiStoryPrompt, cleanStory, humorRegister, monthFactsFrom, storyAngle, composeMessage, factsFrom, firstJson, fixRatioDirection, horoscopePrompt, matchPlayer, newsPrompt, optionsFrom, parseHoroscopes,
  parseNews, Payload, takePrompt, validateRule,
} from '../src/lib/bot/server';
import { horoscopeFacts } from '../src/lib/daily';
import { aiMonthPrompt } from '../src/lib/bot/monthly';
import { cleanRaces } from '../src/lib/stats';
import type { RawRace } from '../src/lib/types';
import { ruleLabel, seedOf } from '../src/lib/takes';
import type { SlackMessage } from '../src/lib/bot/messages';

declare const process: { env: Record<string, string | undefined> };

const env = (k: string) => (process.env[k] ?? '').trim();
const SB_URL = () => env('VITE_SUPABASE_URL') || env('SUPABASE_URL');
const SB_KEY = () => env('VITE_SUPABASE_ANON_KEY') || env('SUPABASE_ANON_KEY');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function rpc<T>(fn: string, args: Record<string, unknown>, jwt?: string): Promise<T> {
  const r = await fetch(`${SB_URL()}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SB_KEY(), Authorization: `Bearer ${jwt ?? SB_KEY()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${fn} : ${r.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function currentUser(jwt: string): Promise<{ id: string } | null> {
  const r = await fetch(`${SB_URL()}/auth/v1/user`, { headers: { apikey: SB_KEY(), Authorization: `Bearer ${jwt}` } });
  return r.ok ? r.json() : null;
}

/**
 * Clé Gemini. Par tolérance, une clé Google (« AIza… ») collée par erreur dans ANTHROPIC_API_KEY est aussi acceptée.
 */
const aiKey = () => env('GEMINI_API_KEY') || env('GOOGLE_API_KEY') || (env('ANTHROPIC_API_KEY').startsWith('AIza') ? env('ANTHROPIC_API_KEY') : '');

/**
 * Appel Gemini borné dans le temps : chaque tentative a un délai maximum, et l'ensemble ne dépasse jamais `budgetMs`
 * (au-delà, l'appelant prend le relais : bibliothèque de phrases ou arbitrage manuel). Repli sur les modèles suivants
 * en cas de saturation, de délai dépassé ou de réponse tronquée.
 */
async function ai(models: string | string[], system: string, user: string, maxTokens: number, asJson = false, search = false,
  budgetMs = 25000, check?: (text: string) => boolean): Promise<string> {
  const list = (Array.isArray(models) ? models : [models]).filter((m, i, a) => m && a.indexOf(m) === i);
  const deadline = Date.now() + budgetMs;
  let last: unknown = new Error('IA : délai dépassé');
  for (const model of list) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left < 2500) throw last;
      try {
        const perTry = maxTokens > 800 ? 40000 : search ? 25000 : 15000;
        const text = await aiOnce(model, system, user, maxTokens, asJson, search, Math.min(left, perTry));
        if (check && !check(text)) throw new Error(`IA : réponse hors format (${model})`);
        return text;
      } catch (e) {
        last = e;
        if (!/IA : (429|500|503|délai|tronquée|hors format)/.test(String(e))) break; // erreur durable : modèle suivant
        if (/429|500|503/.test(String(e)) && attempt === 0) await new Promise((res) => setTimeout(res, 800));
        else break;
      }
    }
  }
  throw last;
}

async function aiOnce(model: string, system: string, user: string, maxTokens: number, asJson: boolean, search: boolean, timeoutMs: number, thinking = true): Promise<string> {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    // Recherche Google (grounding) : l'IA lit l'actualité du jour. Incompatible avec la sortie JSON forcée.
    ...(search ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: {
      // Marge large : sur les modèles qui « réfléchissent », le raisonnement consomme aussi ce budget.
      maxOutputTokens: Math.max(maxTokens * 6, 2048),
      // Réflexion au minimum : réponses plus rapides, et plus de texte coupé faute de budget.
      ...(thinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
      ...(asJson && !search ? { responseMimeType: 'application/json' } : {}),
    },
  };
  let r: Response;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': aiKey(), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new Error(`IA : délai dépassé (${model}, ${Math.round(timeoutMs / 1000)} s)`);
  }
  if (!r.ok) {
    const err = (await r.text()).replace(/\s+/g, ' ').slice(0, 200);
    // Modèle sans réglage de réflexion : on réessaie sans.
    if (r.status === 400 && thinking && /thinking/i.test(err)) return aiOnce(model, system, user, maxTokens, asJson, search, timeoutMs, false);
    throw new Error(`IA : ${r.status} (${model}) ${err}`);
  }
  const data = await r.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] };
  const c = data.candidates?.[0];
  const text = (c?.content?.parts ?? []).filter((x) => !x.thought && x.text).map((x) => x.text).join('').trim();
  if (!text) throw new Error(`IA : réponse vide (${c?.finishReason ?? 'aucun candidat'})`);
  if (c?.finishReason && c.finishReason !== 'STOP') throw new Error(`IA : réponse tronquée (${model}, ${c.finishReason})`);
  return text;
}

const MODEL_PEN = env('GEMINI_MODEL_PEN') || 'gemini-3.8-flash';
const MODEL_PARSE = env('GEMINI_MODEL_PARSE') || 'gemini-3.5-flash-lite';
/** Si un modèle est saturé, on bascule sur le suivant. */
const PEN_CHAIN = [MODEL_PEN, 'gemini-3.6-flash', MODEL_PARSE];
const PARSE_CHAIN = [MODEL_PARSE, 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];

async function postSlack(m: SlackMessage): Promise<void> {
  const url = env('SLACK_WEBHOOK_URL');
  if (!url) throw new Error('SLACK_WEBHOOK_URL manquant dans Vercel');
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: m.text, blocks: m.blocks }) });
  if (!r.ok) throw new Error(`Slack : ${r.status} ${(await r.text()).slice(0, 160)}`);
}

/** Récit IA si activé et disponible ; sinon story vide (la bibliothèque prend le relais) et la raison dans aiError. */
async function aiStory(p: Payload, kind: string, salt?: string): Promise<{ story?: string; aiError?: string }> {
  if ((kind !== 'debrief' && kind !== 'monthly') || p.settings.ai_pen !== true) return {};
  if (!aiKey()) return { aiError: 'clé absente' };
  if (kind === 'monthly') {
    const mf = monthFactsFrom(p);
    if (!mf) return { aiError: 'pas de données du mois' };
    try {
      const { system, user } = aiMonthPrompt(mf, optionsFrom(p, salt), p.recent_stories ?? [], humorRegister(mf.month, salt));
      const raw = await ai(PEN_CHAIN, system, user, 500, false, false, 25000, (t) => cleanStory(t) !== null);
      const story = cleanStory(raw);
      return story ? { story } : { aiError: `récit hors format (${raw.length} caractères)` };
    } catch (e) {
      return { aiError: String(e instanceof Error ? e.message : e).slice(0, 200) };
    }
  }
  const f = factsFrom(p);
  if (!f) return { aiError: 'pas de données de session' };
  try {
    const { system, user } = aiStoryPrompt(f, optionsFrom(p, salt), p.recent_stories ?? [],
      seedOf(`angle-on|${f.day}|${salt ?? ''}`) % 3 === 0 ? '' : storyAngle(f.day, salt), humorRegister(f.day, salt));
    // 20 s maximum pour la plume : au-delà, la bibliothèque prend le relais et le débrief part quand même.
    const raw = await ai(PEN_CHAIN, system, user, 400, false, false, 20000, (t) => cleanStory(t) !== null);
    const story = cleanStory(raw);
    return story ? { story } : { aiError: `récit hors format (${raw.length} caractères)` };
  } catch (e) {
    return { aiError: String(e instanceof Error ? e.message : e).slice(0, 200) };
  }
}

async function build(p: Payload, kind: string, salt?: string, revealedOnly = true) {
  const { story, aiError } = await aiStory(p, kind, salt);
  const m = composeMessage(kind, p, { salt, story, revealedOnly });
  if (aiError && !('error' in m)) m.meta = { ...m.meta, ai_error: aiError };
  return m;
}

/** Traite une entrée du journal : rédige, poste sur Slack, consigne le résultat. */
async function processLog(logId: number): Promise<{ ok: boolean; body?: string; error?: string }> {
  const secret = env('BOT_SECRET');
  const p = await rpc<Payload>('bot_payload', { secret, p_log: logId });
  if (!p.log) return { ok: false, error: 'entrée inconnue' };
  // Relance automatique : une entrée déjà traitée n'est jamais renvoyée (pas de doublon sur Slack).
  if ((p.log as { status?: string }).status && (p.log as { status?: string }).status !== 'pending') return { ok: true, error: 'déjà traité' };
  try {
    const m = await build(p, p.log.kind);
    if ('error' in m) {
      await rpc('bot_result', { secret, p_log: logId, p_status: 'skipped', p_body: null, p_error: m.error });
      return { ok: false, error: m.error };
    }
    await postSlack(m);
    await rpc('bot_result', { secret, p_log: logId, p_status: 'sent', p_body: m.text, p_error: null, p_meta: m.meta });
    return { ok: true, body: m.text };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await rpc('bot_result', { secret, p_log: logId, p_status: 'failed', p_body: null, p_error: error }).catch(() => {});
    return { ok: false, error };
  }
}

// ------------------------------------------------------------------ horoscope IA du jour

const parisDay = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
type Stored = { body: string; signals: Record<string, unknown> | null; players: { name: string } | null };
/** Évite deux générations simultanées dans la même instance (premier visiteur du jour). */
const inflight = new Map<string, Promise<unknown>>();

async function storedHoroscopes(jwt: string, day: string): Promise<Record<string, unknown>> {
  const r = await fetch(`${SB_URL()}/rest/v1/horoscopes?select=body,signals,players(name)&day=eq.${day}`, {
    headers: { apikey: SB_KEY(), Authorization: `Bearer ${jwt}` },
  });
  if (!r.ok) return {};
  const rows = (await r.json()) as Stored[];
  return Object.fromEntries(rows.filter((x) => x.players?.name && x.signals).map((x) => [x.players!.name, x.signals]));
}

async function horoscopes(jwt: string, force: boolean) {
  const day = parisDay();
  if (!force) {
    const stored = await storedHoroscopes(jwt, day);
    if (Object.keys(stored).length) return { ok: true, day, horoscopes: stored, cached: true };
  }
  if (!aiKey()) return { ok: false, unavailable: true, reason: 'clé IA absente' };
  if (!env('BOT_SECRET')) return { ok: false, unavailable: true, reason: 'BOT_SECRET absent' };
  const key = `${day}:${force}`;
  if (!inflight.has(key)) inflight.set(key, generateHoroscopes(day).finally(() => inflight.delete(key)));
  try {
    return await inflight.get(key);
  } catch (e) {
    return { ok: false, unavailable: true, reason: String(e instanceof Error ? e.message : e).slice(0, 200) };
  }
}

async function generateHoroscopes(day: string) {
  const secret = env('BOT_SECRET');
  const p = await rpc<Payload>('bot_payload', { secret, p_log: null, p_day: day });
  const raw: RawRace[] = p.races.map(([ts, a, b, c, d, src]) => ({ ts, p: [a, b, c, d], src: src as RawRace['src'] }));
  const { races } = cleanRaces(raw);
  const active = p.players.filter((x) => x.active && x.name !== 'Other');
  if (!active.length) return { ok: false, reason: 'aucun pilote actif' };
  const o = optionsFrom(p);

  // 1) L'actu du jour, via la recherche Google. En cas d'échec, l'IA inventera des brèves manifestement fictives.
  let news: ReturnType<typeof parseNews> = [];
  let newsError: string | null = null;
  try {
    const np = newsPrompt(day);
    news = parseNews(await ai(PEN_CHAIN, np.system, np.user, 900, true, true, 45000));
  } catch (e) { newsError = String(e instanceof Error ? e.message : e).slice(0, 200); }

  // 2) Les horoscopes, tous pilotes en une fois (actus réparties, pas de doublon).
  const facts = active.map((x) => horoscopeFacts(x.name, races, day));
  const hp = horoscopePrompt(day, facts, news, o, p.recent_horoscopes ?? []);
  const out = parseHoroscopes(await ai(PEN_CHAIN, hp.system, hp.user, 350 * active.length, true, false, 60000),
    active.map((x) => ({ name: x.name, display: o.label(x.name) })));
  const names = Object.keys(out);
  if (!names.length) throw new Error('horoscopes hors format');

  const rows = names.map((n) => ({ name: n, body: out[n].lines.join('\n'), signals: { ...out[n], ai: true } }));
  await rpc('horoscope_save', { secret, p_day: day, p_rows: rows });
  return { ok: true, day, horoscopes: Object.fromEntries(rows.map((r) => [r.name, r.signals])), news: news.map((n) => n.titre), newsError };
}

export async function POST(req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* corps vide */ }

  // 1) Appel du planificateur (base de données)
  const botHeader = req.headers.get('x-bot-secret');
  if (botHeader) {
    if (!env('BOT_SECRET') || botHeader !== env('BOT_SECRET')) return json({ error: 'secret invalide' }, 401);
    const id = Number(body.log_id);
    if (!id) return json({ error: 'log_id manquant' }, 400);
    return json(await processLog(id));
  }

  // 2) Appels depuis l'app (pilote ou admin connecté)
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = jwt ? await currentUser(jwt) : null;
  if (!user) return json({ error: 'Connexion requise' }, 401);
  const action = String(body.action ?? '');

  if (action === 'parse-take') {
    const text = String(body.text ?? '').trim().slice(0, 280);
    if (text.length < 3) return json({ ok: false, reason: 'Ton Take est vide.' });
    if (!aiKey()) return json({ ok: false, unavailable: true, reason: "L'IA n'est pas encore branchée : ton Take sera arbitré à la main." });
    const sbHeaders = { apikey: SB_KEY(), Authorization: `Bearer ${jwt}` };
    // Tous les pilotes visibles, anciens compris : un pilote qui revient doit être reconnu.
    const [meRes, plRes] = await Promise.all([
      fetch(`${SB_URL()}/rest/v1/players?select=name&user_id=eq.${user.id}`, { headers: sbHeaders }),
      fetch(`${SB_URL()}/rest/v1/players?select=name,display_name,active,aliases&name=neq.Other&hidden=eq.false&order=active.desc,name`, { headers: sbHeaders }),
    ]);
    const me = ((await meRes.json()) as { name: string }[])[0]?.name;
    if (!me) return json({ ok: false, reason: 'Seuls les pilotes peuvent poster un Take.' });
    const players = ((await plRes.json()) as { name: string; display_name: string | null; active: boolean; aliases?: string[] | null }[]);
    const list = players.map((p) => ({ name: p.name, display: p.display_name || p.name, aliases: p.aliases ?? [] }));
    const names = list.map((p) => p.name);
    // Précisions de l'auteur : « nom cité » → pilote choisi dans la liste.
    const hints: Record<string, string> = {};
    if (body.hints && typeof body.hints === 'object') {
      for (const [k, v] of Object.entries(body.hints as Record<string, unknown>)) if (typeof v === 'string' && names.includes(v) && k.trim()) hints[k.trim().slice(0, 40)] = v;
    }
    const aliasMap = Object.fromEntries(list.map((p) => [p.name, [p.display, ...p.aliases, ...Object.keys(hints).filter((k) => hints[k] === p.name)]]));
    const pickable = list.map((p) => ({ name: p.name, display: p.display }));
    try {
      const { system, user: u } = takePrompt(text, me, list, hints);
      const out = firstJson(await ai(PARSE_CHAIN, system, u, 300, true, false, 20000, (t) => firstJson(t) !== null)) as
        { ok?: boolean; rule?: unknown; label?: string; reason?: string; unknown?: unknown } | null;
      const cited = (Array.isArray(out?.unknown) ? out!.unknown : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 40));
      if (!out?.ok) {
        const unknown = cited.filter((c) => !matchPlayer(c, names, aliasMap));
        if (unknown.length) return json({ ok: false, unknown, players: pickable, reason: out?.reason ?? `Je ne reconnais pas ${unknown.map((x) => `« ${x} »`).join(', ')} : dis-moi de quel pilote il s'agit.` });
        return json({ ok: false, reason: out?.reason ?? 'Take impossible à vérifier automatiquement. Essaie une formulation plus précise.' });
      }
      const unknown: string[] = [];
      const parsed = validateRule(out.rule, names, aliasMap, unknown);
      const rule = parsed && fixRatioDirection(text, parsed);
      if (!rule && unknown.length) return json({ ok: false, unknown, players: pickable, reason: `Je ne reconnais pas ${unknown.map((x) => `« ${x} »`).join(', ')} : dis-moi de quel pilote il s'agit.` });
      if (!rule) return json({ ok: false, reason: 'Take impossible à vérifier automatiquement. Essaie une formulation plus précise.' });
      const show = (n: string) => list.find((p) => p.name === n)?.display ?? n;
      return json({ ok: true, rule, label: ruleLabel(rule, show) });
    } catch (e) {
      return json({ ok: false, unavailable: true, reason: "L'IA ne répond pas pour le moment : ton Take sera arbitré à la main.", detail: String(e) });
    }
  }

  const admin = await rpc<boolean>('is_admin', {}, jwt).catch(() => false);

  if (action === 'horoscope') return json(await horoscopes(jwt, body.force === true && admin));

  // Actions réservées aux admins
  if (!admin) return json({ error: 'Réservé aux admins' }, 403);

  if (action === 'status') {
    let secretOk = false;
    if (env('BOT_SECRET')) secretOk = await rpc('bot_payload', { secret: env('BOT_SECRET'), p_log: null, p_day: null }).then(() => true, () => false);
    // Vrai appel test : une clé présente mais refusée ne doit plus afficher « branchée ».
    let aiOk = false;
    let aiError: string | null = aiKey() ? null : 'clé absente';
    if (aiKey()) {
      try { await ai(PARSE_CHAIN, 'Réponds uniquement OK.', 'Test', 5); aiOk = true; }
      catch (e) { aiError = String(e instanceof Error ? e.message : e).slice(0, 200); }
    }
    return json({ slack: !!env('SLACK_WEBHOOK_URL'), ai: aiOk, aiError, secret: secretOk });
  }

  const kind = String(body.kind ?? 'debrief');
  if (!['debrief', 'extra', 'reminder', 'test'].includes(kind)) return json({ error: 'type inconnu' }, 400);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day)) ? String(body.day) : null;

  if (action === 'preview') {
    const p = await rpc<Payload>('bot_payload', { secret: env('BOT_SECRET'), p_log: null, p_day: day });
    const m = await build(p, kind, body.salt ? String(body.salt) : undefined);
    return json('error' in m ? { ok: false, error: m.error } : { ok: true, text: m.text, meta: m.meta });
  }

  if (action === 'send') {
    const id = await rpc<number>('bot_queue', { secret: env('BOT_SECRET'), p_kind: kind, p_day: day ?? new Date().toISOString().slice(0, 10) });
    return json(await processLog(id));
  }

  return json({ error: 'action inconnue' }, 400);
}
