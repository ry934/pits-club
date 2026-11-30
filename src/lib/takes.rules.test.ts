import { describe, expect, it } from 'vitest';
import { estimateProbability, pointsFor, resolveTake, ruleLabel, TakeRule } from './takes';
import { cleanStory, matchPlayer, takePrompt, TAKE_EXAMPLES, validateRule } from './bot/server';
import { Race } from './types';

const mk = (rows: string[][]): Race[] => rows.map((p, id) => ({ id, ts: new Date(0), iso: '', day: 'd', p: p as Race['p'], src: 'app' }));
// Moyennes : A 1,25 · B 2,25 · C 2,75 · D 3,75 (A devant B 4 fois sur 4)
const day = mk([['A', 'B', 'C', 'D'], ['A', 'C', 'B', 'D'], ['A', 'B', 'C', 'D'], ['A', 'B', 'D', 'C']]);

describe('nouvelles règles de Takes', () => {
  it('classement général depuis le haut et depuis le bas', () => {
    expect(resolveTake({ kind: 'rank', p: 'C', from: 'bottom', min: 2, max: 2 }, day)).toBe('won');   // avant-dernier
    expect(resolveTake({ kind: 'rank', p: 'D', from: 'bottom', min: 1, max: 1 }, day)).toBe('won');   // dernier
    expect(resolveTake({ kind: 'rank', p: 'A', from: 'top', min: 2, max: 99 }, day)).toBe('lost');    // « pas premier »
    expect(resolveTake({ kind: 'rank', p: 'B', from: 'top', min: 1, max: 2 }, day)).toBe('won');      // top 2
  });
  it('écart de moyenne, fourchette, compte de places, duel en nombre de courses', () => {
    expect(resolveTake({ kind: 'duel', a: 'A', b: 'C', m: 1 }, day)).toBe('won');
    expect(resolveTake({ kind: 'duel', a: 'A', b: 'B', m: 1.5 }, day)).toBe('lost');
    expect(resolveTake({ kind: 'avg-range', p: 'B', min: 2, max: 2.5 }, day)).toBe('won');
    expect(resolveTake({ kind: 'count', p: 'D', places: [4], op: 'min', n: 3 }, day)).toBe('won');
    expect(resolveTake({ kind: 'count', p: 'A', places: [1], op: 'max', n: 1 }, day)).toBe('lost');
    expect(resolveTake({ kind: 'count', p: 'C', places: [3, 4], op: 'min', n: 51, pct: true }, day)).toBe('won');
    expect(resolveTake({ kind: 'h2h', a: 'A', b: 'B', n: 4 }, day)).toBe('won');
  });
  it('double take : les deux doivent passer, cote plafonnée à 200', () => {
    const both: TakeRule = { kind: 'all', rules: [{ kind: 'best-of-day', p: 'A' }, { kind: 'avg-worse', p: 'D', x: 3 }] };
    const half: TakeRule = { kind: 'all', rules: [{ kind: 'best-of-day', p: 'A' }, { kind: 'avg-worse', p: 'D', x: 3.9 }] };
    expect(resolveTake(both, day)).toBe('won');
    expect(resolveTake(half, day)).toBe('lost');
    expect(ruleLabel(both)).toContain(' ET ');
    expect(pointsFor(0.06, both)).toBe(167);
    expect(pointsFor(0.06)).toBe(100);
    const ratings = new Map([['A', 1600], ['B', 1500], ['C', 1500], ['D', 1400]]);
    const p1 = estimateProbability({ kind: 'best-of-day', p: 'B' }, ['A', 'B', 'C', 'D'], ratings, 10, 600, 3);
    const p2 = estimateProbability({ kind: 'all', rules: [{ kind: 'best-of-day', p: 'B' }, { kind: 'duel', a: 'C', b: 'A' }] }, ['A', 'B', 'C', 'D'], ratings, 10, 600, 3);
    expect(p2).toBeLessThan(p1);
  });
});

