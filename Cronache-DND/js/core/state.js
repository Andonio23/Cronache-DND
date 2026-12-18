/* =====================================================================================
   CRONACHE — js/core/state.js
   Stato della partita
   Modello dati (personaggi, campagne, mondo, combattimento), pulizia/validazione, stato
   corrente (game, roster, providers, indice), caricamento iniziale (boot), salvataggio
   automatico e preferenze di aspetto. La mappa tattica (game.map) è pulita da Engine.cleanMap
   (js/engine/map.js), l'inventario dei personaggi (inv) da Engine.cleanInventory (js/engine/inventory.js)
   e la memoria a lungo termine (game.ltm) da AI.cleanMemory (js/ai/memory.js).
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, UI } = C;
const { ABILITIES, ALIGNMENTS, ARMORS, BACKGROUNDS, CAMPAIGN_TYPES, CLASSES, CONDITIONS, DEFAULT_PROVIDERS, OLD_DEFAULT_MODELS, RACES, REGIA_MODES, SKILLS, SKILL_BY_ID } = Data;
const { clampInt, clampNum, clampStr, clone, emitState, isNumeric, isValidId, newId, normText, store } = Core;


/* ================= modello dati ================= */
/* identificativo di un dispositivo nella lobby: lungo e casuale, non si indovina */
const isDeviceId = value => typeof value === 'string' && /^[a-z0-9]{12,32}$/.test(value);
/* stato della lobby multigiocatore (js/net/lobby.js): vale per questo dispositivo e non entra nei salvataggi.
   role: 'solo' (nessuna stanza) | 'host' (Master) | 'client' (Giocatore) | 'display' (Schermo Tavolo) */
