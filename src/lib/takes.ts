import { fmtAvg, standings } from './stats';
import { Race } from './types';

/**
 * Règle structurée d'un Take : ce que l'IA produit à partir du texte libre.
 * « Moyenne » = place moyenne sur la session (1 = toujours premier, 4 = toujours dernier).
 * « Classement » = classement général de la session (trié par moyenne), comme dans le débrief.
 */
export type SimpleRule =
  | { kind: 'duel'; a: string; b: string; m?: number }           // a finit devant b (moyenne), avec au moins m d'écart si m
  | { kind: 'avg-better'; p: string; x: number }                 // moyenne de p < x
  | { kind: 'avg-worse'; p: string; x: number }                  // moyenne de p > x
  | { kind: 'avg-range'; p: string; min: number; max: number }  // min ≤ moyenne de p ≤ max
  | { kind: 'wins-min'; p: string; n: number }                   // au moins n victoires
  | { kind: 'no-win'; p: string }                                // aucune victoire
  | { kind: 'best-of-day'; p: string }                           // meilleur du jour
  | { kind: 'win-streak'; p: string; n: number }                 // n victoires d'affilée dans la session
  | { kind: 'rank'; p: string; from: 'top' | 'bottom'; min: number; max: number } // place au classement général (depuis le haut ou le bas)
  | { kind: 'count'; p: string; places: number[]; op: 'min' | 'max'; n: number; pct?: boolean } // nb (ou %) de courses finies à ces places
  | { kind: 'h2h'; a: string; b: string; n: number }             // a devant b dans au moins n courses jouées ensemble
  | { kind: 'volume'; n: number };                               // au moins n courses dans la session

/** Double take : toutes les conditions doivent passer (cote plus grosse). */
export type ComboRule = { kind: 'all'; rules: SimpleRule[] };
export type TakeRule = SimpleRule | ComboRule;

export type TakeOutcome = 'won' | 'lost' | 'void';

export const MAX_LEGS = 2;

export const RULE_KINDS: { kind: SimpleRule['kind']; label: string }[] = [
  { kind: 'duel', label: 'Duel : X finit devant Y' },
  { kind: 'avg-better', label: 'Moyenne meilleure que…' },
  { kind: 'avg-worse', label: 'Moyenne moins bonne que…' },
  { kind: 'avg-range', label: 'Moyenne comprise entre…' },
  { kind: 'wins-min', label: 'Au moins N victoires' },
  { kind: 'no-win', label: 'Aucune victoire' },
  { kind: 'best-of-day', label: 'Meilleur du jour' },
  { kind: 'win-streak', label: 'Série de victoires' },
  { kind: 'rank', label: 'Place au classement général' },
  { kind: 'count', label: 'Nombre de courses à une place' },
  { kind: 'h2h', label: 'Devant Y dans N courses' },
  { kind: 'volume', label: 'Nombre de courses' },
];

const ord = (n: number) => (n === 1 ? '1re' : `${n}e`);
const placesTxt = (ps: number[]) => {
  const s = [...ps].sort();
  if (s.length === 1) return `${ord(s[0])}`;
  return `${s.slice(0, -1).map(ord).join(', ')} ou ${ord(s.at(-1)!)}`;
};

/** Phrase lisible de la règle ; `L` traduit un nom interne en pseudo affiché (par défaut, le nom tel quel). */
export function ruleLabel(r: TakeRule, L: (name: string) => string = (n) => n): string {
  switch (r.kind) {
    case 'all': return r.rules.map((x) => ruleLabel(x, L)).join(' ET ');
    case 'duel': return r.m ? `${L(r.a)} finit devant ${L(r.b)} avec au moins ${fmtAvg(r.m)} d'écart de moyenne` : `${L(r.a)} finit devant ${L(r.b)}`;
    case 'avg-better': return `${L(r.p)} fait mieux que ${fmtAvg(r.x)} de moyenne`;
    case 'avg-worse': return `${L(r.p)} fait moins bien que ${fmtAvg(r.x)} de moyenne`;
    case 'avg-range': return `${L(r.p)} termine entre ${fmtAvg(r.min)} et ${fmtAvg(r.max)} de moyenne`;
    case 'wins-min': return `${L(r.p)} gagne au moins ${r.n} course${r.n > 1 ? 's' : ''}`;
    case 'no-win': return `${L(r.p)} ne gagne aucune course`;
    case 'best-of-day': return `${L(r.p)} termine meilleur du jour`;
    case 'win-streak': return `${L(r.p)} enchaîne ${r.n} victoires d'affilée`;
    case 'volume': return `Au moins ${r.n} courses dans la session`;
    case 'h2h': return `${L(r.a)} finit devant ${L(r.b)} dans au moins ${r.n} course${r.n > 1 ? 's' : ''}`;
    case 'count': {
      const q = r.op === 'min' ? 'au moins' : 'au plus';
      return r.pct
        ? `${L(r.p)} finit ${placesTxt(r.places)} dans ${q} ${r.n} % de ses courses`
        : `${L(r.p)} finit ${q} ${r.n} fois ${placesTxt(r.places)}`;
    }
    case 'rank': {
      const p = L(r.p);
      if (r.from === 'bottom') {
        if (r.min === 1 && r.max === 1) return `${p} termine dernier du classement`;
        if (r.min === 2 && r.max === 2) return `${p} termine avant-dernier du classement`;
        if (r.min === 1) return `${p} termine dans les ${r.max} derniers du classement`;
        return `${p} termine entre la ${ord(r.min)} et la ${ord(r.max)} place en partant du bas`;
      }
      if (r.min === r.max) return `${p} termine ${ord(r.min)} du classement`;
      if (r.min === 1) return `${p} termine dans le top ${r.max} du classement`;
      if (r.max >= 99) return `${p} ne termine pas dans le top ${r.min - 1} du classement`;
      return `${p} termine entre la ${ord(r.min)} et la ${ord(r.max)} place du classement`;
    }
  }
}

