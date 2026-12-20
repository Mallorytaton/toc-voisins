import { describe, expect, it } from 'vitest';
import { DEFAULT_VARIANTS } from '../src/engine';
import { drawRules, houseRules, houseSummary, modeName } from '../src/app/modes';
import { type RoomBits, tableFrom, tableOrder } from '../src/net/tables';

const NOW = 1_800_000_000_000;
const salle = (o: Omit<Partial<RoomBits>, 'meta'> & { meta?: Partial<NonNullable<RoomBits['meta']>> } = {}): RoomBits => ({
  seats: ['mimi', '', '', ''], players: { mimi: { name: 'Mimi', char: 'lunettes', color: 'yellow' }, coco: { name: 'Coco', char: 'casquette', color: 'teal' } }, presence: { mimi: true }, ...o,
  meta: { host: 'mimi', createdAt: NOW - 60_000, n: 4, status: 'waiting', ...o.meta },
});
const vue = (r: RoomBits, moi = 'fredo') => tableFrom('4821', r, moi, NOW);

describe('les tables ouvertes de la bande', () => {
  it('une salle qui attend se propose, avec ses places et son mode', () => {
    const t = vue(salle({ seats: { 0: 'mimi', 2: 'coco' }, meta: { variants: { rebondissements: true } } }))!;
    expect([t.host.name, t.free, t.players.map((p) => p.name), t.status, t.away]).toEqual(['Mimi', 2, ['Mimi', 'Coco'], 'waiting', false]);
    expect(modeName(t.variants)).toBe('Rebondissements');
  });
  it('complète, lancée, vide, trop vieille ou sur invitation : elle ne se propose pas', () => {
    expect(vue(salle({ seats: ['mimi', 'bot', 'coco', 'bot'] }))).toBeNull();
    expect(vue(salle({ meta: { status: 'playing' } }))).toBeNull();
    expect(vue(salle({ meta: { status: 'countdown' } }))).toBeNull();
    expect(vue(salle({ seats: null }))).toBeNull();
    expect(vue(salle({ meta: { createdAt: NOW - 8 * 86_400_000 } }))).toBeNull();
    expect(vue(salle({ meta: { prive: true } }))).toBeNull();
    expect(vue({ meta: null })).toBeNull();
  });
  it('une partie d’album ne se propose qu’à ses membres, et leur place les attend même une fois lancée', () => {
    const album = { league: '1234', title: 'Les voisins', reserved: ['mimi', 'fredo', 'coco', 'boss'] };
    expect(vue(salle({ meta: album }))?.title).toBe('Les voisins');
    expect(vue(salle({ meta: album }), 'inconnu')).toBeNull();
    const lancee = salle({ seats: ['mimi', 'fredo', 'coco', 'boss'], phase: 'play', meta: { ...album, status: 'playing' } });
    expect(vue(lancee)?.status).toBe('playing');
    expect(vue({ ...lancee, phase: 'over' })).toBeNull();
  });
  it('l’hôte parti envoyer le lien : la table reste là, signalée comme telle', () => {
    expect(vue(salle({ presence: { mimi: false } }))?.away).toBe(true);
  });
  it('deux tables ouvertes ensemble : tous les téléphones choisissent la même', () => {
    const p = (n: number) => Array.from({ length: n }, () => ({})) as never;
    const a = { code: '2000', createdAt: 10, players: p(1), away: false }, b = { code: '1000', createdAt: 20, players: p(1), away: false }, c = { code: '3000', createdAt: 30, players: p(2), away: false }, d = { ...c, code: '1', away: true };
    expect([b, d, a, c].sort(tableOrder).map((t) => t.code)).toEqual(['3000', '2000', '1000', '1']);
    expect(Math.sign(tableOrder(a, b))).toBe(-Math.sign(tableOrder(b, a)));
  });
});

describe('le mode et les règles maison', () => {
  it('toutes éteintes, ce sont les règles classiques', () => {
    expect(houseRules(DEFAULT_VARIANTS)).toEqual([]);
    expect([modeName(DEFAULT_VARIANTS), houseSummary(DEFAULT_VARIANTS)]).toEqual(['Classique', 'Sans règle maison']);
  });
  it('le résumé tient sur une ligne', () => {
    const v = { ...DEFAULT_VARIANTS, jokers: 2 as const, kingThirteen: true, sevenAnyPawns: true, startBlocks: false, discardOne: true };
    expect(houseSummary(v)).toBe('Roi à 13, Jokers et 3 autres');
  });
  it('le tirage donne une ou deux règles, garde le mode, et ne retombe jamais sur le même', () => {
    let v = { ...DEFAULT_VARIANTS, rebondissements: true };
    for (let k = 0; k < 300; k++) {
      const n = drawRules(v), ids = houseRules(n).map((r) => r.id).join();
      expect([1, 2]).toContain(houseRules(n).length);
      expect(ids).not.toBe(houseRules(v).map((r) => r.id).join());
      expect(n.rebondissements).toBe(true);
      v = n;
    }
  });
});
