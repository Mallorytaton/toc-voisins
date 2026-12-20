"""Ce que les billes se lancent pendant la partie. En boucle pendant le vol : tomate, cœur, boule de neige, tarte à la crème, ballon
d'eau, poulet en caoutchouc, bouquet, couronne, réveil. D'une seule image : l'enclume, le nuage d'orage et la main de « Tope là ! » (en
gris : le jeu lui donne la couleur du joueur). Et l'éclaboussure qui coule : celle de la tomate, et une grise que
planches_lancers.py teint en neige, en crème et en eau. Sculptés en volumes fondus, comme les avatars.
Usage : blender -b --factory-startup --python blender/lancers.py -- <dossier de travail> [tomate|coeur|splat|main|neige …]
Puis : python blender/planches_lancers.py <dossier de travail>"""
import bpy, math, os, random, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from avatar import GRIS, OUT, QUOI, X, Y, Z, baton, coupe, fond, maille, matiere, oeuf, ruban, scene, union
from commun import lin

IMAGES = 16


def decor(cadre, px, cy=0.0):
    sc = scene(); sc.camera.data.ortho_scale = cadre; sc.camera.location = (0, cy, 30); sc.render.resolution_x = sc.render.resolution_y = px; return sc


def rendre(nom, f):
    bpy.context.scene.render.filepath = f'{OUT}/lancer-{nom}-{f:02d}.png'; bpy.ops.render.render(write_still=True)


def boite(x, y, z, a, b, c, r):
    """Un pavé aux arêtes arrondies (a, b, c : ses demi-côtés)."""
    qx, qy, qz = np.abs(X - x) - a + r, np.abs(Y - y) - b + r, np.abs(Z - z) - c + r
    return np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2) + np.minimum(np.maximum(np.maximum(qx, qy), qz), 0) - r


def disque(x, y, z, r, e, rond):
    """Un palet face à nous : rayon r, demi-épaisseur e."""
    q, h = np.sqrt((X - x) ** 2 + (Y - y) ** 2) - r + rond, np.abs(Z - z) - e + rond
    return np.sqrt(np.maximum(q, 0) ** 2 + np.maximum(h, 0) ** 2) + np.minimum(np.maximum(q, h), 0) - rond


def anneau(y, r, e, aplat=1.0):
    return np.sqrt((np.sqrt(X * X + Z * Z) - r) ** 2 + ((Y - y) / aplat) ** 2) - e


def objet(d, nom, couleur, vernis=.9, rug=.4):
    return maille(d, nom, matiere(nom, lin(couleur), vernis, rug))


def animer(nom, objets, n, pose, penche=(0, 0, 0)):
    """Une boucle de n images : pose(u, pere) place les objets, u allant de 0 à 1."""
    pere = bpy.data.objects.new('pere', None); bpy.context.scene.collection.objects.link(pere); cadre = bpy.data.objects.new('cadre', None); bpy.context.scene.collection.objects.link(cadre); pere.parent = cadre; cadre.rotation_euler = penche
    for o in objets:
        o.parent = pere
    for f in range(n):
        pose(f / n, pere); rendre(nom, f)


def tourner(nom, objets, tour, penche):
    """Une boucle de 16 images : les objets font `tour` radians autour de l'axe donné."""
    pere = bpy.data.objects.new('pere', None); bpy.context.scene.collection.objects.link(pere); cadre = bpy.data.objects.new('cadre', None); bpy.context.scene.collection.objects.link(cadre); pere.parent = cadre; cadre.rotation_euler = penche
    for o in objets:
        o.parent = pere
    for f in range(IMAGES):
        pere.rotation_euler = tuple(q * f / IMAGES for q in tour); rendre(nom, f)


def tomate():
    decor(10.4, 480)
    a = np.arctan2(X, Z); cotes = .2 * np.cos(5 * a) * np.clip((Y + 3.2) / 5.5, 0, 1)
    corps = fond(np.sqrt(X * X + (Y * 1.14) ** 2 + Z * Z) - 3.45 - cotes, np.sqrt(X * X + (Y * 1.3) ** 2 + Z * Z) - 3.1, .3)
    corps = coupe(corps, -oeuf(0, 3.5, 0, 1.5, .75, 1.5), .5)
    feuilles = baton((0, 2.4, 0), (.25, 4.3, .2), .34, .3)
    for k in range(5):
        q = k * math.tau / 5 + .3; c, s = math.sin(q), math.cos(q)
        feuilles = fond(feuilles, ruban([(0, 2.75, 0), (1.15 * c, 3.0, 1.15 * s), (2.15 * c, 2.55, 2.15 * s), (2.95 * c, 1.7, 2.95 * s)], [.36, .5, .36, .07]), .2)
    tourner('tomate', [maille(corps, 'corps', matiere('rouge', lin('#f5220c'), .95, .4)), maille(feuilles, 'feuilles', matiere('vert', lin('#2faa2c'), .5, .5))], (math.tau, 0, 0), (.35, 0, .45))


