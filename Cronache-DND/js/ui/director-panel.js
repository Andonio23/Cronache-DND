/* =====================================================================================
   CRONACHE — js/ui/director-panel.js
   Regia segreta (Fase 7), Menu ≡ → Regia IA & Voce/Musica, riquadro #rgsd:
   - scheda segreta della campagna (game.secretPlot): antagonista, obiettivo, atto, indizi da disseminare
     (con quelli già seminati), colpo di scena; «✦ Genera / Rigenera Trama Segreta» (#rgplot) con una chiamata;
   - Orologi di Tensione (game.clocks): avanzano o arretrano di un passo, si aprono e si chiudono a mano;
   - ultimo piano <regia> scritto dal Narratore IA (game.regiaPlan), in sola lettura.
   Solo sul dispositivo del Master: sui dispositivi remoti (body[data-remote]) e nella Vista Giocatori
   (.solo-master) il riquadro non si vede, e comunque la partita ricevuta non contiene questi dati.
   Nessun import/export: pubblica in window.Cronache.UI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Events, UI } = C;
const { $, escapeHtml } = Core;

const DD = Data.DEEP_DIRECTION;
const ACTS = ['Atto 1 · Le premesse', 'Atto 2 · Il confronto', 'Atto 3 · La resa dei conti'];
let builtFor = null,
  plotBusy = false,
  plotStatus = '',
  plotController = null;

const usable = () => Core.game && Core.game.started && !Core.game.remote;
const plot = () => {
  if (!Core.game.secretPlot || !Array.isArray(Core.game.secretPlot.clues)) Core.game.secretPlot = Core.cleanSecretPlot(Core.game.secretPlot);
  return Core.game.secretPlot;
};

function skeleton() {
  return `<small class="rgnote">🔒 Solo su questo dispositivo: mai inviata a Giocatori o Schermo Tavolo, mai letta dalla voce.</small>
 <button type="button" id="rgplot" class="pri">✦ Genera / Rigenera Trama Segreta</button>
 <small id="rgplst" class="rgplst" role="status"></small>
 <label class="f"><span>Antagonista</span><input id="spant" data-sp="antagonist" maxlength="160" placeholder="Chi trama nell'ombra" autocomplete="off"></label>
 <label class="f"><span>Obiettivo</span><textarea id="spgoal" data-sp="goal" rows="2" maxlength="400" placeholder="Che cosa vuole ottenere, e come"></textarea></label>
 <label class="f"><span>Atto attuale</span><select id="spact" data-sp="currentAct">${ACTS.map((label, i) => `<option value="${i + 1}">${escapeHtml(label)}</option>`).join('')}</select></label>
 <label class="f"><span>Indizi da disseminare (uno per riga)</span><textarea id="spclues" data-sp="clues" rows="4" placeholder="Un indizio per riga"></textarea></label>
 <small id="spsown" class="spsown"></small>
 <label class="f"><span>Colpo di scena latente</span><textarea id="sptwist" data-sp="twist" rows="2" maxlength="400" placeholder="La verità che cambierà tutto"></textarea></label>
 <small class="thl">Orologi di Tensione</small>
 <div id="rgclk" class="rgclk"></div>
 <div class="rgadd"><input id="clkn" maxlength="60" placeholder="Nuovo orologio, es. Allarme delle guardie" aria-label="Nome del nuovo Orologio di Tensione" autocomplete="off"><select id="clkm" aria-label="Spicchi dell'orologio">${DD.CLOCK_SIZES.map(size => `<option value="${size}">${size}</option>`).join('')}</select><button type="button" id="clkadd">+ Orologio</button></div>
 <details class="rgpd"><summary>Ultimo piano del regista</summary><pre id="rgplan" class="rgplan"></pre></details>`;
}
const clockRow = (clock, i) => {
  const full = clock.current >= clock.max;
  return `<div class="rgck${full ? ' full' : ''}"><div class="rgckh"><b>${escapeHtml(clock.name)}</b><span class="rgckv">${clock.current}/${clock.max}${full ? ' · scatta!' : ''}</span></div><div class="rgpip" aria-hidden="true">${Array.from({ length: clock.max }, (_, j) => `<i${j < clock.current ? ' class="on"' : ''}></i>`).join('')}</div><div class="rgckb"><button type="button" data-clk="-1" data-ci="${i}" aria-label="Fai arretrare l'orologio ${escapeHtml(clock.name)}"${clock.current <= 0 ? ' disabled' : ''}>−</button><button type="button" data-clk="1" data-ci="${i}" aria-label="Fai avanzare l'orologio ${escapeHtml(clock.name)}"${full ? ' disabled' : ''}>+</button><button type="button" class="cd" data-clkdel="${i}" aria-label="Chiudi l'orologio ${escapeHtml(clock.name)}">×</button></div></div>`;
};
const setField = (elem, value) => {
  if (elem && document.activeElement !== elem && elem.value !== String(value)) elem.value = value;
};
function renderSecretDirection() {
  const box = $('#rgsp');
  if (!box) return;
  if (!usable()) {
    box.innerHTML = '';
    builtFor = null;
    return;
  }
  if (builtFor !== Core.game || !$('#rgplot')) {
    box.innerHTML = skeleton();
    builtFor = Core.game;
    plotStatus = '';
  }
  const sp = plot();
  setField($('#spant'), sp.antagonist);
  setField($('#spgoal'), sp.goal);
  setField($('#spact'), String(sp.currentAct));
  setField($('#spclues'), sp.clues.join('\n'));
  setField($('#sptwist'), sp.twist);
  $('#spsown').textContent = sp.clues.length
    ? `Indizi già seminati: ${sp.sown.length} di ${sp.clues.length}${sp.sown.length ? ' (' + sp.sown.map(i => i + 1).join(', ') + ')' : ''}.`
    : 'Nessun indizio: con una chiave IA il Narratore riempie la scheda alla prima risposta.';
  const clocks = Core.game.clocks || [];
  $('#rgclk').innerHTML = clocks.length
    ? clocks.map(clockRow).join('')
    : '<small>Nessun orologio aperto: il Narratore ne apre uno nei momenti critici, oppure aggiungilo qui.</small>';
  $('#clkadd').disabled = clocks.length >= DD.CLOCKS_MAX;
  $('#rgplan').textContent = Core.game.regiaPlan || 'Il Narratore IA non ha ancora scritto un piano.';
  const button = $('#rgplot');
  button.disabled = plotBusy;
  button.textContent = plotBusy ? '✦ La regia sta scrivendo…' : '✦ Genera / Rigenera Trama Segreta';
  const status = $('#rgplst');
  status.textContent = plotStatus;
  status.classList.toggle('bad', /^⚠/.test(plotStatus));
}

/* ===== modifiche del Master ===== */
function editPlot(field, value) {
  const sp = plot();
  if (field === 'currentAct') sp.currentAct = Core.clampInt(value, 1, 1, 3);
  else if (field === 'clues') {
    const old = sp.sown.map(i => sp.clues[i]),
      clean = Core.cleanSecretPlot({ clues: String(value).split(/\r?\n/) }).clues;
    sp.clues = clean;
    sp.sown = clean.map((clue, i) => (old.includes(clue) ? i : -1)).filter(i => i >= 0);
  } else if (field === 'antagonist' || field === 'goal' || field === 'twist') {
    const clean = Core.cleanSecretPlot({ [field]: value });
    sp[field] = clean[field];
  }
}
async function generatePlot() {
  if (plotBusy || !usable()) return;
  if (!UI.hasProvider()) {
    plotStatus = '⚠ Serve una chiave IA attiva: aggiungila in Impostazioni. Senza chiave puoi scrivere la scheda a mano.';
    return renderSecretDirection();
  }
  plotBusy = true;
  plotStatus = '';
  plotController = new AbortController();
  renderSecretDirection();
  const session = Core.game;
  try {
    await AI.generateSecretPlot({ signal: plotController.signal });
    if (Core.game === session) plotStatus = 'Trama segreta aggiornata: entra nel contesto del Narratore dalla prossima risposta.';
  } catch (err) {
    if (Core.game === session) plotStatus = '⚠ ' + (err.stopped ? 'Generazione interrotta.' : err.message);
  } finally {
    plotBusy = false;
    plotController = null;
    if (Core.game === session) renderSecretDirection();
  }
}
function onClick(event) {
  const target = event.target.closest('#rgsp button');
  if (!target || !usable()) return;
  if (target.id === 'rgplot') return generatePlot();
  if (target.id === 'clkadd') {
    const name = $('#clkn').value.trim();
    if (!name) return $('#clkn').focus();
    if (AI.addClock(name, $('#clkm').value, 0)) {
      $('#clkn').value = '';
      Core.save();
    } else plotStatus = '⚠ Esiste già un orologio con questo nome o hai raggiunto il massimo (' + DD.CLOCKS_MAX + ').';
  } else if (target.dataset.clk) {
    if (AI.stepClock(+target.dataset.ci, +target.dataset.clk)) Core.save();
  } else if (target.dataset.clkdel) {
    if (AI.removeClock(+target.dataset.clkdel)) Core.save();
  } else return;
  renderSecretDirection();
}
function onEdit(event) {
  const field = event.target.dataset && event.target.dataset.sp;
  if (!field || !event.target.closest('#rgsp') || !usable()) return;
  editPlot(field, event.target.value);
  if (event.type === 'change') {
    Core.save();
    renderSecretDirection();
  } else Core.saveSoon();
}

document.addEventListener('click', onClick);
document.addEventListener('input', onEdit);
document.addEventListener('change', onEdit);
$('#rgsd')?.addEventListener('toggle', renderSecretDirection);
$('#cmenu')?.addEventListener('click', renderSecretDirection);
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.id === 'clkn') {
    event.preventDefault();
    $('#clkadd').click();
  }
});
Events.on('direction', renderSecretDirection);
Events.on('state', () => {
  if (builtFor !== Core.game && plotController) plotController.abort();
  renderSecretDirection();
});
Events.on('remote', renderSecretDirection);
renderSecretDirection();

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderSecretDirection });
})(window.Cronache);
