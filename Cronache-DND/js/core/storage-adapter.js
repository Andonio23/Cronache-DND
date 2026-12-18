/* =====================================================================================
   GRIMORIO — js/core/storage-adapter.js
   storageAdapter (Fase 11B): l'unica porta verso i dati salvati di questo dispositivo, esposta come Core.storage.
   Si carica dopo js/core/db.js (che resta il motore: IndexedDB «cronache» v1 → localStorage → memoria) e prima di
   js/core/state.js. Non cambia lo schema: database «cronache», versione 1, archivi «camps», «pgs», «kv».

   CONTRATTO (un futuro adapter cloud deve offrire le stesse funzioni con la stessa semantica):
   - archivio della partita, archivi 'camps' | 'pgs' | 'kv':
       open() → Promise<'idb'|'ls'|'mem'>      get(store, key) → Promise<valore|undefined>
       keys(store) → Promise<chiave[]>         all(store) → Promise<[chiave, valore][]>
       put(store, key, value) / del(store, key) scritture raggruppate e asincrone (vince l'ultima per chiave)
       commit(ops) → Promise                    scrittura immediata e atomica (una transazione) di
                                                [{ s: store, k: chiave, v: valore } | { s, k, del: true }]
       idle() → Promise                         attende che le scritture raggruppate siano confermate
       pending() → numero                        scritture in coda; kind → 'idb' | 'ls' | 'mem'
       freeze() / unfreeze() / frozen           da congelato put/del e prefs.set/del non scrivono nulla
                                                (ripristino di un backup: nessun salvataggio tardivo lo sovrascrive)
   - preferenze del dispositivo (localStorage, valori stringa):
       prefs.get(key) → stringa|null   prefs.set(key, value) → true|false   prefs.del(key)
       Se il browser rifiuta la scrittura (spazio esaurito, archivio bloccato) il valore resta in memoria per la
       sessione, Core.storageFailed diventa vero e compare un avviso in italiano (mai un errore silenzioso).
       Core.store (js/core/utils.js) passa da qui: ogni modulo che lo usa ne eredita la gestione degli errori.
   - spazio: estimate() → Promise<{ usage, quota, persisted } | null>, persist() → Promise<true|false|null>
       (null = il browser non offre l'API: si degrada in silenzio).
   sessionStorage (cronache_lobby) è della sola scheda: qui non passa e non entra mai nei backup.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core } = C;
const DB = Core.CronacheDB;

let frozen = false;

/* ---------- avvisi: in italiano, al più uno ogni 20 secondi per tipo di problema ---------- */
const lastNotice = {};
function notifyStorageProblem(err) {
  const name = (err && err.name) || '';
  const quota = name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || (err && err.code === 22);
  const kind = quota ? 'quota' : 'blocked';
  console.warn('GRIMORIO: preferenza non salvata', name || err);
  const now = Date.now();
  if (lastNotice[kind] && now - lastNotice[kind] < 20000) return;
  lastNotice[kind] = now;
  const msg = quota
    ? 'Spazio del browser esaurito: questa preferenza vale solo finché la pagina resta aperta. Esporta un backup completo (Menu ≡ → Impostazioni & Esporta) e libera spazio.'
    : 'Il browser blocca il salvataggio locale (navigazione privata o dati dei siti disattivati): le preferenze valgono solo finché la pagina resta aperta.';
  const show = () => {
    if (C.UI.Toast) C.UI.Toast.show(msg, { kind: 'err' });
  };
  if (C.UI.Toast) show();
  else C.Events.on('booted', show);
}

/* ---------- preferenze (localStorage) con ripiego in memoria ---------- */
const memory = Core.memoryStore;
const prefs = {
  get(key) {
    try {
      const value = localStorage.getItem(key);
      return value === null && key in memory ? memory[key] : value;
    } catch (err) {
      return memory[key] ?? null;
    }
  },
  set(key, value) {
    if (frozen) return false;
    value = String(value);
    try {
      localStorage.setItem(key, value);
      delete memory[key];
      return true;
    } catch (err) {
      memory[key] = value;
      Core.storageFailed = true;
      notifyStorageProblem(err);
      return false;
    }
  },
  del(key) {
    if (frozen) return;
    try {
      localStorage.removeItem(key);
    } catch (err) {}
    delete memory[key];
  }
};
/* Core.store è lo stesso oggetto che i moduli hanno già in mano: si aggiornano i suoi metodi, non lo si sostituisce */
Object.assign(Core.store, { get: prefs.get, set: prefs.set, del: prefs.del });

/* ---------- spazio occupato e persistenza (best effort) ---------- */
async function estimate() {
  try {
    if (!navigator.storage || typeof navigator.storage.estimate !== 'function') return null;
    const est = await navigator.storage.estimate();
    let persisted = null;
    try {
      if (typeof navigator.storage.persisted === 'function') persisted = await navigator.storage.persisted();
    } catch (err) {}
    return { usage: +est.usage || 0, quota: +est.quota || 0, persisted };
  } catch (err) {
    return null;
  }
}
async function persist() {
  try {
    if (!navigator.storage || typeof navigator.storage.persist !== 'function') return null;
    return !!(await navigator.storage.persist());
  } catch (err) {
    return null;
  }
}

const storage = {
  open: () => DB.open(),
  get: (storeName, key) => DB.get(storeName, key),
  keys: storeName => DB.keys(storeName),
  all: storeName => DB.all(storeName),
  put(storeName, key, value) {
    if (!frozen) DB.put(storeName, key, value);
  },
  del(storeName, key) {
    if (!frozen) DB.del(storeName, key);
  },
  commit: ops => DB.commit(ops),
  idle: () => DB.idle(),
  pending: () => DB.pending(),
  get kind() {
    return DB.kind;
  },
  freeze() {
    frozen = true;
  },
  unfreeze() {
    frozen = false;
  },
  get frozen() {
    return frozen;
  },
  STORES: Object.freeze(['camps', 'pgs', 'kv']),
  prefs,
  estimate,
  persist,
  notifyStorageProblem
};

/* ----- esportazione nel namespace ----- */
Object.assign(Core, { storage });
})(window.Cronache);
