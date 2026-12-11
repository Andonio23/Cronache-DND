# CLAUDE.md — Regole architetturali inderogabili

Repository: `Cronache-DND/` (l'app) + `strumenti-audit/` (verifiche automatiche).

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
- Librerie di terzi **copiate** in `Cronache-DND/vendor/` (con la licenza), mai da CDN. Unica: PeerJS, che definisce
  `window.Peer` (unica eccezione al namespace unico; si usa solo da `js/net/transport.js`). Gli audit sul namespace
  saltano `vendor/`.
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