def coeur():
    decor(10.4, 420, -.2)
    d = union(oeuf(-1.55, 1.1, 0, 2.2, 2.05, 1.6, -.5), oeuf(1.55, 1.1, 0, 2.2, 2.05, 1.6, .5), baton((-1.45, .55, 0), (-.1, -2.9, 0), 1.95, .42), baton((1.45, .55, 0), (.1, -2.9, 0), 1.95, .42), k=.45)
    tourner('coeur', [maille(d, 'coeur', matiere('coeur', lin('#ff1742'), 1, .35))], (0, math.tau, 0), (.12, 0, 0))


def splat(nom='splat', gris=False):
    """0 à 4 : elle s'écrase et déborde, des gouttes partent ; ensuite : elle se tasse et coule."""
    decor(15.2, 560, .4); r = random.Random(5 if gris else 11); CY = 2.6
    lobes = [(k * math.tau / 11 + r.uniform(-.16, .16), r.uniform(2.5, 3.7), r.uniform(.75, 1.15)) for k in range(11)]
    gouttes = [(k * math.tau / 9 + r.uniform(-.25, .25), r.uniform(.28, .52), r.uniform(.8, 1.15)) for k in range(9)]
    coule = [(-2.15, 3.1, .5), (-.75, 4.9, .62), (.7, 3.7, .5), (2.0, 5.4, .56)]
    pepins = [(-1.3, .9, .4), (.4, 1.5, -.5), (1.5, .1, .9), (-.5, -.9, 1.6), (.9, -1.3, .2), (-1.9, -.5, -.6)]
    rouge, creme = matiere('jus', GRIS if gris else lin('#f5220c'), 1, .3), matiere('pepin', lin('#ffd98a'), .8, .4)
    for f in range(IMAGES):
        g = (.42, .86, 1.14, 1.04, .98)[f] if f < 5 else 1
        l = max(0, min(1, (f - 2) / 12)); l = 1 - (1 - l) ** 2.2
        d = oeuf(0, CY, 0, 2.7 * g, 2.5 * g, .85)
        for a, q, e in lobes:
            q *= g; d = fond(d, baton((q * .35 * math.cos(a), CY + q * .35 * math.sin(a), 0), (q * math.cos(a), CY + q * .92 * math.sin(a), 0), .62 * g, e * .78 * g), .35)
        for x, long, e in coule:
            if l > .02:
                bas = CY - 1.5 - long * l; d = fond(d, fond(baton((x, CY - 1.2, .05), (x, bas, .05), e * .72, e * .5), oeuf(x, bas, .12, e * .82, e * 1.05, e * .8), .25), .35)
        if 1 <= f <= 6:
            t = (f - .5) / 5.5
            for a, e, v in gouttes:
                q = 2.4 + 4.2 * v * t; e2 = e * (1 - .75 * t)
                if e2 > .12:
                    d = np.minimum(d, oeuf(q * math.cos(a), CY + q * math.sin(a) - 2.2 * t * t, .2, e2 * 1.5, e2, e2, a))
        # Aplatie contre le perso : l'arrière ne compte pas.
        objets = [maille(coupe(d, -Z - .4, .2), 'jus', rouge)]
        if f >= 1 and not gris:
            p = None
            for x, y, a in pepins:
                q = oeuf(x * g, CY + y * g, .78, .3, .19, .16, a); p = q if p is None else np.minimum(p, q)
            objets.append(maille(p, 'pepins', creme))
        rendre(nom, f)
        for o in objets:
            bpy.data.objects.remove(o)


