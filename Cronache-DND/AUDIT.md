# Audit tecnico di Cronache-DND (10 dicembre 2026)

Confronto automatizzato tra `Cronache-DND/` e il file singolo originale `cronache.html`.
Strumenti usati: Python, Node.js (acorn, css-tree, ESLint) e Chromium headless (Playwright).
Esito finale: **0 errori su tutti i controlli** (vedi `strumenti-audit/` per rieseguirli).

## Esito sintetico

| # | Controllo | Esito |
|---|-----------|-------|
| 1 | Confronto 1:1 con l'originale | 0 errori |
| 2 | Namespace `window.Cronache` e ordine degli script | 0 errori |
| 3 | Integrità DOM e CSS | 0 errori |
| 4 | Avvio simulato via `file://` | 0 errori |
| 5 | Portabilità | 0 errori |

## 1. Confronto 1:1 (zero perdite)
- Dichiarazioni top-level dell'originale: 388 (funzioni, funzioni async, classi, costanti, variabili). Di queste, 386 sono identiche token per token, al netto del solo prefisso `Layer.` (es. `Core.game`).
- Le 2 restanti sono trasformazioni previste dalla divisione in moduli, verificate una per una:
  - `AppBus` (EventTarget) è stato sostituito da `Cronache.Events`. Con l'equivalenza `dispatchEvent(new Event('state'))` → `emit('state')` e `addEventListener` → `on`, anche `emitState` e `BardoAudio` risultano identici.
  - `VoceBardo`: le 8 costanti TTS (`PRESETS`, `ENGINES`, `GEM_MODELS`, `EL_MODEL`, `EL_DEFAULT_VOICES`, `MERGE_MAX`, `MIN_LEN`, `SAMPLE`) sono state spostate in `data/providers.js` (`Data.TTS`). Sono identiche all'originale, e il resto di `VoceBardo` è identico.
- Istruzioni top-level (gestori di eventi, inizializzazioni): 84 su 84, tutte ritrovate identiche.
- Funzioni con corpo vuoto, troncate o con segnaposto (TODO, "…", "resto invariato"): nessuna.
- Commenti JS: 156 nell'originale, tutti presenti. L'unica eccezione è l'indice del file unico, sostituito dalle intestazioni dei singoli file.
- Markup del `<body>` identico all'originale, con tutti i 105 id HTML.
- CSS: 441 regole sia nell'originale sia nel progetto, nessuna mancante o in più (confronto normalizzato di selettore e dichiarazioni).

**Correzione applicata:** erano andati persi 2 commenti di sezione dell'originale (`================= IA =================` e `================= memoria: archivista incrementale =================`). Li ho ripristinati in `data/prompts.js`, nella stessa posizione che avevano nell'originale: subito prima di `NARRATOR_RULES` e di `ARCHIVIST_PROMPT`.

## 2. Namespace e ordine degli script
- 19 script locali, 388 proprietà pubblicate su `window.Cronache`.
- Accessi al namespace eseguiti durante il caricamento: 13 nell'analisi statica, più tutte le destrutturazioni `const { … } = Core`. Tutti puntano a proprietà già definite da uno script caricato prima.
- In aggiunta, un controllo dinamico nel browser intercetta ogni lettura di proprietà inesistente su `Cronache.*` durante il caricamento: 0 letture di questo tipo.
- 1236 riferimenti `Layer.nome` nel codice, tutti a proprietà esistenti.
- Le 35 variabili di stato condivise (`game`, `roster`, `providers`, `busy`…) sono esposte con getter e setter. Nessuna è copiata per valore e nessuna viene destrutturata in modo da restare "congelata".
- ESLint (`no-undef`, `no-const-assign`, `no-redeclare`): 0 identificatori non definiti.
- Attributi inline `on*="…"` in `index.html`: nessuno, come nell'originale.

## 3. Integrità DOM e CSS
- 267 selettori (`$`, `$$`, `querySelector`, `closest`, `getElementById`): ognuno trova il suo id, la sua classe o il suo attributo in `index.html` o nel markup creato dai template JS. L'insieme dei selettori è identico a quello dell'originale.
- `@keyframes` 22/22 e variabili CSS 19/19. Tutte le media query sono presenti: gli 11 blocchi originali sono distribuiti in 15 blocchi sui 3 file.
- L'ordine delle regole cambia in 30 punti a causa della divisione in `theme.css`, `layout.css` e `components.css`. Ho controllato se questi spostamenti possono cambiare la cascata. Le 744 coppie con proprietà in comune e pari specificità non possono colpire lo stesso elemento, in base alle combinazioni di classi che esistono davvero, comprese quelle aggiunte via `classList`.
- Riscontro a runtime: gli stili calcolati sono identici all'originale su tutti i 34 stati provati (vedi punto 4).

