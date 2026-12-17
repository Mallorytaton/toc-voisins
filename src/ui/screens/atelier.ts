// L'atelier : chacun compose son avatar, pièce par pièce (src/ui/kit/recette.ts). Le héros est en grand sur sa scène et
// réagit à chaque choix ; dessous, chaque case montre ton avatar avec la pièce proposée, pas la pièce toute seule.
import { draftProfile, getProfile, saveProfile } from '../../app/profile';
import { syncProfile } from '../../net/social';
import { etincelles } from '../board/etincelles';
import { DEMO } from '../demo';
import { h, toast } from '../dom';
import { haptic } from '../haptics';
import { COLOR_NAMES, type CharId, type ColorName } from '../kit/data';
import { PIECES } from '../kit/pieces-data';
import { ASSORTI, CATALOGUE, type Recette, type Trait, auHasard, ecrire, idDe, lire } from '../kit/recette';
import { avatar, backButton, button, icon } from '../kit/kit';
import { type Humeur, perso, regarder, setHumeur } from '../kit/perso';
import { ROUTES, go } from '../nav';
import { burstEl } from '../planche';
import { calme } from '../rendus';
import { sfx } from '../sound';

/** Le perso choisi pendant l'inscription, avant d'avoir un profil (écran « Choisis ton héros »). */
export const brouillon: { char: CharId | null; color: ColorName | null; nick: string } = { char: null, color: null, nick: '' };

type Onglet = { id: Trait | 'couleur'; nom: string; teinte?: Trait };
const ONGLETS: Onglet[] = [
  { id: 'couleur', nom: 'Couleur' }, { id: 'yeux', nom: 'Yeux', teinte: 'iris' }, { id: 'bouche', nom: 'Bouche' }, { id: 'cheveux', nom: 'Cheveux', teinte: 'tCheveux' },
  { id: 'chapeau', nom: 'Chapeau', teinte: 'tChapeau' }, { id: 'oreilles', nom: 'Oreilles' }, { id: 'lunettes', nom: 'Lunettes', teinte: 'tLunettes' },
  { id: 'tenue', nom: 'Tenue', teinte: 'tTenue' }, { id: 'details', nom: 'Détails' }, { id: 'sourcils', nom: 'Sourcils' },
];
const NOM_COULEUR: Record<ColorName, string> = { coral: 'Rouge', blue: 'Bleu', yellow: 'Jaune', teal: 'Turquoise', violet: 'Violet', rose: 'Rose' };
const DE = 'M5 4h14a1.500 1.500 0 0 1 1.500 1.500v13a1.500 1.500 0 0 1 -1.500 1.500h-14a1.500 1.500 0 0 1 -1.500 -1.500v-13a1.500 1.500 0 0 1 1.500 -1.500z M8 8.500h.01 M16 8.500h.01 M12 12h.01 M8 15.500h.01 M16 15.500h.01';
const RETOUR = 'M9 7 L4.500 11.500 L9 16 M5 11.500 h9 a5 5 0 0 1 0 10 h-3';

/** La couleur d'une pièce se choisit-elle ? (Certaines gardent la leur : la couronne, les lunettes de soleil…) */
const seTeinte = (r: Recette, o: Onglet) => {
  if (!o.teinte) return false;
  if (o.id === 'yeux') return true;
  const id = idDe(r, o.id as Trait);
  return !!id && !!PIECES[`${o.id}_${id}-t`];
};