export const legsOf = (r: TakeRule): SimpleRule[] => (r.kind === 'all' ? r.rules : [r]);

export const rulePlayers = (r: TakeRule): string[] => [...new Set(legsOf(r).flatMap((x) =>
  x.kind === 'duel' || x.kind === 'h2h' ? [x.a, x.b] : x.kind === 'volume' ? [] : [x.p]))];

const MIN_RACES = 3;

function resolveOne(rule: SimpleRule, dayRaces: Race[]): TakeOutcome {
  if (rule.kind === 'volume') return dayRaces.length >= rule.n ? 'won' : 'lost';
  const table = standings(dayRaces).filter((t) => t.name !== 'Other');
  const row = (n: string) => table.find((t) => t.name === n);
  for (const n of rulePlayers(rule)) if ((row(n)?.races ?? 0) < MIN_RACES) return 'void';
  const ok = (b: boolean): TakeOutcome => (b ? 'won' : 'lost');
  const eps = 1e-9;
  switch (rule.kind) {
    case 'duel': { const d = row(rule.b)!.avg - row(rule.a)!.avg; return ok(rule.m ? d >= rule.m - eps : d > 0); }
    case 'avg-better': return ok(row(rule.p)!.avg < rule.x);
    case 'avg-worse': return ok(row(rule.p)!.avg > rule.x);
    case 'avg-range': { const v = row(rule.p)!.avg; return ok(v >= rule.min - eps && v <= rule.max + eps); }
    case 'wins-min': return ok(row(rule.p)!.wins >= rule.n);
    case 'no-win': return ok(row(rule.p)!.wins === 0);
    case 'best-of-day': return ok(table[0].name === rule.p);
    case 'win-streak': {
      let run = 0, bestRun = 0;
      for (const r of dayRaces) { if (!r.p.includes(rule.p)) continue; run = r.p[0] === rule.p ? run + 1 : 0; bestRun = Math.max(bestRun, run); }
      return ok(bestRun >= rule.n);
    }
    case 'rank': {
      const i = table.findIndex((t) => t.name === rule.p);
      const pos = rule.from === 'top' ? i + 1 : table.length - i;
      return ok(pos >= rule.min && pos <= rule.max);
    }
    case 'count': {
      const s = row(rule.p)!;
      const k = rule.places.reduce((a, pl) => a + (s.places[pl - 1] ?? 0), 0);
      const v = rule.pct ? (k / s.races) * 100 : k;
      return ok(rule.op === 'min' ? v >= rule.n - eps : v <= rule.n + eps);
    }
    case 'h2h': {
      let shared = 0, ahead = 0;
      for (const r of dayRaces) {
        const ia = r.p.indexOf(rule.a), ib = r.p.indexOf(rule.b);
        if (ia < 0 || ib < 0) continue;
        shared++; if (ia < ib) ahead++;
      }
      return shared ? ok(ahead >= rule.n) : 'void';
    }
  }
}

/** Résolution déterministe sur les courses de la session (sans IA). Double take : une condition ratée suffit à perdre. */
export function resolveTake(rule: TakeRule, dayRaces: Race[]): TakeOutcome {
  if (!dayRaces.length) return 'void';
  const outs = legsOf(rule).map((x) => resolveOne(x, dayRaces));
  if (outs.includes('lost')) return 'lost';
  if (outs.includes('void')) return 'void';
  return 'won';
}

// ------------------------------------------------------------ cote par simulation

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Probabilité estimée : on rejoue la session N fois. À chaque course, 4 pilotes tirés parmi les présents
 * (avec rotation des manettes), ordre tiré selon les cotes (modèle de Plackett-Luce calé sur l'Elo).
 */
export function estimateProbability(rule: TakeRule, lineup: string[], ratings: Map<string, number>, racesPerSession: number, sims = 1200, seed = 1): number {
  const rnd = mulberry32(seed);
  const players = [...new Set([...lineup, ...rulePlayers(rule)])];
  if (players.length < 4) return 0.5;
  const strength = new Map(players.map((p) => [p, 10 ** ((ratings.get(p) ?? 1500) / 400)]));
  let won = 0, counted = 0;
  for (let s = 0; s < sims; s++) {
    const nRaces = Math.max(3, Math.round(racesPerSession + (rnd() - 0.5) * racesPerSession * 0.6));
    const sim: Race[] = [];
    for (let k = 0; k < nRaces; k++) {
      const pool = [...players];
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      const seat = pool.slice(0, 4);
      const order: string[] = [];
      while (seat.length) {
        const tot = seat.reduce((a, p) => a + strength.get(p)!, 0);
        let x = rnd() * tot, idx = 0;
        while ((x -= strength.get(seat[idx])!) > 0 && idx < seat.length - 1) idx++;
        order.push(seat.splice(idx, 1)[0]);
      }
      sim.push({ id: k, ts: new Date(0), iso: '', day: 'sim', p: order as Race['p'], src: 'app' });
    }
    const out = resolveTake(rule, sim);
    if (out === 'void') continue;
    counted++; if (out === 'won') won++;
  }
  return counted ? won / counted : 0.5;
}

/** Plafond de gain : 100 points pour un Take simple, 200 pour un double take. */
export const pointsCap = (rule?: TakeRule | null) => (rule?.kind === 'all' ? 200 : 100);

/** Gain si le Take passe : 10 ÷ probabilité, plafonné (100 simple, 200 double). */
export const pointsFor = (p: number, rule?: TakeRule | null) => Math.min(pointsCap(rule), Math.max(10, Math.round(10 / Math.max(p, 0.01))));
