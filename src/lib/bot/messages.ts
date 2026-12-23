import { fmtAvg, fmtDuration, fmtTime } from '../stats';
import { seedOf } from '../takes';
import { SessionFacts, TakeVerdict } from './facts';
import { Capsule } from './history';

/**
 * Bibliothèque de phrases du bot Slack. Chaque message est assemblé à partir de plusieurs « passages »
 * (ouverture, vainqueur, lanterne rouge, fait marquant, Takes, conclusion), chacun tiré parmi des variantes
 * qui collent à la session réelle. Les phrases utilisées récemment sont écartées pour éviter les redites.
 */

export type BotTone = 'sobre' | 'taquin' | 'piquant';

export type BotOptions = {
  tone: BotTone;
  appUrl: string;
  label: (name: string) => string;       // nom affiché (pseudo si choisi)
  optout: string[];                       // jamais chambrés nommément
  recent: string[];                       // identifiants de phrases déjà utilisées récemment
  includeTakes: boolean;
  salt?: string;                          // pour forcer un autre tirage (aperçu « autre version »)
};

export type SlackMessage = { text: string; blocks: unknown[]; meta: { kind: string; ids: string[]; pen: 'library' | 'ai'; ai_error?: string } };

type Ctx = SessionFacts & { o: BotOptions; L: (n: string) => string; roastable: (n: string) => boolean; underdog: (n: string) => boolean };
type Variant = { id: string; tones?: BotTone[]; t: (c: Ctx) => string | null };

const TAQ: BotTone[] = ['taquin', 'piquant'];
const ALL: BotTone[] = ['sobre', 'taquin', 'piquant'];
const pl = (n: number, one: string, many = one + 's') => `${n} ${n > 1 ? many : one}`;

// ------------------------------------------------------------------ ouvertures

