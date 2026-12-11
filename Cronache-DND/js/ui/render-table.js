/* =====================================================================================
   CRONACHE — js/ui/render-table.js
   Partita condivisa vista da un dispositivo remoto (Giocatore o Schermo Tavolo): disegna ciò
   che js/net/sync.js riceve dal Master, più la barra del party e il tracker d'iniziativa.
   body[data-remote] = "client" | "display": che cosa si vede lo decidono i CSS.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, UI } = C;
const { $, $$, escapeHtml } = Core;

let mapId = '',
  sheetDirty = false;

function memberState(character) {
  if (character.mF >= 3) return 'morto';
  const list = [...character.cond];
  if (character.esaur) list.push('esaurimento ' + character.esaur);
  return list.join(', ');
}
/* il Giocatore ha già la propria scheda: la barra riassume gli altri; lo Schermo Tavolo li mostra tutti */
function renderParty() {
  const bar = $('#party'),
    game = Core.game;
  const members = game.remote ? game.pl.map((character, i) => ({ character, i })).filter(item => item.i !== game.you) : [];
  bar.hidden = !members.length;
  bar.innerHTML = members
    .map(({ character, i }) => {
      const ratio = character.pfmax ? Math.max(0, Math.min(1, character.pf / character.pfmax)) : 0,
        state = memberState(character);
      return `<div class="pm${character.pf === 0 ? ' dn' : ratio <= 0.5 ? ' low' : ''}"><b>${escapeHtml(Core.pgName(i))}</b><span>PF ${character.pf}/${character.pfmax}${character.pft ? ' +' + character.pft : ''}</span><i class="hb" aria-hidden="true"><i style="width:${Math.round(ratio * 100)}%"></i></i>${state ? `<small>${escapeHtml(state)}</small>` : ''}</div>`;
    })
    .join('');
}
function renderTracker() {
  const box = $('#trk'),
    tracker = Core.game.remote ? Core.game.tracker : null;
  box.hidden = !tracker || !tracker.active;
  if (box.hidden) {
    box.innerHTML = '';
    return;
  }
  const rows = tracker.list
    .map(
      item =>
        `<li class="${item.on ? 'on' : ''}${item.down ? ' dn' : ''}"${item.on ? ' aria-current="true"' : ''}><i class="cin">${item.init ?? '–'}</i><b>${escapeHtml(item.name)}</b>${item.note ? `<small>${escapeHtml(item.note)}</small>` : ''}${item.init == null && item.pg >= 0 ? UI.initiativeControls(item.pg) : ''}</li>`
    )
    .join('');
  const head = tracker.pending ? 'Iniziativa · Tirate!' : `Iniziativa · Round ${tracker.round}`;
  box.classList.toggle('pending', tracker.pending); /* più spazio: ci sono i comandi per tirare */
  UI.keepDice(box, () => (box.innerHTML = `<div class="trh"><b>${head}</b>${tracker.hiddenTurn ? '<span>Il Master sta agendo…</span>' : ''}</div><ol>${rows}</ol>`));
  box.querySelector('li.on')?.scrollIntoView({ block: 'nearest' });
}
function renderStatus() {
  const game = Core.game;
  $('#st').textContent = game.hostWait ? 'In attesa del Master…' : game.hostBusy ? 'Il Narratore sta scrivendo…' : '';
  $('#in').disabled = $('#go').disabled = game.you < 0;
}
function renderLog() {
  UI.drawLog();
  const log = $('#log');
  if (Core.game.hostBusy) log.insertAdjacentHTML('beforeend', UI.TYPING_BUBBLE);
  else log.lastElementChild?.classList.add('nw');
  log.scrollTop = log.scrollHeight;
}
/* non si ridisegna la scheda mentre il Giocatore ci sta scrivendo */
const typingInSheet = () => !!document.activeElement?.matches('#mini input, #mini textarea');
function renderSheet() {
  sheetDirty = typingInSheet();
  if (sheetDirty) return;
  UI.renderQuickSheet();
}
function showMapPanel() {
  $$('aside [data-p]').forEach(elem => (elem.hidden = elem.dataset.p !== 'm'));
  $$('[data-t]').forEach(elem => elem.setAttribute('aria-selected', String(elem.dataset.t === 'm')));
}
function onRemote({ first, parts }) {
  const role = Core.lobby.role,
    game = Core.game,
    display = role === 'display';
  document.body.dataset.remote = role;
  Core.emitState(); /* il pannello del Master passa alla Vista Giocatori */
  if (first) {
    mapId = game.map ? game.map.id : '';
    if (display) {
      showMapPanel();
      UI.closeLobby();
    }
    UI.navigate('play');
  }
  const newMap = !!game.map && game.map.id !== mapId;
  mapId = game.map ? game.map.id : '';
  if (document.body.dataset.v === 'play') {
    if (!first) {
      if (parts.pl || parts.meta) {
        UI.renderTurnChips();
        renderSheet();
        UI.renderFreeRollOptions();
      }
      if (parts.log || parts.meta || parts.pend) renderLog();
    }
    renderStatus();
    if (display) {
      showMapPanel();
      UI.renderMap();
    } else if (newMap) UI.mapNotify('new');
    else if (parts.map !== undefined || parts.tracker || parts.pl) UI.renderMap();
  }
  document.body.classList.toggle('nomap', !game.map);
  renderParty();
  renderTracker();
  /* dopo il tracker: tiri richiesti, card e campo di testo seguono anche la fase d'iniziativa */
  if (document.body.dataset.v === 'play' && (first || parts.pend || parts.pl || parts.tracker)) UI.renderRequests();
}
Events.on('remote', onRemote);
Events.on('remoteReject', ({ text, input }) => {
  UI.toast(text, 'err');
  const box = $('#in');
  if (input && !box.value) box.value = input;
});
Events.on('remoteLeft', () => {
  delete document.body.dataset.remote;
  document.body.classList.remove('nomap');
  mapId = '';
  $('#st').textContent = '';
  $('#in').disabled = $('#go').disabled = false;
  renderParty();
  renderTracker();
  UI.navigate('home');
});
$('#mini').addEventListener('focusout', () =>
  setTimeout(() => {
    if (sheetDirty && Core.game.remote) renderSheet();
  }, 0)
);
})(window.Cronache);