const newLobby = () => ({ role: 'solo', roomCode: '', status: '', note: '', error: '', name: '', ready: false, title: '', peers: [], pgs: [] });
const lobby = newLobby();
const resetLobby = () => Object.assign(lobby, newLobby());
const blankCharacter = () => ({
  id: '',
  src: '',
  nome: '',
  giocatore: '',
  /* multigiocatore: dispositivo della lobby che controlla questo personaggio (vuoto = libero) */
  ownerPeerId: '',
  ownerName: '',
  razza: '',
  razzaAlt: '',
  lignaggio: '',
  classe: '',
  classeAlt: '',
  sottoclasse: '',
  multi: '',
  livello: 1,
  background: '',
  bgAlt: '',
  allineamento: '',
  pe: 0,
  isp: false,
  eta: '',
  altezza: '',
  peso: '',
  occhi: '',
  pelle: '',
  capelli: '',
  /* Aspetto Fisico (Fase 10): corporatura, cicatrici e tratti distintivi, oltre a occhi e capelli */
  corporatura: '',
  cicatrici: '',
  tratti: '',
  aspetto: '',
  car: Object.fromEntries(ABILITIES.map(ability => [ability, 10])),
  ts: Object.fromEntries(ABILITIES.map(ability => [ability, false])),
  ab: Object.fromEntries(SKILLS.map(skill => [skill[0], 0])),
  compArm: '',
  compArmi: '',
  compStr: '',
  lingue: '',
  armatura: 'nessuna',
  scudo: false,
  caBonus: 0,
  caMan: '',
  iniBonus: 0,
  velocita: '9 m',
  pfmax: 10,
  pf: 10,
  pft: 0,
  dvSpesi: 0,
  mS: 0,
  mF: 0,
  cond: [],
  esaur: 0,
  resist: '',
  att: [],
  incCar: '',
  trucchetti: '',
  slot: Array.from({ length: 9 }, () => ({ t: 0, u: 0, l: '' })),
  equip: '',
  mr: 0,
  ma: 0,
  me: 0,
  mo: 0,
  mp: 0,
  tesoro: '',
  inv: [] /* inventario strutturato (js/engine/inventory.js) */,
  invSeed: false,
  privilegi: '',
  pers: '',
  ideali: '',
  legami: '',
  difetti: '',
  alleati: '',
  storia: '',
  note: ''
});
const SHORT_FIELDS = [
  'nome',
  'giocatore',
  'razzaAlt',
  'lignaggio',
  'classeAlt',
  'sottoclasse',
  'multi',
  'bgAlt',
  'eta',
  'altezza',
  'peso',
  'occhi',
  'pelle',
  'capelli',
  'corporatura',
  'cicatrici',
  'tratti',
  'velocita'
];
const LONG_FIELDS = [
  'aspetto',
  'compArm',
  'compArmi',
  'compStr',
  'lingue',
  'resist',
  'trucchetti',
  'equip',
  'tesoro',
  'privilegi',
  'pers',
  'ideali',
  'legami',
  'difetti',
  'alleati',
  'storia',
  'note'
];
function cleanAttack(attack) {
  attack = attack && typeof attack === 'object' ? attack : {};
  return {
    nome: clampStr(attack.nome, 60),
    tipo: ['mischia', 'distanza', 'inc'].includes(attack.tipo) ? attack.tipo : 'mischia',
    car: ['ACC', 'INC', ...ABILITIES].includes(attack.car) ? attack.car : 'FOR',
    comp: attack.comp !== false,
    magia: clampInt(attack.magia, 0, -5, 10),
    danno: clampStr(attack.danno, 40),
    tipoD: clampStr(attack.tipoD, 40),
    modD: attack.modD !== false,
    prop: clampStr(attack.prop, 160),
    ...(clampStr(attack.inv, 16) ? { inv: clampStr(attack.inv, 16) } : {}) /* oggetto dell'inventario collegato */
  };
}
function cleanCharacter(character) {
  character = character && typeof character === 'object' ? character : {};
  const result = blankCharacter();
  result.id = isValidId(character.id) ? character.id : '';
  result.src = isValidId(character.src) ? character.src : '';
  result.ownerPeerId = isDeviceId(character.ownerPeerId) ? character.ownerPeerId : '';
  result.ownerName = clampStr(character.ownerName, 40);
  SHORT_FIELDS.forEach(key => (result[key] = clampStr(character[key], 80)));
  LONG_FIELDS.forEach(key => (result[key] = clampStr(character[key], 4000)));
  result.razza = Object.hasOwn(RACES, character.razza) || character.razza === 'Altra' ? character.razza : '';
  result.classe = Object.hasOwn(CLASSES, character.classe) || character.classe === 'Altro' ? character.classe : '';
  result.background =
    Object.hasOwn(BACKGROUNDS, character.background) || character.background === 'Altro' ? character.background : '';
  result.allineamento = ALIGNMENTS.includes(character.allineamento) ? character.allineamento : '';
  result.livello = clampInt(character.livello, 1, 1, 20);
  result.pe = clampInt(character.pe, 0, 0, 9999999);
  result.isp = character.isp === true;
  const car =
    character.car && typeof character.car === 'object'
      ? character.car
      : character.st && typeof character.st === 'object'
        ? character.st
        : {};
  ABILITIES.forEach(ability => {
    result.car[ability] = clampInt(car[ability], 10, 1, 30);
    result.ts[ability] = !!(character.ts && character.ts[ability] === true);
  });
  SKILLS.forEach(slot => (result.ab[slot[0]] = clampInt(character.ab?.[slot[0]], 0, 0, 2)));
  result.armatura = Object.hasOwn(ARMORS, character.armatura) ? character.armatura : 'nessuna';
  result.scudo = character.scudo === true;
  result.caBonus = clampInt(character.caBonus, 0, -10, 10);
  result.caMan = isNumeric(character.caMan) ? String(clampInt(character.caMan, 10, 0, 40)) : '';
  result.iniBonus = clampInt(character.iniBonus, 0, -10, 20);
  if (!result.velocita) result.velocita = '9 m';
  result.pfmax = clampInt(character.pfmax, 10, 1, 999);
  result.pf = clampInt(character.pf, result.pfmax, 0, result.pfmax);
  result.pft = clampInt(character.pft, 0, 0, 999);
  result.dvSpesi = clampInt(character.dvSpesi, 0, 0, 20);
  result.mS = clampInt(character.mS, 0, 0, 3);
  result.mF = clampInt(character.mF, 0, 0, 3);
  result.cond = Array.isArray(character.cond)
    ? [...new Set(character.cond.filter(foundClass => CONDITIONS.includes(foundClass)))]
    : [];
  result.esaur = clampInt(character.esaur, 0, 0, 6);
  result.att = Array.isArray(character.att) ? character.att.slice(0, 20).map(cleanAttack) : [];
  result.incCar = ABILITIES.includes(character.incCar) ? character.incCar : '';
  if (Array.isArray(character.slot))
    character.slot.slice(0, 9).forEach((slot, i) => {
      if (slot && typeof slot === 'object') {
        result.slot[i].t = clampInt(slot.t, 0, 0, 9);
        result.slot[i].u = clampInt(slot.u, 0, 0, result.slot[i].t);
        result.slot[i].l = clampStr(slot.l, 1500);
      }
    });
  ['mr', 'ma', 'me', 'mo', 'mp'].forEach(key => (result[key] = clampInt(character[key], 0, 0, 9999999)));
  result.inv = Engine.cleanInventory(character.inv);
  result.invSeed = character.invSeed === true;
  /* vecchio formato (nome, classe libera, st, inv) */
  if (character.st || (typeof character.classe === 'string' && character.classe && !result.classe)) {
    const text = clampStr(character.classe, 120),
      words = normText(text).split(' ');
    const foundClass = Object.keys(CLASSES).find(key => words.includes(normText(key))),
      foundRace = Object.keys(RACES).find(key => words.includes(normText(key)));
    if (foundClass) {
      result.classe = foundClass;
      CLASSES[foundClass].ts.forEach(ability => (result.ts[ability] = true));
      result.compArm = result.compArm || CLASSES[foundClass].arm;
      result.compArmi = result.compArmi || CLASSES[foundClass].armi;
      if (foundClass === 'Barbaro') result.armatura = 'barb';
      if (foundClass === 'Monaco') result.armatura = 'monk';
    } else if (text) {
      result.classe = 'Altro';
      result.classeAlt = text.slice(0, 80);
    }
    if (foundRace) {
      result.razza = foundRace;
      result.velocita = RACES[foundRace].v;
    }
    if (typeof character.inv === 'string' && character.inv && !result.equip)
      result.equip = character.inv.slice(0, 4000);
  }
  return result;
}
const CARD_KINDS = ['prova', 'ts', 'att', 'dan', 'dadi', 'morte'];
function cleanCard(card, pgCount) {
  if (!card || typeof card !== 'object' || !CARD_KINDS.includes(card.k)) return null;
  return {
    id: clampStr(card.id, 12) || newId(),
    k: card.k,
    w: clampInt(card.w, 0, -1, pgCount - 1),
    sk: Object.hasOwn(SKILL_BY_ID, card.sk) ? card.sk : null,
    ab: ABILITIES.includes(card.ab) ? card.ab : null,
    cd: isNumeric(card.cd) ? clampInt(card.cd, 10, 1, 40) : null,
    ca: isNumeric(card.ca) ? clampInt(card.ca, 10, 1, 40) : null,
    adv: clampInt(card.adv, 0, -1, 1),
    ua: isNumeric(card.ua) ? clampInt(card.ua, 0, -1, 1) : null,
    lab: clampStr(card.lab, 80),
    at: clampStr(card.at, 80),
    ai: isNumeric(card.ai) ? clampInt(card.ai, 0, 0, 20) : null,
    crit: card.crit === true,
    f: clampStr(card.f, 40),
    why: clampStr(card.why, 80),
    ex: clampStr(card.ex, 40),
    nc: card.nc === true,
    ...(clampStr(card.tg, 80) ? { tg: clampStr(card.tg, 80) } : {}),
    ...(card.over === true ? { over: true } : {}),
    ...(/^[a-z0-9]{1,12}$/.test(card.nx || '') ? { nx: card.nx } : {})
  };
}
/* card di un automatismo della narrazione agganciata a una riga di registro (js/ui/render-narrative.js) */
function cleanNx(raw) {
  if (!raw || !['check', 'effect', 'combat'].includes(raw.k) || !/^[a-z0-9]{1,12}$/.test(raw.id || '')) return null;
  return {
    id: raw.id,
    k: raw.k,
    kind: raw.kind === 'ts' ? 'ts' : 'prova',
    pg: clampInt(raw.pg, -1, -1, 5),
    sk: Object.hasOwn(SKILL_BY_ID, raw.sk) ? raw.sk : null,
    ab: ABILITIES.includes(raw.ab) ? raw.ab : null,
    cd: clampInt(raw.cd, 12, 1, 40),
    card: clampStr(raw.card, 12),
    state: raw.state === 'annullato' ? 'annullato' : '',
    res: raw.res === 'ok' || raw.res === 'ko' ? raw.res : '',
    det: clampStr(raw.det, 300),
    title: clampStr(raw.title, 400)
  };
}
const volatileState = character => ({
  pf: character.pf,
  pft: character.pft,
  mS: character.mS,
  mF: character.mF,
  cond: [...character.cond],
  esaur: character.esaur,
  isp: character.isp,
  dv: character.dvSpesi,
  su: character.slot.map(slot => slot.u),
  /* inventario, monete ed equipaggiamento: i tag [OGGETTO] e [MONETE] si annullano con "Rigenera risposta" */
  inv: clone(character.inv || []),
  co: ['mr', 'ma', 'me', 'mo', 'mp'].map(key => character[key]),
  att: clone(character.att),
  arm: character.armatura,
  sc: character.scudo
});
function restoreVolatile(saved) {
  (saved || []).forEach((saved2, i) => {
    const target = game.pl[i];
    if (!target || !saved2) return;
    target.pf = clampInt(saved2.pf, target.pf, 0, target.pfmax);
    target.pft = clampInt(saved2.pft, 0, 0, 999);
    target.mS = clampInt(saved2.mS, 0, 0, 3);
    target.mF = clampInt(saved2.mF, 0, 0, 3);
    target.cond = Array.isArray(saved2.cond) ? saved2.cond.filter(condition => CONDITIONS.includes(condition)) : [];
    target.esaur = clampInt(saved2.esaur, 0, 0, 6);
    target.isp = saved2.isp === true;
    target.dvSpesi = clampInt(saved2.dv, 0, 0, 20);
    if (Array.isArray(saved2.su))
      saved2.su.forEach((used, j) => {
        if (target.slot[j]) target.slot[j].u = clampInt(used, 0, 0, target.slot[j].t);
      });
    if (Array.isArray(saved2.inv)) target.inv = Engine.cleanInventory(saved2.inv);
    if (Array.isArray(saved2.co))
      ['mr', 'ma', 'me', 'mo', 'mp'].forEach((key, j) => (target[key] = clampInt(saved2.co[j], target[key], 0, 9999999)));
    if (Array.isArray(saved2.att)) target.att = saved2.att.slice(0, 20).map(cleanAttack);
    if (Object.hasOwn(ARMORS, saved2.arm)) target.armatura = saved2.arm;
    if (typeof saved2.sc === 'boolean') target.scudo = saved2.sc;
  });
}
const QUEST_STATUSES = ['attiva', 'completata', 'fallita'],
  NPC_ATTITUDES = ['amichevole', 'neutrale', 'ostile', 'sconosciuto'],
  NOTES_MAX = 6000;
