import { BADGES, computeBadges, Rarity } from '../badges';
import { EloResult, fmtAvg, groupByDay, ratingAt, standings } from '../stats';
import { seedOf } from '../takes';
import { Race } from '../types';
import { LiveTake, takeVerdict } from './facts';
import { monthName, periodTable } from './history';
import type { BotOptions, BotTone, SlackMessage } from './messages';

/**
 * Débrief du mois : envoyé le dernier jour ouvré du mois à 17 h. Classement mensuel, évolutions par rapport
 * au mois précédent, records du mois, badges, Takes. Tout est calculé sur les courses.
 */

export const MONTH_MIN_RACES = 10;

export type MonthRow = { name: string; rank: number; avg: number; races: number; wins: number; sessions: number; prevRank: number | null; prevAvg: number | null; elo: number };

export type MonthFacts = {
  month: string;                         // AAAA-MM
  label: string;                         // « décembre »
  sessions: number;
  races: number;
  table: MonthRow[];
  unranked: { name: string; races: number }[];
  mostWins: { name: string; wins: number } | null;
  mostSessions: { name: string; sessions: number } | null;
  bestDay: { name: string; day: string; avg: number; races: number } | null;
  longestStreak: { name: string; n: number; day: string } | null;
  biggestRise: { name: string; delta: number } | null;   // moyenne gagnée vs mois précédent (négatif = mieux)
  biggestFall: { name: string; delta: number } | null;
  eloUp: { name: string; delta: number } | null;
  badges: { name: string; total: number; top: { badge: string; rarity: Rarity }[] }[];
  rareBadges: { badge: string; rarity: Rarity; player: string; day: string }[];
  takes: { name: string; posted: number; won: number; points: number }[];
  firstWinners: string[];                // pilotes ayant gagné au moins une course après un mois précédent sans victoire
};

const prevMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

