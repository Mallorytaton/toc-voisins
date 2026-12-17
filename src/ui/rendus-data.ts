// Écrit par blender/planches.py : les cotes des images rendues par Blender (public/rendus). Ne pas modifier à la main.
/** Planches animées : colonnes, rangées, nombre d’images, côté d’une image (px). */
export const FEUILLES = {
  'motif-classique': [6, 4, 24, 160],
  'motif-rayee': [6, 4, 24, 160],
  'motif-pois': [6, 4, 24, 160],
  'motif-cristal': [6, 4, 24, 160],
  'motif-lave': [6, 4, 24, 160],
  'motif-or': [6, 4, 24, 160],
  'motif-galaxie': [6, 4, 24, 160],
  'explosion': [6, 4, 24, 320],
  'poussiere': [5, 2, 10, 112],
  'etoile': [6, 2, 12, 80],
  'confetti': [6, 2, 12, 48],
  'coupe': [6, 4, 24, 260],
  'ecrase-a': [4, 4, 16, 300],
  'ecrase-b': [4, 4, 16, 300],
  'ecrase-e': [4, 4, 16, 300],
} as const;
/** Les mots en volume : proportion du cadre, puis la place de chaque lettre dedans (x, y, largeur, hauteur). */
export const MOTS: Record<string, { ratio: number; lettres: number[][] }> = {
  boum: { ratio: 1.9286, lettres: [[0.075, 0.4946, 0.1926, 0.4446], [0.2176, 0.4179, 0.1769, 0.4536], [0.3667, 0.3661, 0.1806, 0.4554], [0.5111, 0.2232, 0.2287, 0.5268], [0.7648, 0.0625, 0.1602, 0.5714]] },
  victoire: { ratio: 3.0, lettres: [[0.0333, 0.3175, 0.15, 0.595], [0.1483, 0.345, 0.0917, 0.5575], [0.2217, 0.345, 0.135, 0.5225], [0.3117, 0.2925, 0.1158, 0.555], [0.4117, 0.27, 0.1475, 0.555], [0.53, 0.2625, 0.0925, 0.5575], [0.6042, 0.265, 0.1442, 0.52], [0.7142, 0.195, 0.1225, 0.57], [0.8508, 0.0875, 0.1158, 0.6425]] },
};
