/* =====================================================================================
   CRONACHE — js/ui/quick-actions.js
   Azioni Rapide Contestuali: tre chip sotto l'ultimo messaggio del Narratore (o del Master)
   che con un tocco inviano un'azione, come se il giocatore l'avesse scritta.
   Da dove vengono, in ordine:
   1. le «3 opzioni» appena proposte dall'IA («✦ Opzioni» sull'ultimo messaggio del Narratore: UI.parseOptions);
   2. le tre azioni dell'archetipo, sulla scena d'apertura dell'Avventura Rapida; con un copione attivo (Fase 8,
      js/ai/script.js) le tre azioni della scena corrente, tolte quelle già inviate dopo la sua introduzione;
   3. in combattimento, nel proprio turno: attacco, riparo, Schivata («Fine turno» è nella barra dello scontro);
   4. parole della scena (porta, voci, passi, rune, ferito, locanda…) → azioni su misura;
   5. azioni di riserva (esplora, parla, preparati al peggio).
   Le chip compaiono solo quando si può davvero agire: nessun tiro in sospeso, nessuna risposta
   in corso, iniziativa chiusa, turno proprio. L'invio passa da UI.sendAction: sull'Host vale
   tutto ciò che vale per il testo scritto a mano, da un Giocatore remoto diventa CHAT_ACTION.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, UI } = C;
const { $, escapeHtml, normText } = Core;

const FALLBACK = ['Esploro i dintorni con cautela', 'Parlo con il personaggio più vicino', 'Mi preparo al peggio'];
const COMBAT = ['Attacco il nemico più vicino', 'Mi sposto al riparo e osservo', 'Mi difendo con l’azione Schivata'];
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
  /* 2b. copione: azioni della scena corrente (solo sul dispositivo del Master: i dispositivi non hanno il copione) */
  const scripted = AI.currentScene();
  let sceneActions = [];
  if (scripted && scripted.quickActions.length) {
    const log = Core.game.log;
    let start = log.length - 1;
    while (start >= 0 && !(log[start].r === 'dm' && AI.containsIntro(log[start].t, scripted))) start--;
    const sent = new Set(start >= 0 ? log.slice(start).filter(item => item.r === 'pg').map(item => normText(item.t)) : []);
    sceneActions = scripted.quickActions.filter(text => !sent.has(normText(text)));
  }
  /* 4-5. parole della scena, poi riserva */
  /* i tag non contano; l'apertura di una battuta («…») diventa la parola segnaposto qqbattuta */
  const scene = normText(entry.t.replace(/\[[^\]\n]{1,250}\]/g, ' ').replace(/[«“]/g, ' qqbattuta ')),
    found = CUES.map(([re, text]) => ({ at: scene.search(re), text }))
      .filter(cue => cue.at >= 0)
      .sort((left, right) => left.at - right.at)
      .map(cue => cue.text);
  const list = [...new Set([...sceneActions, ...found, ...FALLBACK])].slice(0, 3);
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
        .join('')}`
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
  const elem = event.target.closest('[data-qa]');
  if (elem) runQuickAction(+elem.dataset.qa);
});

/* ----- 🎲 Tiro rapido accanto alla casella di testo (Fase 5): d20, dadi liberi e attacchi/danni dell'eroe ----- */
const diceBtn = $('#qdice'),
  dicePop = $('#qdp');
function diceHtml() {
  const pg = Core.currentPg(),
    mine = pg && (!Core.game.remote || Core.game.you === Core.game.cur) && pg.car,
    weapons = mine ? Engine.weaponList(pg) : [];
  const rows = weapons
    .map((attack, i) => {
      const info = Engine.attackInfo(pg, attack),
        name = escapeHtml(attack.nome || 'Arma');
      return `<div class="qdw"><span>${name}</span><button type="button" data-qroll="at:${i}" aria-label="Attacco con ${name}: d20 ${info.bon >= 0 ? '+' : ''}${info.bon}">Attacco ${info.bon >= 0 ? '+' : ''}${info.bon}</button><button type="button" data-qroll="dm:${i}" aria-label="Danni con ${name}: ${escapeHtml(info.dmg)}">Danni ${escapeHtml(info.dmg)}</button></div>`;
    })
    .join('');
  return `<div class="qdh"><b>Tiro rapido</b><small>Il risultato finisce in cronaca e il Narratore lo vede.</small></div>
 <div class="qdd" role="group" aria-label="Dadi">${[20, 4, 6, 8, 10, 12, 100].map(sides => `<button type="button" data-d="${sides}"${sides === 20 ? ' class="pri"' : ''}>d${sides}</button>`).join('')}</div>${rows ? `<div class="qdl" role="group" aria-label="Attacchi e danni di ${escapeHtml(Core.pgName(Core.game.cur))}">${rows}</div>` : ''}`;
}
function openDice() {
  if (!Core.game.started) return;
  dicePop.innerHTML = diceHtml();
  dicePop.hidden = false;
  diceBtn.setAttribute('aria-expanded', 'true');
  dicePop.querySelector('button')?.focus({ preventScroll: true });
}
function closeDice(restore) {
  if (dicePop.hidden) return;
  dicePop.hidden = true;
  diceBtn.setAttribute('aria-expanded', 'false');
  if (restore) diceBtn.focus({ preventScroll: true });
}
diceBtn.addEventListener('click', () => (dicePop.hidden ? openDice() : closeDice(false)));
/* un tiro chiude il pannello: il clic arriva prima ai gestori di [data-d] e [data-qroll] sul documento */
dicePop.addEventListener('click', event => {
  if (event.target.closest('button')) setTimeout(() => closeDice(false), 0);
});
document.addEventListener(
  'pointerdown',
  event => {
    if (!dicePop.hidden && !event.target.closest('#qdp, #qdice')) closeDice(false);
  },
  true
);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !dicePop.hidden) closeDice(true);
});
Events.on('state', () => {
  if (document.body.dataset.v !== 'play') closeDice(false);
});

/* turni, iniziativa e attese del Master cambiano senza ridisegnare il registro */
Events.on('state', () => renderQuickActions());

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderQuickActions, quickActionList: suggestions, runQuickAction, openDice, closeDice });
})(window.Cronache);
