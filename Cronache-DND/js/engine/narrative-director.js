/* =====================================================================================
   CRONACHE — js/engine/narrative-director.js
   Applica al gioco gli eventi riconosciuti nella narrazione del Master (narrative-parser.js e
   js/ai/intents.js) e sa disfarli: ogni automatismo diventa una riga di registro con una card
   (entry.nx) e un promemoria privato del Master (game.master.auto) con ciò che serve per
   "Annulla", cambio di CD o di bersaglio. Tiene allineati i due tracker: quello dello scontro
   (game.combat) e quello dello Schermo del Master (game.master.init).
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, UI } = C;
const { ABILITY_NAMES, SKILL_BY_ID } = Data;
const { clone, normText } = Core;

const records = () => Core.game.master.auto;
const shortId = () => Math.random().toString(36).slice(2, 10);
function record(type, data, id = shortId()) {
  records().unshift({ id, type, data });
  records().length = Math.min(records().length, 20);
  return id;
}
const findRecord = id => records().find(item => item.id === id);
const findEntry = id => [...Core.game.log].reverse().find(entry => entry.nx && entry.nx.id === id);
const addNarrationEntry = (text, nx) => UI.addEntry({ r: 'sys', t: text, nx: { state: '', ...nx } });
const checkLabel = nx =>
  nx.kind === 'ts'
    ? `Tiro salvezza su ${ABILITY_NAMES[nx.ab] || '?'}`
    : `Prova di ${nx.sk ? SKILL_BY_ID[nx.sk][1] : ABILITY_NAMES[nx.ab] || 'caratteristica'}`;
const checkText = nx => `🎲 ${checkLabel(nx)} · CD ${nx.cd} · ${Core.pgName(nx.pg)}`;
/* la riga resta nel registro (e nel contesto del Narratore IA): deve dire che non vale più */
function markUndone(entry) {
  if (entry.nx.state) return;
  entry.nx.state = 'annullato';
  entry.t += ' (annullato)';
}

/* ================= prove e tiri salvezza ================= */
function applyCheck(event) {
  let done = false;
  for (const pg of event.who) {
    const id = shortId(),
      card = { k: event.kind, w: pg, sk: event.skill, ab: event.ab, cd: event.cd, adv: event.adv, lab: '', why: 'richiesta del Narratore', nx: id };
    Engine.addCard(card);
    if (!card.id) continue; /* troppe richieste aperte */
    const nx = { id, k: 'check', kind: event.kind, pg, sk: event.skill, ab: event.ab, cd: event.cd, card: card.id, res: '', det: '' };
    record('check', {}, id);
    addNarrationEntry(checkText(nx), nx);
    done = true;
  }
  return done;
}
/* chiamato da UI.rollCard: segna l'esito sulla card e lo proclama nella riga del tiro */
function narrationRolled(card, text) {
  const entry = findEntry(card.nx);
  if (!entry) return text;
  const success = /SUCCESSO/.test(text);
  entry.nx.res = success ? 'ok' : 'ko';
  entry.nx.det = text.slice(text.indexOf(': ') + 2).slice(0, 300);
  return `${text} · ${success ? 'Prova Superata' : 'Prova Fallita'}`;
}

