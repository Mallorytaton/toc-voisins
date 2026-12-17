"""Prépare l'aperçu jouable (une démonstration, sans réseau ni compte) à partir d'une construction VITE_APERCU=1.
Usage : VITE_APERCU=1 npx vite build --base ./ --outDir <dossier>/jeu --emptyOutDir, puis python blender/apercu.py <dossier>/jeu
L'aperçu tourne dans un cadre isolé : les pièces d'avatar y sont embarquées, et la mémoire du navigateur a un remplaçant."""
import base64, glob, json, os, re, sys

D = sys.argv[1]
for motif in ('*.png', 'push-sw.js', 'assets/*.woff', 'assets/rubik-arabic*', 'assets/rubik-cyrillic*', 'assets/rubik-hebrew*', 'assets/rubik-latin-ext*', 'assets/bangers-latin-ext*', 'assets/bangers-vietnamese*', 'favicon.svg', 'manifest.webmanifest'):
    for f in glob.glob(os.path.join(D, motif)):
        os.remove(f)
pieces = {}
for f in glob.glob(os.path.join(D, 'rendus', 'avatar', '*.webp')):
    pieces['avatar/' + os.path.basename(f)[:-5]] = 'data:image/webp;base64,' + base64.b64encode(open(f, 'rb').read()).decode(); os.remove(f)
open(os.path.join(D, 'pieces.js'), 'w').write('window.TOC_PIECES=' + json.dumps(pieces) + ';')
# Les polices aussi : un cadre isolé refuse celles qui viennent d'un fichier.
js = glob.glob(os.path.join(D, 'assets', '*.js'))[0]; c = open(js, encoding='utf8').read()


def police(m):
    f = os.path.join(D, 'assets', m[1]); return 'data:font/woff2;base64,' + base64.b64encode(open(f, 'rb').read()).decode() if os.path.exists(f) else 'data:,'


c, combien = re.subn(r'`\+new URL\(`([^`]+\.woff2?)`,.*?\)\.href\+`', police, c); open(js, 'w', encoding='utf8').write(c); print(combien, 'polices')
for f in glob.glob(os.path.join(D, 'assets', '*.woff2')):
    os.remove(f)
p = os.path.join(D, 'index.html'); s = open(p, encoding='utf8').read()
s = re.sub(r'\s*<link rel="(icon|apple-touch-icon|manifest)"[^>]*>', '', s)
s = re.sub(r'<script type="module" crossorigin src="([^"]+)"></script>', r'<script defer src="\1"></script>', s).replace(' crossorigin', '').replace(', viewport-fit=cover', '')
s = s.replace('<title>TOC</title>', """<title>TOC, aperçu jouable</title>
    <script>
      // Le cadre de l'aperçu peut refuser la mémoire du navigateur : on la remplace, le temps de l'essai.
      for (const nom of ['localStorage', 'sessionStorage']) {
        try { window[nom].setItem('toc.essai', '1'); window[nom].removeItem('toc.essai'); } catch {
          const m = new Map();
          Object.defineProperty(window, nom, { value: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } } });
        }
      }
      if (!localStorage.getItem('toc.profile')) localStorage.setItem('toc.profile', JSON.stringify({ nick: 'Frédo', char: 'tuque', color: 'coral', level: 14, xp: 13680, tokens: 9000, friendCode: 'FREDO#2741' }));
      localStorage.setItem('toc.install.later', String(Date.now()));
      // Les pièces d'avatar sont embarquées : une image venue d'un fichier ne peut pas être teintée dans un cadre isolé.
      const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) { const k = /rendus\\/(avatar\\/.+)\\.webp$/.exec(v); src.set.call(this, (k && window.TOC_PIECES?.[k[1]]) || v); } });
    </script>
    <script src="./pieces.js"></script>""")
open(p, 'w', encoding='utf8').write(s)
n = sum(len(fs) for _, _, fs in os.walk(D)); print(n, 'fichiers', sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(D) for f in fs) // 1024, 'Ko')
