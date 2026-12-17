// Connexion Firebase : Realtime Database + authentification anonyme.
// Les données du nouveau jeu sont rangées sous v2/, à côté de celles de l'ancien site.
import { type FirebaseApp, initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { type Database, getDatabase, goOffline, goOnline, onValue, ref } from 'firebase/database';
import { firebaseConfig } from './firebase-config';

export const ROOT = 'v2';
export const WEEK = 7 * 24 * 3600 * 1000;

let app: FirebaseApp | null = null;
let db: Database;
let uidPromise: Promise<string> | null = null;
let serverOffset = 0;

export function firebaseApp() {
  if (!app) {
    app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    onValue(ref(db, '.info/serverTimeOffset'), (s) => { serverOffset = Number(s.val()) || 0; });
  }
  return app;
}

export function database() {
  firebaseApp();
  return db;
}

/** Référence sous v2/ : node('rooms', code, 'meta'). */
export const node = (...parts: (string | number)[]) => ref(database(), [ROOT, ...parts].join('/'));

/** Heure du serveur Firebase (corrige l'horloge du téléphone). */
export const serverNow = () => Date.now() + serverOffset;

// ---------- Une connexion qui meurt sans prévenir ----------
// Quand un téléphone met l'app en veille, ou passe du wifi à la 4G, la connexion peut mourir sans que personne ne le lui
// dise : Firebase la croit ouverte, n'essaie pas de la refaire, et le joueur reste figé plusieurs tours en arrière jusqu'à
// ce qu'il ferme l'app. On demande donc régulièrement un signe de vie au serveur, et tout de suite au retour dans l'app.

/** Au retour dans l'app, le serveur a ce temps pour répondre ; ensuite, on refait la connexion (ms). */
const RETOUR_MS = 2500;
/** Pendant la partie : sans nouvelles depuis ce temps, on prend des nouvelles ; et le temps laissé pour répondre. */
const SILENCE_MS = 12_000, REPONSE_MS = 5000;

/**
 * Surveille la connexion. `signe` : une petite écriture que le serveur doit confirmer.
 * `vu` est à appeler à chaque nouvelle reçue du serveur ; `fin` arrête la surveillance.
 */
export function surveillerLien(signe: () => Promise<unknown>): { vu: () => void; fin: () => void } {
  let dernier = Date.now(), enCours = false, refaite = 0;
  const vu = () => { dernier = Date.now(); };
  const refaire = () => {
    // Pas deux fois coup sur coup : une connexion neuve a besoin d'un instant pour s'établir.
    if (Date.now() - refaite < 4000 || !navigator.onLine) return;
    refaite = Date.now();
    goOffline(db);
    goOnline(db);
  };
  const verifier = async (delai: number) => {
    if (enCours || document.visibilityState === 'hidden') return;
    enCours = true;
    let limite = 0;
    const repond = await Promise.race([
      // Refusée ou acceptée, peu importe : le serveur a répondu, la connexion vit.
      signe().then(() => true, () => true),
      new Promise<boolean>((r) => { limite = window.setTimeout(() => r(false), delai); }),
    ]);
    clearTimeout(limite);
    enCours = false;
    if (repond) vu(); else refaire();
  };
  const retour = () => void verifier(RETOUR_MS);
  const battement = window.setInterval(() => { if (Date.now() - dernier > SILENCE_MS) void verifier(REPONSE_MS); }, 3000);
  document.addEventListener('visibilitychange', retour);
  for (const ev of ['pageshow', 'focus', 'online']) window.addEventListener(ev, retour);
  return { vu, fin: () => {
    clearInterval(battement);
    document.removeEventListener('visibilitychange', retour);
    for (const ev of ['pageshow', 'focus', 'online']) window.removeEventListener(ev, retour);
  } };
}

/** Identifiant du joueur : le compte déjà connecté sur l'appareil (Google ou anonyme), sinon un compte anonyme. */
export function ensureAuth(): Promise<string> {
  if (!uidPromise) {
    const auth = getAuth(firebaseApp());
    uidPromise = (async () => {
      // On attend la session gardée sur l'appareil : sans ça, un compte Google serait remplacé par un anonyme.
      await auth.authStateReady();
      if (auth.currentUser) return auth.currentUser.uid;
      return (await signInAnonymously(auth)).user.uid;
    })().catch((e) => {
      uidPromise = null;
      throw e;
    });
  }
  return uidPromise;
}

/** Après un changement de compte : le prochain ensureAuth relit la session. */
export function resetAuthCache() {
  uidPromise = null;
}

/** Firebase supprime les tableaux vides et les valeurs nulles : on reconstruit des tableaux complets. */
export function arr<T>(x: unknown, len: number, def: (i: number) => T): T[] {
  const o = (x ?? {}) as Record<number, T>;
  return Array.from({ length: len }, (_, i) => (o[i] === undefined || o[i] === null ? def(i) : o[i]));
}

export function list<T>(x: unknown): T[] {
  if (!x) return [];
  return Array.isArray(x) ? x.filter((v) => v !== undefined && v !== null) : Object.values(x as Record<string, T>);
}
