# CLAUDE.md — Regole architetturali inderogabili

Repository: `Cronache-DND/` (l'app, marchio **GRIMORIO** dalla Fase 10, §14) + `strumenti-audit/` (verifiche automatiche).

## 1. Namespace unico
- Tutto il codice pubblica su **un solo oggetto globale**: `window.Cronache` (layer `Core`, `Data`, `Engine`, `AI`, `Media`, `UI`, `Net`).
- La comunicazione tra moduli passa da **`Cronache.Events`** (`on` / `emit`), mai da nuovi globali o `EventTarget` paralleli.
- Lo **stato condiviso** (`game`, `roster`, `providers`, `busy`, …) è esposto solo tramite **getter/setter** sul namespace: mai copiarlo per valore, mai destrutturarlo in modo da "congelarlo".
- Nuovi script: caricati in `index.html` nell'ordine giusto (ogni accesso al namespace durante il caricamento deve puntare a proprietà già definite da uno script precedente).

## 2. Portabilità 100% offline via `file://`
- `index.html` deve funzionare aperto con doppio clic (`file://`), senza server né build.
- **ZERO** `import` / `export`, **ZERO** `import()` dinamico, **ZERO** `type="module"`.
- **ZERO** percorsi assoluti `/…` in `src`, `href`, `url()` o template JS: solo percorsi relativi.
- Nessun attributo inline `on*="…"` e nessuno script inline (la CSP lo vieta).
- `fetch()` solo verso API remote dei provider (o AI locale su `localhost`/`127.0.0.1`), mai verso file locali.
- Librerie di terzi **copiate** in `Cronache-DND/vendor/` (con la licenza), mai da CDN, e mai modificate. Sono due:
  PeerJS, che definisce `window.Peer` (si usa solo da `js/net/transport.js`), e PDF.js 3.11.174 (`vendor/pdf.min.js`,
  `vendor/pdf.worker.min.js`, `vendor/pdfjs.LICENSE`, Apache-2.0), che definisce `pdfjsLib` / `pdfjsWorker` e si usa solo
  da `js/engine/pdf-importer.js`: sono le uniche eccezioni al namespace unico. PDF.js **non** sta in `index.html`: lo carica
  `Engine.loadPdfLib()` al primo PDF con un `<script>` relativo (prima il worker, così gira sul thread principale: da
  `file://` i Web Worker sono vietati). `verifica.py` accetta un file di `vendor/` solo se uno script del progetto ne cita il
  percorso (`'vendor/….js'`) e lo controlla con `node --check`; gli audit sul namespace e `portability.js` saltano
  `vendor/` (ne verificano solo che sia uno script classico).
- La CSP si allarga solo per il signaling di PeerJS (`wss://0.peerjs.com https://0.peerjs.com` in `connect-src`);
  `script-src` resta `'self' file:`.

## 3. Estetica "Grimorio a lume di candela"
- Font: **Cinzel** (titoli), **Cormorant Garamond** (narrazione), **Figtree** (interfaccia).
- Palette scura, toni pergamena, filetti dorati: usare le variabili CSS esistenti in `css/theme.css`.
- Ogni nuova UI deve riusare classi/componenti esistenti (`css/components.css`) e restare coerente.
- Layout partita: la larghezza di `<aside>` è `--aside-w` (default in `css/theme.css`), limitata da `--aside-fit`
  in `css/layout.css` e gestita da `js/ui/aside-resize.js` (chiave `localStorage` `cronache_aside_width`). Non fissare
  larghezze in px alla colonna destra; ciò che sta in `<aside>` deve reggere da 300px a 75vw, la chat da 320px
  (le media query sul viewport non bastano). Sotto gli 860px la barra è un cassetto e non si ridimensiona.

## 4. Multigiocatore (`js/net/`)
- Il party è `Core.game.pl` con `Core.game.cur`: **non** duplicarlo. La proprietà di un PG è in `ownerPeerId` / `ownerName`.
- Lo stato della stanza è `Core.lobby` (`role`: `solo` | `host` | `client` | `display`): vale per il dispositivo, non si salva.
- Il Master (`host`) è l'unica fonte di verità: ogni richiesta dei dispositivi va validata sull'Host.
- Un trasporto ha sempre l'interfaccia `open({code, id, isHost, onMessage, onDown, onStatus}) → {kind, send, close}`;
  i test ne iniettano uno con `Cronache.Net.setTransport` (nessuna rete reale). GitHub Pages è solo hosting statico.
- Una partita ricevuta dal Master ha `game.remote` e non va mai salvata nell'archivio del dispositivo.
- Ciò che parte verso i dispositivi si **costruisce** campo per campo in `js/net/sync.js` (mai una copia ripulita):
  un nuovo campo di `game` resta privato finché non lo si aggiunge lì, con la sua prova in `runtime_fase3.py`. Mai
  segreti del Master, ciò che sta sotto la nebbia o i PF numerici dei mostri.
- I dispositivi non cambiano la partita: chiedono (`CHAT_ACTION`, `DICE_ROLL`, `SKILL_CHECK_ROLL`, `INITIATIVE_ROLL`,
  `MOVE_TOKEN`, `SHEET_UPDATE`). Il codice
  che modifica lo stato deve considerare `Core.game.remote`; le righe di registro passano da `UI.logSystem`, mai da
  `game.log.push`. Le viste remote si regolano con `body[data-remote="client"|"display"]` (`js/ui/render-table.js`).
- Nei test headless non usare `page.wait_for_function` con una stringa: la CSP vieta `eval`.
- La suite a tre dispositivi è `strumenti-audit/runtime_fase3.py` (`FASE3_ONLY=sync,turni,…` per un solo scenario):
  Master, Giocatore e Schermo Tavolo in contesti isolati, con controllo di ciò che viaggia sul trasporto.

## 5. Regista Narrativo (narrazione libera del Master)
- Percorso: `masterPublish` → `Engine.directNarration` → `Engine.parseNarration` (`js/engine/narrative-parser.js`, puro,
  offline) e poi `AI.extractIntents` (`js/ai/intents.js`, solo con un provider) → `js/engine/narrative-director.js`.
  Vale solo per il testo pubblicato dal Master: la narrazione dell'IA continua a usare i tag.
- **Nel dubbio non si fa nulla.** Ogni frase nuova da riconoscere, e ogni falso positivo trovato, entra prima nel corpus
  `POSITIVE` / `NEGATIVE` di `strumenti-audit/runtime_regia.py` (`REGIA_ONLY=corpus`).
- Ciò che risponde l'IA non è fidato: si ricontrolla personaggio, abilità e limiti prima di applicarlo.
- Ogni automatismo è annullabile: riga di registro con `entry.nx` (pubblica, ripulita da `Core.cleanNx`) e promemoria in
  `game.master.auto` (privato del Master, mai in `js/net/sync.js`). Un nuovo tipo di effetto deve avere il suo annulla.
- Ci sono due tracker, `game.combat` e `game.master.init`: il regista li riempie entrambi e li allinea con gli eventi
  `combatTurn`, `initTurn`, `combatEnd`, `combatRemove`.
- Il bestiario (`data/bestiary.js`) è un estratto SRD 5.1 (CC-BY-4.0): mantenere l'attribuzione in testa al file.

## 6. Fase d'iniziativa (nessuno scontro parte direttamente al Round 1)
- Ogni avvio (Regista, tag `[INIZIATIVA]`/`[ATTACCO]`, «Avvia scontro» del Master) tira solo per i nemici e chiama
  `Engine.openInitiative()`: stato `game.combat.initiativePending`, turni fermi (`combatLive()` è falso). Non esiste più
  la carta `ini` in `game.pend`; i salvataggi che la contengono vengono convertiti in `cleanCampaign`.
- I PG in attesa si **ricavano** (`Engine.initiativeWaiting()`): non salvare un secondo elenco.
- Chi deve aspettare tutti i tiri usa `Engine.awaitingRolls()`, non `game.pend.length`.
- Si registra solo con `Engine.enterInitiative` (dado fisico) e `Engine.rollInitiativeFor` (virtuale); l'ultimo tiro, o
  «Avvia Round 1», chiama `Engine.startRoundOne`. I comandi a schermo vengono solo da `js/ui/combat-ui.js`; ogni
  ridisegno che li contiene passa da `UI.keepDice` / `UI.diceMemo`, per non cancellare il dado in digitazione.
- Dai Giocatori: `INITIATIVE_ROLL` (con o senza `die`), sempre applicato al proprio personaggio.

## 7. Pipeline a checkpoint (obbligatoria)
Dopo **OGNI** checkpoint, dalla root del repository:

    python Cronache-DND/verifica.py
    python strumenti-audit/audit_progetto.py

(l'audit include i test headless Playwright: avvio, partita simulata, Mappa Tattica, Fase 1 e successive, barra laterale;
report e screenshot in `strumenti-audit/report/`, esclusa da git). Funziona anche su Windows (modalità UTF-8
forzata). Ogni nuova funzione va coperta da un test headless aggiunto al Punto 4 di `audit_progetto.py`. Risolvere **ogni** errore fino a **0 errori**, poi:

    git add . && git commit -m "..."

prima di passare al checkpoint successivo.

## 8. Fase 4: UX/UI per ogni giocatore
- **Home «Taverna»** (`js/ui/onboarding.js`): quattro percorsi a schede (`.paths [data-path]` → pannelli `[data-pp]`):
  Avventura Rapida (galleria `#archg` + anteprima `#archp`, `UI.quickStart`), Crea Eroe o Continua (`#n1`, `#npg`,
  `#npgai`, `.imp`, `#hcamps`, `#hpgs`), Multigiocatore (`#hhost`, `#lobbyb`, `#htv`), Campagne Pronte & Copioni
  (`#pts` → `#pps`, §12 e §13: schede `#sctl`, `#sctp`, `#sctf`, filtri `#scf`, regia `#scmode`). Gli id esistenti restano:
  i test li usano.
- **Archetipi** in `data/archetypes.js` (`Data.ARCHETYPES`): schede di livello 1 che passano da `Core.cleanCharacter`
  senza campi mancanti (`AI.missingFields` vuoto), avatar SVG in linea, `incipit` offline e 3 `azioni`. Una campagna
  rapida ha `game.cfg.rapida` (id dell'archetipo, validato in `cleanCampaign`); la trama segreta la scrive l'IA in
  background solo se c'è un provider.
- **Vista Storia / Tavolo Completo** (`js/ui/app.js`, `body[data-vista]`, chiave `localStorage` `cronache_vista`):
  senza scelta, Storia per i Giocatori remoti e le campagne rapide, Completa per gli altri (lo Schermo Tavolo è sempre
  Completa). In Storia si nasconde con il CSS (`css/layout.css`), non si toglie dal DOM: i test cliccano anche elementi
  nascosti. Uno scontro mostra la scheda Mappa (`body.vsmap`); la mappa si apre da «🗺️ Mappa» della barra `#cbn` (§9).
- **Azioni Rapide** (`js/ui/quick-actions.js`, `#qa` nella `.bar`): opzioni dell'IA (`UI.parseOptions`), azioni
  dell'archetipo, turno di combattimento (senza «Fine turno», che sta in `#cbn`), parole della scena, riserva; solo
  quando si può agire. Nessuna chip «Altre idee»: le opzioni si chiedono con «✦ Opzioni» (`#opt`). L'invio passa sempre
  da `UI.sendAction` (da un dispositivo remoto diventa `CHAT_ACTION`). Le chip non usano le classi `.m`, `.cd`, `.qa`.
- **Scheda a un clic** (`js/ui/render-sheet.js`): ogni `[data-qroll]` chiama `UI.freeRoll({pg, ref, adv})`; i `ref`
  sono quelli di `#frk` (`sk:`, `ab:`, `ts:`, `ini`, `at:`, `dm:`).
- **Badge dei dadi**: `UI.naturalD20(text)` riconosce `d20 [n]`, `2d20 con … → n`, `dado fisico n` e
  `d20 (tiro libero): n`; `UI.systemHtml` aggiunge `.nat.n20` / `.nat.n1` e marca i PF con `b.pf.dn` / `b.pf.up`.
  Un nuovo formato di tiro del d20 nel registro va aggiunto lì e provato in `runtime_fase4.py`.
- **Tour Guidato** (`js/ui/tour.js`, chiave `cronache_tour`): non modale, parte da solo solo dopo `quickStart` o
  `campaignCreated` (mai per importazioni o partite ricevute dal Master), si riapre da `#tourb` (nel Menu ≡).
- **Smartphone ≤ 768px** (`js/ui/mobile-nav.js`, `#mtab`): Storia chiude il cassetto, Eroe e Mappa lo aprono sulla
  scheda giusta (`UI.Drawer`). Il cassetto e il velo finiscono sopra la barra (`--mtab-h`); con la tastiera virtuale
  `body.kbd` la ritira. Ogni comando in partita ha un target di almeno 44×44px (eccetto i cerchietti degli slot).
  La barra superiore resta sempre su una riga (§9); con la chat stretta si accorciano le etichette (container query
  in `css/layout.css`), non si va mai a capo.
- La suite è `strumenti-audit/runtime_fase4.py` (`FASE4_ONLY=home,rapida,vista,azioni,scheda,tour,mobile`).

## 9. Fase 5: Redesign immersivo mobile-first & desktop
- **Zero doppioni**: ogni azione ha un solo posto. Prima di aggiungere un pulsante, controlla che non esista già
  nell'intestazione, nel Menu ≡, nella barra a schede, nella barra dello scontro o nella scheda.
- **Intestazione unica** (`.top`, altezza `--top-h` = 52px, mai più di 64px, `flex-wrap: nowrap`): `#cmenu` (≡) ·
  `#ttl` (PG attivo) · `#sbt` (badge live `#hpf` ❤️ PF e `#hca` 🛡️ CA, aprono la scheda; `UI.renderTopBar` in
  `js/ui/render-chat.js`) · `#st` · `#room` (indicatore della stanza, solo da connessi) · `.vseg` (`#vstory`/`#vfull`,
  solo da 1024px). `#mapb` e `#cbb` restano nel DOM solo come stato e badge: sono nascosti dal CSS.
- **Menu ≡** = cassetto `#camps.mmenu` (`body.cl`, `UI.Drawer`), 5 sezioni `.msec`: Partita & Taverna (vista sotto i
  1024px `.mvseg`, `#cnew`, `#back`, `#clist`), Multigiocatore & Schermo Tavolo (`#lobbyt`), Regia IA & Voce/Musica
  (`#mvb`, `.bw`, `#vw`), Regole & Tour (`[data-cmpopen]`, `#tourb`), Impostazioni & Esporta (`#setb`,
  `[data-mx="exp"|"bak"]`). Le voci con `data-mclose` chiudono il menu. Nei test: `#cmenu` prima di cliccarle.
- **Cronaca**: almeno il 70% dell'altezza su telefono (390×844) e il 60% durante uno scontro. «✦ Opzioni» e «↻ Rigenera»
  (`#mctl` con `#opt` e `#rg`) vivono nell'angolo dell'ultimo `.m.dm` (`UI.placeMessageControls`; prima di riscrivere
  `#log` tornano nella `.aux`, così gli id esistono sempre).
- **Barra dello scontro** `#cbn.cbar` sopra `#log` (unica: niente `#vsb`, niente `details.cmb` nella scheda): riga
  `.cbr` da ~44px con round/turno, «🗺️ Mappa» (`[data-vsmap]`), comando principale (`[data-endturn]`, `[data-kick]`
  o «Annulla reazione») e ▾ (`[data-cbx]`, stato `Engine.combatPanelOpen`); l'area `.cbx` ha ordine d'iniziativa
  (con i comandi di `js/ui/combat-ui.js` per chi deve ancora tirare: si apre da sola), Reazione, Prossimo turno,
  Chiudi scontro. Il ridisegno passa da `UI.keepDice`.
- **Composer**: `#in`, `#qdice` (🎲 apre `#qdp`: `[data-d]` e `[data-qroll="at:|dm:"]`, cioè gli stessi gestori della
  scheda e dei Dadi) e `#go`. Le chip non escono mai dallo schermo né tagliano il testo (su telefono griglia a colonne).
- **Scheda «Eroe»** (`#mini`): card `.hc` Identità & Vita (`.hpt` ritratto, `.hpv` barra PF con `#hpb`, `.hq`,
  `.hpr`, riposi), Parametri & Caratteristiche (`.kp` con la CA come primo `b`, `.g6 .gb` con modificatore, TS e
  abilità della caratteristica), Azioni, Armi & Incantesimi (`.hw` con `[data-qroll="at:i"]`/`dm:i`), inventario.
  Ogni comando ≥ 44×44px.
- **Mappa su telefono**: `#minit` in cima a `#mmain` (`UI.renderInitiativeStrip`, solo ≤ 768px) con i turni e
  «Fine turno».
- La suite è `strumenti-audit/runtime_fase5.py` (`FASE5_ONLY=mobile,desktop`).

## 10. Fase 6: voce, aspetto e regia IA
- **Velocità del Narratore** (`js/media/voice.js`, `VoceBardo.setRate`, `st.rate`, salvata in `cr_voce`): da 0.7 a 2.0
  (Fase 10) a passi di 0.05. Vale per ogni lettura (`utterance.rate` del browser, `playbackRate` dei motori neurali), quindi anche
  per «Riascolta» e «Prova voce». I comandi stanno in `#vrate` (Menu ≡ → Regia IA & Voce/Musica): `#vrs` (`data-vo="rate"`),
  `#vrv`, i preset `[data-vrate]` (fino a «2.0x Rapida») e `#vrtest` (`data-vo="test"`, interrompe la lettura in corso).
- **Aspetto & Colori** (`js/ui/theme-customizer.js`, `UI.Theme`, chiave `localStorage` `cronache_tema`): si carica nel
  `<head>` subito dopo `js/core/namespace.js`, così il tema è già sull'`<html>` prima del primo disegno. Temi `taverna`
  (nessuna sostituzione: sono i valori di `css/theme.css`), `gothic`, `forest`, `arcane`, `parchment_day` (chiaro) e
  `custom`; trame `html[data-tex]` (`nessuna`, `grana`, `pietra`, `nebbia`) fatte solo di gradienti CSS. Pannello `#thd`
  / `#thp` nel Menu ≡ → Impostazioni & Esporta.
- **Colori nei CSS**: niente nuovi esadecimali fissi per superfici, bordi o testi. Si usano le variabili del tema
  (`--bg`, `--panel`, `--panel2`, `--line`, `--ink`, `--mute`, `--acc`, `--gold2`, `--gold3`, `--bad`, `--ok`) e i
  `color-mix()` fra di esse; gli estremi «più scuro» / «più chiaro» sono `--shade` / `--light` (mai `black` / `white`
  nei mix), che i temi chiari invertono. Eccezioni: i bagliori dei dadi (NAT 20/1) e le anteprime dei temi (`.ths`).
- **Regia IA** (`js/ai/story-memory.js`): Tono e Lunghezza sono `game.cfg.tono` / `game.cfg.lung` (validati in
  `cleanCampaign`, letti con `AI.narrativeStyle()`), scelti in `#rgst` (Menu ≡). `AI.styleRules()` entra nel system prompt
  statico; lo stato fisico e l'arma pronta del PG in `pgDynamicState`.
- **Memoria episodica** `game.storyMemory` `{ summary, npcs, locations, activeQuests, turn }` (`Core.cleanStoryMemory`):
  si aggiorna in `UI.addEntry` a ogni messaggio del Narratore (estrazione locale `AI.extractStory`: nel dubbio niente, mai
  il nome di un PG) e dall'archivista (`AI.mergeStoryFromWorld`); entra nello STATO ATTUALE con `AI.storyMemoryBlock()`
  e nell'istantanea di «Rigenera» (`snap.mem.sm`). È privata del Master: mai in `js/net/sync.js`.
- **Narratore offline**: senza provider, in regia `ai_full`, un'azione riceve `AI.offlineNarration` (frasi di
  `Data.OFFLINE_NARRATION` secondo tono, lunghezza, classe, tipo di azione ed esito dell'ultimo tiro; nessun tag). «✦ Opzioni»
  e le continuazioni automatiche restano compito dell'IA.
- La suite è `strumenti-audit/runtime_fase6.py` (`FASE6_ONLY=voce,tema,regia`).

## 11. Fase 7: Regia narrativa profonda (con chiave API)
- **Nessuna chiamata in più per turno**: il piano del regista viaggia nella stessa risposta del Narratore. L'unica chiamata
  aggiuntiva è «✦ Genera / Rigenera Trama Segreta» (`#rgplot`), su richiesta del Master.
- **Pensiero silenzioso `<regia>…</regia>`** (`Data.DIRECTOR_PLAN_RULES`, nel system prompt statico tramite
  `AI.directionRules()`): righe `PNG:`, `OROLOGIO:` (`nome +1` / `nome n/max`), `ATTO:`, `INDIZIO:`, `TRAMA:` / `INDIZI:`
  (solo a scheda vuota), `FAIL FORWARD:`, `TAG:`. I tag meccanici veri restano nella narrazione pubblica.
- **Filtro unico** in `js/ai/client.js`: `AI.splitDirection(text, open)` → `{ text, plan }` e `AI.stripDirection`; li usa
  `AI.stripThinking`, quindi valgono per la bolla in streaming, la voce (`VoceBardo.feed` / `flushStream`) e il testo finale
  di `callModelOnce`. Regge più blocchi, maiuscole, `<regia>` non chiuso (con `open` sparisce anche «<reg» a metà),
  `</regia>` senza apertura e recinti di codice. Il piano arriva solo a chi passa `opts.onPlan` ad `AI.askAI` (oggi solo
  `reply` in `js/ui/render-chat.js`); `UI.addEntry` ripulisce comunque ogni messaggio `dm`. Il piano non entra mai in
  `game.log`, nel TTS, nella cronologia inviata al modello né in `js/net/sync.js`.
- **Stato privato del Master** (`js/core/state.js`, validato in `cleanCampaign`): `game.secretPlot`
  `{ antagonist, goal, currentAct (1–3), clues[], sown[], twist }` (`Core.cleanSecretPlot`, `Core.secretPlotReady`),
  `game.clocks` `[{ name, current, max }]` (`Core.cleanClocks`: al massimo 6, spicchi 2–12, nomi unici) e `game.regiaPlan`
  (ultimo piano). Entrano nell'istantanea di «Rigenera» (`snap.mem.sp`, `snap.mem.ck`). La partita remota li **elimina**
  (`applyState` in `js/net/sync.js`): sui dispositivi non esistono nemmeno vuoti. Un nuovo campo di regia segue le stesse regole.
- **`js/ai/director.js`**: `AI.applyDirection(plan)` (dati non fidati: un orologio si apre solo con `nome n/max`, `+n`
  avanza solo orologi esistenti e al massimo di 3, mai profili per i PG, atto solo 1–3, la scheda si riempie solo nei campi
  vuoti), `AI.secretPlotBlock()` (prompt statico), `AI.directionStateBlock()` (STATO ATTUALE: orologi, atto, profili dei
  PNG in scena da `AI.scenePeople()`, richiesta di riempire una scheda vuota), `AI.generateSecretPlot()` (JSON,
  `Data.SECRET_PLOT_PROMPT`), `AI.addClock` / `stepClock` / `removeClock`. Emette l'evento `direction`.
- **Profili PNG** in `game.storyMemory.npcs`: campi facoltativi `v` (voce), `d` (desiderio), `a` (`amico | neutrale |
  diffidente | ostile`, `Data.DEEP_DIRECTION.ATTITUDES`), presenti solo se noti; si scrivono con `AI.upsertNpcProfile`
  (anche l'archivista porta l'atteggiamento).
- **Mestiere** (`Data.CRAFT_RULES`): Fail Forward, divieto di cliché (con esempi e «Cosa fai?» finale), divieto di metagioco,
  chiusa con dettaglio sensoriale o scelta immediata. Le frasi del Narratore offline non cambiano.
- **Pannello «Regia segreta»** (`js/ui/director-panel.js`, `UI.renderSecretDirection`): unico posto, `details#rgsd.solo-master`
  nel Menu ≡ → Regia IA & Voce/Musica (nascosto con `body[data-remote]` e nella Vista Giocatori; vuoto se `game.remote`).
  Campi `[data-sp]` (`#spant`, `#spgoal`, `#spact`, `#spclues`, `#sptwist`), orologi `#rgclk` con `[data-clk]` / `[data-clkdel]`,
  aggiunta `#clkn` + `#clkm` + `#clkadd`, ultimo piano `#rgplan`. Ogni comando ≥ 44×44px.
- La suite è `strumenti-audit/runtime_fase7.py` (`FASE7_ONLY=pensiero,isolamento,prompt`); lo scenario `isolamento` riusa
  `table`, `everything` e `wire` di `runtime_fase3.py`.

## 12. Fase 8: Campagne Pronte Multi-Scena & Narratore Fedele al Copione
- **Libreria** `data/campaigns.js` (`Data.CAMPAIGNS`, caricato dopo `data/archetypes.js`): le 8 Storie Pronte della Fase 9
  (§13) con `id`, `title`, `subtitle`, `author`, `inspiredBy`, `license`, `levelRange`, `tone` / `toneId`, `category`
  (id di `Data.CAMPAIGN_CATEGORIES`), `synopsis` (pubblica) e `scenes` [{ `id`, `title`, `readAloud`, `dmNotes`, `npcs`
  [{ name, voice, attitude, knows }], `advanceCondition`, `nextSceneId` ('' = ultima), `encounter` (null o { map, mapName,
  foes [{ name, key, n }] } con `key` = nome del bestiario SRD) e 3 `quickActions` }]. Ogni modulo deve passare intatto da
  `Core.cleanScriptModule`; i nemici nuovi vanno prima aggiunti a `data/bestiary.js` (SRD 5.1, attribuzione in testa).
  `Data.SCRIPT_RULES` sono le regole ferree del prompt, `Data.SCRIPT_LIMITS` i limiti.
- **Taverna** (percorso `#pts` / `#pps`): schede `[data-scv="lib"|"paste"]`, eroe `#schero` (`a:<archetipo>` o
  `r:<personaggio>`), card `#scg [data-sc]`, anteprima `#scp` con `#scgo` («📜 Inizia dalla Scena 1»); copione personale
  `#sctitle` + `#sctext`, anteprima `#scprev`, `#scsample`, `#scimp`. Avvio con `UI.startScript(module)`: regia `ai_full`,
  `cfg.tono` dal modulo e introduzione della Scena 1 subito in cronaca (nessuna attesa dell'IA, vale anche senza chiave).
- **Stato** `game.scriptCampaign` `{ module, currentSceneIndex, completedScenes, ended, strictScript }`
  (`Core.cleanScriptCampaign`, `Core.cleanScriptProgress`): il modulo è dato non fidato e si ripulisce campo per campo.
  È **privato del Master**: mai in `js/net/sync.js`; `applyState` lo elimina dalla partita remota (non esiste nemmeno
  vuoto). L'istantanea di «Rigenera» porta l'avanzamento in `snap.mem.sc`.
- **Motore** `js/ai/script.js` (dopo `js/ai/director.js`): `AI.scriptActive`, `currentScene`, `nextScene`,
  `narrateSceneIntro` (pubblica `**titolo**` + `readAloud`, senza emoji in testa per il capolettera), `gotoScene`,
  `advanceScene`, `previousScene`, `scriptPromptBlock`, `parseScriptText`, `startSceneEncounter` (mappa dell'ambiente +
  `Engine.applyNarration`, quindi fase d'iniziativa come al §6). Evento `script`.
- **Prompt**: con un copione `AI.systemPromptStatic` aggiunge in fondo `AI.scriptPromptBlock()` (regole, sinossi,
  riassunto delle scene concluse e tutti i dettagli della **sola** scena corrente: le scene future non partono mai verso il
  modello); `AI.directionStateBlock` non chiede di inventare la scheda segreta.
- **Avanzamento**: il Narratore scrive `[AVANZA_SCENA]` nel blocco `<regia>`; `AI.splitDirection` sposta nel piano anche il
  tag scritto per sbaglio nel testo, quindi non arriva mai a cronaca, registro, streaming, voce o dispositivi. In `reply`
  (`js/ui/render-chat.js`) l'introduzione della scena successiva si accoda alla **stessa** risposta (una voce di registro:
  «Rigenera» annulla anche il cambio di scena); all'ultima scena il copione si chiude (`ended`, riga di registro).
- **Riquadro «Copione Attivo»** (`js/ui/script-panel.js`, `UI.renderScriptPanel`): lo stesso componente in `details#scrd`
  → `#scrm` (Menu ≡ → Regia IA & Voce/Musica) e in `#gsscr` → `#scrg` (Schermo del Master, visibile solo con un Master
  umano); comandi solo con `[data-scr="prev"|"intro"|"next"|"fight"]` (nessun id dentro, per non duplicarli). Nascosto con
  `body[data-remote]`, nella Vista Giocatori (`.solo-master`) e vuoto se `game.remote`. Ogni comando ≥ 44×44px.
- **Azioni Rapide**: con un copione le 3 `quickActions` della scena corrente vengono prima delle parole della scena, tolte
  quelle già inviate dopo l'ultima introduzione (solo sul Master: i dispositivi non hanno il copione).
- **Copione personale** (`AI.parseScriptText`): scene da righe «Scena N: …», «Capitolo …», «# …» o «1. …» (senza titoli,
  un paragrafo per scena, al massimo 12); righe `Segreto:`, `PNG: nome | voce: … | atteggiamento: … | sa: …`,
  `Scontro: 3 Goblin @ grotta`, `Avanza:`, `Azioni: a; b; c`; il testo prima della prima scena è la sinossi.
- La suite è `strumenti-audit/runtime_fase8.py` (`FASE8_ONLY=taverna,avanza,copione,isolamento`); `isolamento` riusa
  `table`, `everything` e `wire` di `runtime_fase3.py`.

## 13. Fase 9: PDF completo, «0 IA» / «Regola Ferrea» e 8 Storie Pronte
- **Storie Pronte**: 8 testi originali in italiano (`author` Cronache, `inspiredBy` dichiara l'avventura gratuita da cui
  prendono spunto: nessun testo altrui riprodotto; regole e mostri dal SRD 5.1), 2 per tipologia di
  `Data.CAMPAIGN_CATEGORIES` (`oneshot` Deliano 4 scene / Miscela 4, `breve` Pecora 5 / Caveau 5, `lunga` Dannati 6 /
  Pinargento 6, `episodica` Phlan 5 / Radiceprofonda 5), ognuna con almeno 3 scontri SRD. Nella Taverna i filtri `#scf
  [data-scf]` (`tutte` + le 4 tipologie, `aria-pressed`, conteggio) e la tipologia `.sck` su ogni card (`data-cat`).
- **Fedeltà a 3 livelli** `game.cfg.fedelta` (`Data.FIDELITY_MODES`, validato in `cleanCampaign`, letto **solo** con
  `AI.fidelity()`): `libro` «0 IA — Solo Libro», `ferrea` «Regola Ferrea (0 Inventiva)» (predefinita per ogni copione e
  libro, anche senza valore salvato), `adattiva` «Regia Adattiva» (unica senza copione). Si sceglie in `#scmode` prima di
  iniziare e in `#fdl [data-fdl]` (Menu ≡ → Regia IA, `.solo-master`, nascosto con `body[data-remote]`) con `AI.setFidelity`.
- **0 IA**: `AI.bookOnly()` fa fallire `AI.askAI` prima di ogni fetch (Narratore, Opzioni, archivista, trama…) e
  `UI.hasProvider()` è falso in partita, quindi risponde il Narratore offline anche con una chiave salvata. Ogni nuova
  chiamata all'IA deve passare da `AI.askAI`.
- **Regola Ferrea**: `Data.IRON_RULES` si aggiunge a `Data.SCRIPT_RULES` in `AI.scriptPromptBlock` e `reply` usa
  `AI.fidelityTemperature()` (`Data.IRON_TEMPERATURE` = 0.15). Al modello va **solo** la scena / il capitolo attivo
  (`AI_CHAPTER_MAX` caratteri), mai il libro intero.
- **Libro** (`js/engine/pdf-importer.js`, dopo `js/engine/map.js`): `Engine.readBook(file, { onProgress })` legge .pdf (PDF.js,
  `isEvalSupported:false`; senza la libreria il lettore interno `Engine.parseSimplePdf`, FlateDecode con
  `DecompressionStream`), .txt e .md; `Engine.splitBook` divide in capitoli dai titoli (Capitolo/Chapter/Atto/Act/Scena/
  Scene/Parte, titoli numerati, corpo ≥ 1,3× il testo, `#` del Markdown; le righe d'indice con i puntini si scartano, la
  sillabazione a fine riga si ricompone) o, senza titoli, a blocchi da `CHUNK_CHARS` (~3.500) a fine paragrafo.
  `Engine.bookModule` ne fa un modulo `id: 'libro'` con `book` {name, kind, pages, parser} e scene `cap1…` con `text`,
  `pageStart`, `pageEnd` (limiti in `Data.SCRIPT_LIMITS`, ripuliti da `Core.cleanScriptModule`): naviga, avanza e si isola
  come un copione (§12). Taverna: scheda `#sctf` → `#scpdf` (`#pdff`, barra `#pdfbar` con `#pdfp` / `#pdfst`, risultato
  `#pdfres` con `#pdft`, `#pdfch`, `#pdfl`, `#pdfgo`).
- **Navigatore Capitoli** dentro «Copione Attivo» (`UI.renderScriptPanel`, senza id): tendina `[data-scrsel]` («Cap. N •
  Pag. a-b — titolo»; per le storie il titolo della scena), anteprima `[data-scrpv]` (testo vero del capitolo / readAloud),
  `[data-scr="intro"]` = «📜 Pubblica Selezione / Intro in Cronaca»: pubblica il brano selezionato nell'anteprima
  (`AI.publishExcerpt`, letto già al `pointerdown`) o l'inizio del capitolo. Cambiare capitolo non pubblica nulla.
- **Isolamento**: libro, capitoli, pagine, nome del file e `cfg.fedelta` restano sul Master (`scriptCampaign` e `cfg` non sono
  in `js/net/sync.js`); ai dispositivi arriva solo ciò che il Master pubblica in cronaca.
- La suite è `strumenti-audit/runtime_fase9.py` (`FASE9_ONLY=libreria,pdf,fedelta,isolamento`): il PDF di prova (7 pagine,
  indice, capitoli, sillabazione) lo genera il test; `isolamento` riusa `table`, `everything` e `wire` di `runtime_fase3.py`.

## 14. Fase 10: Rebranding «GRIMORIO» e rinnovamento cinematografico, sonoro e interattivo
- **Marchio**: il prodotto si chiama **GRIMORIO** (`js/core/brand.js`, `Core.APP_BRAND`, con `Core.applyBrand`); cartella, repository, namespace
  `window.Cronache`, id e chiavi `localStorage` esistenti **non** si rinominano (GitHub Pages e salvataggi). Le nuove chiavi
  di preferenza usano il prefisso `grimorio_` (`grimorio_dadi3d`, `grimorio_suono`, `grimorio_scena`).
- **Nessuna risorsa esterna**: grafica solo Canvas/SVG/gradienti CSS, audio solo Web Audio API sintetizzato, niente font,
  immagini o suoni scaricati. Ogni animazione rispetta `prefers-reduced-motion` (versione ferma) e si sospende con la scheda
  nascosta (`visibilitychange`) o fuori vista (`IntersectionObserver`). I canvas leggono i colori del tema solo con
  `Core.themeRgb` (con `Core.mixRgb` / `Core.rgbaCss`, `js/core/utils.js`).
- **Home cinematografica** (`js/ui/home-fx.js`, 10A): 4 portali sulla Taverna, Storia in evidenza `#hfeat`. **Auto-retry
  silenzioso** in `AI.askAI` (`AI.isTransient`, `AI.retryCount`, `AI.friendlyError`): mai messaggi tecnici al giocatore.
- **Dadi 3D** (`js/ui/dice-3d.js`, `UI.Dice3D`, overlay `#d3d`, interruttore `#d3dt` nel Menu ≡ → Impostazioni): poliedri
  d4–d20 che atterrano sulla faccia vera, sequenza in 3 tempi (dado → bonus di `Engine.d20Info` → verdetto con NAT 20/1).
  `Engine.showDice` emette sempre `diceShow` `{dice, label, res, info}`; `info.pg` marca i tiri dei personaggi.
- **Sound Engine** (`js/engine/sound-engine.js`, `Engine.SoundEngine`, pannello `#sed` → `#sep`): 6 paesaggi sonori con
  dissolvenza, auto «battaglia» negli scontri, effetti dell'interfaccia. **Voce**: 6 profili (`Data.PRESETS`, vecchi id in
  `LEGACY_PRESETS`), velocità fino a 2.0x (§10).
- **Palco della scena** (`js/ui/scene-stage.js`, `UI.SceneStage`, `#stage` tra `#cbn` e `#log`): 8 biomi Canvas (taverna,
  foresta, cripta, montagna, corte, porto, battaglia, arcano) con parallasse, tremolio e particelle; il bioma viene dal
  luogo nuovo o dall'ultima parola-chiave della narrazione (nel dubbio resta quello di prima), «battaglia» durante uno
  scontro. Comprimi/espandi `[data-stage=toggle]` (e `#stgm` nel Menu ≡ su telefono, dove compresso non occupa righe).
  «✦ Illustra» (`[data-stage=illustra]`) solo con un provider e fuori da «0 IA»: `AI.askAI` in JSON, composizione ripulita
  (bioma, ora, meteo, elementi da un elenco fisso, titolo senza HTML), mai bloccante.
- **Dialoghi dei PNG** (`UI.npcSpeaker`, `UI.npcCardHtml`, `UI.npcPortrait` in `js/ui/codex.js`): card `.npcd` solo quando
  una battuta tra virgolette ha accanto il nome di un PNG noto e un verbo di parola; mai un PG; l'atteggiamento solo sul Master.
- **Mappa del Mondo** (`js/ui/world-map.js`, `UI.WorldMap`, interruttore `#wmw` / `#wmt` in `#mpan`): pergamena SVG con
  segnaposto `[data-wmpin]` dalle scene del copione (solo Master) e dai luoghi del Codex; «🧭 Viaggia» passa da
  `UI.sendAction`, «📜 Vai alla scena» da `AI.gotoScene`. Uno scontro riporta alla Scacchiera Tattica.
- **Paper-doll** (`render-sheet.js`, `.pd`): 7 slot `[data-pd]` sincronizzati con l'inventario; si equipaggia con gli stessi
  `[data-inveq]` / `[data-invuse]`. **Aspetto Fisico** in archetipi, wizard e scheda, nel contesto del Narratore dal 1° turno.
- **Codex Vivo** (`js/ui/codex.js`, `UI.Codex`, dialogo `#cxd`, aperto da ogni `[data-codex]`): Persone, Luoghi, Missioni,
  Oggetti con ricerca `#cxq`; si costruisce **solo** dalla narrazione pubblica (`Net.publicNarration` + `AI.extractStory`),
  mai da `storyMemory`, `secretPlot` o note del Master.
- **Schermo Tavolo TV** (`js/ui/table-tv.js`, `UI.TableTv`): con `body[data-remote="display"]` palco grande sempre aperto,
  cronaca a caratteri grandi, iniziativa su una riga senza comandi, banner `#tvnpc` della battuta del PNG. **Dado
  condiviso**: il Master manda `DICE` (costruito campo per campo in `diceMessage`, `js/net/sync.js`) solo per i tiri dei
  personaggi: dadi, etichetta, bonus, totale, CD di prove e TS, esito degli attacchi **senza la CA**; mai i tiri del Narratore.
  In ricezione passa dallo stesso filtro ed emette `remoteDice`: lo Schermo Tavolo lo mostra sempre come d20 gigante (fermo
  con movimento ridotto), un Giocatore solo con i Dadi 3D accesi.
- **Isolamento invariato**: `secretPlot`, `clocks`, `scriptCampaign` (con `dmNotes`, libro e PDF), `storyMemory` e i blocchi
  `<regia>` restano solo sul Master.
- La suite è `strumenti-audit/runtime_fase10.py` (`FASE10_ONLY=home,dadi,suono,scena,mondo,tavolo,layout,retry`): `tavolo`
  riusa `table`, `everything` e `wire` di `runtime_fase3.py`; `layout` prova 390×844, 768×1024, 1024×768 e 1440×900
  (nessuno sbordo, nessuna sovrapposizione, comandi ≥ 44×44px).

## 15. Protocollo di Lavoro Snellito (Fase 11+)
- **Un solo micro-intervento per prompt**: niente mega-prompt multi-fase.
- **Test a due velocità**: `python strumenti-audit/smoke_check.py` (~7 s) a ogni micro-step intermedio;
  `python strumenti-audit/audit_progetto.py` completo prima di rilasciare una milestone o una serata di beta al tavolo.
  Il §7 resta valido per le milestone.
- **Direzione architetturale Fase 11**: storage dietro uno `storageAdapter` (IndexedDB), rete P2P dietro un `netAdapter`
  (sull'interfaccia di `js/net/transport.js`, con `js/net/sync.js` unico filtro di ciò che viaggia), chiamate IA dietro un
  `aiAdapter` (testo e TTS, con `AI.askAI` come facciata), una **costante unica di versione app**. Punto di partenza:
  `docs/inventario-pre-fase11.md`.
- **Sicurezza e budget €0**: solo percorsi relativi, CSP con `'self'`, zero CDN e zero backend a pagamento, isolamento
  totale dei segreti del Master (`dmNotes`, `secretPlot`, `clocks`, PDF / libro, chiavi API) anche nei futuri report
  diagnostici: lì solo nomi di chiavi e di campi, mai i valori.
- **Igiene Git**: `git status` pulito, un commit atomico e `git push origin master` al termine di ogni micro-step.

## 16. Fase 11B: versione unica, storageAdapter, Backup & Ripristino, Wake Lock
- **Versione**: `APP_VERSION` in `js/core/brand.js` è l'**unica** costante di versione (`Core.APP_VERSION` =
  `Core.APP_BRAND.version`, oggi `11.0.0-beta.1`); si mostra con `[data-brand="version"]` (`#appver`, Menu ≡ →
  Impostazioni & Esporta) e la usano backup, futuro Service Worker e «Segnala problema». `index.html` ha
  `<meta name="robots" content="noindex, nofollow">` fino al lancio pubblico.
- **`Core.storage`** (`js/core/storage-adapter.js`, dopo `db.js`, prima di `state.js`): unica porta verso `camps` / `pgs` /
  `kv` (IndexedDB `cronache` v1, schema **invariato**), preferenze `prefs.get|set|del` (anche `Core.store` passa da qui:
  quota piena o storage bloccato → avviso in italiano, valore in memoria), `estimate()` / `persist()` (null se assenti).
  Il codice nuovo usa `Core.storage`, mai `Core.CronacheDB` (resta il motore). `freeze()` blocca ogni scrittura durante un
  ripristino. Il contratto è in testa al file: un adapter cloud sostituisce solo quel modulo.
- **Backup completo** (`js/core/backup.js`, `Core.Backup`; comandi `#bkexp` / `#bkimp` → `#bkfile`, spazio `#stqt`,
  `#stpers` in `js/ui/backup-panel.js`): file `grimorio-backup-AAAA-MM-GG.json` con `format: "grimorio-backup"`,
  `schemaVersion: 1`, `appVersion`, `exportedAt`, `db { camps, pgs, kv }`, `prefs` (`Core.Backup.PREF_KEYS` + `cr_cfg` /
  `cr_voce` ridotte all'elenco chiuso `CFG_FIELDS` / `VOICE_FIELDS`). **Mai** chiavi API (`key`, `elKey`, URL con
  credenziali) né `sessionStorage`. Ripristino: `validate` completo prima di scrivere, conferma con riepilogo, una
  transazione + verifica, chiavi API locali conservate, rollback su errore, poi ricarica. Una nuova preferenza in
  `localStorage` va aggiunta a `PREF_KEYS` (se non è segreta). `#bak` e «Importa file» usano le stesse funzioni.
- **Wake Lock** (`js/core/wake-lock.js`, `Core.WakeLock`, interruttore `#wlt`, chiave `grimorio_wakelock`, attivo di
  default): solo in partita e a scheda visibile, rilasciato in Home; senza `navigator.wakeLock` solo una nota.
- La verifica è `strumenti-audit/check_fase11b.py` (separata da `smoke_check.py`).

## 17. Fase 11D: app installabile, Service Worker prudente e font locali
- **Manifest statico** `manifest.webmanifest` (`start_url` e `scope` `"./"`, icone relative) e **icone PNG** in
  `assets/icons/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon-180.png`, dall'emblema di
  `Core.APP_BRAND` su `--bg`); collegati in `index.html` con percorsi `./…`. Niente più manifest o icone generati in JS.
