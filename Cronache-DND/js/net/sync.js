/* =====================================================================================
   CRONACHE — js/net/sync.js
   Partita condivisa. Il Master è l'unica fonte di verità:
   - verso Giocatori e Schermo Tavolo parte una copia COSTRUITA campo per campo (mai la
     partita ripulita "per sottrazione"): niente note, trama, copione a scene, quaderno, strumenti del Master,
     impostazioni o chiavi; la Nebbia di Guerra toglie davvero caselle, elementi e pedine; dei
     mostri passa solo un'etichetta sullo stato di salute;
   - dai Giocatori arrivano richieste (CHAT_ACTION, DICE_ROLL, SKILL_CHECK_ROLL, INITIATIVE_ROLL,
     MOVE_TOKEN, SHEET_UPDATE) che
     il Master controlla ed esegue; lo Schermo Tavolo non può chiedere nulla.
   Sul dispositivo remoto la copia diventa Core.game con game.remote (mai salvata). Il disegno
   è in js/ui/render-table.js (Events 'remote' e 'remoteLeft').
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, Net, UI } = C;
const { clampInt, clampStr, clone, normText, wait } = Core;

const LOG_WINDOW = 300; /* messaggi del registro mandati a chi si collega */
const SECTIONS = ['meta', 'pl', 'map', 'tracker', 'pend'];
/* ciò che un Giocatore può cambiare nella propria scheda: tutto tranne identità e proprietà */
const FIXED_FIELDS = ['id', 'src', 'nome', 'ownerPeerId', 'ownerName'];
const editableFields = () => Object.keys(Core.blankCharacter()).filter(key => !FIXED_FIELDS.includes(key));
/* compagni di party: solo ciò che serve alla barra riassuntiva e alla mappa */
const SUMMARY_FIELDS = ['nome', 'giocatore', 'razza', 'razzaAlt', 'classe', 'classeAlt', 'livello', 'pf', 'pfmax', 'pft', 'cond', 'esaur', 'mS', 'mF', 'velocita', 'ownerName'];

/* ===================================================================== Master: la copia pubblica */
const fogOn = game => !!(game.map && game.map.fog) && Core.cleanRegia(game.regia) !== 'ai_full';
const hiddenToken = (game, tok) => !!tok && tok.fz !== 'pg' && fogOn(game) && Engine.mapTokenHidden(game.map, tok);
function healthLabel(tok) {
  const hp = Engine.mapTokenHp(tok);
  if (!hp.known && !hp.est) return '';
  return hp.down || hp.r <= 0.2 ? 'stremato' : hp.r <= 0.5 ? 'gravemente ferito' : hp.r < 1 ? 'ferito' : 'illeso';
}
/* gli elementi sotto la nebbia non partono: di quelli a cavallo restano solo i quadretti scoperti */
function publicElements(map) {
  const out = [];
  for (const item of map.el)
    for (let y = item.y; y < item.y + item.h; y++) {
      let start = -1;
      for (let x = item.x; x <= item.x + item.w; x++) {
        const visible = x < item.x + item.w && !Engine.mapFogHidden(map, x, y);
        if (visible && start < 0) start = x;
        if (!visible && start >= 0) {
          const whole = start === item.x && x - start === item.w;
          out.push({ tipo: item.tipo, x: start, y, w: x - start, h: 1, label: whole ? item.label : '' });
          start = -1;
        }
      }
    }
  return out;
}
function publicMap(game) {
  const map = game.map;
  if (!map) return null;
  const fog = fogOn(game);
  return {
    id: map.id,
    nome: map.nome,
    tema: map.tema,
    w: map.w,
    h: map.h,
    dg: map.dg,
    rev: map.rev,
    fog: fog ? map.fog : '',
    el: fog ? publicElements(map) : map.el,
    tk: map.tk
      .filter(tok => !hiddenToken(game, tok))
      .map(tok => ({
        id: tok.id,
        nome: tok.nome,
        fz: tok.fz,
        x: tok.x,
        y: tok.y,
        dim: tok.dim,
        vel: tok.fz === 'pg' ? tok.vel : null,
        pf: null,
        pfmax: null,
        st: tok.fz === 'pg' ? '' : healthLabel(tok)
      }))
  };
}
const pgNote = character =>
  `PF ${character.pf}/${character.pfmax}${character.mF >= 3 ? ' · morto' : character.cond.length ? ' · ' + character.cond.join(', ') : ''}`;
