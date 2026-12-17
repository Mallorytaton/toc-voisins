// La recette d'un avatar : ce que le joueur a choisi dans l'atelier, en quelques chiffres. Elle est rangée dans le champ
// `char` du profil (« h1-… ») : elle voyage donc partout où voyage le perso (table, amis, classement, albums, image partagée),
// sans rien changer aux données en ligne. Les six héros d'origine sont des recettes toutes prêtes.
// Les listes ne font que s'allonger par la fin : l'ordre est enregistré dans les profils.
import type { CharId, ColorName } from './data';

export interface Choix { id: string; nom: string; /** couleur affichée dans l'atelier */ c?: string }
const v = (id: string, nom: string, c?: string): Choix => ({ id, nom, c });

export const CATALOGUE = {
  yeux: [v('ronds', 'Ronds'), v('petillants', 'Pétillants'), v('billes', 'Billes'), v('cils', 'Grands cils'), v('dodo', 'Rêveurs'), v('chat', 'Félins'), v('etoiles', 'Étoilés'), v('coeurs', 'Amoureux')],
  iris: [v('noisette', 'Noisette', '#8a4b22'), v('bleu', 'Bleu', '#2f8cff'), v('vert', 'Vert', '#23a866'), v('violet', 'Violet', '#8a4dff'), v('rose', 'Rose', '#ff4f9a'), v('ambre', 'Ambre', '#f09a12'), v('gris', 'Gris', '#6f7f99'), v('rouge', 'Rouge', '#e8372a')],
  bouche: [v('sourire', 'Grand sourire'), v('petit', 'Petit sourire'), v('chat', 'Minou'), v('dents', 'Dents de lapin'), v('langue', 'Langue tirée'), v('o', 'Oh !'), v('canine', 'Canine'), v('moue', 'Bisou')],
  sourcils: [v('fins', 'Fins'), v('epais', 'Épais'), v('ronds', 'Petits points'), v('aucun', 'Sans')],
  details: [v('joues', 'Joues roses'), v('rousseur', 'Taches de rousseur'), v('coeurs', 'Cœurs'), v('moustaches', 'Moustaches de chat'), v('pansement', 'Pansement'), v('etoiles', 'Étoiles'), v('moustache', 'Moustache'), v('aucun', 'Rien')],
  cheveux: [v('', 'Sans'), v('meche', 'Mèche'), v('bol', 'Frange'), v('ebouriffe', 'Ébouriffés'), v('couettes', 'Couettes'), v('boucles', 'Boucles'), v('chignon', 'Chignon'), v('long', 'Longs'), v('crete', 'Crête'), v('pics', 'En pics'), v('palmier', 'Palmier'), v('queue', 'Queue de cheval')],
  tCheveux: [v('assorti', 'Assortis', ''), v('noir', 'Noir', '#3a3348'), v('brun', 'Brun', '#7a4526'), v('chatain', 'Châtain', '#b9743a'), v('roux', 'Roux', '#ff8a2b'), v('blond', 'Blond', '#ffd55a'), v('platine', 'Platine', '#f6efdf'), v('rose', 'Rose', '#ff86bd'), v('bleu', 'Bleu', '#45a6ff'), v('menthe', 'Menthe', '#4fdcb4'), v('violet', 'Violet', '#a87bff')],
  chapeau: [v('', 'Sans'), v('tuque', 'Tuque'), v('casquette', 'Casquette'), v('couronne', 'Couronne'), v('bandeau', 'Bandeau'), v('paille', 'Chapeau de paille'), v('hautdeforme', 'Haut-de-forme'), v('sorcier', 'Sorcier'), v('viking', 'Viking'), v('chef', 'Toque'), v('beret', 'Béret'), v('fete', 'Cotillon'), v('casque', 'Casque audio'), v('noeud', 'Nœud'), v('fleur', 'Fleur'), v('aureole', 'Auréole')],
  tChapeau: [] as Choix[],
  oreilles: [v('', 'Sans'), v('chat', 'Chat'), v('lapin', 'Lapin'), v('ours', 'Ours'), v('chien', 'Chien'), v('souris', 'Souris'), v('antennes', 'Antennes'), v('cornes', 'Cornes'), v('licorne', 'Licorne')],
  lunettes: [v('', 'Sans'), v('rondes', 'Rondes'), v('soleil', 'Soleil'), v('etoiles', 'Étoiles'), v('coeurs', 'Cœurs'), v('masque', 'Masque de héros'), v('monocle', 'Monocle'), v('pirate', 'Pirate')],
  tLunettes: [] as Choix[],
  tenue: [v('', 'Sans'), v('echarpe', 'Écharpe'), v('noeudpap', 'Nœud papillon'), v('cape', 'Cape'), v('col', 'Grelot'), v('perles', 'Collier'), v('cravate', 'Cravate')],
  tTenue: [] as Choix[],
} satisfies Record<string, Choix[]>;
/** Les couleurs des vêtements, des chapeaux et du masque. */
const TISSUS: Choix[] = [v('bleu', 'Bleu', '#3b5bff'), v('rouge', 'Rouge', '#ff5433'), v('jaune', 'Jaune', '#ffcf1f'), v('turquoise', 'Turquoise', '#19c6a4'), v('violet', 'Violet', '#9b6bff'), v('rose', 'Rose', '#ff7ab8'), v('nuit', 'Nuit', '#39348c'), v('creme', 'Crème', '#fff3dc'), v('noir', 'Noir', '#3a3348'), v('vert', 'Vert', '#5cc93b'), v('orange', 'Orange', '#ff9130'), v('ciel', 'Ciel', '#6fd0ff')];
CATALOGUE.tChapeau = CATALOGUE.tLunettes = CATALOGUE.tTenue = TISSUS;

