import { seedOf } from './takes';
import { dayKey, fmtAvg, monthKey, parseLocal, recentRivals, standings } from './stats';
import { Race } from './types';

/**
 * Message d'accueil du jour, sur le ton du chambrage. Version sans IA : un catalogue de phrases,
 * choisies selon la situation réelle du pilote (dernière session, série, classement du mois, némésis),
 * avec un tirage qui change chaque jour. La plume de l'IA arrive au lot 3.
 */

type Ctx = {
  n: string; nem?: string; vic?: string; rank?: number; field?: number; avg?: string; days?: number;
  lastRank?: number; lastSize?: number; lasts?: number; wins?: number; streak?: number;
};

const T: Record<string, ((c: Ctx) => string)[]> = {
  absent: [
    (c) => `Tiens, ${c.n}. ${c.days} jours sans toucher une manette, on pensait que tu avais changé de jeu.`,
    (c) => `${c.n} est de retour. Les autres avaient presque oublié le goût de la victoire facile.`,
    (c) => `Bonjour ${c.n}. ${c.days} jours d'absence : on a gardé ta place, au fond de la grille.`,
    (c) => `Avis de recherche levé : ${c.n} refait surface. Reste à voir dans quel état sont les trajectoires.`,
    (c) => `${c.n}, ${c.days} jours d'absence. On a failli mettre ta photo sur une brique de lait.`,
    (c) => `Revoilà ${c.n} après ${c.days} jours. Les manettes ont changé de main, les rancunes non.`,
    (c) => `${c.n} est de retour. Le classement s'était habitué à ton absence, il va falloir lui réexpliquer.`,
    (c) => `${c.days} jours sans ${c.n} au paddock. Certains ont gagné grâce à ça, ils préfèrent ne pas en parler.`,
    (c) => `Bonjour ${c.n}. Après ${c.days} jours de pause, ton niveau est resté intact. C'est justement le problème.`,
  ],
  lastSpoon: [
    (c) => `Bonjour ${c.n}. Hier, dernier du classement. Aujourd'hui, une seule direction possible.`,
    (c) => `${c.n}, la cuillère de bois d'hier est encore chaude. Tu la ramènes ou tu la passes ?`,
    (c) => `Salut ${c.n}. ${c.lasts} fois quatrième à la dernière session. On a appelé ça un échauffement, par politesse.`,
    (c) => `${c.n}, bonne nouvelle : après la dernière session, statistiquement, ça ne peut que s'améliorer.`,
    (c) => `${c.n}, dernier à la dernière session. Rassure-toi, le classement a la mémoire courte. Pas nous.`,
    (c) => `Bonjour ${c.n}. La cuillère de bois t'attend sur ton bureau, on l'a fait graver.`,
    (c) => `Salut ${c.n}. Hier, tu as rendu service à tout le monde en finissant dernier. Aujourd'hui, essaie l'égoïsme.`,
    (c) => `${c.n}, ${c.lasts} quatrièmes places la dernière fois. Le paddock a ouvert une cellule de soutien psychologique.`,
    (c) => `Bonjour ${c.n}. Objectif du jour : ne pas faire pareil qu'hier. La barre est basse, profites-en.`,
  ],
  lastWin: [
    (c) => `Le boss de la dernière session est dans la place. Salut ${c.n}, reste modeste au moins jusqu'à 12h30.`,
    (c) => `${c.n}, premier la dernière fois. Profite, ça ne durera pas. Enfin, on espère.`,
    (c) => `Bonjour ${c.n}. ${c.wins} victoires à la dernière session : les autres ont porté plainte.`,
    (c) => `${c.n}, vainqueur de la dernière session. Ton ego a passé la nuit à grandir, on l'a entendu depuis le couloir.`,
    (c) => `Bonjour ${c.n}. Premier la dernière fois : tout le monde a coché ton nom sur sa liste noire.`,
    (c) => `Salut ${c.n}. La couronne d'hier est en location, pas en propriété. Le bail se termine ce midi.`,
    (c) => `${c.n}, dernière session gagnée. Ne t'habitue pas, le paddock déteste les dynasties.`,
  ],
  winStreak: [
    (c) => `${c.n}, ${c.streak} victoires d'affilée en cours. Quelqu'un va bien finir par te sortir de la piste.`,
    (c) => `Série de ${c.streak} victoires pour ${c.n}. Les autres demandent un contrôle technique de ta manette.`,
    (c) => `${c.n}, ${c.streak} victoires de suite. Les autres ont commencé à t'appeler « le problème ».`,
    (c) => `Bonjour ${c.n}. ${c.streak} victoires d'affilée, et une cible géante dans le dos. Bonne course.`,
    (c) => `${c.n} enchaîne ${c.streak} victoires. Le paddock étudie une loi anti-monopole.`,
  ],
  lossStreak: [
    (c) => `${c.n}, ${c.streak} dernières places de suite. Le jeu a un mode facile, tu sais.`,
    (c) => `Bonjour ${c.n}. ${c.streak} fois quatrième d'affilée : ce n'est plus une série, c'est un abonnement.`,
    (c) => `${c.n}, ${c.streak} quatrièmes places d'affilée. Même la Wii U commence à avoir de la peine.`,
    (c) => `Bonjour ${c.n}. ${c.streak} fois dernier de suite : on ne dira pas que c'est une malédiction, on le pense juste très fort.`,
    (c) => `Salut ${c.n}. Série de ${c.streak} quatrièmes places en cours. Une victoire et on te paye un café. Valable jusqu'à 2030.`,
  ],
  leader: [
    (c) => `Salut ${c.n}, leader du mois avec ${c.avg} de moyenne. Tout le monde t'attend au virage.`,
    (c) => `${c.n} en tête de la saison. Profite de la vue, la chute fait mal d'aussi haut.`,
    (c) => `Bonjour ${c.n}. Premier du mois : chaque collègue que tu croises est désormais un ennemi.`,
    (c) => `${c.n}, leader du mois (${c.avg}). Chaque sourire d'un collègue est désormais une menace.`,
    (c) => `Bonjour ${c.n}, numéro un du mois. Savoure, la chute est le sport national ici.`,
    (c) => `Salut ${c.n}. Tête du classement mensuel : tu es officiellement la cible à abattre.`,
    (c) => `${c.n} en tête du mois avec ${c.avg}. On a déjà commandé les bananes avec ton nom dessus.`,
  ],
  bottom: [
    (c) => `${c.n}, ${c.rank}e sur ${c.field} ce mois-ci. Il reste quelques jours pour sauver l'honneur.`,
    (c) => `Bonjour ${c.n}. Lanterne rouge du mois, mais c'est toi qui éclaires le chemin des autres.`,
    (c) => `Salut ${c.n}. Au classement du mois, il n'y a plus personne derrière toi. Regarde devant, c'est joli.`,
    (c) => `${c.n}, dernier du mois. On ne dit pas « mauvais », on dit « en pleine construction ».`,
    (c) => `Bonjour ${c.n}. ${c.rank}e sur ${c.field} ce mois-ci : le fond du classement te remercie pour ta fidélité.`,
    (c) => `Salut ${c.n}. Au classement mensuel, tu sers de référence : tout le monde se compare à toi pour se rassurer.`,
    (c) => `${c.n}, bas de tableau du mois. Vois le bon côté : impossible de tomber plus bas. En théorie.`,
  ],
  nemesis: [
    (c) => `Bonjour ${c.n}. ${c.nem} sera peut-être là aujourd'hui. Respire. Ça va bien se passer. Ou pas.`,
    (c) => `${c.n}, petit rappel : ${c.nem} te colle dans le rétro ces derniers temps. Aujourd'hui, c'est le jour. Peut-être.`,
    (c) => `Salut ${c.n}. ${c.nem} a demandé si tu jouais ce midi. Ça avait l'air de lui faire très plaisir.`,
    (c) => `${c.n}, ${c.nem} est dans les parages. Respire par le ventre, pense à des choses positives, et prie.`,
    (c) => `Bonjour ${c.n}. ${c.nem} t'a encore battu récemment. Aujourd'hui, la vengeance est un plat qui se mange en kart.`,
    (c) => `Salut ${c.n}. ${c.nem} a demandé ton planning de la semaine. Pour s'organiser, paraît-il. Pour t'humilier, a-t-on compris.`,
  ],
  victim: [
    (c) => `Bonjour ${c.n}. ${c.vic} est dans le coin. Petite faveur : laisse-lui une course aujourd'hui.`,
    (c) => `${c.n}, ${c.vic} a encore fait des cauchemars cette nuit. Devine de qui.`,
    (c) => `${c.n}, ${c.vic} sera peut-être là. Sois clément, c'est moins drôle quand il n'y a plus de résistance.`,
    (c) => `Bonjour ${c.n}. ${c.vic} a changé de manette pour échapper à ton emprise. Ça ne marchera pas.`,
    (c) => `Salut ${c.n}. ${c.vic} t'a vu arriver ce matin et a soudain eu une réunion à midi.`,
  ],
  monthAvg: [
    (c) => `Bonjour ${c.n}. Ta moyenne du mois est de ${c.avg}. On ne juge pas. Enfin, un peu.`,
    (c) => `${c.n}, ${c.rank}e du mois avec ${c.avg} de moyenne. Ni honte ni gloire, juste du kart.`,
    (c) => `${c.n}, ${c.avg} de moyenne ce mois-ci. Le genre de chiffre qu'on n'affiche pas sur son CV.`,
    (c) => `Bonjour ${c.n}. ${c.rank}e du mois (${c.avg}) : pile au milieu, là où personne ne regarde.`,
    (c) => `Salut ${c.n}. Moyenne du mois : ${c.avg}. Ni bon, ni mauvais : beige.`,
  ],
  generic: [
    (c) => `Bonjour ${c.n}, bon, qu'est-ce qui va encore t'arriver aujourd'hui ?`,
    (c) => `Salut ${c.n}. Les feux passent au vert à midi. Ton talent, lui, on attend toujours.`,
    (c) => `${c.n}, rappel du règlement : la ligne d'arrivée est devant, pas dans le décor.`,
    (c) => `Hello ${c.n}. Aujourd'hui, objectif simple : finir devant au moins une personne.`,
    (c) => `${c.n}, la météo du jour : grand soleil sur la piste, brouillard sur tes trajectoires.`,
    (c) => `Bonjour ${c.n}. On a vérifié, ta manette fonctionne très bien. Le problème est ailleurs.`,
    (c) => `Salut ${c.n}. Nuit reposante ? Tant mieux, parce que ce midi tes adversaires sont bien réveillés.`,
    (c) => `${c.n}, petit conseil du paddock : cette fois, essaie de tourner dans le même sens que les autres.`,
    (c) => `Bonjour ${c.n}. Les stats disent que tu peux gagner aujourd'hui. Les stats mentent souvent.`,
    (c) => `Salut ${c.n}. Il paraît que le premier virage est le plus dangereux. Pour toi, c'est tous.`,
    (c) => `${c.n}, aujourd'hui tu joues pour l'honneur. Celui qui reste, en tout cas.`,
    (c) => `Bonjour ${c.n}. Les manettes sont chargées, ton excuse du jour aussi ?`,
    (c) => `${c.n}, le paddock a parié sur toi ce midi. Il a parié contre, mais il a parié.`,
    (c) => `Salut ${c.n}. Aujourd'hui, essaie de gagner au moins une course. Ou de faire semblant d'avoir essayé.`,
    (c) => `Bonjour ${c.n}. Rappel : les bananes, on les lance. On ne roule pas dessus volontairement.`,
    (c) => `${c.n}, objectif du jour : finir devant quelqu'un qui n'est pas en train de manger.`,
    (c) => `Bonjour ${c.n}. Ta réputation te précède. Pas forcément dans le bon sens.`,
    (c) => `Salut ${c.n}. On a mis un peu d'huile dans les virages, pour pimenter. Non, c'est faux. Ou pas.`,
    (c) => `${c.n}, rappel amical : la carapace rouge ne vise pas le décor, même si chez toi elle a pris le pli.`,
    (c) => `Bonjour ${c.n}. Le paddock croit en toi. C'est une figure de style.`,
    (c) => `Salut ${c.n}. Aujourd'hui, la victoire est possible. Elle est juste très, très loin.`,
    (c) => `${c.n}, ta place sur la grille est réservée. Le podium, c'est plus compliqué.`,
    (c) => `Bonjour ${c.n}. Si tu perds ce midi, sache que ce n'est pas personnel. Enfin, si, un peu.`,
    (c) => `Salut ${c.n}. Les autres ont révisé les raccourcis. Toi, tu as révisé les excuses ?`,
    (c) => `${c.n}, petit rappel : le volant ne se tient pas avec les dents, même dans les moments de stress.`,
    (c) => `Bonjour ${c.n}. Météo du midi : risque élevé de carapaces bleues, surtout pour toi.`,
    (c) => `Salut ${c.n}. On ne te demande pas de gagner. On te demande de rendre ça intéressant.`,
    (c) => `${c.n}, aujourd'hui tu as rendez-vous avec la gloire. Elle a prévenu qu'elle serait en retard. Voire absente.`,
    (c) => `Bonjour ${c.n}. Bonne nouvelle : le paddock est un lieu bienveillant. Mauvaise nouvelle : c'est un mensonge.`,
    (c) => `Salut ${c.n}. Les statistiques te donnent une chance sur quatre. Elles sont généreuses ce matin.`,
    (c) => `${c.n}, la piste ne pardonne pas. Les collègues encore moins.`,
  ],
};

