/* =====================================================================================
   CRONACHE — js/ui/script-panel.js
   Riquadro «Copione Attivo» (Fase 8): con una Campagna Pronta o un copione personale in corso
   (game.scriptCampaign, js/ai/script.js) mostra titolo, «Scena X di Y», «📜 Narra Intro Scena» (pubblica il
   readAloud in cronaca), «◀ Prec.» / «Succ. ▶», l'eventuale scontro preconfigurato della scena e, per il solo
   Master, note segrete, PNG e condizione per avanzare.
   Fase 9 — Navigatore Capitoli: la tendina [data-scrsel] elenca tutte le scene o, per un libro / PDF, tutti i
   capitoli con le pagine («Cap. 3 • Pag. 14-18»); l'anteprima [data-scrpv] mostra il testo reale del capitolo (o
   l'introduzione della scena) e «📜 Pubblica Selezione / Intro in Cronaca» pubblica il brano selezionato
   nell'anteprima o, senza selezione, l'introduzione: si narra dal libro anche senza IA.
   Regia della campagna (#fdl, Menu ≡ → Regia IA & Voce/Musica): «0 IA — Solo Libro», «Regola Ferrea (0 Inventiva)»
   e «Regia Adattiva» (game.cfg.fedelta, AI.setFidelity).
   Lo stesso riquadro si disegna in due contenitori: #scrm nel Menu ≡ → Regia IA & Voce/Musica (details#scrd,
   sempre disponibile) e #scrg nello Schermo del Master (#gpan, visibile con un Master umano). I comandi hanno
   solo attributi data-scr / data-scrsel, così i due contenitori non duplicano gli id.
   Sui dispositivi remoti la partita non ha il copione: i contenitori restano vuoti e nascosti
   (anche body[data-remote] e la Vista Giocatori li nascondono dal CSS).
   Nessun import/export: pubblica in window.Cronache.UI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, UI } = C;
const { $, escapeHtml } = Core;

const multiline = text => escapeHtml(text || '').replace(/\n/g, '<br>');
const foesLabel = encounter => encounter.foes.map(foe => (foe.n > 1 ? foe.n + ' × ' : '') + foe.name).join(', ');
const sceneLabel = (scene, i, book) => (book ? `Cap. ${i + 1}${Engine.pageLabel(scene) ? ' • ' + Engine.pageLabel(scene) : ''} — ${scene.title}` : scene.title);

function trackerHtml() {
  const script = Core.game.scriptCampaign,
    scene = AI.currentScene();
  if (!script || !scene) return '';
  const scenes = script.module.scenes,
    book = script.module.book || null,
    i = script.currentSceneIndex,
    last = AI.nextSceneIndex() < 0;
  const pips = book
    ? ''
    : `<div class="scrpip" aria-hidden="true">${scenes
        .map((item, j) => `<i class="${[j === i ? 'on' : '', script.completedScenes.includes(item.id) ? 'ok' : ''].filter(Boolean).join(' ')}" title="${escapeHtml(item.title)}"></i>`)
        .join('')}</div>`;
  const npcs = scene.npcs.length
    ? `<small class="thl">PNG della scena</small><ul class="scrnpc">${scene.npcs
        .map(npc => `<li><b>${escapeHtml(npc.name)}</b>${npc.attitude ? ` <span class="scrat">${escapeHtml(npc.attitude)}</span>` : ''}${npc.voice ? `<br><small>Voce: ${escapeHtml(npc.voice)}</small>` : ''}${npc.knows ? `<br><small>Sa: ${escapeHtml(npc.knows)}</small>` : ''}</li>`)
        .join('')}</ul>`
    : '';
  /* Navigatore Capitoli (Fase 9): tendina di tutte le scene / tutti i capitoli e anteprima del testo reale */
  const navigator = `<label class="f scrsel"><span>${book ? 'Navigatore Capitoli' : 'Scene della storia'}</span><select data-scrsel aria-label="${book ? 'Capitolo del libro' : 'Scena della storia'}">${scenes
    .map((item, j) => `<option value="${j}"${j === i ? ' selected' : ''}>${escapeHtml(sceneLabel(item, j, book))}${script.completedScenes.includes(item.id) ? ' ✓' : ''}</option>`)
    .join('')}</select></label>
 <div class="scrpv" data-scrpv tabindex="0" role="document" aria-label="${book ? 'Testo del capitolo: seleziona un brano da pubblicare' : 'Introduzione della scena: seleziona un brano da pubblicare'}">${multiline(book ? scene.text : scene.readAloud) || '<i>Nessun testo.</i>'}</div>`;
  const kind = book ? 'Capitolo' : 'Scena';
  const details = book
    ? `<small class="rgnote">📄 ${escapeHtml(book.name)}${book.pages && book.kind === 'pdf' ? ' · ' + book.pages + ' pagine' : ''} · ${scenes.length} capitoli${Engine.pageLabel(scene) ? ' · ' + escapeHtml(Engine.pageLabel(scene)) : ''}. Seleziona un brano nell'anteprima e pubblicalo, oppure pubblica l'inizio del capitolo.</small>`
    : `<div class="scrsec"><small class="thl">🔒 Note segrete della scena</small><p class="scrnotes">${multiline(scene.dmNotes) || '<i>Nessuna nota per questa scena.</i>'}</p></div>
 ${npcs}
 <p class="scrav"><b>Per avanzare:</b> ${escapeHtml(scene.advanceCondition || 'quando i personaggi completano la scena e decidono di proseguire.')}</p>`;
  return `<div class="scrh"><b class="scrti">${escapeHtml(script.module.title)}</b><span class="scrn" data-scrn>${kind} ${i + 1} di ${scenes.length}${script.ended ? ' · concluso' : ''}</span></div>
 ${pips}
 <h5 class="scrs">${escapeHtml(scene.title)}</h5>
 ${navigator}
 <div class="scrnav" role="group" aria-label="${book ? 'Capitoli del libro' : 'Scene del copione'}"><button type="button" data-scr="prev" aria-label="${kind} precedente"${i <= 0 ? ' disabled' : ''}>◀ Prec.</button><button type="button" data-scr="intro" class="pri">${book ? '📜 Pubblica Selezione / Intro in Cronaca' : '📜 Narra Intro Scena'}</button><button type="button" data-scr="next" aria-label="${last ? 'Concludi il copione' : kind + ' successiva'}"${script.ended ? ' disabled' : ''}>Succ. ▶</button></div>
 ${scene.encounter ? `<button type="button" data-scr="fight" class="scrf">⚔ Avvia scontro: ${escapeHtml(foesLabel(scene.encounter))}${scene.encounter.mapName ? ' · ' + escapeHtml(scene.encounter.mapName) : ''}</button>` : ''}
 ${details}
 <small class="rgnote">🔒 Solo su questo dispositivo: ${book ? 'il libro non arriva' : 'il copione non arriva'} mai a Giocatori e Schermo Tavolo, che vedono solo ciò che pubblichi in cronaca.${AI.bookOnly() ? ' Modalità «0 IA — Solo Libro»: nessuna chiamata all’IA.' : ' Con una chiave API il Narratore avanza da solo quando la condizione è soddisfatta.'}</small>`;
}
const shown = new Map();
function renderScriptPanel() {
  const active = !!Core.game.started && AI.scriptActive(),
    html = active ? trackerHtml() : '';
  const details = $('#scrd');
  if (details) details.hidden = !active;
  const section = $('#gsscr');
  if (section) section.hidden = !active;
  for (const selector of ['#scrm', '#scrg']) {
    const box = $(selector);
    if (!box || shown.get(box) === html) continue;
    shown.set(box, html);
    box.innerHTML = html;
  }
  renderFidelity();
}