def main():
    """Une main ouverte, vue de dos, la paume vers l'autre."""
    decor(11.2, 480, .3)
    d = oeuf(0, -1.5, 0, 2.35, 2.2, 1.25)
    for x0, x1, y1, e in ((-1.45, -2.35, 2.5, .74), (-.5, -.8, 3.55, .8), (.5, .8, 3.6, .8), (1.45, 2.3, 2.75, .74)):
        d = fond(d, baton((x0, -.4, 0), (x1, y1, .1), .86, e), .3)
    d = fond(d, baton((1.5, -2.1, .2), (3.6, -.35, .35), .95, .78), .4)
    maille(d, 'main', matiere('main', GRIS, .9, .5)); rendre('main', 0)


def splatgris():
    splat('splatgris', True)


def neige():
    decor(10.4, 400)
    b = .16 * np.sin(2.1 * X + 1) * np.sin(1.9 * Y + 2) + .13 * np.sin(2.6 * Z + X) * np.sin(2.2 * Y - .6 * X) + .07 * np.sin(5.2 * X + 4.1 * Y) * np.sin(4.7 * Z)
    animer('neige', [objet(np.sqrt(X * X + Y * Y + Z * Z) - 3.35 - b, 'neige', '#e6f5ff', .25, .7)], 12, lambda u, p: setattr(p, 'rotation_euler', (u * math.tau, 0, 0)), (.3, 0, .4))


def tarte():
    decor(10.4, 400, .3); a = np.arctan2(X, Z); q = np.sqrt(X * X + Z * Z)
    moule = coupe(q - (3.15 + .34 * Y), np.abs(Y) - .75, .18); croute = np.sqrt((q - 3.35) ** 2 + ((Y - .75) / .85) ** 2) - .5 - .1 * np.cos(12 * a)
    creme = fond(fond(oeuf(0, .95, 0, 3.05, .95, 3.05), anneau(1.65, 1.75, .62) - .1 * np.cos(6 * a + 2 * q), .3), oeuf(0, 2.35, 0, 1.15, 1.0, 1.15), .4)
    cerise = fond(oeuf(0, 3.55, 0, .72, .7, .72), ruban([(0, 4.1, 0), (.25, 4.8, .1), (.8, 5.3, .2)], [.1, .09, .08]), .05)
    animer('tarte', [objet(moule, 'moule', '#b9b4d6', .9, .25), objet(croute, 'croute', '#e39a3c', .5, .5), objet(creme, 'creme', '#fff4de', .7, .4), objet(cerise, 'cerise', '#f5220c', 1, .25)], 12,
           lambda u, p: setattr(p, 'rotation_euler', (0, u * math.tau / 6, 0)), (.72, 0, .22))


def ballon():
    decor(11.4, 420, .25)
    corps = fond(oeuf(0, -.5, 0, 3.05, 3.25, 3.05), baton((0, 2.0, 0), (0, 3.1, 0), 1.1, .42), .7); noeud = fond(anneau(3.35, .42, .26), baton((0, 3.2, 0), (0, 4.25, 0), .24, .62), .12)
    def pose(u, p):
        w = math.sin(u * math.tau); p.scale = (1 + .09 * w, 1 - .09 * w, 1 + .05 * w); p.rotation_euler = (0, 0, .16 * math.sin(u * math.tau + 1))
    animer('ballon', [objet(corps, 'ballon', '#1f8bff', 1, .18), objet(noeud, 'noeud', '#1670e0', 1, .25)], 12, pose, (.15, .2, -.25))


