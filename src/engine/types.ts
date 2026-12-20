// Types du moteur de Toc. Tout est sérialisable en JSON (aucun null, aucun undefined)
// pour passer tel quel dans Firebase Realtime Database.

export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'X';

/** Carte : rang + couleur + chiffre de jeu, ex. "KH0", "10S1", joker "XJ3". "?" = carte inconnue. */
export type Card = string;

export interface Variants {
  /** Le Valet avance de 11 au lieu d'échanger. */
  jackEleven: boolean;
  /** Le 5 fait avancer de 5 un pion d'un autre joueur. */
  fiveOthers: boolean;
  /** Pendant un 7, seuls les pions atteints (et non dépassés) sont pris. */
  sevenNoPassCapture: boolean;
  /** Un pion tout juste sorti sur sa case de départ bloque et ne peut pas être pris. */
  startBlocks: boolean;
  /** Nombre de jokers par jeu de cartes. */
  jokers: 0 | 2 | 4;
  /** Sans coup possible, on défausse une seule carte au choix (au lieu de toute sa main). */
  discardOne: boolean;
  /** Le Roi avance aussi de 13 (sinon il sert seulement à sortir). */
  kingThirteen: boolean;
  /** Le 7 peut se partager entre plus de deux pions (sinon un ou deux pions). */
  sevenAnyPawns: boolean;
  /**
   * Sortie de secours : après deux donnes de suite passées sans bille sur le parcours ni carte pour sortir,
   * on peut, à la donne suivante et toujours sans carte pour sortir, défausser deux cartes au choix pour sortir une bille.
   */
  rescueExit: boolean;
  /**
   * Rebondissements : un paquet de 14 cartes à part. Celui dont un adversaire renvoie une bille en pioche une, celui qui
   * passe sa donne sans bille sur le parcours aussi (src/engine/rebond.ts).
   */
  rebondissements: boolean;
}

// ---------- Les cartes Rebondissement ----------
/** Clin d'œil (jaune) : cape, barrage, double, mains, pickpocket, sosie. Coup de théâtre (rouge) : evasion, boomerang. Grand chambard (bleu) : quart, arriere, treve. */
export type CarteRebond = 'cape' | 'barrage' | 'double' | 'mains' | 'pickpocket' | 'sosie' | 'evasion' | 'boomerang' | 'quart' | 'arriere' | 'treve';

/** Ce qu'une carte laisse sur la table, le temps d'un tour. */
export interface Effet {
  c: 'cape' | 'barrage' | 'quart' | 'arriere' | 'treve';
  /** La place qui l'a joué */
  par: number;
  /** Les places qui n'ont pas encore eu leur tour sous cet effet */
  reste: number[];
  /** cape : la bille protégée ; barrage : la bille derrière laquelle le rocher est posé */
  ref?: PawnRef;
  /** barrage : la case du rocher */
  sq?: number;
}

/** Une carte vient d'être jouée : chaque téléphone montre la même scène. `n` augmente à chaque carte. */
export interface EvtRebond {
  n: number;
  c: CarteRebond;
  par: number;
  /** La place visée (mains, pickpocket), ou celle dont la bille repart (boomerang) */
  a?: number;
  ref?: PawnRef;
  sq?: number;
  /** sosie : la carte devenue une autre ; evasion, quart, arriere : la carte défaussée */
  card?: Card;
}

/** En ligne, un échange de cartes avec un joueur présent : c'est son téléphone qui ouvre sa main et répond. */
export interface Demande {
  c: 'mains' | 'pickpocket';
  par: number;
  a: number;
}

export interface Rebond {
  /** Le paquet, face cachée : vide pour qui ne doit pas le voir */
  pile: CarteRebond[];
  /** La carte tenue par chaque place : '' si aucune, '?' si on ne sait pas laquelle */
  tenus: (CarteRebond | '?' | '')[];
  /** Une seule par équipe et par donne */
  joue: boolean[];
  effets: Effet[];
  /** Double page : la place qui doit encore jouer sa 2e carte, -1 si aucune */
  double: number;
  demande: Demande | '';
  /** Les dernières cartes jouées (une Évasion peut déclencher un Boomerang : deux scènes dans le même coup) */
  evts: EvtRebond[];
}