/* ================= danni, cure, condizioni, bottino ================= */
const OPS = {
  hp: {
    keys: ['pf', 'pft', 'mS', 'mF', 'cond'],
    run(character, i, op) {
      const message = Engine.applyHpChange(i, op.delta);
      return op.rolled ? `${Core.pgName(i)} · ${op.delta < 0 ? 'danni' : 'cure'} ${op.rolled}. ${message}` : message;
    }
  },
  condition: {
    keys: ['cond'],
    run(character, i, op) {
      const has = character.cond.includes(op.condition);
      if (op.remove ? !has : has) return null;
      (op.remove ? Engine.removeCondition : Engine.addCondition)(character, op.condition);
      return `${Core.pgName(i)} ${op.remove ? 'non è più' : 'ora è'} ${op.condition.toLowerCase()}.`;
    }
  },
  coins: {
    keys: ['mr', 'ma', 'me', 'mo', 'mp'],
    run(character, i, op) {
      if (!Engine.applyCoins(character, op.delta).ok) return null;
      return `${Core.pgName(i)} riceve ${Object.entries(op.delta).map(([key, value]) => `${value} ${key}`).join(', ')}.`;
    }
  },
  item: {
    keys: ['inv'],
    run(character, i, op) {
      const item = Engine.addItem(character, Engine.makeItem(op.name, '', op.qty));
      return item ? `${Core.pgName(i)} ottiene ${item.nome}${op.qty > 1 ? ' ×' + op.qty : ''}.` : null;
    }
  }
};
const REST_KEYS = ['pf', 'pft', 'mS', 'mF', 'cond', 'slot', 'dvSpesi', 'esaur'];
const pick = (character, keys) => Object.fromEntries(keys.map(key => [key, clone(character[key])]));
const strings = list => Array.isArray(list) && list.every(value => typeof value === 'string');
/* disfa solo la differenza fatta dall'automatismo, senza cancellare ciò che è successo dopo */
function revert(character, before, after, keys) {
  if (!character || !before || !after) return;
  for (const key of keys) {
    const was = before[key],
      became = after[key];
    if (was === undefined || JSON.stringify(was) === JSON.stringify(became)) continue;
    if (typeof was === 'number') character[key] = Math.max(0, character[key] - (became - was));
    else if (strings(was) && strings(became)) {
      character[key] = character[key].filter(value => was.includes(value) || !became.includes(value));
      for (const value of was) if (!became.includes(value) && !character[key].includes(value)) character[key].push(value);
    } else if (JSON.stringify(character[key]) === JSON.stringify(became)) character[key] = clone(was);
  }
  character.pf = Math.min(character.pf, character.pfmax);
}
function runOp(pg, op) {
  const character = Core.game.pl[pg],
    spec = OPS[op.type];
  if (!character || !spec) return null;
  const before = pick(character, spec.keys),
    title = spec.run(character, pg, op);
  return title ? { pg, op, before, after: pick(character, spec.keys), title } : null;
}
function applyEffect(pg, op) {
  const data = runOp(pg, op);
  if (!data) return false;
  const id = record('effect', data);
  addNarrationEntry(data.title, { id, k: 'effect', pg, title: data.title });
  return true;
}
function opFor(event) {
  if (event.type !== 'hp') return event;
  if (!event.formula) return { type: 'hp', delta: event.delta };
  const formula = Engine.parseFormula(event.formula);
  if (!formula) return null;
  const rolled = Engine.rollFormula(formula);
  return { type: 'hp', delta: (event.sign < 0 ? -1 : 1) * Math.max(0, rolled.t), rolled: Engine.rollText(formula, rolled) };
}
function applyRest(event) {
  const before = Core.game.pl.map(character => pick(character, REST_KEYS));
  if (event.kind === 'lungo') Core.game.pl.forEach(Engine.longRest);
  else
    Core.game.pl.forEach(character => {
      if (Data.CLASSES[character.classe]?.t === 'pact') character.slot.forEach(slot => (slot.u = 0));
    });
  const title =
    event.kind === 'lungo'
      ? 'Riposo lungo: PF, slot e tiri contro la morte ripristinati.'
      : 'Riposo breve: ogni personaggio può spendere dadi vita dalla propria scheda.';
  const id = record('rest', { before, after: Core.game.pl.map(character => pick(character, REST_KEYS)) });
  addNarrationEntry(title, { id, k: 'effect', pg: -1, title });
  return true;
}

/* ================= scontri ================= */
const statsOf = key => Data.BESTIARY.find(creature => creature.nome === key) || Data.GENERIC_FOE;
const tokenNamed = (map, name) => map && map.tk.find(tok => tok.fz !== 'pg' && normText(tok.nome) === normText(name));
/* chi attacca il gruppo si vede: se la casella è sotto la nebbia, la pedina va in quella scoperta più vicina al party */
function reveal(map, tok) {
  if (!map.fog || !Engine.mapTokenHidden(map, tok)) return;
  const anchor = map.tk.find(item => item.fz === 'pg') || { x: 0, y: 0 };
  let best = null;
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) {
      const distance = Math.hypot(x - anchor.x - 3, y - anchor.y);
      if (best && distance >= best.distance) continue;
      if (Engine.mapCanStand(map, tok, x, y) && !Engine.mapTokenHidden(map, { x, y, dim: tok.dim })) best = { x, y, distance };
    }
  if (best) Object.assign(tok, { x: best.x, y: best.y });
}
const initEntry = combatant => {
  const map = Core.game.map,
    tok = combatant.isPg ? map && map.tk.find(item => Engine.mapTokenPg(item) === combatant.pgIdx) : tokenNamed(map, combatant.name);
  return {
    id: Core.newId(),
    nome: combatant.name,
    ini: combatant.init,
    mod: combatant.tb,
    pf: !combatant.isPg && tok ? tok.pf : null,
    pfmax: !combatant.isPg && tok ? tok.pfmax : null,
    tk: tok ? tok.id : '',
    pg: combatant.isPg ? combatant.pgIdx : -1
  };
};
/* il tracker del Master segue l'ordine dello scontro; chi deve ancora tirare è in coda senza valore,
   le voci aggiunte a mano restano in fondo */