const OPEN: Record<SessionFacts['scenario'] | 'any' | 'sobre', Variant[]> = {
  domination: [
    { id: 'o-dom-1', t: (c) => `Waouh. Waouh, waouh, waouh. Mais que s'est-il passé ce midi ? ${c.L(c.mvp.name)} a roulé sur tout le monde, et cette fois personne ne pourra accuser la manette.` },
    { id: 'o-dom-2', t: (c) => `Il y a des sessions de kart. Et il y a les sessions où ${c.L(c.mvp.name)} décide que les autres sont des plots de signalisation. Aujourd'hui, c'était la deuxième catégorie.` },
    { id: 'o-dom-3', t: (c) => `Communiqué officiel : ${c.L(c.mvp.name)} a confisqué la session. Les autres pilotes sont priés de récupérer leur dignité à l'accueil.` },
    { id: 'o-dom-4', t: (c) => `On avait prévu un Grand Prix, on a eu un récital. Soliste : ${c.L(c.mvp.name)}. Figurants : tous les autres.` },
    { id: 'o-dom-5', t: () => `Ce midi, la course était passionnante. Pour la deuxième place.` },
    { id: 'o-dom-6', t: (c) => `${c.L(c.mvp.name)} a gagné ${c.mvp.wins} courses sur ${c.mvp.races}. À ce niveau, ce n'est plus du kart, c'est une démonstration commerciale.` },
    { id: 'o-dom-7', t: (c) => `Bulletin d'information : ${c.L(c.mvp.name)} a gagné. Encore. Les autres pilotes ont été aperçus en train de négocier une garde alternée avec la deuxième place.` },
    { id: 'o-dom-8', t: (c) => `${c.L(c.mvp.name)} n'a pas joué au kart ce midi, ${c.L(c.mvp.name)} a fait un stage de management : montrer la voie, puis regarder les autres se perdre.` },
    { id: 'o-dom-9', tones: TAQ, t: (c) => `Il paraît que la concurrence stimule l'excellence. Ce midi, la concurrence a surtout stimulé l'ego de ${c.L(c.mvp.name)}.` },
    { id: 'o-dom-10', tones: TAQ, t: (c) => `On a cherché un suspense dans cette session. On a retourné la salle. Rien. ${c.L(c.mvp.name)} l'avait mis dans sa poche avec le reste.` },
    { id: 'o-dom-11', t: (c) => `${c.mvp.wins} victoires pour ${c.L(c.mvp.name)}. Les autres se sont partagé les miettes, et même les miettes avaient l'air gênées.` },
    { id: 'o-dom-12', tones: TAQ, t: (c) => `Si la session était un film, ${c.L(c.mvp.name)} aurait le rôle principal, la réalisation et la musique. Les autres sont crédités en « passants ».` },
    { id: 'o-dom-13', tones: ['piquant'], t: (c) => `${c.L(c.mvp.name)} a écrasé la session avec la délicatesse d'un rouleau compresseur qui aurait pris des cours de mépris.` },
    { id: 'o-dom-14', t: (c) => `Ce midi, il y avait une course pour la victoire, réglée en trente secondes par ${c.L(c.mvp.name)}, et une autre pour l'honneur, toujours en cours.` },
    { id: 'o-dom-15', tones: ['piquant'], t: (c) => `${c.L(c.mvp.name)} a gagné tellement souvent que la Wii U a demandé si c'était un bug ou une provocation.` },
    { id: 'o-dom-16', tones: TAQ, t: (c) => `Démonstration de force de ${c.L(c.mvp.name)}. Les adversaires ont été traités avec le respect qu'on doit aux cônes de chantier.` },
    { id: 'o-dom-17', t: (c) => `Le paddock tient à rappeler que gagner ${c.mvp.wins} courses sur ${c.mvp.races} n'est pas illégal. Juste profondément agaçant.` },
    { id: 'o-dom-18', tones: ['piquant'], t: (c) => `${c.L(c.mvp.name)} a passé la session à doubler des gens. Certains plusieurs fois par course, par pur plaisir.` },
  ],
  serre: [
    { id: 'o-ser-1', t: (c) => `Session serrée comme un créneau de parking un lundi matin : ${fmtAvg(c.gapTop2!)} d'écart entre ${c.L(c.mvp.name)} et ${c.L(c.table[1].name)} au sommet.` },
    { id: 'o-ser-2', t: (c) => `Photo-finish au paddock. ${c.L(c.mvp.name)} s'impose d'un rien sur ${c.L(c.table[1].name)}, et ce rien mesure ${fmtAvg(c.gapTop2!)} de moyenne.` },
    { id: 'o-ser-3', t: (c) => `Personne n'a vraiment dominé, tout le monde a vraiment souffert. Au bout du compte, ${c.L(c.mvp.name)} passe devant ${c.L(c.table[1].name)} pour ${fmtAvg(c.gapTop2!)}.` },
    { id: 'o-ser-4', t: (c) => `Si vous aimez le suspense, vous avez été servis : ${c.L(c.mvp.name)} et ${c.L(c.table[1].name)} séparés par ${fmtAvg(c.gapTop2!)}. Les autres étaient séparés de la victoire par un océan.` },
    { id: 'o-ser-5', t: (c) => `Un peloton compact, des nerfs à vif, et ${c.L(c.mvp.name)} qui gratte la première place d'un cheveu devant ${c.L(c.table[1].name)}.` },
    { id: 'o-ser-6', t: (c) => `${fmtAvg(c.gapTop2!)} d'écart entre ${c.L(c.mvp.name)} et ${c.L(c.table[1].name)}. Même un huissier aurait demandé la vidéo.` },
    { id: 'o-ser-7', tones: TAQ, t: (c) => `Session tendue comme un entretien annuel : ${c.L(c.mvp.name)} passe devant ${c.L(c.table[1].name)} au bout du suspense, et personne n'est vraiment détendu.` },
    { id: 'o-ser-8', t: (c) => `On a frôlé l'égalité au sommet. ${c.L(c.mvp.name)} l'emporte d'un souffle, ${c.L(c.table[1].name)} va ruminer ces ${fmtAvg(c.gapTop2!)} jusqu'à vendredi.` },
    { id: 'o-ser-9', tones: ['piquant'], t: (c) => `${c.L(c.table[1].name)} a perdu la session pour ${fmtAvg(c.gapTop2!)}. Une banane mieux placée et c'était un autre débrief. Mais non.` },
    { id: 'o-ser-10', t: (c) => `Le sommet du classement s'est joué au millimètre. ${c.L(c.mvp.name)} a le millimètre, ${c.L(c.table[1].name)} a les regrets.` },
    { id: 'o-ser-11', tones: TAQ, t: (c) => `Bataille de tranchées entre ${c.L(c.mvp.name)} et ${c.L(c.table[1].name)}. Verdict : ${fmtAvg(c.gapTop2!)} d'écart et une amitié légèrement fissurée.` },
    { id: 'o-ser-12', tones: ['piquant'], t: (c) => `${c.L(c.mvp.name)} gagne la session de si peu que la victoire ressemble à une erreur d'arrondi. On l'enregistre quand même, à contrecœur.` },
    { id: 'o-ser-13', t: () => `Session indécise jusqu'au bout. Le genre de midi où chaque carapace bleue a changé le cours de l'histoire, et des amitiés.` },
  ],
  spirale: [
    { id: 'o-spi-1', tones: TAQ, t: (c) => c.roastable(c.lossStreak!.name) ? `Grande nouvelle : ${c.L(c.lossStreak!.name)} a dominé la session. Non, je plaisante. Mais c'était beau d'y croire une demi-seconde.` : null },
    { id: 'o-spi-2', tones: TAQ, t: (c) => c.roastable(c.lossStreak!.name) ? `Spoiler : ce débrief contient une série de ${c.lossStreak!.n} dernières places. Les âmes sensibles peuvent passer directement au classement.` : null },
    { id: 'o-spi-3', tones: TAQ, t: () => `Ce midi, la session a connu un héros et une tragédie. Commençons par le héros, la tragédie mérite qu'on prenne notre temps.` },
    { id: 'o-spi-4', tones: TAQ, t: (c) => c.roastable(c.lossStreak!.name) ? `Il y a eu des courses, des dépassements, des bananes. Et il y a eu ${c.L(c.lossStreak!.name)}, avec ${c.lossStreak!.n} quatrièmes places d'affilée et un sourire de façade.` : null },
    { id: 'o-spi-5', tones: TAQ, t: (c) => c.roastable(c.lossStreak!.name) ? `${c.lossStreak!.n} quatrièmes places de suite pour ${c.L(c.lossStreak!.name)}. On ne parle plus de série, on parle de résidence principale.` : null },
    { id: 'o-spi-6', tones: ['piquant'], t: (c) => c.roastable(c.lossStreak!.name) ? `${c.L(c.lossStreak!.name)} a tenté une stratégie audacieuse : laisser gagner tout le monde, ${c.lossStreak!.n} fois d'affilée. Stratégie validée, malheureusement.` : null },
    { id: 'o-spi-7', tones: TAQ, t: (c) => c.roastable(c.lossStreak!.name) ? `Minute de silence pour ${c.L(c.lossStreak!.name)} et ses ${c.lossStreak!.n} dernières places consécutives. Voilà. C'est assez, on a un débrief à finir.` : null },
    { id: 'o-spi-8', tones: ['piquant'], t: (c) => c.roastable(c.lossStreak!.name) ? `Si la quatrième place était un sport, ${c.L(c.lossStreak!.name)} viendrait de battre un record (${c.lossStreak!.n} d'affilée). Hélas, c'est du kart.` : null },
    { id: 'o-spi-9', tones: TAQ, t: () => `Ce midi, quelqu'un a touché le fond. Puis a creusé. Puis a trouvé une cave. Les détails plus bas, âmes sensibles s'abstenir.` },
    { id: 'o-spi-10', tones: ['piquant'], t: (c) => c.roastable(c.lossStreak!.name) ? `Le service client de Nintendo a été prévenu : la manette de ${c.L(c.lossStreak!.name)} semble ne connaître qu'une seule place.` : null },
  ],
  marathon: [
    { id: 'o-mar-1', t: (c) => `${c.races} courses, ${fmtDuration(c.minutes)} de jeu. À ce stade, ce n'est plus une pause déjeuner, c'est un séminaire.` },
    { id: 'o-mar-2', t: (c) => `${c.races} courses au compteur. Quelque part, une salade attend toujours d'être mangée.` },
    { id: 'o-mar-3', t: (c) => `Session marathon : ${c.races} courses. Les manettes réclament des congés payés.` },
    { id: 'o-mar-4', tones: TAQ, t: (c) => `${c.races} courses. À ce rythme, la pause déjeuner va bientôt figurer sur l'organigramme.` },
    { id: 'o-mar-5', t: (c) => `${fmtDuration(c.minutes)} de kart. Les plats ont refroidi, les ego beaucoup moins.` },
    { id: 'o-mar-6', tones: ['piquant'], t: (c) => `${c.races} courses au programme : assez pour que tout le monde gagne au moins un peu. Spoiler : non.` },
    { id: 'o-mar-7', t: (c) => `Session XXL de ${c.races} courses. Les manettes ont des ampoules, les pilotes ont des excuses.` },
    { id: 'o-mar-8', tones: TAQ, t: (c) => `${c.races} courses d'affilée. Quelque part, un agenda Outlook pleure en silence.` },
    { id: 'o-mar-9', tones: ['piquant'], t: (c) => `${fmtDuration(c.minutes)} de jeu, ${c.races} courses. Si on mettait la même énergie dans les relances clients, on serait cotés en bourse.` },
  ],
  courte: [
    { id: 'o-crt-1', t: (c) => `Session express : ${c.races} courses, à peine le temps de choisir son kart. ${c.L(c.mvp.name)} n'a pas perdu une minute.` },
    { id: 'o-crt-2', t: (c) => `Format court aujourd'hui, ${c.races} courses. Juste assez pour que ${c.L(c.mvp.name)} fasse le malin, pas assez pour que les autres s'en remettent.` },
    { id: 'o-crt-3', t: (c) => `${c.races} courses seulement. Un amuse-bouche, et ${c.L(c.mvp.name)} s'est quand même servi en premier.` },
    { id: 'o-crt-4', tones: TAQ, t: (c) => `${c.races} courses et au revoir. Une session format pastille Vichy : courte, mais elle reste en travers.` },
    { id: 'o-crt-5', t: (c) => `Session éclair de ${c.races} courses. Le temps de dire « je chauffe », c'était fini.` },
    { id: 'o-crt-6', tones: ['piquant'], t: (c) => `${c.races} courses seulement : trop peu pour une remontada, largement assez pour une humiliation.` },
    { id: 'o-crt-7', t: (c) => `Format mini ce midi (${c.races} courses). ${c.L(c.mvp.name)} a quand même trouvé le temps d'être insupportable.` },
    { id: 'o-crt-8', tones: TAQ, t: (c) => `${c.races} courses, chrono serré. Certains n'ont pas fini de régler leur siège que ${c.L(c.mvp.name)} fêtait déjà.` },
  ],
  standard: [],
  any: [
    { id: 'o-any-1', tones: TAQ, t: () => `Waouh, waouh, waouh. Mais que s'est-il passé aujourd'hui ? Rien d'historique, à vrai dire. Mais on va quand même en parler pendant dix minutes.` },
    { id: 'o-any-2', t: () => `Le kart du midi a rendu son verdict, et comme d'habitude il n'a fait aucun cadeau.` },
    { id: 'o-any-3', tones: TAQ, t: () => `Bonne nouvelle : tout le monde est revenu entier. Mauvaise nouvelle : pas forcément avec son honneur.` },
    { id: 'o-any-4', t: () => `Encore une session où chacun avait un plan. Encore une session où le plan a tenu jusqu'au premier virage.` },
    { id: 'o-any-5', t: (c) => `Les feux se sont éteints à ${fmtTime(c.start)}. Certains ne s'en sont toujours pas remis.` },
    { id: 'o-any-6', t: () => `Session terminée, manettes posées, excuses en préparation. Voici le débrief.` },
    { id: 'o-any-7', tones: TAQ, t: () => `Le paddock a parlé. Et il n'a pas été tendre.` },
    { id: 'o-any-8', t: () => `Une session de plus dans la légende. Une petite légende, certes. Mais une légende.` },
    { id: 'o-any-9', t: (c) => `${c.races} courses, ${pl(c.table.length, 'pilote')}, zéro pitié. Le débrief.` },
    { id: 'o-any-10', tones: TAQ, t: () => `Résumé de la session pour ceux qui ont détourné le regard : il y a eu des larmes, des carapaces, et une totale absence de fair-play. Parfait.` },
    { id: 'o-any-11', t: () => `Les manettes ont refroidi, les rancunes non. Voici le débrief.` },
    { id: 'o-any-12', tones: ['piquant'], t: () => `Session terminée. Les gagnants vont en parler toute la semaine, les perdants vont parler de la manette toute la semaine. Équilibre parfait.` },
    { id: 'o-any-13', t: (c) => `${pl(c.table.length, 'pilote')} sont entrés sur la piste, ${pl(c.table.length, 'pilote')} en sont ressortis. Pas tous avec la même mine.` },
    { id: 'o-any-14', tones: TAQ, t: () => `Comme chaque midi, le kart a fait ce qu'il fait de mieux : révéler la vraie nature des collègues.` },
    { id: 'o-any-15', tones: ['piquant'], t: () => `On a assisté ce midi à du très grand kart. Et aussi au reste du peloton.` },
    { id: 'o-any-16', t: () => `Le drapeau à damier est tombé. Certains l'ont vu de près, d'autres en différé.` },
    { id: 'o-any-17', tones: TAQ, t: () => `Session terminée. Le fair-play a été aperçu une fois, vers la course 3, puis plus rien.` },
    { id: 'o-any-18', tones: ['piquant'], t: () => `Encore une session qui prouve que la mauvaise foi est une énergie renouvelable.` },
    { id: 'o-any-19', t: (c) => `Débrief de la session de ${fmtTime(c.start)}. Les faits, rien que les faits, et un peu de méchanceté gratuite.` },
    { id: 'o-any-20', tones: TAQ, t: () => `Ce midi, on a vu du talent, de la chance et beaucoup de gens qui confondaient les deux.` },
    { id: 'o-any-21', tones: ['piquant'], t: () => `Le paddock a encore servi de cour de récréation pour adultes surdiplômés. Résultats ci-dessous, contestations au fond à gauche.` },
    { id: 'o-any-22', t: () => `Les virages ont été pris, parfois dans le bon sens. Le débrief.` },
    { id: 'o-any-23', tones: TAQ, t: () => `Personne n'est mort, mais quelques égos sont en réanimation. Le point.` },
    { id: 'o-any-24', tones: ['piquant'], t: () => `Grande session de kart, petite session de dignité. Détails ci-dessous.` },
    { id: 'o-any-25', t: (c) => `${pl(c.races, 'course')} plus tard, la hiérarchie a parlé. Elle n'a pas pris de gants.` },
    { id: 'o-any-26', tones: TAQ, t: () => `On a fait les comptes : beaucoup de bananes, peu de remords.` },
    { id: 'o-any-27', tones: ['piquant'], t: () => `Ce midi, Mario Kart a encore servi de thérapie de groupe. Le diagnostic n'est pas brillant pour tout le monde.` },
    { id: 'o-any-28', t: () => `Les feux sont éteints, les comptes sont faits, les excuses sont prêtes. Voici le débrief.` },
    { id: 'o-any-29', tones: TAQ, t: () => `Il y a eu du sport, du spectacle et des cris étouffés pour ne pas déranger l'open space. Le résumé.` },
  ],
  sobre: [
    { id: 'o-sob-1', t: () => `Session terminée. Voici le résumé du jour, sans fioritures et presque sans mauvaise foi.` },
    { id: 'o-sob-2', t: (c) => `Le kart du midi a rendu son verdict. Bravo à tous les pilotes, et en particulier à ${c.L(c.mvp.name)}.` },
    { id: 'o-sob-3', t: (c) => `${c.races} courses au programme ce midi. Résumé express.` },
    { id: 'o-sob-4', t: () => `Petit débrief de la session du jour, à consommer avec modération.` },
  ],
};