const newWorld = () => ({ place: '', time: '', quests: [], npcs: [], foes: [] });
const questStatus = value => {
  const normalized = normText(value);
  return QUEST_STATUSES.includes(value)
    ? value
    : /complet|conclus|risolt|chius/.test(normalized)
      ? 'completata'
      : /fall|persa|abbandon/.test(normalized)
        ? 'fallita'
        : 'attiva';
};
const npcAttitude = value => {
  const normalized = normText(value);
  return NPC_ATTITUDES.includes(value)
    ? value
    : /ostil|nemic|aggress/.test(normalized)
      ? 'ostile'
      : /amichev|allea|amic|favorev|cordial/.test(normalized)
        ? 'amichevole'
        : /neutr|indiffer|diffiden|cauto/.test(normalized)
          ? 'neutrale'
          : 'sconosciuto';
};
function cleanWorld(world) {
  world = world && typeof world === 'object' ? world : {};
  const arr = (list, max) =>
    Array.isArray(list) ? list.filter(item => item && typeof item === 'object').slice(0, max) : [];
  return {
    place: clampStr(world.place, 200),
    time: clampStr(world.time, 200),
    quests: arr(world.quests, 40).map(quest => ({
      title: clampStr(quest.title, 120),
      status: questStatus(clampStr(quest.status, 40)),
      note: clampStr(quest.note, 300)
    })),
    npcs: arr(world.npcs, 60).map(npc => ({
      name: clampStr(npc.name, 80),
      role: clampStr(npc.role, 120),
      attitude: npcAttitude(clampStr(npc.attitude, 60)),
      note: clampStr(npc.note, 300)
    })),
    foes: arr(world.foes, 15).map(combatant => ({
      name: clampStr(combatant.name, 80),
      hpNote: clampStr(combatant.hpNote, 120),
      status: clampStr(combatant.status, 120)
    }))
  };
}
const capNotes = text => {
  text = String(text || '').trim();
  if (text.length <= NOTES_MAX) return text;
  const tail = text.slice(-(NOTES_MAX - 2)),
    i = tail.indexOf('\n');
  return '… ' + (i >= 0 && i < 400 ? tail.slice(i + 1) : tail).slice(-(NOTES_MAX - 2));
};
const newCombat = () => ({
  active: false,
  round: 1,
  turnIdx: 0,
  acted: false,
  auto: 0,
  kl: -1,
  done: [],
  began: false,
  order: [],
  held: [],
  turnLog: null /* indice del registro in cui è iniziato il turno corrente */,
  initiativePending: false /* fase d'iniziativa: i personaggi stanno ancora tirando, i turni sono fermi */,
  iniId: '' /* card in cronaca della fase aperta */
});
/* ===== strumenti del Master umano (Fase 2, js/ui/master-panel.js) ===== */
const REGIA_IDS = Object.keys(REGIA_MODES);
const cleanRegia = value => (REGIA_IDS.includes(value) ? value : 'ai_full');
const newMaster = () => ({
  pin: '' /* impronta del PIN della Vista Master (non è una protezione crittografica) */,
  notes: '' /* note segrete della sessione */,
  draft: '' /* narrazione del Master in preparazione */,
  rolls: [] /* tiri nascosti */,
  init: { list: [], turn: 0, round: 1 } /* tracker d'iniziativa */,
  chat: [] /* Suggeritore Master */,
  gobbo: [] /* schede del Gobbo */,
  wait: false /* i giocatori attendono la risposta del Master */,
  autoOff: false /* regista automatico della narrazione spento */,
  auto: [] /* automatismi recenti, con ciò che serve per annullarli */
});
function cleanMaster(raw) {
  const master = newMaster();
  if (!raw || typeof raw !== 'object') return master;
  master.pin = /^[0-9a-z]{1,16}$/.test(raw.pin || '') ? raw.pin : '';
  master.notes = clampStr(raw.notes, 8000);
  master.draft = clampStr(raw.draft, 8000);
  master.wait = raw.wait === true;
  master.autoOff = raw.autoOff === true;
  master.auto = (Array.isArray(raw.auto) ? raw.auto : [])
    .filter(
      item =>
        item && /^[a-z0-9]{1,12}$/.test(item.id) && ['check', 'effect', 'rest', 'combat'].includes(item.type) && item.data && typeof item.data === 'object' && JSON.stringify(item.data).length < 30000
    )
    .slice(0, 20)
    .map(item => ({ id: item.id, type: item.type, data: item.data }));
  master.rolls = (Array.isArray(raw.rolls) ? raw.rolls : [])
    .slice(0, 20)
    .filter(item => item && typeof item === 'object' && isNumeric(item.t))
    .map(item => ({ f: clampStr(item.f, 60), l: clampStr(item.l, 80), d: clampStr(item.d, 200), t: clampInt(item.t, 0, -9999, 99999) }));
  const init = raw.init && typeof raw.init === 'object' ? raw.init : {};
  master.init.list = (Array.isArray(init.list) ? init.list : [])
    .slice(0, 30)
    .filter(item => item && typeof item === 'object' && clampStr(item.nome, 40).trim())
    .map(item => ({
      id: isValidId(item.id) ? item.id : newId(),
      nome: clampStr(item.nome, 40).trim(),
      ini: isNumeric(item.ini) ? clampInt(item.ini, 0, -10, 60) : null,
      mod: clampInt(item.mod, 0, -10, 20),
      pf: isNumeric(item.pf) ? clampInt(item.pf, 0, 0, 9999) : null,
      pfmax: isNumeric(item.pfmax) ? clampInt(item.pfmax, 1, 1, 9999) : null,
      tk: clampStr(item.tk, 40),
      pg: isNumeric(item.pg) ? clampInt(item.pg, -1, -1, 5) : -1
    }));
  master.init.turn = clampInt(init.turn, 0, 0, Math.max(0, master.init.list.length - 1));
  master.init.round = clampInt(init.round, 1, 1, 999);
  master.chat = (Array.isArray(raw.chat) ? raw.chat : [])
    .slice(-40)
    .filter(item => item && (item.r === 'me' || item.r === 'ai') && typeof item.t === 'string')
    .map(item => ({ r: item.r, t: item.t.slice(0, 6000) }));
  master.gobbo = (Array.isArray(raw.gobbo) ? raw.gobbo : [])
    .slice(0, 12)
    .filter(item => item && typeof item.t === 'string')
    .map(item => ({
      t: item.t.slice(0, 8000),
      at: clampInt(item.at, 0, 0, 1e6),
      rolls: (Array.isArray(item.rolls) ? item.rolls : [])
        .slice(0, 12)
        .filter(roll => roll && isNumeric(roll.t))
        .map(roll => ({ f: clampStr(roll.f, 60), l: clampStr(roll.l, 80), d: clampStr(roll.d, 200), t: clampInt(roll.t, 0, -9999, 99999) }))
    }));
  return master;
}
/* memoria episodica della storia (js/ai/story-memory.js): privata del Master, non entra in js/net/sync.js */
const newStoryMemory = () => ({ summary: '', npcs: [], locations: [], activeQuests: [], turn: 0 });
function cleanStoryMemory(raw) {
  const memory = newStoryMemory(),
    caps = Data.STORY_MEMORY;
  if (!raw || typeof raw !== 'object') return memory;
  const list = (value, max) => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object').slice(-max) : []);
  memory.summary = clampStr(raw.summary, caps.SUMMARY_MAX).trim();
  /* profilo del PNG (Fase 7): voce, desiderio e atteggiamento, solo quando noti */
  const attitudes = Data.DEEP_DIRECTION.ATTITUDES;
  memory.npcs = list(raw.npcs, caps.NPCS_MAX)
    .map(npc => {
      const out = { n: clampStr(npc.n, 60).trim(), r: clampStr(npc.r, 40).trim(), t: clampInt(npc.t, 0, 0, 1e6) },
        voice = clampStr(npc.v, 120).trim(),
        desire = clampStr(npc.d, 160).trim();
      if (voice) out.v = voice;
      if (desire) out.d = desire;
      if (attitudes.includes(npc.a)) out.a = npc.a;
      return out;
    })
    .filter(npc => npc.n);
  memory.locations = list(raw.locations, caps.PLACES_MAX)
    .map(place => ({ n: clampStr(place.n, 80).trim(), k: clampStr(place.k, 30).trim(), t: clampInt(place.t, 0, 0, 1e6) }))
    .filter(place => place.n);
  memory.activeQuests = list(raw.activeQuests, caps.QUESTS_MAX)
    .map(quest => ({ q: clampStr(quest.q, 120).trim(), t: clampInt(quest.t, 0, 0, 1e6) }))
    .filter(quest => quest.q);
  memory.turn = clampInt(raw.turn, 0, 0, 1e6);
  return memory;
}
/* regia narrativa profonda (Fase 7, js/ai/director.js): scheda segreta e Orologi di Tensione, privati del Master,
   mai in js/net/sync.js */
