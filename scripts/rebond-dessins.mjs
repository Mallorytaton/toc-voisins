// Dessine les 11 cartes Rebondissement et leur dos avec les persos du jeu, et les range dans public/rendus.
// Usage : node scripts/rebond-dessins.mjs [carte …]   (serveur `npx vite --port 5180` lancé avant)
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
const base = 'http://localhost:5180/toc-voisins/';
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1640, height: 1300 }, deviceScaleFactor: 2 });
p.on('pageerror', (e) => console.log('erreur', String(e)));
await p.route(/(googleapis\.com|firebasedatabase\.app|firebaseio\.com)/, (r) => r.abort());
await p.route('**/vide.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><script type="module" src="/toc-voisins/@vite/client"></script></head><body></body></html>' }));
await p.goto(base + 'vide.html');
const bille = 'data:image/png;base64,' + readFileSync('blender/logo/bille.png').toString('base64');
await p.evaluate(async ([B, bille]) => {
  await import(B + 'src/ui/kit/tokens.css'); await import(B + 'src/ui/kit/kit.css'); await import(B + 'src/ui/screens/game.css');
  for (const f of ['@fontsource/bangers', '@fontsource-variable/rubik']) { try { await import(B + 'node_modules/' + f + '/index.css'); } catch (e) { console.log(String(e)); } }
  const { perso } = await import(B + 'src/ui/kit/perso.ts'), R = await import(B + 'src/ui/kit/recette.ts');
  const K = '#16131f', J = '#ffcf1f', RG = '#ff5433', BL = '#3b5bff', TQ = '#19c6a4', NU = '#241f63', VI = '#9b6bff', RO = '#ff8fc4', BO = '#f7b25d';
  const rec = (o) => { const r = { ...R.lire('tuque') }; for (const k of Object.keys(r)) r[k] = 0; for (const [k, v] of Object.entries(o)) r[k] = R.choix(k, v); return R.ecrire(r); };
  const G = { // la distribution
    tuque: ['tuque', 'coral'], roi: ['couronne', 'blue'], lun: ['lunettes', 'yellow'], casq: ['casquette', 'teal'], chi: ['chignon', 'violet'], band: ['bandeau', 'rose'],
    heros: [rec({ chapeau: '', cheveux: 'meche', tCheveux: 'noir', lunettes: 'masque', tLunettes: 'nuit', tenue: 'cape', tTenue: 'rouge', iris: 'ambre' }), 'yellow'],
    voleur: [rec({ chapeau: 'beret', tChapeau: 'noir', lunettes: 'masque', tLunettes: 'noir', bouche: 'langue', tenue: 'echarpe', tTenue: 'noir', iris: 'vert' }), 'violet'],
    pirate: [rec({ chapeau: 'bandeau', tChapeau: 'rouge', lunettes: 'pirate', tLunettes: 'noir', details: 'pansement', bouche: 'canine', iris: 'bleu' }), 'teal'],
    viking: [rec({ chapeau: 'viking', tCheveux: 'roux', details: 'moustache', sourcils: 'epais', iris: 'bleu' }), 'coral'],
    mage: [rec({ chapeau: 'sorcier', tChapeau: 'violet', iris: 'violet', yeux: 'etoiles', bouche: 'petit' }), 'blue'],
    ange: [rec({ chapeau: 'aureole', yeux: 'dodo', iris: 'bleu', bouche: 'petit', cheveux: 'boucles', tCheveux: 'blond' }), 'rose'],
  };
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  const rayons = (c, x = 50, y = 55, a = 0.2) => `<i style="position:absolute;inset:-120px;background:repeating-conic-gradient(from 3deg at ${x}% ${y}%, rgba(255,255,255,${a}) 0 5deg, transparent 5deg 13deg)"></i>`;
  const trame = (x, y, c = 'rgba(22,19,31,.26)') => `<i style="position:absolute;left:${x}px;top:${y}px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle, ${c} 2.4px, transparent 3px) 0 0/11px 11px"></i>`;
  const etoile = (n, r1, r2, j = 0.14) => Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n + 0.1, r = (i % 2 ? r2 : r1) * (1 - j * (((i * 7) % 5) / 5)); return `${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const eclat = (x, y, w, h, c, n = 13) => `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;overflow:visible"><polygon points="${etoile(n, 50, 33)}" fill="${c}" stroke="${K}" stroke-width="4" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
  const svg = (s, st = '') => `<svg viewBox="0 0 480 340" style="position:absolute;inset:0;width:480px;height:340px;overflow:visible;${st}" fill="none" stroke="${K}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${s}</svg>`;
  const mot = (t, x, y, s, r = -6, c = '#fff') => `<span style="position:absolute;left:${x}px;top:${y}px;font:400 ${s}px/1 Bangers;letter-spacing:.03em;color:${c};rotate:${r}deg;white-space:nowrap;-webkit-text-stroke:7px ${K};paint-order:stroke fill;text-shadow:4px 5px 0 ${K}">${t}</span>`;
  const carte = (x, y, r, t, c = K, w = 78) => `<span style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${w * 1.42}px;border:4px solid ${K};border-radius:11px;background:#fffdf6;box-shadow:3px 5px 0 ${K};rotate:${r}deg;display:grid;place-items:center;font:400 ${w * 0.62}px/1 Bangers;color:${c};box-sizing:border-box">${t}</span>`;
  const dos = (x, y, r, w = 78) => `<span style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${w * 1.42}px;border:4px solid ${K};border-radius:11px;background:${RG};box-shadow:3px 5px 0 ${K}, inset 0 0 0 4px ${RG}, inset 0 0 0 6px #fff;rotate:${r}deg;display:grid;place-items:center;box-sizing:border-box"><img src="${B}rendus/logo.webp" style="width:${w * 0.72}px"></span>`;
  const trou = (x, y, w = 40) => `<i style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${w * 0.62}px;border-radius:50%;background:radial-gradient(ellipse at 50% 30%, #2b130b, #5a2c14 75%);border:3px solid ${K};box-sizing:border-box"></i>`;
  const piste = (y, n = 8, x0 = -10, dx = 66, w = 46) => `<i style="position:absolute;left:-20px;right:-20px;top:${y - 18}px;height:${w * 0.62 + 36}px;background:#fbd79b;border:4px solid ${K};rotate:0deg"></i>` + Array.from({ length: n }, (_, i) => trou(x0 + i * dx, y, w)).join('');
  const sol = (y, c = BO) => `<i style="position:absolute;left:-10px;right:-10px;top:${y}px;bottom:-10px;background:${c};border-top:4px solid ${K}"></i>`;
  const vit = (x, y, n = 3, l = 60) => svg(Array.from({ length: n }, (_, i) => `<path d="M${x + (i % 2) * 14} ${y + i * 20}h${l - i * 8}"/>`).join(''));
  const etoiles = (pts) => pts.map(([x, y, s, c = J]) => `<svg viewBox="0 0 24 24" style="position:absolute;left:${x}px;top:${y}px;width:${s}px;height:${s}px;overflow:visible"><path d="M12 1.500l3.200 6.900 7.500.9-5.500 5.200 1.400 7.500L12 18.300 5.400 22l1.400-7.500L1.300 9.300l7.500-.9z" fill="${c}" stroke="${K}" stroke-width="2.200" stroke-linejoin="round"/></svg>`).join('');
  const scene = (id, fond, html, gens = [], dessus = '') => {
    const d = el(`<div id="${id}" style="position:relative;width:480px;height:340px;overflow:hidden;background:${fond};isolation:isolate"></div>`);
    d.insertAdjacentHTML('beforeend', html);
    for (const [g, t, hu, x, y, o = {}] of gens) { const w = document.createElement('span'); w.style.cssText = `position:absolute;left:${x}px;top:${y}px;rotate:${o.r ?? 0}deg;scale:${o.f ? -1 : 1} 1;z-index:${o.z ?? 2};${o.css ?? ''}`; w.append(perso(G[g][0], G[g][1], t, hu, { ombre: !!o.o })); d.append(w); }
    if (dessus) { const w = el(`<div style="position:absolute;inset:0;z-index:5"></div>`); w.innerHTML = dessus; d.append(w); }
    document.body.append(d);
  };
  document.body.style.cssText = 'margin:0;padding:20px;background:#ddd;display:flex;flex-wrap:wrap;gap:20px;align-content:flex-start';
  // 1. Cape de héros : la bille s'abrite, l'attaque rebondit
  scene('cape', BL, rayons('', 36, 60) + trame(310, -70) + sol(276) + svg(`<path d="M20 92c40-50 120-72 190-58 66 13 102 62 104 120 2 62-24 110-60 138H52C14 244-6 138 20 92z" fill="rgba(255,255,255,.2)" stroke="#fff" stroke-width="7" stroke-dasharray="2 17"/>`), [['heros', 208, 'malin', 62, 72, { o: 1 }], ['roi', 108, 'ko', 352, 52, { r: 24 }]], eclat(268, 104, 112, 104, J) + mot('Tchac !', 296, 214, 46, -7) + etoiles([[440, 34, 24], [336, 34, 20, '#fff']]));
  // 2. Barrage : un rocher sur la piste
  scene('barrage', TQ, rayons('', 60, 40) + trame(-90, -90) + sol(212) + piste(252) + svg(`<path d="M214 266c-16-34-4-84 26-112 24-24 70-32 102-10 34 24 46 78 34 118-40 18-122 20-162 4z" fill="#9b93b8" stroke-width="6"/><path d="M248 170c20-20 50-24 70-14M236 214c6-14 12-22 20-28" stroke="#cfc8e6" stroke-width="9"/><path d="M322 176l-16 26 18 16-12 30M268 226l14 18" stroke-width="5"/>`), [['tuque', 138, 'furieux', 64, 116, { o: 1 }]], `<span style="position:absolute;left:252px;top:96px;width:92px;height:92px;background:${RG};border:5px solid ${K};clip-path:none;border-radius:50%;box-shadow:inset 0 0 0 6px #fff;display:grid;place-items:center"><i style="width:56px;height:17px;background:#fff;border:3px solid ${K};border-radius:4px"></i></span>` + mot('Bonk !', 360, 40, 50, 6) + svg(`<path d="M196 132l-18-16M204 112l-10-24M186 156l-24-4"/>`));
  // 3. Pickpocket
  scene('pickpocket', NU, rayons('', 40, 40, 0.1) + trame(260, -60, 'rgba(255,255,255,.16)') + `<i style="position:absolute;left:34px;top:26px;width:88px;height:88px;border-radius:50%;background:${J};border:4px solid ${K}"></i>` + sol(268, '#3a3390') + carte(300, 88, -14, '9') + carte(346, 80, 2, 'D', '#e0331b') + carte(392, 92, 16, '5', '#e0331b'), [['lun', 154, 'panique', 326, 152, { o: 1 }], ['voleur', 186, 'malin', 34, 104, { o: 1 }]], carte(216, 70, -24, 'R', K, 88) + svg(`<path d="M196 98l-26 8M204 72l-22-12M206 122l-20 20" stroke="#fff"/>`) + mot('Hop là…', 150, 262, 44, -4, J));
  // 4. Sosie
  scene('sosie', RO, rayons('', 50, 50) + trame(-100, 130) + trame(330, -110) + sol(280, '#e0669f') + svg(`<path d="M240 -10v360" stroke="${K}" stroke-width="12"/><path d="M240 -10v360" stroke="#dff6ff" stroke-width="5"/>`), [['band', 176, 'malin', 34, 104, { o: 1 }], ['band', 176, 'malin', 270, 104, { o: 1, f: 1 }]], carte(150, 52, -8, '10', '#e0331b', 72) + carte(258, 52, 8, '10', '#e0331b', 72) + `<span style="position:absolute;left:200px;top:196px;width:80px;height:80px;border-radius:50%;background:${J};border:5px solid ${K};box-shadow:3px 5px 0 ${K};display:grid;place-items:center;font:400 62px/1 Bangers;color:${K};box-sizing:border-box"><svg viewBox="0 0 40 40" width="44" height="44"><path d="M8 14h24M8 27h24" stroke="${K}" stroke-width="7" stroke-linecap="round"/></svg></span>`);
  // 5. Évasion : la réserve craque
  scene('evasion', J, rayons('', 52, 62, 0.4) + trame(320, 120) + sol(272) + svg(`<rect x="46" y="176" width="388" height="120" rx="60" fill="${RG}" stroke-width="7"/><ellipse cx="116" cy="236" rx="38" ry="27" fill="#b5301a"/><ellipse cx="364" cy="236" rx="38" ry="27" fill="#b5301a"/>`) + eclat(124, 66, 236, 210, '#fff', 12), [['viking', 178, 'joie', 152, 34, { r: -9 }]], svg(`<path d="M150 212l22-20 20 20 24-24 22 26 24-24 22 22 24-18 20 22v34H150z" fill="${RG}" stroke-width="6"/><path d="M104 120l-34-22M92 152l-40-4M372 116l34-24M384 150l40-6"/>`) + mot('Crac !', 336, 20, 56, 7));
  // 6. Mains croisées
  scene('mains', VI, rayons('', 50, 45) + trame(-80, -90) + trame(310, 150) + sol(284, '#7646e0') + carte(96, 38, -16, 'R') + carte(146, 28, 0, 'A', '#e0331b') + carte(196, 38, 16, 'V') + dos(244, 152, -14) + dos(284, 144, 0) + dos(324, 152, 14) + svg(`<path d="M290 74c60-4 104 20 112 62" stroke-width="20"/><path d="M290 74c60-4 104 20 112 62" stroke="#fff" stroke-width="10"/><path d="M378 122l26 34 24-38z" fill="#fff" stroke-width="5"/><path d="M190 262c-60 4-104-20-112-62" stroke-width="20"/><path d="M190 262c-60 4-104-20-112-62" stroke="${J}" stroke-width="10"/><path d="M102 214l-26-34-24 38z" fill="${J}" stroke-width="5"/>`), [['casq', 122, 'joie', 6, 218, { r: -6 }], ['chi', 122, 'panique', 350, 214, { r: 6 }]]);
  // 7. Boomerang
  scene('boomerang', '#ff9130', rayons('', 50, 50, 0.24) + trame(300, -80) + svg(`<path d="M66 250C10 150 80 40 220 40c130 0 214 70 196 160-12 60-70 92-140 88" stroke-width="22"/><path d="M66 250C10 150 80 40 220 40c130 0 214 70 196 160-12 60-70 92-140 88" stroke="#fff" stroke-width="12"/><path d="M290 258l-40 30 44 26z" fill="#fff" stroke-width="6"/>`) + eclat(130, 96, 210, 168, J), [['pirate', 136, 'malin', 24, 186, { o: 1 }], ['roi', 124, 'ko', 318, 66, { r: 26 }]], `<svg viewBox="0 0 120 120" style="position:absolute;left:170px;top:98px;width:140px;height:140px;rotate:-24deg;overflow:visible"><path d="M14 22c6-10 20-12 28-4l42 40 22-40c6-10 20-8 22 4 1 6 0 10-3 15L90 98c-6 10-18 12-26 4L18 44c-6-6-8-14-4-22z" fill="#c9772f" stroke="${K}" stroke-width="6" stroke-linejoin="round"/><path d="M26 30l40 38M92 40l16-28" stroke="#ffd08a" stroke-width="6" stroke-linecap="round" fill="none"/></svg>` + etoiles([[436, 48, 24], [300, 60, 20, '#fff'], [424, 176, 20]]));
  // 8. Double page
  scene('double', RG, rayons('', 50, 60) + trame(-70, 130) + sol(286, '#d4381b') + eclat(112, 8, 276, 240, '#fff', 14) + carte(156, 46, -12, '5', '#e0331b', 100) + carte(242, 42, 10, '8', K, 100), [['lun', 130, 'joie', 18, 180, { o: 1, r: -6 }]], mot('×2', 338, 196, 104, 6, J) + vit(402, 60, 3, 54));
  // 9. Quart de tour : le vrai plateau, en pleine rotation
  scene('quart', BL, rayons('', 50, 50) + trame(-90, -90) + trame(330, 170) + `<i style="position:absolute;left:104px;top:34px;width:272px;height:272px;rotate:0deg;border-radius:26px;background:rgba(22,19,31,.22)"></i><img src="${B}rendus/plateau4-dessus.webp" style="position:absolute;left:86px;top:16px;width:308px;height:308px;rotate:32deg;filter:drop-shadow(5px 7px 0 ${K})">` + svg(`<path d="M58 118C76 62 122 22 180 12" stroke-width="22"/><path d="M58 118C76 62 122 22 180 12" stroke="${J}" stroke-width="12"/><path d="M172 -14l42 22-34 32z" fill="${J}" stroke-width="6"/><path d="M422 222c-18 56-64 96-122 106" stroke-width="22"/><path d="M422 222c-18 56-64 96-122 106" stroke="${J}" stroke-width="12"/><path d="M308 354l-42-22 34-32z" fill="${J}" stroke-width="6"/>`), [['tuque', 92, 'panique', 8, 244, { r: -10 }], ['roi', 92, 'joie', 6, 6, { r: 8 }], ['lun', 92, 'panique', 382, 6, { r: 12 }], ['casq', 92, 'malin', 382, 246, { r: -8 }]]);
  // 10. Marche arrière
  scene('arriere', TQ, rayons('', 70, 50) + trame(300, -90) + sol(214) + piste(256), [['chi', 160, 'panique', 246, 92, { o: 1, r: 12 }]], svg([0, 1, 2].map((i) => `<path d="M${196 - i * 56} 118l-44 44 44 44v-26h30v-36h-30z" fill="${i ? '#fff' : J}" opacity="${1 - i * 0.22}" stroke-width="6"/>`).join('')) + svg(`<path d="M412 122h44M420 148h50M412 174h40"/>`) + carte(384, 18, 12, '−8', '#e0331b', 76) + mot('Oups…', 24, 34, 52, -6));
  // 11. Trêve
  scene('treve', '#6fd0ff', rayons('', 50, 60, 0.35) + svg(`<path d="M30 84c-14 0-20-18-6-24 0-16 22-22 30-10 8-14 32-12 34 4 16-2 22 22 6 30z" fill="#fff" stroke-width="5"/><path d="M360 110c-12 0-18-16-6-22 0-14 20-20 27-9 7-12 29-10 31 4 14-2 20 20 5 27z" fill="#fff" stroke-width="5"/>`) + sol(270, '#5cc93b'), [['ange', 156, 'joie', 64, 126, { o: 1, r: 5 }], ['viking', 156, 'joie', 258, 124, { o: 1, r: -5 }]], svg(`<path d="M240 300V60" stroke-width="16"/><path d="M240 300V60" stroke="#c98342" stroke-width="7"/><path d="M244 44c34-18 56 14 100-4v76c-44 18-66-14-100 4z" fill="#fff" stroke-width="6"/><path d="M294 66c-8-14-28-4-20 12 4 8 20 20 20 20s16-12 20-20c8-16-12-26-20-12z" fill="${RG}" stroke-width="4"/>`));
  // Le dos : la bille du logo
  const d = el(`<div id="dos" style="position:relative;width:300px;height:430px;overflow:hidden;background:${NU};isolation:isolate">${rayons('', 50, 48, 0.1)}${trame(120, -80, 'rgba(255,255,255,.2)')}${trame(-90, 240, 'rgba(255,255,255,.2)')}<span style="position:absolute;left:10px;top:54px">${eclat(0, 0, 280, 280, J, 13)}</span></div>`);
  d.insertAdjacentHTML('beforeend', `<img src="${bille}" style="position:absolute;left:79px;top:123px;width:142px;z-index:2;rotate:-8deg">`);
  d.insertAdjacentHTML('beforeend', `<span style="position:absolute;left:0;right:0;bottom:44px;text-align:center;z-index:3;font:400 37px/1 Bangers;letter-spacing:.03em;color:#fff;-webkit-text-stroke:7px ${K};paint-order:stroke fill;text-shadow:3px 4px 0 ${K};rotate:-4deg">Rebondissement !</span><i style="position:absolute;inset:12px;border:4px solid ${J};border-radius:16px"></i>`);
  document.body.append(d);
  await document.fonts.ready; await Promise.all(['400 40px Bangers', '800 20px "Rubik Variable"'].map((f) => document.fonts.load(f))); await new Promise((r) => setTimeout(r, 5000));
}, [base, bille]);
const cartes = ['cape', 'barrage', 'pickpocket', 'sosie', 'evasion', 'mains', 'boomerang', 'double', 'quart', 'arriere', 'treve', 'dos'];
for (const id of process.argv[2] ? process.argv.slice(2) : cartes) {
  const png = (await p.locator('#' + id).screenshot()).toString('base64'), [w, ht] = id === 'dos' ? [420, 602] : [720, 510];
  const webp = await p.evaluate(async ({ png, w, ht }) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
    const c = document.createElement('canvas'); c.width = w; c.height = ht;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, ht);
    return c.toDataURL('image/webp', 0.8).split(',')[1];
  }, { png, w, ht });
  writeFileSync(`public/rendus/rebond-${id}.webp`, Buffer.from(webp, 'base64'));
  console.log(id);
}
await b.close();
