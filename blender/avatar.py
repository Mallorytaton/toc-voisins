"""Les pièces des avatars : une bille-personnage et tout ce qu'elle porte, sculptés en volumes fondus (façon pâte à modeler).
Usage : blender -b --factory-startup --python blender/avatar.py -- <dossier de travail> [pièce …]
Une pièce a jusqu'à deux images : « t » prend la couleur choisie par le joueur (rendue en gris neutre), « f » garde la sienne.
Le visage n'est pas ici : il est dessiné par le jeu (src/ui/kit/visage.ts), pour cligner, regarder et changer d'humeur.
Repère : 1 unité = 10 px du dessin d'origine ; la bille a un rayon de 4,4 et le visage regarde vers +z."""
import bpy, math, os, random, sys
import numpy as np
import openvdb
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import args, lin

OUT, QUOI = args()[0], args()[1:]
R = 4.4
PAS = .075
# Le volume de travail : assez large pour les oreilles de lapin et les grands chapeaux.
X, Y, Z = np.meshgrid(*(np.arange(a, b, PAS, dtype='float32') for a, b in ((-8, 8), (-6.4, 9.8), (-5.6, 6.6))), indexing='ij')
ORIG = (-8, -6.4, -5.6)
BILLE = np.sqrt(X * X + Y * Y + Z * Z) - R


# ---------- Formes (distances signées : négatif à l'intérieur) ----------
def tourne(x, y, a):
    c, s = math.cos(a), math.sin(a); return x * c + y * s, -x * s + y * c


def boule(x, y, z, r):
    return np.sqrt((X - x) ** 2 + (Y - y) ** 2 + (Z - z) ** 2) - r


def oeuf(x, y, z, a, b, c, rz=0.0, rx=0.0):
    """Ellipsoïde, tourné dans le plan de l'image (rz) puis basculé (rx)."""
    px, py, pz = X - x, Y - y, Z - z
    if rz: px, py = tourne(px, py, rz)
    if rx: py, pz = tourne(py, pz, rx)
    k0 = np.sqrt((px / a) ** 2 + (py / b) ** 2 + (pz / c) ** 2); k1 = np.sqrt((px / a ** 2) ** 2 + (py / b ** 2) ** 2 + (pz / c ** 2) ** 2)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-4)


def baton(p, q, r0, r1):
    """Un segment rond qui s'affine de r0 à r1."""
    p, q = np.array(p, float), np.array(q, float); d = q - p; l2 = float(d @ d)
    t = np.clip(((X - p[0]) * d[0] + (Y - p[1]) * d[1] + (Z - p[2]) * d[2]) / l2, 0, 1)
    return np.sqrt((X - p[0] - t * d[0]) ** 2 + (Y - p[1] - t * d[1]) ** 2 + (Z - p[2] - t * d[2]) ** 2) - (r0 + (r1 - r0) * t)


def ruban(pts, rs, k=.25):
    """Une mèche : des segments fondus le long d'une courbe lissée."""
    P = [np.array(p, float) for p in pts]; P = [P[0]] + P + [P[-1]]; out, n = None, 5; fin = []
    for i in range(1, len(P) - 2):
        for j in range(n):
            t = j / n; a, b, c, d = P[i - 1:i + 3]
            fin.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    fin.append(P[-2]); m = len(fin) - 1
    ray = [np.interp(i / m, np.linspace(0, 1, len(rs)), rs) for i in range(m + 1)]
    for i in range(m):
        s = baton(fin[i], fin[i + 1], ray[i], ray[i + 1]); out = s if out is None else np.minimum(out, s)
    return out


def tore(y, r, e, aplat=1.0, x=0.0, z=0.0, pente=0.0, cz=1.0):
    """Un anneau couché autour de la bille, à la hauteur y (pente : il penche vers l'avant)."""
    py = Y - y - pente * (Z - z)
    return np.sqrt((np.sqrt((X - x) ** 2 + ((Z - z) / cz) ** 2) - r) ** 2 + (py / aplat) ** 2) - e


def fond(a, b, k=.35):
    """Réunit deux formes en fondant leur jointure."""
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)


def coupe(a, b, k=.3):
    """Garde ce qui est dans les deux formes, avec une arête adoucie."""
    return -fond(-a, -b, k)


def union(*f, k=.3):
    out = f[0]
    for g in f[1:]:
        out = fond(out, g, k) if k else np.minimum(out, g)
    return out


def coque(ep, r=R):
    return np.sqrt(X * X + Y * Y + Z * Z) - (r + ep)


