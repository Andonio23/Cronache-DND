# CLAUDE.md — Regole architetturali inderogabili

Repository: `Cronache-DND/` (l'app) + `strumenti-audit/` (verifiche automatiche).

## 1. Namespace unico
- Tutto il codice pubblica su **un solo oggetto globale**: `window.Cronache` (layer `Core`, `Data`, `Engine`, `AI`, `Media`, `UI`).
- La comunicazione tra moduli passa da **`Cronache.Events`** (`on` / `emit`), mai da nuovi globali o `EventTarget` paralleli.
- Lo **stato condiviso** (`game`, `roster`, `providers`, `busy`, …) è esposto solo tramite **getter/setter** sul namespace: mai copiarlo per valore, mai destrutturarlo in modo da "congelarlo".
- Nuovi script: caricati in `index.html` nell'ordine giusto (ogni accesso al namespace durante il caricamento deve puntare a proprietà già definite da uno script precedente).

## 2. Portabilità 100% offline via `file://`
- `index.html` deve funzionare aperto con doppio clic (`file://`), senza server né build.
- **ZERO** `import` / `export`, **ZERO** `import()` dinamico, **ZERO** `type="module"`.
- **ZERO** percorsi assoluti `/…` in `src`, `href`, `url()` o template JS: solo percorsi relativi.
- Nessun attributo inline `on*="…"` e nessuno script inline (la CSP lo vieta).
- `fetch()` solo verso API remote dei provider (o AI locale su `localhost`/`127.0.0.1`), mai verso file locali.

## 3. Estetica "Grimorio a lume di candela"
- Font: **Cinzel** (titoli), **Cormorant Garamond** (narrazione), **Figtree** (interfaccia).
- Palette scura, toni pergamena, filetti dorati: usare le variabili CSS esistenti in `css/theme.css`.
- Ogni nuova UI deve riusare classi/componenti esistenti (`css/components.css`) e restare coerente.

## 4. Pipeline a checkpoint (obbligatoria)
Dopo **OGNI** checkpoint, dalla root del repository:

    python Cronache-DND/verifica.py
    python strumenti-audit/audit_progetto.py

(l'audit include i test headless Playwright: avvio, partita simulata, Mappa Tattica, Fase 1 e successive;
report e screenshot in `strumenti-audit/report/`, esclusa da git). Funziona anche su Windows (modalità UTF-8
forzata). Ogni nuova funzione va coperta da un test headless aggiunto al Punto 4 di `audit_progetto.py`. Risolvere **ogni** errore fino a **0 errori**, poi:

    git add . && git commit -m "..."

prima di passare al checkpoint successivo.