export function monthFacts(month: string, all: Race[], elo: EloResult, takes: (LiveTake & { day: string })[] = []): MonthFacts | null {
  const rs = all.filter((r) => r.day.startsWith(month));
  if (!rs.length) return null;
  const byDay = groupByDay(rs);
  const days = [...byDay.keys()].sort();
  const prev = all.filter((r) => r.day.startsWith(prevMonth(month)));
  const prevTable = new Map(periodTable(prev, MONTH_MIN_RACES).map((s) => [s.name, s]));
  const sessionsOf = (n: string) => days.filter((d) => byDay.get(d)!.some((r) => r.p.includes(n))).length;
  const startDay = days[0], endDay = days.at(-1)!;

  const table: MonthRow[] = periodTable(rs, MONTH_MIN_RACES).map((s) => ({
    name: s.name, rank: s.rank, avg: s.avg, races: s.races, wins: s.wins, sessions: sessionsOf(s.name),
    prevRank: prevTable.get(s.name)?.rank ?? null, prevAvg: prevTable.get(s.name)?.avg ?? null,
    elo: Math.round(ratingAt(elo, s.name, endDay) - ratingAt(elo, s.name, startDay, true)),
  }));
  const ranked = new Set(table.map((t) => t.name));
  const all_ = standings(rs).filter((s) => s.name !== 'Other');
  const unranked = all_.filter((s) => !ranked.has(s.name)).map((s) => ({ name: s.name, races: s.races }));

  const mostWins = [...all_].sort((a, b) => b.wins - a.wins)[0];
  const sess = all_.map((s) => ({ name: s.name, sessions: sessionsOf(s.name) })).sort((a, b) => b.sessions - a.sessions)[0];

  let bestDay: MonthFacts['bestDay'] = null, longestStreak: MonthFacts['longestStreak'] = null;
  for (const d of days) {
    const dr = byDay.get(d)!;
    for (const s of standings(dr)) {
      if (s.name === 'Other' || s.races < 5) continue;
      if (!bestDay || s.avg < bestDay.avg) bestDay = { name: s.name, day: d, avg: s.avg, races: s.races };
      let run = 0, best = 0;
      for (const r of dr) { if (!r.p.includes(s.name)) continue; run = r.p[0] === s.name ? run + 1 : 0; best = Math.max(best, run); }
      if (best >= 3 && (!longestStreak || best > longestStreak.n)) longestStreak = { name: s.name, n: best, day: d };
    }
  }

  const deltas = table.filter((t) => t.prevAvg !== null).map((t) => ({ name: t.name, delta: t.avg - t.prevAvg! }));
  const rise = [...deltas].sort((a, b) => a.delta - b.delta)[0];
  const fall = [...deltas].sort((a, b) => b.delta - a.delta)[0];
  const eloBest = [...table].sort((a, b) => b.elo - a.elo)[0];

  // Badges du mois
  const book = computeBadges(all.filter((r) => r.day <= endDay), elo);
  const monthEvents = book.events.filter((e) => e.day.startsWith(month) && e.player !== 'Other');
  const order: Rarity[] = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
  const rarityOf = (id: string) => BADGES.find((b) => b.id === id)?.rarity ?? 'common';
  const perPlayer = new Map<string, { total: number; ids: Map<string, number> }>();
  for (const e of monthEvents) {
    const x = perPlayer.get(e.player) ?? { total: 0, ids: new Map() };
    x.total++; x.ids.set(e.badge, (x.ids.get(e.badge) ?? 0) + 1);
    perPlayer.set(e.player, x);
  }
  const badges = [...perPlayer.entries()].map(([name, x]) => ({
    name, total: x.total,
    top: [...x.ids.keys()].map((b) => ({ badge: b, rarity: rarityOf(b) })).sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity)).slice(0, 3),
  })).sort((a, b) => b.total - a.total);
  const rareBadges = monthEvents.filter((e) => ['legendary', 'epic', 'rare'].includes(rarityOf(e.badge)))
    .map((e) => ({ badge: e.badge, rarity: rarityOf(e.badge), player: e.player, day: e.day }))
    .sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity)).slice(0, 6);

  // Takes du mois
  const tk = new Map<string, { posted: number; won: number; points: number }>();
  for (const t of takes.filter((x) => x.day.startsWith(month) && x.revealed)) {
    const v = takeVerdict(t, byDay.get(t.day) ?? []);
    const x = tk.get(t.author) ?? { posted: 0, won: 0, points: 0 };
    x.posted++;
    if (v === 'won') { x.won++; x.points += t.points ?? 0; }
    tk.set(t.author, x);
  }
  const takesRows = [...tk.entries()].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.points - a.points || b.won - a.won);

  const prevWins = new Map(standings(prev).map((s) => [s.name, s.wins]));
  const firstWinners = all_.filter((s) => s.wins > 0 && prevWins.has(s.name) && prevWins.get(s.name) === 0).map((s) => s.name);

  return {
    month, label: monthName(month), sessions: days.length, races: rs.length, table, unranked,
    mostWins: mostWins && mostWins.wins ? { name: mostWins.name, wins: mostWins.wins } : null,
    mostSessions: sess ?? null, bestDay, longestStreak,
    biggestRise: rise && rise.delta <= -0.1 ? rise : null,
    biggestFall: fall && fall.delta >= 0.1 ? fall : null,
    eloUp: eloBest && eloBest.elo >= 10 ? { name: eloBest.name, delta: eloBest.elo } : null,
    badges, rareBadges, takes: takesRows, firstWinners,
  };
}

// ------------------------------------------------------------------ rédaction (bibliothèque)

type MCtx = MonthFacts & { o: BotOptions; L: (n: string) => string };
type MVariant = { id: string; tones?: BotTone[]; t: (c: MCtx) => string | null };
const TAQ: BotTone[] = ['taquin', 'piquant'];
const ALL: BotTone[] = ['sobre', 'taquin', 'piquant'];
const pl = (n: number, one: string, many = one + 's') => `${n} ${n > 1 ? many : one}`;
const de = (m: string) => (/^[aeiouyéèê]/i.test(m) ? `d'${m}` : `de ${m}`);
const fmtDate = (d: string) => `${Number(d.slice(8, 10))}/${d.slice(5, 7)}`;