# ---------- Matières et rendu ----------
def scene():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 40; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = True; sc.render.resolution_x = sc.render.resolution_y = 720
    c = bpy.data.cameras.new('oeil'); o = bpy.data.objects.new('oeil', c); sc.collection.objects.link(o); sc.camera = o; c.type = 'ORTHO'; c.ortho_scale = 16; o.location = (0, .6, 30)
    w = bpy.data.worlds.new('ciel'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .42

    def soleil(vers, e, mou):
        d = bpy.data.lights.new('s', 'SUN'); d.energy = e * math.pi; d.angle = mou; q = bpy.data.objects.new('s', d); sc.collection.objects.link(q); q.rotation_euler = Vector(vers).to_track_quat('-Z', 'Y').to_euler(); q.visible_glossy = False

    def lampe(x, y, z, l, h, e):
        d = bpy.data.lights.new('l', 'AREA'); d.shape = 'RECTANGLE'; d.size = l; d.size_y = h; d.energy = e; q = bpy.data.objects.new('l', d); sc.collection.objects.link(q); q.location = (x, y, z); q.rotation_euler = (-q.location).to_track_quat('-Z', 'Y').to_euler(); q.visible_diffuse = False
    soleil((.5, -.62, -.8), .56, .5)       # d'en haut à gauche, comme sur le plateau
    soleil((-.85, .35, .1), .30, .3)       # un liseré clair à droite : le personnage se détache du fond
    lampe(-11, 13, 17, 9, 6, 5200)         # la fenêtre qu'on voit dans le vernis
    return sc


def matiere(nom, c, vernis=.5, rug=.42):
    m = bpy.data.materials.new(nom); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = c; b.inputs['Roughness'].default_value = rug; b.inputs['Specular IOR Level'].default_value = .25
    b.inputs['Coat Weight'].default_value = vernis; b.inputs['Coat Roughness'].default_value = .12; return m


def maille(d, nom, mat):
    g = openvdb.FloatGrid(); g.background = 1.0; g.copyFromArray(np.clip(d, -1, 1).astype('float32')); p, _, q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    if not len(p):
        raise RuntimeError('forme vide : ' + nom)
    p = p * PAS + np.array(ORIG); me = bpy.data.meshes.new(nom); me.from_pydata(p.tolist(), [], q[:, ::-1].tolist()); me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); me.materials.append(mat)
    s = o.modifiers.new('lisse', 'SMOOTH'); s.factor = .5; s.iterations = 4; return o


GRIS = (.8, .8, .8, 1)
CREME, INK, OR, ROUGE, ROSE, BLANC, NUIT, BLEU = '#fff3dc', '#2a2438', '#ffc21a', '#ff5433', '#ff8fb4', '#ffffff', '#2a2670', '#3b5bff'
PIECES = {}


def piece(f):
    PIECES[f.__name__] = f; return f


def T(d, **k):
    return ('t', d, None, k)


def F(d, c, **k):
    return ('f', d, c, k)


# ---------- La bille, ses mains et ses pieds ----------
@piece
def corps():
    return [T(np.sqrt(X * X + (Y * 1.012) ** 2 + Z * Z) - R, vernis=.9, rug=.5)]


def main(x, y, z, sens, rz):
    """Une moufle : la paume et son pouce."""
    p = oeuf(x, y, z, 1.02, 1.15, .85, rz); a = rz + sens * .9
    return fond(p, oeuf(x - sens * .85, y + .55, z + .25, .42, .68, .42, -sens * .6 + rz), .3)


@piece
def membres_bas():
    return [T(union(main(-5.15, -2.0, 1.3, -1, -.35), main(5.15, -2.0, 1.3, 1, .35), oeuf(-1.95, -4.75, .9, 1.35, .82, 1.6), oeuf(1.95, -4.75, .9, 1.35, .82, 1.6), k=0))]


@piece
def membres_haut():
    return [T(union(main(-5.55, 2.0, 1.2, -1, .55), main(5.55, 2.0, 1.2, 1, -.55), oeuf(-1.95, -4.75, .9, 1.35, .82, 1.6), oeuf(1.95, -4.75, .9, 1.35, .82, 1.6), k=0))]


# ---------- Oreilles (dessinées derrière la bille) ----------
def paire(f):
    return np.minimum(f(-1), f(1))


@piece
def oreilles_chat():
    e = paire(lambda s: coupe(baton((s * 2.9, 2.5, -.4), (s * 3.75, 6.0, -.5), 1.75, .28), Z - .5 + 0 * X, .3))
    return [T(e), F(paire(lambda s: baton((s * 2.98, 3.2, .55), (s * 3.62, 5.25, .3), .85, .12)), ROSE, vernis=.1)]


@piece
def oreilles_lapin():
    return [T(paire(lambda s: oeuf(s * 2.2, 5.55, -.5, 1.2, 2.75, .75, -s * .2))), F(paire(lambda s: oeuf(s * 2.24, 5.65, .1, .64, 2.0, .45, -s * .2)), ROSE, vernis=.1)]


@piece
def oreilles_ours():
    return [T(paire(lambda s: oeuf(s * 3.35, 3.75, -.3, 1.62, 1.62, .9))), F(paire(lambda s: oeuf(s * 3.4, 3.8, .45, .92, .92, .5)), ROSE, vernis=.1)]


@piece
def oreilles_chien():
    return [T(paire(lambda s: ruban([(s * 2.7, 3.6, .2), (s * 4.5, 3.9, .5), (s * 5.4, 2.0, .9), (s * 5.3, .1, 1.0)], [.75, 1.0, 1.25, .85])))]


