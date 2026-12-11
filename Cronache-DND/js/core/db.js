/* =====================================================================================
   CRONACHE — js/core/db.js
   Archivio locale e cifratura
   CronacheDB (IndexedDB → localStorage → memoria), migrazione da localStorage, e cifratura
   delle chiavi API (PBKDF2 + AES-GCM, sealKeys/openKeys).
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Media, UI } = C;
const { isValidId, newId } = Core;


/* ================= archivio locale: IndexedDB (CronacheDB) ================= */
/* Campagne e personaggi stanno in IndexedDB (nessun limite pratico di 5 MB). localStorage resta solo per l'aspetto e le impostazioni dei provider.
   Le scritture sono asincrone, raggruppate (vince l'ultima per chiave) e confermate in un'unica transazione. Se IndexedDB non c'è, si ripiega su localStorage e poi sulla memoria. */
const CronacheDB = (() => {
  const STORES = ['camps', 'pgs', 'kv'],
    pendingOps = new Map(),
    waiters = [],
    memFallback = { camps: new Map(), pgs: new Map(), kv: new Map() };
  let database = null,
    kind = 'mem',
    draining = false,
    onFail = () => {};
  const reqPromise = request =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const txPromise = transaction =>
    new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('transazione annullata'));
    });
  const lsKey = (storeName, key) => 'cr_db_' + storeName + '_' + key;
  async function commit(ops) {
    if (!ops.length) return;
    if (kind === 'idb') {
      const controller = database.transaction([...new Set(ops.map(operation => operation.s))], 'readwrite'),
        done = txPromise(controller);
      try {
        for (const operation of ops) {
          const objectStore = controller.objectStore(operation.s);
          if (operation.del) objectStore.delete(operation.k);
          else {
            try {
              objectStore.put(operation.v, operation.k);
            } catch (err) {
              objectStore.put(JSON.parse(JSON.stringify(operation.v)), operation.k);
            }
          }
        }
      } catch (err) {
        try {
          controller.abort();
        } catch (abortErr) {}
      }
      await done;
    } else if (kind === 'ls') {
      for (const operation of ops) {
        if (operation.del) localStorage.removeItem(lsKey(operation.s, operation.k));
        else localStorage.setItem(lsKey(operation.s, operation.k), JSON.stringify(operation.v));
      }
    } else
      for (const operation of ops) {
        if (operation.del) memFallback[operation.s].delete(operation.k);
        else memFallback[operation.s].set(operation.k, JSON.parse(JSON.stringify(operation.v)));
      }
  }
  async function open() {
    try {
      if (!window.indexedDB) throw new Error('IndexedDB assente');
      database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('cronache', 1);
        request.onupgradeneeded = () => {
          for (const storeName of STORES)
            if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('bloccato'));
      });
      database.onversionchange = () => database.close();
      kind = 'idb';
      await commit([{ s: 'kv', k: '_probe', v: 1 }]);
      await commit([{ s: 'kv', k: '_probe', del: true }]);
    } catch (err) {
      database = null;
      kind = 'mem';
      try {
        localStorage.setItem('cr_t', '1');
        localStorage.removeItem('cr_t');
        kind = 'ls';
      } catch (elem) {}
    }
    return kind;
  }
  async function get(storeName, key) {
    if (kind === 'idb') return await reqPromise(database.transaction(storeName).objectStore(storeName).get(key));
    if (kind === 'ls') {
      try {
        const value = localStorage.getItem(lsKey(storeName, key));
        return value == null ? undefined : JSON.parse(value);
      } catch (err) {
        return undefined;
      }
    }
    return memFallback[storeName].get(key);
  }
  async function keys(storeName) {
    if (kind === 'idb') return await reqPromise(database.transaction(storeName).objectStore(storeName).getAllKeys());
    if (kind === 'ls') {
      const prefix = lsKey(storeName, ''),
        list = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(prefix)) list.push(key.slice(prefix.length));
      }
      return list;
    }
    return [...memFallback[storeName].keys()];
  }
  async function all(storeName) {
    if (kind === 'idb') {
      const objectStore = database.transaction(storeName).objectStore(storeName),
        [keyList, valueList] = await Promise.all([
          reqPromise(objectStore.getAllKeys()),
          reqPromise(objectStore.getAll())
        ]);
      return keyList.map((key, i) => [key, valueList[i]]);
    }
    const out = [];
    for (const key of await keys(storeName)) {
      const value = await get(storeName, key);
      if (value !== undefined) out.push([key, value]);
    }
    return out;
  }
  const scheduleDrain = () => {
    if (!draining) {
      draining = true;
      Promise.resolve().then(drain);
    }
  };
  async function drain() {
    try {
      while (pendingOps.size) {
        const ops = [...pendingOps.values()];
        pendingOps.clear();
        try {
          await commit(ops);
        } catch (err) {
          onFail(err);
        }
      }
    } finally {
      draining = false;
      waiters.splice(0).forEach(wake => wake());
    }
  }
  return {
    open,
    get,
    keys,
    all,
    commit,
    put(storeName, key, value) {
      pendingOps.set(storeName + '|' + key, { s: storeName, k: key, v: value });
      scheduleDrain();
    },
    del(storeName, key) {
      pendingOps.set(storeName + '|' + key, { s: storeName, k: key, del: true });
      scheduleDrain();
    },
    idle: () => (draining || pendingOps.size ? new Promise(wake => waiters.push(wake)) : Promise.resolve()),
    pending: () => pendingOps.size + (draining ? 1 : 0),
    get kind() {
      return kind;
    },
    set onFail(callback) {
      onFail = callback;
    }
  };
})();
CronacheDB.onFail = event => {
  UI.showError(
    'Salvataggio non riuscito (' +
      ((event && event.name) || 'errore') +
      '): esporta subito un backup dalle Impostazioni.'
  );
};
/* migrazione automatica: sposta in IndexedDB campagne, personaggi e indice rimasti in localStorage; i dati vecchi si cancellano solo dopo averli riletti dal database */
async function migrateLegacy() {
  if (CronacheDB.kind === 'mem') return;
  const list = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const lsKey = localStorage.key(i);
      if (lsKey && /^cr_(c_.+|idx|cur|pgs|pgmig|state)$/.test(lsKey)) list.push(lsKey);
    }
  } catch (err) {
    return;
  }
  if (!list.length) return;
  const readJson = lsKey => {
    try {
      return JSON.parse(localStorage.getItem(lsKey));
    } catch (err) {
      return undefined;
    }
  };
  const database = CronacheDB,
    ops = [],
    done = [],
    chk = [],
    idx = new Map(Core.cleanIndex(await database.get('kv', 'idx')).map(meta => [meta.id, meta]));
  const haveC = new Set(await database.keys('camps')),
    havePg = new Set(await database.keys('pgs'));
  let cur = await database.get('kv', 'cur');
  for (const lsKey of list) {
    if (lsKey.startsWith('cr_c_')) {
      const id = lsKey.slice(5),
        value = readJson(lsKey);
      if (!isValidId(id) || !value || typeof value !== 'object' || !Array.isArray(value.log)) continue;
      if (!haveC.has(id)) {
        ops.push({ s: 'camps', k: id, v: value });
        chk.push(['camps', id, value.log.length]);
      }
      done.push(lsKey);
    } else if (lsKey === 'cr_idx') {
      const list2 = readJson(lsKey);
      if (!Array.isArray(list2)) continue;
      Core.cleanIndex(list2).forEach(meta => {
        if (!idx.has(meta.id)) idx.set(meta.id, meta);
      });
      done.push(lsKey);
    } else if (lsKey === 'cr_cur') {
      const value = localStorage.getItem(lsKey);
      if (!cur && isValidId(value)) cur = value;
      done.push(lsKey);
    } else if (lsKey === 'cr_pgs') {
      const list2 = readJson(lsKey);
      if (!Array.isArray(list2)) continue;
      list2.slice(0, 50).forEach((item, expected) => {
        if (!item || typeof item !== 'object') return;
        const id = isValidId(item.id) ? item.id : newId();
        if (!havePg.has(id)) {
          ops.push({ s: 'pgs', k: id, v: { ...item, id, _o: expected } });
          chk.push(['pgs', id, 0]);
        }
      });
      done.push(lsKey);
    } else if (lsKey === 'cr_pgmig') {
      ops.push({ s: 'kv', k: 'pgmig', v: '1' });
      done.push(lsKey);
    } else if (lsKey === 'cr_state') {
      if (!idx.size && !haveC.size) {
        const value = readJson(lsKey);
        if (value && Array.isArray(value.log)) {
          const id = newId();
          ops.push({ s: 'camps', k: id, v: value });
          chk.push(['camps', id, value.log.length]);
          idx.set(id, { id, t: 'Campagna', s: '', n: value.log.length, ts: Date.now() });
          cur = id;
        }
      }
      done.push(lsKey);
    }
  }
  ops.push({ s: 'kv', k: 'idx', v: [...idx.values()] });
  if (cur) ops.push({ s: 'kv', k: 'cur', v: cur });
  await database.commit(ops);
  for (const [storeName, id, expected] of chk) {
    const value = await database.get(storeName, id);
    if (!value || (storeName === 'camps' && (!Array.isArray(value.log) || value.log.length !== expected)))
      throw new Error('verifica migrazione fallita: ' + storeName + ' ' + id);
  }
  done.forEach(lsKey => {
    try {
      localStorage.removeItem(lsKey);
    } catch (err) {}
  });
}

