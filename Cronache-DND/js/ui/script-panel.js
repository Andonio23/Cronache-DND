/* =====================================================================================
   CRONACHE — js/ui/script-panel.js
   Riquadro «Copione Attivo» (Fase 8): con una Campagna Pronta o un copione personale in corso
   (game.scriptCampaign, js/ai/script.js) mostra titolo, «Scena X di Y», «📜 Narra Intro Scena» (pubblica il
   readAloud in cronaca), «◀ Prec.» / «Succ. ▶», l'eventuale scontro preconfigurato della scena e, per il solo
   Master, note segrete, PNG e condizione per avanzare.
   Lo stesso riquadro si disegna in due contenitori: #scrm nel Menu ≡ → Regia IA & Voce/Musica (details#scrd,
   sempre disponibile) e #scrg nello Schermo del Master (#gpan, visibile con un Master umano). I comandi hanno
   solo attributi data-scr, così i due contenitori non duplicano gli id.
   Sui dispositivi remoti la partita non ha il copione: i contenitori restano vuoti e nascosti
   (anche body[data-remote] e la Vista Giocatori li nascondono dal CSS).
   Nessun import/export: pubblica in window.Cronache.UI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Engine, Events, UI } = C;
const { $, escapeHtml } = Core;

const multiline = text => escapeHtml(text || '').replace(/\n/g, '<br>');
const foesLabel = encounter => encounter.foes.map(foe => (foe.n > 1 ? foe.n + ' × ' : '') + foe.name).join(', ');

function trackerHtml() {
  const script = Core.game.scriptCampaign,
    scene = AI.currentScene();
  if (!script || !scene) return '';
  const scenes = script.module.scenes,
    i = script.currentSceneIndex,
    last = AI.nextSceneIndex() < 0;
  const pips = scenes
    .map((item, j) => `<i class="${[j === i ? 'on' : '', script.completedScenes.includes(item.id) ? 'ok' : ''].filter(Boolean).join(' ')}" title="${escapeHtml(item.title)}"></i>`)
    .join('');
  const npcs = scene.npcs.length
    ? `<small class="thl">PNG della scena</small><ul class="scrnpc">${scene.npcs
        .map(npc => `<li><b>${escapeHtml(npc.name)}</b>${npc.attitude ? ` <span class="scrat">${escapeHtml(npc.attitude)}</span>` : ''}${npc.voice ? `<br><small>Voce: ${escapeHtml(npc.voice)}</small>` : ''}${npc.knows ? `<br><small>Sa: ${escapeHtml(npc.knows)}</small>` : ''}</li>`)
        .join('')}</ul>`
    : '';
  return `<div class="scrh"><b class="scrti">${escapeHtml(script.module.title)}</b><span class="scrn" data-scrn>Scena ${i + 1} di ${scenes.length}${script.ended ? ' · concluso' : ''}</span></div>
 <div class="scrpip" aria-hidden="true">${pips}</div>
 <h5 class="scrs">${escapeHtml(scene.title)}</h5>
 <div class="scrnav" role="group" aria-label="Scene del copione"><button type="button" data-scr="prev" aria-label="Scena precedente"${i <= 0 ? ' disabled' : ''}>◀ Prec.</button><button type="button" data-scr="intro" class="pri">📜 Narra Intro Scena</button><button type="button" data-scr="next" aria-label="${last ? 'Concludi il copione' : 'Scena successiva'}"${script.ended ? ' disabled' : ''}>Succ. ▶</button></div>
 ${scene.encounter ? `<button type="button" data-scr="fight" class="scrf">⚔ Avvia scontro: ${escapeHtml(foesLabel(scene.encounter))}${scene.encounter.mapName ? ' · ' + escapeHtml(scene.encounter.mapName) : ''}</button>` : ''}
 <div class="scrsec"><small class="thl">🔒 Note segrete della scena</small><p class="scrnotes">${multiline(scene.dmNotes) || '<i>Nessuna nota per questa scena.</i>'}</p></div>
 ${npcs}
 <p class="scrav"><b>Per avanzare:</b> ${escapeHtml(scene.advanceCondition || 'quando i personaggi completano la scena e decidono di proseguire.')}</p>
 <small class="rgnote">🔒 Solo su questo dispositivo: il copione non arriva mai a Giocatori e Schermo Tavolo. Con una chiave API il Narratore avanza da solo quando la condizione è soddisfatta.</small>`;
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
}

/* ================= comandi ================= */
function runScript(action) {
  if (!AI.scriptActive() || Core.game.remote) return false;
  if (UI.busy || Engine.rolling) {
    UI.toast('Aspetta che il Narratore finisca la risposta in corso.', 'err');
    return false;
  }
  let done = false;
  if (action === 'intro') done = AI.narrateSceneIntro();
  else if (action === 'next') done = !!AI.advanceScene({ publish: true });
  else if (action === 'prev') {
    done = AI.previousScene();
    if (done) UI.toast('Tornati alla scena precedente: premi «📜 Narra Intro Scena» per rileggerla ai giocatori.');
  } else if (action === 'fight') {
    done = AI.startSceneEncounter();
    if (!done) UI.toast('C’è già uno scontro in corso: chiudilo prima di avviarne un altro.', 'err');
  }
  renderScriptPanel();
  return done;
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-scr]');
  if (button && button.closest('#scrm, #scrg') && !button.disabled) runScript(button.dataset.scr);
});

Events.on('state', renderScriptPanel);
Events.on('script', renderScriptPanel);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderScriptPanel, runScript });
})(window.Cronache);