const newSecretPlot = () => ({ antagonist: '', goal: '', currentAct: 1, clues: [], sown: [], twist: '' });
function cleanSecretPlot(raw) {
  const plot = newSecretPlot();
  if (!raw || typeof raw !== 'object') return plot;
  plot.antagonist = clampStr(raw.antagonist, 160).trim();
  plot.goal = clampStr(raw.goal, 400).trim();
  plot.currentAct = clampInt(raw.currentAct, 1, 1, 3);
  plot.clues = (Array.isArray(raw.clues) ? raw.clues : [])
    .filter(clue => typeof clue === 'string')
    .map(clue => clampStr(clue, 200).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, Data.DEEP_DIRECTION.CLUES_MAX);
  plot.sown = [...new Set((Array.isArray(raw.sown) ? raw.sown : []).filter(i => Number.isInteger(i) && i >= 0 && i < plot.clues.length))];
  plot.twist = clampStr(raw.twist, 400).trim();
  return plot;
}
const secretPlotReady = plot => !!(plot && (plot.antagonist || plot.goal || plot.twist || plot.clues.length));
function cleanClocks(raw) {
  const caps = Data.DEEP_DIRECTION,
    seen = new Set();
  return (Array.isArray(raw) ? raw : [])
    .filter(clock => clock && typeof clock === 'object')
    .map(clock => {
      const max = clampInt(clock.max, 4, caps.CLOCK_MIN, caps.CLOCK_MAX);
      return { name: clampStr(clock.name, 60).replace(/\s+/g, ' ').trim(), current: clampInt(clock.current, 0, 0, max), max };
    })
    .filter(clock => clock.name && !seen.has(normText(clock.name)) && seen.add(normText(clock.name)))
    .slice(0, caps.CLOCKS_MAX);
}
/* copione a scene (Fase 8, data/campaigns.js e js/ai/script.js): una Campagna Pronta o un copione incollato dal
   Master, con la scena corrente e quelle concluse. Privato del Master (note segrete, scene future): mai in
   js/net/sync.js. Un modulo è dato non fidato (salvataggi importati, copioni personali): si ripulisce campo per campo */
