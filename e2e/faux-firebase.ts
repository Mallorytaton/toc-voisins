// Une fausse base Firebase pour les tests : elle tourne dans le test, parle le même langage que la vraie (Realtime Database)
// et sert plusieurs téléphones à la fois. Rien ne part vers la vraie base. Elle sait aussi imiter la panne qui nous occupe :
// une connexion morte que le téléphone croit encore ouverte (app mise en veille, passage du wifi à la 4G).
import type { BrowserContext, WebSocketRoute } from '@playwright/test';

type Json = null | string | number | boolean | Json[] | { [k: string]: Json };
type Objet = { [k: string]: Json };
interface Ecoute { p: string; tag?: number; vide: boolean }
interface Poste { ctx: BrowserContext; ws: WebSocketRoute; ecoutes: Ecoute[]; adieu: Map<string, Json>; morte: boolean; tampon: string[]; reste: number; uid: string }

const morceaux = (p: string) => p.split('/').filter(Boolean);
const copie = <T>(x: T): T => JSON.parse(JSON.stringify(x ?? null)) as T;

export class FauxFirebase {
  racine: Json = null;
  private postes = new Map<BrowserContext, Poste[]>();
  /** Retard ajouté à chaque message, dans chaque sens (ms). */
  delai = 15;
  /** Un téléphone au réseau lent : son propre retard (ms). */
  lent = new Map<BrowserContext, number>();
  private nombre = new Map<BrowserContext, number>();
  /** Connexions ouvertes par ce téléphone depuis le début. */
  ouvertures(ctx: BrowserContext) { return this.nombre.get(ctx) ?? 0; }
  /** Écritures refusées (version déjà prise), pour les contrôles. */
  refus = 0;
  private suite = 0;

  lire(p: string): Json {
    let n: Json = this.racine;
    for (const k of morceaux(p)) n = n && typeof n === 'object' ? ((n as Objet)[k] ?? null) : null;
    return n;
  }

  /** Firebase range les valeurs comme un arbre : rien de vide, les listes deviennent des clés. */
  private ranger(x: Json): Json {
    if (x === null || typeof x !== 'object') return x;
    const o = x as Objet;
    if ('.sv' in o) return o['.sv'] === 'timestamp' ? Date.now() : null;
    const r: Objet = {};
    for (const [k, v] of Object.entries(o)) { const q = this.ranger(v); if (q !== null) r[k] = q; }
    return Object.keys(r).length ? r : null;
  }

  private poser(p: string, v: Json) {
    const ks = morceaux(p), val = this.ranger(v);
    if (!ks.length) { this.racine = val; return; }
    const aller = (n: Json, i: number): Json => {
      const o: Objet = n && typeof n === 'object' ? { ...(n as Objet) } : {};
      const q = i === ks.length - 1 ? val : aller(o[ks[i]] ?? null, i + 1);
      if (q === null) delete o[ks[i]]; else o[ks[i]] = q;
      return Object.keys(o).length ? o : null;
    };
    this.racine = aller(this.racine, 0);
  }

  /** Une écriture (un ou plusieurs chemins d'un coup) ; false si la règle de version la refuse, comme en vrai. */
  ecrire(chemins: [string, Json][]): boolean {
    for (const [p, v] of chemins) {
      const m = /^v2\/rooms\/\d+\/state$/.exec(morceaux(p).join('/'));
      if (!m || v === null) continue;
      const avant = this.lire(p) as Objet | null;
      if (avant && (v as Objet).v !== (avant.v as number) + 1) { this.refus++; return false; }
    }
    for (const [p, v] of chemins) this.poser(p, v);
    const touches = chemins.map(([p]) => morceaux(p).join('/'));
    for (const liste of this.postes.values()) for (const poste of liste) {
      if (poste.morte) continue;
      for (const e of poste.ecoutes) {
        const q = morceaux(e.p).join('/');
        if (touches.some((t) => t === q || t.startsWith(q + '/') || q.startsWith(t + '/') || !t || !q)) this.envoyer(poste, e);
      }
    }
    return true;
  }

  /** Les règles de lecture qui comptent ici (database.rules.json) : une main ne se lit que par son joueur, ou pour un robot ou un absent. */
  private lisible(poste: Poste, p: string): boolean {
    const [v, quoi, code, place] = morceaux(p);
    if (v !== 'v2' || (quoi !== 'hands' && quoi !== 'decks')) return true;
    const salle = `v2/rooms/${code}`, joueur = this.lire(`${salle}/players/${poste.uid}`) !== null;
    if (quoi === 'decks') return joueur;
    const u = place === undefined ? null : this.lire(`${salle}/seats/${place}`);
    return u === poste.uid || (joueur && u !== null && (u === 'bot' || (this.lire(`${salle}/presence/${String(u)}`) !== true && this.lire(`${salle}/meta/slow`) !== true)));
  }
  /** Lectures refusées, pour les contrôles. */
  lecturesRefusees: string[] = [];

