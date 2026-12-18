/* =====================================================================================
   GRIMORIO — js/core/backup.js
   Backup & Ripristino completo in un file .json (Fase 11B), sopra Core.storage (js/core/storage-adapter.js).

   Formato (schemaVersion 1):
     { format: 'grimorio-backup', schemaVersion: 1, appVersion, exportedAt (ISO), counts: { camps, pgs },
       db: { camps: { id: partita }, pgs: { id: personaggio }, kv: { idx, cur, pgmig } },
       prefs: { chiave localStorage: valore stringa } }
   - db: copia esatta degli archivi IndexedDB «cronache» v1 (senza la prova di scrittura «_probe»).
   - prefs: solo le chiavi di PREF_KEYS, più cr_cfg e cr_voce ridotte ai campi NON segreti (elenco chiuso:
     CFG_FIELDS e VOICE_FIELDS). Le chiavi API (cr_cfg[].key, cr_voce.elKey) non entrano mai: per spostarle
     c'è l'esportazione cifrata delle Impostazioni. sessionStorage (cronache_lobby) non entra mai.
   - Ultima barriera: se una chiave API di questo dispositivo compare comunque nel testo del file, viene sostituita.

   Ripristino: validate() controlla TUTTO prima di scrivere qualsiasi cosa; restore() congela gli altri salvataggi,
   scrive i tre archivi in una sola transazione, rilegge e verifica, poi le preferenze. Le chiavi API già salvate sul
   dispositivo si conservano (mai sovrascritte, nemmeno con stringhe vuote). In caso di errore torna allo stato di
   prima (archivi e preferenze) e sblocca i salvataggi; se riesce, l'interfaccia ricarica la pagina.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core } = C;

const FORMAT = 'grimorio-backup',
  SCHEMA_VERSION = 1,
  SUPPORTED_SCHEMAS = [1],
  MAX_CHARS = 200e6,
  MAX_CAMPS = 100,
  MAX_PGS = 200,
  MAX_PREF_CHARS = 65536;
/* preferenze dell'interfaccia copiate così come sono (nessun segreto) */
const PREF_KEYS = Object.freeze([
  'cr_ui',
  'cr_audio',
  'cronache_tema',
  'cronache_vista',
  'cronache_tour',
  'cronache_aside_width',
  'grimorio_dadi3d',
  'grimorio_suono',
  'grimorio_scena',
  'grimorio_wakelock'
]);
/* campi ammessi (elenco chiuso): tutto il resto, chiavi API comprese, resta fuori */
const CFG_FIELDS = Object.freeze(['name', 'model', 'on', 'bg', 'url']),
  VOICE_FIELDS = Object.freeze(['on', 'preset', 'engine', 'vol', 'elVoice', 'rate']);
const REDACTED = '[chiave API rimossa]';