@piece
def oreilles_souris():
    return [T(paire(lambda s: oeuf(s * 4.1, 4.3, -.6, 2.35, 2.35, .6))), F(paire(lambda s: oeuf(s * 4.1, 4.3, -.05, 1.6, 1.6, .4)), ROSE, vernis=.1)]


@piece
def oreilles_antennes():
    return [T(paire(lambda s: ruban([(s * 1.2, 4.1, .2), (s * 1.5, 5.6, .3), (s * 2.6, 6.8, .4)], [.24, .2, .2]))), F(paire(lambda s: boule(s * 2.75, 7.2, .4, .78)), OR)]


@piece
def oreilles_cornes():
    return [F(paire(lambda s: ruban([(s * 2.5, 3.5, .3), (s * 3.7, 4.6, .4), (s * 3.8, 6.0, .4), (s * 3.3, 6.9, .4)], [.85, .7, .42, .12])), ROUGE)]


@piece
def oreilles_licorne():
    a = np.arctan2(Z - 1.6, X); h = (Y - 4.2) / 3.6
    cone = baton((0, 4.1, 1.6), (0, 7.9, 1.75), .78, .1) + .07 * np.sin(a + h * 16)
    return [T(paire(lambda s: baton((s * 2.9, 2.9, -.4), (s * 3.5, 5.1, -.5), 1.1, .2))), F(cone, OR)]


# ---------- Cheveux ----------
def calotte(ep, ligne, k=.4):
    """Une chevelure qui épouse la bille au-dessus d'une ligne (fonction de x), nuque comprise sans dépasser sur les côtés."""
    h = np.where(Z > -.5, ligne(X), np.maximum(ligne(X), .2)); return coupe(coque(ep), (h - Y) * .8, k)


def creuse(d, ep=.02):
    """Retire l'intérieur de la bille : la pièce se pose dessus."""
    return np.maximum(d, -(BILLE + .12 - ep))


@piece
def cheveux_meche():
    return [T(union(ruban([(-.3, 4.1, .6), (-.2, 5.6, .9), (1.2, 6.4, 1.1), (2.1, 5.9, 1.2)], [.75, .72, .5, .1]), ruban([(.3, 4.1, .2), (-.6, 5.3, .5), (-1.7, 5.7, .7)], [.6, .5, .1]), ruban([(.6, 4.1, .4), (1.6, 4.9, .8), (2.7, 4.8, 1.0)], [.55, .42, .1]), k=.2))]


@piece
def cheveux_bol():
    c = calotte(.62, lambda x: 1.75 + .14 * np.cos(x * 3.1) - np.clip(np.abs(x) - 3.05, 0, 2) * 2.4)
    return [T(creuse(fond(c, oeuf(0, 3.6, .2, 3.4, 1.6, 3.3), .5) + .05 * np.cos(X * 4.2) * np.clip(Z, 0, 1)))]


@piece
def cheveux_ebouriffe():
    c = calotte(.5, lambda x: 2.35 - np.clip(np.abs(x) - 2.9, 0, 2) * 2.0)
    m = [ruban([(-2.6 + i * 1.15, 4.2 - abs(i - 2) * .12, 1.6), (-2.2 + i * 1.2, 3.3, 3.5), (-1.3 + i * 1.22, 2.0 - .18 * (i % 2), 4.05)], [.75, .82, .12]) for i in range(4)]
    e = [ruban([(-1.6 + i * 1.5, 4.3, 0), (-2.3 + i * 1.75, 5.9 + .3 * (i % 2), .2)], [.8, .1]) for i in range(3)]
    return [T(creuse(union(c, *m, *e, k=.22)))]


@piece
def cheveux_couettes():
    c = calotte(.48, lambda x: 2.0 + .75 * np.exp(-(x / .7) ** 2) - np.clip(np.abs(x) - 3.0, 0, 2) * 2.2)
    raie = np.exp(-((X - .0) / .16) ** 2) * .16 * (Y > 1)
    p = paire(lambda s: union(oeuf(s * 5.55, 3.0, -.2, 1.35, 1.9, 1.3, s * .45), baton((s * 5.7, 2.4, -.1), (s * 6.5, .1, .2), 1.15, .15), k=.5))
    return [T(np.minimum(creuse(c + raie), p)), F(paire(lambda s: oeuf(s * 4.5, 3.35, .0, .55, .78, .8, s * .5)), ROSE)]


@piece
def cheveux_boucles():
    r = random.Random(5); out = calotte(.45, lambda x: 2.4 - np.clip(np.abs(x) - 2.8, 0, 2) * 1.8)
    for i in range(64):
        a = i * 2.39996; h = 1 - (i + .5) / 64 * .78; q = math.sqrt(1 - h * h); x, z, y = q * math.cos(a), q * math.sin(a), h
        if z > 0 and y * R < 2.25 + .2 * abs(x) and abs(x) < .72: continue
        if z < -.45: continue
        l = R + .5 + .25 * r.random(); out = np.minimum(out, boule(x * l * 1.06, y * l * 1.07, z * l, .95 + .32 * r.random()))
    return [T(creuse(out))]


