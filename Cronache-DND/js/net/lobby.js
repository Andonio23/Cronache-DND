/* =====================================================================================
   CRONACHE — js/net/lobby.js
   Lobby multigiocatore: stanza CRONACHE-XXXX, tre ruoli (Master, Giocatore, Schermo Tavolo),
   elenco dei dispositivi, proprietà dei personaggi (Core.game.pl[i].ownerPeerId / ownerName),
   heartbeat e riconnessione dopo un refresh (sessionStorage).
   Il Master è l'unica autorità: ogni richiesta degli altri viene controllata qui.
   Lo stato visibile è Core.lobby; ogni cambiamento emette Events 'lobby'. I messaggi che la
   lobby non gestisce passano a js/net/sync.js con Events 'net:message'.
   I trasporti sono in js/net/transport.js; ogni collegamento si apre dal netAdapter (js/net/adapter.js).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, Net, UI } = C;
const { clampStr, isValidId, normText } = Core;

const SESSION_KEY = 'cronache_lobby';
const MAX_DEVICES = 12;
const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; /* senza I, L, O, 0, 1: si confondono */
const timing = { beat: 3000, timeout: 12000 };
let link = null,
  beatTimer = null,
  lastHeard = 0,
  epoch = 0,
  connecting = false,
  selfId = '',
  hostCamp = '';
const banned = new Set(),
  sentViews = new Map();

const changed = () => Events.emit('lobby');
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
const randomText = (n, alphabet) => Array.from(randomBytes(n), byte => alphabet[byte % alphabet.length]).join('');
const makeRoomCode = () => 'CRONACHE-' + randomText(4, ROOM_ALPHABET);
const newDeviceId = () => randomText(20, 'abcdefghijklmnopqrstuvwxyz0123456789');
function normalizeRoomCode(text) {
  const raw = String(text || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^CRONACHE/, '');
  return raw.length === 4 && [...raw].every(char => ROOM_ALPHABET.includes(char)) ? 'CRONACHE-' + raw : '';
}
/* il link è relativo alla pagina aperta: vale su GitHub Pages come in locale */
const roomLink = (code, display) => location.href.split(/[?#]/)[0] + '?room=' + code + (display ? '&mode=display' : '');

/* ================= sessione (sopravvive al refresh della scheda) ================= */
function readSession() {
  try {
    const data = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    return data && normalizeRoomCode(data.code) && ['host', 'client', 'display'].includes(data.role) ? data : null;
  } catch (err) {
    return null;
  }
}
function writeSession() {
  const lobby = Core.lobby;
  if (lobby.role === 'solo') return;
  try {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ role: lobby.role, code: lobby.roomCode, name: lobby.name, id: selfId, camp: hostCamp })
    );
  } catch (err) {}
}
function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch (err) {}
  try {
    const url = new URL(location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      url.searchParams.delete('mode');
      history.replaceState(null, '', url.href);
    }
  } catch (err) {}
}

/* ================= collegamento ================= */
/* ogni collegamento passa dal netAdapter (js/net/adapter.js, Fase 11E); setTransport resta il gancio dei test */
const setTransport = value => Net.adapter.use(value);
const setTiming = value => Object.assign(timing, value);
const send = (to, msg) => {
  if (!link) return;
  try {
    link.send(to, msg);
  } catch (err) {
    console.warn('rete', err);
  }
};
function closeLink() {
  clearInterval(beatTimer);
  beatTimer = null;
  const old = link;
  link = null;
  if (old) setTimeout(() => old.close(), 60); /* il tempo di spedire l'ultimo messaggio */
}
function startBeat(fn) {
  clearInterval(beatTimer);
  beatTimer = setInterval(fn, timing.beat);
}

/* ================= Master ================= */
const findPeer = id => Core.lobby.peers.find(peer => peer.id === id);
const isOnline = id => !!findPeer(id)?.online;
/* un PG è disponibile per un dispositivo se è libero, o se era suo (stesso nome) ed è rimasto senza padrone collegato */
const isAvailable = (character, peer) =>
  !character.ownerPeerId ||
  character.ownerPeerId === peer.id ||
  (!isOnline(character.ownerPeerId) && !!character.ownerName && normText(character.ownerName) === normText(peer.name));