// ------------------------------------------------------------------ vainqueur, lanterne rouge, fait marquant

const MVP: Variant[] = [
  { id: 'm-1', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* termine en tête avec ${fmtAvg(c.mvp.avg)} de moyenne et ${pl(c.mvp.wins, 'victoire')}. Applaudissements polis, on ne voudrait pas que ça monte à la tête.` },
  { id: 'm-2', tones: TAQ, t: (c) => `Mention spéciale à *${c.L(c.mvp.name)}* : ${fmtAvg(c.mvp.avg)} de moyenne. Les autres ont pris des notes. Illisibles, mais des notes.` },
  { id: 'm-3', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* signe la meilleure moyenne du jour (${fmtAvg(c.mvp.avg)}). Ce soir, quelqu'un va raconter cette session à des gens qui n'ont rien demandé.` },
  { id: 'm-4', tones: TAQ, t: (c) => `Au sommet : *${c.L(c.mvp.name)}*, ${fmtAvg(c.mvp.avg)} de moyenne, ${pl(c.mvp.wins, 'victoire')}. Le trophée est imaginaire, la fierté beaucoup moins.` },
  { id: 'm-5', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* repart avec la première place (${fmtAvg(c.mvp.avg)}). Profite, ça ne dure jamais très longtemps ici.` },
  { id: 'm-6', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* a régné sur la session avec ${fmtAvg(c.mvp.avg)} de moyenne. Le pouvoir monte vite, on surveille.` },
  { id: 'm-sob', tones: ['sobre'], t: (c) => `*${c.L(c.mvp.name)}* termine en tête avec ${fmtAvg(c.mvp.avg)} de moyenne et ${pl(c.mvp.wins, 'victoire')}. Bravo.` },
  { id: 'm-7', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* finit en tête (${fmtAvg(c.mvp.avg)}). On va devoir l'entendre jusqu'à jeudi, merci à tous.` },
  { id: 'm-8', tones: TAQ, t: (c) => `Couronne pour *${c.L(c.mvp.name)}* : ${fmtAvg(c.mvp.avg)} de moyenne, ${pl(c.mvp.wins, 'victoire')}. Que quelqu'un lui retire avant que ça devienne une personnalité.` },
  { id: 'm-9', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* gagne la session (${fmtAvg(c.mvp.avg)}). Les autres affirment avoir « laissé gagner ». Personne n'y croit, eux non plus.` },
  { id: 'm-10', tones: TAQ, t: (c) => `Premier : *${c.L(c.mvp.name)}*, ${fmtAvg(c.mvp.avg)}. Le genre de stat qu'on glisse l'air de rien à la machine à café, trois fois par jour.` },
  { id: 'm-11', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* s'adjuge la session avec ${fmtAvg(c.mvp.avg)}. Humilité attendue : zéro. Humilité constatée : moins que ça.` },
  { id: 'm-12', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* termine numéro un (${fmtAvg(c.mvp.avg)}). Le LinkedIn post est probablement déjà en brouillon.` },
  { id: 'm-13', tones: TAQ, t: (c) => `Médaille d'or pour *${c.L(c.mvp.name)}* (${fmtAvg(c.mvp.avg)}). Elle est en chocolat, comme le niveau des autres.` },
  { id: 'm-14', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* domine avec ${fmtAvg(c.mvp.avg)} de moyenne. Les adversaires ont servi de décor, et le décor était un peu terne.` },
  { id: 'm-15', tones: TAQ, t: (c) => c.mvp.wins === 0 ? `*${c.L(c.mvp.name)}* gagne la session sans gagner une seule course (${fmtAvg(c.mvp.avg)}). La régularité, cette arme des gens sans panache.` : null },
  { id: 'm-16', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* en haut de l'affiche (${fmtAvg(c.mvp.avg)}). Un exploit qui sera raconté avec toute la modestie habituelle. Aucune.` },
  { id: 'm-17', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* l'emporte (${fmtAvg(c.mvp.avg)}). Ce n'est pas du talent, c'est de l'acharnement sur des collègues sans défense.` },
  { id: 'm-18', tones: TAQ, t: (c) => `*${c.L(c.mvp.name)}* signe ${fmtAvg(c.mvp.avg)} de moyenne et repart avec la couronne. Elle est trop grande, mais l'ego comble le vide.` },
  { id: 'm-19', tones: TAQ, t: (c) => `Vainqueur du jour : *${c.L(c.mvp.name)}* (${fmtAvg(c.mvp.avg)}). On applaudit, mais pas trop fort, ça encourage.` },
  { id: 'm-20', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* finit premier avec ${pl(c.mvp.wins, 'victoire')}. Statistiquement, il fallait bien que quelqu'un soit bon. Ce n'était pas obligé d'être aussi pénible.` },
  { id: 'm-21', tones: TAQ, t: (c) => `Le trône du jour revient à *${c.L(c.mvp.name)}* (${fmtAvg(c.mvp.avg)}). Durée de règne estimée : jusqu'à demain midi, grand maximum.` },
  { id: 'm-22', tones: ['piquant'], t: (c) => `*${c.L(c.mvp.name)}* termine devant tout le monde (${fmtAvg(c.mvp.avg)}). Une performance qui force le respect et, surtout, l'agacement.` },
  { id: 'm-sob2', tones: ['sobre'], t: (c) => `Belle session de *${c.L(c.mvp.name)}*, premier avec ${fmtAvg(c.mvp.avg)} de moyenne.` },
];

const FLOP: Variant[] = [
  { id: 'f-1', tones: TAQ, t: (c) => `À l'autre bout du classement, ${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) a fait preuve d'une générosité rare envers ses adversaires.` },
  { id: 'f-2', tones: TAQ, t: (c) => `${c.L(c.flop.name)} ferme la marche avec ${fmtAvg(c.flop.avg)}. Il faut bien que quelqu'un tienne la lanterne, et ce midi c'était son tour.` },
  { id: 'f-3', tones: TAQ, t: (c) => `Lanterne rouge pour ${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}, ${c.flop.lasts} fois 4e). On parlera plutôt de « session d'observation ».` },
  { id: 'f-4', tones: TAQ, t: (c) => `${c.L(c.flop.name)} boucle la session en dernière position (${fmtAvg(c.flop.avg)}). Les bananes avaient visiblement un abonnement.` },
  { id: 'f-5', tones: TAQ, t: (c) => `Côté cuillère de bois : ${c.L(c.flop.name)}, ${fmtAvg(c.flop.avg)} de moyenne. C'est l'intention qui compte.` },
  { id: 'f-6', tones: TAQ, t: (c) => `${c.L(c.flop.name)} termine en queue de peloton (${fmtAvg(c.flop.avg)}). Le jeu propose un mode 50cc, on dit ça, on ne dit rien.` },
  { id: 'f-p1', tones: ['piquant'], t: (c) => c.flop.lasts >= 4 ? `${c.L(c.flop.name)} : ${c.flop.lasts} quatrièmes places. À ce stade, ce n'est plus une contre-performance, c'est une ligne éditoriale.` : null },
  { id: 'f-p2', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} finit avec ${fmtAvg(c.flop.avg)} de moyenne. On a vérifié : la manette était bien branchée.` },
  { id: 'f-7', tones: TAQ, t: (c) => `${c.L(c.flop.name)} ferme la marche (${fmtAvg(c.flop.avg)}). Un rôle ingrat mais essentiel : sans dernier, pas de premier.` },
  { id: 'f-8', tones: TAQ, t: (c) => `${c.L(c.flop.name)} termine dernier avec ${fmtAvg(c.flop.avg)}. Au moins, la vue sur le reste du peloton était dégagée.` },
  { id: 'f-9', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) a fait une session d'une générosité confondante : tout le monde est reparti avec des points, sauf sa propre personne.` },
  { id: 'f-10', tones: TAQ, t: (c) => `Lanterne rouge : ${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}). On ne parle pas d'échec, on parle de « marge de progression vertigineuse ».` },
  { id: 'f-11', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} boucle le classement à ${fmtAvg(c.flop.avg)}. Il paraît que l'important, c'est de participer. ${c.L(c.flop.name)} a beaucoup participé.` },
  { id: 'f-12', tones: TAQ, t: (c) => `${c.L(c.flop.name)} est dernier (${fmtAvg(c.flop.avg)}), mais dernier avec style. Enfin, dernier.` },
  { id: 'f-13', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} : ${fmtAvg(c.flop.avg)} de moyenne. Même le Lakitu qui repêche les pilotes commence à le reconnaître.` },
  { id: 'f-14', tones: TAQ, t: (c) => `En bas du tableau, ${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}). Le classement se lit de haut en bas ; ${c.L(c.flop.name)} préfère l'inverse.` },
  { id: 'f-15', tones: ['piquant'], t: (c) => c.flop.lasts >= 3 ? `${c.flop.lasts} quatrièmes places pour ${c.L(c.flop.name)}. Le podium a quatre marches, et ${c.L(c.flop.name)} a réservé la dernière à l'année.` : null },
  { id: 'f-16', tones: TAQ, t: (c) => `${c.L(c.flop.name)} hérite de la cuillère de bois (${fmtAvg(c.flop.avg)}). Elle sera exposée au paddock, à côté des excuses.` },
  { id: 'f-17', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} finit à ${fmtAvg(c.flop.avg)}. On a envisagé une cagnotte pour des cours particuliers, mais personne n'a voulu perdre un concurrent aussi pratique.` },
  { id: 'f-18', tones: TAQ, t: (c) => `${c.L(c.flop.name)} conclut la session en dernière position (${fmtAvg(c.flop.avg)}). Pas grave, demain est un autre jour. Probablement pareil.` },
  { id: 'f-19', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) a passé la session à admirer les pots d'échappement des autres. Beaux pots, au demeurant.` },
  { id: 'f-20', tones: TAQ, t: (c) => `Dernier du jour : ${c.L(c.flop.name)}, ${fmtAvg(c.flop.avg)}. Le kart, c'est comme le vélo : ça ne s'oublie pas. Sauf apparemment.` },
  { id: 'f-21', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} termine bon dernier (${fmtAvg(c.flop.avg)}). Toutes les courses ont quand même été terminées, ce qui, vu de loin, ressemblait à un défi.` },
  { id: 'f-22', tones: TAQ, t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) a tenu à rappeler à tous qu'il y a toujours pire que soi. Démonstration en direct.` },
  { id: 'f-23', tones: ['piquant'], t: (c) => c.flop.wins === 0 ? `${c.L(c.flop.name)} : ${fmtAvg(c.flop.avg)}, zéro victoire, zéro excuse valable. On a reçu trois excuses non valables, cela dit.` : null },
  { id: 'f-24', tones: TAQ, t: (c) => `${c.L(c.flop.name)} clôture le classement à ${fmtAvg(c.flop.avg)}. Officiellement, c'était « un nouveau style ». Le style ne marche pas.` },
];

const HIGHLIGHT: Variant[] = [
  { id: 'h-ws1', t: (c) => c.winStreak && c.winStreak.name !== c.perfect ? `Série du jour : ${c.L(c.winStreak.name)} a enchaîné ${c.winStreak.n} victoires d'affilée. Un moment, on a cru à un bug.` : null },
  { id: 'h-ws2', tones: TAQ, t: (c) => c.winStreak && c.winStreak.name !== c.perfect ? `${c.L(c.winStreak.name)} a aligné ${c.winStreak.n} victoires de suite. Les autres appellent ça « un petit passage à vide collectif ».` : null },
  { id: 'h-up1', t: (c) => c.upset ? `Coup de théâtre : ${c.L(c.upset.name)}, outsider de la course, a battu ${c.L(c.upset.beat)} alors que tout le monde avait déjà écrit la fin.` : null },
  { id: 'h-up2', tones: TAQ, t: (c) => c.upset ? `La surprise du jour : ${c.L(c.upset.name)} s'est offert ${c.L(c.upset.beat)}. Les bookmakers présentent leur démission.` : null },
  { id: 'h-pf', t: (c) => c.perfect ? `${c.L(c.perfect)} a gagné toutes ses courses. Toutes. Une enquête est ouverte.` : null },
  { id: 'h-eu', t: (c) => c.eloUp ? `Bonne opération pour ${c.L(c.eloUp.name)} : +${c.eloUp.delta} points de cote sur la journée. La bourse du kart est en hausse.` : null },
  { id: 'h-ed', tones: TAQ, t: (c) => c.eloDown && c.roastable(c.eloDown.name) && c.eloDown.name !== c.flop.name ? `${c.L(c.eloDown.name)} laisse ${-c.eloDown.delta} points de cote sur la piste. Ils seront remis aux objets trouvés.` : null },
  { id: 'h-ls', tones: TAQ, t: (c) => c.lossStreak && c.roastable(c.lossStreak.name) && c.lossStreak.name !== c.flop.name ? `${c.L(c.lossStreak.name)} a collectionné ${c.lossStreak.n} quatrièmes places d'affilée. La constance est une qualité. Normalement.` : null },
  { id: 'h-wl', tones: TAQ, t: (c) => { const w = c.winless.filter((n) => c.roastable(n) && n !== c.flop.name); return w.length ? `${w.map(c.L).join(' et ')} ${w.length > 1 ? 'repartent' : 'repart'} sans la moindre victoire, mais avec beaucoup d'expérience.` : null; } },
  { id: 'h-ws3', tones: ['piquant'], t: (c) => c.winStreak && c.winStreak.name !== c.perfect ? `${c.winStreak.n} victoires d'affilée pour ${c.L(c.winStreak.name)}. Les autres se sont relayés pour faire semblant de résister.` : null },
  { id: 'h-ws4', t: (c) => c.winStreak && c.winStreak.name !== c.perfect ? `Séquence infernale de ${c.L(c.winStreak.name)} : ${c.winStreak.n} victoires de rang. Le paddock a envisagé de débrancher la console.` : null },
  { id: 'h-up3', tones: ['piquant'], t: (c) => c.upset ? `${c.L(c.upset.name)} a battu ${c.L(c.upset.beat)} dans une course où personne n'aurait misé un centime. ${c.L(c.upset.beat)} demande un recomptage.` : null },
  { id: 'h-up4', t: (c) => c.upset ? `Le hold-up du jour est signé ${c.L(c.upset.name)}, qui a dépouillé ${c.L(c.upset.beat)} en plein jour. Aucune plainte déposée, juste beaucoup de honte.` : null },
  { id: 'h-pf2', tones: TAQ, t: (c) => c.perfect ? `${c.L(c.perfect)} : 100 % de victoires. On a vérifié la manette, puis le pilote, puis notre propre santé mentale.` : null },
  { id: 'h-eu2', tones: TAQ, t: (c) => c.eloUp ? `${c.L(c.eloUp.name)} prend +${c.eloUp.delta} points de cote. Quelque part, un algorithme commence à le respecter.` : null },
  { id: 'h-eu3', t: (c) => c.eloUp ? `La bonne affaire du jour : ${c.L(c.eloUp.name)}, +${c.eloUp.delta} points de cote. Achetez maintenant, ça ne restera pas à ce prix.` : null },
  { id: 'h-ed2', tones: ['piquant'], t: (c) => c.eloDown && c.roastable(c.eloDown.name) && c.eloDown.name !== c.flop.name ? `Krach pour ${c.L(c.eloDown.name)} : ${c.eloDown.delta} points de cote. Les actionnaires demandent des comptes.` : null },
  { id: 'h-ed3', tones: TAQ, t: (c) => c.eloDown && c.roastable(c.eloDown.name) && c.eloDown.name !== c.flop.name ? `${c.L(c.eloDown.name)} perd ${-c.eloDown.delta} points de cote. Pas dernier, mais clairement en soldes.` : null },
  { id: 'h-ls2', tones: ['piquant'], t: (c) => c.lossStreak && c.roastable(c.lossStreak.name) && c.lossStreak.name !== c.flop.name ? `${c.L(c.lossStreak.name)} a enchaîné ${c.lossStreak.n} quatrièmes places. Même pas dernier au général : un exploit dans l'exploit, à l'envers.` : null },
  { id: 'h-wl2', tones: ['piquant'], t: (c) => { const w = c.winless.filter((n) => c.roastable(n) && n !== c.flop.name); return w.length ? `Zéro victoire pour ${w.map(c.L).join(' et ')}. La première place, ${w.length > 1 ? 'en ont' : 'en a'} entendu parler, comme d'une légende urbaine.` : null; } },
  { id: 'h-wl3', tones: TAQ, t: (c) => { const w = c.winless.filter((n) => c.roastable(n) && n !== c.flop.name); return w.length ? `${w.map(c.L).join(' et ')} ${w.length > 1 ? 'quittent' : 'quitte'} la piste sans victoire. Mais avec de très belles trajectoires, paraît-il.` : null; } },
  { id: 'h-gen1', tones: TAQ, t: (c) => c.table.length >= 4 ? `Au milieu du classement, ${c.L(c.table[Math.floor(c.table.length / 2)].name)} a réussi l'exploit d'être parfaitement oubliable. C'est un talent aussi.` : null },
  { id: 'h-gen2', tones: ['piquant'], t: (c) => c.table.length >= 4 && c.roastable(c.table[c.table.length - 2].name) ? `Mention « ouf » pour ${c.L(c.table[c.table.length - 2].name)}, avant-dernier, sauvé de la cuillère de bois par plus maladroit encore.` : null },
];

const TAKES_NONE: Variant[] = [
  { id: 't-n1', t: () => `Aucun Take aujourd'hui. Prudence ou manque d'imagination, l'histoire tranchera.` },
  { id: 't-n2', t: () => `Pas un seul Take posé. Les devins sont en RTT.` },
  { id: 't-n3', t: () => `Zéro Take ce midi. Personne n'a osé, et c'était peut-être le plus sage.` },
  { id: 't-n4', tones: TAQ, t: () => `Aucun Take. Le paddock entier a eu peur d'avoir tort. Sage, mais décevant.` },
  { id: 't-n5', tones: ['piquant'], t: () => `Zéro Take aujourd'hui. Des pilotes sans opinion, on appelle ça des passagers.` },
  { id: 't-n6', t: () => `Pas de Take ce midi. La boule de cristal était en maintenance.` },
  { id: 't-n7', tones: TAQ, t: () => `Personne n'a pronostiqué. Courage, fuyons : la devise du jour.` },
  { id: 't-n8', tones: ['piquant'], t: () => `Aucun Take posé. Facile d'avoir raison quand on ne dit rien.` },
];
const TAKES_ALLWON: Variant[] = [
  { id: 't-w1', t: () => `Tous les Takes sont passés. Soit vous êtes devins, soit vous visez trop bas.` },
  { id: 't-w2', t: () => `Sans-faute sur les Takes. Le paddock envisage de vous confier les prévisions météo.` },
  { id: 't-w3', tones: TAQ, t: () => `Tous les Takes sont passés. Soit le paddock est devenu voyant, soit il ne prend plus aucun risque. On a notre petite idée.` },
  { id: 't-w4', tones: ['piquant'], t: () => `100 % de Takes honorés. Le courage n'était pas au rendez-vous, la réussite si.` },
  { id: 't-w5', t: () => `Grand chelem des pronostics. Madame Irma envisage une reconversion.` },
  { id: 't-w6', tones: TAQ, t: () => `Tous les Takes validés. À ce niveau, on ne parle plus de flair, on parle de délit d'initié.` },
];
const TAKES_ALLLOST: Variant[] = [
  { id: 't-l1', t: () => `Aucun Take n'a tenu. Nostradamus peut dormir tranquille.` },
  { id: 't-l2', t: () => `Zéro Take honoré. L'avenir reste, pour l'instant, hors de portée du paddock.` },
  { id: 't-l3', t: () => `Tous les Takes sont tombés. On appelle ça de l'optimisme, et c'est très bien.` },
  { id: 't-l4', tones: TAQ, t: () => `Aucun Take n'a tenu debout. Le paddock voit l'avenir avec la précision d'un horoscope de gare.` },
  { id: 't-l5', tones: ['piquant'], t: () => `Zéro sur toute la ligne. Si vous misiez de l'argent, la banque aurait déjà appelé.` },
  { id: 't-l6', t: () => `Tous les Takes sont ratés. L'avenir a refusé de coopérer.` },
  { id: 't-l7', tones: TAQ, t: () => `Carton plein dans le mauvais sens. Les devins du jour sont priés de rendre leur boule de cristal.` },
  { id: 't-l8', tones: ['piquant'], t: () => `Pas un Take honoré. Même en lisant le marc de café, vous auriez fait mieux.` },
  { id: 't-l9', t: () => `Aucun pronostic réalisé. La piste a gardé ses secrets, et ses humiliations.` },
];
const TAKES_MIXED: Variant[] = [
  { id: 't-m1', t: () => `Quelques visionnaires, quelques rêveurs. Comme d'habitude.` },
  { id: 't-m2', t: () => `Le paddock fait ses comptes : il y a les voyants, et il y a les autres.` },
  { id: 't-m3', t: () => `Certains ont vu juste, d'autres ont vu grand.` },
  { id: 't-m4', tones: TAQ, t: () => `Bilan contrasté : des prophètes et des mythomanes. On vous laisse deviner qui est qui.` },
  { id: 't-m5', tones: ['piquant'], t: () => `Quelques Takes en or, quelques Takes en carton. Le carton, on le recycle demain.` },
  { id: 't-m6', t: () => `Les uns encaissent, les autres expliquent. Comme à chaque fois.` },
  { id: 't-m7', tones: TAQ, t: () => `Pour certains, le flair. Pour d'autres, le flop. L'équilibre cosmique est préservé.` },
  { id: 't-m8', tones: ['piquant'], t: () => `Il y a ceux qui ont vu juste, et ceux qui ont vu ce qu'ils voulaient voir.` },
  { id: 't-m9', t: () => `Score mitigé côté pronostics. Les gagnants sont priés de ne pas le rappeler toutes les cinq minutes.` },
  { id: 't-m10', tones: TAQ, t: () => `Moitié devins, moitié rêveurs. Comme un comité de direction, en somme.` },
];

const CLOSE: Variant[] = [
  { id: 'c-1', t: () => `Tous les détails, les courbes et les excuses sont au paddock.` },
  { id: 'c-2', tones: TAQ, t: () => `Les chiffres complets attendent au paddock. Les excuses, elles, se font en personne.` },
  { id: 'c-3', t: () => `Rendez-vous à la prochaine session pour la revanche. Ou pour la confirmation.` },
  { id: 'c-4', t: () => `Le paddock est ouvert pour ceux qui veulent revivre ça au ralenti.` },
  { id: 'c-5', tones: TAQ, t: () => `Prochaine session bientôt. D'ici là, entraînez-vous. Certains plus que d'autres.` },
  { id: 'c-sob', tones: ['sobre'], t: () => `Le détail est sur le paddock. Bon après-midi à tous.` },
  { id: 'c-6', tones: TAQ, t: () => `Les stats complètes sont au paddock. Les perdants peuvent y chercher une excuse, il y en a forcément une cachée dans un graphique.` },
  { id: 'c-7', tones: ['piquant'], t: () => `Le détail est au paddock. Âmes fragiles, évitez l'onglet Rivalités.` },
  { id: 'c-8', t: () => `Courbes, cotes et chiffres qui font mal : tout est au paddock.` },
  { id: 'c-9', tones: TAQ, t: () => `Revanche au prochain midi. Les rancunes, elles, n'attendent pas.` },
  { id: 'c-10', tones: ['piquant'], t: () => `Rendez-vous demain. Les mêmes, en espérant un autre résultat. C'est la définition de la folie, mais bon.` },
  { id: 'c-11', t: () => `La session est archivée. Les souvenirs, eux, sont en libre accès au paddock.` },
  { id: 'c-12', tones: TAQ, t: () => `Tout est consigné au paddock. Il n'y a pas de droit à l'oubli ici.` },
  { id: 'c-13', tones: ['piquant'], t: () => `Chiffres au paddock. Réclamations par écrit, en trois exemplaires, à la poubelle.` },
  { id: 'c-14', t: () => `Le paddock garde tout en mémoire. Vraiment tout.` },
  { id: 'c-15', tones: TAQ, t: () => `Les détails sont en ligne. Pour l'honneur perdu, il faudra repasser.` },
  { id: 'c-16', tones: ['piquant'], t: () => `Rendez-vous au paddock pour revoir la session au ralenti. Certains passages sont déconseillés aux moins de 18 ans de carrière.` },
  { id: 'c-17', t: () => `Prochain départ au prochain midi. Échauffez les pouces, et la mauvaise foi.` },
  { id: 'c-18', tones: TAQ, t: () => `Le classement complet est au paddock, imprimable et encadrable pour les vainqueurs, brûlable pour les autres.` },
  { id: 'c-19', tones: ['piquant'], t: () => `Voilà pour aujourd'hui. Ceux qui veulent pleurer, le paddock a des graphiques prévus pour ça.` },
  { id: 'c-20', t: () => `Les stats attendent au paddock. Elles ne mentent pas, elles, contrairement à certains.` },
];


// ------------------------------------------------------------------ retour après une pause

const RETOUR: Variant[] = [
  { id: 'rt-1', tones: TAQ, t: (c) => `${pl(c.history!.daysOff!, 'jour')} sans session. On a cru à une épidémie, à une panne de Wii U ou à une soudaine envie de travailler. Fausse alerte : les revoilà.` },
  { id: 'rt-2', t: (c) => `Retour au paddock après ${pl(c.history!.daysOff!, 'jour')} d'abstinence. Les réflexes, eux, n'ont visiblement pas tous été prévenus.` },
  { id: 'rt-3', tones: ['piquant'], t: (c) => `Quelqu'un joue encore ici ? ${pl(c.history!.daysOff!, 'jour')} de silence radio, puis une session. Le kart, c'est comme les bonnes résolutions : on y revient toujours.` },
  { id: 'rt-4', tones: TAQ, t: (c) => `Après ${pl(c.history!.daysOff!, 'jour')} de pause, le paddock rouvre ses portes. Certains ont manifestement passé ce temps à oublier comment on prend un virage.` },
  { id: 'rt-5', tones: ['piquant'], t: (c) => `${pl(c.history!.daysOff!, 'jour')} sans kart. On commençait à envisager une cellule de crise et un numéro vert.` },
  { id: 'rt-6', t: (c) => `La console a repris du service après ${pl(c.history!.daysOff!, 'jour')} de vacances forcées. Elle n'en demandait pas tant.` },
  { id: 'rt-sob', tones: ['sobre'], t: (c) => `Première session depuis ${pl(c.history!.daysOff!, 'jour')}. Content de vous revoir sur la piste.` },
];

// ------------------------------------------------------------------ mémoire du paddock (historique)

const LEAD: Record<Capsule['kind'] | 'any', string[]> = {
  any: ['Mémoire du paddock :', 'Archives :', 'Le saviez-vous ?', 'Pour la petite histoire :', 'Note des statisticiens :'],
  anniversaire: ['Capsule temporelle :', 'Souvenir, souvenir :', 'Les archives ne pardonnent pas :', 'Flash-back :'],
  habitude: ['Constance admirable :', 'Rien de nouveau sous le soleil :', 'La routine a du bon :'],
  exploit: ['Événement rare :', 'À marquer d\'une pierre blanche :', 'On note la date :'],
  rechute: ['Petit coup de mou :', 'Avis de turbulences :'],
  ecart: ['Hors normes :', 'Écart de conduite :'],
  mois: ['Tendance de fond :', 'Bulletin mensuel :'],
  classement: ['Côté classement :', 'Au général :', 'Jeu des chaises musicales :'],
  rivalite: ['Rivalité :', 'Coup de théâtre dans la rivalité :'],
  retour: ['Retour aux affaires :'],
  outsider: ['Bonne nouvelle :', 'Progrès notable :'],
};

const KICK: Partial<Record<Capsule['kind'], string[]>> = {
  habitude: ['On appelle ça une ligne éditoriale.', 'À ce stade, c\'est une marque de fabrique.', 'Les habitudes ont la vie dure.'],
  exploit: ['Le paddock applaudit, un peu surpris.', 'On encadre la feuille de match.', 'Personne n\'avait parié là-dessus.'],
  rechute: ['Ça arrive aux meilleurs. Et aux autres.', 'On mettra ça sur le compte de la digestion.'],
  anniversaire: ['Le temps passe, les rancunes restent.', 'Certaines choses ne changent pas, d\'autres si.', 'Joyeux anniversaire, ou pas.'],
  rivalite: ['La roue tourne, parfois.', 'Il était temps.'],
  outsider: ['Ça a l\'air de rien, mais c\'est un début.', 'Petit pas pour le kart, grand pas pour l\'estime de soi.'],
};

/** Une ou deux capsules d'historique, avec une entrée en matière et parfois une chute. */
function historyLines(c: Ctx, used: string[], max = 2): string[] {
  const caps = (c.history?.capsules ?? []).filter((x) => x.kind !== 'retour' && x.kind !== 'outsider' && x.who.every((n) => c.roastable(n) || x.kind === 'exploit' || x.kind === 'outsider' || x.kind === 'classement'));
  if (!caps.length) return [];
  const fresh = caps.filter((x) => !c.o.recent.includes(`cap:${x.id}`));
  const pool = fresh.length ? fresh : caps;
  // une capsule de classement (les pilotes y tiennent) + la meilleure des autres
  const rank = pool.find((x) => x.kind === 'classement');
  const other = pool.find((x) => x.kind !== 'classement');
  const chosen = [other, rank].filter(Boolean).slice(0, max) as Capsule[];
  const taken = new Set<string>();
  return chosen.map((x, i) => {
    used.push(`cap:${x.id}`);
    const leads = [...(LEAD[x.kind] ?? []), ...LEAD.any].filter((l) => !taken.has(l));
    const lead = leads[seedOf(`${c.day}|lead|${x.id}|${c.o.salt ?? ''}`) % leads.length];
    taken.add(lead);
    const body = x.text(c.L);
    const text = lead.endsWith(':') && /^(Au|Il|Pour|Première|Meilleur)\b/.test(body) ? body[0].toLowerCase() + body.slice(1) : body;
    const kicks = c.o.tone === 'sobre' ? [] : KICK[x.kind] ?? [];
    const kick = kicks.length && seedOf(`${c.day}|kick|${i}`) % 2 === 0 ? ` ${kicks[seedOf(`${c.day}|kick|${x.id}`) % kicks.length]}` : '';
    return `${lead} ${text}${kick}`;
  });
}

// ------------------------------------------------------------------ encouragements (habitués de la dernière place)

const FLOP_SOFT: Variant[] = [
  { id: 'fs-1', t: (c) => `${c.L(c.flop.name)} ferme encore la marche (${fmtAvg(c.flop.avg)}), mais avec une constance qui force le respect. Le jour où ça bascule, on veut être là.` },
  { id: 'fs-2', tones: TAQ, t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) garde la dernière place au chaud pour les autres. Un sens du sacrifice rare dans ce paddock d'égoïstes.` },
  { id: 'fs-3', tones: TAQ, t: (c) => `Dernière place pour ${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}). On ne lâche rien : statistiquement, une victoire finira bien par tomber. Statistiquement.` },
  { id: 'fs-4', t: (c) => `${c.L(c.flop.name)} termine en bas du tableau (${fmtAvg(c.flop.avg)}), mais revient tous les midis. Le vrai courage est là, pas dans les carapaces bleues.` },
  { id: 'fs-5', tones: TAQ, t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) est en pleine construction. Les fondations sont solides, les murs arrivent bientôt. Peut-être.` },
  { id: 'fs-6', tones: ['piquant'], t: (c) => `${c.L(c.flop.name)} reste en dernière position (${fmtAvg(c.flop.avg)}). Mais à force de voir tout le monde de dos, ${c.L(c.flop.name)} connaît leurs points faibles mieux que personne. Ça viendra.` },
  { id: 'fs-7', t: (c) => c.flop.places[1] + c.flop.places[0] > 0 ? `${c.L(c.flop.name)} finit en dernière position au général (${fmtAvg(c.flop.avg)}), mais avec ${pl(c.flop.places[0] + c.flop.places[1], 'course')} dans le top 2. Les éclairs de génie sont là, il ne manque que l'orage.` : null },
  { id: 'fs-8', tones: TAQ, t: (c) => `${c.L(c.flop.name)} (${fmtAvg(c.flop.avg)}) : encore la dernière place, mais le paddock a remarqué les progrès. Enfin, il a remarqué qu'il y avait des efforts.` },
];

const UNDERDOG_UP: Variant[] = [
  { id: 'ud-win-1', t: (c) => { const n = c.table.find((s) => c.underdog(s.name) && s.wins > 0); return n ? `Arrêtez tout : ${c.L(n.name)} a gagné ${n.wins > 1 ? `${n.wins} courses` : 'une course'}. Oui, vraiment. On a vérifié deux fois. Bravo, et que ça devienne une habitude.` : null; } },
  { id: 'ud-win-2', tones: TAQ, t: (c) => { const n = c.table.find((s) => c.underdog(s.name) && s.wins > 0); return n ? `Moment historique : ${c.L(n.name)} remporte ${n.wins > 1 ? `${n.wins} courses` : 'une course'}. Le reste du paddock est prié de ne pas en faire une crise d'ego.` : null; } },
  { id: 'ud-win-3', tones: ['piquant'], t: (c) => { const n = c.table.find((s) => c.underdog(s.name) && s.wins > 0); return n ? `${c.L(n.name)} a gagné ${n.wins > 1 ? `${n.wins} courses` : 'une course'}. Les adversaires concernés sont attendus au bureau des réclamations, avec leurs excuses.` : null; } },
  { id: 'ud-up-1', t: (c) => { const n = c.table.find((s, i) => c.underdog(s.name) && i < c.table.length - 1); return n ? `Mention spéciale pour ${c.L(n.name)}, qui laisse la dernière place à quelqu'un d'autre aujourd'hui. Le changement, c'est maintenant.` : null; } },
  { id: 'ud-up-2', tones: TAQ, t: (c) => { const n = c.table.find((s, i) => c.underdog(s.name) && i < c.table.length - 1); return n ? `${c.L(n.name)} n'est pas en dernière position aujourd'hui. Ça mérite une ligne dans le débrief, et peut-être un gâteau.` : null; } },
];

// ------------------------------------------------------------------ badges du jour

const RARITY_ICON: Record<string, string> = { legendary: '🏆', epic: '💎', rare: '🥇', uncommon: '🎖️', common: '🏅' };

function badgesBlock(c: Ctx): string | null {
  const b = c.history?.badges ?? [];
  if (!b.length) return null;
  const rows = b.slice(0, 8).map((x) => `${RARITY_ICON[x.rarity] ?? '🏅'} *${x.name}* · ${c.L(x.player)}${x.count > 1 ? ` ×${x.count}` : ''}`);
  const more = b.length > 8 ? `\n_+ ${b.length - 8} autres au paddock_` : '';
  return `*Badges débloqués*\n${rows.join('\n')}${more}`;
}

// ------------------------------------------------------------------ tirage

function pick(list: Variant[], c: Ctx, slot: string, used: string[]): string | null {
  const ok = list.filter((v) => (v.tones ?? ALL).includes(c.o.tone)).map((v) => ({ v, s: v.t(c) })).filter((x) => x.s);
  if (!ok.length) return null;
  const fresh = ok.filter((x) => !c.o.recent.includes(x.v.id));
  const pool = fresh.length ? fresh : ok;
  const x = pool[seedOf(`${c.day}|${slot}|${c.o.salt ?? ''}`) % pool.length];
  used.push(x.v.id);
  return x.s;
}

function ctxOf(f: SessionFacts, o: BotOptions): Ctx {
  const under = f.history?.underdogs ?? [];
  return { ...f, o, L: o.label, roastable: (n) => o.tone !== 'sobre' && !o.optout.includes(n), underdog: (n) => under.includes(n) };
}

const VERDICT_LABEL: Record<TakeVerdict, string> = { won: 'honoré', lost: 'raté', void: 'annulé', manual: 'à arbitrer' };

function takesBlock(c: Ctx, used: string[]): string | null {
  if (!c.o.includeTakes) return null;
  const t = c.takes;
  if (!t.length) return pick(TAKES_NONE, c, 'takes', used);
  const quote = (x: (typeof t)[number]) => `${c.L(x.take.author)} (« ${x.take.text.length > 90 ? x.take.text.slice(0, 88) + '…' : x.take.text} »${x.verdict === 'won' && x.take.points ? `, +${x.take.points} pts` : ''})`;
  const won = t.filter((x) => x.verdict === 'won'), lost = t.filter((x) => x.verdict === 'lost');
  const other = t.filter((x) => x.verdict === 'void' || x.verdict === 'manual');
  const lines = ['*Les Takes du jour*'];
  if (won.length) lines.push(`Honorés : ${won.map(quote).join(' · ')}`);
  if (lost.length) lines.push(`Ratés : ${lost.map(quote).join(' · ')}`);
  if (other.length) lines.push(`Sans verdict : ${other.map((x) => `${c.L(x.take.author)} (${VERDICT_LABEL[x.verdict]})`).join(' · ')}`);
  const comment = lost.length === t.length ? pick(TAKES_ALLLOST, c, 'takes', used)
    : won.length === t.length ? pick(TAKES_ALLWON, c, 'takes', used)
      : won.length && lost.length ? pick(TAKES_MIXED, c, 'takes', used) : null;
  if (comment) lines.push(`_${comment}_`);
  return lines.join('\n');
}

function recap(c: Ctx): string {
  const rows = c.table.map((s, i) => `${i + 1}. ${c.L(s.name)} · ${fmtAvg(s.avg)}${s.wins ? ` · ${pl(s.wins, 'victoire')}` : ''}`);
  return `*Classement du jour* · ${pl(c.races, 'course')} · ${fmtDuration(c.minutes)}\n${rows.join('\n')}`;
}

function linkBlocks(url: string, label: string, note: string) {
  return [
    { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: label }, url, style: 'primary' }] },
    { type: 'context', elements: [{ type: 'mrkdwn', text: note }] },
  ];
}