@piece
def cheveux_chignon():
    c = calotte(.5, lambda x: 1.9 + .95 * np.exp(-(x / .9) ** 2) - np.clip(np.abs(x) - 2.7, 0, 2) * 1.9)
    a = np.arctan2(Y - 6.0, X); b = oeuf(0, 6.0, -.1, 1.95, 1.75, 1.75) + .08 * np.sin(a * 3 + np.sqrt(X ** 2 + (Y - 6) ** 2) * 5)
    return [T(np.minimum(creuse(c), b)), F(tore(4.65, 1.05, .34, z=-.1), ROSE)]


@piece
def cheveux_long():
    c = calotte(.6, lambda x: 2.1 + .5 * np.sin((x + .6) * .9) - np.clip(np.abs(x) - 2.9, 0, 2) * 2.0)
    l = paire(lambda s: ruban([(s * 2.9, 3.4, 1.2), (s * 4.5, 1.6, 1.3), (s * 4.95, -1.1, 1.2), (s * 4.5, -3.5, 1.4), (s * 3.9, -4.3, 1.7)], [.9, .95, 1.0, .8, .12]))
    f = ruban([(1.5, 4.3, 2.0), (-.3, 3.7, 3.6), (-2.2, 2.3, 4.0), (-3.3, .9, 3.6)], [.8, .9, .72, .1])
    return [T(creuse(union(c, l, f, k=.25)))]


@piece
def cheveux_crete():
    m = [baton((math.sin(a) * 3.9, math.cos(a) * 3.9, .6), (math.sin(a) * 6.9 + .5, math.cos(a) * l, .7), 1.05, .12) for a, l in ((-.42, 6.3), (-.16, 7.4), (.12, 7.7), (.4, 6.8))]
    return [T(union(*m, k=.25))]


@piece
def cheveux_pics():
    c = calotte(.45, lambda x: 2.5 - .55 * np.abs(((x * .62) % 1) - .5) * 2 - np.clip(np.abs(x) - 2.9, 0, 2) * 1.9)
    m = [baton((math.sin(a) * 3.7, math.cos(a) * 3.7, .3), (math.sin(a) * l, math.cos(a) * l, .1), 1.25, .08) for a, l in ((-1.12, 6.4), (-.72, 7.0), (-.3, 7.3), (.12, 7.6), (.52, 7.2), (.95, 6.7))]
    return [T(creuse(union(c, *m, k=.18)))]


@piece
def cheveux_palmier():
    f = [ruban([(0, 5.3, 0), (math.sin(a) * 1.5, 7.0 + .5 * math.cos(a), .3 * k), (math.sin(a) * 3.1, 6.1 + 1.0 * math.cos(a), .5 * k)], [.42, .72, .08]) for k, a in ((1, -1.15), (-1, -.55), (1.5, 0), (-1, .55), (1, 1.15))]
    b = ruban([(0, 4.2, 0), (0, 5.4, 0)], [.85, .5])
    return [T(union(b, *f, k=.12)), F(tore(5.15, .52, .3), BLEU)]


@piece
def cheveux_queue():
    c = calotte(.5, lambda x: 2.3 + .3 * x - np.clip(np.abs(x) - 2.8, 0, 2) * 2.0)
    q = ruban([(2.6, 4.2, -.8), (4.6, 5.3, -.6), (6.2, 4.0, -.2), (6.3, 1.4, 0), (5.7, -.2, .1)], [.6, 1.0, 1.25, .9, .1])
    return [T(np.minimum(creuse(c), q)), F(oeuf(3.35, 4.65, -.7, .55, .85, .85, -.7), ROUGE)]


# ---------- Chapeaux ----------
@piece
def chapeau_tuque():
    th = np.arctan2(X, Z)
    d = coupe(oeuf(0, 1.7, 0, R + .3, 4.2, R + .3) + .045 * np.cos(th * 16), 1.6 - Y, .2)
    pom = boule(0, 6.5, .2, 1.4) + .12 * np.sin(X * 6) * np.sin(Y * 6 + 1) * np.sin(Z * 6)
    return [T(tore(2.1, 4.02, 1.0, 1.12, pente=-.05) + .07 * np.cos(th * 30)), F(d, CREME, vernis=.05, rug=.8), F(pom, BLANC, vernis=0, rug=.9)]


@piece
def chapeau_casquette():
    d = coupe(oeuf(0, 1.5, 0, R + .5, 4.0, R + .5), 1.75 - Y - .12 * (Z - 2), .25); th = np.arctan2(X, Z)
    v = coupe(coupe(oeuf(0, 2.0, 4.1, 3.9, .42, 2.8, 0, .5), -(Z - 2.6), .2), -(BILLE + .02), .1)
    return [T(d + .03 * np.exp(-((np.abs(np.sin(th * 2))) / .05) ** 2)), F(np.minimum(v, boule(0, 5.5, 0, .5)), OR)]