function viewFor(peer) {
  const game = Core.game,
    pgs = game.started
      ? game.pl.map((character, i) => {
          const mine = character.ownerPeerId === peer.id;
          return {
            i,
            nome: Core.pgName(i),
            sub: Engine.pgSubtitle(character),
            owner: character.ownerName,
            mine,
            free: !mine && isAvailable(character, peer)
          };
        })
      : [];
  return {
    t: 'lobby',
    code: Core.lobby.roomCode,
    title: game.started ? game.pl.map((_, i) => Core.pgName(i)).join(', ') : '',
    ready: peer.ready,
    pgs,
    peers: Core.lobby.peers.map(item => ({
      name: item.name,
      role: item.role,
      ready: item.ready,
      online: item.online,
      you: item === peer
    }))
  };
}
/* manda a ogni dispositivo la sua vista della lobby, solo se è cambiata (force: a prescindere) */
function publishLobby(force) {
  if (Core.lobby.role !== 'host') return;
  for (const peer of Core.lobby.peers) {
    if (!peer.online) {
      sentViews.delete(peer.id);
      continue;
    }
    const view = viewFor(peer),
      text = JSON.stringify(view);
    if (!force && sentViews.get(peer.id) === text) continue;
    sentViews.set(peer.id, text);
    send(peer.id, view);
  }
}
const notifyLobby = () => {
  changed();
  publishLobby();
};
function releaseAll(peerId) {
  let released = false;
  for (const character of Core.game.pl)
    if (peerId && character.ownerPeerId === peerId) {
      character.ownerPeerId = '';
      character.ownerName = '';
      released = true;
    }
  return released;
}
function give(character, peer) {
  releaseAll(peer.id);
  character.ownerPeerId = peer.id;
  character.ownerName = peer.name;
}
function partyChanged() {
  Core.save();
  if (document.body.dataset.v === 'play') {
    UI.renderTurnChips();
    UI.renderQuickSheet();
    UI.renderFreeRollOptions();
  }
  notifyLobby();
}
function claimFor(peer, index) {
  const character = Core.game.started && Number.isInteger(index) ? Core.game.pl[index] : null;
  if (peer.role !== 'client' || !character || !isAvailable(character, peer)) {
    publishLobby(true);
    return;
  }
  give(character, peer);
  partyChanged();
}
function bringFor(peer, raw) {
  if (peer.role !== 'client' || !Core.game.started) return;
  const character = Core.cleanCharacter(raw),
    name = normText(character.nome);
  const refuse = text => send(peer.id, { t: 'notice', text });
  if (!name) return refuse('Il personaggio non ha un nome.');
  if (Core.game.pl.length >= 6) return refuse('Il party è al completo (6 personaggi).');
  if (Core.game.pl.some(other => normText(other.nome) === name))
    return refuse('Nel party c’è già un personaggio con questo nome.');
  character.src = isValidId(character.id) ? character.id : '';
  character.id = '';
  give(character, peer);
  Core.game.pl.push(character);
  UI.logSystem(`${character.nome} si unisce al tavolo (giocatore: ${peer.name}).`);
  partyChanged();
}
function assignPg(peerId, index) {
  const peer = findPeer(peerId);
  if (Core.lobby.role !== 'host' || !peer || peer.role !== 'client') return;
  const character = Core.game.pl[index];
  if (character) give(character, peer);
  else releaseAll(peerId);
  partyChanged();
}
function removePeer(peerId) {
  if (Core.lobby.role !== 'host' || !findPeer(peerId)) return;
  banned.add(peerId);
  send(peerId, { t: 'kicked' });
  Core.lobby.peers = Core.lobby.peers.filter(peer => peer.id !== peerId);
  sentViews.delete(peerId);
  if (releaseAll(peerId)) partyChanged();
  else notifyLobby();
}
function greet(from, msg) {
  const role = msg.role === 'display' ? 'display' : 'client',
    name = clampStr(msg.name, 40).trim() || (role === 'display' ? 'Schermo Tavolo' : 'Giocatore');
  let peer = findPeer(from);
  if (!peer) {
    if (Core.lobby.peers.length >= MAX_DEVICES) {
      /* si fa posto togliendo un dispositivo scollegato */
      const gone = Core.lobby.peers.findIndex(item => !item.online);
      if (gone < 0) return send(from, { t: 'closed', reason: 'La stanza è piena.' });
      Core.lobby.peers.splice(gone, 1);
    }
    peer = { id: from, name, role, ready: false, online: true, seen: 0 };
    Core.lobby.peers.push(peer);
  }
  Object.assign(peer, { name, role, online: true, seen: Date.now() });
  if (role === 'display' && releaseAll(from)) Core.save();
  for (const character of Core.game.pl) if (character.ownerPeerId === from) character.ownerName = name;
  sentViews.delete(from);
  send(from, { t: 'welcome', code: Core.lobby.roomCode });
  notifyLobby();
  Events.emit('net:joined', peer);
}
function onHostMessage(from, msg) {
  if (Core.lobby.role !== 'host' || !Core.isDeviceId(from) || !msg || typeof msg.t !== 'string') return;
  if (banned.has(from)) return send(from, { t: 'kicked' });
  if (msg.t === 'hello') return greet(from, msg);
  const peer = findPeer(from);
  /* sconosciuto (per esempio dopo un refresh del Master): gli si chiede di ripresentarsi */
  if (!peer) return send(from, { t: 'who' });
  peer.seen = Date.now();
  if (msg.t === 'bye') {
    peer.online = false;
    notifyLobby();
    return;
  }
  if (!peer.online) {
    peer.online = true;
    notifyLobby();
    Events.emit('net:joined', peer);
  }
  if (msg.t === 'ping') send(from, { t: 'pong' });
  else if (msg.t === 'ready') {
    peer.ready = msg.on === true;
    notifyLobby();
  } else if (msg.t === 'claim') claimFor(peer, msg.i);
  else if (msg.t === 'release') {
    if (releaseAll(from)) partyChanged();
  } else if (msg.t === 'bring') bringFor(peer, msg.pg);
  else Events.emit('net:message', { peer, msg });
}
function hostBeat() {
  const limit = Date.now() - timing.timeout;
  let lost = false;
  for (const peer of Core.lobby.peers)
    if (peer.online && peer.seen < limit) {
      peer.online = false;
      lost = true;
    }
  if (lost) notifyLobby();
  else publishLobby();
}
async function hostRoom(code) {
  if (!Core.game.started) throw new Error('Apri o crea prima una campagna: la stanza è la sua.');
  if (Core.lobby.role !== 'solo') return;
  const lobby = Core.lobby,
    mine = ++epoch;
  Object.assign(lobby, { role: 'host', roomCode: normalizeRoomCode(code) || makeRoomCode(), status: 'apertura…', error: '', peers: [] });
  banned.clear();
  sentViews.clear();
  hostCamp = Core.game.id;
  writeSession();
  changed();
  try {
    const opened = await Net.adapter.open({
      code: lobby.roomCode,
      id: 'host',
      isHost: true,
      onMessage: onHostMessage,
      onDown: () => {},
      onStatus: text => {
        lobby.note = text;
        changed();
      }
    });
    if (mine !== epoch) return opened.close();
    link = opened;
  } catch (err) {
    leave(err.message);
    throw err;
  }
  lobby.status = 'aperta';
  startBeat(hostBeat);
  changed();
}

