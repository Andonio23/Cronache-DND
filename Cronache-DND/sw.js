/* =====================================================================================
   GRIMORIO — sw.js (Fase 11D): Service Worker prudente
   - SW_VERSION va SEMPRE aggiornata insieme a APP_VERSION di js/core/brand.js (Core.APP_VERSION): verifica.py
     controlla che le due stringhe coincidano. Ogni rilascio cambia il nome della cache e invalida i file vecchi.
   - install: precache leggera della sola app shell (file locali reali). PDF.js (vendor/pdf.min.js e
     vendor/pdf.worker.min.js, ~1,4 MB) NON è qui: entra in cache al primo uso con la strategia cache-first.
     Niente skipWaiting automatico: la nuova versione attende il comando { type: 'SKIP_WAITING' } da js/core/pwa.js
     (pulsante «Aggiorna» del banner), così una partita in corso non cambia codice sotto i piedi.
   - activate: elimina le vecchie cache grimorio-* e prende il controllo delle schede aperte.
   - fetch: ignora tutto ciò che non è GET, le richieste verso altri domini (provider IA, ElevenLabs, PeerJS…) e gli
     schemi non http(s). HTML/JS/CSS/JSON/manifest: network-first con ripiego sulla cache offline. Font, icone e
     librerie di vendor/: cache-first con salvataggio al primo uso.
   Tutti i percorsi sono relativi a questo file: l'app funziona identica in /Cronache-DND/ e in /.
   Non è uno script della pagina: non usa window.Cronache e non viene caricato da index.html.
   ===================================================================================== */
'use strict';

const SW_VERSION = '11.0.0-beta.1'; // = APP_VERSION in js/core/brand.js: aggiornarli SEMPRE insieme
const CACHE_PREFIX = 'grimorio-';
const CACHE_NAME = `${CACHE_PREFIX}v${SW_VERSION}`;

/* app shell: index.html, stili, script nell'ordine di index.html, dati, icone e font locali (niente PDF.js) */
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/fonts.css',
  './css/theme.css',
  './css/layout.css',
  './css/components.css',
  './js/core/namespace.js',
  './js/core/brand.js',
  './js/ui/theme-customizer.js',
  './js/core/diagnostics.js',
  './data/dnd-rules.js',
  './data/prompts.js',
  './data/providers.js',
  './data/compendium.js',
  './data/bestiary.js',
  './data/archetypes.js',
  './data/campaigns.js',
  './js/core/utils.js',
  './js/ui/aside-resize.js',
  './js/engine/rules.js',
  './js/core/db.js',
  './js/core/storage-adapter.js',
  './js/core/wake-lock.js',
  './js/core/state.js',
  './js/core/backup.js',
  './js/engine/dice.js',
  './js/engine/combat.js',
  './js/engine/inventory.js',
  './js/engine/map.js',
  './js/engine/pdf-importer.js',
  './js/ai/adapter.js',
  './js/media/audio.js',
  './js/media/voice.js',
  './js/engine/sound-engine.js',
  './js/ai/client.js',
  './js/ai/prompts.js',
  './js/ai/assistants.js',
  './js/ai/intents.js',
  './js/ai/memory.js',
  './js/ai/story-memory.js',
  './js/ai/director.js',
  './js/ai/script.js',
  './js/ui/render-sheet.js',
  './js/ui/render-inventory.js',
  './js/ui/render-compendium.js',
  './js/ui/render-chat.js',
  './js/ui/quick-actions.js',
  './js/ui/combat-ui.js',
  './js/ui/render-narrative.js',
  './js/ui/render-map.js',
  './js/ui/master-panel.js',
  './js/ui/director-panel.js',
  './js/ui/script-panel.js',
  './js/ui/dice-3d.js',
  './js/ui/sound-panel.js',
  './js/ui/codex.js',
  './js/ui/world-map.js',
  './js/ui/scene-stage.js',
  './js/ui/table-tv.js',
  './js/engine/tag-parser.js',
  './js/engine/narrative-parser.js',
  './js/engine/narrative-director.js',
  './vendor/peerjs.min.js',
  './js/net/transport.js',
  './js/net/adapter.js',
  './js/net/lobby.js',
  './js/net/sync.js',
  './js/ui/lobby-ui.js',
  './js/ui/render-table.js',
  './js/ui/home-fx.js',
  './js/ui/onboarding.js',
  './js/ui/tour.js',
  './js/ui/mobile-nav.js',
  './js/ui/backup-panel.js',
  './js/ui/app.js',
  './js/core/pwa.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/fonts/cinzel-latin-600-normal.woff2',
  './assets/fonts/cinzel-latin-700-normal.woff2',
  './assets/fonts/cinzel-latin-ext-600-normal.woff2',
  './assets/fonts/cinzel-latin-ext-700-normal.woff2',
  './assets/fonts/cormorant-garamond-latin-500-normal.woff2',
  './assets/fonts/cormorant-garamond-latin-600-normal.woff2',
  './assets/fonts/cormorant-garamond-latin-ext-500-normal.woff2',
  './assets/fonts/cormorant-garamond-latin-ext-600-normal.woff2',
  './assets/fonts/figtree-latin-400-normal.woff2',
  './assets/fonts/figtree-latin-600-normal.woff2',
  './assets/fonts/figtree-latin-ext-400-normal.woff2',
  './assets/fonts/figtree-latin-ext-600-normal.woff2'
];

/* file che cambiano a ogni rilascio: network-first */
const MUTABLE = /\.(?:html|js|css|json|webmanifest)$/i;
/* PDF.js: grande e immutabile per versione, si salva solo al primo uso (cache-first) */
const ON_DEMAND = /\/vendor\/pdf(?:\.worker)?\.min\.js$/i;
const SCOPE = new URL('./', self.location).href;

self.addEventListener('install', event => {
  // cache: 'reload' scavalca la cache HTTP del browser, così la nuova versione non precarica file vecchi
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(PRECACHE.map(path => new Request(path, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/* salva in cache solo risposte complete dello stesso sito (mai errori, redirect opachi o risposte parziali) */
const store = (request, response) => {
  if (response && response.ok && response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {});
  }
  return response;
};

async function networkFirst(request, navigation) {
  try {
    return store(request, await fetch(request));
  } catch (err) {
    const cache = await caches.open(CACHE_NAME);
    // una navigazione con ?room=… o #… offline apre comunque la app shell
    const hit = (await cache.match(request, { ignoreSearch: navigation })) || (navigation ? (await cache.match('./index.html')) || (await cache.match('./')) : null);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const hit = await caches.match(request, { cacheName: CACHE_NAME });
  if (hit) return hit;
  return store(request, await fetch(request));
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol) || url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  const navigation = request.mode === 'navigate';
  if (!ON_DEMAND.test(url.pathname) && (navigation || MUTABLE.test(url.pathname) || url.pathname.endsWith('/'))) event.respondWith(networkFirst(request, navigation));
  else event.respondWith(cacheFirst(request));
});
