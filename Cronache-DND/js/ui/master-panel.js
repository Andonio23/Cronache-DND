/* Cronache — strumenti del Master umano (Fase 2).
   Regia della campagna (Data.REGIA_MODES): Narratore IA, Master umano, Master + Suggeritore IA, Master + Gobbo IA.
   Vista Master / Vista Giocatori (con PIN facoltativo per lo schermo condiviso), narrazione del Master,
   Schermo del Master: dadi nascosti, tracker d'iniziativa con PF modificabili, note segrete della sessione;
   Suggeritore Master (chat privata con invio alla mappa in un clic) e Gobbo (scena, tiri dietro le quinte e battute
   dei PNG preparati dall'IA in un pannello che vede solo il Master).
   Dipende da: Core (stato, utilità), Data (REGIA_MODES, COPILOT_PROMPT, DIRECTOR_RULES), Engine (dadi, tag, mappa),
   AI (askAI, prompt), UI (registro, scheda, mappa). Tutto ciò che è condiviso passa dal namespace e da Cronache.Events. */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, UI } = C;
const { $, $$, escapeHtml } = Core;

const MAP_TAGS = ['MAPPA', 'ELEMENTO', 'PEDINA', 'MUOVI', 'RIMUOVI_PEDINA'];
const QUICK_ASKS = {
  png: "Crea un PNG pronto da usare in questa scena: nome, aspetto, modo di parlare, cosa vuole, un segreto e statistiche essenziali. Aggiungi la sua [PEDINA].",
  incontro:
    'Prepara un incontro bilanciato per il gruppo in questa scena: creature con statistiche essenziali, tattica, terreno. Aggiungi le righe [PEDINA] di ogni creatura con i suoi PF e, se serve, qualche [ELEMENTO] di terreno.',
  descrizione: 'Scrivi una descrizione evocativa (massimo 120 parole) del luogo attuale, pronta da leggere ai giocatori: vista, suoni, odori e un dettaglio insolito.',
  bottino: 'Proponi un bottino adeguato al livello del gruppo per questa scena, con le righe [OGGETTO] e [MONETE] pronte da pubblicare.'
};
const DIE_FACES = [4, 6, 8, 10, 12, 20, 100];

/* stato della vista (solo in memoria, non entra nei salvataggi) */
let viewMaster = true,
  viewGame = null,
  sgBusy = false,
  sgError = '',
  gobboBusy = false,
  gobboError = '',
  aiController = null,
  initDirty = false,
  built = false;

const master = () => Core.game.master;
const regiaMode = () => Core.cleanRegia(Core.game.regia);
const regiaFog = () => (Core.game.remote ? !!Core.game.map?.fog : regiaMode() !== 'ai_full');
const isMasterView = () => !Core.game.remote && (regiaMode() === 'ai_full' || viewMaster);
const regiaInfo = mode => Data.REGIA_MODES[Core.cleanRegia(mode)];

