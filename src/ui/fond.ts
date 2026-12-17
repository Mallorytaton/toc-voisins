// Le fond de la page suit l'écran affiché. Sur iPhone, l'écran du jeu ne se dessine pas toujours sous la barre d'état ni sous
// celle du bas : c'est la couleur de la page (et `theme-color`) qui s'y voit. Sans ça, deux bandeaux d'une autre couleur.
const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

/** La couleur derrière tout l'écran, barres du téléphone comprises. Rend la précédente. */
export function fond(couleur: string): string {
  const avant = meta?.content ?? '';
  if (meta) meta.content = couleur;
  for (const e of [document.documentElement, document.body]) e.style.backgroundColor = couleur;
  return avant;
}

/** La même, prise sur l'écran qui vient d'être posé. */
export function fondDe(el: HTMLElement) {
  const s = getComputedStyle(el), c = s.backgroundColor;
  fond(/^rgba\(.*, 0\)$|^transparent$/.test(c) ? s.getPropertyValue('--app').trim() || '#ffcf1f' : c);
}
