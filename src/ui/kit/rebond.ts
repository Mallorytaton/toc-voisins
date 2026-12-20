// Les cartes Rebondissement à l'écran, aux cotes de la maquette « TOC, les nouvelles cartes » : leur texte, leur famille et leur
// dessin (public/rendus/rebond-*.webp, fabriqués par scripts/rebond-dessins.mjs).
import { type CarteRebond, FAMILLE, type Famille, NOM_REBOND, PAQUET, type Refus } from '../../engine';
import { h } from '../dom';
import { charger, fondImage } from '../rendus';

export interface Fiche {
  /** En haut à droite de la carte : quand elle se joue, sur deux lignes */
  quand: [string, string];
  texte: string;
  /** Pourquoi elle ne se joue pas maintenant, quand il n'y a rien à viser */
  rien: string;
}
export const FICHES: Record<CarteRebond, Fiche> = {
  cape: { quand: ['En plus', 'de ta carte'], texte: 'Une de tes billes devient intouchable jusqu’à ton prochain tour : ni BOUM, ni Valet.', rien: 'Il te faut une bille sur le parcours.' },
  barrage: { quand: ['En plus', 'de ta carte'], texte: 'Pose un rocher juste derrière une de tes billes : aucun adversaire ne le franchit jusqu’à ton prochain tour.', rien: 'Il te faut une bille sur le parcours, avec un trou libre juste derrière elle.' },
  double: { quand: ['En plus', 'de ta carte'], texte: 'Joue deux cartes d’affilée. Tu finiras la donne une carte plus tôt que les autres.', rien: 'Il te faut au moins deux cartes en main.' },
  mains: { quand: ['Avant', 'ta carte'], texte: 'Échange toute ta main avec un adversaire qui a autant de cartes que toi, puis joue.', rien: 'Aucun adversaire n’a autant de cartes que toi.' },
  pickpocket: { quand: ['Avant', 'ta carte'], texte: 'Prends une carte au hasard dans la main d’un adversaire et donne-lui une des tiennes.', rien: 'Aucun adversaire n’a de carte à te céder.' },
  sosie: { quand: ['Avec', 'ta carte'], texte: 'Ta carte prend la valeur de la dernière carte posée au milieu.', rien: 'Il faut une carte au milieu, d’une autre valeur que les tiennes.' },
  evasion: { quand: ['À la place', 'de ta carte'], texte: 'Défausse une carte et sors une bille de ta réserve, sans As ni Roi.', rien: 'Aucune bille ne peut sortir de ta réserve.' },
  boomerang: { quand: ['Hors', 'de ton tour'], texte: 'Garde-la. Quand un adversaire renvoie une de tes billes, la sienne repart aussi dans sa réserve.', rien: '' },
  quart: { quand: ['Toute la table', 'un tour'], texte: 'À la place de ta carte (tu en défausses une). Le plateau tourne : pendant un tour de table, chacun joue les billes de son voisin de gauche. Les billes rentrées ne bougent pas.', rien: 'Il te faut une carte à défausser.' },
  arriere: { quand: ['Toute la table', 'un tour'], texte: 'À la place de ta carte (tu en défausses une). Pendant un tour de table, les cartes de 2 à 10 de tes adversaires les font reculer.', rien: 'Il te faut une carte à défausser.' },
  treve: { quand: ['Toute la table', 'un tour'], texte: 'En plus de ta carte. Pendant un tour de table, personne ne renvoie personne : on ne peut plus s’arrêter sur une bille.', rien: '' },
};
export const FAMILLES: Record<Famille, { nom: string; sous: string; fond: string; encre: string }> = {
  clin: { nom: 'Clin d’œil', sous: 'Les petites : elles aident, sans renverser la partie.', fond: '#ffcf1f', encre: '#16131f' },
  coup: { nom: 'Coup de théâtre', sous: 'Les fortes.', fond: '#ff5433', encre: '#16131f' },
  chambard: { nom: 'Grand chambard', sous: 'Toute la table, pendant un tour.', fond: '#3b5bff', encre: '#ffffff' },
};
export const familleDe = (c: CarteRebond) => FAMILLES[FAMILLE[c]];
/** Les 11 cartes, dans l'ordre de la maquette. */
export const LES_ONZE: CarteRebond[] = ['cape', 'barrage', 'double', 'mains', 'pickpocket', 'sosie', 'evasion', 'boomerang', 'quart', 'arriere', 'treve'];
/** Pourquoi la carte reste en main. */
export const raison = (r: Refus, c: CarteRebond): string => ({
  '': '', rien: '', cible: FICHES[c].rien,
  seule: 'Garde-la : elle part toute seule quand un adversaire renvoie une de tes billes.',
  tour: 'Tu pourras la jouer à ton tour, avant ta carte.',
  equipe: 'Ton équipe a déjà joué un Rebondissement pendant cette donne.',
  page: 'Dernière page : une équipe a rentré 6 billes, les cartes rouges et bleues ne se jouent plus.',
})[r];

const dessin = (c: CarteRebond) => h('i', { class: 'rb-dessin', style: { backgroundImage: fondImage('rebond-' + c) } });
/** Tous les dessins, chargés d'avance quand la variante est jouée. */
export const chargerRebonds = () => Promise.all([...new Set(PAQUET), 'dos', 'rocher-film', 'drapeau-film', 'boomerang-film', 'cape-film'].map((n) => charger('rebond-' + n)));

/** La carte entière, large de `w` px (300 × 486 sur la maquette). */
export function carteRebond(c: CarteRebond, w = 300): HTMLElement {
  const f = familleDe(c), x = FICHES[c];
  return h('div', { class: 'rb-carte', role: 'img', 'aria-label': `${NOM_REBOND[c]}. ${x.texte}`, style: { width: w, height: w * 1.62 } },
    h('div', { class: 'rb-carte__in', style: { '--f': f.fond, '--fe': f.encre, scale: String(w / 300) } },
      h('div', { class: 'rb-carte__haut' }, h('b', null, f.nom), h('span', null, x.quand[0], h('br'), x.quand[1])),
      dessin(c), h('h3', null, NOM_REBOND[c]), h('p', null, x.texte)));
}
/** Son dos : la bille du logo, « Rebondissement ! ». */
export const dosRebond = (w = 300): HTMLElement =>
  h('div', { class: 'rb-dos', 'aria-hidden': 'true', style: { width: w, height: w * 1.433, backgroundImage: fondImage('rebond-dos'), '--e': String(w / 300) } });
/** La petite carte à portée de pouce : son dessin, cerclé de la couleur de sa famille ('?' : son dos). */
export const miniRebond = (c: CarteRebond | '?'): HTMLElement =>
  (c === '?' ? h('i', { class: 'rb-mini rb-mini--dos', style: { backgroundImage: fondImage('rebond-dos') } })
    : h('i', { class: 'rb-mini', style: { backgroundImage: fondImage('rebond-' + c), backgroundPosition: CADRE[c], '--f': familleDe(c).fond } }));
/** Le morceau du dessin qui se lit en tout petit. */
const CADRE: Record<CarteRebond, string> = {
  cape: '28% 50%', barrage: '62% 50%', double: '52% 50%', mains: '40% 50%', pickpocket: '20% 50%', sosie: '18% 50%',
  evasion: '50% 50%', boomerang: '46% 50%', quart: '50% 50%', arriere: '74% 50%', treve: '56% 50%',
};
