/* =====================================================================================
   GRIMORIO — js/core/diagnostics.js (Fase 11E): diagnostica della beta, «Segnala problema»
   Raccoglitore SOLO IN MEMORIA (al massimo 30 voci, mai in localStorage, IndexedDB o sessionStorage) di:
     - errori JavaScript non gestiti (evento error) e promesse rifiutate senza gestore (unhandledrejection):
       messaggio breve + file/riga, già ripuliti al momento della cattura;
     - errori tecnici sintetici degli adapter (AI.adapter, Net.adapter) e nuovi tentativi silenziosi dell'IA:
       solo operazione, servizio, codice HTTP o tipo d'errore. Mai payload, corpi delle risposte, intestazioni o URL.
   Core.Diagnostics.report() compone un testo con un ELENCO CHIUSO di campi tecnici (versione, Service Worker,
   modalità, ruolo della sessione senza codice stanza, browser sintetico, viewport, rete, archivio, Wake Lock,
   nomi di provider e modelli abilitati, ultimi errori) e lo ripassa tutto da redact() come ultima barriera.

   redact(testo) — sanitizzazione ferrea, stesso schema dell'«ultima barriera» di js/core/backup.js (che resta
   intatto): le chiavi API salvate su QUESTO dispositivo (provider IA in memoria e in cr_cfg, ElevenLabs in cr_voce)
   spariscono ovunque compaiano, anche dentro un messaggio d'errore; poi le stringhe simili a chiavi (AIza…, sk-…,
   sk_…, gsk_…, Bearer …, parametri key=/token=…, token lunghi), gli URL (resta l'origine, o il percorso relativo
   dell'app: mai query string, frammenti, credenziali o percorsi del disco), i codici stanza, gli indirizzi e-mail, i
   nomi propri della partita (campagne, PG, PNG, luoghi, missioni, copione, file del libro, nomi della lobby) e i
   brani lunghi tra virgolette. Nel report non entrano mai cronaca, note, dmNotes, secretPlot, clocks, regiaPlan,
   scriptCampaign, testo dei PDF, titoli delle campagne né sessionStorage: non vengono nemmeno letti.
   Si carica nel <head> (dopo js/ui/theme-customizer.js) per catturare anche gli errori di caricamento; tutto il
   resto del namespace si legge solo quando serve.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events } = C;

const MAX_ENTRIES = 30,
  MAX_TEXT = 160,
  MAX_WORDS = 400;
const KEY = '[chiave rimossa]',
  TOKEN = '[token rimosso]',
  HIDDEN = '[omesso]';
const entries = []; // { at, kind, text, n }: vive solo in questa pagina

/* ---------- lettura difensiva (la diagnostica non deve mai rompere nulla) ---------- */
const safe = (fn, fallback) => {
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch (err) {
    return fallback;
  }
};
const parseJson = text => safe(() => JSON.parse(text), null);
const rawLocal = key => safe(() => localStorage.getItem(key), null);
const escapeRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* chiavi API di questo dispositivo (stesse fonti dell'ultima barriera di js/core/backup.js) */
function deviceSecrets() {
  const found = new Set();
  const add = value => {
    if (typeof value !== 'string') return;
    for (const variant of [value, value.trim(), Core.cleanApiKey ? Core.cleanApiKey(value) : value])
      if (variant && variant.length >= 6) found.add(variant);
  };
  safe(() => (Core.providers || []).forEach(provider => add(provider && provider.key)));
  const cfg = parseJson(rawLocal('cr_cfg'));
  if (Array.isArray(cfg)) cfg.forEach(item => add(item && item.key));
  const voice = parseJson(rawLocal('cr_voce'));
  if (voice && typeof voice === 'object') add(voice.elKey);
  safe(() => add(C.Media.VoceBardo.st.elKey));
  const out = new Set();
  for (const secret of found) {
    out.add(secret);
    out.add(JSON.stringify(secret).slice(1, -1));
    out.add(safe(() => encodeURIComponent(secret), secret));
  }
  return [...out].sort((left, right) => right.length - left.length);
}

/* nomi propri della partita e della stanza: in un messaggio d'errore diventano [omesso] */
function privateWords() {
  const words = new Set();
  const add = value => {
    if (typeof value !== 'string') return;
    const text = value.trim();
    if (text.length >= 3 && text.length <= 120) words.add(text);
  };
  const game = safe(() => Core.game, null);
  if (game) {
    safe(() => game.pl.forEach(pg => add(pg && pg.nome)));
    safe(() => add(game.world.place));
    safe(() => game.world.npcs.forEach(npc => add(npc && (npc.n || npc.name))));
    safe(() => game.world.quests.forEach(quest => add(quest && (quest.q || quest.n || quest))));
    const memory = game.storyMemory;
    if (memory) {
      safe(() => memory.npcs.forEach(npc => add(npc && npc.n)));
      safe(() => memory.locations.forEach(place => add(place && place.n)));
      safe(() => memory.activeQuests.forEach(quest => add(quest && quest.q)));
    }
    safe(() => add(game.secretPlot.antagonist));
    safe(() => game.clocks.forEach(clock => add(clock && clock.name)));
    const module = safe(() => game.scriptCampaign.module, null);
    if (module) {
      add(module.title);
      safe(() => add(module.book.name));
      safe(() => module.scenes.forEach(scene => add(scene && scene.title)));
    }
  }
  safe(() => Core.roster.forEach(pg => add(pg && pg.nome)));
  safe(() => Core.campaignIndex.forEach(meta => {
    add(meta && meta.t);
    add(meta && String(meta.s || '').replace(/^📜\s*/, ''));
  }));
  const lobby = safe(() => Core.lobby, null);
  if (lobby) {
    add(lobby.roomCode);
    add(String(lobby.roomCode || '').replace(/^CRONACHE-/, '')); // il codice si scrive anche senza prefisso
    add(lobby.name);
    add(lobby.title);
    safe(() => lobby.peers.forEach(peer => add(peer && peer.name)));
    safe(() => lobby.pgs.forEach(pg => add(pg && pg.nome)));
  }
  return [...words].sort((left, right) => right.length - left.length).slice(0, MAX_WORDS);
}

/* URL: resta il percorso relativo dell'app (./js/…) oppure la sola origine; mai query, frammento o credenziali */
const appBase = () => safe(() => location.href.split(/[?#]/)[0].replace(/[^/]*$/, ''), '');
function shortUrl(raw) {
  const base = appBase();
  const clean = raw.split(/[?#]/)[0];
  if (base && clean.startsWith(base)) return './' + clean.slice(base.length);
  const url = safe(() => new URL(raw), null);
  if (!url) return '[url]';
  if (url.protocol === 'file:') return '[file locale]';
  if (url.protocol === 'blob:' || url.protocol === 'data:') return '[' + url.protocol.slice(0, -1) + ']';
  return url.protocol + '//' + url.host;
}

const KEY_PATTERNS = [
  [/\bAIza[0-9A-Za-z_-]{6,}/g, KEY], // Google (Gemini)
  [/\b(?:sk|gsk|xai|pk|rk)[-_][0-9A-Za-z_-]{6,}/g, KEY], // OpenAI, OpenRouter (sk-or-…), Groq, ElevenLabs (sk_…)…
  [/\bBearer\s+[^\s"',;]+/gi, 'Bearer ' + KEY],
  [/\b(xi-api-key|authorization|api[-_]?key|key|access[-_]?token|token|secret|passphrase|password|pwd|auth|room)(\s*[:=]\s*)[^\s"'&,;)]+/gi, '$1$2' + HIDDEN],
  [/\b(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{32,}\b/g, TOKEN], // chiavi esadecimali/alfanumeriche (ElevenLabs, Mistral)
  [/[A-Za-z0-9_-]{40,}/g, TOKEN]
];

/* sanitizzazione: si applica a ogni testo che entra nel registro e, di nuovo, all'intero report */
function redact(input, max) {
  /* prima gli URL (cadono query, frammenti e credenziali), poi le chiavi esatte del dispositivo */
  let text = String(input ?? '')
    .replace(/\b(?:https?|wss?|file|blob|data|chrome-extension|moz-extension):\/\/?[^\s"'<>`)]*/gi, shortUrl)
    .replace(/\b[A-Za-z]:[\\/][^\s"'<>`]*/g, '[percorso locale]')
    .replace(/(^|[\s(])\/(?:Users|home|private|var|tmp)\/[^\s"'<>`]*/g, '$1[percorso locale]');
  for (const secret of deviceSecrets()) if (text.includes(secret)) text = text.split(secret).join(KEY);
  for (const [pattern, replacement] of KEY_PATTERNS) text = text.replace(pattern, replacement);
  text = text
    .replace(/\bCRONACHE-[A-Z0-9]{4}\b/gi, '[stanza]')
    .replace(/[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]');
  const words = privateWords();
  if (words.length) {
    try {
      const re = new RegExp('(?<![\\p{L}\\p{N}])(?:' + words.map(escapeRe).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
      text = text.replace(re, HIDDEN);
    } catch (err) {
      /* browser senza lookbehind: sostituzione semplice, più larga ma sempre sicura */
      for (const word of words) text = text.split(word).join(HIDDEN);
    }
  }
  /* brani tra virgolette: i SyntaxError del JSON citano l'inizio del testo («"Il silenzi"... is not valid JSON»),
     quindi ogni testo tra virgolette doppie o caporali sparisce; tra apici restano solo i nomi brevi ('length') */
  text = text
    .replace(/«[^»\n]*»/g, '«…»')
    .replace(/“[^”\n]*”/g, '“…”')
    .replace(/"[^"\n]*"/g, '"…"')
    .replace(/'[^'\n]{24,}'/g, "'…'");
  if (max && text.length > max) text = text.slice(0, max - 1) + '…';
  return text;
}

/* ---------- registro in memoria ---------- */
const clock = () => safe(() => new Date().toTimeString().slice(0, 8), '');
function push(kind, rawText) {
  const text = redact(String(rawText || '').replace(/\s+/g, ' ').trim(), MAX_TEXT);
  if (!text) return;
  const last = entries[entries.length - 1];
  if (last && last.kind === kind && last.text === text) {
    last.n++;
    last.at = clock();
    return;
  }
  entries.push({ at: clock(), kind, text, n: 1 });
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
}

/* errori tecnici sintetici degli adapter: SOLO campi da elenco chiuso, nessun testo libero */
const OPS = { text: 'testo', models: 'elenco modelli', tts: 'voce', open: 'apertura stanza', send: 'invio' },
  SERVICES = { gemini: 'Gemini', openai: 'API compatibile OpenAI', locale: 'AI locale', elevenlabs: 'ElevenLabs', rete: 'rete' };
function note(kind, info = {}) {
  const parts = [];
  if (OPS[info.op]) parts.push(OPS[info.op]);
  if (SERVICES[info.service]) parts.push(SERVICES[info.service]);
  if (Number.isInteger(info.status) && info.status >= 100 && info.status <= 599) parts.push('HTTP ' + info.status);
  if (typeof info.type === 'string' && /^[a-z][a-z -]{1,30}$/i.test(info.type)) parts.push(info.type);
  if (parts.length) push(kind === 'rete' ? 'rete' : kind === 'voce' ? 'voce' : 'ia', parts.join(' · '));
}

/* errori non gestiti: messaggio breve e posizione (file relativo:riga:colonna) */
function where(file, line, col) {
  if (!file) return '';
  return ' (' + shortUrl(String(file)) + (line ? ':' + line + (col ? ':' + col : '') : '') + ')';
}
addEventListener('error', event => {
  if (!event || event.target !== window) return;
  push('js', String(event.message || 'errore') + where(event.filename, event.lineno, event.colno));
});
addEventListener('unhandledrejection', event => {
  const reason = event && event.reason;
  const text =
    reason && typeof reason === 'object'
      ? (reason.name ? reason.name + ': ' : '') + String(reason.message || '')
      : String(reason ?? '');
  push('promessa', text || 'promessa rifiutata');
});
Events.on('aiRetry', detail => {
  const service = safe(() => {
    const provider = Core.providers.find(item => item && item.name === (detail && detail.provider));
    return provider ? (provider.type === 'gemini' ? 'gemini' : provider.local ? 'locale' : 'openai') : '';
  }, '');
  note('ia', { op: 'text', service, type: 'nuovo tentativo silenzioso' });
});

/* frammenti della partita dentro un errore (es. un SyntaxError che cita un pezzo di narrazione): ogni voce che
   condivide anche solo SPAN caratteri consecutivi con un testo della partita o del roster sparisce per intero.
   Si fa solo al momento del report (indice delle finestre dei messaggi + una scansione dei testi). */
const SPAN = 24;
function gameTexts() {
  const out = [],
    seen = new Set();
  const walk = (value, depth) => {
    if (typeof value === 'string') {
      if (value.length >= SPAN) out.push(value);
      return;
    }
    if (!value || typeof value !== 'object' || depth > 12 || seen.has(value)) return;
    seen.add(value);
    for (const key of Object.keys(value)) walk(value[key], depth + 1);
  };
  walk(safe(() => Core.game, null), 0);
  walk(safe(() => Core.roster, null), 0);
  return out;
}
function scrubGameText(list) {
  const windows = new Map(),
    heads = new Set();
  list.forEach((entry, i) => {
    for (let at = 0; at + SPAN <= entry.text.length; at++) {
      const piece = entry.text.slice(at, at + SPAN);
      if (!windows.has(piece)) windows.set(piece, new Set());
      windows.get(piece).add(i);
      heads.add(piece.slice(0, 4));
    }
  });
  if (!windows.size) return list;
  const hit = new Set();
  for (const text of gameTexts()) {
    for (let at = 0; at + SPAN <= text.length; at++) {
      if (!heads.has(text.substr(at, 4))) continue;
      const found = windows.get(text.substr(at, SPAN));
      if (found) found.forEach(i => hit.add(i));
    }
    if (hit.size === list.length) break;
  }
  hit.forEach(i => (list[i].text = '[messaggio omesso: conteneva testo della partita]'));
  return list;
}

/* ---------- report ---------- */
const yesNo = value => (value ? 'sì' : 'no');
const mb = bytes => (bytes / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';
function browserLabel() {
  const ua = safe(() => navigator.userAgent, '') || '';
  const known = [
    [/Edg(?:A|iOS)?\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/FxiOS\/(\d+)/, 'Firefox'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/HeadlessChrome\/(\d+)/, 'Chrome headless'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]* .*Safari/, 'Safari']
  ];
  let name = 'browser sconosciuto';
  for (const [re, label] of known) {
    const match = re.exec(ua);
    if (match) {
      name = label + ' ' + match[1];
      break;
    }
  }
  const platform = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && safe(() => navigator.maxTouchPoints > 1, false))
      ? 'iOS / iPadOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /CrOS/.test(ua)
          ? 'ChromeOS'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'macOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'altro';
  const mobile = safe(() => navigator.userAgentData && navigator.userAgentData.mobile, undefined);
  return `${name} · ${platform}${mobile === undefined ? (/Mobi/.test(ua) ? ' · mobile' : '') : mobile ? ' · mobile' : ''}`;
}
async function serviceWorkerLine() {
  if (!safe(() => 'serviceWorker' in navigator, false)) return 'non supportato da questo browser';
  if (!safe(() => Core.Pwa.supported(), false))
    return location.protocol === 'file:' ? 'non usato (pagina aperta da file locale)' : 'non usato (origine non sicura)';
  const registration =
    safe(() => Core.Pwa.registration, null) ||
    (await safe(() => navigator.serviceWorker.getRegistration(), Promise.resolve(null)).catch(() => null));
  const state = !registration
    ? 'non registrato'
    : registration.active
      ? 'attivo'
      : registration.installing
        ? 'in installazione'
        : registration.waiting
          ? 'in attesa'
          : 'registrato';
  let caches = [];
  try {
    caches = (await window.caches.keys()).filter(key => /^grimorio-v[\w.+-]{1,40}$/.test(key));
  } catch (err) {}
  return (
    state +
    (safe(() => navigator.serviceWorker.controller, null) ? ', controlla la pagina' : ', non controlla la pagina') +
    (caches.length ? ' · cache ' + caches.map(key => key.replace(/^grimorio-/, '')).join(', ') : ' · nessuna cache') +
    (safe(() => Core.Pwa.updateWaiting, false) ? ' · aggiornamento in attesa' : '')
  );
}
async function storageLine() {
  const kind = safe(() => Core.storage.kind, '');
  const label = { idb: 'IndexedDB', ls: 'ripiego localStorage', mem: 'solo memoria (nessun salvataggio)' }[kind] || 'sconosciuto';
  const est = await safe(() => Core.storage.estimate(), Promise.resolve(null)).catch(() => null);
  const space = est
    ? ` · uso ${mb(est.usage)} su ${mb(est.quota)} · persistente: ${est.persisted === null ? 'non disponibile' : yesNo(est.persisted)}`
    : ' · stima dello spazio non disponibile';
  return label + space + (safe(() => Core.storageFailed, false) ? ' · ultimo salvataggio di preferenze rifiutato' : '');
}
function wakeLockLine() {
  const wake = safe(() => Core.WakeLock, null);
  if (!wake) return 'non caricato';
  return `${wake.supported() ? 'supportato' : 'non supportato'} · preferenza ${wake.enabled ? 'attiva' : 'spenta'} · attivo ora: ${yesNo(wake.active)}`;
}
/* provider: riusa Core.Backup.sanitizeCfg (elenco chiuso name/model/on/bg/url) e tiene solo nomi e modelli */
function providerLines() {
  const enabled = safe(() => Core.providers.filter(provider => provider && provider.on && (Core.cleanApiKey(provider.key) || provider.local)), []);
  const list = safe(() => JSON.parse(Core.Backup.sanitizeCfg(enabled) || '[]'), []);
  if (!list.length) return ['  nessuno (Narratore offline o Master umano)'];
  return list.map(item => {
    const models = String(item.model || '')
      .split(',')
      .map(model => model.trim())
      .filter(model => /^[\w.:/@+-]{1,80}$/.test(model))
      .slice(0, 6);
    return `  - ${String(item.name).slice(0, 40)}: ${models.join(', ') || 'nessun modello indicato'}`;
  });
}
function voiceLine() {
  const st = safe(() => C.Media.VoceBardo.st, null);
  if (!st) return 'non caricata';
  const engines = { auto: 'automatico', gemini: 'Gemini TTS', eleven: 'ElevenLabs', browser: 'browser' };
  return `${st.on ? 'accesa' : 'spenta'} · motore ${engines[st.engine] || 'automatico'}`;
}
async function report() {
  const role = safe(() => Core.lobby.role, 'solo');
  const errors = safe(() => scrubGameText(entries.map(entry => ({ ...entry }))), []);
  const lines = [
    'GRIMORIO — Segnala problema (report tecnico sanitizzato)',
    'Nessun invio automatico: copia o scarica questo testo e mandalo tu a chi ti aiuta.',
    '',
    'Versione app: v' + safe(() => Core.APP_VERSION, '?'),
    'Generato il: ' + safe(() => {
      const now = new Date(), pad = value => String(value).padStart(2, '0');
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())} (ora locale, come gli errori)`;
    }, '?'),
    'Service Worker: ' + (await serviceWorkerLine()),
    'Modalità: ' +
      (safe(() => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, false)
        ? 'app installata (standalone)'
        : 'browser') +
      ' · protocollo ' + safe(() => location.protocol.replace(':', ''), '?'),
    'Ruolo sessione: ' + (['solo', 'host', 'client', 'display'].includes(role) ? role : 'solo') +
      (role !== 'solo' ? ' · stato ' + (safe(() => Core.lobby.status, '') || '?').slice(0, 30) + ' · trasporto ' + (safe(() => C.Net.transportKind, '') || 'nessuno') : ''),
    'Adapter: IA ' + safe(() => C.AI.adapter.transportName, '?') + ' · rete ' + safe(() => C.Net.adapter.name, '?'),
    'Browser: ' + browserLabel(),
    'Viewport: ' +
      safe(() => `${innerWidth}×${innerHeight} · densità ${Math.round(devicePixelRatio * 100) / 100}x · touch ${yesNo(navigator.maxTouchPoints > 0)}`, '?'),
    'In linea (navigator.onLine): ' + yesNo(safe(() => navigator.onLine !== false, true)),
    'Archivio: ' + (await storageLine()),
    'Wake Lock: ' + wakeLockLine(),
    'Voce del Narratore: ' + voiceLine(),
    'Provider IA abilitati (solo nomi e modelli, mai chiavi né indirizzi):',
    ...providerLines(),
    '',
    `Ultimi errori tecnici (${errors.length}, al massimo ${MAX_ENTRIES}, già ripuliti):`,
    ...(errors.length
      ? errors.map(entry => `  - ${entry.at} · ${entry.kind} · ${entry.text}${entry.n > 1 ? ' ×' + entry.n : ''}`)
      : ['  nessuno'])
  ];
  /* ultima barriera: tutto il testo ripassa dalla sanitizzazione (chiavi aggiunte dopo l'errore comprese) */
  return redact(lines.join('\n'));
}

/* ----- esportazione nel namespace ----- */
Core.Diagnostics = Object.freeze({
  MAX_ENTRIES,
  redact,
  note,
  report,
  entries: () => entries.map(entry => ({ ...entry })),
  clear: () => {
    entries.length = 0;
  }
});
})(window.Cronache);