@piece
def chapeau_couronne():
    th = np.arctan2(X, Z); dent = np.abs(((th / math.tau * 7 + .5) % 1) - .5) * 2; haut = 4.6 + 1.75 * (1 - dent)
    r = np.sqrt(X * X + Z * Z); mur = np.abs(r - 2.75 - .13 * (Y - 3.6)) - .24
    c = coupe(coupe(mur, (Y - haut) * .62, .12), 3.35 - Y, .12); c = union(c, tore(3.5, 2.85, .34), k=.1)
    pts = [(2.75 + .13 * 3.1) * np.array((math.sin(i * math.tau / 7), math.cos(i * math.tau / 7))) for i in range(7)]
    b = None
    for x, z in pts:
        s = boule(x, 6.5, z, .42); b = s if b is None else np.minimum(b, s)
    gem = None
    for i, a in enumerate((-.9, 0, .9)):
        s = oeuf(math.sin(a) * 3.0, 4.15, math.cos(a) * 3.0, .42, .5, .3); gem = s if gem is None else np.minimum(gem, s)
    return [F(np.minimum(c, b), OR, vernis=1, rug=.25), F(gem, ROUGE, vernis=1, rug=.15)]


@piece
def chapeau_bandeau():
    b = coupe(coupe(coque(.36), np.abs(Y - 2.35 - .1 * Z * .3) - .72, .25), -BILLE, .05)
    n = union(oeuf(4.05, 2.6, 1.0, .62, .7, .62), ruban([(4.2, 2.8, .8), (5.5, 3.7, .6), (6.5, 3.5, .5)], [.3, .62, .25]), ruban([(4.2, 2.4, .8), (5.4, 1.9, .7), (6.1, .9, .6)], [.3, .58, .22]), k=.12)
    return [T(np.minimum(b, n))]


@piece
def chapeau_paille():
    r = np.sqrt(X * X + Z * Z); py = Y - 2.55 - .05 * Z; th = np.arctan2(X, Z)
    bord = np.maximum(np.abs(py + .02 * r * np.sin(th * 3)) - .2, r - 6.5) ; dome = coupe(oeuf(0, 2.4, 0, 3.9, 3.5, 3.9), 2.5 - Y, .1)
    tresse = .05 * np.sin(r * 11) * (Y < 3.1) + .05 * np.sin(Y * 11) * (Y >= 3.1)
    return [T(coupe(coupe(oeuf(0, 2.4, 0, 4.05, 3.6, 4.05), np.abs(Y - 3.25) - .55, .1), -oeuf(0, 2.4, 0, 3.7, 3.3, 3.7), .05)), F(creuse(np.minimum(bord, dome) + tresse), '#ffdf8a', vernis=.1, rug=.7)]


@piece
def chapeau_hautdeforme():
    r = np.sqrt(X * X + Z * Z); ev = 2.75 + .05 * (Y - 5.5) ** 2
    cyl = coupe(r - ev, np.abs(Y - 5.6) - 2.6, .3); bord = np.maximum(np.abs(Y - 3.15 - .035 * X * X) - .22, r - 4.9)
    return [T(np.minimum(cyl, bord)), F(coupe(r - ev - .12, np.abs(Y - 4.0) - .55, .08), ROUGE)]


@piece
def chapeau_sorcier():
    r = np.sqrt(X * X + Z * Z); bord = np.maximum(np.abs(Y - 2.7 - .06 * np.sin(np.arctan2(X, Z) * 4) * r) - .24, r - 6.2)
    cone = ruban([(0, 2.6, 0), (.1, 4.9, 0), (.8, 6.8, 0), (2.5, 7.9, .2)], [3.6, 2.35, 1.15, .2])
    cone = coupe(cone, 2.6 - Y, .1); b = coupe(coupe(cone - .14, np.abs(Y - 3.35) - .5, .08), -cone + .02, .03)
    bo = np.maximum(np.maximum(np.abs(X) - .8, np.abs(Y - 3.35) - .72), -np.maximum(np.abs(X) - .42, np.abs(Y - 3.35) - .36)); bo = coupe(bo, np.abs(Z - 3.75) - .3, .1)
    return [T(np.minimum(cone, bord)), F(b, INK), F(bo, OR, vernis=1)]


@piece
def chapeau_viking():
    d = coupe(oeuf(0, 1.4, 0, R + .5, 4.4, R + .5), 1.9 - Y, .2); bande = union(tore(2.0, 4.15, .5, 1.1), coupe(coupe(coque(.95), np.abs(X) - .5, .12), np.maximum(1.8 - Y, -Z), .1), k=.1)
    clous = None
    for a in (-1.15, -.7, -.35, .35, .7, 1.15):
        s = boule(math.sin(a) * 4.6, 2.05, math.cos(a) * 4.6, .26); clous = s if clous is None else np.minimum(clous, s)
    c = paire(lambda s: ruban([(s * 3.9, 3.2, 0), (s * 5.7, 3.9, 0), (s * 6.6, 5.5, .1), (s * 6.4, 7.3, .2)], [.95, .85, .6, .1]))
    return [F(d, '#b9c2d6', vernis=1, rug=.28), F(np.minimum(bande, clous), OR, vernis=1, rug=.3), F(c, CREME)]