function fillTracker(fresh) {
  const { combat, master } = Core.game,
    old = fresh ? [] : master.init.list;
  const list = combat.order.map(combatant => Object.assign(old.find(entry => entry.nome === combatant.name) || initEntry(combatant), { ini: combatant.init }));
  for (const pg of Engine.initiativeWaiting()) {
    const name = Core.pgName(pg),
      found = old.find(entry => entry.pg === pg || entry.nome === name),
      entry = found || initEntry({ name, isPg: true, pgIdx: pg, init: null, tb: Engine.initiativeTotal(Core.game.pl[pg]) });
    entry.ini = null;
    list.push(entry);
  }
  list.push(...old.filter(entry => !list.includes(entry)));
  const current = combat.order[combat.turnIdx];
  master.init = {
    list: list.slice(0, 30),
    turn: Math.max(0, list.findIndex(entry => current && entry.nome === current.name)),
    round: combat.round
  };
}
function wantedFoes(event, fresh) {
  const [first] = event.foes;
  if (event.foes.length !== 1 || first.key || first.name !== 'Nemico') return event.foes;
  if (!fresh) return []; /* "inizia la battaglia" a battaglia in corso: nulla da aggiungere */
  const onMap = Core.game.map ? Core.game.map.tk.filter(tok => tok.fz === 'nemico') : [];
  return onMap.length ? onMap.map(tok => ({ name: tok.nome, n: 1, key: Engine.findCreature(tok.nome)?.creature.nome || '' })) : event.foes;
}
function applyCombat(event) {
  const game = Core.game,
    fresh = !(game.combat.active && (game.combat.initiativePending || game.combat.order.some(combatant => !combatant.isPg)));
  const present = fresh ? [] : game.combat.order.filter(combatant => !combatant.isPg).map(combatant => normText(combatant.name));
  const foes = [];
  for (const foe of wantedFoes(event, fresh)) {
    if (present.some(name => Engine.isSameFoe(name, normText(foe.name)))) continue;
    const count = Math.max(1, Math.min(8, foe.n || 1));
    for (let k = 1; k <= count; k++) foes.push({ name: count > 1 ? `${foe.name} ${k}` : foe.name, stats: statsOf(foe.key) });
  }
  if (!foes.length) return false;
  const before = fresh ? { combat: clone(game.combat), init: clone(game.master.init) } : null;

  const mapCreated = !game.map;
  if (mapCreated) Engine.mapCreate({ w: 12, h: 10 });
  const map = game.map,
    known = new Set(map.tk.map(tok => tok.id));
  Engine.mapAddParty(map);
  for (const foe of foes) {
    let tok = tokenNamed(map, foe.name);
    if (!tok) tok = Engine.mapPlaceToken(map, { nome: foe.name, fz: 'nemico', pf: foe.stats.pf, pfmax: foe.stats.pf, dim: foe.stats.dim });
    else if (tok.pf == null) tok.pf = tok.pfmax = foe.stats.pf;
    if (tok) reveal(map, tok);
  }
  Engine.mapTouch(map);

  if (fresh) {
    game.combat = Core.newCombat();
    game.combat.active = true;
  }
  /* tirano solo i nemici: i personaggi lo fanno nella fase d'iniziativa */
  for (const foe of foes) Engine.addToInitiative(foe.name, Engine.rollD20(0).v + foe.stats.des, foe.stats.des, -1);

  const names = foes.map(foe => foe.name),
    title = fresh
      ? `⚔️ Scontro in arrivo: ${names.join(', ')} — Tirate per l’iniziativa!`
      : `⚔️ Si unisce allo scontro: ${names.join(', ')}. Iniziativa tirata.`;
  const id = record('combat', {
    fresh,
    before,
    names,
    mapCreated,
    tokens: map.tk.filter(tok => !known.has(tok.id)).map(tok => tok.id),
    stats: foes.map(({ name, stats }) => `${name}: CA ${stats.ca} · PF ${stats.pf} · ${stats.attacco} +${stats.bonus} (${stats.danni})`)
  });
  if (!(fresh && Engine.openInitiative({ id, card: false }))) fillTracker(fresh);
  addNarrationEntry(title, { id, k: 'combat', pg: -1, title });
  Engine.syncCombatUi();
  UI.mapNotify('');
  return true;
}
function undoCombat(item) {
  const game = Core.game,
    data = item.data;
  const dropTokens = ids => {
    if (!game.map) return;
    game.map.tk = game.map.tk.filter(tok => !ids.includes(tok.id));
    Engine.mapTouch(game.map);
  };
  if (data.fresh) {
    /* annullare l'inizio annulla anche i rinforzi arrivati dopo */
    const later = records().slice(0, records().indexOf(item)).filter(other => other.type === 'combat');
    for (const other of later) {
      const entry = findEntry(other.id);
      if (entry) markUndone(entry);
      dropTokens(other.data.tokens || []);
    }
    game.combat = Core.cleanCombat(data.before?.combat, game.pl.length);
    game.master.init = Core.cleanMaster({ init: data.before?.init }).init;
    if (data.mapCreated) game.map = null;
    else dropTokens(data.tokens || []);
  } else {
    const combat = game.combat,
      init = game.master.init;
    for (const name of data.names || []) {
      const i = combat.order.findIndex(combatant => !combatant.isPg && combatant.name === name);
      if (i >= 0) {
        combat.order.splice(i, 1);
        if (i < combat.turnIdx) combat.turnIdx--;
        if (combat.turnIdx >= combat.order.length) combat.turnIdx = 0;
      }
      const j = init.list.findIndex(entry => entry.nome === name);
      if (j >= 0) {
        init.list.splice(j, 1);
        if (j < init.turn) init.turn--;
        if (init.turn >= init.list.length) init.turn = 0;
      }
    }
    dropTokens(data.tokens || []);
  }
  Engine.syncCombatUi();
  UI.mapNotify('');
}