/* ================= brano selezionato nell'anteprima ================= */
function selectionIn(box) {
  const selection = window.getSelection(),
    preview = box && box.querySelector('[data-scrpv]');
  if (!preview || !selection || selection.isCollapsed || !preview.contains(selection.anchorNode) || !preview.contains(selection.focusNode)) return '';
  return selection.toString().trim();
}
/* il pulsante può far perdere la selezione: la si legge già alla pressione */
let pressed = null;
document.addEventListener(
  'pointerdown',
  event => {
    const button = event.target.closest && event.target.closest('[data-scr="intro"]');
    pressed = button ? { box: button.closest('#scrm, #scrg'), text: selectionIn(button.closest('#scrm, #scrg')) } : null;
  },
  true
);

/* ================= comandi ================= */
function runScript(action, box) {
  if (!AI.scriptActive() || Core.game.remote) return false;
  if (UI.busy || Engine.rolling) {
    UI.toast('Aspetta che il Narratore finisca la risposta in corso.', 'err');
    return false;
  }
  let done = false;
  if (action === 'intro') {
    const text = (pressed && pressed.box === box && pressed.text) || selectionIn(box);
    pressed = null;
    done = text ? AI.publishExcerpt(text) : AI.narrateSceneIntro();
    if (text && done) window.getSelection().removeAllRanges();
  } else if (action === 'next') done = !!AI.advanceScene({ publish: true });
  else if (action === 'prev') {
    done = AI.previousScene();
    if (done) UI.toast(`Tornati ${Core.game.scriptCampaign.module.book ? 'al capitolo precedente' : 'alla scena precedente'}: premi «📜» per rileggerne l’inizio ai giocatori.`);
  } else if (action === 'fight') {
    done = AI.startSceneEncounter();
    if (!done) UI.toast('C’è già uno scontro in corso: chiudilo prima di avviarne un altro.', 'err');
  }
  renderScriptPanel();
  return done;
}
/* Navigatore Capitoli: scegliere un capitolo lo rende attivo (è l'unico testo che può partire verso l'IA) */
function chooseScene(index) {
  if (!AI.scriptActive() || Core.game.remote) return false;
  if (UI.busy || Engine.rolling) {
    UI.toast('Aspetta che il Narratore finisca la risposta in corso.', 'err');
    renderScriptPanel();
    return false;
  }
  const done = AI.gotoScene(index);
  shown.clear();
  renderScriptPanel();
  return done;
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-scr]');
  if (button && button.closest('#scrm, #scrg') && !button.disabled) runScript(button.dataset.scr, button.closest('#scrm, #scrg'));
});
document.addEventListener('change', event => {
  const select = event.target.closest && event.target.closest('[data-scrsel]');
  if (select && select.closest('#scrm, #scrg')) chooseScene(+select.value);
});

