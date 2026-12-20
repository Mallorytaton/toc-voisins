import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/toc-voisins/',
  // Date de construction, affichée dans « Ton compte » : on voit si le téléphone a bien la dernière version.
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  // L'aperçu jouable (blender/apercu.py) tient dans un seul script ordinaire.
  ...(process.env.VITE_APERCU === '1' ? { build: { modulePreload: false, rolldownOptions: { output: { format: 'iife' as const, codeSplitting: false } } } } : {}),
  plugins: [
    VitePWA({
      disable: process.env.VITE_APERCU === '1',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'TOC',
        short_name: 'TOC',
        description: 'Le jeu de TOC en équipes, sur ton téléphone.',
        lang: 'fr',
        start_url: '/toc-voisins/',
        scope: '/toc-voisins/',
        display: 'standalone',
        // Un lien de partage touché alors que l'app tourne déjà la réutilise au lieu d'en ouvrir une autre.
        launch_handler: { client_mode: ['navigate-existing', 'auto'] },
        orientation: 'portrait',
        background_color: '#ffcf1f',
        theme_color: '#ffcf1f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Hors ligne, il faut de quoi jouer : le plateau, les billes, l'explosion et les cartes Rebondissement. Le reste des rendus (avatars, billes du
        // kiosque, vue de dessus…) est gardé dès sa première utilisation ; sans lui, le dessin d'origine prend le relais.
        // Changer le numéro du cache quand ces images changent, sinon les téléphones gardent les anciennes.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}', 'rendus/{plateau?-assis,bille-lumiere,motif-classique,poussiere,etoile,confetti,explosion,ecrase-*,mot-boum-*,rebond-*,lancer-*,logo}.webp'],
        runtimeCaching: [{ urlPattern: /\/rendus\/.+\.webp$/, handler: 'CacheFirst', options: { cacheName: 'rendus-1', expiration: { maxEntries: 160 } } }],
        navigateFallback: 'index.html', importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: { include: ['tests/**/*.test.ts'] },
});
