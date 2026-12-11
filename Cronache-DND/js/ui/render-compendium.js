/* =====================================================================================
   CRONACHE — js/ui/render-compendium.js
   Compendio Rapido D&D 5e
   Modale consultabile offline (data/compendium.js) con ricerca istantanea su incantesimi base
   SRD, condizioni di stato e azioni di combattimento, filtri per tipo e livello, e pulsante
   "Lancia / Usa" che agisce sul personaggio attivo della partita: spende lo slot giusto,
   aggiunge alla scheda l'attacco con incantesimo se manca e prepara l'azione nella casella del
   messaggio; per le condizioni le applica o le rimuove. Nella scheda rapida gli incantesimi
   conosciuti dal personaggio diventano pulsanti "Lancia".
   Nessun import/export: pubblica in window.Cronache.UI.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, UI } = C;
const { ABILITY_NAMES, CONDITIONS } = Data;
const { SPELLS, CONDITION_RULES, COMBAT_ACTIONS } = Data.COMPENDIUM;
const { $, $$, escapeHtml, normText } = Core;

const KIND_LABELS = { inc: 'Incantesimo', cond: 'Condizione', az: 'Azione di combattimento' };
const ENTRIES = [
  ...SPELLS.map((entry, i) => ({ kind: 'inc', i, entry })),
  ...CONDITION_RULES.map((entry, i) => ({ kind: 'cond', i, entry })),
  ...COMBAT_ACTIONS.map((entry, i) => ({ kind: 'az', i, entry }))
].map(item => ({
  ...item,
  name: normText(item.entry.n),
  text: normText([item.entry.n, item.entry.x, item.entry.s, item.entry.k, item.entry.t, item.entry.td].filter(Boolean).join(' '))
}));
let filter = 'all';
const levelLabel = level => (level ? level + '° livello' : 'Trucchetto');

/* ================= ricerca ================= */
function searchCompendium(query, kind = 'all', level = '') {
  const words = normText(query).split(' ').filter(Boolean);
  return ENTRIES.filter(
    item =>
      (kind === 'all' || item.kind === kind) &&
      (level === '' || (item.kind === 'inc' && String(item.entry.l) === String(level))) &&
      words.every(word => item.text.includes(word))
  ).sort((left, right) => {
    const score = item => (words.length && item.name.startsWith(words.join(' ')) ? 0 : words.every(word => item.name.includes(word)) ? 1 : 2);
    return score(left) - score(right) || (left.kind === 'inc' && right.kind === 'inc' ? left.entry.l - right.entry.l : 0) || left.name.localeCompare(right.name);
  });
}
function entryHtml(item) {
  const entry = item.entry,
    playing = Core.game.started && document.body.dataset.v === 'play',
    character = playing ? Core.currentPg() : null;
  let meta = KIND_LABELS[item.kind],
    body = `<p>${escapeHtml(entry.x)}</p>`,
    actions = '';
  if (item.kind === 'inc') {
    meta = `${levelLabel(entry.l)} · ${entry.s}${entry.conc ? ' · concentrazione' : ''}${entry.rit ? ' · rituale' : ''}`;
    body += `<dl class="cpm"><div><dt>Tempo</dt><dd>${escapeHtml(entry.t)}</dd></div><div><dt>Gittata</dt><dd>${escapeHtml(entry.r)}</dd></div><div><dt>Componenti</dt><dd>${escapeHtml(entry.c)}</dd></div><div><dt>Durata</dt><dd>${escapeHtml(entry.d)}</dd></div><div><dt>Classi</dt><dd>${escapeHtml(entry.k)}</dd></div>${entry.ts ? `<div><dt>Tiro salvezza</dt><dd>${ABILITY_NAMES[entry.ts]}</dd></div>` : ''}${entry.dmg ? `<div><dt>Danni</dt><dd>${escapeHtml(entry.dmg + (entry.td ? ' ' + entry.td : ''))}</dd></div>` : ''}${entry.cura ? `<div><dt>Cura</dt><dd>${escapeHtml(entry.cura)} + mod.</dd></div>` : ''}</dl>`;
    actions = `<button type="button" class="pri" data-cmpuse="inc:${item.i}">✦ Lancia${character ? ' · ' + escapeHtml(Core.pgName(Core.game.cur)) : ''}</button>`;
  } else if (item.kind === 'az') {
    meta = entry.t;
    if (entry.u) actions = `<button type="button" class="pri" data-cmpuse="az:${item.i}">Usa${character ? ' · ' + escapeHtml(Core.pgName(Core.game.cur)) : ''}</button>`;
  } else if (character) {
    if (entry.n === 'Esaurimento')
      actions = `<button type="button" data-cmpuse="cond:${item.i}:+">+1 livello a ${escapeHtml(Core.pgName(Core.game.cur))}</button><button type="button" data-cmpuse="cond:${item.i}:-">−1 livello</button><small>Livello attuale: ${character.esaur}</small>`;
    else if (CONDITIONS.includes(entry.n)) {
      const has = character.cond.includes(entry.n);
      actions = `<button type="button" data-cmpuse="cond:${item.i}" aria-pressed="${has}">${has ? 'Rimuovi da' : 'Applica a'} ${escapeHtml(Core.pgName(Core.game.cur))}</button>`;
    }
  }
  return `<details class="cpe cp-${item.kind}"><summary><span class="cpn">${escapeHtml(entry.n)}</span><small>${escapeHtml(meta)}</small></summary>${body}${actions ? `<div class="row cpa">${actions}</div>` : ''}</details>`;
}
function renderCompendium() {
  const list = $('#cmpl');
  if (!list) return;
  const results = searchCompendium($('#cmpq').value, filter, filter === 'inc' || filter === 'all' ? $('#cmplv').value : '');
  $$('#cmpd [data-cmpf]').forEach(button => button.setAttribute('aria-pressed', button.dataset.cmpf === filter));
  $('#cmplv').hidden = !(filter === 'inc' || filter === 'all');
  $('#cmpn').textContent = results.length
    ? `${results.length} ${results.length === 1 ? 'voce' : 'voci'}${Core.game.started && document.body.dataset.v === 'play' ? ' · i pulsanti agiscono su ' + Core.pgName(Core.game.cur) : ''}`
    : 'Nessun risultato.';
  list.innerHTML = results.map(entryHtml).join('');
  /* la voce che corrisponde alla ricerca si apre da sola */
  const query = normText($('#cmpq').value);
  if (results.length === 1 || (query && results.length && results[0].name.startsWith(query))) list.firstElementChild.open = true;
}
function openCompendium(query, kind) {
  $('#cmpq').value = query || '';
  filter = kind || 'all';
  $('#cmplv').value = '';
  renderCompendium();
  const dialog = $('#cmpd');
  if (!dialog.open) dialog.showModal();
  $('#cmpq').focus();
}