/* tracker d'iniziativa pubblico: quello del Master umano se è stato tirato, altrimenti quello dello scontro */
function publicTracker(game) {
  const map = game.map;
  const tokenOf = (nome, id) => (map ? map.tk.find(tok => tok.id === id) || map.tk.find(tok => tok.fz !== 'pg' && normText(tok.nome) === normText(nome)) : null) || null;
  const row = (nome, init, pg, on, tok, pf, pfmax) => {
    if (hiddenToken(game, tok)) return { hidden: true, on };
    const character = pg >= 0 ? game.pl[pg] : null;
    return {
      name: nome,
      init,
      pg: character ? pg : -1,
      on,
      tk: tok ? tok.id : '',
      down: !!character && (character.pf === 0 || character.mF >= 3),
      note: character ? pgNote(character) : healthLabel(pf != null && pfmax ? { fz: 'nemico', nome, pf, pfmax } : tok || { fz: 'nemico', nome, pf: null })
    };
  };
  let rows = [],
    round = 0;
  const master = game.master.init,
    combat = game.combat,
    open = !!(combat.active && combat.initiativePending);
  if (!open && Core.cleanRegia(game.regia) !== 'ai_full' && master.list.some(entry => entry.ini != null)) {
    round = master.round;
    rows = master.list.map((entry, i) => {
      const tok = entry.pg >= 0 && map ? map.tk.find(item => Engine.mapTokenPg(item) === entry.pg) || null : tokenOf(entry.nome, entry.tk);
      return row(entry.nome, entry.ini, entry.pg, i === master.turn, tok, entry.pf, entry.pfmax);
    });
  } else if (combat.active && (combat.order.length || open)) {
    round = game.combat.round;
    rows = game.combat.order.map((combatant, i) => {
      const tok = combatant.isPg
        ? map && map.tk.find(item => Engine.mapTokenPg(item) === combatant.pgIdx)
        : tokenOf(combatant.name, '');
      return row(combatant.name, combatant.init, combatant.isPg ? combatant.pgIdx : -1, !open && i === game.combat.turnIdx, tok || null, null, null);
    });
  }
  /* chi deve ancora tirare l'iniziativa */
  for (const pg of Engine.initiativeWaiting())
    if (!rows.some(item => item.pg === pg)) rows.push(row(Core.pgName(pg), null, pg, false, map?.tk.find(item => Engine.mapTokenPg(item) === pg) || null, null, null));
  const active = rows.find(item => item.on);
  return {
    active: rows.length > 0,
    pending: open,
    iniId: open ? combat.iniId : '',
    round,
    hiddenTurn: !!(active && active.hidden),
    turnTk: active && !active.hidden ? active.tk : '',
    list: rows.filter(item => !item.hidden)
  };
}
/* del testo del Narratore restano i soli riquadri di richiesta ai giocatori: i tag di mappa, mostri e
   inventario (con posizioni e punti ferita) non partono */
