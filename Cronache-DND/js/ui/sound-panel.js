/* =====================================================================================
   GRIMORIO — js/ui/sound-panel.js
   Comandi del Sound Engine (Fase 10, js/engine/sound-engine.js) nel Menu ≡ → Regia IA & Voce/Musica: i 6 paesaggi
   sonori ([data-scape]), il volume dedicato (#ssvol), l'auto-atmosfera (#ssauto), gli effetti tattili (#sssfx) e
   «Silenzio» (#ssstop). Un solo posto: il pannello vive in details#sed. Ogni comando è ≥ 44×44px.
   Suoni d'interfaccia: pergamena all'apertura del Menu ≡ e del Codex, clic sui portali della Home, cura quando un
   personaggio recupera PF, fendente o incantesimo quando il registro annuncia un colpo andato a segno o un
   incantesimo lanciato (solo con «Effetti tattili» acceso).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events } = C;
const { $, $$, escapeHtml } = Core;
const SE = Engine.SoundEngine;

function render() {
  const box = $('#sep');
  if (!box) return;
  const st = SE.st;
  box.innerHTML = `<div class="ssg" role="group" aria-label="Paesaggi sonori">${SE.SCAPES.map(
    ([id, name, desc, icon]) =>
      `<button type="button" data-scape="${id}" aria-pressed="${st.playing && st.scape === id}" title="${escapeHtml(desc)}"><span aria-hidden="true">${icon}</span><b>${escapeHtml(name)}</b><small>${escapeHtml(desc)}</small></button>`
  ).join('')}</div>
<label class="ssv"><small>Volume dei paesaggi <b id="ssvv">${st.vol}%</b></small><input id="ssvol" type="range" min="0" max="100" step="1" value="${st.vol}" aria-label="Volume dei paesaggi sonori"></label>
<div class="row ssr"><button type="button" id="ssauto" aria-pressed="${st.auto}" title="Battaglia negli scontri e ambiente secondo la scena descritta dal Narratore">✦ Auto-atmosfera</button><button type="button" id="sssfx" aria-pressed="${st.sfx}" title="Dado, NAT 20, NAT 1, fendente, incantesimo, cura, pergamena, clic e turno">🔔 Effetti tattili</button><button type="button" id="ssstop" ${st.playing ? '' : 'disabled'}>⏹ Silenzio</button></div>
<small class="ssn" role="status">${st.playing ? `In ascolto: ${escapeHtml((SE.SCAPES.find(s => s[0] === st.scape) || [])[1] || '')}${st.auto ? ' · cambia da solo con scontri e scene' : ''}` : 'Tocca un paesaggio per ascoltarlo: tutto è sintetizzato dal browser, senza file né connessione.'}</small>`;
}
document.addEventListener('click', event => {
  const scape = event.target.closest('[data-scape]');
  if (scape) return SE.toggle(scape.dataset.scape);
  const id = event.target.closest('button')?.id;
  if (id === 'ssauto') SE.setAuto(!SE.st.auto);
  else if (id === 'sssfx') SE.setSfx(!SE.st.sfx);
  else if (id === 'ssstop') SE.stop();
});
document.addEventListener('input', event => {
  if (event.target.id !== 'ssvol') return;
  SE.setVol(event.target.value);
  const label = $('#ssvv');
  if (label) label.textContent = SE.st.vol + '%';
});
/* ridisegno senza perdere il cursore del volume mentre lo si trascina */
SE.onChange(() => {
  if (document.activeElement && document.activeElement.id === 'ssvol') {
    $$('#sep [data-scape]').forEach(b => b.setAttribute('aria-pressed', String(SE.st.playing && SE.st.scape === b.dataset.scape)));
    return;
  }
  render();
});
render();

/* ---------- suoni d'interfaccia (solo con gli effetti tattili accesi) ---------- */
$('#cmenu')?.addEventListener('click', () => SE.sfx('page'));
document.addEventListener('click', event => {
  if (event.target.closest('.paths [data-path], #hfeat [data-hfeat], [data-scr]')) SE.sfx(event.target.closest('[data-scr]') ? 'page' : 'click');
});
let seenLog = 0,
  seenGame = null;
Events.on('state', () => {
  const game = Core.game;
  if (!game || !game.log) return;
  if (game !== seenGame) {
    seenGame = game;
    seenLog = game.log.length;
    return;
  }
  if (game.log.length <= seenLog) {
    seenLog = game.log.length;
    return;
  }
  const fresh = game.log.slice(seenLog).filter(entry => entry && entry.r === 'sys');
  seenLog = game.log.length;
  const text = fresh.map(entry => entry.t).join('\n');
  if (!text) return;
  if (/→ (?:COLPITO|COLPO CRITICO)/.test(text)) SE.sfx('slash');
  else if (/\b(?:lancia|incantesimo|trucchetto)\b/i.test(text) && !/\bd20\b/.test(text)) SE.sfx('spell');
  else if (/\b(?:recupera|cura|guarisce|\+\d+ PF)\b/i.test(text)) SE.sfx('heal');
});

/* ----- esportazione nel namespace ----- */
C.UI.renderSoundPanel = render;
})(window.Cronache);