const M_OPEN: MVariant[] = [
  { id: 'mo-1', t: (c) => `Le mois ${de(c.label)} est plié : ${pl(c.sessions, 'session')}, ${pl(c.races, 'course')}, et un nombre incalculable de carapaces mal placées. Voici le bilan.` },
  { id: 'mo-2', tones: TAQ, t: (c) => `Bilan ${de(c.label)}. Les comptes sont faits, les rancunes sont reportées sur le mois prochain.` },
  { id: 'mo-3', tones: TAQ, t: (c) => `${pl(c.races, 'course')} en ${c.label}. Assez pour écrire l'histoire, et pour réécrire quelques ego.` },
  { id: 'mo-4', tones: ['piquant'], t: (c) => `Fin du mois ${de(c.label)}. Le moment de dire les choses en face, avec des chiffres, pour que personne ne puisse contester. Ils contesteront quand même.` },
  { id: 'mo-5', t: (c) => `Rideau sur ${c.label}. ${pl(c.sessions, 'session')} au compteur, des héros, des victimes, et beaucoup de mauvaise foi.` },
  { id: 'mo-6', tones: TAQ, t: (c) => `Le mois ${de(c.label)} se termine. Comme chaque fois, il y a eu ceux qui ont roulé, et ceux qui ont été roulés.` },
  { id: 'mo-sob', tones: ['sobre'], t: (c) => `Voici le bilan du mois ${de(c.label)} : ${pl(c.sessions, 'session')} et ${pl(c.races, 'course')}.` },
];

const M_KING: MVariant[] = [
  { id: 'mk-1', t: (c) => `Couronne mensuelle pour *${c.L(c.table[0].name)}* (${fmtAvg(c.table[0].avg)} de moyenne sur ${pl(c.table[0].races, 'course')}).` },
  { id: 'mk-2', tones: TAQ, t: (c) => `*${c.L(c.table[0].name)}* termine le mois en tête (${fmtAvg(c.table[0].avg)}). Un mois entier à être insupportable, et ça paie.` },
  { id: 'mk-3', tones: ['piquant'], t: (c) => `*${c.L(c.table[0].name)}* s'offre ${c.label} (${fmtAvg(c.table[0].avg)}). Les autres ont un mois pour préparer la vengeance, ce qui, vu le niveau, sera court.` },
  { id: 'mk-4', tones: TAQ, t: (c) => c.table[0].prevRank && c.table[0].prevRank > 1 ? `*${c.L(c.table[0].name)}* grimpe de la ${c.table[0].prevRank}e place à la première (${fmtAvg(c.table[0].avg)}). Une ascension qui mérite un documentaire, ou au moins un gâteau.` : null },
  { id: 'mk-5', tones: TAQ, t: (c) => c.table[0].prevRank === 1 ? `*${c.L(c.table[0].name)}* conserve son trône (${fmtAvg(c.table[0].avg)}). À ce stade, ce n'est plus un règne, c'est une occupation.` : null },
];