/* ================= Lancia / Usa ================= */
/* testo pronto nella casella del messaggio, con il cursore in fondo */
function prefillAction(text) {
  const input = $('#in');
  if (!input || input.disabled) return;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  input.setSelectionRange(text.length, text.length);
}
function castSpell(i) {
  const spell = SPELLS[i],
    character = Core.currentPg(),
    who = Core.pgName(Core.game.cur);
  let slotText = '';
  if (spell.l > 0) {
    let level = -1;
    for (let j = spell.l - 1; j < 9; j++)
      if (character.slot[j].t - character.slot[j].u > 0) {
        level = j;
        break;
      }
    if (level < 0) {
      UI.toast(`${who} non ha slot di ${spell.l}° livello o superiore disponibili.`, 'err');
      return false;
    }
    const slot = character.slot[level];
    slot.u++;
    slotText = ` (slot di ${level + 1}° livello)`;
    UI.logSystem(`${who} lancia ${spell.n} con uno slot di ${level + 1}° livello (rimasti ${slot.t - slot.u}/${slot.t}).`);
  }
  /* gli incantesimi con tiro per colpire servono come attacco della scheda per i tag [ATTACCO] */
  if (spell.atk && spell.dmg && Engine.matchAttack(character, spell.n, true) < 0 && character.att.length < 20)
    character.att.push(
      Core.cleanAttack({ nome: spell.n, tipo: 'inc', car: 'INC', comp: true, magia: 0, danno: spell.dmg, tipoD: spell.td || '', modD: false, prop: 'Incantesimo (dal Compendio)' })
    );
  Core.save();
  UI.renderQuickSheet();
  prefillAction(`Lancio ${spell.n}${slotText}${spell.atk || spell.ts || spell.cura || spell.dmg ? (spell.cura ? ' su ' : ' contro ') : ''}`);
  return true;
}
function useCompendiumEntry(code) {
  const [kind, index, sign] = code.split(':'),
    i = +index;
  if (!Core.game.started || document.body.dataset.v !== 'play') {
    UI.toast('Apri una partita per usarlo sul personaggio.', 'err');
    return;
  }
  if (UI.busy || Engine.rolling) {
    UI.toast('Aspetta che il Narratore finisca di rispondere.', 'err');
    return;
  }
  const character = Core.currentPg(),
    who = Core.pgName(Core.game.cur);
  if (!character) return;
  if (kind === 'inc') {
    if (castSpell(i)) $('#cmpd').close();
  } else if (kind === 'az') {
    const action = COMBAT_ACTIONS[i];
    if (!action || !action.u) return;
    $('#cmpd').close();
    prefillAction(action.u + ' ');
  } else if (kind === 'cond') {
    const condition = CONDITION_RULES[i];
    if (!condition) return;
    if (condition.n === 'Esaurimento') {
      const before = character.esaur;
      character.esaur = Math.max(0, Math.min(6, before + (sign === '-' ? -1 : 1)));
      if (character.esaur !== before) UI.logSystem(`${who}: esaurimento ${before} → ${character.esaur}.`);
    } else if (character.cond.includes(condition.n)) {
      Engine.removeCondition(character, condition.n);
      UI.logSystem(`${who} non è più ${condition.n.toLowerCase()}.`);
    } else {
      Engine.addCondition(character, condition.n);
      UI.logSystem(`${who} ora è ${condition.n.toLowerCase()}.`);
    }
    Core.save();
    UI.renderQuickSheet();
    renderCompendium();
  }
}