const section = (text: string) => ({ type: 'section', text: { type: 'mrkdwn', text } });

/** Le récit (ouverture, vainqueur, lanterne rouge, fait marquant) : remplaçable par la plume IA. */
export function debriefStory(f: SessionFacts, o: BotOptions, used: string[] = []): string {
  const c = ctxOf(f, o);
  const back = (f.history?.workdaysOff ?? 0) >= 2 && f.history?.daysOff;
  const open = back
    ? pick(RETOUR, c, 'open', used)
    : o.tone === 'sobre'
      ? pick(OPEN.sobre, c, 'open', used)
      : pick([...OPEN[f.scenario], ...(OPEN[f.scenario].length ? [] : OPEN.any)], c, 'open', used) ?? pick(OPEN.any, c, 'open', used);
  const parts = [open, pick(MVP, c, 'mvp', used)];
  // Habitué de la dernière place : on encourage (avec une pointe de sarcasme) au lieu d'enfoncer
  const soft = c.underdog(f.flop.name);
  if (f.flop.name !== f.mvp.name && f.table.length >= 3 && (soft || c.roastable(f.flop.name))) parts.push(pick(soft && o.tone !== 'sobre' ? FLOP_SOFT : FLOP, c, 'flop', used));
  parts.push(pick(UNDERDOG_UP, c, 'underdog', used));
  const hist = historyLines(c, used);
  // Le fait marquant du jour laisse parfois la place à l'historique, pour varier
  if (!hist.length || seedOf(`${f.day}|hl-or-hist|${o.salt ?? ''}`) % 3 === 0) parts.push(pick(HIGHLIGHT, c, 'hl', used));
  parts.push(...hist);
  return parts.filter(Boolean).join(' ');
}

