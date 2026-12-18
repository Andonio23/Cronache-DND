# Audit di pulizia — Micro-step 11C («dieta del codice», zero funzionalità rimosse)

Base: commit `15ba04c` (Fase 11B). Ambito: `Cronache-DND/` (HTML, CSS, JS, `data/`, `vendor/`) e `strumenti-audit/`.
Regola seguita: si toglie solo ciò che una ricerca sull'intero repository (codice, template JS, `classList`, `dataset`,
test Playwright, `CLAUDE.md`) prova inutilizzato; ogni caso dubbio è nella lista *Rimandato per prudenza*.
Nessun segreto in questo documento: solo nomi di file, simboli, id e classi.

> I conteggi di byte sono su testo normalizzato a fine riga LF (come lo conserva git), per non confondere il risparmio
> con la differenza CRLF/LF della copia di lavoro su Windows.

---

## Metodo

| Verifica | Strumento |
|---|---|
| Variabili e funzioni locali mai usate | ESLint `no-unused-vars` (stessa configurazione di `strumenti-audit/eslint.config.js`, che la tiene ad *avviso*) |
| Proprietà pubblicate su `window.Cronache` mai lette | analisi AST (acorn) di `Object.assign(Layer, {…})` e `Layer.x = …`, poi ricerca della parola in tutti i JS, in `index.html` e nei test |
| Helper duplicati tra moduli | `strumenti-audit/jsdecl.js`: corpi delle funzioni di primo livello confrontati a spazi normalizzati |
| CSS ridondante | css-tree: blocchi identici, dichiarazioni sempre sovrascritte (stessa proprietà, **stesso selettore** per ogni voce della lista, **stesso contesto** `@media`/`@container`/`@supports`, importanza uguale o maggiore, più avanti nella cascata), proprietà ripetute nella stessa regola, selettori con id/classi senza riscontro |
| Listener duplicati | AST: ogni `addEventListener` dentro una funzione, controllato a mano (rimozione o registrazione unica) |
| **Aspetto invariato** | fotografia degli stili calcolati (`getComputedStyle`, tutte le proprietà, anche `::before`/`::after`) di **ogni** elemento in **23 stati × 2 viewport** (1440×900 e 390×844 touch): Home e i 4 portali, partita, Vista Storia/Completa, Menu ≡, ogni scheda della barra laterale, 🎲 Tiro rapido, scontro e barra `.cbx`, Impostazioni, Codex, `data-remote="display"` e `"client"`, temi `parchment_day` e `gothic`. Riferimento = copia di `HEAD`, due giri identici (0 differenze, quindi deterministica) |

Esito della fotografia dopo la pulizia: **0 differenze su tutti gli elementi disegnati**. Le sole differenze (230) sono
dentro `#cbb` e `#mapb`, che `.top #mapb, .top #cbb { display: none !important }` non lascia mai disegnare.

---

## Fase 1 — Scansione

### 1. File orfani o vecchi
- **App:** tutti i 65 file JS di `js/` e `data/` e i 3 CSS sono caricati da `index.html` (PDF.js lo carica
  `Engine.loadPdfLib()` su richiesta). Nessuna immagine o asset su disco: icone, avatar e scene sono SVG/Canvas generati.
  **Nessun file orfano.**
- `Cronache-DND/AUDIT.md`: documento storico (Fase 1, confronto con il file unico) dentro la cartella pubblicata. Citato da
  `strumenti-audit/README.md`. → *Rimandato* (spostamento in `docs/`).
- **Strumenti:** `audit_cronache.py` (+ `compare_js.js`, `compare_css.js`, `cascade_check.py`, usati solo da lui) richiede
  il file unico originale `cronache.html`, che non è nel repository; `audit_progetto.py` non lo chiama. `jsdecl.js` invece
  serve anche a `ns_check.js` e `binding_check.js`. → *Rimandato* (archiviazione in un passo dedicato con il README).
- Nessun file temporaneo tracciato; `report/`, `node_modules/`, `__pycache__/`, `prompt.txt`, `log-notte.txt` sono in `.gitignore`.

