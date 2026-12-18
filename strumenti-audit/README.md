# Strumenti di audit

Rieseguono i 5 controlli descritti in `docs/AUDIT.md` (spostato fuori dalla cartella pubblicata nella Fase 11D).

## Strategia a due velocità (Fase 11+)

- **Veloce (a ogni micro-step):** `python strumenti-audit/smoke_check.py` — `verifica.py` più una sola sessione
  Chromium headless via `file://` (Home GRIMORIO senza errori, portali, Avventura Rapida, un'azione in cronaca, un d20,
  Menu ≡ aperto e chiuso, nessuno sbordo a 390×844) e controllo che `git status` non cambi. Circa 7 secondi, nessun file
  scritto, codice di uscita 0 solo con 0 errori.
- **Check del micro-step (a parte):** `python strumenti-audit/check_fase11b.py` (storage, backup, Wake Lock),
  `python strumenti-audit/check_fase11d.py` (app installabile su un server HTTP locale: manifest e icone, Service Worker,
  precache senza PDF.js, offline reale, banner di aggiornamento a 390×844, zero richieste esterne, parità di versione) e
  `python strumenti-audit/check_fase11e.py` (aiAdapter e netAdapter con trasporti sostitutivi, chiavi API ripulite,
  «Segnala problema» senza segreti, fuoco del cassetto della mappa, 390×844).
- **Icone dell'app:** `python strumenti-audit/gen_icons.py` rigenera i PNG di `Cronache-DND/assets/icons/`
  dall'emblema `Core.APP_BRAND.crestSvg` (solo quando l'emblema cambia; non fa parte dei controlli).
- **Completa (a fine milestone / prima di una beta al tavolo):** `python strumenti-audit/audit_progetto.py` — tutti i
  controlli statici e tutte le suite runtime descritte qui sotto.

Preparazione (una volta sola, in questa cartella):

    npm install
    pip install playwright
    python -m playwright install chromium

## Audit storico rispetto al file originale (archiviato)

Il confronto 1:1 con il file unico originale (`audit_cronache.py`, con `compare_js.js`, `compare_css.js` e
`cascade_check.py`) è in `archivio/` dalla Fase 11E: richiede `cronache.html`, che non è nel repository, e dopo la Mappa
Tattica segnalerebbe per definizione ogni funzione nuova. Come rieseguirlo è spiegato in `archivio/README.md`.

## Audit del progetto (dopo nuove funzioni)

Per verificare il progetto così com'è:

    python audit_progetto.py ../Cronache-DND report

Senza argomenti (`python strumenti-audit/audit_progetto.py` dalla radice del repository) usa `../Cronache-DND` e scrive i report in `strumenti-audit/report/`. Su Windows lo script si rilancia da solo in modalità UTF-8 di Python e avvia ESLint tramite node.

