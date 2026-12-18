/* =====================================================================================
   CRONACHE — js/core/utils.js
   Utilità generali
   Selettori DOM, escape HTML, archivio preferenze (localStorage con ripiego in memoria),
   clamp, normalizzazione testo, id, clone, percorsi di oggetti e notifica di cambio stato
   (Events.emit("state")).
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events } = C;


/* ================= utilità ================= */
const $ = selector => document.querySelector(selector),
  $$ = selector => [...document.querySelectorAll(selector)];
const escapeHtml = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
let storageFailed = false;
const memoryStore = {};
const store = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch (err) {
      return memoryStore[key] ?? null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      memoryStore[key] = value;
      storageFailed = true;
    }
  },
  del(key) {
    try {
      localStorage.removeItem(key);
    } catch (err) {}
    delete memoryStore[key];
  }
};
const isNumeric = value =>
  value !== '' && value !== null && value !== undefined && typeof value !== 'boolean' && Number.isFinite(+value);
const clampNum = (value, fallback, min, max) => Math.min(max, Math.max(min, isNumeric(value) ? +value : fallback)),
  clampInt = (value, fallback, min, max) => Math.round(clampNum(value, fallback, min, max)),
  clampStr = (value, maxLen) => (typeof value === 'string' ? value.slice(0, maxLen) : '');
/* chiave API incollata «sporca» (Fase 11E): nessuna chiave contiene spazi, a capo, tabulazioni o caratteri invisibili,
   quindi si tolgono tutti (non solo ai bordi) prima di salvarla e prima di ogni invio: niente più 400 da un incolla */
const cleanApiKey = (value, maxLen = 300) =>
  typeof value === 'string' ? value.replace(/[\s\u200B-\u200D\u2060\uFEFF]+/g, '').slice(0, maxLen) : '';
const normText = value =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const signed = value => (value < 0 ? '−' : '+') + Math.abs(value),
  signedSpaced = value => (value < 0 ? '- ' : '+ ') + Math.abs(value);
const wait = delayMs => new Promise(resolve => setTimeout(resolve, delayMs)),
  prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isValidId = value => typeof value === 'string' && /^[a-z0-9]{3,24}$/.test(value),
  newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = value => JSON.parse(JSON.stringify(value));
/* bus di eventi interno: avvisa i moduli (audio, voce) quando lo stato della partita cambia, al posto del polling */
const emitState = () => {
  Events.emit('state');
};

/* colori del tema per i canvas (dadi 3D, palco della scena, Home): spec = { chiave: [variabile CSS, ripiego] };
   il browser risolve var() e color-mix() e restituisce [r, g, b]. Va chiamata a pagina caricata (serve document.body). */
function themeRgb(spec) {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const out = {};
  for (const [key, [name, fallback]] of Object.entries(spec)) {
    probe.style.color = `var(${name})`;
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(probe).color);
    out[key] = m ? m[1].split(',').slice(0, 3).map(Number) : fallback;
  }
  probe.remove();
  return out;
}
const mixRgb = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t)),
  rgbaCss = (rgb, alpha = 1) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

const getPath = (obj, path) => path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj);
const setPath = (obj, path, value) => {
  const parts = path.split('.'),
    lastKey = parts.pop(),
    target = parts.reduce((acc, key) => acc[key], obj);
  target[lastKey] = value;
};

/* ----- esportazione nel namespace ----- */
Object.assign(Core, {
  $,
  $$,
  escapeHtml,
  memoryStore,
  store,
  isNumeric,
  clampNum,
  clampInt,
  clampStr,
  cleanApiKey,
  normText,
  signed,
  signedSpaced,
  wait,
  prefersReducedMotion,
  isValidId,
  newId,
  clone,
  emitState,
  themeRgb,
  mixRgb,
  rgbaCss,
  getPath,
  setPath
});
Object.defineProperty(Core, 'storageFailed', {
  get: () => storageFailed,
  set: value => {
    storageFailed = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