### 2. Funzioni, variabili e costanti morte
| Simbolo | Dove | Esito |
|---|---|---|
| `newId` (destrutturato, mai usato) | `js/net/lobby.js` | tolto |
| `escapeHtml` (destrutturato, mai usato) | `js/ui/scene-stage.js` | tolto |
| `Core.saveRosterSoon` + timer `rosterSaveTimer` + accessor `Core.rosterSaveTimer` | `js/core/state.js` | tolti: mai chiamati né letti (il roster si salva con `Core.saveRoster`) |
| `Engine.mapActive` | `js/engine/map.js` | tolto: mai chiamato |
| `AI.systemPrompt` | `js/ai/prompts.js` | tolto: mai chiamato (si usano `systemPromptStatic` / `systemPromptDynamic`) |
| `signed` locale | `js/ui/dice-3d.js` | sostituito da `Core.signed` (identico) |
| alias pubblici mai letti: `UI.quickActionList`, `UI.renderSoundPanel`, `UI.renderLobby`, `UI.openMobileSection`, `UI.syncMobileTabs`; `UI.Theme` (citato in `CLAUDE.md`) | vari | *Rimandato*: le funzioni sotto sono vive, l'alias è un punto d'aggancio |
| API usate solo dai test: `Net.setPeerLibrary`, `Net.setTiming`, `UI.mapCellCenter`, `UI.mobileSection`, `UI.HomeFx`, `UI.SceneStage`, `UI.WorldMap`, `UI.TableTv`, `Core.WakeLock` | vari | restano (servono ai test) |

