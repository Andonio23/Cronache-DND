/* =====================================================================================
   CRONACHE — js/ui/combat-ui.js
   Comandi della fase d'iniziativa, uguali ovunque compaiano (card in cronaca, tracker nella
   barra di destra, Schermo del Master, tracker dei dispositivi): per ogni personaggio in attesa
   "Tira Iniziativa" oppure il risultato del d20 fisico; per il Master "Tira per i mancanti" e
   "Avvia Round 1". Dal dispositivo di un Giocatore la richiesta va al Master (INITIATIVE_ROLL).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, UI } = C;
const { escapeHtml } = Core;

/* stato della fase com'è noto a questo dispositivo: rows = ordine più chi deve ancora tirare (init null) */
function initiativeView() {
  const game = Core.game;
  if (game.remote) {
    const tracker = game.tracker;
    return { active: tracker.active, pending: tracker.pending, id: tracker.iniId, rows: tracker.list };
  }
  const combat = game.combat;
  if (!game.started || !combat.active) return { active: false, pending: false, id: '', rows: [] };
  return {
    active: true,
    pending: combat.initiativePending,
    id: combat.iniId,
    rows: [
      ...combat.order.map(combatant => ({ pg: combatant.isPg ? combatant.pgIdx : -1, name: combatant.name, init: combatant.init })),
      ...Engine.initiativeWaiting().map(pg => ({ pg, name: Core.pgName(pg), init: null }))
    ]
  };
}
/* un Giocatore tira solo per sé, lo Schermo Tavolo per nessuno */
const mayRoll = pg => !Core.game.remote || pg === Core.game.you;
function initiativeControls(pg) {
  if (!mayRoll(pg)) return '';
  const name = escapeHtml(Core.pgName(pg));
  return `<span class="inic"><button type="button" class="pri" data-iniroll="${pg}" aria-label="Tira l'iniziativa di ${name}">🎲 Tira Iniziativa</button><span class="inid"><input type="number" min="1" max="20" inputmode="numeric" data-inidie="${pg}" placeholder="Dado fisico" aria-label="Dado fisico di ${name}: risultato del d20"><button type="button" data-iniok="${pg}">OK</button></span></span>`;
}
function initiativeMasterButtons(view) {
  if (Core.game.remote || !view.pending) return '';
  const someone = view.rows.some(row => row.pg >= 0 && row.init != null);
  return `<div class="row inim solo-master"><button type="button" data-inimissing>Tira per i mancanti</button><button type="button" class="pri" data-inistart${someone ? '' : ' disabled title="Serve almeno un personaggio con l’iniziativa"'}>Avvia Round 1</button></div>`;
}
/* un ridisegno non deve cancellare il dado che qualcuno sta digitando */
function diceMemo(box) {
  const typed = [...box.querySelectorAll('input[data-inidie]')].map(input => ({
    pg: input.dataset.inidie,
    value: input.value,
    focus: input === document.activeElement
  }));
  return () => {
    for (const item of typed) {
      const input = box.querySelector(`input[data-inidie="${item.pg}"]`);
      if (!input) continue;
      input.value = item.value;
      if (item.focus) input.focus({ preventScroll: true });
    }
  };
}
function keepDice(box, draw) {
  const restore = diceMemo(box);
  draw();
  restore();
}

function submitDie(input) {
  const pg = +input.dataset.inidie,
    die = Number(input.value.trim());
  if (!Number.isInteger(die) || die < 1 || die > 20) {
    UI.showError('Dado fisico: scrivi il risultato del d20, da 1 a 20.');
    return;
  }
  UI.showError('');
  input.value = '';
  input.blur();
  if (Core.game.remote) Events.emit('intent', { type: 'initiative', die });
  else Engine.enterInitiative(pg, die);
}
document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-iniroll], [data-iniok], [data-inimissing], [data-inistart]');
  if (!button || button.disabled) return;
  if (button.dataset.iniok != null) {
    const input = button.parentElement.querySelector('input[data-inidie]');
    button.blur();
    if (input) submitDie(input);
    return;
  }
  button.blur(); /* i pannelli non si ridisegnano mentre hanno il fuoco */
  if (button.dataset.iniroll != null) {
    if (Core.game.remote) Events.emit('intent', { type: 'initiative' });
    else Engine.rollInitiativeFor([+button.dataset.iniroll]);
  } else if (button.dataset.inimissing != null) Engine.rollInitiativeFor();
  else Engine.startRoundOne();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !event.target.matches?.('input[data-inidie]')) return;
  event.preventDefault();
  submitDie(event.target);
});

Object.assign(UI, { initiativeView, initiativeControls, initiativeMasterButtons, diceMemo, keepDice });
})(window.Cronache);
