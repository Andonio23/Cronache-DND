/* =====================================================================================
   CRONACHE — js/ui/render-narrative.js
   Card in cronaca degli automatismi della narrazione (entry.nx): richiesta di prova con
   "Tira Prova", effetti su PF, condizioni e borsa, avvio dello scontro. I controlli del Master
   (CD, bersaglio, Annulla) stanno sulla card e non esistono sui dispositivi remoti.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, UI } = C;
const { $, $$, escapeHtml } = Core;

const pgSelect = (nx, label) =>
  `<select data-nxpg="${nx.id}" aria-label="${label}">${Core.game.pl
    .map((_, i) => `<option value="${i}"${i === nx.pg ? ' selected' : ''}>${escapeHtml(Core.pgName(i))}</option>`)
    .join('')}</select>`;
function checkCard(nx, open) {
  const pending = open && !nx.res && Core.game.pend.some(card => card.id === nx.card);
  const result = nx.res
    ? `<div class="nxr ${nx.res}">${nx.res === 'ok' ? '✓ Prova Superata' : '✗ Prova Fallita'}</div><small>${escapeHtml(nx.det)}</small>`
    : nx.state
      ? '<div class="nxr off">Annullata</div>'
      : '';
  const controls =
    pending && !Core.game.remote
      ? `<div class="row nxm solo-master"><label>CD <input type="number" min="1" max="40" value="${nx.cd}" data-nxcd="${nx.id}" inputmode="numeric"></label>${pgSelect(nx, 'Chi deve tirare')}<button type="button" class="lnk" data-nxundo="${nx.id}">Annulla</button></div>`
      : '';
  return `<div class="nxh"><span aria-hidden="true">🎲</span> <b>${escapeHtml(Engine.checkLabel(nx))}</b> • CD ${nx.cd} • <b>${escapeHtml(Core.pgName(nx.pg))}</b></div>${result}${
    pending ? `<button type="button" class="pri" data-nxroll="${escapeHtml(nx.card)}"${UI.busy ? ' disabled' : ''}>Tira Prova</button>` : ''
  }${controls}`;
}
function effectCard(nx, open) {
  const controls =
    open && !Core.game.remote
      ? `<div class="row nxm solo-master">${nx.pg >= 0 ? pgSelect(nx, 'A chi si applica') : ''}<button type="button" class="lnk" data-nxundo="${nx.id}">Annulla</button></div>`
      : '';
  return `<div class="nxh">${escapeHtml(nx.title)}</div>${nx.state ? '<div class="nxr off">Annullato</div>' : ''}${controls}`;
}
/* la card della fase d'iniziativa è anche quella che ha aperto lo scontro: finché la fase è aperta mostra i tiri */
function initiativeRows(view) {
  return `<ul class="inil">${view.rows
    .filter(row => row.pg >= 0)
    .map(
      row =>
        `<li><b>${escapeHtml(row.name)}</b>${row.init != null ? `<span class="iniv cin">${row.init}</span>` : UI.initiativeControls(row.pg) || '<small>in attesa…</small>'}</li>`
    )
    .join('')}</ul>${UI.initiativeMasterButtons(view)}`;
}
function combatCard(nx, open) {
  const view = UI.initiativeView(),
    pending = open && view.pending && view.id === nx.id,
    foes = pending ? view.rows.filter(row => row.pg < 0).map(row => row.name) : [],
    title = foes.length ? `⚔️ Scontro in arrivo: ${foes.join(', ')} — Tirate per l’iniziativa!` : nx.title;
  let master = '';
  if (!Core.game.remote) {
    const item = Core.game.master.auto.find(other => other.id === nx.id);
    if (item && Array.isArray(item.data.stats))
      master = `<small class="nxst solo-master">${item.data.stats.map(escapeHtml).join('<br>')}</small>${
        open ? `<div class="row nxm solo-master"><button type="button" data-nxundo="${nx.id}">Annulla scontro</button></div>` : ''
      }`;
  }
  return `<div class="nxh"><b>${escapeHtml(title)}</b></div>${nx.state ? '<div class="nxr off">Annullato</div>' : ''}${pending ? initiativeRows(view) : ''}${master}`;
}
const BODIES = { check: checkCard, effect: effectCard, combat: combatCard };
const cardHtml = entry => {
  const nx = entry.nx,
    body = BODIES[nx.k](nx, !nx.state);
  return `<div class="m nxc${nx.state ? ' undone' : ''}" data-nx="${escapeHtml(nx.id)}" data-nxk="${nx.k}">${body}</div>`;
};
/* ridisegna le card già in cronaca (esito, correzioni, richiesta evasa) senza toccare il resto */
function refreshNarrativeCards() {
  const entries = new Map(Core.game.log.filter(entry => entry.nx).map(entry => [entry.nx.id, entry]));
  UI.keepDice($('#log'), () =>
    $$('#log [data-nx]').forEach(elem => {
      const entry = entries.get(elem.dataset.nx),
        focused = elem.contains(document.activeElement) && !document.activeElement.matches('[data-inidie]');
      if (!entry || focused) return;
      const template = document.createElement('template');
      template.innerHTML = cardHtml(entry);
      const next = template.content.firstElementChild;
      if (!elem.isEqualNode(next)) elem.replaceWith(next); /* le card invariate restano: un clic in arrivo non va perso */
    })
  );
}
$('#log').addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.nxroll) UI.rollCard(target.dataset.nxroll);
  else if (target.dataset.nxundo) {
    target.blur();
    Engine.undoNarration(target.dataset.nxundo);
  }
});
$('#log').addEventListener('change', event => {
  const target = event.target;
  if (!target.dataset.nxcd && !target.dataset.nxpg) return;
  target.blur();
  if (target.dataset.nxcd) Engine.setNarrationDifficulty(target.dataset.nxcd, target.value);
  else Engine.retargetNarration(target.dataset.nxpg, +target.value);
});

Object.assign(UI, { narrativeCardHtml: cardHtml, refreshNarrativeCards });
})(window.Cronache);