/* ================= Giocatore e Schermo Tavolo ================= */
const hello = () => send('host', { t: 'hello', role: Core.lobby.role, name: Core.lobby.name, v: 1 });
function applyLobbyView(msg) {
  const lobby = Core.lobby;
  lobby.status = 'connesso';
  lobby.error = '';
  lobby.ready = msg.ready === true;
  lobby.title = clampStr(msg.title, 200);
  lobby.pgs = (Array.isArray(msg.pgs) ? msg.pgs : []).slice(0, 6).map((pg, i) => ({
    i,
    nome: clampStr(pg?.nome, 60),
    sub: clampStr(pg?.sub, 120),
    owner: clampStr(pg?.owner, 40),
    mine: pg?.mine === true,
    free: pg?.free === true
  }));
  lobby.peers = (Array.isArray(msg.peers) ? msg.peers : []).slice(0, MAX_DEVICES).map(peer => ({
    name: clampStr(peer?.name, 40),
    role: peer?.role === 'display' ? 'display' : 'client',
    ready: peer?.ready === true,
    online: peer?.online === true,
    you: peer?.you === true
  }));
}
function onGuestMessage(from, msg) {
  if (from !== 'host' || Core.lobby.role === 'solo' || !msg || typeof msg.t !== 'string') return;
  lastHeard = Date.now();
  if (msg.t === 'welcome') {
    Core.lobby.status = 'connesso';
    Core.lobby.error = '';
    changed();
  } else if (msg.t === 'lobby') {
    applyLobbyView(msg);
    changed();
    Events.emit('net:lobbyView');
  } else if (msg.t === 'who') hello();
  else if (msg.t === 'pong') {
    if (Core.lobby.status !== 'connesso') hello();
  } else if (msg.t === 'closed') leave(clampStr(msg.reason, 200) || 'Il Master ha chiuso la stanza.');
  else if (msg.t === 'kicked') leave('Il Master ha rimosso questo dispositivo dalla stanza.');
  else if (msg.t === 'notice') UI.toast(clampStr(msg.text, 200), 'err');
  else Events.emit('net:message', { msg });
}
async function connect() {
  const mine = ++epoch,
    lobby = Core.lobby;
  connecting = true;
  if (link) link.close();
  link = null;
  lastHeard = Date.now();
  try {
    const opened = await Net.adapter.open({
      code: lobby.roomCode,
      id: selfId,
      isHost: false,
      onMessage: (from, msg) => {
        if (mine === epoch) onGuestMessage(from, msg);
      },
      onDown: () => {
        if (mine === epoch) lastHeard = 0;
      },
      onStatus: text => {
        lobby.note = text;
        changed();
      }
    });
    if (mine !== epoch) return opened.close();
    link = opened;
    lastHeard = Date.now();
    hello();
  } catch (err) {
    if (mine !== epoch) return;
    lobby.status = 'non raggiungibile';
    lobby.error = err.message;
    lastHeard = Date.now();
    changed();
  }
  if (mine === epoch) connecting = false;
}
function guestBeat() {
  if (connecting) return;
  if (Date.now() - lastHeard > timing.timeout || !link) {
    if (Core.lobby.status === 'connesso') {
      Core.lobby.status = 'riconnessione…';
      changed();
    }
    connect();
  } else send('host', { t: 'ping' });
}
async function joinRoom(text, role, name) {
  const code = normalizeRoomCode(text);
  if (!code) throw new Error('Codice stanza non valido: è del tipo CRONACHE-AB3K.');
  if (Core.lobby.role === 'host') throw new Error('Chiudi prima la tua stanza.');
  const session = readSession();
  selfId = session && session.code === code && Core.isDeviceId(session.id) ? session.id : newDeviceId();
  const display = role === 'display';
  Object.assign(Core.lobby, {
    role: display ? 'display' : 'client',
    roomCode: code,
    status: 'collegamento…',
    error: '',
    note: '',
    name: clampStr(name, 40).trim() || (display ? 'Schermo Tavolo' : 'Giocatore'),
    pgs: [],
    peers: []
  });
  hostCamp = '';
  writeSession();
  changed();
  startBeat(guestBeat);
  await connect();
}
const sendToHost = msg => {
  if (Core.lobby.role === 'client' || Core.lobby.role === 'display') send('host', msg);
};
const claimPg = index => sendToHost({ t: 'claim', i: index });
const releasePg = () => sendToHost({ t: 'release' });
function bringPg(rosterId) {
  const character = Core.roster.find(item => item.id === rosterId);
  if (character) sendToHost({ t: 'bring', pg: character });
}
function setReady(on) {
  Core.lobby.ready = !!on;
  sendToHost({ t: 'ready', on: !!on });
  changed();
}