const MASTER_TAGS = /\[\s*(?:MAPPA|ELEMENTO|PEDINA|MUOVI|RIMUOVI[_ ]PEDINA|PNG[_ ]ATTACCO|PNG[_ ]TIRO|SCONTRO)\b[^\]\n]*\]?/gi;
function publicNarration(text, aside) {
  return String(text)
    .replace(Engine.tagRegex(), (tag, name, raw) => {
      const kind = Engine.tagKind(name);
      if (aside || !Engine.PLAYER_TAG_KINDS.includes(kind) || Engine.isPlaceholderTag(raw)) return '';
      return kind === 'ATTACCO' ? tag.replace(/,?\s*(?:^|[^a-z])c\.?a\.?\s*:?\s*\d+/i, '') : tag;
    })
    .replace(MASTER_TAGS, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
const logCache = new WeakMap();
function publicEntry(entry) {
  let cached = logCache.get(entry);
  const source = entry.t + (entry.nx ? JSON.stringify(entry.nx) : '');
  if (!cached || cached.source !== source) {
    cached = {
      source,
      json: JSON.stringify({
        r: entry.r,
        t: entry.r === 'dm' ? publicNarration(entry.t, entry.aside) : entry.t,
        aside: entry.aside === true,
        n: entry.n || '',
        ...(entry.qs ? { qs: true } : {}),
        ...(entry.nx ? { nx: Core.cleanNx(entry.nx) } : {})
      })
    };
    logCache.set(entry, cached);
  }
  return cached.json;
}
const ownIndex = peer => (peer.role === 'client' ? Core.game.pl.findIndex(character => character.ownerPeerId === peer.id) : -1);
function publicParty(game, you) {
  return game.pl.map((character, i) => {
    if (i === you) return character;
    return Object.fromEntries(SUMMARY_FIELDS.map(key => [key, character[key]]));
  });
}
function publicCards(game, you) {
  if (you < 0) return [];
  return game.pend.filter(card => card.w === you).map(card => ({ ...card, ca: null }));
}
function snapshot(peer) {
  const game = Core.game,
    you = ownIndex(peer);
  return {
    meta: {
      id: game.id,
      regia: Core.cleanRegia(game.regia),
      mode: game.mode,
      you,
      busy: !!UI.busy,
      wait: !!(game.master.wait && Core.cleanRegia(game.regia) !== 'ai_full'),
      place: game.world.place,
      time: game.world.time
    },
    pl: publicParty(game, you),
    map: publicMap(game),
    tracker: publicTracker(game),
    pend: publicCards(game, you)
  };
}

/* ===================================================================== Master: spedizione delle differenze */
const sent = new Map(); /* peer.id → { sezione: json, log: [json] } */
function publish() {
  if (Core.lobby.role !== 'host' || !Core.game.started || Core.game.remote) return;
  const peers = Core.lobby.peers.filter(peer => peer.online);
  if (!peers.length) return;
  const log = Core.game.log.map(publicEntry);
  for (const peer of peers) {
    let before = sent.get(peer.id);
    if (before && before.game !== Core.game) before = null;
    const current = snapshot(peer),
      memo = { game: Core.game, log },
      msg = { t: 'STATE' };
    let changed = false;
    for (const key of SECTIONS) {
      memo[key] = JSON.stringify(current[key]);
      if (before && before[key] === memo[key]) continue;
      msg[key] = current[key];
      changed = true;
    }
    let same = 0;
    if (before) while (same < log.length && same < before.log.length && log[same] === before.log[same]) same++;
    if (!before) {
      const base = Math.max(0, log.length - LOG_WINDOW);
      msg.log = { reset: true, from: base, items: log.slice(base).map(item => JSON.parse(item)) };
      changed = true;
    } else if (same < log.length || log.length < before.log.length) {
      msg.log = { from: same, items: log.slice(same).map(item => JSON.parse(item)) };
      changed = true;
    }
    sent.set(peer.id, memo);
    if (changed) Net.sendTo(peer.id, msg);
  }
}
let publishTimer = null;
const schedule = () => {
  if (Core.lobby.role !== 'host' || publishTimer) return;
  publishTimer = setTimeout(() => {
    publishTimer = null;
    publish();
  }, 40);
};
/* non tutte le modifiche passano da un salvataggio (messaggi in arrivo, stato dell'IA): si ricontrolla spesso */
setInterval(publish, 350);
Events.on('state', schedule);
Events.on('lobby', schedule);
Events.on('net:joined', peer => {
  sent.delete(peer.id);
  schedule();
});
const forget = (peer, key) => {
  const memo = sent.get(peer.id);
  if (memo) delete memo[key];
  schedule();
};

/* ===================================================================== Master: richieste dei Giocatori */
const reject = (peer, text, input) => Net.sendTo(peer.id, { t: 'REJECT', text, input: input || '' });
/* chat e dadi in fila: si aspetta che il tiro o la risposta in corso finisca */
let queue = Promise.resolve();
function whenIdle(peer, action) {
  queue = queue
    .then(async () => {
      for (let i = 0; i < 600 && (UI.busy || Engine.rolling); i++) await wait(100);
      if (Core.lobby.role !== 'host' || !Core.game.started) return;
      const index = ownIndex(peer);
      if (index >= 0) await action(index);
    })
    .catch(err => console.warn('rete', err));
}
function chatAction(peer, msg) {
  const text = clampStr(msg.text, 2000).trim();
  if (!text) return;
  whenIdle(peer, index => {
    const problem = UI.sendAction({ text, pg: index });
    if (problem) reject(peer, problem, text);
  });
}
const DIE_SIDES = [4, 6, 8, 10, 12, 20, 100];
async function simpleRoll(index, sides, formula, text) {
  const who = Core.pgName(index),
    rolled = formula ? Engine.rollFormula(formula) : null,
    value = rolled ? rolled.t : Engine.rollDie(sides);
  await Engine.showDice(
    rolled ? rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) })) : [{ s: sides, v: value }],
    `${who} · ${text}`,
    String(value)
  );
  UI.logSystem(`${who} · ${text} (tiro libero): ${rolled ? Engine.rollText(formula, rolled) : value}`);
  Core.save();
}
async function runDice(peer, index, msg) {
  if (msg.kind === 'die') {
    if (DIE_SIDES.includes(msg.sides)) await simpleRoll(index, msg.sides, null, 'd' + msg.sides);
    return;
  }
  if (msg.kind === 'formula') {
    const text = clampStr(msg.formula, 40).trim(),
      formula = Engine.parseFormula(text);
    if (formula) await simpleRoll(index, 0, formula, text);
    else reject(peer, 'Formula non valida: scrivi ad esempio 2d6+3.');
    return;
  }
  if (msg.kind === 'free') {
    await UI.freeRoll({ pg: index, ref: clampStr(msg.ref, 40), adv: clampInt(msg.adv, 0, -1, 1) });
    return;
  }
  const card = Core.game.pend.find(item => item.id === msg.id && item.w === index);
  if (!card) return forget(peer, 'pend');
  if (msg.kind === 'skip') {
    if (card.k !== 'dan' || !card.nc) return;
    Core.game.pend = Core.game.pend.filter(item => item !== card);
    UI.logSystem(`${Core.pgName(index)} non tira i danni (l'attacco non va a segno).`);
    Core.save();
    UI.renderRequests();
    if (!Engine.awaitingRolls()) {
      Core.game.chain = 0;
      UI.reply();
    }
    return forget(peer, 'pend');
  }
  if (msg.ua != null && ['prova', 'ts', 'att'].includes(card.k)) card.ua = clampInt(msg.ua, 0, -1, 1);
  if (card.k === 'att' && Number.isInteger(msg.ai) && Engine.weaponList(Core.game.pl[index])[msg.ai]) card.ai = msg.ai;
  if (card.k === 'dan' && typeof msg.ex === 'string') card.ex = clampStr(msg.ex, 40);
  await UI.rollCard(card.id);
  forget(peer, 'pend');
}
/* iniziativa di un Giocatore: virtuale, oppure il d20 tirato al tavolo; vale sempre per il proprio personaggio */
async function initiativeRoll(peer, index, msg) {
  if (msg.die == null) await Engine.rollInitiativeFor([index]);
  else if (Number.isInteger(msg.die) && msg.die >= 1 && msg.die <= 20) Engine.enterInitiative(index, msg.die);
  else reject(peer, 'Dado fisico: scrivi il risultato del d20, da 1 a 20.');
  forget(peer, 'tracker');
}
function moveToken(peer, index, msg) {
  const map = Core.game.map,
    tok = map && map.tk.find(item => item.id === msg.token);
  const refuse = text => {
    reject(peer, text);
    forget(peer, 'map');
  };
  if (!tok || Engine.mapTokenPg(tok) !== index) return refuse('Puoi muovere solo la pedina del tuo personaggio.');
  const { x, y } = msg;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return;
  if (fogOn(Core.game) && Engine.mapTokenHidden(map, { x, y, dim: tok.dim }))
    return refuse('Quel punto è nella nebbia: aspetta che il Master lo riveli.');
  if (!Engine.mapMoveTo(map, tok.id, x, y)) return refuse('La pedina non può fermarsi lì.');
  Core.save();
  UI.renderMap();
}
function sheetUpdate(peer, index, msg) {
  const character = Core.game.pl[index],
    patch = msg.patch && typeof msg.patch === 'object' ? msg.patch : {},
    merged = clone(character);
  let changed = false;
  for (const key of editableFields())
    if (Object.hasOwn(patch, key)) {
      merged[key] = patch[key];
      changed = true;
    }
  if (changed) {
    const clean = Core.cleanCharacter(merged);
    for (const key of FIXED_FIELDS) clean[key] = character[key];
    Object.assign(character, clean); /* sul posto: la scheda aperta dal Master resta valida */
  }
  /* righe di registro (riposi, oggetti usati…): solo quelle che parlano del proprio personaggio */
  const who = Core.pgName(index);
  for (const line of (Array.isArray(msg.log) ? msg.log : []).slice(0, 6)) {
    const text = clampStr(line, 400);
    if (text.startsWith(who)) UI.logSystem(text);
  }
  forget(peer, 'pl');
  Core.save();
  if (document.body.dataset.v === 'play') {
    UI.renderQuickSheet();
    UI.renderFreeRollOptions();
    UI.renderRequests();
    UI.renderMap();
  }
}
function onRequest(peer, msg) {
  if (msg.t === 'RESYNC') {
    sent.delete(peer.id);
    schedule();
    return;
  }
  const index = Core.game.started ? ownIndex(peer) : -1;
  if (index < 0) return; /* lo Schermo Tavolo e chi non ha un personaggio non agiscono */
  if (msg.t === 'CHAT_ACTION') chatAction(peer, msg);
  else if (msg.t === 'DICE_ROLL') whenIdle(peer, i => runDice(peer, i, msg));
  else if (msg.t === 'SKILL_CHECK_ROLL') whenIdle(peer, i => runDice(peer, i, { kind: 'card', id: msg.id, ua: msg.ua }));
  else if (msg.t === 'INITIATIVE_ROLL') whenIdle(peer, i => initiativeRoll(peer, i, msg));
  else if (msg.t === 'MOVE_TOKEN') moveToken(peer, index, msg);
  else if (msg.t === 'SHEET_UPDATE') sheetUpdate(peer, index, msg);
}