## 4. Avvio simulato via `file://`
- Chromium headless apre `index.html` via `file://`: 22 file CSS/JS su 22 caricati, 0 `ReferenceError`/`TypeError`/`SyntaxError`, 0 errori in console.
- Navigazione in 16 stati (home, impostazioni, editor con 5 schede, creatore IA, nuova campagna, 3 larghezze dello schermo): gli stili calcolati coincidono con l'originale su circa 1250 elementi, con 0 differenze.
- Partita simulata con risposte IA finte, intercettate senza rete reale e con casualità fissata. Copre importazione della campagna, 3 azioni, prova di Percezione, iniziativa, attacco di un PNG, PF, condizione, d20 libero, schede della barra laterale, cassetto delle campagne, vista mobile e ritorno alla home.
  - Errori: 0.
  - Testo e stili identici all'originale in 18 stati su 18.
- Note sull'ambiente di test, valide anche per l'originale:
  - Google Fonts è bloccato dalla rete della sandbox.
  - Alcune richieste allo stream IA risultano `ERR_ABORTED`. È un comportamento voluto: il codice chiude lo stream con `ctl.abort()` nel blocco `finally` dopo `[DONE]`. Il fenomeno compare a caso sia nell'originale sia nel progetto.

## 5. Portabilità
- Nessun `import`/`export` ES6, nessun `import()` dinamico, nessun `type="module"`: tutti i 19 file sono analizzati come script classici.
- Nessun percorso assoluto `/…` in `src`, `href`, `url()` o nei template JS.
- 4 chiamate `fetch()`, tutte verso le API remote dei provider: Gemini, servizi compatibili OpenAI (incluso Ollama su localhost) ed ElevenLabs. Nessuna verso file locali.
- La CSP differisce dall'originale solo dove serve: `script-src 'self' file:` sostituisce `'unsafe-inline'`, perché non ci sono più script inline, e `style-src` aggiunge `file:` per i 3 CSS locali.

---

# Aggiornamento: Mappa Tattica 2D (11 dicembre 2026)

Nuova funzione: mappa tattica a griglia in stile VTT leggero, nella barra laterale come quarta scheda ("Mappa") accanto a Scheda, Dadi e Quaderno, anche nel cassetto mobile.

