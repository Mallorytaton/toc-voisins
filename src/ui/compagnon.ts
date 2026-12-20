// Ta bille t'accompagne dans l'app : c'est elle qui t'accueille, commente et réagit (écrans vides, messages, initiation, BOUM).
// L'app n'a pas de mascotte : ses personnages sont les billes des joueurs, avec leur visage et leurs accessoires.
import { draftProfile } from '../app/profile';
import { h } from './dom';
import type { CharId, ColorName } from './kit/data';
import { avatar } from './kit/kit';
import type { Humeur } from './kit/perso';

/** Une bille-personnage, telle qu'on la connaît partout (perso et couleur). */
export interface Qui { char: CharId; color: ColorName }

/** Ta bille. Avant ton premier choix de perso, c'est celle que l'app propose. */
export const taBille = (humeur: Humeur = 'content', size = 96): HTMLElement => {
  const p = draftProfile();
  return avatar(p.char, p.color, size, humeur);
};

/** Une bille (la tienne, sauf si on en donne une autre) et une phrase dessous : écrans vides, messages. */
export const billeDit = (text: string, humeur: Humeur = 'content', qui: Qui = draftProfile(), size = 78): HTMLElement =>
  h('div', { class: 'bille-dit' }, avatar(qui.char, qui.color, size, humeur), h('p', { class: 'empty' }, text));