/* ===================================================================== dispositivo remoto */
let localGame = null,
  baseline = null /* la propria scheda come la conosce il Master */,
  pendingLog = [],
  editTimer = null;
const isRemoteRole = () => Core.lobby.role === 'client' || Core.lobby.role === 'display';
const cleanTracker = raw => ({
  active: raw?.active === true,
  pending: raw?.pending === true,
  iniId: clampStr(raw?.iniId, 12),
  round: clampInt(raw?.round, 0, 0, 999),
  hiddenTurn: raw?.hiddenTurn === true,
  turnTk: clampStr(raw?.turnTk, 40),
  list: (Array.isArray(raw?.list) ? raw.list : []).slice(0, 40).map(item => ({
    name: clampStr(item?.name, 60),
    init: item?.init == null ? null : clampInt(item.init, 0, -20, 60),
    pg: clampInt(item?.pg, -1, -1, 5),
    on: item?.on === true,
    down: item?.down === true,
    note: clampStr(item?.note, 120)
  }))
});
const cleanEntry = entry => ({
  r: ['dm', 'pg', 'sys'].includes(entry?.r) ? entry.r : 'sys',
  t: clampStr(entry?.t, 8000),
  aside: entry?.aside === true,
  n: clampStr(entry?.n, 60),
  ...(entry?.qs === true ? { qs: true } : {}),
  ...(Core.cleanNx(entry?.nx) ? { nx: Core.cleanNx(entry.nx) } : {})
});
/* la propria scheda si aggiorna sul posto: restano le modifiche non ancora spedite e l'editor resta collegato */
function mergeOwn(current, incoming) {
  if (!current || !baseline) {
    baseline = clone(incoming);
    return incoming;
  }
  for (const key of Object.keys(incoming))
    if (FIXED_FIELDS.includes(key) || JSON.stringify(current[key]) === JSON.stringify(baseline[key])) current[key] = clone(incoming[key]);
  baseline = clone(incoming);
  return current;
}
/* dei mostri si conoscono solo le etichette: finiscono nel quaderno della copia, da dove le legge la mappa */
function publicFoes(game) {
  const labels = new Map(game.tracker.list.filter(item => item.pg < 0).map(item => [item.name, item.note]));
  return (game.map ? game.map.tk : [])
    .filter(tok => tok.fz !== 'pg')
    .map(tok => ({ name: tok.nome, hpNote: tok.st || labels.get(tok.nome) || '', status: '' }))
    .slice(0, 15);
}
function applyState(msg) {
  let first = false;
  if (!Core.game.remote) {
    if (!msg.meta || !Array.isArray(msg.pl) || !msg.log?.reset) return Net.sendToHost({ t: 'RESYNC' });
    Core.save();
    localGame = Core.game;
    baseline = null;
    pendingLog = [];
    Core.game = Object.assign(Core.newSession(), { remote: true, started: true, you: -1, tracker: cleanTracker(null), logBase: 0 });
    /* la regia segreta (Fase 7, js/ai/director.js) e il copione a scene (Fase 8, js/ai/script.js) non esistono sui
       dispositivi: nemmeno vuoti */
    ['secretPlot', 'clocks', 'regiaPlan', 'scriptCampaign'].forEach(key => delete Core.game[key]);
    first = true;
  }
  const game = Core.game;
  if (msg.log) {
    if (msg.log.reset) {
      game.logBase = clampInt(msg.log.from, 0, 0, 1e7);
      game.log = [];
    }
    const at = clampInt(msg.log.from, 0, 0, 1e7) - game.logBase;
    if (at < 0 || at > game.log.length || !Array.isArray(msg.log.items)) return Net.sendToHost({ t: 'RESYNC' });
    game.log.length = at;
    for (const entry of msg.log.items) game.log.push(cleanEntry(entry));
  }
  if (msg.meta) {
    const meta = msg.meta,
      you = clampInt(meta.you, -1, -1, 5);
    if (you !== game.you || meta.id !== game.id) baseline = null;
    Object.assign(game, {
      id: clampStr(meta.id, 24),
      regia: Core.cleanRegia(meta.regia),
      mode: meta.mode === 'group' ? 'group' : 'now',
      you,
      hostBusy: meta.busy === true,
      hostWait: meta.wait === true
    });
    game.world.place = clampStr(meta.place, 200);
    game.world.time = clampStr(meta.time, 200);
  }
  if (Array.isArray(msg.pl)) {
    const previous = game.pl;
    game.pl = msg.pl.slice(0, 6).map((raw, i) => {
      const character = Core.cleanCharacter(raw);
      return i === game.you ? mergeOwn(baseline ? previous[i] : null, character) : character;
    });
  }
  game.cur = game.you >= 0 && game.pl[game.you] ? game.you : 0;
  game.act = game.cur;
  if (msg.map !== undefined) game.map = Engine.cleanMap(msg.map);
  if (msg.tracker) game.tracker = cleanTracker(msg.tracker);
  if (msg.map !== undefined || msg.tracker) {
    const notes = new Map((msg.map?.tk || []).map(tok => [tok.id, clampStr(tok.st, 40)]));
    if (game.map && msg.map !== undefined) for (const tok of game.map.tk) tok.st = notes.get(tok.id) || '';
    game.world.foes = publicFoes(game);
  }
  if (Array.isArray(msg.pend)) game.pend = msg.pend.slice(0, 12).map(card => Core.cleanCard(card, game.pl.length)).filter(Boolean);
  Events.emit('remote', { first, parts: msg });
}
function flushEdits() {
  clearTimeout(editTimer);
  editTimer = null;
  const game = Core.game;
  if (!game.remote || game.you < 0 || !baseline) return;
  const mine = game.pl[game.you],
    patch = {};
  for (const key of editableFields()) if (JSON.stringify(mine[key]) !== JSON.stringify(baseline[key])) patch[key] = mine[key];
  if (!Object.keys(patch).length && !pendingLog.length) return;
  Net.sendToHost({ t: 'SHEET_UPDATE', patch, log: pendingLog });
  baseline = clone(mine);
  pendingLog = [];
}
const scheduleEdits = () => {
  if (!editTimer) editTimer = setTimeout(flushEdits, 60);
};
Events.on('localEdit', scheduleEdits);
Events.on('remoteLog', text => {
  pendingLog.push(String(text));
  scheduleEdits();
});
const INTENTS = { chat: 'CHAT_ACTION', move: 'MOVE_TOKEN', check: 'SKILL_CHECK_ROLL', initiative: 'INITIATIVE_ROLL' };
Events.on('intent', intent => {
  if (!Core.game.remote || Core.game.you < 0) return;
  flushEdits(); /* il tiro o l'azione devono trovare la scheda già aggiornata */
  const { type, ...data } = intent;
  Net.sendToHost({ ...data, t: INTENTS[type] || 'DICE_ROLL' });
});
/* il Codex Vivo (js/ui/codex.js) legge la narrazione con la stessa ripulitura che va ai dispositivi */
Net.publicNarration = publicNarration;