Esegue `verifica.py` e i punti 2, 3, 4 e 5 sul solo progetto. Il punto 4 comprende anche le simulazioni della mappa (`runtime_mappa.py`), della Fase 1 (`runtime_fase1.py`) e della Fase 2 (`runtime_fase2.py`: regie, Vista Master/Giocatori con PIN, editor mappa, nebbia di guerra, Schermo del Master, Suggeritore e Gobbo) della barra laterale ridimensionabile (`runtime_aside.py`) e della Fase 3 multigiocatore (`runtime_fase3.py`: Master, Giocatore e Schermo Tavolo in tre contesti Chromium isolati collegati da un trasporto iniettato, senza rete: isolamento dei segreti, sync nei due versi, permessi, ricarica e chiusura della stanza) e della Fase 4 UX/UI (`runtime_fase4.py`: Home «Taverna» con i tre percorsi e gli 8 Archetipi, Avventura Rapida in meno di 3 clic, Vista Storia / Tavolo Completo, Azioni Rapide Contestuali, scheda a un clic, badge NAT 20 / NAT 1, Tour Guidato, smartphone 390×844 con barra a schede inferiore) e della Fase 5 (`runtime_fase5.py`: su 390×844 e 1440×900 intestazione a una riga senza comandi doppi e Menu ≡, cronaca ampia anche in combattimento con la barra tattica unica `#cbn`, chip senza tagli, 🎲 Tiro rapido, scheda «Eroe» a card, Mappa con barra d'iniziativa orizzontale) e della Fase 6 (`runtime_fase6.py`: velocità della voce del Narratore con preset, prova e persistenza; temi atmosferici, colori su misura e trame di sfondo in CSS puro applicati senza lampo; Tono e Lunghezza del Narratore, memoria episodica `storyMemory` nel contesto, Narratore offline senza chiavi) e della Fase 7 (`runtime_fase7.py`: pensiero silenzioso `<regia>` tolto da cronaca, registro, streaming e voce; Orologi di Tensione, scheda segreta `secretPlot` e profili di voce dei PNG dal piano; isolamento su Master, Giocatore e Schermo Tavolo; prompt con Fail Forward e Anti-Cliché; pannello «Regia segreta» nel Menu ≡) e della Fase 8 (`runtime_fase8.py`: Campagne Pronte multi-scena e copioni personali dalla Taverna, avvio nella Scena 1 anche offline, Narratore Fedele al Copione con `[AVANZA_SCENA]` nel piano `<regia>`, riquadro «Copione Attivo» nel Menu ≡, isolamento del copione su Giocatore e Schermo Tavolo) e della Fase 9 (`runtime_fase9.py`: 8 Storie Pronte con filtri per tipologia, PDF reale generato dal test e letto da PDF.js in capitoli con i numeri di pagina, Navigatore Capitoli e pubblicazione di un brano, «0 IA — Solo Libro» senza alcuna fetch ai provider, «Regola Ferrea» a temperatura 0.15 con il solo capitolo attivo, libro assente da Giocatore e Schermo Tavolo) e della Fase 10 «GRIMORIO» (`runtime_fase10.py`: marchio e portale d'ingresso, Aspetto Fisico nel prompt, dadi 3D con sequenza in tre tempi, Sound Engine Web Audio e 6 profili voce fino a 2.0x, palco animato della scena con 8 biomi e «✦ Illustra», card di dialogo dei PNG, Mappa del Mondo, paper-doll, Codex Vivo, Schermo Tavolo TV con d20 gigante condiviso e banner del dialogo, isolamento dei segreti del Master su Giocatore e Schermo Tavolo, layout senza sbordi né sovrapposizioni e comandi da 44px a 390×844, 768×1024, 1024×768 e 1440×900, auto-retry silenzioso). Il comando scrive `report/audit-progetto.json`, `report/mappa.json`, `report/fase1.json`, `report/fase2.json`, `report/aside.json`, `report/fase3.json`, `report/fase4.json`, `report/fase5.json`, `report/fase6.json`, `report/fase7.json`, `report/fase8.json`, `report/fase9.json`, `report/fase10.json` e gli screenshot in `report/screenshot-mappa/`, `report/screenshot-fase1/`, `report/screenshot-fase2/`, `report/screenshot-aside/`, `report/screenshot-fase3/`, `report/screenshot-fase4/`, `report/screenshot-fase5/`, `report/screenshot-fase6/`, `report/screenshot-fase7/`, `report/screenshot-fase8/`, `report/screenshot-fase9/` e `report/screenshot-fase10/`. Il codice di uscita è 0 se tutti i controlli danno 0 errori.

Gli script si possono eseguire anche da soli. Con `-` al posto dell'originale si prova solo il progetto:

    python runtime_mappa.py ../Cronache-DND/index.html mappa.json screenshot
    python runtime_fase1.py ../Cronache-DND/index.html fase1.json screenshot
    python runtime_fase2.py ../Cronache-DND/index.html fase2.json screenshot
    python runtime_aside.py ../Cronache-DND/index.html aside.json screenshot
    python runtime_fase3.py ../Cronache-DND/index.html fase3.json screenshot
    python runtime_regia.py ../Cronache-DND/index.html regia.json screenshot   # REGIA_ONLY=corpus per il solo parser
    python runtime_fase4.py ../Cronache-DND/index.html fase4.json screenshot   # FASE4_ONLY=home,rapida,vista,azioni,scheda,tour,mobile
    python runtime_fase5.py ../Cronache-DND/index.html fase5.json screenshot   # FASE5_ONLY=mobile,desktop
    python runtime_fase6.py ../Cronache-DND/index.html fase6.json screenshot   # FASE6_ONLY=voce,tema,regia
    python runtime_fase7.py ../Cronache-DND/index.html fase7.json screenshot   # FASE7_ONLY=pensiero,isolamento,prompt
    python runtime_fase8.py ../Cronache-DND/index.html fase8.json screenshot   # FASE8_ONLY=taverna,avanza,copione,isolamento
    python runtime_fase9.py ../Cronache-DND/index.html fase9.json screenshot   # FASE9_ONLY=libreria,pdf,fedelta,isolamento
    python runtime_fase10.py ../Cronache-DND/index.html fase10.json screenshot # FASE10_ONLY=home,dadi,suono,scena,mondo,tavolo,layout,retry
    python runtime_test.py ../Cronache-DND/index.html - avvio.json
    python runtime_play.py ../Cronache-DND/index.html - partita.json
    python dom_check.py ../Cronache-DND -