/* ================= annulla e correzioni del Master ================= */
function refresh() {
  Core.save();
  UI.refreshNarrativeCards();
  if (document.body.dataset.v === 'play') {
    UI.renderRequests();
    UI.renderQuickSheet();
    UI.renderTurnChips();
    UI.renderMap();
  }
  UI.renderMasterPanel();
}
const editable = () => Core.game.started && !Core.game.remote;
function undoNarration(id) {
  const item = editable() && findRecord(id),
    entry = item && findEntry(id);
  if (!entry || entry.nx.state || entry.nx.res || UI.busy || Engine.rolling) return false;
  if (item.type === 'check') Core.game.pend = Core.game.pend.filter(card => card.nx !== id);
  else if (item.type === 'effect') revert(Core.game.pl[item.data.pg], item.data.before, item.data.after, OPS[item.data.op?.type]?.keys || []);
  else if (item.type === 'rest') Core.game.pl.forEach((character, i) => revert(character, item.data.before?.[i], item.data.after?.[i], REST_KEYS));
  else undoCombat(item);
  markUndone(entry);
  refresh();
  return true;
}
function retargetNarration(id, pg) {
  const item = editable() && findRecord(id),
    entry = item && findEntry(id);
  if (!entry || entry.nx.state || entry.nx.res || !Core.game.pl[pg] || UI.busy || Engine.rolling) return false;
  if (item.type === 'check') {
    const card = Core.game.pend.find(other => other.nx === id);
    if (!card) return false;
    card.w = pg;
    entry.nx.pg = pg;
    entry.t = checkText(entry.nx);
  } else if (item.type === 'effect' && item.data.pg !== pg) {
    const keys = OPS[item.data.op?.type]?.keys || [];
    revert(Core.game.pl[item.data.pg], item.data.before, item.data.after, keys);
    const data = runOp(pg, item.data.op);
    if (data) {
      item.data = data;
      Object.assign(entry.nx, { pg, title: data.title });
      entry.t = data.title;
    } else {
      /* sul nuovo bersaglio non cambia nulla (es. aveva già la condizione): si rimette com'era */
      item.data = runOp(item.data.pg, item.data.op) || item.data;
    }
  } else return false;
  refresh();
  return true;
}
function setNarrationDifficulty(id, value) {
  const entry = editable() && findEntry(id),
    card = entry && Core.game.pend.find(other => other.nx === id);
  if (!card || entry.nx.state) return false;
  card.cd = entry.nx.cd = Core.clampInt(value, card.cd, 1, 40);
  entry.t = checkText(entry.nx);
  refresh();
  return true;
}

