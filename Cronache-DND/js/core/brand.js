/* =====================================================================================
   GRIMORIO — js/core/brand.js
   Identità centralizzata (Fase 10): nome, motto, emblema runico SVG e testi del marchio in un solo posto.
   Si carica nel <head> subito dopo js/core/namespace.js: al DOMContentLoaded riempie ogni segnaposto
   [data-brand="name" | "tagline" | "crest" | "sign"] e allinea <title> e i meta dell'app installabile.
   L'emblema usa solo currentColor (e un riempimento a bassa opacità dello stesso colore): segue il tema attivo
   senza colori fissi. Nessuna risorsa esterna.
   Fase 11B: APP_VERSION è l'UNICA costante di versione dell'applicazione (Core.APP_VERSION = Core.APP_BRAND.version):
   la usano il backup completo (appVersion), il Menu ≡ → Impostazioni & Esporta ([data-brand="version"]) e
   «Segnala problema» (Fase 11E, js/core/diagnostics.js). Per un rilascio si cambia questa riga INSIEME a SW_VERSION di sw.js (Fase 11D: nome della cache
   del Service Worker; verifica.py controlla che coincidano).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core } = C;

/* emblema runico geometrico: doppio anello con tacche runiche, libro aperto e gemma a losanga */
const crestSvg = (cls = 'crest', label = '') =>
  `<svg class="${cls}" viewBox="0 0 64 64" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} focusable="false"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="32" r="29.5" stroke-width="1.6" opacity=".7"/><circle cx="32" cy="32" r="25" stroke-width="1.2" stroke-dasharray="1.4 3.3" opacity=".85"/><path d="M32 8.5l3.2 4.2-3.2 4.2-3.2-4.2z" fill="currentColor" fill-opacity=".35" stroke-width="1.2"/><path d="M32 55.5l2.4-3.2-2.4-3.2-2.4 3.2z" stroke-width="1.1"/><path d="M8.5 32l3.2-2.4 3.2 2.4-3.2 2.4zM55.5 32l-3.2-2.4-3.2 2.4 3.2 2.4z" stroke-width="1.1"/><path d="M15 23.5l17 5.5 17-5.5v17L32 46l-17-5.5z" fill="currentColor" fill-opacity=".12" stroke-width="1.8"/><path d="M32 29v17" stroke-width="1.6"/><path d="M19 28.4l9 2.9M19 33l9 2.9M36 31.3l9-2.9M36 35.9l9-2.9" stroke-width="1.1" opacity=".75"/><path d="M32 17.5l4.4 5.2L32 27l-4.4-4.3z" fill="currentColor" fill-opacity=".55" stroke-width="1.3"/></g></svg>`;

/* versione semantica dell'app (unica fonte): MAJOR.MINOR.PATCH[-pre] */
const APP_VERSION = '11.0.0-beta.1';

const APP_BRAND = Object.freeze({
  name: 'GRIMORIO',
  version: APP_VERSION,
  tagline: 'Il tuo tavolo, ovunque',
  description: 'GRIMORIO: il tuo tavolo di Dungeons & Dragons 5e, ovunque. Avventure pronte, Narratore IA o senza IA, multigiocatore e Schermo Tavolo, direttamente nel browser.',
  short: 'D&D 5e nel browser: Narratore IA, avventure pronte, multigiocatore e Schermo Tavolo.',
  crestSvg
});

/* riempie i segnaposto del marchio: idempotente, si può richiamare dopo un ridisegno */
function applyBrand(root = document) {
  root.querySelectorAll('[data-brand]').forEach(elem => {
    const kind = elem.dataset.brand;
    if (kind === 'name') elem.textContent = APP_BRAND.name;
    else if (kind === 'tagline') elem.textContent = APP_BRAND.tagline;
    else if (kind === 'crest' && !elem.querySelector('svg')) elem.innerHTML = crestSvg('crest', elem.dataset.brandLabel || '');
    else if (kind === 'sign') elem.textContent = `${APP_BRAND.name} · ${APP_BRAND.tagline}`;
    else if (kind === 'version') elem.textContent = 'v' + APP_VERSION;
  });
  if (root === document) {
    document.title = APP_BRAND.name;
    const meta = (name, value) => {
      const elem = document.querySelector(`meta[name="${name}"]`);
      if (elem) elem.setAttribute('content', value);
    };
    meta('apple-mobile-web-app-title', APP_BRAND.name);
    meta('application-name', APP_BRAND.name);
    meta('description', APP_BRAND.description);
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => applyBrand(), { once: true });
else applyBrand();

/* ----- esportazione nel namespace ----- */
Object.assign(Core, { APP_BRAND, APP_VERSION, applyBrand });
})(window.Cronache);