  private dire(poste: Poste, m: Json) {
    setTimeout(() => { if (!poste.morte) { try { poste.ws.send(JSON.stringify(m)); } catch { /* page fermée */ } } }, this.lent.get(poste.ctx) ?? this.delai);
  }
  private envoyer(poste: Poste, e: Ecoute) {
    this.dire(poste, { t: 'd', d: { a: 'd', b: { p: morceaux(e.p).join('/'), d: e.vide ? null : copie(this.lire(e.p)), ...(e.tag === undefined ? {} : { t: e.tag }) } } });
  }

  private recevoir(poste: Poste, texte: string) {
    if (texte === '0') return;
    // Un long message arrive en plusieurs trames : d'abord leur nombre, puis les morceaux.
    if (!poste.reste && /^\d{1,6}$/.test(texte)) { poste.reste = Number(texte); poste.tampon = []; return; }
    if (poste.reste) {
      poste.tampon.push(texte);
      if (--poste.reste) return;
      texte = poste.tampon.join('');
    }
    const m = JSON.parse(texte) as { t: string; d: { r?: number; a?: string; b?: Objet; t?: string } };
    if (m.t === 'c') { if (m.d.t === 'p') this.dire(poste, { t: 'c', d: { t: 'o', d: null } }); return; }
    const { r, a, b = {} } = m.d, p = String(b.p ?? '');
    const ok = (d: Json = {}) => this.dire(poste, { t: 'd', d: { r: r!, b: { s: 'ok', d } } });
    const non = () => this.dire(poste, { t: 'd', d: { r: r!, b: { s: 'permission_denied', d: 'Permission denied' } } });
    switch (a) {
      case 'q': if (!this.lisible(poste, p)) { this.lecturesRefusees.push(`${poste.uid} ${morceaux(p).join('/')}`); non(); break; } else { const e: Ecoute = { p, tag: b.t as number | undefined, vide: !!b.q }; poste.ecoutes.push(e); this.envoyer(poste, e); ok(); break; }
      case 'n': poste.ecoutes = poste.ecoutes.filter((e) => !(e.p === p && e.tag === b.t)); ok(); break;
      case 'g': if (!this.lisible(poste, p)) { this.lecturesRefusees.push(`${poste.uid} ${morceaux(p).join('/')}`); non(); break; } ok(b.q && Object.keys(b.q as Objet).length ? null : copie(this.lire(p))); break;
      case 'p': if (this.ecrire([[p, b.d]])) ok(); else non(); break;
      case 'm': if (this.ecrire(Object.entries(b.d as Objet).map(([k, v]) => [p + '/' + k, v]))) ok(); else non(); break;
      case 'o': poste.adieu.set(p, b.d); ok(); break;
      case 'oc': poste.adieu.delete(p); ok(); break;
      default: ok();
    }
  }

  /** Le serveur oublie ce téléphone (il joue ses « à la déconnexion » : le joueur passe absent). */
  private oublier(ctx: BrowserContext, poste: Poste) {
    if (poste.morte) return;
    poste.morte = true;
    this.postes.set(ctx, (this.postes.get(ctx) ?? []).filter((x) => x !== poste));
    if (poste.adieu.size) this.ecrire([...poste.adieu]);
  }

  /** La panne : le serveur a perdu le téléphone, mais le téléphone croit sa connexion toujours ouverte. */
  endormir(ctx: BrowserContext) {
    for (const p of [...(this.postes.get(ctx) ?? [])]) this.oublier(ctx, p);
  }
  connexions(ctx: BrowserContext) { return (this.postes.get(ctx) ?? []).length; }

  /** Branche un téléphone (un contexte de navigateur) sur la fausse base. */
  async brancher(ctx: BrowserContext, uid: string) {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const t = Math.floor(Date.now() / 1000), jeton = `${b64({ alg: 'none' })}.${b64({ user_id: uid, sub: uid, iat: t, auth_time: t, exp: t + 36000, firebase: { sign_in_provider: 'anonymous' } })}.x`;
    await ctx.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com|workers\.dev)/, (r) => {
      const u = r.request().url();
      if (u.includes('accounts:signUp')) return r.fulfill({ json: { idToken: jeton, refreshToken: 'x', expiresIn: '36000', localId: uid } });
      if (u.includes('accounts:lookup')) return r.fulfill({ json: { users: [{ localId: uid, createdAt: String(t * 1000), lastLoginAt: String(t * 1000) }] } });
      if (u.includes('securetoken')) return r.fulfill({ json: { id_token: jeton, refresh_token: 'x', expires_in: '36000', user_id: uid } });
      return r.abort();
    });
    await ctx.routeWebSocket(/(firebasedatabase\.app|firebaseio\.com)/, (ws) => {
      this.nombre.set(ctx, this.ouvertures(ctx) + 1);
      const poste: Poste = { ctx, ws, ecoutes: [], adieu: new Map(), morte: false, tampon: [], reste: 0, uid };
      this.postes.set(ctx, [...(this.postes.get(ctx) ?? []), poste]);
      ws.onMessage((m) => { if (!poste.morte) setTimeout(() => { if (!poste.morte) this.recevoir(poste, String(m)); }, this.lent.get(ctx) ?? this.delai); });
      ws.onClose(() => this.oublier(ctx, poste));
      const hote = new URL(ws.url()).host;
      this.dire(poste, { t: 'c', d: { t: 'h', d: { ts: Date.now(), v: '5', h: hote, s: 's' + ++this.suite } } });
    });
  }
}