/* ================= dall'evento al gioco ================= */
function applyNarration(events) {
  let done = false;
  for (const event of events) {
    if (event.type === 'check') done = applyCheck(event) || done;
    else if (event.type === 'combat') done = applyCombat(event) || done;
    else if (event.type === 'rest') done = applyRest(event) || done;
    else {
      const op = opFor(event);
      if (op) for (const pg of event.who) done = applyEffect(pg, op) || done;
    }
  }
  if (done) refresh();
  return done;
}
/* gli eventi proposti dall'IA che il riconoscimento locale non ha già applicato */
function newEvents(found, local) {
  const overlaps = (a, b) => a.who.some(pg => b.who.includes(pg));
  return found.flatMap(event => {
    if (event.type === 'combat') {
      const seen = local.filter(other => other.type === 'combat').flatMap(other => other.foes.map(foe => normText(foe.name)));
      const foes = event.foes.filter(foe => !seen.some(name => Engine.isSameFoe(name, normText(foe.name))));
      return foes.length ? [{ ...event, foes }] : [];
    }
    const same = local.some(
      other =>
        other.type === event.type &&
        overlaps(other, event) &&
        (event.type !== 'check' || (other.kind === event.kind && (other.skill || other.ab) === (event.skill || event.ab)))
    );
    return same ? [] : [event];
  });
}
/* il Master ha pubblicato una narrazione: subito il riconoscimento locale, poi (se c'è un provider) l'IA */
function directNarration(text) {
  const session = Core.game,
    local = Engine.parseNarration(text);
  applyNarration(local);
  AI.extractIntents(text).then(found => {
    if (Core.game === session && !session.master.autoOff && found.length) applyNarration(newEvents(found, local));
  });
}

/* ================= i due tracker camminano insieme ================= */
Events.on('initiativeOpen', keepList => {
  fillTracker(!keepList);
  UI.renderMasterPanel();
});
Events.on('combatOrder', () => {
  fillTracker(false);
  UI.renderMasterPanel();
});
/* il Master corregge un valore nel suo tracker: vale anche per lo scontro */
Events.on('initEdited', entry => {
  const combatant = Core.game.combat.active && Core.game.combat.order.find(other => other.name === entry.nome);
  if (combatant && entry.ini != null) Engine.addToInitiative(combatant.name, entry.ini, combatant.tb, combatant.isPg ? combatant.pgIdx : -1);
});
const mirrored = () => {
  const { combat, master } = Core.game;
  return !!(combat.active && combat.order.length && combat.order.every(combatant => master.init.list.some(entry => entry.nome === combatant.name)));
};
Events.on('combatTurn', () => {
  if (!mirrored()) return;
  const { combat, master } = Core.game,
    current = combat.order[combat.turnIdx];
  master.init.turn = master.init.list.findIndex(entry => entry.nome === current.name);
  master.init.round = combat.round;
  UI.renderMasterPanel();
});
Events.on('initTurn', () => {
  if (!mirrored()) return;
  const { combat, master } = Core.game,
    current = master.init.list[master.init.turn],
    i = current ? combat.order.findIndex(combatant => combatant.name === current.nome) : -1;
  if (i < 0) return;
  Object.assign(combat, { turnIdx: i, round: master.init.round, began: true, acted: false, kl: -1, auto: 0, turnLog: Core.game.log.length });
  Engine.syncCombatUi();
});
Events.on('combatEnd', () => {
  if (mirrored()) Core.game.master.init = { list: [], turn: 0, round: 1 };
});
Events.on('combatRemove', name => {
  const init = Core.game.master.init,
    i = init.list.findIndex(entry => entry.nome === name);
  if (i < 0) return;
  init.list.splice(i, 1);
  if (i < init.turn) init.turn--;
  if (init.turn >= init.list.length) init.turn = 0;
});

Object.assign(Engine, {
  checkLabel,
  narrationRolled,
  applyNarration,
  directNarration,
  undoNarration,
  retargetNarration,
  setNarrationDifficulty
});
})(window.Cronache);