/* ================= uscita ================= */
function leave(reason) {
  const role = Core.lobby.role;
  if (role === 'solo') return;
  if (role === 'host') for (const peer of Core.lobby.peers) send(peer.id, { t: 'closed' });
  else send('host', { t: 'bye' });
  epoch++;
  connecting = false;
  closeLink();
  clearSession();
  sentViews.clear();
  banned.clear();
  Core.resetLobby();
  Core.lobby.error = reason || '';
  Events.emit('net:left', { role });
  changed();
  if (reason) UI.toast(reason);
}

/* ================= avvio: riconnessione e link d'invito ================= */
async function resume() {
  if (document.readyState === 'loading')
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  const params = new URLSearchParams(location.search),
    invite = normalizeRoomCode(params.get('room')),
    display = params.get('mode') === 'display',
    session = readSession();
  try {
    if (session && (!invite || invite === session.code) && (!display || session.role === 'display')) {
      if (session.role !== 'host') {
        await joinRoom(session.code, session.role, session.name);
        return;
      }
      if (isValidId(session.camp)) await UI.openCampaign(session.camp);
      if (Core.game.started && Core.game.id === session.camp) await hostRoom(session.code);
      else clearSession();
    } else if (invite && display) await joinRoom(invite, 'display');
    else if (invite) Events.emit('lobby:invite', invite);
  } catch (err) {
    console.warn('rete', err);
    UI.toast(err.message, 'err');
  }
}
Events.on('booted', resume);
/* la partita del Master è cambiata: l'elenco dei PG dei dispositivi si aggiorna */
let publishTimer = null;
Events.on('state', () => {
  if (Core.lobby.role !== 'host') return;
  if (Core.game.started && Core.game.id !== hostCamp) {
    hostCamp = Core.game.id;
    writeSession();
  }
  clearTimeout(publishTimer);
  publishTimer = setTimeout(() => publishLobby(), 80);
});
/* tornando da standby o da un'altra app ci si rifà vivi subito */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (Core.lobby.role === 'client' || Core.lobby.role === 'display')) guestBeat();
});
addEventListener('pagehide', () => sendToHost({ t: 'bye' }));

/* ----- esportazione nel namespace ----- */
Object.assign(Net, {
  makeRoomCode,
  normalizeRoomCode,
  roomLink,
  setTransport,
  setTiming,
  hostRoom,
  joinRoom,
  leaveRoom: leave,
  assignPg,
  removePeer,
  claimPg,
  releasePg,
  bringPg,
  setReady,
  sendToHost,
  sendTo: send,
  publishLobby
});
Object.defineProperty(Net, 'transportKind', {
  get: () => (link ? link.kind : ''),
  enumerable: true,
  configurable: true
});
})(window.Cronache);
