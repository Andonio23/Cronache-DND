# Inventario tecnico pre-Fase 11 (Micro-step 11A)

Fotografia del codice al commit `2ec8c02` (Checkpoint 10D), ricavata leggendo i sorgenti **senza modificarli**.
I riferimenti sono `file:riga` relativi a `Cronache-DND/`. Nessun segreto (chiavi, note del Master, contenuto di PDF)
compare in questo documento: solo nomi di chiavi e di campi.

> Posizione: `docs/` sta nella radice del repository, fuori da `Cronache-DND/`, quindi `verifica.py` (che controlla
> solo `Cronache-DND/`) non lo vede e non segnala nulla.

---

## 1. Storage attuale

### IndexedDB — database `cronache`, versione 1 (`js/core/db.js:77`, oggetto `Core.CronacheDB`)

Scritture asincrone raggruppate (l'ultima per chiave vince) in un'unica transazione; ripiego automatico
IndexedDB → `localStorage` (chiavi `cr_db_<store>_<chiave>`, `db.js:39`) → memoria (`db.js:73-99`).

| Store | Chiave | Contenuto | Chi scrive |
|---|---|---|---|
| `camps` | id campagna | **intera partita** `game`: party, cronaca (`log`, max 2000 voci × 8000 car., `state.js:727`), mappa, `world`, `storyMemory`, `secretPlot`, `clocks`, `regiaPlan`, `scriptCampaign` (copione/libro), note e segreti del Master | `Core.saveData` (`state.js:972`), import (`ui/app.js:711`) |
| `pgs` | id personaggio | roster dei personaggi | `state.js:853` |
| `kv` | `idx` | indice delle campagne (metadati) | `state.js:973`, `ui/app.js:228/255/723` |
| `kv` | `cur` | id della campagna aperta | `state.js:974`, `ui/app.js:234/264` |
| `kv` | `pgmig` | marcatore di migrazione del roster | `state.js:907` |
| `kv` | `_probe` | prova di scrittura all'apertura (creata e cancellata) | `db.js:88-89` |

**Dove finiscono i PDF:** il file binario **non** viene salvato (`File.arrayBuffer()` letto in memoria,
`engine/pdf-importer.js:468`). Resta solo il **testo estratto**, a capitoli, dentro
`game.scriptCampaign.module.scenes[].text` → quindi nella campagna in `camps`. Tetto: `BOOK_TEXT_MAX` = 1.500.000 caratteri
(`data/campaigns.js:41`), `CHAPTERS_MAX` = 150.

**Rischio saturazione:** basso con IndexedDB (quota del browser, centinaia di MB). Una campagna con libro può pesare
~1,5–3 MB (testo UTF-16 + cronaca piena). **Alto** nel ripiego `localStorage` (~5 MB per origine: bastano 1–2 campagne con
PDF; l'interfaccia lo segnala, `ui/app.js:546`). Con `file://` alcuni browser (Safari, Firefox in certe configurazioni)
non danno IndexedDB persistente: è il caso più fragile.

### localStorage (preferenze del dispositivo)

Helper `Core.store` (`js/core/utils.js:25-46`): `try` su `localStorage`, ripiego in memoria e flag `storageFailed`.

| Chiave | Contenuto | Peso | File |
|---|---|---|---|
| `cr_cfg` | elenco provider IA: nome, **chiave API in chiaro**, modello, `on`/`bg`, URL dell'AI locale | < 2 KB | `core/state.js:946,980` |
| `cr_voce` | preferenze voce (motore, preset, volume, velocità) **e chiave ElevenLabs `elKey` in chiaro** | < 1 KB | `media/voice.js:22,41,53` |
| `cr_ui` | aspetto: dimensioni testo, densità, avvisi, dadi | < 200 B | `core/state.js:997`, `ui/app.js:812,1197,1228,1232` |
| `cr_audio` | musica/atmosfera (vecchio motore audio) | < 200 B | `media/audio.js:20` |
| `cronache_tema` | tema, colori su misura, trama | < 500 B | `ui/theme-customizer.js:16` |
| `cronache_vista` | Vista Storia / Tavolo Completo | < 50 B | `ui/app.js:1606` |
| `cronache_tour` | tour guidato già visto | < 50 B | `ui/tour.js:14` |
| `cronache_aside_width` | larghezza della barra laterale | < 50 B | `ui/aside-resize.js:17` |
| `grimorio_dadi3d` | interruttore dadi 3D | < 50 B | `ui/dice-3d.js:21` |
| `grimorio_suono` | Sound Engine (paesaggio, volume) | < 200 B | `engine/sound-engine.js:20` |
| `grimorio_scena` | palco della scena compresso/espanso | < 50 B | `ui/scene-stage.js:21` |
| `cr_t` | prova di scrittura (creata e cancellata subito) | 0 | `core/db.js:94-95` |
| `cr_db_*` | solo nel ripiego senza IndexedDB: copia di `camps`/`pgs`/`kv` | fino a ~5 MB | `core/db.js:39` |
| `cr_c_*`, `cr_idx`, `cr_cur`, `cr_pgs`, `cr_pgmig`, `cr_state` | **formato vecchio**: letti una volta, migrati in IndexedDB e cancellati | — | `core/db.js:224-260` |

Le chiavi API **sono in chiaro** in `localStorage` (`cr_cfg`, `cr_voce`). La cifratura PBKDF2 (600.000 iterazioni) +
AES-GCM esiste solo per il **file di esportazione delle chiavi** (`sealKeys`/`openKeys`, `core/db.js:315,343`).

### sessionStorage

| Chiave | Contenuto | File |
|---|---|---|
| `cronache_lobby` | `{ role, code, name, id, camp }` della stanza, per rientrare dopo un refresh | `net/lobby.js:16,49,59,67` |

### File scaricati dall'utente (non storage del browser)
Backup ed esportazioni JSON (`type: 'cronache-pg', v: 2`, backup `v: 2`, `ui/app.js:881,1212`) e file chiavi cifrato (`v: 1`, `core/db.js:333`).

---

## 2. Chiamate IA / rete esterna (base per un futuro `aiAdapter`)

Solo **tre file** chiamano `fetch()`; nessuno legge file locali (lo verifica `strumenti-audit/portability.js`).

| File | Funzione | Destinazione | Uso |
|---|---|---|---|
| `js/ai/client.js:178` | `callModelOnce` | `https://generativelanguage.googleapis.com/v1beta/models/{m}:streamGenerateContent?alt=sse&key=…` | testo Gemini (SSE) |
| `js/ai/client.js:201` | `callModelOnce` | `{provider.url}/chat/completions` — Groq, OpenRouter, Mistral, LM Studio `http://localhost:1234/v1`, Ollama `http://localhost:11434/v1` (`data/providers.js`) | testo formato OpenAI (SSE, `response_format` per il JSON) |
| `js/ai/client.js:438` | `listModels` | `…/models` dei provider | elenco modelli nelle Impostazioni |
| `js/media/voice.js:416` | `fetchT` (con timeout) | `https://api.elevenlabs.io/v1/text-to-speech/{voce}` (`voice.js:599`) | TTS ElevenLabs |
| `js/media/voice.js:416` | `fetchT` | `https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key=…` (`voice.js:522`) | TTS Gemini (audio) |

- **Retry / errori:** `AI.askAI` (`client.js:323`) è l'unico ingresso per il testo: rotazione dei provider, auto-retry
  silenzioso una volta (`isTransient` `client.js:301`, `retryCount` `:300`, evento `aiRetry`), `friendlyError`, blocco
  totale in «0 IA» (`AI.bookOnly`). Timeout 45 s / 40 s tra i chunk (`client.js:174,215`).
- **Chi chiama `askAI`:** `ai/assistants.js` (2), `ai/director.js`, `ai/intents.js`, `ai/memory.js`, `ui/app.js`,
  `ui/master-panel.js` (2), `ui/onboarding.js`, `ui/render-chat.js` (2), `ui/scene-stage.js` («✦ Illustra»).
- **Immagini:** nessuna API di generazione immagini. «✦ Illustra» chiede all'IA di testo una composizione JSON e la
  disegna in Canvas.
- **Fuori dal pattern:** la voce (`voice.js`) **non** passa da `askAI`: ha un proprio `fetchT`. Un `aiAdapter` dovrebbe
  coprire `callModelOnce` + `listModels` (testo) e `fetchT` (TTS), lasciando `askAI` come facciata.
- **Altre risorse esterne:** Google Fonts (`index.html:17`, `<link>` a `fonts.googleapis.com`, CSP `style-src`/`font-src`):
  unica dipendenza da CDN rimasta; offline la pagina ripiega sui font di sistema. Il signaling PeerJS (§3).

---

## 3. Multiplayer / WebRTC (base per un futuro `netAdapter`)

| File | Ruolo |
|---|---|
| `vendor/peerjs.min.js` (+ `peerjs.LICENSE`) | libreria, definisce `window.Peer`; caricata da `index.html:349` |
| `js/net/transport.js` | **unico** uso di `Peer`: `new Peer('cronache-dnd-' + codice)` per l'Host (`:73`), id casuale per gli ospiti (`:114`); trasporti `broadcast` (BroadcastChannel tra schede), `peerjs`, `auto` (combina i due, `:145-224`); limiti `MAX_FROM_GUEST` 400 KB, `MAX_FROM_HOST` 6 MB |
| `js/net/lobby.js` | stanza (`Core.lobby`), codici `CRONACHE-XXXX`, link `?room=`, heartbeat, `sendTo`/`sendToHost` (`:435`), `Net.setTransport` (`:81`), sessione in `sessionStorage` |
| `js/net/sync.js` | costruzione campo per campo di ciò che parte (`STATE`, `DICE`, `REJECT`) e validazione delle richieste dei dispositivi |

### Cosa parte verso `client` e `display` (`sync.js`, `snapshot` `:181` + `publicEntry` `:151` + `diceMessage` `:542`)
- `meta`: `id`, `regia`, `mode`, `you`, `busy`, `wait`, `place`, `time`;
- `pl`: scheda completa solo del proprio PG; per gli altri solo `SUMMARY_FIELDS` (`:25`);
- `map`: `publicMap` (token nascosti dalla nebbia esclusi, **PF dei mostri `null`**, solo etichetta di salute);
- `tracker`: `publicTracker`; `pend`: solo le proprie carte, con `ca: null`;
- `log`: ultimi 300 (`LOG_WINDOW`), narrazione ripulita da `publicNarration` (tag del Master `MASTER_TAGS` tolti, CA
  tolta dagli `[ATTACCO]`, voci `aside` svuotate);
- `DICE`: solo tiri dei personaggi, **senza la CA** dei bersagli.

### Chiavi di stato **escluse** dall'invio (campi di `newSession()`, `core/state.js:647`, mai copiati in `snapshot`)
`secretPlot`, `clocks`, `regiaPlan`, `scriptCampaign` (copione, `dmNotes`, libro/PDF, pagine, nome file),
`storyMemory`, `ltm`, `notes`, `secret`, `master` (note, bozza, tiri nascosti, Suggeritore, Gobbo, `master.auto`, `master.init`, PIN; esce solo il booleano derivato `meta.wait`), `cfg` (incluso
`fedelta`, `tono`, `lung`, `rapida`), `combat` (interno; ne esce solo la vista `tracker`), `world` (tranne `place`/`time`;
`foes` è ricostruito sul dispositivo da `publicFoes`), `snap`, `chain`, `lastDmg`, `sum`, `wsync`, `arcFail`, `act`,
`cur`, `pend` altrui, PF numerici dei mostri, elementi/token sotto la nebbia. Le chiavi API e le preferenze di
`localStorage` non sono mai nel `game`.
In ricezione `applyState` (`sync.js:458`) **cancella** anche `secretPlot`, `clocks`, `regiaPlan`, `scriptCampaign`,
così sui dispositivi non esistono nemmeno vuoti.

### Punto migliore per un `netAdapter`
`js/net/transport.js`: l'interfaccia `open({code, id, isHost, onMessage, onDown, onStatus}) → {kind, send, close}` è già
un adapter, e `Net.setTransport` (`lobby.js:81`) è già il punto d'iniezione usato dai test. Il `netAdapter` della Fase 11
va esposto lì (registro dei trasporti) senza toccare `sync.js`, che resta il **solo** filtro di ciò che viaggia.

---

## 4. CSP e compatibilità path

Meta CSP di `Cronache-DND/index.html:5`, valore esatto:

```
default-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self' https://generativelanguage.googleapis.com https://api.elevenlabs.io https://api.groq.com https://openrouter.ai https://api.mistral.ai wss://0.peerjs.com https://0.peerjs.com http://localhost:* http://127.0.0.1:*; manifest-src data:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'
```

| Direttiva | Valore | Nota per la Fase 11 |
|---|---|---|
| `default-src` | `'none'` | tutto ciò che non è elencato è vietato |
| `script-src` | `'self' file:` | niente inline, niente `eval`, niente CDN |
| `worker-src` | **assente** → ripiega su `script-src` (`'self' file:`) | un Service Worker da `https` è già ammesso da `'self'`; dichiararlo esplicito sarà più chiaro |
| `manifest-src` | `data:` | il manifest è un `data:` URL generato in JS (`ui/app.js:1705`); un `manifest.webmanifest` su file richiederà `'self'` |
| `connect-src` | `'self'` + Gemini, ElevenLabs, Groq, OpenRouter, Mistral, PeerJS (`wss`/`https` `0.peerjs.com`), `localhost:*`, `127.0.0.1:*` | un nuovo provider va aggiunto qui |
| `img-src` | `'self' data: blob:` | |
| `media-src` | `'self' blob: data:` | audio TTS da `blob:` |
| `style-src` / `font-src` | includono `fonts.googleapis.com` / `fonts.gstatic.com` | unica eccezione «CDN»: da valutare (font in `vendor/` o solo di sistema) |

**Percorsi assoluti:** **nessuno** in `src`, `href`, `url()` o template JS (ricerca su `index.html`, `css/`, `js/`,
`data/`; lo controlla anche `strumenti-audit/portability.js`). Tutti i riferimenti sono relativi (`css/…`, `js/…`,
`data/…`, `vendor/…`, `'vendor/pdf.min.js'` in `engine/pdf-importer.js:25`). Gli unici usi di `location` sono dinamici e
neutri rispetto alla base: link della stanza (`net/lobby.js:44`, `location.href` senza query), `id`/`start_url`/`scope`
del manifest (`ui/app.js:1682`, da `origin + pathname`), `HTTP-Referer` di OpenRouter (`ai/client.js:151`).
L'`index.html` della radice reindirizza a `./Cronache-DND/` con un percorso relativo. **Esito:** pubblicare
`Cronache-DND/` alla radice `/` (es. Cloudflare Pages) oppure in `/Cronache-DND/` non rompe alcun percorso.

---

## 5. Stato PWA / Beta

| Elemento | Stato |
|---|---|
| Manifest | **presente ma solo in memoria**: `data:application/manifest+json` creato da `ui/app.js:1649-1707`, solo su `http(s)` (non su `file://`); nessun file `manifest.webmanifest` |
| Service Worker | **assente** (nessun `navigator.serviceWorker`): niente offline da `https`, niente cache |
| Icone app | **generate a runtime** da un SVG in linea (`ICON`, `ui/app.js:1650`): favicon SVG, PNG 192/512 (anche `maskable`) e `apple-touch-icon` 180 da `<canvas>`; nessun file icona su disco |
| Meta app installabile | `theme-color`, `mobile-web-app-capable`, `apple-mobile-web-app-*`, `application-name` (`index.html:7-13`) |
| Wake Lock | **assente** (nessun `navigator.wakeLock`) |
| `robots` / `noindex` | **assenti** (c'è solo `referrer: no-referrer` e `description`) |
| Costante di versione app | **assente**: esistono solo versioni dei formati (`v: 2` backup/PG, `v: 1` file chiavi, IndexedDB v1). `Core.APP_BRAND` (`core/brand.js:17`) ha nome e motto, non la versione |

Nota documentale: `CLAUDE.md` §14 cita `Core.BRAND`, ma il codice espone `Core.APP_BRAND` (e `Core.applyBrand`).

---

## 6. Stato test (`strumenti-audit/`)

| Script | Cosa fa |
|---|---|
| `smoke_check.py` | **nuovo (11A)**: `verifica.py` + una sessione headless (Home, brand, portali, Avventura Rapida, azione, d20, Menu ≡, 390×844 senza sbordi) + repository pulito. **Durata reale: 4,9–6,7 s** (due esecuzioni su Windows 11; la sessione browser ne occupa 3–4) |
| `audit_progetto.py` | verifica completa: `verifica.py`, namespace (`ns_check.js`, `binding_check.js`, ESLint), DOM/CSS (`dom_check.py`, `cascade_check.py`), portabilità (`portability.js`), tutte le suite runtime |
| `audit_cronache.py` | confronto 1:1 con il file unico originale (storico) |
| `runtime_test.py`, `runtime_play.py` | avvio via `file://` e partita simulata |
| `runtime_mappa.py`, `runtime_aside.py`, `runtime_regia.py` | Mappa Tattica, barra laterale, Regista Narrativo (corpus) |
| `runtime_fase1.py` … `runtime_fase10.py` | una suite per fase (filtri `FASEn_ONLY`); `fase3` è la suite a tre dispositivi riusata da 7, 8, 9 e 10 |
| `ns_check.js`, `binding_check.js`, `jsdecl.js`, `compare_js.js`, `compare_css.js`, `portability.js`, `dom_check.py`, `cascade_check.py` | controlli statici |
