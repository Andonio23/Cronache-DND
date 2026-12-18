# Archivio degli strumenti di audit (storico)

Archiviati nella Fase 11E. Nessuno script attivo li richiama: `audit_progetto.py`, `smoke_check.py`,
`check_fase11b.py`, `check_fase11d.py`, `check_fase11e.py` e `Cronache-DND/verifica.py` non li usano.

| File | A cosa serviva |
|---|---|
| `audit_cronache.py` | confronto 1:1 del progetto con il file unico originale `cronache.html` (Fase 1, vedi `docs/AUDIT.md`) |
| `compare_js.js` | dichiarazioni JS del progetto contro quelle dell'originale (usato solo da `audit_cronache.py`) |
| `compare_css.js` | regole CSS del progetto contro quelle dell'originale (usato solo da `audit_cronache.py`) |
| `cascade_check.py` | stili calcolati del progetto contro l'originale (usato solo da `audit_cronache.py`) |

Perché sono qui: richiedono il file unico originale `cronache.html`, che non è nel repository, e dopo la Mappa Tattica il
progetto non è più una copia 1:1 di quel file (il confronto segnalerebbe per definizione ogni funzione nuova).

Per rieseguirli (solo con `cronache.html` a disposizione) vanno riportati in `strumenti-audit/`, accanto a
`jsdecl.js`, `dom_check.py`, `runtime_*.py` e `node_modules/` da cui dipendono:

    git mv strumenti-audit/archivio/*.py strumenti-audit/archivio/*.js strumenti-audit/
    python strumenti-audit/audit_cronache.py Cronache-DND percorso/di/cronache.html strumenti-audit/report