const scriptLine = (value, max) => clampStr(value, max).replace(/\s+/g, ' ').trim();
const scriptBlock = (value, max) =>
  clampStr(value, max)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const scriptId = (value, max = 24) => scriptLine(value, max * 2).replace(/[^A-Za-z0-9_-]/g, '').slice(0, max);
function cleanScriptEncounter(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.foes)) return null;
  const caps = Data.SCRIPT_LIMITS,
    foes = raw.foes
      .filter(foe => foe && typeof foe === 'object')
      .map(foe => {
        const name = scriptLine(foe.name, 40),
          known = Data.BESTIARY.find(creature => normText(creature.nome) === normText(foe.key || foe.name));
        return { name, key: known ? known.nome : '', n: clampInt(foe.n, 1, 1, 8) };
      })
      .filter(foe => foe.name)
      .slice(0, caps.FOES_MAX);
  if (!foes.length) return null;
  return { map: Engine.mapTheme(raw.map), mapName: scriptLine(raw.mapName, 60), foes };
}
/* libro caricato dal Master (Fase 9, js/engine/pdf-importer.js): solo i dati descrittivi; i capitoli sono le scene */
const BOOK_KINDS = ['pdf', 'txt', 'md'];
function cleanBookMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    name: scriptLine(raw.name, 160) || 'libro',
    kind: BOOK_KINDS.includes(raw.kind) ? raw.kind : 'txt',
    pages: clampInt(raw.pages, 0, 0, Data.SCRIPT_LIMITS.PAGES_MAX),
    parser: scriptLine(raw.parser, 20)
  };
}
function cleanScriptModule(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.scenes)) return null;
  const caps = Data.SCRIPT_LIMITS,
    attitudes = Data.DEEP_DIRECTION.ATTITUDES,
    book = cleanBookMeta(raw.book),
    ids = new Set();
  let budget = caps.BOOK_TEXT_MAX;
  const scenes = raw.scenes
    .filter(scene => scene && typeof scene === 'object')
    .slice(0, book ? caps.CHAPTERS_MAX : caps.SCENES_MAX)
    .map((scene, i) => {
      let id = scriptId(scene.id) || 's' + (i + 1);
      while (ids.has(id)) id = (id + '_').slice(-24);
      ids.add(id);
      return {
        id,
        title: scriptLine(scene.title, caps.TITLE_MAX) || `Scena ${i + 1}`,
        readAloud: scriptBlock(scene.readAloud, caps.READ_MAX),
        dmNotes: scriptBlock(scene.dmNotes, caps.NOTES_MAX),
        npcs: (Array.isArray(scene.npcs) ? scene.npcs : [])
          .filter(npc => npc && typeof npc === 'object')
          .map(npc => ({
            name: scriptLine(npc.name, 60),
            voice: scriptLine(npc.voice, 160),
            attitude: attitudes.includes(npc.attitude) ? npc.attitude : '',
            knows: scriptLine(npc.knows, 400)
          }))
          .filter(npc => npc.name)
          .slice(0, caps.NPCS_MAX),
        advanceCondition: scriptLine(scene.advanceCondition, 400),
        nextSceneId: scriptId(scene.nextSceneId),
        encounter: cleanScriptEncounter(scene.encounter),
        quickActions: (Array.isArray(scene.quickActions) ? scene.quickActions : [])
          .filter(action => typeof action === 'string')
          .map(action => scriptLine(action, 120))
          .filter(Boolean)
          .slice(0, caps.ACTIONS_MAX),
        /* capitolo di un libro: testo integrale (solo sul Master) e pagine del PDF */
        ...(book ? chapterFields(scene, () => budget, used => (budget -= used)) : {})
      };
    })
    .filter(scene => scene.readAloud || scene.dmNotes || scene.text);
  if (!scenes.length) return null;
  /* la scena successiva deve esistere: altrimenti si prosegue in ordine */
  for (const scene of scenes) if (scene.nextSceneId && !scenes.some(other => other.id === scene.nextSceneId && other !== scene)) scene.nextSceneId = '';
  return {
    id: scriptId(raw.id, 40) || 'copione',
    custom: raw.custom === true,
    title: scriptLine(raw.title, caps.TITLE_MAX) || 'Copione senza titolo',
    subtitle: scriptLine(raw.subtitle, 160),
    levelRange: scriptLine(raw.levelRange, 20),
    tone: scriptLine(raw.tone, 60),
    toneId: Data.NARRATIVE_TONES.some(tone => tone[0] === raw.toneId) ? raw.toneId : '',
    category: scriptLine(raw.category, 60),
    author: scriptLine(raw.author, 120),
    inspiredBy: scriptLine(raw.inspiredBy, 160),
    license: scriptLine(raw.license, 160),
    synopsis: scriptBlock(raw.synopsis, caps.SYNOPSIS_MAX),
    ...(book ? { book } : {}),
    scenes
  };
}
function chapterFields(scene, left, spend) {
  const text = scriptBlock(scene.text, Math.min(Data.SCRIPT_LIMITS.CHAPTER_TEXT_MAX, Math.max(0, left())));
  spend(text.length);
  const pageStart = clampInt(scene.pageStart, 0, 0, Data.SCRIPT_LIMITS.PAGES_MAX);
  return { text, pageStart, pageEnd: clampInt(scene.pageEnd, pageStart, pageStart, Data.SCRIPT_LIMITS.PAGES_MAX) };
}
/* avanzamento nel copione: serve anche all'istantanea di «Rigenera» (snap.mem.sc) */
function cleanScriptProgress(raw, scenes) {
  const ids = scenes.map(scene => scene.id);
  raw = raw && typeof raw === 'object' ? raw : {};
  return {
    currentSceneIndex: clampInt(raw.currentSceneIndex, 0, 0, Math.max(0, scenes.length - 1)),
    completedScenes: [...new Set((Array.isArray(raw.completedScenes) ? raw.completedScenes : []).filter(id => ids.includes(id)))],
    ended: raw.ended === true
  };
}
function cleanScriptCampaign(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const module = cleanScriptModule(raw.module);
  if (!module) return null;
  return { module, ...cleanScriptProgress(raw, module.scenes), strictScript: raw.strictScript !== false };
}
const newSession = () => ({
  id: '',
  pl: [],
  cur: 0,
  act: 0,
  mode: 'now',
  combat: newCombat(),
  cfg: { cat: '', tipo: '' },
  log: [],
  notes: '',
  secret: '',
  sum: 0,
  started: false,
  pend: [],
  snap: null,
  chain: 0,
  lastDmg: [],
  world: newWorld(),
  wsync: 0,
  arcFail: 0,
  map: null /* mappa tattica (js/engine/map.js) */,
  ltm: { luoghi: [], scelte: [], blocchi: 0, msgs: 0 } /* memoria a lungo termine (js/ai/memory.js) */,
  storyMemory: newStoryMemory() /* memoria episodica (js/ai/story-memory.js) */,
  secretPlot: newSecretPlot() /* scheda segreta della campagna (js/ai/director.js) */,
  clocks: [] /* Orologi di Tensione { name, current, max } */,
  regiaPlan: '' /* ultimo piano <regia> del Narratore IA, solo per il Master */,
  scriptCampaign: null /* copione a scene (js/ai/script.js), solo per il Master */,
  regia: 'ai_full' /* modalità di regia (Data.REGIA_MODES) */,
  master: newMaster() /* strumenti del Master umano */
});
function cleanCombat(combat, pgCount) {
  const result = newCombat();
  if (!combat || typeof combat !== 'object') return result;
  result.order = (Array.isArray(combat.order) ? combat.order : [])
    .slice(0, 40)
    .map(combatant => {
      if (!combatant || typeof combatant !== 'object' || !clampStr(combatant.name, 60).trim()) return null;
      const value =
        combatant.isPg === true && isNumeric(combatant.pgIdx) && +combatant.pgIdx >= 0 && +combatant.pgIdx < pgCount
          ? Math.round(+combatant.pgIdx)
          : -1;
      return {
        name: clampStr(combatant.name, 60).trim(),
        init: clampInt(combatant.init, 0, -20, 60),
        tb: clampInt(combatant.tb, 0, -20, 20),
        isPg: value >= 0,
        pgIdx: value,
        hpNote: clampStr(combatant.hpNote, 80)
      };
    })
    .filter(Boolean);
  result.initiativePending = combat.active === true && combat.initiativePending === true;
  result.iniId = result.initiativePending && /^[a-z0-9]{1,12}$/.test(combat.iniId || '') ? combat.iniId : '';
  result.active = combat.active === true && (result.order.length > 0 || result.initiativePending);
  result.round = clampInt(combat.round, 1, 1, 999);
  result.turnIdx = clampInt(combat.turnIdx ?? combat.turn, 0, 0, Math.max(0, result.order.length - 1));
  result.began = combat.began === true;
  result.acted = combat.acted === true && result.active;
  result.auto = clampInt(combat.auto, 0, 0, 99);
  result.kl = clampInt(combat.kl, -1, -1, 1e6);
  result.turnLog = isNumeric(combat.turnLog) ? clampInt(combat.turnLog, 0, 0, 1e6) : null;
  result.held =
    result.active && Array.isArray(combat.held)
      ? combat.held
          .slice(0, 6)
          .map(heldCard => cleanCard(heldCard, pgCount))
          .filter(heldCard => heldCard && heldCard.k === 'att' && heldCard.w >= 0)
      : [];
  result.done = (Array.isArray(combat.done) ? combat.done : [])
    .slice(0, 40)
    .filter(mark => mark && typeof mark.n === 'string')
    .map(mark => ({ n: clampStr(mark.n, 60), r: clampInt(mark.r, 1, 1, 999) }));
  return result;
}
function cleanCampaign(j) {
  if (!j || typeof j !== 'object' || !Array.isArray(j.log)) throw 0;
  const src = Array.isArray(j.pl) ? j.pl : j.pg ? [j.pg] : null;
  if (!src || !src.length) throw 0;
  const campaign = newSession();
  campaign.pl = src.slice(0, 6).map(cleanCharacter);
  campaign.log = j.log
    .slice(-2000)
    .filter(entry => entry && ['dm', 'pg', 'sys'].includes(entry.r) && typeof entry.t === 'string')
    .map(entry => ({
      r: entry.r,
      t: entry.t.slice(0, 8000),
      aside: entry.aside === true,
      n: clampStr(entry.n, 60),
      ...(entry.mm === true ? { mm: true } : {}),
      ...(entry.q === true ? { q: true, pi: clampInt(entry.pi, 0, 0, 5) } : {}),
      ...(cleanNx(entry.nx) ? { nx: cleanNx(entry.nx) } : {})
    }));
  const count = campaign.pl.length;
  campaign.cur = clampInt(j.cur, 0, 0, count - 1);
  campaign.act = clampInt(j.act, 0, 0, count - 1);
  campaign.cfg = { cat: clampStr(j.cfg?.cat, 60), tipo: Object.hasOwn(CAMPAIGN_TYPES, j.cfg?.tipo) ? j.cfg.tipo : '' };
  /* campagna nata dall'Avventura Rapida (js/ui/onboarding.js): id dell'archetipo, decide la vista predefinita */
  if (Data.ARCHETYPES.some(arch => arch.id === j.cfg?.rapida)) campaign.cfg.rapida = j.cfg.rapida;
  /* tono e lunghezza del Narratore scelti nel Menu ≡ (js/ai/story-memory.js) */
  if (Data.NARRATIVE_TONES.some(tone => tone[0] === j.cfg?.tono)) campaign.cfg.tono = j.cfg.tono;
  if (Data.NARRATIVE_LENGTHS.some(length => length[0] === j.cfg?.lung)) campaign.cfg.lung = j.cfg.lung;
  /* regia della campagna (Fase 9): «0 IA — Solo Libro», «Regola Ferrea» o «Regia Adattiva» (js/ai/script.js) */
  if (Data.FIDELITY_MODES.some(mode => mode[0] === j.cfg?.fedelta)) campaign.cfg.fedelta = j.cfg.fedelta;
  campaign.notes = capNotes(clampStr(j.notes, 12000));
  campaign.secret = clampStr(j.secret, 8000);
  campaign.sum = clampInt(j.sum, 0, 0, campaign.log.length);
  campaign.world = cleanWorld(j.world);
  campaign.wsync = clampInt(j.wsync, campaign.sum, campaign.sum, campaign.log.length);
  campaign.arcFail = clampInt(j.arcFail, 0, 0, 9);
  campaign.mode = j.mode === 'group' && count > 1 ? 'group' : 'now';
  /* salvataggi precedenti: la carta di gruppo "tira l'iniziativa" diventa la fase interattiva */
  const oldIni = Array.isArray(j.pend) && j.pend.some(card => card && card.k === 'ini');
  campaign.combat = cleanCombat(oldIni ? { ...(j.combat || {}), active: true, initiativePending: true } : j.combat, count);
  campaign.map = Engine.cleanMap(j.map);
  campaign.ltm = AI.cleanMemory(j.ltm);
  campaign.storyMemory = cleanStoryMemory(j.storyMemory);
  campaign.secretPlot = cleanSecretPlot(j.secretPlot);
  campaign.clocks = cleanClocks(j.clocks);
  campaign.regiaPlan = clampStr(j.regiaPlan, Data.DEEP_DIRECTION.PLAN_MAX);
  campaign.scriptCampaign = cleanScriptCampaign(j.scriptCampaign);
  campaign.regia = cleanRegia(j.regia);
  campaign.master = cleanMaster(j.master);
  campaign.started = campaign.log.length > 0;
  campaign.chain = clampInt(j.chain, 0, 0, 3);
  campaign.legacy = !Array.isArray(j.pend);
  campaign.pend = Array.isArray(j.pend)
    ? j.pend
        .slice(0, 12)
        .map(card => cleanCard(card, count))
        .filter(Boolean)
    : [];
  campaign.snap =
    j.snap && typeof j.snap === 'object' && isNumeric(j.snap.li) && Array.isArray(j.snap.v)
      ? {
          li: clampInt(j.snap.li, 0, 0, 1e6),
          v: j.snap.v.slice(0, 6),
          ch: clampInt(j.snap.ch, 0, 0, 3),
          end: isNumeric(j.snap.end) ? clampInt(j.snap.end, 0, 0, 1e6) : null,
          cb: j.snap.cb ? cleanCombat(j.snap.cb, count) : null,
          ax: clampStr(j.snap.ax, 500),
          ...('mp' in j.snap ? { mp: Engine.cleanMap(j.snap.mp) } : {}),
          mem:
            j.snap.mem && typeof j.snap.mem === 'object'
              ? {
                  w: cleanWorld(j.snap.mem.w),
                  notes: capNotes(clampStr(j.snap.mem.notes, 12000)),
                  wsync: clampInt(j.snap.mem.wsync, 0, 0, 1e6),
                  sum: clampInt(j.snap.mem.sum, 0, 0, 1e6),
                  ...(j.snap.mem.ltm ? { ltm: AI.cleanMemory(j.snap.mem.ltm) } : {}),
                  ...(j.snap.mem.sm ? { sm: cleanStoryMemory(j.snap.mem.sm) } : {}),
                  ...(j.snap.mem.sp ? { sp: cleanSecretPlot(j.snap.mem.sp) } : {}),
                  ...(Array.isArray(j.snap.mem.ck) ? { ck: cleanClocks(j.snap.mem.ck) } : {}),
                  ...(j.snap.mem.sc && campaign.scriptCampaign ? { sc: cleanScriptProgress(j.snap.mem.sc, campaign.scriptCampaign.module.scenes) } : {})
                }
              : null
        }
      : null;
  campaign.lastDmg = Array.isArray(j.lastDmg)
    ? j.lastDmg
        .slice(0, 10)
        .filter(entry => entry && isNumeric(entry.w) && isNumeric(entry.n))
        .map(entry => ({ w: clampInt(entry.w, 0, 0, count - 1), n: clampInt(entry.n, 0, 0, 9999) }))
    : [];
  return campaign;
}
const campaignMeta = campaign => ({
  id: campaign.id,
  t: campaign.pl.map((attack, i) => attack.nome || 'Giocatore ' + (i + 1)).join(', '),
  /* con un copione (Fase 8) l'elenco mostra il titolo dell'avventura */
  s: campaign.scriptCampaign ? '📜 ' + campaign.scriptCampaign.module.title : [campaign.cfg.tipo, campaign.cfg.cat].filter(Boolean).join(' · '),
  n: campaign.log.length,
  ts: Date.now()
});
const cleanIndex = list =>
  Array.isArray(list)
    ? list
        .filter(meta => meta && isValidId(meta.id))
        .map(meta => ({
          id: meta.id,
          t: clampStr(meta.t, 160),
          s: clampStr(meta.s, 120),
          n: clampInt(meta.n, 0, 0, 1e6),
          ts: clampInt(meta.ts, 0, 0, 9e15)
        }))
    : [];