/* ================= regia della campagna: 0 IA / Regola Ferrea / Regia Adattiva ================= */
let fidelityShown = null;
function renderFidelity() {
  const box = $('#fdl');
  if (!box) return;
  const session = Core.game,
    active = !!session.started && !session.remote;
  box.hidden = !active;
  let html = '';
  if (active) {
    const current = AI.fidelity(),
      script = AI.scriptActive(),
      mode = Data.FIDELITY_MODES.find(item => item[0] === current);
    html = `<small class="mlab">Regia della campagna</small><div class="fdlb">${Data.FIDELITY_MODES.map(
      ([id, label, desc]) =>
        `<button type="button" role="radio" data-fdl="${id}" aria-checked="${id === current}" tabindex="${id === current ? 0 : -1}"${id === 'ferrea' && !script ? ' disabled title="Serve una Storia Pronta, un copione o un libro"' : ` title="${escapeHtml(desc)}"`}>${escapeHtml(label)}</button>`
    ).join('')}</div><small class="rgnote fdln">${escapeHtml(mode[2])}</small>`;
  }
  if (html === fidelityShown) return;
  fidelityShown = html;
  box.innerHTML = html;
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-fdl]');
  if (!button || !button.closest('#fdl') || button.disabled) return;
  if (AI.setFidelity(button.dataset.fdl)) {
    renderFidelity();
    renderScriptPanel();
    if (button.dataset.fdl === 'libro') UI.toast('«0 IA — Solo Libro»: nessuna chiamata all’IA. Guida la storia con il Copione Attivo e i brani del libro.');
  }
});

Events.on('state', renderScriptPanel);
Events.on('script', renderScriptPanel);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderScriptPanel, runScript, chooseScene, renderFidelity });
})(window.Cronache);