const M_LINES: MVariant[] = [
  { id: 'ml-rise', t: (c) => c.biggestRise ? `Plus belle progression : ${c.L(c.biggestRise.name)}, ${fmtAvg(-c.biggestRise.delta)} de ratio gagné sur le mois précédent.` : null },
  { id: 'ml-fall', tones: TAQ, t: (c) => c.biggestFall ? `Le bon vin, c'est pour les autres : ${c.L(c.biggestFall.name)} perd ${fmtAvg(c.biggestFall.delta)} de ratio par rapport au mois dernier.` : null },
  { id: 'ml-best', t: (c) => c.bestDay ? `Meilleure session du mois : ${c.L(c.bestDay.name)}, ${fmtAvg(c.bestDay.avg)} le ${fmtDate(c.bestDay.day)}.` : null },
  { id: 'ml-streak', t: (c) => c.longestStreak ? `Plus longue série : ${c.L(c.longestStreak.name)}, ${c.longestStreak.n} victoires d'affilée le ${fmtDate(c.longestStreak.day)}.` : null },
  { id: 'ml-wins', t: (c) => c.mostWins && c.mostWins.name !== c.table[0]?.name ? `Plus de victoires : ${c.L(c.mostWins.name)} (${c.mostWins.wins}), sans pour autant finir en tête. Le paradoxe du mois.` : null },
  { id: 'ml-sess', tones: TAQ, t: (c) => c.mostSessions && c.mostSessions.sessions >= 3 ? `Prix de l'assiduité : ${c.L(c.mostSessions.name)}, ${pl(c.mostSessions.sessions, 'session')} au compteur. Le planning, lui, reste un mystère.` : null },
  { id: 'ml-elo', t: (c) => c.eloUp ? `Cote en hausse : ${c.L(c.eloUp.name)}, +${c.eloUp.delta} points sur le mois.` : null },
];

const M_LAST: MVariant[] = [
  { id: 'mla-1', tones: TAQ, t: (c) => { const l = c.table.at(-1); return l && c.table.length >= 3 ? `En bas du classement, ${c.L(l.name)} (${fmtAvg(l.avg)}) a tenu bon tout le mois. La persévérance, ça finit toujours par payer. Un jour. Peut-être en janvier.` : null; } },
  { id: 'mla-2', tones: TAQ, t: (c) => { const l = c.table.at(-1); return l && c.table.length >= 3 ? `Mention courage pour ${c.L(l.name)}, en dernière position du mois (${fmtAvg(l.avg)}), mais fidèle au poste et toujours prêt à recommencer.` : null; } },
  { id: 'mla-3', t: (c) => { const l = c.table.at(-1); return l && c.table.length >= 3 && l.prevAvg !== null && l.avg < l.prevAvg ? `${c.L(l.name)} ferme la marche (${fmtAvg(l.avg)}), mais progresse par rapport au mois dernier (${fmtAvg(l.prevAvg)}). On tient le bon bout.` : null; } },
];

const M_CLOSE: MVariant[] = [
  { id: 'mc-1', t: () => `Compteurs remis à zéro demain. Que le meilleur gagne, et que les autres trouvent une excuse originale.` },
  { id: 'mc-2', tones: TAQ, t: () => `Nouveau mois, nouvelles promesses. Les mêmes, probablement.` },
  { id: 'mc-3', t: () => `Toutes les courbes du mois sont au paddock.` },
  { id: 'mc-4', tones: ['piquant'], t: () => `Le classement repart à zéro. Les souvenirs, eux, restent gravés dans la base de données. Pour toujours.` },
];

function mpick(list: MVariant[], c: MCtx, slot: string, used: string[]): string | null {
  const ok = list.filter((v) => (v.tones ?? ALL).includes(c.o.tone)).map((v) => ({ v, s: v.t(c) })).filter((x) => x.s);
  if (!ok.length) return null;
  const fresh = ok.filter((x) => !c.o.recent.includes(x.v.id));
  const pool = fresh.length ? fresh : ok;
  const x = pool[seedOf(`${c.month}|${slot}|${c.o.salt ?? ''}`) % pool.length];
  used.push(x.v.id);
  return x.s;
}

const RARITY_ICON: Record<string, string> = { legendary: '🏆', epic: '💎', rare: '🥇', uncommon: '🎖️', common: '🏅' };
const BADGE_NAME = (id: string) => BADGES.find((b) => b.id === id)?.name ?? id;