**Helper duplicati.** Lettura dei colori del tema per i canvas copiata tre volte (sonda `<i>` + `getComputedStyle` +
regex `rgb()`), `mix` e `rgba` identici in due moduli: unificati in `js/core/utils.js` come `Core.themeRgb(spec)`,
`Core.mixRgb`, `Core.rgbaCss` e usati da `dice-3d.js`, `scene-stage.js`, `home-fx.js` (stessi ripieghi di prima).
Non unificati perché **non** identici: `seeded` di `render-map.js` e `scene-stage.js` (due generatori diversi: unificarli
cambierebbe i disegni), `rgba` di `home-fx.js` (arrotonda l'alfa a 3 decimali), `mix` di `theme-customizer.js` (lavora su esadecimali).

### 3. Hook/pulsanti HTML nascosti o duplicati
- **`#mapb` e `#cbb`**: nascosti per sempre da `.top #mapb, .top #cbb { display: none !important }` (Fase 5), ma letti come
  stato dai test (`#mapb.hidden` e il badge `#mapbd` in `runtime_mappa.py`, `#cbb.textContent` in `runtime_regia.py`, elenco
  `DUPES` di `runtime_fase5.py`) e aggiornati da `updateTopButton()` / `updateCombatBadge()`. **Restano nel DOM.** Erano invece
  irraggiungibili: il gestore `#cbb.onclick` (`js/ui/app.js`), il listener di clic su `#mapb` (`js/ui/render-map.js`) e tutto il
  loro stile (`#cbb` ×4 regole, `#mapb`, `#mapb .bl`, `#mapb .bd` in 3 punti, `.top #mapb .bl` nella container query, `.top
  #mapb` nella media query < 1024px, `#cbb` nell'elenco `body[data-remote] :is(…)`). → tolti.
- **Doppio «Prova voce»**: `#vrtest` (Menu ≡ → Regia IA & Voce/Musica) e `[data-vo="test"]` del pannello voce
  (`[data-vopanel]`, Impostazioni). Hanno **già un solo gestore** delegato (`js/ui/app.js`: `[data-vo=test]` →
  `voice.speakText(voice.SAMPLE)`), che interrompe la lettura in corso. Nulla da unificare; restano entrambi visibili.
- Id senza alcun riferimento (JS, CSS, test, `for`/`aria-*`): `#bhome`, `#bset`, `#hbca`. → *Rimandato* (`CLAUDE.md`: gli id
  esistenti restano).

### 4. CSS ridondante
- **Blocchi identici:** 0.
- **Dichiarazioni sempre sovrascritte:** 47 (in 6 casi l'intera regola), quasi tutte residui delle passate di restyle
  delle Fasi 4–10 (es. `.pri { background: var(--acc) }` poi sostituito dal gradiente, `h1`/`h3` con `--serif` poi con
  `--cin`, `min-height` 36/40/46px poi portati a 44px dalla regola dei target tattili, `.qac { flex; white-space }` poi
  riscritti, `[data-v] #home…{ animation: vin }` poi `gfade`). → tolte. Elenco completo nel diff del commit.
- **Selettori morti confermati:** `.feat` (4 regole, markup tolto nel Checkpoint 10A) e `.qra` (2 regole, tolto nel
  Checkpoint 5C). → tolti. Gli altri 42 «senza riscontro» sono classi o attributi composti a runtime (`mf-${…}`,
  `c-${…}`, `lv${…}`, `cp-${…}`, `v-${…}`, `a-${…}`, `s-${…}`, `dataset.tex|vista|rg|mv`): restano.
- **Proprietà ripetuta nella stessa regola:** `#play { height: 100svh; height: 100dvh }` è un ripiego voluto: resta.
- `@keyframes`: 33/33 usate; variabili CSS: tutte usate.
- **`!important`:** 24 prima, 24 dopo (tolto solo il selettore `.top #mapb` da un gruppo). Giustificati: `[hidden]`,
  movimento ridotto, trascinamento della barra, viste remote/Storia/Mondo, `.solo-*`. Da valutare: `.pvok`/`.pvko`,
  `.mtpfn`, `font-*` di `.top h2` / `.edh h2` / `dialog h2`, `.mmenu .mvseg`. → *Rimandato*.
- **Esadecimali fuori da `css/theme.css`** (30 righe, tutte in `components.css`): bagliori NAT 20 / critico (`.sys .cr`,
  `.die.crit`) e anteprime dei temi (`.ths`), ammessi da `CLAUDE.md` §10; lampi di feedback (`@keyframes hph`, `hpg`,
  `pfdn`, `pfup`, numeri `.fl.d` / `.fl.h`) e riflesso interno di `.pri` (`#ffe3a255`). → *Rimandato*.

### 5. Listener e micro-bug silenziosi
- `console.log` di debug: **0**. I 14 `console.warn` / `console.error` sono gestione errori voluta (archivio, rete, tag,
  audio, ripristino backup, bus eventi): restano. Nessun `debugger`, nessun blocco di codice commentato.
- Listener aggiunti dentro funzioni: tutti registrati una volta sola (`init()` di `master-panel.js`, gestori delegati su
  `document` in `app.js`) o rimossi a fine uso (`showDice` in `dice.js`, `play` in `dice-3d.js`, `fetchT` in `voice.js`).
  **Nessun listener duplicato** dopo i ridisegni.
- Micro-bug trovato (non corretto, cambia il comportamento): `mapOpen()` (`js/ui/render-map.js`) passa al cassetto
  `opener || $('#mapb') || $('#sbt')`; `#mapb` esiste sempre ma è nascosto, quindi chiudendo il cassetto il fuoco torna su un
  elemento invisibile e `#sbt` non viene mai usato. → *Rimandato*.

### 6. `strumenti-audit/`
Tutti gli script sono raggiungibili da `audit_progetto.py`, `smoke_check.py` o `check_fase11b.py`, tranne la catena storica
di `audit_cronache.py` (vedi punto 1). Nessun file temporaneo nel repository.

---

## Fase 2 — Interventi (in blocchi, verificati con la fotografia degli stili)

1. JS: simboli morti (`newId`, `escapeHtml`, `saveRosterSoon` + timer + accessor, `mapActive`, `systemPrompt`).
2. JS: helper unificati (`Core.themeRgb`, `Core.mixRgb`, `Core.rgbaCss`; `Core.signed` nei dadi 3D).
3. JS + CSS: gestori e stile irraggiungibili di `#cbb` / `#mapb` (elementi e stato lasciati per i test).
4. CSS: selettori morti `.feat` / `.qra` e 47 dichiarazioni sempre sovrascritte (script css-tree con il controllo di
   selettore e contesto descritto sopra).

---

## Pulito in 11C

| File | Righe prima → dopo | Byte prima → dopo |
|---|---|---|
| `css/components.css` | 6.547 → 6.459 (−88) | 142.458 → 140.344 (−2.114) |
| `css/layout.css` | 704 → 669 (−35) | 15.197 → 14.549 (−648) |
| `js/core/state.js` | 1.126 → 1.111 (−15) | 44.953 → 44.589 (−364) |
| `js/ui/scene-stage.js` | 872 → 861 (−11) | 33.633 → 33.132 (−501) |
| `js/ui/dice-3d.js` | 478 → 466 (−12) | 19.948 → 19.406 (−542) |
| `js/ui/home-fx.js` | 159 → 151 (−8) | 5.505 → 5.213 (−292) |
| `js/ui/app.js` | 1.812 → 1.806 (−6) | 74.365 → 74.108 (−257) |
| `js/ui/render-map.js` | 1.619 → 1.613 (−6) | 64.868 → 64.650 (−218) |
| `js/ai/prompts.js` | 329 → 327 (−2) | 16.689 → 16.591 (−98) |
| `js/engine/map.js` | 1.007 → 1.005 (−2) | 41.863 → 41.803 (−60) |
| `js/net/lobby.js` | 536 → 536 | 18.012 → 18.005 (−7) |
| `js/core/utils.js` (helper comuni) | 111 → 132 (+21) | 3.627 → 4.494 (+867) |
| **CSS totale** | **7.420 → 7.297 (−123)** | **163.494 → 160.732 (−2.762, −1,7%)** |
| **JS totale (`js/` + `data/`)** | **29.312 → 29.271 (−41)** | **1.362.357 → 1.360.885 (−1.472)** |
| **Totale** | **−164 righe** | **−4.234 byte (~4,1 KB)** |

Funzionalità: nessuna toccata. Aspetto: 0 differenze di stile calcolato sugli elementi visibili (desktop e telefono).

## Rimandato per prudenza (rischio medio / da valutare in refactor futuro)

- **`#mapb` / `#cbb` nel DOM**: sono ormai solo stato. Per toglierli bisogna spostare lo stato letto dai test
  (`runtime_mappa.py`: `#mapb.hidden`, `#mapbd`; `runtime_regia.py`: testo di `#cbb`; `DUPES` di `runtime_fase5.py`) su un
  attributo esistente (es. `#cbn` o `body`) e aggiornare `CLAUDE.md` §9. Debito residuo, nessun effetto visibile.
- **Fuoco su `#mapb` nascosto** in `mapOpen()` (vedi Fase 1 §5): basta togliere `$('#mapb')` dal ripiego, con un test sul fuoco.
- **Doppio «Prova voce»**: già un solo gestore; restano due pulsanti per scelta (Menu e Impostazioni).
- **Alias pubblici mai letti** (`UI.quickActionList`, `UI.renderSoundPanel`, `UI.renderLobby`, `UI.openMobileSection`,
  `UI.syncMobileTabs`) e **id senza riferimenti** (`#bhome`, `#bset`, `#hbca`).
- **`!important` da valutare** (`.pvok`, `.pvko`, `.mtpfn`, `font-*` di `.top h2` / `.edh h2` / `dialog h2`, `.mmenu
  .mvseg`): serve un'analisi della cascata stato per stato.
- **Esadecimali dei lampi di feedback** (`hph`, `hpg`, `pfdn`, `pfup`, `.fl.d`, `.fl.h`, riflesso di `.pri`): portarli in
  variabili di `theme.css` con gli stessi valori non cambia nulla, ma decidere se i temi chiari debbano ritoccarli è una
  scelta di design.
- **Catena storica `audit_cronache.py`** (+ `compare_js.js`, `compare_css.js`, `cascade_check.py`): inutilizzabile senza il
  file unico originale; archiviarla (es. `strumenti-audit/storico/`) aggiornando `README.md`. `jsdecl.js` deve restare.
- **`Cronache-DND/AUDIT.md`**: spostarlo in `docs/` (aggiornando il README degli strumenti) così non viene pubblicato.
  → *Fatto nella 11D*: ora è `docs/AUDIT.md`.
- **`seeded`** di mappa e palco: due generatori diversi con lo stesso nome; rinominarli è sicuro, unificarli cambierebbe i disegni.

## Spunti tecnici per 11D–11E

- **Service Worker (11D)**: l'elenco dei file da mettere in cache coincide con gli `<script>`/`<link>` di `index.html` più
  `vendor/pdf.min.js` e `vendor/pdf.worker.min.js` (caricati su richiesta da `Engine.loadPdfLib()`: ~1,4 MB, valutare la cache
  «al primo uso»). Da escludere `AUDIT.md` e i Markdown. Nessun asset binario da gestire: icone e manifest oggi sono generati
  in JS (`ui/app.js`) e un file `manifest.webmanifest` richiederà `manifest-src 'self'` al posto di `data:`.
- **Versione e cache**: `Core.APP_VERSION` (`js/core/brand.js`) è l'unica costante: usarla come nome della cache del Service
  Worker, così ogni rilascio invalida i file vecchi.
- **Font (11D)**: Google Fonts è l'unica risorsa remota; le regole tolte qui non toccano `--serif` / `--cin` / `--sans`, quindi
  sostituire i font con copie in `vendor/` o con pile di sistema resta un cambio di sole variabili in `theme.css`.
- **`aiAdapter` (11E)**: il testo passa da `AI.askAI` → `callModelOnce` / `listModels` (`js/ai/client.js`), la voce da `fetchT`
  (`js/media/voice.js`). Non esiste più `AI.systemPrompt`: il prompt si compone da `AI.systemPromptStatic` (cacheabile) e
  `AI.systemPromptDynamic`.
- **`netAdapter` (11E)**: `Net.setTransport` e `Net.setPeerLibrary` sono già i punti d'iniezione usati dai test; `js/net/sync.js`
  resta l'unico filtro di ciò che viaggia.
- **Canvas**: dadi 3D, palco e Home leggono i colori del tema solo con `Core.themeRgb` (ripulito dall'evento `themeChange`):
  un futuro tema o un rendering fuori thread ha un solo punto da adattare.
- **Fotografia degli stili**: lo script usato per garantire «aspetto invariato» (hash degli stili calcolati per elemento,
  stato e viewport) potrebbe diventare un controllo di regressione visiva da aggiungere agli strumenti in un passo dedicato.
