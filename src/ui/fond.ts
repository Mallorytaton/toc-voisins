// Le fond de la page suit l'écran affiché. Sur iPhone, l'écran du jeu ne se dessine pas toujours sous la barre d'état ni sous
// celle du bas : iOS 26 y étend la couleur d'un élément fixe collé au bord, et garde la dernière trouvée tant qu'il n'en voit pas
// de nouveau (la barre restait bleue, de la salle d'attente à la fin de partie). Deux liserés fixes, refaits à chaque écran, la lui
// donnent ; `theme-color` et le fond de la page servent aux autres téléphones.
const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

/** La couleur derrière tout l'écran, barres du téléphone comprises. Rend la précédente. */
export function fond(couleur: string): string {
  const avant = meta?.content ?? '';
  if (meta) meta.content = couleur;
  for (const e of [document.documentElement, document.body]) e.style.backgroundColor = couleur;
  for (const bord of ['top', 'bottom']) {
    document.querySelector(`.lisere--${bord}`)?.remove();
    const l = document.createElement('div');
    l.className = `lisere lisere--${bord}`;
    l.setAttribute('aria-hidden', 'true');
    l.style.backgroundColor = couleur;
    document.body.append(l);
  }
  return avant;
}

/** La même, prise sur l'écran qui vient d'être posé. */
export function fondDe(el: HTMLElement) {
  const s = getComputedStyle(el), c = s.backgroundColor;
  fond(/^rgba\(.*, 0\)$|^transparent$/.test(c) ? s.getPropertyValue('--app').trim() || '#ffcf1f' : c);
}