/**
 * Règles de base (celles de Mallory) : l'As sort ou avance de 1, le Roi sert seulement à sortir,
 * le 4 recule de 4, le 7 avance un pion ou se partage entre deux, sans prendre les pions dépassés,
 * le Valet échange un de ses pions avec un autre (partenaire ou adversaire), et toutes les autres
 * cartes avancent de leur valeur (Dame 12). Pas de joker.
 */
export const DEFAULT_VARIANTS: Variants = {
  jackEleven: false,
  fiveOthers: false,
  sevenNoPassCapture: true,
  startBlocks: true,
  jokers: 0,
  discardOne: false,
  kingThirteen: false,
  sevenAnyPawns: false,
  rescueExit: false,
  rebondissements: false,
};

/**
 * Position d'un pion, exprimée en progression depuis sa propre case de départ :
 *  -1            : à la base
 *  0 .. L-1      : sur le parcours (0 = case de départ, L-2 = case d'entrée en maison)
 *  L+1 .. L+4    : cases maison 1 à 4
 */
export interface Pawn {
  p: number;
  /** Vient de sortir sur sa case de départ (et n'a pas encore bougé). */
  fresh: boolean;
}

export interface PawnRef {
  s: number;
  i: number;
}

export type Phase = 'deal' | 'exchange' | 'play' | 'over';

export interface SevenPart {
  pawn: PawnRef;
  steps: number;
  /** La bille dépasse l'entrée de sa maison et refait un tour */
  lap?: boolean;
}

export type Move =
  /** pair : sortie de secours (variante rescueExit), `card` puis `pair` sont défaussées pour sortir la bille ; `as` est alors le rang de `card`. */
  | { kind: 'exit'; card: Card; as: Rank; pawn: PawnRef; pair?: Card }
  | { kind: 'step'; card: Card; as: Rank; pawn: PawnRef; steps: number; lap?: boolean }
  | { kind: 'swap'; card: Card; as: Rank; pawn: PawnRef; target: PawnRef }
  | { kind: 'seven'; card: Card; as: Rank; parts: SevenPart[] }
  /** card : la carte défaussée (variante discardOne), '' pour toute la main. */
  | { kind: 'discard'; card: Card };

export interface LogEntry {
  seat: number;
  /** Texte en français ; "@3" est remplacé par le nom du joueur à la place 3. */
  text: string;
  card: Card;
  /** Une carte Rebondissement a été jouée */
  r?: CarteRebond;
}

/** Dernier coup joué, pour que chaque client rejoue la même animation. */
export interface LastMove {
  seat: number;
  move: Move;
}

/** Compteurs de la partie, par place (statistiques des tournois). */
export interface GameStats {
  /** Billes adverses renvoyées dans leur réserve */
  captures: number[];
  /** Billes sorties de la réserve */
  exits: number[];
  /** Cartes jouées par place, par valeur (« 7 » : 3) — la carte fétiche des fiches de joueur */
  cards: Record<string, number>[];
}

export interface GameState {
  n: number;
  variants: Variants;
  pawns: Pawn[][];
  hands: Card[][];
  deck: Card[];
  dealNo: number;
  dealer: number;
  turn: number;
  phase: Phase;
  /** Carte donnée au partenaire pendant l'échange ('' = pas encore donnée). */
  exchange: Card[];
  /** A défaussé sa main faute de coup possible pendant cette donne. */
  passed: boolean[];
  /** Donnes de suite où la place a dû défausser sans bille sur le parcours (sortie de secours) ; remis à zéro dès qu'elle sort une bille. */
  stuck: number[];
  /** A dû défausser pendant cette donne sans bille sur le parcours. */
  stuckNow: boolean[];
  /** Équipe gagnante, -1 tant que la partie continue. */
  winner: number;
  log: LogEntry[];
  /** Dernière carte jouée ('' si aucune). */
  lastCard: Card;
  /** Pions renvoyés à la base par le dernier coup (pour l'animation). */
  lastCaptures: PawnRef[];
  /** Dernier coup de la donne ('' au début d'une donne). */
  lastMove: LastMove | '';
  /** Compteurs de la partie (captures, sorties) par place. */
  stats: GameStats;
  /** Les cartes Rebondissement ; '' quand la variante n'est pas jouée. */
  rebond: Rebond | '';
  /** Début de la partie (ms), fixé par l'appelant ; 0 si inconnu. */
  startedAt: number;
  /** Incrémenté à chaque modification (contrôle de concurrence côté Firebase). */
  v: number;
}