let campaignIndex = [],
  roster = [],
  knownRosterIds = new Set(),
  game = newSession(),
  providers;
async function loadCampaign(id) {
  try {
    await Core.CronacheDB.idle();
    let stored = await Core.CronacheDB.get('camps', id);
    if (!stored) return null;
    if (typeof stored === 'string') stored = JSON.parse(stored);
    const campaign = cleanCampaign(stored);
    campaign.id = id;
    return campaign;
  } catch (err) {
    return null;
  }
}
let rosterSaveTimer;
function saveRoster() {
  clearTimeout(rosterSaveTimer);
  roster.forEach((character, i) => Core.CronacheDB.put('pgs', character.id, { ...character, _o: i }));
  for (const id of knownRosterIds) if (!roster.some(character => character.id === id)) Core.CronacheDB.del('pgs', id);
  knownRosterIds = new Set(roster.map(character => character.id));
}
const saveRosterSoon = () => {
  clearTimeout(rosterSaveTimer);
  rosterSaveTimer = setTimeout(saveRoster, 400);
};
async function boot() {
  try {
    await Core.CronacheDB.open();
    await Core.migrateLegacy();
  } catch (entry) {
    console.warn('archivio', entry);
    UI.showError(
      'Migrazione dei dati non completata: i dati vecchi sono ancora al sicuro nel browser. Ricarica la pagina.'
    );
  }
  try {
    const keys = new Set(await Core.CronacheDB.keys('camps'));
    campaignIndex = cleanIndex(await Core.CronacheDB.get('kv', 'idx')).filter(meta => keys.has(meta.id));
    for (const id of keys)
      if (isValidId(id) && !campaignIndex.some(meta => meta.id === id)) {
        const loaded2 = await loadCampaign(id);
        if (loaded2) campaignIndex.push({ ...campaignMeta(loaded2), ts: 0 });
      }
    roster = (await Core.CronacheDB.all('pgs'))
      .filter(entry => entry[1] && typeof entry[1] === 'object')
      .sort((left, right) => (+left[1]._o || 0) - (+right[1]._o || 0))
      .slice(0, 50)
      .map(([key, value]) => {
        const rosterPg = cleanCharacter(value);
        rosterPg.id = key;
        return rosterPg;
      });
    knownRosterIds = new Set(roster.map(rosterPg => rosterPg.id));
    if (!(await Core.CronacheDB.get('kv', 'pgmig'))) {
      if (!roster.length)
        for (const meta of campaignIndex) {
          const loaded2 = await loadCampaign(meta.id);
          if (loaded2)
            loaded2.pl.forEach(rosterPg => {
              if (
                roster.length < 50 &&
                !roster.some(rosterEntry => normText(rosterEntry.nome) === normText(rosterPg.nome))
              ) {
                const copy = clone(rosterPg);
                copy.id = newId();
                copy.src = '';
                roster.push(copy);
              }
            });
        }
      saveRoster();
      Core.CronacheDB.put('kv', 'pgmig', '1');
    }
    const cur = await Core.CronacheDB.get('kv', 'cur'),
      id = campaignIndex.some(meta => meta.id === cur) ? cur : UI.sortedCampaigns()[0]?.id,
      loaded = id && (await loadCampaign(id));
    if (loaded) game = loaded;
    else if (id) campaignIndex = campaignIndex.filter(meta => meta.id !== id);
    Core.CronacheDB.put('kv', 'idx', campaignIndex);
  } catch (entry) {
    console.warn('archivio', entry);
    UI.showError(
      'Impossibile leggere i dati salvati (' +
        ((entry && entry.message) || 'errore') +
        '). Non sono stati toccati: ricarica la pagina.'
    );
  }
  UI.fixLegacy();
  UI.applyUI();
  UI.currentView = 'home';
  UI.route();
  Events.emit('booted');
  try {
    if (game.started || roster.length) navigator.storage?.persist?.();
  } catch (entry) {}
}
/* endpoint di un server compatibile OpenAI: solo http(s), senza barra finale */
const cleanEndpoint = value => {
  const text = clampStr(value, 300).trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/?#]+(?:\/[^\s?#]*)?$/i.test(text) ? text : '';
};
const normalizeModelList = value =>
  String(value || '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean)
    .join(', ');
{
  let list = [];
  try {
    list = JSON.parse(store.get('cr_cfg'));
  } catch (err) {}
  if (!Array.isArray(list)) list = [];
  providers = DEFAULT_PROVIDERS.map(provider => {
    const found = list.find(item => item && item.name === provider.name) || {},
      text = clampStr(found.model, 300).trim();
    return {
      ...provider,
      key: clampStr(found.key, 300).trim(),
      model:
        !text || (OLD_DEFAULT_MODELS[provider.name] || []).includes(normalizeModelList(text)) ? provider.model : text,
      on: typeof found.on === 'boolean' ? found.on : provider.on,
      bg: typeof found.bg === 'boolean' ? found.bg : provider.bg,
      /* AI locale: l'endpoint è modificabile (LM Studio, Ollama, llama.cpp, vLLM…) */
      ...(provider.custom ? { url: cleanEndpoint(found.url) || provider.url } : {})
    };
  });
}
let saveTimer;
function saveData() {
  clearTimeout(saveTimer);
  /* game.remote: copia della partita ricevuta dal Master (js/net/sync.js), non va mai nell'archivio di questo dispositivo */
  if (game.remote) Events.emit('localEdit');
  else if (game.started) {
    if (!game.id) game.id = newId();
    campaignIndex = [campaignMeta(game), ...campaignIndex.filter(meta => meta.id !== game.id)];
    Core.CronacheDB.put('camps', game.id, game);
    Core.CronacheDB.put('kv', 'idx', campaignIndex);
    Core.CronacheDB.put('kv', 'cur', game.id);
  }
  emitState();
}
function save() {
  saveData();
  store.set('cr_cfg', JSON.stringify(providers));
  if (Core.storageFailed)
    UI.showError(
      'Impossibile salvare le impostazioni (spazio pieno o salvataggio bloccato): usa Esporta per non perdere i dati.'
    );
}
const saveSoon = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
};
const currentPg = () => game.pl[game.cur],
  pgName = i => game.pl[i]?.nome || 'Giocatore ' + (i + 1);

