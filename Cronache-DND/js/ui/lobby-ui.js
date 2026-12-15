/* =====================================================================================
   CRONACHE — js/ui/lobby-ui.js
   Pannello "Lobby & Schermo Tavolo" (dialog #lobbyd): Ospita la stanza (Master), Entra come
   Giocatore, Collega come Schermo Tavolo. Disegna Core.lobby e inoltra i comandi a
   Cronache.Net (js/net/lobby.js); si ridisegna a ogni Events 'lobby'.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, Net, UI } = C;
const { $, escapeHtml } = Core;

const dialog = $('#lobbyd');
let drawn = '';

const badge = (text, kind) => `<span class="lbb${kind ? ' ' + kind : ''}">${text}</span>`;
const linkRow = (label, kind, value) =>
  `<div class="row lbl"><button type="button" data-lbcopy="${kind}">${label}</button><input readonly data-lblink="${kind}" value="${escapeHtml(value)}" aria-label="${label}"></div>`;
function hostHtml(lobby) {
  const options = peerId =>
    `<option value="-1">— nessun personaggio —</option>` +
    Core.game.pl
      .map((character, i) => `<option value="${i}"${character.ownerPeerId === peerId ? ' selected' : ''}>${escapeHtml(Core.pgName(i))}</option>`)
      .join('');
  const devices = lobby.peers
    .map(
      peer =>
        `<li><span class="lbn"><b>${escapeHtml(peer.name)}</b><small>${peer.role === 'display' ? 'Schermo Tavolo' : 'Giocatore'}</small></span>${badge(peer.online ? 'online' : 'offline', peer.online ? 'ok' : 'off')}${peer.role === 'client' ? badge(peer.ready ? 'pronto' : 'non pronto', peer.ready ? 'ok' : '') + `<select data-lbassign="${peer.id}" aria-label="Personaggio di ${escapeHtml(peer.name)}">${options(peer.id)}</select>` : ''}<button type="button" class="cd" data-lbkick="${peer.id}" aria-label="Rimuovi ${escapeHtml(peer.name)} dalla stanza">×</button></li>`
    )
    .join('');
  return `<p class="lbcode">${lobby.roomCode}</p>
 ${linkRow('Copia link Giocatore', 'player', Net.roomLink(lobby.roomCode))}
 ${linkRow('Copia link Schermo Tavolo', 'display', Net.roomLink(lobby.roomCode, true))}
 <h3>Dispositivi connessi</h3>
 <ul class="lbpeers">${devices || '<li><small>Ancora nessuno: condividi il codice o uno dei link.</small></li>'}</ul>
 <div class="row"><button type="button" data-lbclose>Chiudi la stanza</button></div>`;
}
function clientHtml(lobby) {
  const party = lobby.pgs
    .map(pg => {
      const action = pg.mine
        ? badge('il tuo', 'ok') + `<button type="button" data-lbrelease>Lascia</button>`
        : pg.free
          ? `<button type="button" class="pri" data-lbclaim="${pg.i}">Gioca con questo</button>`
          : badge('di ' + escapeHtml(pg.owner || 'un altro'), 'off');
      return `<li><span class="lbn"><b>${escapeHtml(pg.nome)}</b><small>${escapeHtml(pg.sub)}</small></span>${action}</li>`;
    })
    .join('');
  const roster = Core.roster
    .map(
      character =>
        `<button type="button" data-lbbring="${character.id}">Porta ${escapeHtml(character.nome || 'Senza nome')}</button>`
    )
    .join('');
  const online = lobby.status === 'connesso';
  return `<p class="lbcode">${lobby.roomCode}</p>
 <p><b>${escapeHtml(lobby.name)}</b>, scegli il tuo personaggio.</p>
 <ul class="lbpeers">${party || '<li><small>In attesa del party del Master…</small></li>'}</ul>
 <h3>Porta un tuo personaggio</h3>
 <div class="row">${roster}<button type="button" data-lbnew>Crea un personaggio</button></div>
 <div class="row">${lobby.pgs.some(pg => pg.mine) ? '<button type="button" class="pri" data-lbgo>Vai al tavolo ▶</button>' : ''}<button type="button" id="lbready" class="${lobby.ready ? 'pri' : ''}" aria-pressed="${lobby.ready}"${online ? '' : ' disabled'}>${lobby.ready ? '✓ Pronto' : 'Pronto'}</button><button type="button" data-lbleave>Esci dalla stanza</button></div>`;
}
const displayHtml = lobby => `<p class="lbcode">${lobby.roomCode}</p>
 <p>Questo dispositivo è lo <b>Schermo Tavolo</b>: mostra mappa, iniziativa e cronaca, senza personaggi.</p>
 <div class="row"><button type="button" data-lbleave>Esci dalla stanza</button></div>`;

function render() {
  const lobby = Core.lobby;
  document.body.dataset.net = lobby.role;
  const label = $('#lobbyt .bl'),
    room = $('#room'),
    code = lobby.role === 'solo' ? '' : lobby.roomCode.replace('CRONACHE-', '');
  /* la voce del menu mostra il codice della stanza; nell'intestazione l'indicatore compare solo da connessi */
  if (label) label.textContent = code ? ' · ' + code : '';
  if (room) {
    room.hidden = !code;
    room.querySelector('.bl').textContent = code;
    const roleName = lobby.role === 'host' ? 'Master' : lobby.role === 'client' ? 'Giocatore' : 'Schermo Tavolo';
    room.setAttribute('aria-label', code ? `Stanza ${code} (${roleName}): apri la lobby` : 'Stanza multigiocatore');
    room.title = room.getAttribute('aria-label');
    room.classList.toggle('on', ['aperta', 'connesso'].includes(lobby.status));
  }
  if (!dialog.open) return;
  const solo = lobby.role === 'solo';
  $('#lbjoin').hidden = !solo;
  $('#lbroom').hidden = solo;
  $('#lbhostb').disabled = !Core.game.started;
  $('#lbhosth').textContent = Core.game.started
    ? 'Apre una stanza per la campagna aperta: i giocatori si collegano con il loro dispositivo.'
    : 'Apri o crea prima una campagna: poi potrai ospitarla da qui.';
  $('#lbstat').textContent = [lobby.status, lobby.note].filter(Boolean).join(' · ');
  $('#lberr').textContent = lobby.error;
  const html = solo ? '' : lobby.role === 'host' ? hostHtml(lobby) : lobby.role === 'client' ? clientHtml(lobby) : displayHtml(lobby);
  if (html !== drawn) {
    drawn = html;
    $('#lbroom').innerHTML = html;
  }
}
function openLobby(code) {
  if (code) $('#lbcode').value = code;
  if (!$('#lbname').value) $('#lbname').value = Core.lobby.name;
  if (!dialog.open) dialog.showModal();
  render();
}
function closeLobby() {
  if (dialog.open) dialog.close();
}
async function join(role) {
  $('#lberr').textContent = '';
  if (role === 'client' && !$('#lbname').value.trim()) {
    $('#lberr').textContent = 'Scrivi il tuo nome: il Master lo vede nella lobby.';
    $('#lbname').focus();
    return;
  }
  try {
    await Net.joinRoom($('#lbcode').value, role, role === 'display' ? '' : $('#lbname').value);
  } catch (err) {
    $('#lberr').textContent = err.message;
  }
}
function copyLink(kind) {
  const input = dialog.querySelector(`[data-lblink="${kind}"]`);
  if (!input) return;
  const done = () => UI.toast('Link copiato.');
  const fallback = () => {
    input.select();
    if (document.execCommand('copy')) done();
    else UI.toast('Copia il link selezionato con Ctrl+C.');
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(input.value).then(done, fallback);
  else fallback();
}

$('#lobbyb').addEventListener('click', () => openLobby());
$('#lobbyt').addEventListener('click', () => openLobby());
$('#room').addEventListener('click', () => openLobby());
$('#lbx').addEventListener('click', closeLobby);
$('#lbhostb').addEventListener('click', async () => {
  try {
    await Net.hostRoom();
    if (document.body.dataset.v !== 'play') UI.navigate('play');
  } catch (err) {
    $('#lberr').textContent = err.message;
  }
});
$('#lbplay').addEventListener('click', () => join('client'));
$('#lbtv').addEventListener('click', () => join('display'));
dialog.addEventListener('click', event => {
  const elem = event.target.closest('button');
  if (!elem) return;
  const data = elem.dataset;
  if (data.lbcopy) copyLink(data.lbcopy);
  else if (data.lbclose !== undefined || data.lbleave !== undefined) {
    Net.leaveRoom();
    render();
  } else if (data.lbkick) Net.removePeer(data.lbkick);
  else if (data.lbclaim !== undefined) Net.claimPg(+data.lbclaim);
  else if (data.lbrelease !== undefined) Net.releasePg();
  else if (data.lbbring) Net.bringPg(data.lbbring);
  else if (data.lbnew !== undefined) {
    closeLobby();
    UI.newPgEditor();
  } else if (elem.id === 'lbready') Net.setReady(!Core.lobby.ready);
  else if (elem.dataset.lbgo != null) UI.closeLobby();
});
dialog.addEventListener('change', event => {
  const peerId = event.target.dataset && event.target.dataset.lbassign;
  if (peerId) Net.assignPg(peerId, +event.target.value);
});

Events.on('lobby', render);
Events.on('lobby:invite', code => openLobby(code));
Events.on('state', () => {
  if (dialog.open) render();
});

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  openLobby,
  closeLobby,
  renderLobby: render
});
})(window.Cronache);