def poulet():
    decor(13.8, 470, -.15)
    corps = fond(fond(oeuf(0, -1.0, 0, 1.75, 2.35, 1.5), baton((0, .6, 0), (.1, 3.6, 0), 1.0, .72), .6), oeuf(.15, 4.05, 0, 1.12, 1.1, 1.05), .4)
    ailes = np.minimum(oeuf(-1.75, -.7, .2, .55, 1.35, .9, -.45), oeuf(1.75, -.7, .2, .55, 1.35, .9, .45))
    bec = np.minimum(baton((.9, 4.35, 0), (2.55, 4.75, 0), .5, .1), baton((.9, 3.85, 0), (2.25, 3.2, 0), .42, .1))
    crete = np.minimum(np.minimum(oeuf(-.45, 5.15, 0, .42, .5, .36), oeuf(.2, 5.4, 0, .46, .6, .38)), oeuf(.85, 5.15, 0, .38, .46, .34)); crete = np.minimum(crete, oeuf(1.05, 3.05, 0, .32, .62, .3))
    pattes = None
    for x, dx in ((-.65, -.55), (.65, .5)):
        for a, b in (((x, -2.9, 0), (x + dx, -5.0, 0)), ((x + dx, -5.0, 0), (x + dx - .55, -5.7, .1)), ((x + dx, -5.0, 0), (x + dx, -5.85, .2)), ((x + dx, -5.0, 0), (x + dx + .55, -5.7, .1))):
            q = baton(a, b, .26, .2); pattes = q if pattes is None else fond(pattes, q, .12)
    blanc = np.minimum(oeuf(.35, 4.4, .95, .42, .46, .3), oeuf(.35, 4.4, -.95, .42, .46, .3)); noir = np.minimum(oeuf(.45, 4.4, 1.22, .2, .24, .14), oeuf(.45, 4.4, -1.22, .2, .24, .14))
    animer('poulet', [objet(corps, 'corps', '#ffd43a', 1, .3), objet(ailes, 'ailes', '#ffc21a', 1, .3), objet(bec, 'bec', '#ff8a12', 1, .3), objet(crete, 'crete', '#f5220c', 1, .3), objet(pattes, 'pattes', '#ff8a12', 1, .3), objet(blanc, 'blanc', '#ffffff', 1, .2), objet(noir, 'noir', '#16131f', 1, .2)],
           12, lambda u, p: setattr(p, 'rotation_euler', (.25 * math.sin(u * math.tau), .75 * math.sin(u * math.tau), 0)))


def bouquet():
    decor(11.4, 420, .1)
    cornet = fond(baton((0, -4.7, 0), (0, .3, 0), .35, 2.35), baton((0, .3, 0), (0, .7, 0), 2.35, 2.5), .2); cornet = coupe(cornet, Y - .75 - .25 * np.cos(3 * np.arctan2(X, Z)), .12)
    ruban_ = anneau(-2.0, 1.42, .26, 1.5); feuilles = None; fleurs = []
    for k in range(7):
        q = k * math.tau / 7; d = oeuf(2.75 * math.sin(q), 1.2, 2.75 * math.cos(q), .85, .95, .85); feuilles = d if feuilles is None else np.minimum(feuilles, d)
    for x, y, z, c in ((0, 3.2, 0, '#f5220c'), (-1.75, 2.0, 1.0, '#ffcf1f'), (1.75, 2.0, 1.0, '#ffffff'), (0, 1.75, 2.05, '#9b6bff'), (-1.2, 2.2, -1.6, '#ff7ab8'), (1.2, 2.2, -1.6, '#ff9130')):
        px, py, pz = X - x, Y - y, Z - z; t = np.arctan2(px, pz); h = np.sqrt(px * px + pz * pz); n = np.sqrt(px * px + py * py + pz * pz)
        fleurs.append(objet(n - 1.3 - .13 * np.cos(5 * t + 3.2 * h) * np.clip(h / .7, 0, 1) + .12 * np.cos(7 * h) * np.clip(py, 0, 1), 'fleur' + c, c, .6, .5))
    animer('bouquet', [objet(cornet, 'papier', '#ff8fc4', .5, .5), objet(ruban_, 'ruban', '#3b5bff', .9, .3), objet(feuilles, 'feuilles', '#2faa2c', .5, .5), *fleurs], 12,
           lambda u, p: setattr(p, 'rotation_euler', (0, .6 * math.sin(u * math.tau), .1 * math.sin(u * math.tau))), (.42, 0, .3))


def couronne():
    decor(10.4, 420, .2); q = np.sqrt(X * X + Z * Z)
    bande = coupe(np.abs(q - 3.15 - .06 * Y) - .34, np.abs(Y + 1.2) - 1.0, .16); bord = fond(anneau(-2.15, 3.12, .42), anneau(-.25, 3.25, .34), .05)
    pointes, boules, rubis = None, None, None
    for k in range(5):
        a = k * math.tau / 5; s_, c_ = math.sin(a), math.cos(a); b = (k + .5) * math.tau / 5
        d = baton((3.2 * s_, -.5, 3.2 * c_), (3.65 * s_, 2.35, 3.65 * c_), 1.15, .22); pointes = d if pointes is None else fond(pointes, d, .3)
        d = oeuf(3.7 * s_, 2.75, 3.7 * c_, .58, .58, .58); boules = d if boules is None else np.minimum(boules, d)
        d = oeuf(3.5 * math.sin(a), -1.2, 3.5 * math.cos(a), .52, .52, .52); rubis = d if rubis is None else np.minimum(rubis, d)
    pointes = coupe(pointes, np.abs(q - 3.3 - .08 * Y) - .42, .16)
    animer('couronne', [objet(fond(bande, pointes, .2), 'or', '#ffc81a', 1, .22), objet(bord, 'bord', '#ffb000', 1, .22), objet(boules, 'boules', '#ff5433', 1, .2), objet(rubis, 'rubis', '#3b5bff', 1, .15)], 12,
           lambda u, p: setattr(p, 'rotation_euler', (0, u * math.tau / 5, 0)), (.36, 0, 0))


