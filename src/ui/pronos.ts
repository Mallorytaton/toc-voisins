// Les pronostics à l'écran : la feuille où l'on vote avant la première carte, l'annonce au premier BOUM, et le verdict à la fin.
import { type Prono, type Verdict, liste } from '../app/pronos';
import { h } from './dom';
import { type CharId, type ColorName, TEAM_BG, TEAM_INK, TEAM_NAMES } from './kit/data';
import { avatar, button } from './kit/kit';
import type { Humeur } from './kit/perso';
import './pronos.css';

export interface Assis { seat: number; nom: string; char: CharId; color: ColorName; moi: boolean }

/** « Tu avais tout vu », « Zoé avait tout vu », « Zoé et toi aviez tout vu », « Zoé et Mimi avaient tout vu ». */
const phrase = (qui: Assis[], suite: (verbe: string) => string): string => {
  const toi = qui.some((q) => q.moi), noms = qui.filter((q) => !q.moi).map((q) => q.nom);
  if (toi && !noms.length) return 'Tu ' + suite('avais');
  return `${liste(noms, toi)} ${suite(toi ? 'aviez' : noms.length > 1 ? 'avaient' : 'avait')}`;
};

/** Les deux questions. `joueurs` : dans l'ordre du tour, à partir de toi ; `sienne` : ton équipe, montrée en premier. */
export function feuillePronos(o: { joueurs: Assis[]; equipes: number; sienne: number; voter: (p: Prono) => void; passer: () => void; jamais: () => void }): HTMLElement[] {
  let b = -1, w = -1;
  const ok = button('C’est voté !', 'primary', () => o.voter({ b, w }), { size: 'md', block: true, disabled: true });
  const question = (titre: string, cls: string, choix: { v: number; label: string; el: (HTMLElement | null)[]; style?: Record<string, string> }[], prendre: (v: number) => void) => {
    const btns = choix.map((c) => h('button', {
      class: cls, type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': c.label, style: c.style ?? {},
      onclick: () => {
        prendre(c.v);
        btns.forEach((x, i) => x.setAttribute('aria-checked', String(choix[i].v === c.v)));
        ok.disabled = b < 0 || w < 0;
      },
    }, ...c.el));
    return h('div', { class: 'prono__q' }, h('b', null, titre), h('div', { class: 'prono__choix', role: 'radiogroup', 'aria-label': titre, style: { '--n': String(choix.length === 6 ? 3 : choix.length) } }, ...btns));
  };
  const equipes = [o.sienne, ...Array.from({ length: o.equipes }, (_, t) => t).filter((t) => t !== o.sienne)];
  return [
    h('span', { class: 'sheet__title' }, 'Tes pronostics'),
    h('span', { class: 'sheet__text' }, 'Personne ne voit ta réponse avant l’heure. Rien à gagner, sauf le droit de te vanter.'),
    question('Qui fera le premier BOUM ?', 'prono__qui', o.joueurs.map((j) => ({ v: j.seat, label: j.moi ? 'Toi' : j.nom, el: [avatar(j.char, j.color, 50), h('span', null, j.moi ? 'Toi' : j.nom)] })), (v) => { b = v; }),
    question('Qui va gagner ?', 'prono__eq', equipes.map((t) => ({
      v: t, label: `L’équipe ${TEAM_NAMES[t]}`, style: { '--eq': TEAM_BG[t], '--eqi': TEAM_INK[t] },
      el: [h('span', { class: 'prono__duo' }, ...o.joueurs.filter((j) => j.seat % o.equipes === t).map((j) => avatar(j.char, j.color, 38))), h('span', null, TEAM_NAMES[t])],
    })), (v) => { w = v; }),
    ok,
    h('div', { class: 'deux-liens' },
      h('button', { class: 'link-btn', type: 'button', onclick: o.passer }, 'Passer'),
      h('button', { class: 'link-btn', type: 'button', onclick: o.jamais }, 'Ne plus demander')),
  ];
}

/** Au premier BOUM : qui l'avait dit. */
export function annoncePremier(par: Assis, justes: Assis[]): HTMLElement {
  return h('div', { class: 'g-prono', role: 'status' },
    h('span', { class: 'g-prono__tetes', 'aria-hidden': 'true' }, ...(justes.length ? justes.slice(0, 3).map((j) => avatar(j.char, j.color, 40, 'joie')) : [avatar(par.char, par.color, 40, 'malin')])),
    h('span', { class: 'g-prono__t' }, h('b', null, `Premier BOUM : ${par.moi ? 'toi' : par.nom}`),
      h('span', null, justes.length ? phrase(justes, (v) => `l’${v} dit !`) : 'Personne ne l’avait vu venir !')));
}

/** Ceux qui ont tout bon (ou tout ce qui pouvait l'être, quand il n'y a pas eu de BOUM). */
const devins = (v: Verdict[]) => v.filter((x) => x.gagne && x.boum !== false);

/** L'étiquette de l'écran de fin : elle ouvre le verdict. */
export const etiquettePronos = (v: Verdict[], qui: (s: number) => Assis): string => {
  const d = devins(v).map((x) => qui(x.seat));
  return d.length ? (d.length > 2 ? `${d.length} joueurs avaient tout vu !` : phrase(d, (x) => `${x} tout vu !`)) : 'Personne n’avait tout vu';
};

/** Le verdict : la bonne réponse, puis chacun avec ce qu'il avait dit. */
export function feuilleVerdict(o: { verdicts: Verdict[]; qui: (s: number) => Assis; premier: number | null; boums: boolean; gagnants: number; fermer: () => void }): HTMLElement[] {
  const nom = (s: number) => { const q = o.qui(s); return q.moi ? 'Toi' : q.nom; };
  const puce = (t: string, ok: boolean | null) => h('span', { class: 'verdict__puce' + (ok === null ? '' : ok ? ' verdict__puce--ok' : ' verdict__puce--non') },
    ok === null ? null : h('i', { 'aria-hidden': 'true' }, ok ? '✓' : '✗'), h('span', null, t), ok === null ? null : h('span', { class: 'sr' }, ok ? ' (juste)' : ' (faux)'));
  const tete = (x: Verdict): Humeur => (x.gagne && x.boum !== false ? 'joie' : x.points ? 'content' : 'ko');
  return [
    h('span', { class: 'sheet__title' }, 'Le verdict'),
    h('div', { class: 'verdict__vrai' },
      h('span', null, 'Premier BOUM', h('b', null, o.premier !== null ? nom(o.premier) : o.boums ? 'Pas vu' : 'Aucun')),
      h('span', null, 'Gagnants', h('b', null, TEAM_NAMES[o.gagnants]))),
    h('div', { class: 'verdict__l' }, ...o.verdicts.map((x) => {
      const q = o.qui(x.seat);
      return h('div', { class: 'verdict__j' + (q.moi ? ' verdict__j--moi' : '') }, avatar(q.char, q.color, 46, tete(x)),
        h('div', null, h('b', null, nom(x.seat)), h('div', { class: 'verdict__puces' }, puce(`BOUM : ${nom(x.b)}`, x.boum), puce(TEAM_NAMES[x.w], x.gagne))));
    })),
    button('Fermer', 'white', o.fermer, { size: 'md', block: true }),
  ];
}