@piece
def chapeau_chef():
    a = [boule(x, y, z, r) for x, y, z, r in ((0, 6.1, .3, 2.0), (-2.2, 5.6, .4, 1.75), (2.2, 5.6, .4, 1.75), (-1.0, 5.9, 1.5, 1.6), (1.1, 5.9, 1.5, 1.6))]
    r = np.sqrt(X * X + Z * Z); b = coupe(r - 3.3, np.abs(Y - 3.95) - 1.25, .2) + .04 * np.cos(np.arctan2(X, Z) * 22)
    return [F(union(*a, b, k=.3), BLANC, vernis=.05, rug=.8)]


@piece
def chapeau_beret():
    px, py = tourne(X - .9, Y - 4.1, .24); d = np.sqrt((px / 4.9) ** 2 + (py / 1.55) ** 2 + (Z / 4.6) ** 2); d = (d - 1) * 1.5
    return [T(union(creuse(d), ruban([(1.0, 5.5, 0), (1.3, 6.4, .1)], [.3, .22]), k=.15))]


@piece
def chapeau_fete():
    c = coupe(baton((.4, 3.2, .5), (1.2, 7.2, .4), 2.3, .12), 3.6 - Y + .1 * X, .1); px, py = tourne(X - .5, Y - 3.4, -.18)
    bande = np.abs(((py * .62 + px * .34) % 1) - .5) * 1.3 - .3
    pom = boule(1.25, 7.3, .4, .95) + .1 * np.sin(X * 7) * np.sin(Y * 7) * np.sin(Z * 7)
    return [T(c), F(np.maximum(np.maximum(c - .06, bande), -(c + .12)), BLANC), F(np.minimum(pom, 9), OR, vernis=0, rug=.8)]


@piece
def chapeau_casque():
    r = np.sqrt(X * X + (Y * 1.0) ** 2); arc = np.sqrt((r - R - .62) ** 2 + (Z / 1.5) ** 2) - .42; arc = coupe(arc, .6 - Y, .1)
    co = paire(lambda s: oeuf(s * 4.75, -.1, .3, 1.05, 1.75, 1.6)); m = paire(lambda s: oeuf(s * 4.2, -.1, .9, .85, 1.45, 1.45))
    return [T(np.minimum(arc, co)), F(m, INK, vernis=.1, rug=.7)]


@piece
def chapeau_noeud():
    a = paire(lambda s: oeuf(1.5 + s * 1.75, 4.95, 1.6, 1.75, 1.25, .75, s * .32)); p = paire(lambda s: np.exp(-((X - 1.5 - s * 1.0) / .25) ** 2) * .12)
    return [T(union(a + p, oeuf(1.5, 4.85, 1.95, .68, .72, .6), k=.1))]


@piece
def chapeau_fleur():
    cx, cy, cz = 2.75, 3.9, 2.3; a = None
    for i in range(6):
        t = i * math.tau / 6; s = oeuf(cx + 1.15 * math.cos(t), cy + 1.15 * math.sin(t), cz, .92, .72, .5, t); a = s if a is None else fond(a, s, .06)
    return [T(a), F(oeuf(cx, cy, cz + .35, .78, .78, .5), OR)]


@piece
def chapeau_aureole():
    return [F(tore(6.9, 2.5, .38, 1.0, pente=-.32, cz=.95), '#ffe36a', vernis=1, rug=.2)]


# ---------- Lunettes ----------
YX, YY = 1.78, -.1     # le centre des yeux


def monture(f2d, ep=.2, z0=.35, prof=.24):
    """Une monture : le contour d'une forme plate, posé devant les yeux (il suit l'arrondi de la bille)."""
    surf = np.sqrt(np.maximum(R * R - np.minimum(X * X + Y * Y, 15), .5)) + z0; return np.sqrt(np.maximum(np.abs(f2d), 0) ** 2 + ((Z - surf) / 1.2) ** 2) - ep


def devant(d2, z0=.35, e=.16):
    surf = np.sqrt(np.maximum(R * R - np.minimum(X * X + Y * Y, 15), .5)) + z0; return coupe(d2, np.abs(Z - surf) - e, .1)


def rond2(cx, cy, a, b):
    k = np.sqrt(((X - cx) / a) ** 2 + ((Y - cy) / b) ** 2); return (k - 1) * min(a, b)


def branches():
    return paire(lambda s: ruban([(s * 3.35, .3, 3.0), (s * 4.5, .5, 1.2)], [.2, .2])), coupe(monture(Y - .35 + .18 * X * X, .2), np.abs(X) - .55, .1)


def etoile2(cx, cy, r):
    px, py = X - cx, Y - cy; a = np.arctan2(px, py); q = np.sqrt(px * px + py * py); s = np.abs(((a / math.tau * 5 + .5) % 1) - .5) * 2
    return (q - r * (.62 + .42 * (1 - s) ** 1.5)) * .8


