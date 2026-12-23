import { describe, expect, it } from 'vitest';
import seed from '../../data/seed.json';
import { cleanRaces, computeElo } from '../stats';
import { sessionFacts } from './facts';
import { buildDebrief } from './messages';
import { buildMonthly, lastWorkdayOfMonth, monthFacts } from './monthly';
import { aiStoryPrompt } from './server';

const raw = (seed.races as string[][]).map(([ts, a, b, c, d, s]) => ({ ts, p: [a, b, c, d] as [string, string, string, string], src: (s === 'a' ? 'archive' : 'form') as 'archive' | 'form' }));
const { races } = cleanRaces(raw);
const elo = computeElo(races);
const o = { tone: 'piquant' as const, appUrl: 'https://x', label: (n: string) => n, optout: [], recent: [], includeTakes: true };

describe('mémoire du paddock', () => {
  it('le débrief cite l’historique, les badges et ménage les habitués de la dernière place', () => {
    const f = sessionFacts('2026-10-14', races, elo, [], true)!;
    expect(f.history!.underdogs).toContain('Louane');
    expect(f.history!.capsules.length).toBeGreaterThan(2);
    const m = buildDebrief(f, o);
    expect(m.text).toContain('*Badges débloqués*');
    expect(m.text).not.toMatch(/undefined|NaN|null/);
    const facts = JSON.parse(aiStoryPrompt(f, o).user.replace(/^[^{]+/, ''));
    expect(facts.memoire.length).toBeGreaterThan(0);
    expect(facts.a_encourager).toContain('Louane');
    expect(facts.classement_du_mois.length).toBeGreaterThan(0);
  });
  it('retour après une pause', () => {
    const f = sessionFacts('2026-03-10', races, elo, [], true)!;
    expect(f.history!.daysOff).toBe(7);
    expect(buildDebrief(f, o).meta.ids.some((id) => id.startsWith('rt-'))).toBe(true);
  });
});

describe('débrief du mois', () => {
  it('classement mensuel, évolutions et badges', () => {
    const mf = monthFacts('2026-09', races, elo)!;
    expect(mf.table[0].name).toBe('Charlie');
    const m = buildMonthly(mf, o);
    expect(m.text).toContain('Classement de septembre');
    expect(m.text).toContain('Badges du mois');
    expect(m.text).not.toMatch(/undefined|NaN|null/);
  });
  it('dernier jour ouvré du mois', () => {
    expect(lastWorkdayOfMonth('2026-12-10')).toBe('2026-12-31');
    expect(lastWorkdayOfMonth('2027-01-05')).toBe('2027-01-29');
  });
});
