/* =====================================================================================
   CRONACHE — js/core/namespace.js
   Primo file da caricare: crea l'unico namespace globale window.Cronache e il piccolo
   bus di eventi (Events.on / Events.off / Events.emit) con cui i moduli comunicano
   senza conoscersi. Sostituisce l'AppBus (EventTarget) del file originale: dove prima
   c'era AppBus.dispatchEvent(new Event('state')) ora c'è Cronache.Events.emit('state'),
   e dove c'era AppBus.addEventListener('state', fn) ora c'è Cronache.Events.on('state', fn).

   Nessun import/export: funziona aprendo index.html direttamente via file://.
   ===================================================================================== */
(function (global) {
  'use strict';

  /* eventi registrati: nome evento → lista di funzioni in ascolto */
  const listeners = Object.create(null);

  const Events = {
    /* ascolta un evento; restituisce una funzione che annulla l'ascolto */
    on(name, handler) {
      if (typeof handler !== 'function') throw new TypeError('Cronache.Events.on: handler non valido per "' + name + '"');
      (listeners[name] || (listeners[name] = [])).push(handler);
      return () => Events.off(name, handler);
    },
    /* smette di ascoltare; senza handler rimuove tutti gli ascoltatori di quell'evento */
    off(name, handler) {
      const list = listeners[name];
      if (!list) return;
      if (handler === undefined) {
        delete listeners[name];
        return;
      }
      const index = list.indexOf(handler);
      if (index >= 0) list.splice(index, 1);
      if (!list.length) delete listeners[name];
    },
    /* emette un evento: un ascoltatore che lancia un errore non blocca gli altri */
    emit(name, detail) {
      const list = listeners[name];
      if (!list) return;
      for (const handler of list.slice()) {
        try {
          handler(detail);
        } catch (err) {
          console.error('Cronache.Events: errore in un ascoltatore di "' + name + '"', err);
        }
      }
    }
  };

  /* se il file venisse caricato due volte, non si azzera ciò che i moduli hanno già registrato */
  const existing = global.Cronache || {};
  global.Cronache = {
    Data: existing.Data || {},
    Core: existing.Core || {},
    Engine: existing.Engine || {},
    Media: existing.Media || {},
    AI: existing.AI || {},
    UI: existing.UI || {},
    Net: existing.Net || {},
    Events: existing.Events || Events
  };
})(window);