/* ===================================================================== Fase 10: il dado condiviso
   Un tiro di un personaggio (Engine.showDice con info.pg) arriva a tutti come dado 3D: solo i dadi, l'etichetta del tiro,
   i bonus, il totale e la CD di prove e tiri salvezza (che il Giocatore vede già sulla carta). Mai la CA dei mostri
   (degli attacchi resta solo «Colpito» / «Mancato»), mai i tiri del Narratore. Lo stesso filtro vale in ricezione. */
const SHARED_SIDES = [4, 6, 8, 10, 12, 20, 100];
function diceMessage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dice = (Array.isArray(raw.dice) ? raw.dice : [])
    .slice(0, 4)
    .filter(die => die && SHARED_SIDES.includes(+die.s))
    .map(die => ({ s: +die.s, v: clampInt(Math.abs(die.v), 1, 1, 100), x: die.x === true }));
  if (!dice.length) return null;
  const src = raw.info && typeof raw.info === 'object' ? raw.info : null,
    attack = src && src.target === 'CA';
  const info = src
    ? {
        natural: clampInt(src.natural, 1, 1, 20),
        mods: (Array.isArray(src.mods) ? src.mods : [])
          .slice(0, 4)
          .filter(mod => Array.isArray(mod))
          .map(mod => [clampStr(mod[0], 24), clampInt(mod[1], 0, -30, 30)]),
        total: clampInt(src.total, 0, -30, 60),
        ...(!attack && src.dc != null ? { dc: clampInt(src.dc, 10, 1, 40) } : {}),
        ...(typeof src.success === 'boolean' && (attack || src.dc != null) ? { success: src.success } : {}),
        ...(src.okText ? { okText: clampStr(src.okText, 30) } : {}),
        ...(src.koText ? { koText: clampStr(src.koText, 30) } : {})
      }
    : null;
  return { t: 'DICE', dice, label: clampStr(raw.label, 120), res: info ? '' : clampStr(raw.res, 40), info };
}
Events.on('diceShow', shown => {
  if (Core.lobby.role !== 'host' || !Core.game.started || Core.game.remote) return;
  if (!shown || !shown.info || !(shown.info.pg >= 0)) return; /* solo i tiri dei personaggi */
  const msg = diceMessage(shown);
  if (!msg) return;
  Core.lobby.peers.filter(peer => peer.online).forEach(peer => Net.sendTo(peer.id, msg));
});
Events.on('net:message', ({ peer, msg }) => {
  if (Core.lobby.role === 'host') {
    if (peer) onRequest(peer, msg);
  } else if (isRemoteRole()) {
    if (msg.t === 'STATE') applyState(msg);
    else if (msg.t === 'DICE') {
      const dice = diceMessage(msg);
      if (dice) Events.emit('remoteDice', dice);
    } else if (msg.t === 'REJECT') Events.emit('remoteReject', { text: clampStr(msg.text, 300), input: clampStr(msg.input, 2000) });
  }
});
Events.on('net:left', ({ role }) => {
  sent.clear();
  clearTimeout(editTimer);
  editTimer = null;
  if (role === 'host' || !Core.game.remote) return;
  Core.game = localGame || Core.newSession();
  localGame = baseline = null;
  pendingLog = [];
  Events.emit('remoteLeft');
});
})(window.Cronache);