export function buildDebrief(f: SessionFacts, o: BotOptions, story?: string): SlackMessage {
  const used: string[] = [];
  const c = ctxOf(f, o);
  const narrative = story ?? debriefStory(f, o, used);
  const takes = takesBlock(c, used);
  const close = pick(CLOSE, c, 'close', used);
  const url = `${o.appUrl}/#/stats/session/${f.day}`;
  const badges = badgesBlock(c);
  const text = [narrative, recap(c), badges, takes, `${close} ${url}`].filter(Boolean).join('\n\n');
  const blocks = [
    section(narrative),
    section(recap(c)),
    ...(badges ? [section(badges)] : []),
    ...(takes ? [section(takes)] : []),
    section(close ?? ''),
    ...linkBlocks(url, 'Voir les stats de la session', 'Pits Club · débrief automatique'),
  ];
  return { text, blocks, meta: { kind: 'debrief', ids: used, pen: story ? 'ai' : 'library' } };
}

// ------------------------------------------------------------------ prolongations

const EXTRA: Variant[] = [
  { id: 'x-1', tones: TAQ, t: () => `Prolongations ! Des courses ont été jouées après le débrief. Visiblement, quelqu'un n'avait pas digéré le premier résultat.` },
  { id: 'x-2', t: () => `On croyait la session terminée. Erreur : il y a eu du rab, et le classement a bougé.` },
  { id: 'x-3', tones: TAQ, t: () => `Rab de kart : quelques courses en plus, pour ceux qui aiment souffrir. Classement mis à jour.` },
  { id: 'x-sob', tones: ['sobre'], t: () => `Quelques courses ont été ajoutées après le débrief. Voici le classement mis à jour.` },
  { id: 'x-4', tones: ['piquant'], t: () => `Prolongations ! Certains ont refusé le verdict et sont retournés se faire battre une deuxième fois. Respect.` },
  { id: 'x-5', tones: TAQ, t: () => `Le débrief était à peine publié que la console était rallumée. Le mot « fin » n'a pas été compris par tout le monde.` },
  { id: 'x-6', t: () => `Rab de courses après le débrief. Classement mis à jour, ego aussi.` },
  { id: 'x-7', tones: ['piquant'], t: () => `Quelques courses en plus, juste pour le plaisir de souffrir encore un peu. Nouveau classement ci-dessous.` },
  { id: 'x-8', tones: TAQ, t: () => `Prolongations jouées. Personne ne voulait finir sur une défaite, résultat : certains finissent sur deux.` },
  { id: 'x-9', t: () => `Mise à jour du classement : la session a joué les arrêts de jeu.` },
];

