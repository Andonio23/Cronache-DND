/* =====================================================================================
   GRIMORIO — js/net/adapter.js (Fase 11E): netAdapter, il ponte tra la lobby e il trasporto di rete
   Esposto come Net.adapter. Si carica dopo js/net/transport.js e prima di js/net/lobby.js, che apre OGNI
   collegamento da qui: un futuro trasporto Realtime/WebSocket si collega sostituendo solo il trasporto registrato,
   senza toccare js/net/lobby.js né js/net/sync.js (che resta l'UNICO filtro di ciò che viaggia: segreti del Master,
   nebbia e PF dei mostri non arrivano mai fin qui).

   CONTRATTO (è l'interfaccia di sempre dei trasporti, vedi js/net/transport.js):
     transport = { name, open({ code, id, isHost, onMessage(da, msg), onDown(), onStatus(testo) })
                   → Promise<{ kind, send(a, msg), close() }> }
     Net.adapter.open(opts)   apre il collegamento con il trasporto attivo e controlla che rispetti il contratto
     Net.adapter.use(t)       registra un trasporto; use(null) torna al predefinito (Net.autoTransport: schede dello
                              stesso browser + WebRTC con PeerJS)
     Net.adapter.name         nome del trasporto attivo; Net.adapter.custom → vero se non è il predefinito
   Net.setTransport (js/net/lobby.js, usato dai test) è solo un alias di Net.adapter.use.
   Diagnostica: un'apertura fallita lascia in Core.Diagnostics solo il tipo d'errore (mai codice stanza o messaggi).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Net } = C;

let injected = null;
const active = () => injected || Net.autoTransport;

function use(next) {
  if (next === null || next === undefined) {
    injected = null;
    return active().name;
  }
  if (!next || typeof next.open !== 'function')
    throw new TypeError('netAdapter: un trasporto deve offrire open(opts) → Promise<{ kind, send, close }>');
  injected = next;
  return active().name;
}

const ERROR_TYPES = /^[a-z][a-z-]{1,30}$/;
function noteFailure(err) {
  try {
    const type = err && typeof err.type === 'string' && ERROR_TYPES.test(err.type) ? err.type : 'collegamento non riuscito';
    if (Core.Diagnostics) Core.Diagnostics.note('rete', { op: 'open', service: 'rete', type });
  } catch (noteErr) {}
}

async function open(opts) {
  let link;
  try {
    link = await active().open(opts);
  } catch (err) {
    noteFailure(err);
    throw err;
  }
  if (!link || typeof link.send !== 'function' || typeof link.close !== 'function') {
    const err = new TypeError('netAdapter: il trasporto non ha restituito { kind, send, close }');
    noteFailure(err);
    throw err;
  }
  return link;
}

/* ----- esportazione nel namespace ----- */
Net.adapter = Object.freeze({
  open,
  use,
  get name() {
    return String(active().name || 'personalizzato');
  },
  get custom() {
    return !!injected;
  }
});
})(window.Cronache);