## File nuovi e modificati
- **Nuovi:** `js/engine/map.js` (stato, regole 5e, tag, sincronizzazione, riassunto per l'IA) e `js/ui/render-map.js` (canvas, interazione, pannello). Sono caricati dopo `combat.js` e dopo `render-chat.js`.
- **Modificati:**
  - `index.html`: scheda e pannello Mappa, pulsante 🗺 Mappa nella barra in alto, i 2 script.
  - `css/components.css`: sezione "mappa tattica" in coda.
  - `js/engine/tag-parser.js`: 5 nuovi tag in `TAG_RE`, gestori, chiamate prima e dopo l'elaborazione dei tag.
  - `data/prompts.js`: sezione MAPPA TATTICA nelle regole del Narratore, compresa la regola su [MAPPA] e [INIZIATIVA].
  - `js/ai/prompts.js`: riassunto della mappa nello STATO ATTUALE.
  - `js/core/state.js`: `game.map` nella campagna, pulito da `Engine.cleanMap`.
  - `js/engine/combat.js`: un nemico rimosso dallo scontro esce anche dalla mappa.
  - `js/ui/render-chat.js`: istantanea della mappa per "Rigenera risposta".
  - `js/ui/app.js`: collegamenti alla scheda, al cassetto e alla rotta.

## Esito dei controlli (dopo la modifica)
Il confronto 1:1 con il file unico originale (punto 1) non si applica più per definizione: la mappa aggiunge dichiarazioni, markup e regole CSS che l'originale non ha. Tutti gli altri controlli sono stati rieseguiti sul solo progetto con `strumenti-audit/audit_progetto.py`:

| # | Controllo | Esito |
|---|-----------|-------|
| 0 | `verifica.py` (file, sintassi, id, nessun import/export) | 0 errori |
| 2 | Namespace `window.Cronache` e ordine degli script: 21 script, 436 proprietà, ESLint `no-undef` | 0 errori |
| 3 | Integrità DOM e CSS: 304 selettori, @keyframes e variabili CSS | 0 errori |
| 4 | Avvio via `file://` (16 stati), partita simulata, simulazione della mappa (62 controlli, desktop e touch) | 0 errori |
| 5 | Portabilità: script classici, nessun percorso assoluto, nessun `fetch` locale | 0 errori |

## Cosa verifica la simulazione della mappa (`runtime_mappa.py`)
- **Tag:**
  - [MAPPA], [ELEMENTO], [PEDINA], [MUOVI] e [RIMUOVI_PEDINA], anche in forma posizionale (`[MUOVI: Orco, 3, 3]`).
  - I segnaposto della sintassi e le pedine con `pf=0` vengono ignorati.
  - I tag non compaiono mai nella chat.
- **Apertura e badge:**
  - Il pannello si apre da solo alla nuova mappa e all'inizio di uno scontro.
  - Se l'utente ha chiuso la mappa a mano compare il badge e la scheda non viene riaperta.
  - Su mobile il cassetto si apre da solo.
- **Contesto per l'IA:**
  - Coordinate, PF, velocità e distanze reciproche in metri vengono aggiunte all'ultimo messaggio inviato.
  - La regola [MAPPA]/[INIZIATIVA] è nel system prompt.
- **Sincronizzazione:**
  - Con [INIZIATIVA] vengono aggiunte le pedine mancanti di personaggi e nemici.
  - Un nemico rimosso con [SCONTRO: rimuovi] o dato per morto nel quaderno esce dalla mappa.
  - Se il Narratore dimentica [MAPPA] il programma crea una mappa di riserva.
- **Interazione:**
  - Drag & drop con il mouse e con il touch (eventi touch reali via CDP); il trascinamento su un muro viene rifiutato.
  - Pinch, rotellina, "Centra" e vista espansa.
  - Strumenti linea, sfera e cono; pennello degli ostacoli.
  - Aggiunta, rinomina e rimozione delle pedine.
- **Persistenza:**
  - Salvataggio in IndexedDB e ricarica della pagina.
  - Esportazione e importazione.
  - Istantanea per "Rigenera risposta".
- **Regole 5e:**
  - Diagonale da 1,5 m (PHB) e variante 1,5/3 m (DMG).
  - Terreno difficile a costo doppio.
  - Sfera di 3 m = 12 quadretti; cono di 4,5 m = 4 quadretti, con il centro del quadretto nell'area.
  - Distanza da una creatura grande.

---

# Aggiornamento: Fase 1 — Single-Player avanzato, AI locale e voce (11 dicembre 2026)

## File nuovi
- `js/engine/inventory.js`: inventario strutturato (armi, armature, scudi, consumabili, oggetti) con catalogo e pesi in kg, ingombro (capacità FOR × 7,5 kg e regola variante), monete con resto automatico, Equipaggia/Rimuovi (CA, bonus magici, attacchi della scheda), consumabili (pozioni 2d4+2…, razioni, pergamene), Dadi Vita e tag `[OGGETTO]` / `[MONETE]` (attributi o forma libera).
- `js/ui/render-inventory.js`: componente Inventario nella scheda rapida e nell'editor (scheda Equipaggiamento), tasti Riposo breve / Riposo lungo.
- `js/ai/memory.js`: memoria a lungo termine. Oltre 25 messaggi i più vecchi vengono compressi (IA in background, con riassunto deterministico di riserva) in luoghi visitati, scelte fatte, PNG e missioni; il riassunto va nel Quaderno e nel prompt al posto dei messaggi antichi.
- `data/compendium.js` + `js/ui/render-compendium.js`: Compendio Rapido (incantesimi SRD, condizioni, azioni di combattimento) con ricerca istantanea, filtri e «Lancia / Usa» sul personaggio attivo; incantesimi conosciuti lanciabili dalla scheda.

## File modificati
- `index.html`: CSP `connect-src` con `http://localhost:*` e `http://127.0.0.1:*`; modale del Compendio, catalogo `<datalist>`, 5 nuovi script.
- `data/providers.js`: preset «AI Locale (LM Studio / Ollama)» (endpoint modificabile, predefinito `http://localhost:1234/v1`, chiave facoltativa); costanti dello Smart Buffering.
- `js/media/voice.js`: Smart Buffering (prima frase subito, poi blocchi da 280–400 caratteri chiusi su fine frase) e `previous_text` su ElevenLabs.
- `js/core/state.js`, `js/engine/combat.js`, `js/engine/tag-parser.js`, `js/ai/prompts.js`, `js/ai/assistants.js`, `js/ai/client.js`, `data/prompts.js`, `js/ui/render-sheet.js`, `js/ui/render-chat.js`, `js/ui/app.js`, `css/components.css`.

## Esito dei controlli
`python Cronache-DND/verifica.py` e `python strumenti-audit/audit_progetto.py`: **0 errori**. Il nuovo `runtime_fase1.py` (65 controlli) è nel Punto 4.