- **Font locali**: `css/fonts.css` (`@font-face` relativi, `font-display: swap`) con i `.woff2` latin + latin-ext di
  Cinzel 600/700, Cormorant Garamond 500/600, Figtree 400/600 in `assets/fonts/` (licenza `OFL.txt`). Zero CDN: la CSP ha
  `style-src 'self' file: 'unsafe-inline'`, `font-src 'self' file:`, `manifest-src 'self' data:`, `worker-src 'self'`.
- **`sw.js`** (radice dell'app, non è uno `<script>` della pagina): `SW_VERSION` = `APP_VERSION` di `js/core/brand.js`
  (si cambiano **insieme**: lo controlla `verifica.py`), cache `grimorio-v<versione>`, `PRECACHE` = app shell (ogni file
  di `index.html`, manifest, icone, font). **Ogni nuovo script, foglio di stile o asset caricato all'avvio va aggiunto a
  `PRECACHE`** (`verifica.py` segnala quelli mancanti e i file inesistenti). PDF.js resta fuori: cache-first al primo uso.
  Niente `skipWaiting` automatico; fetch solo GET dello stesso sito (provider IA, ElevenLabs, PeerJS mai intercettati),
  network-first per HTML/JS/CSS/JSON/manifest, cache-first per font, icone e `vendor/`.
- **`js/core/pwa.js`** (`Core.Pwa`, dopo `js/ui/app.js`): registra `./sw.js` solo su `https:` o `localhost` /
  `127.0.0.1` (su `file://` nulla), banner `#pwaup` («Aggiorna» `#pwago` → `SKIP_WAITING` e ricarica solo al
  `controllerchange`, rinviata se `UI.busy`, `Engine.rolling` o salvataggi in sospeso; «Dopo» `#pwalater`), pulsante
  `#pwai` «Installa GRIMORIO» solo dopo `beforeinstallprompt` e nota iOS `#pwaios` (Menu ≡ → Impostazioni & Esporta).
- La verifica è `strumenti-audit/check_fase11d.py` (server HTTP locale, sottocartella e radice `/`, offline reale).

## 18. Revisione Critica del Diff (Obbligatoria prima di ogni Commit)
Prima di **ogni** commit si rilegge il proprio `git diff` (`git diff --stat` + ispezione riga per riga) con questa checklist:
1. **Segreti & Isolamento Master:** nessun campo sensibile (`dmNotes`, `secretPlot`, `clocks`, `scriptCampaign`, PDF,
   chiavi API) può trapelare verso `client`, `display`, backup o log.
2. **CSP & Zero CDN:** solo percorsi relativi (`./...`), zero nuovi CDN/domini esterni, parità tra `Core.APP_VERSION` e
   `SW_VERSION` in `sw.js`.
3. **UI & Temi:** zero nuovi colori esadecimali fissi fuori da `css/theme.css` (canvas sempre via `Core.themeRgb`), target
   touch `>= 44px` e zero overflow su `390x844`.
4. **Pulizia incrementale & Fine riga:** nessun codice morto, listener duplicato o `console.log` dimenticato; rispettare
   CRLF/LF originali e non toccare `vendor/` fuori necessità.
5. **Test a due velocità:** `verifica.py` + `smoke_check.py` + check del micro-step ad ogni intervento (`audit_progetto.py`
   completo alle milestone).

## 19. Fase 11E: adapter, diagnostica e chiusura della Fase 11 (`v11.0-beta.1`)
- **Tre adapter, un contratto ciascuno** (chi li usa non sa cosa c'è dietro; il contratto completo è in testa a ogni file):
  - `storageAdapter` = `Core.storage` (`js/core/storage-adapter.js`, §16): archivi `camps` / `pgs` / `kv`, preferenze, spazio.
  - `aiAdapter` = `AI.adapter` (`js/ai/adapter.js`, prima di `js/media/voice.js`): facciata `complete(sys, msgs, opts)` (=
    `AI.askAI`), `listModels(provider)`, `synthesizeSpeech({ engine: 'gemini' | 'eleven', text, signal, previousText })`
    (= `Media.VoceBardo.synthesize`); trasporto `request({ kind: 'text' | 'models' | 'tts', service: 'gemini' | 'openai' |
    'locale' | 'elevenlabs', url, method, headers, body, signal }) → Response`, sostituibile (es. un proxy backend) con
    `setTransport({ name, request(req, fallback) })` e ripristinabile con `setTransport(null)`. Contiene l'**unico
    `fetch()`** dell'app: un nuovo provider o motore vocale chiama `AI.adapter.request`, mai `fetch`. Le richieste
    `locale` (AI sul PC) passano sempre dal predefinito. Rotazione, auto-retry, «0 IA», Regola Ferrea e timeout restano in
    `js/ai/client.js`.
  - `netAdapter` = `Net.adapter` (`js/net/adapter.js`, tra `js/net/transport.js` e `js/net/lobby.js`): `open(opts)` con
    l'interfaccia dei trasporti di §4 (controlla `{ kind, send, close }`), `use(t)` / `use(null)` (predefinito
    `Net.autoTransport`), `name`, `custom`. `Net.setTransport` è il suo alias; `js/net/sync.js` resta l'unico filtro.
- **Chiavi API**: `Core.cleanApiKey` (`js/core/utils.js`) toglie spazi, a capo, tabulazioni e caratteri invisibili al
  salvataggio, al caricamento e prima di ogni invio. I campi `[data-f=key]` e `[data-vo=elkey]` sono `type="password"` con
  `autocomplete="new-password"`, `autocapitalize="off"`, `autocorrect="off"`, `spellcheck="false"`: ogni nuovo campo per una
  chiave fa lo stesso.
- **Diagnostica** (`js/core/diagnostics.js`, `Core.Diagnostics`, nel `<head>` dopo `js/ui/theme-customizer.js`): registro
  **solo in memoria** (al massimo 30 voci) di `error` / `unhandledrejection` e di `note(kind, { op, service, status, type })`
  degli adapter (elenco chiuso di campi: mai URL, intestazioni, corpi o testi dei provider). `redact(testo)` è la
  sanitizzazione unica: chiavi del dispositivo (stesse fonti dell'ultima barriera di `js/core/backup.js`), stringhe simili a
  chiavi, URL ridotti all'origine o al percorso relativo, percorsi del disco, codici stanza, e-mail, nomi della partita,
  testo tra virgolette e frammenti di testo della partita. `report()` compone un elenco chiuso di campi tecnici e ripassa
  tutto da `redact`.
- **«🐞 Segnala problema»** (`#rpb` accanto a `#appver`, Menu ≡ → Impostazioni & Esporta; dialogo `#rpd` con anteprima
  `#rpp` in sola lettura, `#rpcopy`, `#rpdl` → `grimorio-report-AAAA-MM-GG.txt`, stato `#rpst`; comandi in
  `js/ui/backup-panel.js`, `UI.openReport`): copia o scarica esattamente l'anteprima, nessun invio automatico. Nel report
  **mai** chiavi, `dmNotes`, `secretPlot`, `clocks`, `regiaPlan`, `scriptCampaign`, testo o nome dei PDF, cronaca, note,
  nomi, titoli, `sessionStorage`, codici stanza o URL con query. Un nuovo campo entra solo se tecnico e non identificante.
- **Fuoco della mappa**: `mapOpen` (`js/ui/render-map.js`) affida al cassetto il primo comando visibile
  (`#mtab [data-mt=mappa]`, `#cbn [data-vsmap]`, `#sbt`, `#cmenu`), mai `#mapb` (solo stato nel DOM fino alla 11F).
- **Strumenti**: la catena storica `audit_cronache.py` (+ `compare_js.js`, `compare_css.js`, `cascade_check.py`) è in
  `strumenti-audit/archivio/` (vedi il suo README); `strumenti-audit/gen_icons.py` rigenera le icone di §17.
- La verifica è `strumenti-audit/check_fase11e.py`. La Fase 11 si chiude con il tag `v11.0-beta.1` (`APP_VERSION` e
  `SW_VERSION` restano `11.0.0-beta.1`).
