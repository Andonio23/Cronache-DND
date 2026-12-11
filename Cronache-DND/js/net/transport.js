/* =====================================================================================
   CRONACHE — js/net/transport.js
   Trasporti della lobby multigiocatore. Tutti hanno la stessa interfaccia, così sono
   intercambiabili (anche nei test, con Net.setTransport):

     trasporto.open({ code, id, isHost, onMessage(da, msg), onDown(), onStatus(testo) })
       → Promise<{ kind, send(a, msg), close() }>

   Il Master usa l'indirizzo 'host'; Giocatori e Schermi Tavolo usano il proprio id segreto.
   - broadcast: BroadcastChannel, solo tra le schede dello stesso browser (non attraversa la rete);
   - peerjs:    WebRTC P2P (vendor/peerjs.min.js); il servizio pubblico di PeerJS serve solo a
                far incontrare i due dispositivi (signaling), i dati viaggiano cifrati tra loro;
   - auto:      il predefinito, li combina.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Net } = C;
const { wait } = Core;

const PREFIX = 'cronache-dnd-';
/* tetto ai messaggi accettati: dai dispositivi (una scheda sta in poche decine di KB) e dal Master (partita intera) */
const MAX_FROM_GUEST = 400000,
  MAX_FROM_HOST = 6000000;
let PeerLib = window.Peer || null;
const setPeerLibrary = library => {
  PeerLib = library;
};

const broadcastTransport = {
  name: 'broadcast',
  open(opts) {
    if (typeof BroadcastChannel !== 'function')
      return Promise.reject(new Error('Questo browser non permette il collegamento tra schede.'));
    const me = opts.isHost ? 'host' : opts.id,
      channel = new BroadcastChannel(PREFIX + opts.code);
    channel.onmessage = event => {
      const data = event.data;
      if (data && data.to === me && typeof data.from === 'string') opts.onMessage(data.from, data.msg);
    };
    return Promise.resolve({
      kind: 'broadcast',
      send: (to, msg) => channel.postMessage({ from: me, to, msg }),
      close: () => channel.close()
    });
  }
};

function parseFrame(data, max) {
  if (typeof data !== 'string' || data.length > max) return null;
  try {
    const frame = JSON.parse(data);
    return frame && typeof frame === 'object' ? frame : null;
  } catch (err) {
    return null;
  }
}
function peerError(err) {
  const type = err && err.type;
  const text =
    type === 'peer-unavailable'
      ? 'Stanza non trovata: controlla il codice e che il Master l’abbia aperta.'
      : type === 'unavailable-id'
        ? 'Codice stanza già in uso.'
        : 'Servizio di collegamento non raggiungibile (sei offline?).';
  const error = new Error(text);
  error.type = type;
  return error;
}
/* WebRTC: il Master si registra con il codice stanza, gli altri gli aprono un canale dati */
function peerTransport(Peer) {
  const openHost = opts =>
    new Promise((resolve, reject) => {
      const peer = new Peer(PREFIX + opts.code),
        conns = new Map();
      let ready = false;
      peer.on('open', () => {
        ready = true;
        resolve({
          kind: 'webrtc',
          send(to, msg) {
            const conn = conns.get(to);
            if (conn) conn.send(JSON.stringify({ from: 'host', msg }));
          },
          close: () => peer.destroy()
        });
      });
      peer.on('connection', conn => {
        /* un canale vale per un solo dispositivo: dopo il primo messaggio non può spacciarsi per un altro */
        let bound = '';
        conn.on('data', data => {
          const frame = parseFrame(data, MAX_FROM_GUEST);
          if (!frame || typeof frame.from !== 'string' || frame.from === 'host') return;
          if (!bound) bound = frame.from;
          if (frame.from !== bound) return;
          conns.set(bound, conn);
          opts.onMessage(bound, frame.msg);
        });
        conn.on('close', () => {
          if (conns.get(bound) === conn) conns.delete(bound);
        });
      });
      peer.on('disconnected', () => {
        if (!peer.destroyed) peer.reconnect();
      });
      peer.on('error', err => {
        if (ready) return;
        peer.destroy();
        reject(peerError(err));
      });
    });
  const openGuest = opts =>
    new Promise((resolve, reject) => {
      /* suffisso casuale: dopo un refresh il servizio può ricordare per un po' l'identificativo precedente */
      const peer = new Peer(PREFIX + 'g-' + opts.id + '-' + Core.newId());
      let ready = false;
      const fail = err => {
        if (ready) return;
        ready = true;
        clearTimeout(timer);
        peer.destroy();
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error('Il Master non risponde.')), 15000);
      peer.on('error', err => fail(peerError(err)));
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + opts.code, { reliable: true });
        conn.on('data', data => {
          const frame = parseFrame(data, MAX_FROM_HOST);
          if (frame) opts.onMessage('host', frame.msg);
        });
        conn.on('close', () => opts.onDown());
        conn.on('open', () => {
          if (ready) return;
          ready = true;
          clearTimeout(timer);
          resolve({
            kind: 'webrtc',
            send: (to, msg) => conn.send(JSON.stringify({ from: opts.id, msg })),
            close: () => peer.destroy()
          });
        });
      });
    });
  return { name: 'peerjs', open: opts => (opts.isHost ? openHost(opts) : openGuest(opts)) };
}