def coeur2(cx, cy, r):
    px, py = np.abs(X - cx) / r, (Y - cy) / r + .12; return (np.sqrt(px ** 2 + (py - .62 * np.sqrt(px + .02)) ** 2) - .92) * r * .75


@piece
def lunettes_rondes():
    return [F(union(paire(lambda s: monture(rond2(s * YX, YY, 1.62, 1.72), .19)), *branches(), k=.05), INK, vernis=1, rug=.25)]


@piece
def lunettes_soleil():
    v = paire(lambda s: devant(coupe(rond2(s * 1.85, -.15, 1.75, 1.45), Y - .85, .35)))
    return [F(np.minimum(v, union(*branches(), k=.05)), '#1d1a2b', vernis=1, rug=.12)]


@piece
def lunettes_etoiles():
    return [F(union(paire(lambda s: monture(etoile2(s * 1.95, YY, 2.0), .24)), *branches(), k=.05), OR, vernis=1, rug=.25)]


@piece
def lunettes_coeurs():
    return [F(union(paire(lambda s: monture(coeur2(s * 1.95, YY, 1.85), .24)), *branches(), k=.05), '#ff4f86', vernis=1, rug=.25)]


@piece
def lunettes_masque():
    b = coupe(coupe(coque(.26), np.sqrt((X / 4.9) ** 2 + ((Y - .1) / 2.15) ** 2) * 2.1 - 2.1, .2), -Z, .1); t = paire(lambda s: rond2(s * YX, YY, 1.38, 1.62))
    n = union(ruban([(4.4, .3, .4), (5.8, 1.2, .2), (6.9, 1.0, .1)], [.35, .6, .12]), ruban([(4.4, .1, .4), (5.7, -.5, .2), (6.5, -1.4, .1)], [.35, .55, .12]), k=.1)
    return [T(np.minimum(coupe(creuse(b, .1), -t, .12), n))]


@piece
def lunettes_monocle():
    ch = ruban([(3.2, -.9, 3.4), (3.9, -2.2, 2.7), (3.5, -3.4, 2.6)], [.09, .09, .09])
    return [F(np.minimum(monture(rond2(YX, YY, 1.62, 1.72), .2), ch), OR, vernis=1, rug=.2)]


@piece
def lunettes_pirate():
    e = devant(coupe(rond2(YX, YY - .05, 1.6, 1.75), Y - 1.25, .3), .3, .2); s = coupe(coupe(coque(.14), np.abs(Y - 1.3 + .42 * (X - 1.8)) - .2, .1), -Z, .1)
    return [F(np.minimum(e, creuse(s, .1)), INK, vernis=.4)]


# ---------- Tenues ----------
@piece
def tenue_echarpe():
    th = np.arctan2(X, Z); t = tore(-4.0, 2.75, 1.05, .95, pente=.06) + .05 * np.cos(th * 34)
    p = coupe(oeuf(1.9, -5.1, 3.2, 1.1, 1.5, .5, .16), np.abs(Y + 4.9) - 1.2, .12) + .05 * np.cos(X * 9)
    r = coupe(p - .05, np.abs(((Y + .1) % .9) - .45) - .16, .05)
    return [T(np.minimum(creuse(t), p)), F(np.maximum(r, -(p + .12)), CREME, vernis=0, rug=.8)]


@piece
def tenue_noeudpap():
    a = paire(lambda s: coupe(baton((s * .2, -3.85, 2.9), (s * 1.75, -3.85, 2.9), .35, 1.12), np.abs(X) - 2.15, .25)); p = .1 * np.exp(-((np.abs(X) - .85) / .16) ** 2)
    return [T(union(coupe(a, np.abs(Z - 2.9) - .62, .25) + p, oeuf(0, -3.85, 3.3, .55, .62, .5), k=.08))]


@piece
def tenue_cape():
    l = 2.6 + (-Y) * .72; d = np.maximum(np.abs(Z + 2.0 + .22 * np.cos(X * 2.2) * np.clip(-Y * .3, 0, 1.5)) - .3, np.maximum(np.abs(X) - l - .9, np.maximum(Y + .2, -5.7 - Y + .28 * np.cos(X * 2.2))))
    return [T(d)]


@piece
def tenue_col():
    return [T(creuse(tore(-3.75, 2.75, .62, 1.0, pente=.1))), F(np.minimum(oeuf(0, -4.75, 3.1, .85, .85, .6), 9), OR, vernis=1, rug=.2)]


@piece
def tenue_perles():
    b = None
    for i in range(15):
        a = -1.75 + i * 3.5 / 14; y = -2.75 - 1.0 * math.cos(a); q = math.sqrt(max(.1, (R + .28) ** 2 - y * y)); s = boule(math.sin(a) * q, y, math.cos(a) * q, .47 + .1 * math.cos(a)); b = s if b is None else np.minimum(b, s)
    return [T(b, vernis=1, rug=.2)]