describe('lecture des Takes', () => {
  const names = ['Bap2', 'Camille', 'Charlie', 'Romaing', 'Ayann', 'Roro', 'Louane', 'Paul', 'Cyp'];
  const al = { Bap2: ['Bapilote', 'Bap'], Camille: ['Camtar', 'Cam'], Charlie: ['Bill'], Romaing: ['Grominou', 'Rom'], Ayann: ['Zay'], Roro: ['RoroDelRoro'], Louane: ['loulou'] };
  it('les exemples du prompt sont tous des règles valides', () => {
    for (const [, , r] of TAKE_EXAMPLES) expect(validateRule(JSON.parse(r), names, al), r).not.toBeNull();
  });
  it('double take validé, triple refusé, nom inconnu remonté', () => {
    const r = validateRule({ kind: 'all', rules: [{ kind: 'duel', a: 'Cam', b: 'Bap' }, { kind: 'duel', a: 'Cam', b: 'Roro' }] }, names, al);
    expect(r?.kind).toBe('all');
    expect(validateRule({ kind: 'all', rules: [{ kind: 'no-win', p: 'Bap' }, { kind: 'no-win', p: 'Zay' }, { kind: 'no-win', p: 'Rom' }] }, names, al)).toBeNull();
    const unknown: string[] = [];
    expect(validateRule({ kind: 'no-win', p: 'Le Cypou' }, names, al, unknown)).toBeNull();
    expect(unknown).toEqual(['Le Cypou']);
    expect(matchPlayer('Bapilote 🦊', names, { Bap2: ['Bapilote 🦊'] })).toBe('Bap2');
  });
  it('le prompt contient les précisions de l’auteur', () => {
    expect(takePrompt('Cypou à la ramasse', 'Roro', [{ name: 'Cyp', display: 'Cyp' }], { Cypou: 'Cyp' }).system).toContain('« Cypou » désigne le pilote Cyp');
  });
  it('un récit coupé n’est jamais publié', () => {
    expect(cleanStory("quant six victoires sur dix avec une insolence remarquable. Pendant que Grominou observait")).toBeNull();
    expect(cleanStory("Grominou a transformé le circuit en propriété privée. Pendant ce temps, loulou s'est découvert une passion pour le bas-c")).toBeNull();
    expect(cleanStory('Grominou a transformé le circuit en propriété privée, et personne ne l’a vu venir.')).not.toBeNull();
  });
});

import { fixRatioDirection } from './bot/server';
import { computeBadges } from './badges';
import { computeElo } from './stats';
describe('symboles et Ratio Pi', () => {
  it('« > » et « < » imposent le sens de la moyenne', () => {
    expect(fixRatioDirection("Bap' termine à un ratio >2,4", { kind: 'avg-better', p: 'Bap2', x: 2.4 })).toEqual({ kind: 'avg-worse', p: 'Bap2', x: 2.4 });
    expect(fixRatioDirection('Cam ratio < 2.20', { kind: 'avg-worse', p: 'Camille', x: 2.2 })).toEqual({ kind: 'avg-better', p: 'Camille', x: 2.2 });
    expect(fixRatioDirection('Bap c’est ratio supérieur à 2,50 ce midi', { kind: 'avg-better', p: 'Bap2', x: 2.5 }).kind).toBe('avg-worse');
    expect(fixRatioDirection('Rom ≥ 2,5', { kind: 'avg-better', p: 'Romaing', x: 2.5 }).kind).toBe('avg-worse');
    expect(fixRatioDirection('Je fais sub 2,20', { kind: 'avg-better', p: 'Romaing', x: 2.2 }).kind).toBe('avg-better');
  });
  it('Ratio Pi : 22 places en 7 courses = 3,14', () => {
    // P : 4+4+4+4+3+2+1 = 22 places en 7 courses → 3,142…
    const rows = [['A', 'B', 'C', 'P'], ['A', 'B', 'C', 'P'], ['A', 'B', 'C', 'P'], ['A', 'B', 'C', 'P'], ['A', 'B', 'P', 'C'], ['A', 'P', 'B', 'C'], ['P', 'A', 'B', 'C']];
    const rs: Race[] = rows.map((p, id) => ({ id, ts: new Date(2026, 10, 27, 13, id), iso: `2026-11-27T13:0${id}:00`, day: '2026-11-27', p: p as Race['p'], src: 'app' }));
    const book = computeBadges(rs, computeElo(rs));
    expect(book.events.some((e) => e.badge === 'ratio-pi' && e.player === 'P')).toBe(true);
  });
});