export function buildExtra(f: SessionFacts, o: BotOptions): SlackMessage {
  const used: string[] = [];
  const c = ctxOf(f, o);
  const head = pick(EXTRA, c, 'extra' + f.races, used) ?? '';
  const url = `${o.appUrl}/#/stats/session/${f.day}`;
  return {
    text: `${head}\n\n${recap(c)}\n\n${url}`,
    blocks: [section(head), section(recap(c)), ...linkBlocks(url, 'Voir les stats de la session', 'Pits Club · prolongations')],
    meta: { kind: 'extra', ids: used, pen: 'library' },
  };
}

// ------------------------------------------------------------------ rappel des Takes

type ReminderCtx = { day: string; deadline: string; posted: string[] };
type RVariant = { id: string; tones?: BotTone[]; t: (d: string) => string };

const REMIND: RVariant[] = [
  { id: 'r-1', tones: TAQ, t: () => `C'est l'heure des Takes. Personne ne vous demande d'avoir raison, juste d'avoir du courage.` },
  { id: 'r-2', t: (d) => `L'heure des pronostics a sonné. Qui va finir devant qui ? Vous avez jusqu'à ${d} pour le prédire.` },
  { id: 'r-3', tones: TAQ, t: (d) => `Petit rappel du paddock : un Take par pilote, avant ${d}. Les « je l'avais dit » ne comptent que s'ils sont écrits.` },
  { id: 'r-4', tones: TAQ, t: () => `Les Takes sont ouverts. C'est le moment de promettre des choses que la piste se fera un plaisir de démentir.` },
  { id: 'r-5', t: (d) => `Avis aux devins, aux optimistes et aux mauvais perdants : les Takes ferment à ${d}.` },
  { id: 'r-6', tones: TAQ, t: (d) => `Il reste un peu de temps avant ${d} pour poser votre Take. Ce midi, quelqu'un va avoir raison. Statistiquement, pas vous.` },
  { id: 'r-7', tones: TAQ, t: () => `Rappel amical : les Takes, c'est maintenant. Plus tard, ça s'appelle de la mauvaise foi.` },
  { id: 'r-8', t: (d) => `Prédire l'avenir, c'est facile. Le faire avant ${d}, c'est plus sportif. À vos Takes.` },
  { id: 'r-9', tones: ['piquant'], t: () => `Les Takes sont ouverts. Vu les résultats de certains, un pronostic sur leur propre victoire relèverait de la science-fiction. Mais on ne juge pas.` },
  { id: 'r-s1', tones: ['sobre'], t: (d) => `Rappel : les Takes sont ouverts jusqu'à ${d}. Un pronostic par pilote.` },
  { id: 'r-s2', tones: ['sobre'], t: (d) => `Les Takes du jour sont ouverts jusqu'à ${d}. Bonne chance à tous.` },
  { id: 'r-10', tones: TAQ, t: (d) => `Les Takes ferment à ${d}. Après, il ne restera que la mauvaise foi, et elle ne rapporte aucun point.` },
  { id: 'r-11', tones: ['piquant'], t: () => `Il est temps de poser vos Takes. Ou de continuer à faire semblant d'avoir du travail, au choix.` },
  { id: 'r-12', t: (d) => `Pronostics ouverts jusqu'à ${d}. Un Take, c'est gratuit. L'humiliation qui suit aussi.` },
  { id: 'r-13', tones: TAQ, t: () => `Qui va briller, qui va sombrer ? Les Takes, c'est maintenant. Les « je le savais », c'est jamais.` },
  { id: 'r-14', tones: ['piquant'], t: (d) => `Dernière ligne droite avant ${d} pour vos Takes. Les frileux s'abstiendront, comme d'habitude.` },
  { id: 'r-15', t: () => `C'est l'heure de prédire l'avenir. La piste se chargera de le contredire.` },
  { id: 'r-16', tones: TAQ, t: (d) => `Takes ouverts jusqu'à ${d}. Pensez au double take : deux fois plus de risques, deux fois plus de honte, jusqu'à 200 points.` },
  { id: 'r-17', tones: ['piquant'], t: () => `Les Takes sont ouverts. On attend en particulier les grandes gueules d'hier. Oui, vous.` },
  { id: 'r-18', t: (d) => `Votre pronostic avant ${d}, s'il vous plaît. Le paddock prend les paris, pas les excuses.` },
  { id: 'r-19', tones: TAQ, t: () => `Les Takes sont ouverts. Pariez sur vous-même si vous avez du cran, sur les autres si vous êtes lucides.` },
  { id: 'r-20', tones: ['piquant'], t: () => `Rappel : un Take non posé est un Take qui ne pourra jamais vous ridiculiser. Mais c'est moins drôle.` },
  { id: 'r-21', t: (d) => `À vos pronostics, jusqu'à ${d}. Les cotes sont calculées, les ego aussi.` },
  { id: 'r-22', tones: TAQ, t: () => `Takes ouverts. Le paddock a besoin de prophètes, et à défaut, de gens qui se trompent avec panache.` },
  { id: 'r-23', tones: ['piquant'], t: (d) => `Jusqu'à ${d} pour poser votre Take. Après, on ne veut plus entendre « j'allais le dire ».` },
];