export function monthStory(f: MonthFacts, o: BotOptions, used: string[] = []): string {
  const c: MCtx = { ...f, o, L: o.label };
  const parts = [mpick(M_OPEN, c, 'open', used), f.table.length ? mpick(M_KING, c, 'king', used) : null];
  const lines = M_LINES.filter((v) => (v.tones ?? ALL).includes(o.tone)).map((v) => ({ id: v.id, s: v.t(c) })).filter((x) => x.s);
  const k = seedOf(`${f.month}|lines|${o.salt ?? ''}`);
  for (let i = 0; i < Math.min(2, lines.length); i++) { const x = lines[(k + i) % lines.length]; used.push(x.id); parts.push(x.s); }
  if (o.tone !== 'sobre') parts.push(mpick(M_LAST, c, 'last', used));
  return parts.filter(Boolean).join(' ');
}

export function buildMonthly(f: MonthFacts, o: BotOptions, story?: string): SlackMessage {
  const used: string[] = [];
  const c: MCtx = { ...f, o, L: o.label };
  const narrative = story ?? monthStory(f, o, used);
  const arrow = (r: MonthRow) => r.prevRank === null ? ' · nouveau' : r.prevRank > r.rank ? ` · ▲${r.prevRank - r.rank}` : r.prevRank < r.rank ? ` · ▼${r.rank - r.prevRank}` : ' · =';
  const rows = f.table.map((r) => `${r.rank}. ${c.L(r.name)} · ${fmtAvg(r.avg)} · ${pl(r.wins, 'victoire')} · ${pl(r.sessions, 'session')}${arrow(r)}`);
  const unr = f.unranked.length ? `\n_Non classés (moins de ${MONTH_MIN_RACES} courses) : ${f.unranked.map((u) => c.L(u.name)).join(', ')}_` : '';
  const table = `*Classement ${de(f.label)}* · ${pl(f.sessions, 'session')} · ${pl(f.races, 'course')}\n${rows.join('\n')}${unr}`;
  const facts = [
    f.bestDay && `Meilleure session : ${c.L(f.bestDay.name)}, ${fmtAvg(f.bestDay.avg)} le ${fmtDate(f.bestDay.day)}`,
    f.longestStreak && `Plus longue série : ${c.L(f.longestStreak.name)}, ${f.longestStreak.n} victoires d'affilée`,
    f.mostWins && `Plus de victoires : ${c.L(f.mostWins.name)} (${f.mostWins.wins})`,
    f.biggestRise && `Plus belle progression : ${c.L(f.biggestRise.name)} (−${fmtAvg(-f.biggestRise.delta)} de ratio vs le mois dernier)`,
    f.biggestFall && `Plus grosse rechute : ${c.L(f.biggestFall.name)} (+${fmtAvg(f.biggestFall.delta)})`,
  ].filter(Boolean).map((x) => `• ${x}`);
  const inBrief = facts.length ? `*Le mois en bref*\n${facts.join('\n')}` : null;
  const badges = f.badges.length
    ? `*Badges du mois*\n${f.badges.slice(0, 6).map((b) => `${c.L(b.name)} · ${pl(b.total, 'badge')}${b.top.length ? ` (${b.top.map((t) => `${RARITY_ICON[t.rarity]} ${BADGE_NAME(t.badge)}`).join(', ')})` : ''}`).join('\n')}`
    : null;
  const takes = o.includeTakes && f.takes.length
    ? `*Takes du mois*\n${f.takes.slice(0, 6).map((t, i) => `${i + 1}. ${c.L(t.name)} · ${t.points} pts · ${t.won}/${pl(t.posted, 'Take')} honoré${t.won > 1 ? 's' : ''}`).join('\n')}`
    : null;
  const close = mpick(M_CLOSE, c, 'close', used);
  const url = `${o.appUrl}/#/stats`;
  const text = [narrative, table, inBrief, badges, takes, `${close} ${url}`].filter(Boolean).join('\n\n');
  const section = (t: string) => ({ type: 'section', text: { type: 'mrkdwn', text: t } });
  const blocks = [
    section(`*Débrief du mois · ${f.label}*\n${narrative}`), section(table),
    ...(inBrief ? [section(inBrief)] : []), ...(badges ? [section(badges)] : []), ...(takes ? [section(takes)] : []),
    section(close ?? ''),
    { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Voir les stats du mois' }, url, style: 'primary' }] },
    { type: 'context', elements: [{ type: 'mrkdwn', text: 'Pits Club · débrief du mois' }] },
  ];
  return { text: `*Débrief du mois · ${f.label}*\n${text}`, blocks, meta: { kind: 'monthly', ids: used, pen: story ? 'ai' : 'library' } };
}

// ------------------------------------------------------------------ plume IA (mois)

export function aiMonthPrompt(f: MonthFacts, o: BotOptions, recent: string[] = [], register = ''): { system: string; user: string } {
  const L = o.label;
  const facts = {
    mois: f.label, sessions: f.sessions, courses: f.races,
    classement: f.table.map((r) => ({ rang: r.rank, pilote: L(r.name), moyenne: Number(r.avg.toFixed(2)), victoires: r.wins, sessions: r.sessions, rang_mois_precedent: r.prevRank, moyenne_mois_precedent: r.prevAvg && Number(r.prevAvg.toFixed(2)), cote_gagnee: r.elo })),
    meilleure_session: f.bestDay && { pilote: L(f.bestDay.name), moyenne: Number(f.bestDay.avg.toFixed(2)), date: f.bestDay.day },
    plus_longue_serie: f.longestStreak && { pilote: L(f.longestStreak.name), victoires: f.longestStreak.n },
    plus_belle_progression: f.biggestRise && { pilote: L(f.biggestRise.name), ratio_gagne: Number((-f.biggestRise.delta).toFixed(2)) },
    plus_grosse_rechute: f.biggestFall && { pilote: L(f.biggestFall.name), ratio_perdu: Number(f.biggestFall.delta.toFixed(2)) },
    badges_rares: f.rareBadges.map((b) => `${BADGE_NAME(b.badge)} (${L(b.player)})`),
    champion_des_takes: f.takes[0] && f.takes[0].points ? { pilote: L(f.takes[0].name), points: f.takes[0].points } : null,
  };
  const tone = {
    sobre: 'Ton bienveillant et léger.',
    taquin: 'Ton de chambrage entre collègues : ironie, fausse emphase.',
    piquant: "Ton piquant, salé et pince-sans-rire, mais toujours bon enfant, jamais humiliant ni vulgaire.",
  }[o.tone];
  const system = [
    `Tu écris le « débrief du mois » Slack des sessions de Mario Kart jouées entre collègues à la pause de midi. Mois : ${f.label}.`,
    'Écris en français, 5 à 7 phrases, 150 mots maximum, un seul paragraphe, sans titre, sans liste, sans emoji.',
    tone,
    "Raconte le mois comme une saison : le champion, les montées et descentes au classement par rapport au mois précédent (les pilotes y tiennent beaucoup), la plus belle progression, la rechute, un record. Chambre le haut du classement autant que le bas.",
    "Le dernier du classement mérite des encouragements avec une pointe de sarcasme affectueux, jamais d'acharnement.",
    "N'invente aucun chiffre ni aucun fait. Ne mentionne ni le travail, ni le physique, ni la vie privée. N'accorde pas de genre aux pilotes.",
    `Pilotes à ne jamais chambrer nommément : ${o.optout.map(L).join(', ') || 'aucun'}.`,
    'Le classement détaillé, les badges et les Takes sont ajoutés après ton texte : ne les recopie pas en liste.',
    ...(register ? [`Registre d'humour : ${register}.`] : []),
    ...(recent.length ? ["Textes déjà publiés récemment, dont tu ne dois reprendre ni les images ni les tournures :", ...recent.slice(0, 4).map((r) => `- ${r.replace(/\s+/g, ' ').slice(0, 300)}`)] : []),
    'Termine par une phrase complète, avec un point final.',
  ].join('\n');
  return { system, user: `Données du mois :\n${JSON.stringify(facts)}` };
}

/** Dernier jour ouvré (lundi-vendredi) du mois d'une date AAAA-MM-JJ. */
export function lastWorkdayOfMonth(day: string): string {
  const [y, m] = day.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0, 12));
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
