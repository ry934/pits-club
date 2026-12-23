import { BADGES, computeBadges, Rarity } from '../badges';
import { EloResult, fmtAvg, groupByDay, standings, Standing } from '../stats';
import { seedOf } from '../takes';
import { Race } from '../types';

/**
 * La mémoire du paddock : ce que l'historique proche et lointain permet de raconter sur une session.
 * Tout est calculé sur les courses (rien d'inventé), puis formulé en « capsules » factuelles que la plume IA
 * et la bibliothèque de phrases utilisent.
 */

export type Capsule = {
  id: string;
  kind: 'retour' | 'habitude' | 'exploit' | 'rechute' | 'ecart' | 'anniversaire' | 'mois' | 'classement' | 'rivalite' | 'outsider';
  who: string[];
  weight: number;                       // intérêt (plus haut = plus marquant)
  text: (L: (n: string) => string) => string;
};

export type DayBadge = { id: string; name: string; rarity: Rarity; player: string; detail?: string; count: number };

export type HistoryFacts = {
  prevDay: string | null;
  daysOff: number | null;              // jours calendaires depuis la session précédente
  workdaysOff: number | null;          // jours ouvrés sans session (week-ends exclus)
  underdogs: string[];                 // habitués de la dernière place : à encourager (avec une pointe de sarcasme)
  capsules: Capsule[];                 // triées par intérêt
  badges: DayBadge[];                  // badges débloqués pendant la session
  monthTable: { name: string; rank: number; avg: number; races: number; prevRank: number | null }[];
};

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const workdaysBetween = (a: string, b: string) => {
  let n = 0;
  const d = new Date(`${a}T12:00:00Z`);
  for (d.setUTCDate(d.getUTCDate() + 1); d.toISOString().slice(0, 10) < b; d.setUTCDate(d.getUTCDate() + 1)) {
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
};
const pl = (n: number, s: string, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;
const ord = (n: number) => (n === 1 ? '1re' : `${n}e`);
const de = (m: string) => (/^[aeiouyéèê]/i.test(m) ? `d'${m}` : `de ${m}`);
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs.at(-1)}`);
const weeks = (days: number) => (days >= 14 ? pl(Math.round(days / 7), 'semaine') : pl(days, 'jour'));

/** Classement « officiel » d'une période : pilotes avec assez de courses pour être classés. */
export function periodTable(races: Race[], minRaces: number): Standing[] {
  return standings(races).filter((s) => s.name !== 'Other' && s.races >= minRaces).map((s, i) => ({ ...s, rank: i + 1 }));
}

export function historyFacts(day: string, all: Race[], elo: EloResult, opts: { badges?: boolean } = {}): HistoryFacts {
  const byDay = groupByDay(all);
  const days = [...byDay.keys()].sort();
  const past = days.filter((d) => d < day);
  const today = byDay.get(day) ?? [];
  const empty: HistoryFacts = { prevDay: null, daysOff: null, workdaysOff: null, underdogs: [], capsules: [], badges: [], monthTable: [] };
  if (!today.length) return empty;
  const tTable = standings(today).filter((s) => s.name !== 'Other');
  const present = tTable.map((s) => s.name);
  const caps: Capsule[] = [];

  // Tables par session (pilote → rang, moyenne, victoires), calculées une fois
  const tables = new Map<string, Map<string, Standing & { size: number }>>();
  for (const d of [...past, day]) {
    const st = standings(byDay.get(d)!).filter((s) => s.name !== 'Other');
    tables.set(d, new Map(st.map((s, i) => [s.name, { ...s, rank: i + 1, size: st.length }])));
  }
  const sessionsOf = (n: string) => past.filter((d) => tables.get(d)!.has(n));

  // ---- retour après une pause
  const prevDay = past.at(-1) ?? null;
  const daysOff = prevDay ? dayDiff(prevDay, day) : null;
  const workdaysOff = prevDay ? workdaysBetween(prevDay, day) : null;
  if (prevDay && workdaysOff !== null && workdaysOff >= 2) {
    caps.push({ id: `retour-${prevDay}`, kind: 'retour', who: [], weight: 6 + Math.min(workdaysOff, 10),
      text: () => `Première session depuis ${pl(daysOff!, 'jour')} (dernière le ${fmtDate(prevDay)}, ${pl(workdaysOff, 'jour ouvré', 'jours ouvrés')} sans kart).` });
  }

  // ---- habitués de la dernière place (avant aujourd'hui)
  const underdogs = present.filter((n) => {
    const s = sessionsOf(n).slice(-8);
    if (s.length < 4) return false;
    const lasts = s.filter((d) => { const r = tables.get(d)!.get(n)!; return r.rank === r.size; }).length;
    return lasts / s.length >= 0.5;
  });

  for (const n of present) {
    const me = tables.get(day)!.get(n)!;
    const hist = sessionsOf(n);
    if (me.races < 3 || hist.length < 3) continue;
    const isLast = me.rank === me.size;

    // ---- série de sessions en dernière position / à la même place
    let lastRun = isLast ? 1 : 0;
    if (isLast) for (let i = hist.length - 1; i >= 0; i--) { const r = tables.get(hist[i])!.get(n)!; if (r.rank === r.size) lastRun++; else break; }
    if (lastRun >= 3) {
      caps.push({ id: `habitude-last-${n}`, kind: 'habitude', who: [n], weight: 5 + lastRun,
        text: (L) => `${L(n)} termine en dernière position du classement pour la ${lastRun}e session d'affilée.` });
    } else if (isLast) {
      const recent = hist.slice(-3).filter((d) => { const r = tables.get(d)!.get(n)!; return r.rank >= r.size - 1; }).length;
      if (recent >= 2) caps.push({ id: `habitude-bas-${n}`, kind: 'habitude', who: [n], weight: 5,
        text: (L) => `Pour ${L(n)}, ce n'est pas un accident : ${recent} des 3 dernières sessions déjà en bas du classement.` });
    }

    // ---- meilleur / pire ratio depuis longtemps
    const avgs = hist.map((d) => ({ d, avg: tables.get(d)!.get(n)!.avg, races: tables.get(d)!.get(n)!.races })).filter((x) => x.races >= 3);
    let k = avgs.length - 1, better = 0;
    while (k >= 0 && avgs[k].avg > me.avg) { better++; k--; }
    if (better >= 5) {
      const since = k >= 0 ? avgs[k].d : null;
      caps.push({ id: `exploit-avg-${n}`, kind: 'exploit', who: [n], weight: 6 + Math.min(better, 20) / 2 + (underdogs.includes(n) ? 5 : 0),
        text: (L) => since
          ? `Meilleur ratio de ${L(n)} (${fmtAvg(me.avg)}) depuis ${weeks(dayDiff(since, day))} (${better} sessions sans faire aussi bien).`
          : `${L(n)} signe ${fmtAvg(me.avg)} : son meilleur ratio sur une session, tout historique confondu.` });
    }
    k = avgs.length - 1; let worse = 0;
    while (k >= 0 && avgs[k].avg < me.avg) { worse++; k--; }
    if (worse >= 8 && !underdogs.includes(n)) {
      caps.push({ id: `rechute-avg-${n}`, kind: 'rechute', who: [n], weight: 5 + Math.min(worse, 20) / 3,
        text: (L) => `${L(n)} signe son pire ratio (${fmtAvg(me.avg)}) depuis ${worse} sessions.` });
    }

    // ---- première victoire (course) depuis longtemps, première session gagnée
    if (me.wins > 0) {
      let dry = 0;
      for (let i = hist.length - 1; i >= 0 && tables.get(hist[i])!.get(n)!.wins === 0; i--) dry++;
      if (dry >= 3) {
        const lastWin = hist.length - dry - 1 >= 0 ? hist[hist.length - dry - 1] : null;
        caps.push({ id: `exploit-win-${n}`, kind: 'exploit', who: [n], weight: 7 + Math.min(dry, 15) / 2 + (underdogs.includes(n) ? 6 : 0),
          text: (L) => lastWin
            ? `${L(n)} regagne une course, la première depuis ${dry} sessions (${weeks(dayDiff(lastWin, day))}).`
            : `${L(n)} gagne une course pour la première fois de son histoire au paddock.` });
      }
    }
    if (me.rank === 1) {
      let dry = 0;
      for (let i = hist.length - 1; i >= 0 && tables.get(hist[i])!.get(n)!.rank !== 1; i--) dry++;
      if (dry >= 6) caps.push({ id: `exploit-top-${n}`, kind: 'exploit', who: [n], weight: 7 + Math.min(dry, 20) / 3,
        text: (L) => dry === hist.length ? `${L(n)} termine en tête d'une session pour la première fois.` : `${L(n)} retrouve la première place du classement, une première depuis ${dry} sessions.` });
    }

    // ---- écart avec ses habitudes (10 dernières sessions)
    const ten = avgs.slice(-10);
    if (ten.length >= 5) {
      const habit = ten.reduce((a, x) => a + x.avg, 0) / ten.length;
      const d = me.avg - habit;
      if (Math.abs(d) >= 0.6) caps.push({ id: `ecart-${n}`, kind: 'ecart', who: [n], weight: 4 + Math.abs(d) * 4,
        text: (L) => `${L(n)} tourne d'habitude à ${fmtAvg(habit)} ; aujourd'hui ${fmtAvg(me.avg)}, ${d < 0 ? 'nettement au-dessus de son niveau' : 'nettement en dessous de son niveau'}.` });
    }

    // ---- anniversaire : même date (±3 jours), 1 à 4 ans plus tôt
    for (const y of [1, 2, 3, 4]) {
      const target = `${Number(day.slice(0, 4)) - y}${day.slice(4)}`;
      const near = past.filter((d) => Math.abs(dayDiff(d, target)) <= 3 && tables.get(d)!.get(n)?.races! >= 3)
        .sort((a, b) => Math.abs(dayDiff(a, target)) - Math.abs(dayDiff(b, target)))[0];
      if (!near) continue;
      const then = tables.get(near)!.get(n)!;
      // meilleur ennemi ce jour-là : celui qui a fini devant le plus souvent
      const ahead = new Map<string, number>();
      for (const r of byDay.get(near)!) {
        const i = r.p.indexOf(n);
        if (i > 0) for (const o of r.p.slice(0, i)) if (o !== 'Other') ahead.set(o, (ahead.get(o) ?? 0) + 1);
      }
      const nem = [...ahead.entries()].sort((a, b) => b[1] - a[1])[0];
      const cmp = me.avg < then.avg - 0.15 ? 'mieux' : me.avg > then.avg + 0.15 ? 'moins bien' : 'pareil';
      caps.push({ id: `anniv-${n}-${near}`, kind: 'anniversaire', who: [n, ...(nem ? [nem[0]] : [])], weight: 4 + (nem && nem[1] >= 4 ? 2 : 0) + (cmp !== 'pareil' ? 1 : 0),
        text: (L) => `Il y a ${pl(y, 'an')}, le ${fmtDate(near)}, ${L(n)} finissait ${ord(then.rank)} sur ${then.size} avec ${fmtAvg(then.avg)}${nem && nem[1] >= 3 ? `, et ${L(nem[0])} lui passait devant ${nem[1]} fois` : ''}. Aujourd'hui : ${fmtAvg(me.avg)}, ${cmp === 'pareil' ? 'presque pareil' : cmp}.` });
      break;
    }
  }

  // ---- forme sur trois mois (le « bon vin » ou son contraire)
  const mk = day.slice(0, 7);
  const monthKeys = [...new Set(days.filter((d) => d <= day).map((d) => d.slice(0, 7)))].sort();
  const lastThree = monthKeys.slice(-3);
  if (lastThree.length === 3 && lastThree[2] === mk) {
    const mAvg = (m: string, n: string) => {
      const rs = all.filter((r) => r.day.startsWith(m) && r.day <= day && r.p.includes(n));
      return rs.length >= 10 ? rs.reduce((a, r) => a + r.p.indexOf(n) + 1, 0) / rs.length : null;
    };
    for (const n of present) {
      const v = lastThree.map((m) => mAvg(m, n));
      if (v.some((x) => x === null)) continue;
      const [a, b, c] = v as number[];
      const trendUp = a > b && b > c && a - c >= 0.3, trendDown = a < b && b < c && c - a >= 0.3;
      if (trendUp || trendDown) caps.push({ id: `mois-${n}-${mk}`, kind: 'mois', who: [n], weight: 5 + Math.abs(a - c) * 3,
        text: (L) => `${L(n)} sur trois mois : ${fmtAvg(a)} en ${monthName(lastThree[0])}, ${fmtAvg(b)} en ${monthName(lastThree[1])}, ${fmtAvg(c)} en ${monthName(mk)}. ${trendUp ? 'Ça se bonifie avec le temps.' : "L'inverse du bon vin."}` });
    }
  }

  // ---- classement du jour : duel le plus serré entre deux voisins
  let tight: { a: Standing; b: Standing; gap: number } | null = null;
  for (let i = 1; i < tTable.length; i++) {
    const gap = tTable[i].avg - tTable[i - 1].avg;
    if (tTable[i].races >= 3 && tTable[i - 1].races >= 3 && (!tight || gap < tight.gap)) tight = { a: tTable[i - 1], b: tTable[i], gap };
  }
  if (tight && tight.gap <= 0.15) {
    const t = tight;
    caps.push({ id: `classement-serre-${t.a.name}-${t.b.name}`, kind: 'classement', who: [t.a.name, t.b.name], weight: 6 - t.gap * 10,
      text: (L) => t.gap < 0.005 ? `${L(t.a.name)} et ${L(t.b.name)} finissent à égalité parfaite de ratio (${fmtAvg(t.a.avg)}) : ${L(t.a.name)} passe devant au nombre de victoires.`
        : `${L(t.a.name)} finit ${ord(t.a.rank)}, juste devant ${L(t.b.name)}, pour ${fmtAvg(t.gap)} de ratio.` });
  }

  // ---- classement du mois : qui passe devant qui grâce à cette session
  const monthRaces = all.filter((r) => r.day.startsWith(mk) && r.day <= day);
  const before = periodTable(monthRaces.filter((r) => r.day < day), 10);
  const after = periodTable(monthRaces, 10);
  const prevRank = new Map(before.map((s) => [s.name, s.rank]));
  const monthTable = after.map((s) => ({ name: s.name, rank: s.rank, avg: s.avg, races: s.races, prevRank: prevRank.get(s.name) ?? null }));
  for (const s of monthTable) {
    const pr = s.prevRank;
    if (!present.includes(s.name) || pr === null || pr === s.rank) continue;
    const passed = monthTable.filter((o) => o.name !== s.name && o.prevRank !== null && (s.rank < pr ? o.prevRank < pr && o.rank > s.rank : o.prevRank > pr && o.rank < s.rank)).map((o) => o.name);
    if (!passed.length) continue;
    const up = s.rank < pr;
    caps.push({ id: `classement-mois-${s.name}-${day}`, kind: 'classement', who: [s.name, ...passed], weight: 5 + (s.rank === 1 ? 4 : 0) + passed.length,
      text: (L) => up
        ? `Au classement ${de(monthName(mk))}, ${L(s.name)} passe ${s.rank === 1 ? 'en tête' : ord(s.rank)}, devant ${andList(passed.map(L))}.`
        : `Au classement ${de(monthName(mk))}, ${L(s.name)} recule au ${ord(s.rank)} rang : ${andList(passed.map(L))} ${passed.length > 1 ? 'passent' : 'passe'} devant.` });
  }

  // ---- rivalité : un pilote finit devant son bourreau habituel
  for (const a of present) for (const b of present) {
    if (a === b) continue;
    const A = tables.get(day)!.get(a)!, B = tables.get(day)!.get(b)!;
    if (!(A.avg < B.avg) || A.races < 3 || B.races < 3) continue;
    const shared = past.filter((d) => { const t = tables.get(d)!; return (t.get(a)?.races ?? 0) >= 3 && (t.get(b)?.races ?? 0) >= 3; });
    if (shared.length < 6) continue;
    let run = 0;
    for (let i = shared.length - 1; i >= 0; i--) { const t = tables.get(shared[i])!; if (t.get(a)!.avg > t.get(b)!.avg) run++; else break; }
    if (run >= 5) caps.push({ id: `rivalite-${a}-${b}`, kind: 'rivalite', who: [a, b], weight: 6 + Math.min(run, 15) / 2,
      text: (L) => `${L(a)} finit devant ${L(b)} au classement pour la première fois depuis ${run} sessions communes.` });
  }

  // ---- outsider qui brille : un habitué du bas de tableau qui progresse ou gagne (rappel explicite)
  for (const n of underdogs) {
    const me = tables.get(day)!.get(n);
    if (!me) continue;
    if (me.rank < me.size) caps.push({ id: `outsider-${n}-${day}`, kind: 'outsider', who: [n], weight: 9,
      text: (L) => `Pour ${L(n)}, abonnement au bas de tableau suspendu : ${ord(me.rank)} sur ${me.size} aujourd'hui.` });
  }

  // Tri : intérêt, puis un peu de hasard stable pour varier d'un jour à l'autre
  caps.sort((x, y) => (y.weight + (seedOf(`${day}|${y.id}`) % 100) / 60) - (x.weight + (seedOf(`${day}|${x.id}`) % 100) / 60));

  // Variété : au plus 1 anniversaire, 2 capsules de classement, 1 tendance mensuelle, 1 capsule par pilote et par type
  const cap: Record<string, number> = { anniversaire: 1, classement: 2, mois: 1 };
  const seen = new Map<string, number>(), seenWho = new Set<string>();
  const capsules = caps.filter((c) => {
    const k = seen.get(c.kind) ?? 0;
    const w = `${c.kind}|${c.who[0] ?? ''}`;
    if (k >= (cap[c.kind] ?? 3) || seenWho.has(w)) return false;
    seen.set(c.kind, k + 1); seenWho.add(w);
    return true;
  });

  return { prevDay, daysOff, workdaysOff, underdogs, capsules, badges: opts.badges === false ? [] : dayBadges(day, all, elo), monthTable };
}

/** Badges débloqués pendant une session (regroupés par pilote et par badge). */
export function dayBadges(day: string, all: Race[], elo: EloResult): DayBadge[] {
  const upTo = all.filter((r) => r.day <= day);
  const book = computeBadges(upTo, elo);
  const m = new Map<string, DayBadge>();
  for (const e of book.events) {
    if (e.day !== day) continue;
    const def = BADGES.find((b) => b.id === e.badge);
    if (!def) continue;
    const k = `${e.badge}|${e.player}`;
    const cur = m.get(k);
    if (cur) cur.count++;
    else m.set(k, { id: def.id, name: def.name, rarity: def.rarity, player: e.player, detail: e.detail, count: 1 });
  }
  const order: Rarity[] = ['legendary', 'epic', 'rare', 'uncommon', 'common'];
  return [...m.values()].sort((a, b) => order.indexOf(a.rarity) - order.indexOf(b.rarity));
}