/* impronta del PIN: serve a non mostrarlo in chiaro nei salvataggi, non è una protezione crittografica */
function pinHash(pin) {
  let h = 0x811c9dc5;
  const text = 'cronache-master:' + String(pin);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/* ================= regia e vista ================= */
function fillRegiaSelects() {
  $$('[data-regia]').forEach(select => {
    if (!select.options.length)
      select.innerHTML = Object.entries(Data.REGIA_MODES)
        .map(([key, info]) => `<option value="${key}">${escapeHtml(info.nome)}</option>`)
        .join('');
  });
  syncRegiaSelects();
}
function syncRegiaSelects() {
  const setSel = $('#setregia');
  if (setSel) {
    if (document.activeElement !== setSel) setSel.value = regiaMode();
    setSel.disabled = !Core.game.started;
  }
  const descSet = $('#setregiad');
  if (descSet)
    descSet.textContent = Core.game.started
      ? regiaInfo(setSel ? setSel.value : regiaMode()).d
      : 'Apri una campagna per cambiarne la regia; per una nuova campagna scegli la regia nella finestra di creazione.';
  const newSel = $('#regia'),
    descNew = $('#regiad');
  if (newSel && descNew) descNew.textContent = regiaInfo(newSel.value).d;
}
function setRegia(mode) {
  mode = Core.cleanRegia(mode);
  if (!Core.game.started || Core.game.regia === mode) return false;
  Core.game.regia = mode;
  if (mode === 'ai_full') master().wait = false;
  viewMaster = true;
  UI.logSystem(`Regia della campagna: ${regiaInfo(mode).nome}.`);
  Core.save();
  applyRegiaUi();
  return true;
}
function setMasterView(on) {
  viewMaster = !!on;
  applyRegiaUi();
  UI.renderMap();
}
/* attributi del body che mostrano o nascondono gli elementi .solo-master (solo Vista Master) e .solo-umano (solo con un Master umano) */
function applyRegiaUi() {
  const body = document.body,
    mode = regiaMode(),
    masterOn = isMasterView();
  body.dataset.rg = mode;
  body.dataset.mv = masterOn ? 'master' : 'players';
  const button = $('#mvb');
  if (button) {
    button.setAttribute('aria-pressed', String(masterOn));
    button.querySelector('.bl').textContent = masterOn ? 'Vista Master' : 'Vista Giocatori';
    button.title = masterOn
      ? 'Passa alla Vista Giocatori (nasconde note, nebbia e strumenti del Master: utile per condividere lo schermo)'
      : 'Torna alla Vista Master' + (master().pin ? ' (serve il PIN)' : '');
  }
  const tab = $('[data-t="g"]');
  if (tab && (mode === 'ai_full' || !masterOn) && tab.getAttribute('aria-selected') === 'true') {
    $$('aside [data-p]').forEach(elem => (elem.hidden = elem.dataset.p !== 'a'));
    $$('[data-t]').forEach(elem => elem.setAttribute('aria-selected', String(elem.dataset.t === 'a')));
  }
  const badge = $('#gtbd');
  if (badge) badge.hidden = !(mode !== 'ai_full' && master().wait && tab && tab.getAttribute('aria-selected') !== 'true');
  syncRegiaSelects();
  renderMasterPanel();
}
function askMasterView() {
  if (isMasterView()) {
    setMasterView(false);
    return;
  }
  if (!master().pin) {
    setMasterView(true);
    return;
  }
  $('#mpinin').value = '';
  $('#mpinerr').textContent = '';
  $('#mpind').showModal();
  $('#mpinin').focus();
}
function confirmPin() {
  const value = $('#mpinin').value.trim();
  if (value && pinHash(value) === master().pin) {
    $('#mpind').close();
    setMasterView(true);
  } else {
    $('#mpinerr').textContent = 'PIN errato.';
    $('#mpinin').select();
  }
}

/* ================= turno dei giocatori senza Narratore IA ================= */
/* chiamato da UI.reply quando la regia non è "Narratore IA": i giocatori attendono il Master */
async function masterReply(extra, auto, isQuestion) {
  const mode = regiaMode();
  if (extra && !auto && !isQuestion) return; /* richieste d'aiuto all'IA: spente con un Master umano */
  master().wait = true;
  $('#st').textContent = 'In attesa del Master…';
  Core.save();
  applyRegiaUi();
  if (mode === 'hybrid_director') await gobboAsk(auto ? extra : '', isQuestion);
}
/* il Master pubblica la narrazione: entra nel registro come testo del Narratore e i tag vengono applicati */
async function masterPublish(text) {
  text = String(text || '').trim();
  if (!text || !Core.game.started || UI.busy || Engine.rolling) return false;
  const session = Core.game;
  UI.addEntry({ r: 'dm', t: text.slice(0, 8000), mm: true });
  master().wait = false;
  master().draft = '';
  const draftEl = $('#gnar');
  if (draftEl) draftEl.value = '';
  await Engine.processNarratorTags(text);
  if (Core.game !== session) return true;
  if (!master().autoOff) Engine.directNarration(text);
  $('#st').textContent = '';
  Core.save();
  UI.renderRequests();
  UI.renderQuickSheet();
  UI.renderTurnChips();
  if (regiaMode() !== 'human_master' && UI.hasProvider()) {
    AI.updateMemory();
    AI.compressMemory();
  }
  applyRegiaUi();
  return true;
}

/* ================= dadi nascosti ================= */
function hiddenRoll(formulaText, label) {
  const formula = Engine.parseFormula(formulaText);
  if (!formula) return null;
  const rolled = Engine.rollFormula(formula),
    entry = { f: String(formulaText).slice(0, 60), l: String(label || '').slice(0, 80), d: Engine.rollText(formula, rolled), t: rolled.t };
  return entry;
}
function addHiddenRoll(formulaText, label) {
  const entry = hiddenRoll(formulaText, label);
  if (!entry) return null;
  master().rolls.unshift(entry);
  master().rolls.length = Math.min(master().rolls.length, 20);
  Core.save();
  renderRolls();
  return entry;
}
const natural = entry => /^1?d20\b/i.test(entry.f.replace(/\s/g, '')) && /\[(\d+)\]/.exec(entry.d);
function rollHtml(entry) {
  const nat = natural(entry),
    cls = nat && nat[1] === '20' ? ' crit' : nat && nat[1] === '1' ? ' fumble' : '';
  return `<div class="groll${cls}"><b>${entry.t}</b><span>${entry.l ? escapeHtml(entry.l) + ' · ' : ''}${escapeHtml(entry.d)}</span></div>`;
}
function renderRolls() {
  const list = $('#ghl');
  if (list) list.innerHTML = master().rolls.map(rollHtml).join('') || '<small>Nessun tiro nascosto: i risultati restano qui e non compaiono nel registro.</small>';
}

/* ================= tracker d'iniziativa ================= */
const initState = () => master().init;
function entryToken(entry) {
  const map = Core.game.map;
  return entry.tk && map ? map.tk.find(tok => tok.id === entry.tk) || null : null;
}
/* PF di una voce: per i personaggi valgono quelli della scheda, per le pedine quelli della mappa */
function entryHp(entry) {
  if (entry.pg >= 0 && Core.game.pl[entry.pg]) {
    const character = Core.game.pl[entry.pg];
    return { pf: character.pf, pfmax: character.pfmax };
  }
  const tok = entryToken(entry);
  if (tok) return { pf: tok.pf, pfmax: tok.pfmax };
  return { pf: entry.pf, pfmax: entry.pfmax };
}
function setEntryHp(entry, raw) {
  const text = String(raw).replace(/\s+/g, '');
  const hp = entryHp(entry);
  let pf = hp.pf,
    pfmax = hp.pfmax,
    match;
  if ((match = /^([+-])(\d{1,4})$/.exec(text))) pf = Math.max(0, (pf || 0) + (match[1] === '-' ? -1 : 1) * +match[2]);
  else if ((match = /^(\d{1,4})(?:\/(\d{1,4}))?$/.exec(text))) {
    pf = +match[1];
    if (match[2]) pfmax = Math.max(1, +match[2]);
  } else if (!text) pf = pfmax = null;
  else return false;
  if (pf != null && !pfmax) pfmax = Math.max(1, pf);
  if (pf != null && pfmax) pf = Math.min(pf, pfmax);
  if (entry.pg >= 0 && Core.game.pl[entry.pg]) {
    const character = Core.game.pl[entry.pg];
    if (pf == null) return false;
    character.pf = Math.max(0, Math.min(pf, character.pfmax));
    UI.renderQuickSheet();
  } else {
    const tok = entryToken(entry);
    if (tok) {
      tok.pf = pf;
      tok.pfmax = pf == null ? null : pfmax;
      Engine.mapTouch(Core.game.map);
      UI.renderMap();
    }
    entry.pf = pf;
    entry.pfmax = pf == null ? null : pfmax;
  }
  Core.save();
  return true;
}
function sortInit() {
  const state = initState(),
    current = state.list[state.turn];
  state.list.sort((a, b) => (b.ini ?? -99) - (a.ini ?? -99) || b.mod - a.mod);
  state.turn = Math.max(0, state.list.indexOf(current));
}
function initFromMap() {
  const state = initState(),
    map = Core.game.map;
  let added = 0;
  const push = entry => {
    if (state.list.length >= 30) return;
    state.list.push({ id: Core.newId(), ini: null, mod: 0, pf: null, pfmax: null, tk: '', pg: -1, ...entry });
    added++;
  };
  if (map)
    for (const tok of map.tk) {
      if (state.list.some(entry => entry.tk === tok.id)) continue;
      const pg = Engine.mapTokenPg(tok);
      push({ nome: tok.nome, tk: tok.id, pg, mod: pg >= 0 ? Engine.initiativeTotal(Core.game.pl[pg]) : 0, pf: tok.pf, pfmax: tok.pfmax });
    }
  Core.game.pl.forEach((character, i) => {
    if (!state.list.some(entry => entry.pg === i)) push({ nome: Core.pgName(i), pg: i, mod: Engine.initiativeTotal(character) });
  });
  Core.save();
  renderInit();
  return added;
}
/* "Avvia scontro": i nemici del tracker tirano, i personaggi passano alla fase d'iniziativa */
function rollInitiative() {
  if (!initState().list.some(entry => entry.pg >= 0)) initFromMap();
  const state = initState(),
    seen = new Set();
  for (const entry of state.list) {
    let name = entry.nome;
    for (let n = 2; seen.has(Core.normText(name)); n++) name = `${entry.nome} ${n}`;
    entry.nome = name; /* nello scontro due combattenti non possono avere lo stesso nome */
    seen.add(Core.normText(name));
    if (entry.pg >= 0) entry.ini = null;
  }
  Engine.startEncounter(state.list.filter(entry => entry.pg < 0).map(entry => ({ name: entry.nome, mod: entry.mod })));
}
function nextTurn() {
  const state = initState();
  if (!state.list.length) return;
  if (Engine.initiativeOpen()) {
    UI.showError('Prima si tira l’iniziativa.');
    return;
  }
  state.turn++;
  if (state.turn >= state.list.length) {
    state.turn = 0;
    state.round++;
  }
  Events.emit('initTurn');
  Core.save();
  renderInit();
}
function renderInit() {
  const box = $('#gini');
  if (!box) return;
  if (box.contains(document.activeElement)) {
    initDirty = true;
    return;
  }
  initDirty = false;
  const state = initState(),
    view = UI.initiativeView(),
    waiting = Engine.initiativeWaiting();
  $('#ground').textContent = view.pending
    ? 'In attesa dell’iniziativa dei personaggi'
    : state.list.length
      ? `Round ${state.round} · turno di ${state.list[state.turn]?.nome || '—'}`
      : '';
  const typed = UI.diceMemo(box);
  box.innerHTML =
    state.list
      .map((entry, i) => {
        const hp = entryHp(entry),
          down = hp.pf === 0;
        const roll = entry.pg >= 0 && waiting.includes(entry.pg) ? UI.initiativeControls(entry.pg) : '';
        return `<div class="gir${i === state.turn && !view.pending ? ' on' : ''}${down ? ' down' : ''}${roll ? ' wait' : ''}"><input class="gii" data-giini="${entry.id}" value="${entry.ini ?? ''}" maxlength="3" inputmode="numeric" placeholder="—" aria-label="Iniziativa di ${escapeHtml(entry.nome)}" title="Iniziativa (mod. ${entry.mod >= 0 ? '+' : ''}${entry.mod})"><span class="gin">${escapeHtml(entry.nome)}${entry.pg >= 0 ? ' <small>PG</small>' : entry.tk ? ' <small>mappa</small>' : ''}</span><input class="gipf" data-gipf="${entry.id}" value="${hp.pf ?? ''}" maxlength="9" placeholder="PF" aria-label="Punti ferita di ${escapeHtml(entry.nome)}" title="Scrivi i PF (es. 12 o 12/20), oppure -7 per i danni e +5 per le cure"><small class="gimax">/${hp.pfmax ?? '—'}</small><button class="cd" type="button" data-gidel="${entry.id}" aria-label="Togli ${escapeHtml(entry.nome)} dall'iniziativa">×</button>${roll}</div>`;
      })
      .join('') || '<small>Nessun combattente. Importa le pedine della mappa o aggiungili a mano.</small>';
  box.insertAdjacentHTML('beforeend', UI.initiativeMasterButtons(view));
  typed();
}

/* ================= Suggeritore Master (chat privata) ================= */
function mapTagsOf(text) {
  const list = [],
    re = Engine.tagRegex();
  let match;
  while ((match = re.exec(text))) if (MAP_TAGS.includes(Engine.tagKind(match[1]))) list.push(match[0]);
  return list;
}
const stripMapTags = text =>
  text
    .replace(Engine.tagRegex(), tag => (mapTagsOf(tag).length ? '' : tag))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
function masterContext() {
  const game = Core.game,
    recent = game.log
      .slice(-12)
      .map(entry => (entry.r === 'dm' ? 'Narratore: ' : entry.r === 'pg' ? (entry.n || 'Giocatore') + ': ' : 'Programma: ') + entry.t.slice(0, 600))
      .join('\n');
  return [
    'PERSONAGGI DEL GRUPPO:\n' + game.pl.map(AI.pgSummary).join('\n'),
    game.secret ? 'TRAMA SEGRETA DEL MASTER:\n' + game.secret : '',
    master().notes ? 'NOTE SEGRETE DELLA SESSIONE:\n' + master().notes.slice(0, 2000) : '',
    AI.systemPromptDynamic(),
    recent ? 'ULTIMI MESSAGGI DELLA PARTITA:\n' + recent : ''
  ]
    .filter(Boolean)
    .join('\n\n');
}
async function copilotAsk(question) {
  question = String(question || '').trim();
  if (!question || sgBusy || !Core.game.started) return false;
  const chat = master().chat,
    session = Core.game;
  if (!UI.hasProvider()) {
    sgError = 'Serve un provider IA attivo nelle Impostazioni per usare il Suggeritore.';
    renderChat();
    return false;
  }
  chat.push({ r: 'me', t: question.slice(0, 2000) });
  sgBusy = true;
  sgError = '';
  renderChat();
  aiController = new AbortController();
  try {
    const messages = chat.slice(-10).map(item => ({ role: item.r === 'me' ? 'user' : 'assistant', content: item.t }));
    const text = await AI.askAI(Data.COPILOT_PROMPT + '\n\n' + masterContext(), messages, { signal: aiController.signal, temperature: 0.8 });
    if (Core.game === session) {
      chat.push({ r: 'ai', t: String(text).slice(0, 6000) });
      if (chat.length > 40) chat.splice(0, chat.length - 40);
      Core.save();
    }
  } catch (err) {
    sgError = err.stopped ? 'Richiesta interrotta.' : err.message;
  } finally {
    sgBusy = false;
    aiController = null;
    renderChat();
  }
  return true;
}
/* invia alla mappa i tag [MAPPA]/[ELEMENTO]/[PEDINA]/[MUOVI] di un suggerimento */
async function sendToMap(text) {
  const tags = mapTagsOf(text);
  if (!tags.length) return 0;
  await Engine.processNarratorTags(tags.join('\n'));
  Core.save();
  UI.mapNotify('');
  UI.renderMap();
  renderInit();
  return tags.length;
}
function chatMessageHtml(item, i) {
  if (item.r === 'me') return `<div class="sgm me">${escapeHtml(item.t)}</div>`;
  const tags = mapTagsOf(item.t);
  return `<div class="sgm ai">${UI.miniMarkdown(item.t.replace(Engine.tagRegex(), '').replace(/\n{3,}/g, '\n\n').trim())}${tags.length ? `<div class="gtags">${tags.map(tag => `<code>${escapeHtml(tag)}</code>`).join('')}</div>` : ''}<div class="sga">${tags.length ? `<button type="button" class="pri" data-sgmap="${i}">➜ Mappa (${tags.length})</button>` : ''}<button type="button" data-sgnar="${i}">➜ Narrazione</button><button type="button" data-sgnote="${i}">➜ Note segrete</button></div></div>`;
}
function renderChat() {
  const list = $('#sgl');
  if (!list) return;
  list.innerHTML =
    (master().chat.map(chatMessageHtml).join('') || '<small>Chiedi al Suggeritore un PNG, un incontro, una descrizione o un bottino. I giocatori non vedono questa chat.</small>') +
    (sgBusy ? UI.TYPING_DOTS : '') +
    (sgError ? `<p class="errt">${escapeHtml(sgError)}</p>` : '');
  list.scrollTop = list.scrollHeight;
  $$('[data-sgq], #sggo').forEach(button => (button.disabled = sgBusy));
}

/* ================= Gobbo (modalità regista) ================= */
const DICE_TAG_RE = /\[\s*DADO\b\s*:?\s*([^\[\]\n]{0,200})\]/gi;
/* tira i [DADO formula="…" per="…"] del Gobbo: il risultato lo vede solo il Master */
function resolveGobbo(text) {
  const rolls = [];
  const out = String(text).replace(DICE_TAG_RE, (all, raw) => {
    const attrs = Engine.mapParseAttrs(raw).attrs,
      formula = attrs.formula || (/\d*d\d+(?:\s*[+-]\s*\d+)*/i.exec(raw) || [''])[0],
      label = attrs.per || attrs.motivo || raw.replace(formula, '').replace(/^[\s,:]+|[\s,]+$/g, '').replace(/^formula=\S+\s*/i, ''),
      entry = rolls.length < 12 ? hiddenRoll(formula, label) : null;
    if (!entry) return all;
    rolls.push(entry);
    return `🎲 ${label ? label + ': ' : ''}${entry.d}`;
  });
  return { t: out.slice(0, 8000), rolls, at: Core.game.log.length };
}
async function gobboAsk(extra, isQuestion, direction) {
  if (gobboBusy || !Core.game.started) return false;
  const session = Core.game;
  if (!UI.hasProvider()) {
    gobboError = 'Serve un provider IA attivo nelle Impostazioni per il Gobbo.';
    renderGobbo();
    return false;
  }
  gobboBusy = true;
  gobboError = '';
  renderGobbo();
  aiController = new AbortController();
  try {
    const notes = [
      extra ? 'ISTRUZIONE DEL PROGRAMMA: ' + extra : '',
      isQuestion ? "L'ultimo messaggio è una DOMANDA dei giocatori: prepara solo la risposta, senza far accadere nulla." : '',
      direction ? 'INDICAZIONI DEL MASTER PER QUESTA SCENA: ' + direction : '',
      master().notes ? 'NOTE SEGRETE DEL MASTER: ' + master().notes.slice(0, 1500) : ''
    ]
      .filter(Boolean)
      .join('\n');
    const text = await AI.askAI(AI.systemPromptStatic() + '\n\n' + Data.DIRECTOR_RULES, AI.buildMessages(notes, AI.systemPromptDynamic()), {
      signal: aiController.signal,
      temperature: 0.85
    });
    if (Core.game === session) {
      master().gobbo.unshift(resolveGobbo(text));
      master().gobbo.length = Math.min(master().gobbo.length, 12);
      Core.save();
    }
  } catch (err) {
    gobboError = err.stopped ? 'Richiesta interrotta.' : err.message;
  } finally {
    gobboBusy = false;
    aiController = null;
    renderGobbo();
    applyRegiaUi();
  }
  return true;
}
/* sezioni "### TITOLO" del Gobbo */
function gobboSections(text) {
  const parts = [];
  let current = null;
  for (const line of String(text).split('\n')) {
    const head = /^\s*#{2,4}\s*(.+?)\s*$/.exec(line);
    if (head) {
      current = { h: head[1].replace(/[*:]+/g, '').trim(), t: '' };
      parts.push(current);
    } else if (current) current.t += line + '\n';
    else if (line.trim()) {
      current = { h: 'DA LEGGERE', t: line + '\n' };
      parts.push(current);
    }
  }
  return parts.map(part => ({ h: part.h, t: part.t.trim() })).filter(part => part.t);
}
const readPart = card => {
  const parts = gobboSections(card.t),
    read = parts.find(part => /leggere/i.test(part.h));
  return (read || parts[0] || { t: card.t }).t;
};
function renderGobbo() {
  const list = $('#ggob');
  if (!list) return;
  list.innerHTML =
    (gobboBusy ? `<div class="gcard">Il Gobbo prepara la scena ${UI.TYPING_DOTS}</div>` : '') +
    (gobboError ? `<p class="errt">${escapeHtml(gobboError)}</p>` : '') +
    (master()
      .gobbo.map(
        (card, i) =>
          `<article class="gcard${i ? ' old' : ''}">${gobboSections(card.t)
            .map(part => `<section class="gsect${/leggere/i.test(part.h) ? ' read' : ''}"><h4>${escapeHtml(part.h)}</h4>${UI.miniMarkdown(part.t)}</section>`)
            .join('')}<div class="sga"><button type="button" class="pri" data-gbpub="${i}">📜 Leggi ai giocatori</button><button type="button" data-gbedit="${i}">✎ Modifica prima</button><button type="button" class="cd" data-gbdel="${i}" aria-label="Elimina la scheda del Gobbo">×</button></div></article>`
      )
      .join('') || (gobboBusy ? '' : '<small>Quando i giocatori agiscono il Gobbo prepara qui scena, tiri nascosti e battute dei PNG. Solo tu li vedi.</small>'));
  const ask = $('#ggask');
  if (ask) ask.disabled = gobboBusy;
}

/* ================= pannello ================= */
function buildPanel() {
  const panel = $('#gpan');
  if (!panel || built) return;
  built = true;
  panel.innerHTML = `<div class="ghd"><h3>Schermo del Master</h3><small id="gmode"></small></div>
 <div id="gwait" class="gwait" role="status" hidden>⏳ I giocatori attendono la tua narrazione.</div>
 <section class="gsec" id="gsscr" hidden><h3>📜 Copione Attivo</h3><div id="scrg" class="scrbox"></div></section>
 <section class="gsec" id="gsnar"><h3>Narrazione del Master</h3>
  <textarea id="gnar" rows="4" maxlength="8000" placeholder="Racconta a parole tue: «un goblin vi assale», «Borin: prova di acrobazia». Valgono anche i tag [PROVA …]." aria-label="Narrazione del Master"></textarea>
  <div class="row"><button type="button" id="gpub" class="pri">Pubblica come Narratore</button></div>
  <label class="ck"><input type="checkbox" id="gauto" checked><span>Regista automatico (con una chiave API il testo va anche all’IA)</span></label>
 </section>
 <section class="gsec" id="gsgob"><h3>Il Gobbo</h3>
  <small>Il Gobbo legge la partita e prepara per te scena, tiri dietro le quinte e battute dei PNG.</small>
  <div class="row"><input id="ggdir" maxlength="300" placeholder="Indicazioni facoltative: es. arriva una pattuglia" aria-label="Indicazioni per il Gobbo"><button type="button" id="ggask">Chiedi al Gobbo</button></div>
  <div id="ggob" class="ggob"></div>
 </section>
 <section class="gsec" id="gssg"><h3>Suggeritore Master</h3>
  <div class="row gq"><button type="button" data-sgq="png">👤 PNG</button><button type="button" data-sgq="incontro">⚔ Incontro</button><button type="button" data-sgq="descrizione">🕯 Descrizione</button><button type="button" data-sgq="bottino">💰 Bottino</button></div>
  <div id="sgl" class="sgl" aria-live="polite"></div>
  <div class="row"><input id="sgin" maxlength="2000" placeholder="Chiedi al Suggeritore…" aria-label="Domanda al Suggeritore"><button type="button" id="sggo">Chiedi</button></div>
 </section>
 <section class="gsec"><h3>Dadi nascosti</h3>
  <div class="row gdice">${DIE_FACES.map(face => `<button type="button" data-ghd="${face}">d${face}</button>`).join('')}</div>
  <div class="row"><input id="ghf" maxlength="40" placeholder="Formula, es. 1d20+5" aria-label="Formula del tiro nascosto"><input id="ghlab" maxlength="80" placeholder="Motivo (facoltativo)" aria-label="Motivo del tiro nascosto"><button type="button" id="ghgo">Tira</button></div>
  <div id="ghl" class="ghl"></div>
 </section>
 <section class="gsec"><h3>Iniziativa</h3>
  <small id="ground" class="ground"></small>
  <div id="gini" class="gini"></div>
  <div class="row"><button type="button" id="giimp">Importa pedine e personaggi</button><button type="button" id="giroll">Avvia scontro</button><button type="button" id="ginext" class="pri">Turno successivo ➜</button></div>
  <div class="row"><input id="gin" maxlength="40" placeholder="Nome" aria-label="Nome del combattente"><input id="ginmod" type="number" min="-10" max="20" placeholder="Mod." aria-label="Modificatore d'iniziativa"><input id="ginpf" type="number" min="1" max="9999" placeholder="PF" aria-label="Punti ferita"><button type="button" id="giadd">+ Aggiungi</button></div>
  <button type="button" id="giclr" class="lnk">Svuota il tracker</button>
 </section>
 <section class="gsec"><h3>Note segrete della sessione</h3>
  <textarea id="gnotes" rows="6" maxlength="8000" placeholder="Solo per te: segreti, piani dei PNG, idee per la prossima scena." aria-label="Note segrete della sessione"></textarea>
 </section>
 <section class="gsec"><h3>Vista e PIN</h3>
  <small>La Vista Giocatori nasconde questo pannello, la nebbia di guerra, le pedine coperte, i PF dei mostri e la trama: usala quando condividi lo schermo. Con un PIN, per tornare alla Vista Master serve inserirlo.</small>
  <div class="row"><button type="button" id="gplay">👁 Passa alla Vista Giocatori</button></div>
  <div class="row"><input id="gpin" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password" placeholder="Nuovo PIN (4-12 cifre)" aria-label="Nuovo PIN del Master"><button type="button" id="gpinset">Imposta PIN</button><button type="button" id="gpinclr" class="lnk">Rimuovi PIN</button></div>
  <small id="gpinst" role="status"></small>
 </section>`;
}
function renderMasterPanel() {
  const panel = $('#gpan');
  if (!panel || !Core.game.started) return;
  buildPanel();
  const mode = regiaMode(),
    state = master();
  $('#gmode').textContent = 'Regia: ' + regiaInfo(mode).nome;
  $('#gwait').hidden = !state.wait;
  $('#gsnar').hidden = mode === 'ai_full';
  $('#gsgob').hidden = mode !== 'hybrid_director';
  $('#gssg').hidden = mode !== 'hybrid_copilot';
  const draft = $('#gnar');
  if (document.activeElement !== draft && draft.value !== state.draft) draft.value = state.draft;
  const notes = $('#gnotes');
  if (document.activeElement !== notes && notes.value !== state.notes) notes.value = state.notes;
  $('#gpinst').textContent = state.pin ? 'PIN attivo.' : 'Nessun PIN impostato.';
  $('#gauto').checked = !state.autoOff;
  renderRolls();
  renderInit();
  renderChat();
  renderGobbo();
  /* riquadro «Copione Attivo» (Fase 8, js/ui/script-panel.js, caricato dopo questo file) */
  if ('renderScriptPanel' in UI) UI.renderScriptPanel();
}

/* ================= eventi ================= */
function onClick(event) {
  const target = event.target.closest('button');
  if (!target || !Core.game.started) return;
  const state = master();
  if (target.id === 'gpub') masterPublish($('#gnar').value);
  else if (target.id === 'gplay') setMasterView(false);
  else if (target.dataset.ghd) addHiddenRoll('1d' + target.dataset.ghd, $('#ghlab').value.trim());
  else if (target.id === 'ghgo') {
    const entry = addHiddenRoll($('#ghf').value.trim(), $('#ghlab').value.trim());
    if (!entry) $('#ghl').insertAdjacentHTML('afterbegin', '<p class="errt">Formula non valida (es. 2d6+3).</p>');
  } else if (target.id === 'giimp') initFromMap();
  else if (target.id === 'giroll') rollInitiative();
  else if (target.id === 'ginext') nextTurn();
  else if (target.id === 'giclr') {
    state.init = { list: [], turn: 0, round: 1 };
    Core.save();
    renderInit();
  } else if (target.id === 'giadd') {
    const name = $('#gin').value.trim();
    if (!name || state.init.list.length >= 30) return;
    const pf = parseInt($('#ginpf').value, 10);
    state.init.list.push({
      id: Core.newId(),
      nome: name.slice(0, 40),
      ini: null,
      mod: Core.clampInt($('#ginmod').value, 0, -10, 20),
      pf: pf > 0 ? pf : null,
      pfmax: pf > 0 ? pf : null,
      tk: '',
      pg: -1
    });
    $('#gin').value = $('#ginpf').value = $('#ginmod').value = '';
    Core.save();
    renderInit();
  } else if (target.dataset.gidel) {
    const list = state.init.list,
      i = list.findIndex(entry => entry.id === target.dataset.gidel);
    if (i < 0) return;
    list.splice(i, 1);
    if (state.init.turn >= list.length) state.init.turn = 0;
    else if (i < state.init.turn) state.init.turn--;
    Core.save();
    renderInit();
  } else if (target.dataset.sgq) copilotAsk(QUICK_ASKS[target.dataset.sgq]);
  else if (target.id === 'sggo') {
    const input = $('#sgin');
    if (input.value.trim()) copilotAsk(input.value).then(() => (input.value = ''));
  } else if (target.dataset.sgmap !== undefined) {
    const item = state.chat[+target.dataset.sgmap];
    if (item)
      sendToMap(item.t).then(count => {
        target.textContent = count ? `✓ Sulla mappa (${count})` : 'Nessun tag per la mappa';
      });
  } else if (target.dataset.sgnar !== undefined) {
    const item = state.chat[+target.dataset.sgnar];
    if (!item) return;
    state.draft = stripMapTags(item.t).slice(0, 8000);
    $('#gnar').value = state.draft;
    Core.save();
    $('#gnar').focus();
  } else if (target.dataset.sgnote !== undefined) {
    const item = state.chat[+target.dataset.sgnote];
    if (!item) return;
    state.notes = (state.notes ? state.notes + '\n\n' : '') + stripMapTags(item.t);
    state.notes = state.notes.slice(-8000);
    $('#gnotes').value = state.notes;
    Core.save();
    target.textContent = '✓ Nelle note';
  } else if (target.id === 'ggask') gobboAsk('', false, $('#ggdir').value.trim());
  else if (target.dataset.gbpub !== undefined) {
    const card = state.gobbo[+target.dataset.gbpub];
    if (card) masterPublish(readPart(card));
  } else if (target.dataset.gbedit !== undefined) {
    const card = state.gobbo[+target.dataset.gbedit];
    if (!card) return;
    state.draft = readPart(card);
    $('#gnar').value = state.draft;
    Core.save();
    $('#gnar').focus();
  } else if (target.dataset.gbdel !== undefined) {
    state.gobbo.splice(+target.dataset.gbdel, 1);
    Core.save();
    renderGobbo();
  } else if (target.id === 'gpinset') {
    const pin = $('#gpin').value.trim();
    if (!/^\d{4,12}$/.test(pin)) {
      $('#gpinst').textContent = 'Il PIN deve avere da 4 a 12 cifre.';
      return;
    }
    state.pin = pinHash(pin);
    $('#gpin').value = '';
    Core.save();
    $('#gpinst').textContent = 'PIN attivo.';
  } else if (target.id === 'gpinclr') {
    state.pin = '';
    Core.save();
    $('#gpinst').textContent = 'Nessun PIN impostato.';
  }
}
function onChange(event) {
  const target = event.target,
    state = master();
  if (target.id === 'gauto') {
    state.autoOff = !target.checked;
    Core.save();
  } else if (target.dataset.giini) {
    const entry = state.init.list.find(item => item.id === target.dataset.giini);
    if (!entry) return;
    entry.ini = /^-?\d{1,2}$/.test(target.value.trim()) ? +target.value : null;
    Events.emit('initEdited', entry);
    sortInit();
    Core.save();
    target.blur();
    renderInit();
  } else if (target.dataset.gipf) {
    const entry = state.init.list.find(item => item.id === target.dataset.gipf);
    if (!entry) return;
    setEntryHp(entry, target.value);
    target.value = entryHp(entry).pf ?? '';
    initDirty = true;
  }
}
function onInput(event) {
  const target = event.target;
  if (target.id === 'gnotes') {
    master().notes = target.value.slice(0, 8000);
    Core.saveSoon();
  } else if (target.id === 'gnar') {
    master().draft = target.value.slice(0, 8000);
    Core.saveSoon();
  }
}
function onKeydown(event) {
  if (event.key !== 'Enter' || event.shiftKey) return;
  const map = { sgin: '#sggo', ghf: '#ghgo', ghlab: '#ghgo', gin: '#giadd', ginpf: '#giadd', ginmod: '#giadd', gpin: '#gpinset', ggdir: '#ggask' };
  if (map[event.target.id]) {
    event.preventDefault();
    $(map[event.target.id]).click();
  } else if (event.target.dataset.gipf || event.target.dataset.giini) {
    event.preventDefault();
    event.target.blur();
  }
}

function init() {
  fillRegiaSelects();
  const panel = $('#gpan');
  if (panel) {
    panel.addEventListener('click', onClick);
    panel.addEventListener('change', onChange);
    panel.addEventListener('input', onInput);
    panel.addEventListener('keydown', onKeydown);
    panel.addEventListener('focusout', () =>
      setTimeout(() => {
        if (initDirty && !$('#gini').contains(document.activeElement)) renderInit();
      }, 0)
    );
  }
  const regiaSel = $('#regia');
  if (regiaSel) regiaSel.addEventListener('change', syncRegiaSelects);
  const setSel = $('#setregia');
  if (setSel)
    setSel.addEventListener('change', () => {
      setRegia(setSel.value);
      syncRegiaSelects();
    });
  const viewButton = $('#mvb');
  if (viewButton) viewButton.addEventListener('click', askMasterView);
  const pinOk = $('#mpinok');
  if (pinOk) {
    pinOk.addEventListener('click', confirmPin);
    $('#mpincx').addEventListener('click', () => $('#mpind').close());
    $('#mpinin').addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmPin();
      }
    });
  }
  const tab = $('[data-t="g"]');
  if (tab)
    tab.addEventListener('click', () => {
      renderMasterPanel();
      const badge = $('#gtbd');
      if (badge) badge.hidden = true;
    });
  Events.on('state', () => {
    if (viewGame !== Core.game) {
      /* campagna appena aperta: con un PIN si parte dalla Vista Giocatori */
      viewGame = Core.game;
      viewMaster = !(Core.game.master && Core.game.master.pin);
      sgError = gobboError = '';
      if (aiController) aiController.abort();
      applyRegiaUi();
      return;
    }
    const body = document.body;
    if (body.dataset.rg !== regiaMode() || body.dataset.mv !== (isMasterView() ? 'master' : 'players')) applyRegiaUi();
    else if ($('#gpan') && !$('#gpan').hidden) renderMasterPanel();
    else syncRegiaSelects();
  });
  Events.on('mapHp', () => renderInit());
  applyRegiaUi();
}
init();

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  regiaMode,
  regiaFog,
  isMasterView,
  setRegia,
  setMasterView,
  applyRegiaUi,
  syncRegiaSelects,
  masterReply,
  masterPublish,
  hiddenRoll,
  addHiddenRoll,
  initFromMap,
  rollInitiative,
  nextTurn,
  copilotAsk,
  sendToMap,
  gobboAsk,
  resolveGobbo,
  renderMasterPanel,
  pinHash
});
Object.defineProperty(UI, 'masterBusy', {
  get: () => sgBusy || gobboBusy,
  enumerable: true,
  configurable: true
});
})(window.Cronache);