/* ================= aspetto ================= */
const UI_PRESETS = { c: { fs: 13, ns: 17, d: 0.75 }, s: { fs: 14, ns: 19, d: 0.9 }, g: { fs: 16, ns: 22, d: 1.15 } };
let uiPrefs = { ...UI_PRESETS.s, ack: false, dz: 1.6, dt: true };
try {
  const data = JSON.parse(store.get('cr_ui'));
  if (data)
    uiPrefs = {
      fs: clampNum(data.fs, 14, 11, 20),
      ns: clampNum(data.ns, 19, 14, 30),
      d: clampNum(data.d, 0.9, 0.6, 1.4),
      ack: data.ack === true,
      dz: clampNum(data.dz, 1.6, 0.6, 2.5),
      dt: data.dt !== false
    };
} catch (err) {}

/* ----- esportazione nel namespace ----- */
Object.assign(Core, {
  isDeviceId,
  lobby,
  resetLobby,
  blankCharacter,
  SHORT_FIELDS,
  LONG_FIELDS,
  cleanAttack,
  cleanCharacter,
  CARD_KINDS,
  cleanCard,
  cleanNx,
  volatileState,
  restoreVolatile,
  QUEST_STATUSES,
  NPC_ATTITUDES,
  NOTES_MAX,
  newWorld,
  questStatus,
  npcAttitude,
  cleanWorld,
  capNotes,
  newCombat,
  newStoryMemory,
  cleanStoryMemory,
  newSecretPlot,
  cleanSecretPlot,
  secretPlotReady,
  cleanClocks,
  cleanScriptModule,
  cleanScriptProgress,
  cleanScriptCampaign,
  newSession,
  REGIA_IDS,
  cleanRegia,
  newMaster,
  cleanMaster,
  cleanCombat,
  cleanCampaign,
  campaignMeta,
  cleanIndex,
  loadCampaign,
  saveRoster,
  saveRosterSoon,
  boot,
  cleanEndpoint,
  normalizeModelList,
  saveData,
  save,
  saveSoon,
  currentPg,
  pgName,
  UI_PRESETS
});
Object.defineProperty(Core, 'campaignIndex', {
  get: () => campaignIndex,
  set: value => {
    campaignIndex = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'roster', {
  get: () => roster,
  set: value => {
    roster = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'knownRosterIds', {
  get: () => knownRosterIds,
  set: value => {
    knownRosterIds = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'game', {
  get: () => game,
  set: value => {
    game = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'providers', {
  get: () => providers,
  set: value => {
    providers = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'rosterSaveTimer', {
  get: () => rosterSaveTimer,
  set: value => {
    rosterSaveTimer = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'saveTimer', {
  get: () => saveTimer,
  set: value => {
    saveTimer = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Core, 'uiPrefs', {
  get: () => uiPrefs,
  set: value => {
    uiPrefs = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