export type Trait = keyof typeof CATALOGUE;
export type Recette = Record<Trait, number>;
/** L'ordre des chiffres dans la recette écrite : on n'y touche plus, on ajoute à la fin. */
const ORDRE: Trait[] = ['yeux', 'iris', 'bouche', 'sourcils', 'details', 'cheveux', 'tCheveux', 'chapeau', 'tChapeau', 'oreilles', 'lunettes', 'tLunettes', 'tenue', 'tTenue'];
const PREFIXE = 'h1-';

export const choix = (t: Trait, id: string) => Math.max(0, CATALOGUE[t].findIndex((c) => c.id === id));
export const idDe = (r: Recette, t: Trait) => CATALOGUE[t][r[t]]?.id ?? CATALOGUE[t][0].id;
export const couleurDe = (r: Recette, t: Trait) => CATALOGUE[t][r[t]]?.c ?? CATALOGUE[t][0].c ?? '';

const faire = (o: Partial<Record<Trait, string>>): Recette => Object.fromEntries(ORDRE.map((t) => [t, o[t] === undefined ? 0 : choix(t, o[t]!)])) as Recette;
/** Les six héros d'origine, tels qu'on les connaît. */
export const HEROS: Record<string, Recette> = {
  tuque: faire({ chapeau: 'tuque', tChapeau: 'bleu', cheveux: 'meche', tCheveux: 'chatain', iris: 'noisette' }),
  lunettes: faire({ yeux: 'petillants', iris: 'vert', lunettes: 'rondes', cheveux: 'meche', tCheveux: 'brun', bouche: 'dents' }),
  couronne: faire({ chapeau: 'couronne', iris: 'bleu', sourcils: 'epais', bouche: 'canine', tenue: 'cape', tTenue: 'rouge' }),
  casquette: faire({ chapeau: 'casquette', tChapeau: 'nuit', iris: 'ambre', details: 'rousseur', cheveux: 'ebouriffe', tCheveux: 'roux' }),
  chignon: faire({ yeux: 'cils', iris: 'violet', cheveux: 'chignon', tCheveux: 'assorti', bouche: 'petit', tenue: 'perles', tTenue: 'creme' }),
  bandeau: faire({ chapeau: 'bandeau', tChapeau: 'creme', yeux: 'petillants', iris: 'rose', cheveux: 'pics', tCheveux: 'assorti', bouche: 'chat' }),
};

/** L'avatar montré sur le bouton « Créer mon avatar ». */
export const EXEMPLE = faire({ yeux: 'petillants', iris: 'violet', cheveux: 'couettes', tCheveux: 'rose', oreilles: 'chat', tenue: 'noeudpap', tTenue: 'jaune', bouche: 'chat' });

export const ecrire = (r: Recette): CharId => (PREFIXE + ORDRE.map((t) => (r[t] ?? 0).toString(36)).join('')) as CharId;
export const estRecette = (char: unknown): char is string => typeof char === 'string' && char.startsWith(PREFIXE);
/** Lit une recette ; un héros d'origine rend la sienne, et une valeur inconnue (ou abîmée) retombe sur le premier héros. */
export function lire(char: string): Recette {
  if (!estRecette(char)) return (Object.hasOwn(HEROS, String(char)) && HEROS[char]) || HEROS.tuque;
  const s = char.slice(PREFIXE.length);
  return Object.fromEntries(ORDRE.map((t, i) => {
    const n = parseInt(s[i] ?? '0', 36);
    return [t, n >= 0 && n < CATALOGUE[t].length ? n : 0];
  })) as Recette;
}

/** Un avatar au hasard, mais composé : pas tout à la fois, et des couleurs qui se répondent. */
export function auHasard(rnd: () => number = Math.random): Recette {
  const n = (t: Trait) => Math.floor(rnd() * CATALOGUE[t].length), peut = (t: Trait, p: number) => (rnd() < p ? 1 + Math.floor(rnd() * (CATALOGUE[t].length - 1)) : 0);
  const tissu = n('tChapeau');
  return {
    yeux: n('yeux'), iris: n('iris'), bouche: n('bouche'), sourcils: n('sourcils'), details: n('details'),
    cheveux: peut('cheveux', 0.8), tCheveux: n('tCheveux'), chapeau: peut('chapeau', 0.5), tChapeau: tissu, oreilles: peut('oreilles', 0.45),
    lunettes: peut('lunettes', 0.3), tLunettes: n('tLunettes'), tenue: peut('tenue', 0.6), tTenue: rnd() < 0.5 ? tissu : n('tTenue'),
  };
}

/** Couleur assortie à la bille, un ton plus soutenu (cheveux « assortis »). */
export const ASSORTI: Record<ColorName, string> = { coral: '#c93a1e', blue: '#2440d6', yellow: '#e39b00', teal: '#0c8f76', violet: '#6f3fdb', rose: '#de4a8c' };