/* ================= incantesimi conosciuti nella scheda ================= */
function knownSpells(character) {
  const text = ' ' + normText([character.trucchetti, ...character.slot.map(slot => slot.l)].join(' ')) + ' ';
  return SPELLS.map((spell, i) => ({ spell, i })).filter(({ spell }) => text.includes(' ' + normText(spell.n) + ' '));
}
function spellButtonsHtml(character) {
  const list = knownSpells(character);
  return `<div class="spk">${list
    .map(
      ({ spell, i }) =>
        `<button type="button" class="spc" data-cmpcast="${i}" title="${escapeHtml(spell.x)}">✦ ${escapeHtml(spell.n)}<small>${spell.l ? spell.l + '°' : 'trucchetto'}</small></button>`
    )
    .join('')}<button type="button" class="spc lnk" data-cmpopen="inc">📖 Altri incantesimi</button></div>`;
}

/* ================= eventi ================= */
document.addEventListener('click', event => {
  const elem = event.target.closest && event.target.closest('[data-cmpopen],[data-cmpuse],[data-cmpcast],[data-cmpf]');
  if (!elem) return;
  if (elem.dataset.cmpopen !== undefined) openCompendium('', elem.dataset.cmpopen || 'all');
  else if (elem.dataset.cmpuse) useCompendiumEntry(elem.dataset.cmpuse);
  else if (elem.dataset.cmpcast) {
    if (!Core.game.started || UI.busy || Engine.rolling) return;
    castSpell(+elem.dataset.cmpcast);
  } else if (elem.dataset.cmpf) {
    filter = elem.dataset.cmpf;
    renderCompendium();
  }
});
$('#cmpq').addEventListener('input', renderCompendium);
$('#cmplv').addEventListener('change', renderCompendium);
$('#cmpx').addEventListener('click', () => $('#cmpd').close());

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  searchCompendium,
  renderCompendium,
  openCompendium,
  prefillAction,
  castSpell,
  useCompendiumEntry,
  knownSpells,
  spellButtonsHtml
});
})(window.Cronache);