export function buildReminder(r: ReminderCtx, o: BotOptions): SlackMessage {
  const ok = REMIND.filter((v) => (v.tones ?? ALL).includes(o.tone));
  const fresh = ok.filter((v) => !o.recent.includes(v.id));
  const pool = fresh.length ? fresh : ok;
  const v = pool[seedOf(`${r.day}|remind|${o.salt ?? ''}`) % pool.length];
  const posted = r.posted.length === 0 ? `Personne n'a encore osé.`
    : `Déjà ${pl(r.posted.length, 'Take scellé', 'Takes scellés')} (${r.posted.map(o.label).join(', ')}). ${o.tone === 'sobre' ? '' : 'Les autres réfléchissent, paraît-il.'}`.trim();
  const url = `${o.appUrl}/#/takes`;
  const head = v.t(r.deadline);
  return {
    text: `${head}\n${posted}\n${url}`,
    blocks: [section(`${head}\n${posted}`), ...linkBlocks(url, 'Poser mon Take', `Clôture à ${r.deadline} · un Take par pilote, révélé après la session`)],
    meta: { kind: 'reminder', ids: [v.id], pen: 'library' },
  };
}

export function buildTest(o: BotOptions): SlackMessage {
  const t = `Test de connexion Pits Club. Si vous lisez ceci, le bot est branché. Il n'a encore rien dit de méchant, profitez-en.`;
  return { text: `${t}\n${o.appUrl}`, blocks: [section(t), ...linkBlocks(o.appUrl, 'Ouvrir Pits Club', 'Pits Club · message de test')], meta: { kind: 'test', ids: [], pen: 'library' } };
}

/** Rendu texte d'un message Slack pour l'aperçu dans le back-office (mrkdwn simplifié). */
export function plainPreview(m: SlackMessage): string {
  return m.text;
}