export function greeting(name: string, display: string, races: Race[], now = new Date()): string {
  const today = dayKey(now);
  const seed = seedOf('hello' + name + today);
  const mine = races.filter((r) => r.p.includes(name));
  const c: Ctx = { n: display };
  const pool: string[] = [];

  if (mine.length) {
    const lastDay = mine.at(-1)!.day;
    c.days = Math.round((parseLocal(today).getTime() - parseLocal(lastDay).getTime()) / 864e5);
    // dernière session jouée (avant aujourd'hui de préférence)
    const prevDay = [...new Set(mine.map((r) => r.day))].filter((d) => d < today).at(-1);
    if (prevDay) {
      const table = standings(races.filter((r) => r.day === prevDay));
      const me = table.find((t) => t.name === name);
      if (me && table.length >= 3) {
        c.lastRank = me.rank; c.lastSize = table.length; c.lasts = me.places[3]; c.wins = me.wins;
        if (me.rank === table.length && me.races >= 4) pool.push('lastSpoon', 'lastSpoon');
        if (me.rank === 1 && me.races >= 4) pool.push('lastWin', 'lastWin');
      }
    }
    // série en cours
    let win = 0, loss = 0;
    for (let i = mine.length - 1; i >= 0; i--) { if (mine[i].p[0] === name) win++; else break; }
    for (let i = mine.length - 1; i >= 0; i--) { if (mine[i].p[3] === name) loss++; else break; }
    if (win >= 3) { c.streak = win; pool.push('winStreak', 'winStreak', 'winStreak'); }
    if (loss >= 3) { c.streak = loss; pool.push('lossStreak', 'lossStreak', 'lossStreak'); }
    // classement du mois
    const month = standings(races.filter((r) => monthKey(r.day) === monthKey(today))).filter((s) => s.races >= 5);
    const m = month.find((s) => s.name === name);
    if (m) {
      c.rank = m.rank; c.field = month.length; c.avg = fmtAvg(m.avg);
      pool.push('monthAvg');
      if (m.rank === 1) pool.push('leader', 'leader');
      if (m.rank === month.length && month.length >= 4) pool.push('bottom', 'bottom');
    }
    // rivalités
    // rivalités du moment : sur les dernières courses du pilote
    const { nemesis: nem, victim: vic } = recentRivals(races, name);
    if (nem && nem.pct < 0.45) { c.nem = nem.opp; pool.push('nemesis'); }
    if (vic && vic.pct > 0.6) { c.vic = vic.opp; pool.push('victim'); }
    if (c.days >= 14) pool.unshift('absent', 'absent', 'absent', 'absent');
  }
  // toujours une part de phrases génériques, pour varier d'un jour à l'autre
  pool.push('generic', 'generic', 'generic');

  const bucket = pool[seed % pool.length];
  const list = T[bucket];
  return list[seedOf('pick' + name + today + bucket) % list.length](c);
}