def reveil():
    """8 images : il sonne, il tremble de tout son corps."""
    decor(11.4, 420, .3)
    corps = disque(0, -.4, 0, 3.3, 1.05, .35); cadran = disque(0, -.4, 1.0, 2.6, .18, .1); lune = None; noir = None
    for x in (-1, 1):
        d = coupe(oeuf(x * 2.25, 3.05, 0, 1.35, 1.2, 1.2, -x * .65), -((X * x * math.sin(.65)) + (Y - 2.75) * math.cos(.65) - 1.4), .1); lune = d if lune is None else np.minimum(lune, d)
    lune = np.minimum(lune, fond(baton((0, 2.9, 0), (0, 4.3, 0), .2, .2), oeuf(0, 4.4, 0, .62, .42, .42), .1))
    pieds = np.minimum(baton((-1.9, -3.0, 0), (-2.7, -4.2, 0), .42, .5), baton((1.9, -3.0, 0), (2.7, -4.2, 0), .42, .5))
    for a, b, e in (((0, -.4, 1.28), (0, 1.35, 1.28), .17), ((0, -.4, 1.28), (1.2, .15, 1.28), .17)):
        d = baton(a, b, e, e * .8); noir = d if noir is None else np.minimum(noir, d)
    for k in range(12):
        a = k * math.tau / 12; noir = np.minimum(noir, oeuf(2.15 * math.sin(a), -.4 + 2.15 * math.cos(a), 1.2, *((.2,) * 3 if k % 3 == 0 else (.11,) * 3)))
    def pose(u, p):
        p.rotation_euler = (.1, .12, .2 * math.sin(u * 2 * math.tau)); p.location = (.28 * math.cos(u * 2 * math.tau), .2 * abs(math.sin(u * 2 * math.tau)), 0)
    animer('reveil', [objet(corps, 'corps', '#ff4a2b', 1, .25), objet(cadran, 'cadran', '#fffdf6', .6, .4), objet(lune, 'cloches', '#ffc81a', 1, .2), objet(pieds, 'pieds', '#ffc81a', 1, .2), objet(noir, 'noir', '#16131f', .4, .5)], 8, pose)


def enclume():
    decor(12.4, 440, -.2)
    d = fond(boite(.5, 1.7, 0, 3.1, 1.0, 1.5, .25), baton((-2.0, 1.95, 0), (-5.3, 2.45, 0), 1.15, .14), .4); d = fond(d, boite(.3, -.4, 0, 1.45, 1.6, 1.1, .3), .7); d = fond(d, boite(.3, -2.45, 0, 2.75, .7, 1.75, .25), .55)
    o = objet(d, 'fer', '#5d5990', .8, .32); o.rotation_euler = (.32, .42, 0); rendre('enclume', 0)


def nuage():
    decor(13.4, 440, .2)
    d = None
    for x, y, z, r_ in ((-3.3, -.5, 0, 1.75), (-1.5, .9, .2, 2.15), (.9, 1.5, 0, 2.5), (3.2, .1, 0, 2.0), (1.2, -.7, .8, 2.0), (-1.3, -.9, .7, 1.9)):
        q = oeuf(x, y, z, r_, r_ * .95, r_); d = q if d is None else fond(d, q, .35)
    objet(coupe(d, -Y - 2.1, .5), 'nuage', '#8d89c4', .35, .6); rendre('nuage', 0)


for q in QUOI or ['tomate', 'coeur', 'splat', 'main', 'splatgris', 'neige', 'tarte', 'ballon', 'poulet', 'bouquet', 'couronne', 'reveil', 'enclume', 'nuage']:
    globals()[q](); print('fini', q, flush=True)
