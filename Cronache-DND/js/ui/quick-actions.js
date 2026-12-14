/* =====================================================================================
   CRONACHE — js/ui/quick-actions.js
   Azioni Rapide Contestuali: tre chip sotto l'ultimo messaggio del Narratore (o del Master)
   che con un tocco inviano un'azione, come se il giocatore l'avesse scritta.
   Da dove vengono, in ordine:
   1. le «3 opzioni» appena proposte dall'IA (✦ Dammi 3 opzioni: UI.parseOptions);
   2. le tre azioni dell'archetipo, sulla scena d'apertura dell'Avventura Rapida;
   3. in combattimento, nel proprio turno: attacco, riparo, fine turno;
   4. parole della scena (porta, voci, passi, rune, ferito, locanda…) → azioni su misura;
   5. azioni di riserva (esplora, parla, preparati al peggio).
   Le chip compaiono solo quando si può davvero agire: nessun tiro in sospeso, nessuna risposta
   in corso, iniziativa chiusa, turno proprio. L'invio passa da UI.sendAction: sull'Host vale
   tutto ciò che vale per il testo scritto a mano, da un Giocatore remoto diventa CHAT_ACTION.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, Events, UI } = C;
const { $, escapeHtml, normText } = Core;

const FALLBACK = ['Esploro i dintorni con cautela', 'Parlo con il personaggio più vicino', 'Mi preparo al peggio'];
const COMBAT = ['Attacco il nemico più vicino', 'Mi sposto al riparo e osservo', 'Fine turno'];
/* [parole della scena (radici, testo normalizzato), azione proposta] */
const CUES = [
  [/\b(?:port[ae]|portone|cancell[oi]|botol[ae]|uscio)\b/, 'Apro la porta con cautela'],
  [/\b(?:qqbattuta|sussurr|chiede|grida|dice|domanda|risponde|implora|singhiozz)/, 'Rispondo e chiedo spiegazioni'],
  [/\b(?:passi|rumore|fruscio|scricchiol|ulul|ringhi|eco)\b/, 'Mi fermo e ascolto con attenzione'],
  [/\b(?:run[ae]|iscrizion|simbol|sigill|pergamen|libro|mappa)/, 'Studio i simboli da vicino'],
  [/\b(?:ferit[oa]|sangue|pallid|malat|svenut)/, 'Presto soccorso a chi sta male'],
  [/\b(?:locanda|taverna|oste|bancone|mercante)\b/, 'Chiedo informazioni in giro'],
  [/\b(?:luccic|brill|scrign|forzier|tesor|monet)/, 'Esamino ciò che luccica'],
  [/\b(?:guardi[ae]|soldat|bandit|goblin|lup[oi]|creatur|ombr[ae]|figur[ae]|nemic)/, 'Cerco un riparo e osservo chi si avvicina'],
  [/\b(?:sentiero|strada|vicolo|corridoio|scal[ae]|tunnel|ponte|bosco|foresta)\b/, 'Proseguo con prudenza'],
  [/\b(?:fumo|fuoco|fiamm|candel|lantern)/, 'Mi avvicino alla luce senza farmi vedere']
];

let shown = '';
const lastStoryEntry = () => {
  for (let i = Core.game.log.length - 1; i >= 0; i--) {
    const entry = Core.game.log[i];
    if (entry.r === 'sys' || entry.nx) continue;
    return entry.r === 'dm' ? entry : null;
  }
  return null;
};
/* il giocatore di questo dispositivo può agire adesso? */
function canAct() {
  const game = Core.game;
  if (!game.started || document.body.dataset.v !== 'play' || UI.busy || Engine.rolling) return false;
  if (game.remote && (document.body.dataset.remote === 'display' || game.you < 0)) return false;
  if (game.pend.length || Engine.initiativeOpen()) return false;
  if (!game.remote && UI.regiaMode() !== 'ai_full' && game.master.wait) return false;
  if (Engine.combatLive()) {
    const active = Engine.currentCombatant(),
      mine = game.remote ? game.you : game.cur;
    if (Engine.reactMode || Engine.isAutoTurn(active) || !active.isPg || active.pgIdx !== mine) return false;
  }
  return true;
}
function suggestions() {
  const entry = lastStoryEntry();
  if (!entry) return [];
  /* 1. le opzioni dell'IA */
  if (entry.aside) {
    const options = UI.parseOptions(entry.t).map(option => option.t);
    if (options.length >= 2) return options.slice(0, 3).map(text => ({ text, ai: true }));
  }
  if (Engine.combatLive()) return COMBAT.map(text => ({ text }));
  /* 2. scena d'apertura dell'Avventura Rapida */
  const arch = Data.ARCHETYPES.find(item => item.id === Core.game.cfg.rapida);
  if (arch && entry.t === arch.incipit) return arch.azioni.map(text => ({ text }));
  /* 4-5. parole della scena, poi riserva */
  /* i tag non contano; l'apertura di una battuta («…») diventa la parola segnaposto qqbattuta */
  const scene = normText(entry.t.replace(/\[[^\]\n]{1,250}\]/g, ' ').replace(/[«“]/g, ' qqbattuta ')),
    found = CUES.map(([re, text]) => ({ at: scene.search(re), text }))
      .filter(cue => cue.at >= 0)
      .sort((left, right) => left.at - right.at)
      .map(cue => cue.text);
  const list = [...new Set([...found, ...FALLBACK])].slice(0, 3);
  return list.map(text => ({ text }));
}
function renderQuickActions() {
  const box = $('#qa');
  if (!box) return;
  const list = canAct() ? suggestions() : [];
  const key = list.map(item => item.text).join('|');
  box.hidden = !list.length;
  if (key === shown) return;
  shown = key;
  box.innerHTML = list.length
    ? `<span class="qal" aria-hidden="true">Azioni rapide</span>${list
        .map(
          (item, i) =>
            `<button type="button" class="qac${item.ai ? ' ai' : ''}" data-qa="${i}" title="Invia subito questa azione">${escapeHtml(item.text)}</button>`
        )
        .join('')}<button type="button" class="qac qmore solo-ia" data-qamore title="Chiedi all'IA tre azioni su misura per questa scena">✦ Altre idee</button>`
    : '';
}
function runQuickAction(i) {
  if (!canAct()) return;
  const item = suggestions()[i];
  if (!item) return;
  $('#in').value = item.text;
  UI.sendAction();
  renderQuickActions();
}
$('#qa').addEventListener('click', event => {
  const elem = event.target.closest('[data-qa],[data-qamore]');
  if (!elem) return;
  if (elem.dataset.qamore !== undefined) $('#opt').click();
  else runQuickAction(+elem.dataset.qa);
});

/* turni, iniziativa e attese del Master cambiano senza ridisegnare il registro */
Events.on('state', () => renderQuickActions());

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderQuickActions, quickActionList: suggestions, runQuickAction });
})(window.Cronache);