const LOCAL_ONLY = 'Collegamento tra dispositivi non disponibile: la stanza funziona tra le schede di questo browser.';
const canUsePeer = () => !!PeerLib && navigator.onLine !== false;
/* Master: schede e WebRTC insieme; ogni risposta torna per la strada da cui è arrivata la domanda */
async function openAutoHost(opts) {
  const routes = new Map();
  let rtc = null,
    closed = false;
  const receive = getLink => (from, msg) => {
    if (msg && msg.t === 'probe') {
      getLink().send(from, { t: 'probe' });
      return;
    }
    routes.set(from, getLink);
    opts.onMessage(from, msg);
  };
  const local = await broadcastTransport.open({ ...opts, onMessage: receive(() => local) });
  const status = text => opts.onStatus && opts.onStatus(text);
  const connectPeer = async attempt => {
    try {
      const link = await peerTransport(PeerLib).open({ ...opts, onMessage: receive(() => rtc) });
      if (closed) link.close();
      else {
        rtc = link;
        status('');
      }
    } catch (err) {
      if (closed) return;
      /* subito dopo un refresh il servizio può tenere ancora occupato il codice: si riprova */
      if (err.type === 'unavailable-id' && attempt < 5) {
        await wait(3000);
        if (!closed) await connectPeer(attempt + 1);
      } else status(LOCAL_ONLY);
    }
  };
  if (canUsePeer()) connectPeer(0);
  else status(LOCAL_ONLY);
  return {
    get kind() {
      return rtc ? 'webrtc' : 'broadcast';
    },
    send(to, msg) {
      const getLink = routes.get(to),
        link = getLink && getLink();
      if (link) link.send(to, msg);
    },
    close() {
      closed = true;
      local.close();
      if (rtc) rtc.close();
    }
  };
}
/* Giocatore e Schermo Tavolo: prima si cerca il Master tra le schede, poi via WebRTC */
async function openAutoGuest(opts) {
  let found = null;
  const answered = new Promise(resolve => (found = resolve));
  const local = await broadcastTransport.open({
    ...opts,
    onMessage: (from, msg) => {
      if (msg && msg.t === 'probe') found(true);
      else opts.onMessage(from, msg);
    }
  });
  local.send('host', { t: 'probe' });
  if (await Promise.race([answered, wait(700).then(() => false)])) return local;
  if (!canUsePeer()) {
    if (opts.onStatus) opts.onStatus(LOCAL_ONLY);
    return local;
  }
  local.close();
  return peerTransport(PeerLib).open(opts);
}
const autoTransport = {
  name: 'auto',
  open: opts => (opts.isHost ? openAutoHost(opts) : openAutoGuest(opts))
};

/* ----- esportazione nel namespace ----- */
Object.assign(Net, {
  broadcastTransport,
  peerTransport,
  autoTransport,
  setPeerLibrary
});
})(window.Cronache);