@piece
def tenue_cravate():
    l = .62 + np.clip(-Y - 4.0, 0, 1.75) * .42 - np.clip(-Y - 5.6, 0, 2) * 1.9
    lame = coupe(coupe(np.abs(X) - l, np.maximum(Y + 3.9, -6.35 - Y), .12), np.abs(Z - 3.15 + .06 * (Y + 4)) - .34, .2)
    raies = np.maximum(lame - .05, np.abs((((X * .7 + Y) * 1.15) % 1) - .5) * .9 - .14)
    return [T(union(lame, coupe(oeuf(0, -3.8, 3.1, .85, .62, .55), np.abs(Y + 3.8) - .5, .15), k=.08)), F(np.maximum(raies, -(lame + .12)), CREME, vernis=.1)]


def vitrine(fichier):
    """Une scène à regarder dans Blender : quatre avatars complets, en volume et en couleurs. Le visage y est posé en relief."""
    sc = scene(); sc.camera.data.ortho_scale = 60; sc.render.resolution_x, sc.render.resolution_y = 1920, 620; sc.camera.location = (0, 1.4, 60)
    c = lambda h: lin(h)
    troupe = [('#ff5433', [('chapeau_tuque', '#3b5bff'), ('tenue_echarpe', '#ffcf1f')]), ('#19c6a4', [('cheveux_couettes', '#ff86bd'), ('oreilles_lapin', None), ('tenue_noeudpap', '#ffcf1f')]),
              ('#3b5bff', [('chapeau_couronne', '#ffffff'), ('tenue_cape', '#ff5433')]), ('#ffcf1f', [('chapeau_sorcier', '#9b6bff'), ('lunettes_etoiles', '#ffffff'), ('cheveux_long', '#ff8a2b')])]
    for i, (peau, pieces) in enumerate(troupe):
        x = (i - 1.5) * 14.2; pere = bpy.data.objects.new(f'avatar {i + 1}', None); sc.collection.objects.link(pere); pere.location.x = x
        for nom, coul in [('corps', peau), ('membres_bas', peau)] + pieces:
            if nom.startswith('cheveux') and any(n.startswith('chapeau_sorcier') for n, _ in pieces):
                formes = [(g, np.maximum(d, Y - 3.0), k, o) for g, d, k, o in PIECES[nom]()]
            else:
                formes = PIECES[nom]()
            for j, (genre, d, fixe, k) in enumerate(formes):
                m = maille(d, f'{nom} {i + 1}', matiere(f'{nom}-{i}-{j}', c(fixe) if fixe else c(coul or peau), **k)); m.parent = pere
        noir, blanc, iris = matiere('encre', c(INK), vernis=1, rug=.2), matiere('blanc', c(BLANC), vernis=1, rug=.15), matiere(f'iris-{i}', c(('#8a4b22', '#8a4dff', '#2f8cff', '#23a866')[i]), vernis=1, rug=.15)
        for s in (-1, 1):
            for nom, ex, ey, z, a, b, p, mt in (('oeil', s * YX, YY, 3.75, 1.2, 1.42, .5, blanc), ('iris', s * YX + .08, YY - .06, 4.02, .9, 1.04, .34, iris), ('pupille', s * YX + .08, YY - .06, 4.2, .5, .6, .22, noir), ('reflet', s * YX - .24, YY + .42, 4.32, .28, .33, .14, blanc)):
                o = maille(oeuf(ex, ey, z, a, b, p), f'{nom} {i + 1}', mt); o.parent = pere
        o = maille(coupe(oeuf(0, -2.15, 3.75, 1.15, .95, .5), Y + 2.1, .12), f'bouche {i + 1}', matiere('bouche', c('#6b1f2a'))); o.parent = pere
    os.makedirs(os.path.dirname(fichier), exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=fichier)


if __name__ == '__main__' and os.environ.get('TOC_VITRINE'):
    vitrine(os.path.abspath(os.environ['TOC_VITRINE']))
elif __name__ == '__main__':
    sc = scene(); noms = [n for n in PIECES if not QUOI or any(n.startswith(q) for q in QUOI)]
    cache = maille(BILLE, 'bille', matiere('bille', GRIS))
    for nom in noms:
        objs = []
        for i, (genre, d, c, k) in enumerate(PIECES[nom]()):
            o = maille(d, f'{nom}-{i}', matiere(f'{nom}-{i}', lin(c) if c else GRIS, **k)); o['genre'] = genre; objs.append(o)
        # Derrière la bille (oreilles, cape) : rien n'est masqué, le jeu dessine la bille par-dessus. Devant : la bille cache l'envers.
        derriere = nom.startswith(('oreilles', 'membres', 'tenue_cape'))
        cache.hide_render = nom == 'corps'; cache.is_holdout = not derriere; cache.visible_camera = not derriere
        for g in sorted({o['genre'] for o in objs}):
            for o in objs:
                o.is_holdout = o['genre'] != g
            sc.render.filepath = f'{OUT}/av-{nom}-{g}.png'; bpy.ops.render.render(write_still=True)
        for o in objs:
            bpy.data.objects.remove(o)
        print('pièce', nom, flush=True)