export function atelierScreen(): { el: HTMLElement; cleanup: () => void } {
  const p = draftProfile(), neuf = !getProfile();
  let color: ColorName = brouillon.color ?? p.color;
  let r = lire(brouillon.char ?? p.char);
  let onglet = ONGLETS[1], humeur: Humeur = 'content', fini = false;
  const passe: { r: Recette; color: ColorName }[] = [];

  // ---------- La scène ----------
  const rayons = h('div', { class: 'at__fond', 'aria-hidden': 'true' }, h('i', { class: 'rays' }), h('i', { class: 'at__trame' }));
  const astre = h('div', { class: 'at__astre', 'aria-hidden': 'true' });
  const pose = h('div', { class: 'at__heros' });
  const eclats = etincelles(353, 300, 20, () => 1);
  const bulle = h('span', { class: 'at__bulle', 'aria-hidden': 'true' }, 'Touche-moi !');
  let heros = perso(ecrire(r), color, 178, humeur, { ombre: true });
  const scene = h('button', { class: 'at__scene', type: 'button', 'aria-label': 'Ton avatar : le toucher change son humeur', onclick: () => reagir() }, rayons, astre, eclats.el, pose, bulle);
  /** Le héros change : il s'écrase, rebondit, et quelques étoiles jaillissent. */
  const redessiner = (fete = true) => {
    heros = perso(ecrire(r), color, 178, humeur, { ombre: true });
    pose.replaceChildren(heros);
    astre.replaceChildren(...burstEl(color === 'yellow' ? '#fff' : '#ffcf1f', 15, 39, 6));
    if (!fete || calme()) return;
    pose.animate?.([
      { transform: 'scale(1.16,.8)' }, { transform: 'scale(.9,1.14) translateY(-16px)', offset: 0.35 }, { transform: 'scale(1.06,.95)', offset: 0.65 }, { transform: 'none' },
    ], { duration: 460, easing: 'ease-out' });
    eclats.etoiles(176, 160, 10, { force: 420, haut: 90, taille: 24, ms: 800 });
  };
  const HUMEURS: Humeur[] = ['joie', 'malin', 'panique', 'furieux', 'concentre', 'ko'];
  let tour = 0, calmeDans = 0;
  const humeurDe = (hu: Humeur, ms = 1800) => {
    humeur = hu;
    setHumeur(heros, ecrire(r), color, hu, { ombre: true });
    clearTimeout(calmeDans);
    calmeDans = window.setTimeout(() => { if (!fini) { humeur = 'content'; setHumeur(heros, ecrire(r), color, 'content', { ombre: true }); } }, ms);
  };
  const reagir = () => {
    bulle.hidden = true;
    haptic('bille');
    sfx('toc', tour * 2);
    humeurDe(HUMEURS[tour++ % HUMEURS.length]);
    if (!calme()) pose.animate?.([{ transform: 'none' }, { transform: 'scale(1.12,.86)', offset: 0.2 }, { transform: 'translateY(-30px) scale(.95,1.08)', offset: 0.5 }, { transform: 'scale(1.1,.9)', offset: 0.8 }, { transform: 'none' }], { duration: 520, easing: 'ease-in-out' });
  };
  // Il suit du regard le doigt (ou la souris) qui se promène dans l'atelier.
  const suivre = (e: PointerEvent) => {
    const b = heros.getBoundingClientRect();
    if (b.width) regarder(heros, (e.clientX - b.left - b.width / 2) / (b.width * 0.9), (e.clientY - b.top - b.height / 2) / (b.height * 1.1));
  };
  document.addEventListener('pointermove', suivre, { passive: true });
  document.addEventListener('pointerdown', suivre, { passive: true });

  // ---------- Les choix ----------
  const changer = (n: Recette, c: ColorName = color, rang = 0) => {
    passe.push({ r, color });
    if (passe.length > 40) passe.shift();
    const garde = c === color && n[onglet.id as Trait] !== r[onglet.id as Trait];
    r = n;
    color = c;
    defaire.disabled = false;
    haptic('touche');
    sfx('toc', rang % 8);
    redessiner();
    // Même onglet, même couleur : seules les cases choisies changent ; sinon, toutes les vignettes sont refaites.
    if (garde) { marquer(); teintes(); } else dessiner();
  };
  const onglets = h('div', { class: 'at__onglets scroll-x', role: 'tablist', 'aria-label': 'Les pièces de ton avatar' }, ...ONGLETS.map((o) => h('button', {
    class: 'at__onglet', type: 'button', role: 'tab',
    onclick: (e: Event) => {
      onglet = o;
      haptic('touche');
      // Seule la rangée d'onglets défile : scrollIntoView poussait aussi tout l'écran sur le côté avec les derniers onglets.
      const b = e.currentTarget as HTMLElement;
      onglets.scrollTo({ left: onglets.scrollLeft + b.getBoundingClientRect().left - onglets.getBoundingClientRect().left - (onglets.clientWidth - b.offsetWidth) / 2, behavior: calme() ? 'auto' : 'smooth' });
      dessiner();
      grille.scrollTop = 0;
    },
  }, o.nom)));
  const palette = h('div', { class: 'at__palette scroll-x', role: 'group', 'aria-label': 'La couleur' });
  const grille = h('div', { class: 'at__grille scroll-y', role: 'group' });
  const marquer = () => [...grille.children].forEach((b, i) => b.setAttribute('aria-pressed', String(onglet.id === 'couleur' ? COLOR_NAMES[i] === color : r[onglet.id] === i)));
  const teintes = () => {
    const t = onglet.teinte;
    palette.hidden = !t || !seTeinte(r, onglet);
    if (!t || palette.hidden) return;
    palette.replaceChildren(...CATALOGUE[t].map((c, i) => h('button', {
      class: 'at__teinte', type: 'button', 'aria-pressed': String(r[t] === i), 'aria-label': c.nom, style: { '--c': c.c || ASSORTI[color] },
      onclick: () => changer({ ...r, [t]: i }, color, i),
    })));
  };
  let lot = 0;
  const dessiner = () => {
    const moi = ++lot;
    [...onglets.children].forEach((b, i) => b.setAttribute('aria-selected', String(ONGLETS[i] === onglet)));
    teintes();
    const cases = onglet.id === 'couleur'
      ? COLOR_NAMES.map((c, i) => ({ nom: NOM_COULEUR[c], char: () => ecrire(r), c, choisir: () => changer(r, c, i) }))
      : CATALOGUE[onglet.id].map((x, i) => ({ nom: x.nom, char: () => ecrire({ ...r, [onglet.id as Trait]: i }), c: color, choisir: () => changer({ ...r, [onglet.id as Trait]: i }, color, i) }));
    const vues = cases.map((k) => h('span', { class: 'at__vue' }));
    grille.replaceChildren(...cases.map((k, i) => h('button', { class: 'at__case', type: 'button', onclick: k.choisir, style: { '--i': i } }, vues[i], h('span', null, k.nom))));
    marquer();
    // Les vignettes se composent l'une après l'autre : l'écran reste vif pendant ce temps.
    void (async () => {
      for (const [i, k] of cases.entries()) {
        if (moi !== lot || fini) return;
        vues[i].append(avatar(k.char(), k.c, 52));
        await new Promise((ok) => setTimeout(ok, 0));
      }
    })();
  };

  const defaire = h('button', { class: 'btn-round', type: 'button', 'aria-label': 'Annuler le dernier changement', disabled: true, onclick: () => {
    const q = passe.pop();
    if (!q) return;
    ({ r, color } = q);
    defaire.disabled = !passe.length;
    redessiner();
    dessiner();
  } }, icon(RETOUR, 20, 3)) as HTMLButtonElement;
  const hasard = h('button', { class: 'btn-round', type: 'button', 'aria-label': 'Un avatar au hasard', onclick: () => {
    hasard.animate?.([{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 420, easing: 'cubic-bezier(.3,1.3,.5,1)' });
    sfx('echange');
    changer(auHasard(), COLOR_NAMES[Math.floor(Math.random() * COLOR_NAMES.length)]);
    humeurDe('joie', 1200);
  } }, icon(DE, 22, 2.8));

  const valider = async () => {
    if (fini) return;
    humeurDe('joie', 4000);
    sfx('sortie');
    haptic('bravo');
    eclats.confettis(176, 150, 44, { force: 520, ms: 1500 });
    fini = true;
    const char = ecrire(r);
    if (neuf) Object.assign(brouillon, { char, color });
    else {
      saveProfile({ char, color });
      if (!DEMO && navigator.onLine) syncProfile().catch((e) => console.warn('profil', e));
    }
    await new Promise((ok) => setTimeout(ok, calme() ? 0 : 850));
    if (!neuf) toast('Ton avatar est prêt !', 1800);
    go(neuf ? ROUTES.pick : ROUTES.home);
  };

  redessiner(false);
  dessiner();
  // Ses yeux se posent sur toi, puis il te salue.
  setTimeout(() => { if (!fini) humeurDe('joie', 1400); }, 700);
  const el = h('div', { class: 'screen at', 'data-wide': '', 'data-tone': 'bleu' },
    h('div', { class: 'screen__head at__tete' }, backButton(() => go(neuf ? ROUTES.pick : ROUTES.home)), h('span', { class: 't-title' }, 'L’atelier'), h('div', { class: 'spacer' }), defaire, hasard),
    scene,
    h('div', { class: 'at__choix' }, onglets, h('div', { class: 'card at__boite' }, palette, grille)),
    button('C’est moi, ça !', 'primary', () => void valider(), { block: true }));
  return {
    el,
    cleanup: () => {
      fini = true;
      clearTimeout(calmeDans);
      eclats.stop();
      document.removeEventListener('pointermove', suivre);
      document.removeEventListener('pointerdown', suivre);
    },
  };
}