/* ================= chiavi API cifrate (PBKDF2 + AES-GCM) ================= */
const b64encode = bytes => {
  bytes = new Uint8Array(bytes);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const b64decode = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));
const KEYS_AAD = new TextEncoder().encode('cronache-keys-v1');
/* la chiave ElevenLabs (archiviata in cr_voce) viaggia nello stesso file cifrato con un nome riservato */
const VOICE_KEY = 'ElevenLabs (voce)';
async function deriveKey(pass, salt, iterations) {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pass.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
async function sealKeys(pass) {
  if (!(window.crypto && crypto.subtle))
    throw new Error('Questo browser non offre la cifratura: serve una pagina https o localhost.');
  const list = Core.providers.filter(provider => provider.key).map(provider => ({ name: provider.name, key: provider.key })),
    voce = String(Media.VoceBardo.st.elKey || '').trim();
  if (voce) list.push({ name: VOICE_KEY, key: voce });
  if (!list.length) throw new Error("Non c'è nessuna chiave da esportare.");
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12)),
    iterations = 600000,
    cryptoKey = await deriveKey(pass, salt, iterations);
  const cipherText = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: KEYS_AAD },
    cryptoKey,
    new TextEncoder().encode(JSON.stringify({ keys: list }))
  );
  return {
    type: 'cronache-keys',
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: iterations,
    cipher: 'AES-256-GCM',
    salt: b64encode(salt),
    iv: b64encode(iv),
    data: b64encode(cipherText),
    n: list.length
  };
}
async function openKeys(j, pass) {
  if (!(window.crypto && crypto.subtle))
    throw new Error('Questo browser non offre la cifratura: serve una pagina https o localhost.');
  if (
    !j ||
    j.type !== 'cronache-keys' ||
    j.v !== 1 ||
    typeof j.salt !== 'string' ||
    typeof j.iv !== 'string' ||
    typeof j.data !== 'string'
  )
    throw new Error("Il file non è un'esportazione di chiavi di Cronache.");
  const value = Math.round(+j.iter),
    salt = b64decode(j.salt),
    iv = b64decode(j.iv);
  if (!(value >= 100000 && value <= 2000000) || salt.length !== 16 || iv.length !== 12)
    throw new Error('File delle chiavi non valido.');
  let txt;
  try {
    txt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: KEYS_AAD },
      await deriveKey(pass, salt, value),
      b64decode(j.data)
    );
  } catch (err) {
    throw new Error('Passphrase errata o file danneggiato.');
  }
  const data = JSON.parse(new TextDecoder().decode(txt));
  return (Array.isArray(data.keys) ? data.keys : [])
    .filter(
      entry =>
        entry &&
        typeof entry.name === 'string' &&
        typeof entry.key === 'string' &&
        (entry.name === VOICE_KEY || Core.providers.some(provider => provider.name === entry.name && !provider.local))
    )
    .map(entry => ({ name: entry.name, key: entry.key.trim().slice(0, 300) }))
    .filter(entry => entry.key);
}

/* ----- esportazione nel namespace ----- */
Object.assign(Core, {
  CronacheDB,
  migrateLegacy,
  b64encode,
  b64decode,
  KEYS_AAD,
  VOICE_KEY,
  deriveKey,
  sealKeys,
  openKeys
});
})(window.Cronache);
