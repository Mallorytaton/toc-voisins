import { describe, expect, it } from 'vitest';
import { PIECES } from '../src/ui/kit/pieces-data';
import { CATALOGUE, HEROS, type Recette, type Trait, auHasard, ecrire, estRecette, idDe, lire } from '../src/ui/kit/recette';

const traits = Object.keys(CATALOGUE) as Trait[];
/** Les pièces d'un trait qui viennent de Blender : la case du catalogue, et le nom de son image. */
const DESSINEES: Trait[] = ['cheveux', 'chapeau', 'oreilles', 'lunettes', 'tenue'];

describe('la recette d’un avatar', () => {
  it('s’écrit et se relit sans rien perdre', () => {
    let g = 7;
    const rnd = () => ((g = (g * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) {
      const r = auHasard(rnd), s = ecrire(r);
      expect(estRecette(s)).toBe(true);
      expect(lire(s)).toEqual(r);
    }
  });
  it('tient dans un champ court, sans caractère gênant', () => {
    const max = Object.fromEntries(traits.map((t) => [t, CATALOGUE[t].length - 1])) as Recette;
    expect(ecrire(max)).toMatch(/^h1-[0-9a-z]{14}$/);
    // Un chiffre par trait, en base 36 : une liste ne doit jamais dépasser 36 choix.
    for (const t of traits) expect(CATALOGUE[t].length).toBeLessThanOrEqual(36);
  });
  it('garde les six héros d’origine', () => {
    for (const k of ['tuque', 'lunettes', 'couronne', 'casquette', 'chignon', 'bandeau']) expect(lire(k)).toEqual(HEROS[k]);
    expect(idDe(lire('couronne'), 'chapeau')).toBe('couronne');
  });
  it('retombe sur ses pieds quand elle est abîmée, trop courte ou inconnue', () => {
    expect(lire('???')).toEqual(HEROS.tuque);
    expect(Object.values(lire('h1-')).every((n) => n === 0)).toBe(true);
    // Une fiche abîmée dans la base : champ absent, nombre, nom piégé.
    for (const x of [undefined, null, 42, {}, 'toString', '__proto__']) expect(lire(x as unknown as string)).toEqual(HEROS.tuque);
    const z = lire('h1-zzzzzzzzzzzzzzzzzz');
    for (const t of traits) expect(CATALOGUE[t][z[t]]).toBeDefined();
  });
  it('ne propose que des pièces qui existent', async () => {
    const { existsSync } = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { existsSync: (f: string) => boolean };
    for (const t of DESSINEES) for (const c of CATALOGUE[t]) {
      if (!c.id) continue;
      const images = ['t', 'f'].filter((g) => PIECES[`${t}_${c.id}-${g}`]);
      expect(images.length, `${t}_${c.id}`).toBeGreaterThan(0);
      for (const g of images) expect(existsSync(`public/rendus/avatar/${t}_${c.id}-${g}.webp`)).toBe(true);
    }
  });
});