const isPlain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const parseJson = text => {
  try {
    return JSON.parse(text);
  } catch (err) {
    return undefined;
  }
};
const rawLocal = key => {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    return null;
  }
};
/* endpoint pubblico: http(s), senza credenziali (user:pass@) né parametri (?key=…) */
const safeUrl = value =>
  typeof value === 'string' && value.length <= 300 && /^https?:\/\/[^\s/?#@]+(?:\/[^\s?#@]*)?$/i.test(value);

function sanitizeCfg(raw) {
  const list = typeof raw === 'string' ? parseJson(raw) : raw;
  if (!Array.isArray(list)) return null;
  const out = list.filter(isPlain).slice(0, 30).map(item => {
    const entry = {};
    if (typeof item.name === 'string') entry.name = item.name.slice(0, 120);
    if (typeof item.model === 'string') entry.model = item.model.slice(0, 300);
    if (typeof item.on === 'boolean') entry.on = item.on;
    if (typeof item.bg === 'boolean') entry.bg = item.bg;
    if (safeUrl(item.url)) entry.url = item.url;
    return entry;
  }).filter(entry => entry.name);
  return JSON.stringify(out);
}
function sanitizeVoice(raw) {
  const prefs = typeof raw === 'string' ? parseJson(raw) : raw;
  if (!isPlain(prefs)) return null;
  const out = {};
  if (typeof prefs.on === 'boolean') out.on = prefs.on;
  for (const field of ['preset', 'engine']) if (typeof prefs[field] === 'string') out[field] = prefs[field].slice(0, 40);
  if (typeof prefs.elVoice === 'string') out.elVoice = prefs.elVoice.slice(0, 60);
  for (const field of ['vol', 'rate']) if (Number.isFinite(+prefs[field]) && prefs[field] !== '') out[field] = +prefs[field];
  return JSON.stringify(out);
}
/* chiavi API presenti su questo dispositivo (in memoria e salvate): servono solo per l'ultima barriera */
function localSecrets() {
  const found = new Set();
  const add = value => {
    if (typeof value === 'string' && value.trim().length >= 6) found.add(value.trim());
  };
  (Core.providers || []).forEach(provider => add(provider && provider.key));
  const cfg = parseJson(rawLocal('cr_cfg'));
  if (Array.isArray(cfg)) cfg.forEach(item => add(item && item.key));
  const voice = parseJson(rawLocal('cr_voce'));
  if (isPlain(voice)) add(voice.elKey);
  try {
    add(C.Media.VoceBardo.st.elKey);
  } catch (err) {}
  return [...found];
}
function redactSecrets(text) {
  for (const secret of localSecrets()) {
    const escaped = JSON.stringify(secret).slice(1, -1);
    if (text.includes(secret)) text = text.split(secret).join(REDACTED);
    if (escaped !== secret && text.includes(escaped)) text = text.split(escaped).join(REDACTED);
  }
  return text;
}

/* ---------- esportazione ---------- */
async function build() {
  const storage = Core.storage;
  if (storage.frozen) throw new Error('Un ripristino è in corso: attendi la fine.');
  try {
    Core.save();
    Core.saveRoster();
  } catch (err) {}
  await storage.idle();
  const db = { camps: {}, pgs: {}, kv: {} };
  for (const storeName of storage.STORES)
    for (const [key, value] of await storage.all(storeName)) {
      if (storeName === 'kv' && key === '_probe') continue;
      db[storeName][key] = value;
    }
  const prefs = {};
  for (const key of PREF_KEYS) {
    const value = storage.prefs.get(key);
    if (value !== null && value !== undefined) prefs[key] = String(value);
  }
  const cfg = sanitizeCfg(storage.prefs.get('cr_cfg'));
  if (cfg) prefs.cr_cfg = cfg;
  const voice = sanitizeVoice(storage.prefs.get('cr_voce'));
  if (voice) prefs.cr_voce = voice;
  const counts = { camps: Object.keys(db.camps).length, pgs: Object.keys(db.pgs).length };
  const backup = {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    appVersion: Core.APP_VERSION,
    exportedAt: new Date().toISOString(),
    counts,
    db,
    prefs
  };
  return { text: redactSecrets(JSON.stringify(backup)), counts };
}
/* nome del file con la data locale: grimorio-backup-AAAA-MM-GG */
const fileName = (date = new Date()) =>
  'grimorio-backup-' +
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(num => String(num).padStart(2, '0')).join('-');

/* ---------- validazione (nessuna scrittura) ---------- */
function validate(input) {
  const fail = error => ({ ok: false, error });
  let data = input;
  if (typeof input === 'string') {
    if (input.length > MAX_CHARS) return fail('Il file è troppo grande per essere un backup di GRIMORIO.');
    data = parseJson(input);
    if (data === undefined) return fail('Il file non è un JSON valido: forse è danneggiato o incompleto.');
  }
  if (!isPlain(data)) return fail('Il file non contiene un backup di GRIMORIO.');
  if (data.format !== FORMAT)
    return fail(
      data.type === 'cronache-backup'
        ? 'È un backup del vecchio formato: aprilo con «Importa file» nelle Impostazioni (aggiunge campagne e personaggi).'
        : 'Il file non è un backup completo di GRIMORIO.'
    );
  if (!SUPPORTED_SCHEMAS.includes(data.schemaVersion))
    return fail(`Versione del backup non supportata (${String(data.schemaVersion).slice(0, 12)}): aggiorna GRIMORIO e riprova.`);
  if (typeof data.exportedAt !== 'string' || !Number.isFinite(Date.parse(data.exportedAt)))
    return fail('Il backup non ha una data di esportazione valida.');
  const db = data.db;
  if (!isPlain(db) || !isPlain(db.camps) || !isPlain(db.pgs) || !isPlain(db.kv))
    return fail('Struttura del backup danneggiata: mancano campagne, personaggi o indice.');
  const camps = Object.entries(db.camps),
    pgs = Object.entries(db.pgs);
  if (camps.length > MAX_CAMPS || pgs.length > MAX_PGS) return fail('Il backup contiene troppe voci per essere valido.');
  for (const [id, stored] of camps) {
    const game = typeof stored === 'string' ? parseJson(stored) : stored;
    if (!Core.isValidId(id) || !isPlain(game) || !Array.isArray(game.log))
      return fail(`Campagna danneggiata nel backup (${String(id).slice(0, 24)}).`);
    try {
      Core.cleanCampaign(Core.clone(game));
    } catch (err) {
      return fail(`Campagna illeggibile nel backup (${id}).`);
    }
  }
  for (const [id, pg] of pgs) {
    if (!Core.isValidId(id) || !isPlain(pg)) return fail(`Personaggio danneggiato nel backup (${String(id).slice(0, 24)}).`);
    try {
      Core.cleanCharacter(Core.clone(pg));
    } catch (err) {
      return fail(`Personaggio illeggibile nel backup (${id}).`);
    }
  }
  const kv = {};
  for (const [key, value] of Object.entries(db.kv)) {
    if (key === '_probe') continue;
    if (!/^[A-Za-z][\w-]{0,31}$/.test(key)) return fail('Indice del backup danneggiato.');
    kv[key] = value;
  }
  if ('idx' in kv && (!Array.isArray(kv.idx) || Core.cleanIndex(kv.idx).length !== kv.idx.length))
    return fail("Indice delle campagne danneggiato nel backup.");
  if ('cur' in kv && kv.cur !== null && !Core.isValidId(kv.cur)) return fail('Campagna attiva non valida nel backup.');
  if ('pgmig' in kv && !['string', 'number', 'boolean'].includes(typeof kv.pgmig))
    return fail('Indice del backup danneggiato.');
  const prefs = {};
  if (data.prefs !== undefined) {
    if (!isPlain(data.prefs)) return fail('Preferenze del backup danneggiate.');
    for (const [key, value] of Object.entries(data.prefs)) {
      if (!PREF_KEYS.includes(key) && key !== 'cr_cfg' && key !== 'cr_voce') continue; /* chiavi sconosciute: ignorate */
      if (typeof value !== 'string' || value.length > MAX_PREF_CHARS) return fail(`Preferenza danneggiata nel backup (${key}).`);
      if (key === 'cr_cfg' && !Array.isArray(parseJson(value))) return fail('Preferenze dei provider danneggiate nel backup.');
      if (key === 'cr_voce' && !isPlain(parseJson(value))) return fail('Preferenze della voce danneggiate nel backup.');
      prefs[key] = value;
    }
  }
  return {
    ok: true,
    data: { db: { camps: Object.fromEntries(camps), pgs: Object.fromEntries(pgs), kv }, prefs },
    summary: {
      exportedAt: data.exportedAt,
      appVersion: typeof data.appVersion === 'string' ? data.appVersion.slice(0, 40) : '',
      camps: camps.length,
      pgs: pgs.length
    }
  };
}

/* ---------- ripristino ---------- */
/* operazioni che portano gli archivi da «current» ([[chiave, valore]] per archivio) a «target» ({ chiave: valore }) */
function opsToReach(current, target) {
  const ops = [];
  for (const storeName of Core.storage.STORES) {
    const want = target[storeName] || {};
    for (const [key] of current[storeName] || []) if (!(key in want)) ops.push({ s: storeName, k: key, del: true });
    for (const [key, value] of Object.entries(want)) ops.push({ s: storeName, k: key, v: value });
  }
  return ops;
}
async function readAll() {
  const out = {};
  for (const storeName of Core.storage.STORES)
    out[storeName] = (await Core.storage.all(storeName)).filter(([key]) => !(storeName === 'kv' && key === '_probe'));
  return out;
}
async function verifyDb(target) {
  const now = await readAll();
  for (const storeName of Core.storage.STORES) {
    const want = Object.keys(target[storeName] || {}).sort(),
      have = now[storeName].map(([key]) => String(key)).sort();
    if (want.join('|') !== have.join('|')) throw new Error('verifica non superata: ' + storeName);
  }
  for (const [key, value] of now.camps) {
    const want = target.camps[key],
      wantGame = typeof want === 'string' ? parseJson(want) : want,
      haveGame = typeof value === 'string' ? parseJson(value) : value;
    if (!haveGame || !Array.isArray(haveGame.log) || haveGame.log.length !== wantGame.log.length)
      throw new Error('verifica non superata: camps ' + key);
  }
}
/* cr_cfg: campi non segreti dal backup, chiave API sempre quella del dispositivo (se c'è) */
function mergeCfg(backupValue, localValue) {
  const fromBackup = parseJson(sanitizeCfg(backupValue)) || [],
    local = parseJson(localValue);
  const localList = Array.isArray(local) ? local.filter(isPlain) : [];
  const merged = fromBackup.map(entry => {
    const mine = localList.find(item => item.name === entry.name);
    return mine && typeof mine.key === 'string' && mine.key.trim() ? { ...entry, key: mine.key } : entry;
  });
  localList.forEach(item => {
    if (!merged.some(entry => entry.name === item.name)) merged.push(item);
  });
  return JSON.stringify(merged);
}
function mergeVoice(backupValue, localValue) {
  const fromBackup = parseJson(sanitizeVoice(backupValue)) || {},
    local = parseJson(localValue);
  if (isPlain(local) && typeof local.elKey === 'string' && local.elKey.trim()) fromBackup.elKey = local.elKey;
  return JSON.stringify(fromBackup);
}
const ALL_PREF_KEYS = [...PREF_KEYS, 'cr_cfg', 'cr_voce'];
function writeLocal(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch (err) {
    const error = new Error(
      err && err.name === 'QuotaExceededError' ? 'spazio del browser esaurito' : 'il browser blocca il salvataggio locale'
    );
    error.cause = err;
    throw error;
  }
}
function writePrefs(prefs) {
  for (const key of PREF_KEYS) writeLocal(key, key in prefs ? prefs[key] : null);
  if ('cr_cfg' in prefs) writeLocal('cr_cfg', mergeCfg(prefs.cr_cfg, rawLocal('cr_cfg')));
  if ('cr_voce' in prefs) writeLocal('cr_voce', mergeVoice(prefs.cr_voce, rawLocal('cr_voce')));
}
let restoring = false;
async function restore(data) {
  const storage = Core.storage;
  if (restoring || storage.frozen) throw new Error('un ripristino è già in corso');
  if (storage.kind === 'mem')
    throw new Error('questo browser non ha un archivio permanente: il ripristino andrebbe perso alla chiusura della pagina');
  restoring = true;
  /* ciò che è ancora in memoria va prima in archivio: in caso di errore si torna esattamente qui */
  try {
    Core.save();
    Core.saveRoster();
  } catch (err) {}
  await storage.idle();
  storage.freeze();
  const prefsBefore = {};
  let before = null;
  try {
    before = await readAll();
    ALL_PREF_KEYS.forEach(key => (prefsBefore[key] = rawLocal(key)));
    await storage.commit(opsToReach(before, data.db));
    await verifyDb(data.db);
    writePrefs(data.prefs || {});
    restoring = false;
    return true; /* resta congelato: la pagina deve ricaricarsi */
  } catch (err) {
    let rolledBack = !!before;
    if (before) {
      try {
        const target = {};
        for (const storeName of storage.STORES) target[storeName] = Object.fromEntries(before[storeName]);
        await storage.commit(opsToReach(await readAll(), target));
      } catch (rollbackErr) {
        rolledBack = false;
      }
      for (const key of ALL_PREF_KEYS) {
        try {
          writeLocal(key, prefsBefore[key]);
        } catch (prefErr) {
          rolledBack = false;
        }
      }
    }
    storage.unfreeze();
    restoring = false;
    /* gli eventuali salvataggi saltati durante il blocco si riscrivono adesso */
    try {
      Core.save();
      Core.saveRoster();
    } catch (saveErr) {}
    console.warn('GRIMORIO: ripristino non riuscito', err);
    const error = new Error((err && err.message) || 'errore sconosciuto');
    error.rolledBack = rolledBack;
    throw error;
  }
}

/* ----- esportazione nel namespace ----- */
Object.assign(Core, {
  Backup: Object.freeze({
    FORMAT,
    SCHEMA_VERSION,
    PREF_KEYS,
    CFG_FIELDS,
    VOICE_FIELDS,
    sanitizeCfg,
    sanitizeVoice,
    build,
    fileName,
    validate,
    restore
  })
});
})(window.Cronache);
