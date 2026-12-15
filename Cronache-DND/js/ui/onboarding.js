/* =====================================================================================
   CRONACHE — js/ui/onboarding.js
   Schermata iniziale «Taverna»: i tre percorsi (Avventura Rapida, Crea Eroe o Continua,
   Multigiocatore & Schermo Tavolo), la galleria degli 8 Archetipi pronti (data/archetypes.js)
   e l'avvio in un clic di una partita con l'archetipo scelto: il personaggio entra nei tuoi
   personaggi, la campagna nasce con la regia «Narratore IA» e si apre con l'incipit offline
   dell'archetipo, senza attendere l'IA (che, se c'è un provider, scrive la trama segreta in
   background).
   Caricato prima di js/ui/app.js: a caricamento usa solo Data, Core ed Engine; navigate,
   renderHome, hasProvider e gli altri servizi della home li legge da UI quando servono.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, Media, UI } = C;
const { $, $$, clone, escapeHtml, newId, normText } = Core;

const ARCH = Data.ARCHETYPES;
let selected = ARCH[0].id,
  starting = false;
const archById = id => ARCH.find(arch => arch.id === id) || null;
const signed = value => (value >= 0 ? '+' : '') + value;

/* ================= percorsi della home ================= */
function showPath(path, focus) {
  $$('.paths [data-path]').forEach(tab => {
    const on = tab.dataset.path === path;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    if (on && focus) tab.focus();
  });
  $$('#home [data-pp]').forEach(panel => (panel.hidden = panel.dataset.pp !== path));
}
$$('.paths [data-path]').forEach(tab => (tab.onclick = () => showPath(tab.dataset.path)));
$('.paths').addEventListener('keydown', event => {
  const tabs = $$('.paths [data-path]'),
    i = tabs.indexOf(document.activeElement);
  if (i < 0) return;
  const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (event.key === 'Home' || event.key === 'End' || next) {
    event.preventDefault();
    const j = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (i + next + tabs.length) % tabs.length;
    showPath(tabs[j].dataset.path, true);
  }
});

/* ================= galleria degli archetipi ================= */
/* la scheda di anteprima usa le stesse regole della partita (CA, iniziativa, PF) sul personaggio già ripulito */
const previewPg = arch => Core.cleanCharacter(clone(arch.pg));
function renderGallery() {
  $('#archg').innerHTML = ARCH.map(
    arch =>
      `<button type="button" class="arc" role="radio" data-arch="${arch.id}" aria-checked="${arch.id === selected}" tabindex="${arch.id === selected ? 0 : -1}">${arch.avatar}<b>${escapeHtml(arch.titolo)}</b><small>${escapeHtml(arch.origine)}</small></button>`
  ).join('');
  renderPreview();
}
function renderPreview() {
  const arch = archById(selected);
  if (!arch) return;
  const pg = previewPg(arch),
    spells = [pg.trucchetti, pg.slot.find(slot => slot.t)?.l].filter(Boolean).join(' · ');
  /* al primo disegno js/ui/app.js non è ancora caricato: senza hasProvider si mostra la nota prudente */
  const noKey = !('hasProvider' in UI) || !UI.hasProvider();
  $('#archp').innerHTML = `<div class="aph">${arch.avatar}<div><small class="apr">${escapeHtml(arch.origine)} · livello 1</small><h2>${escapeHtml(arch.titolo)}</h2><span class="apn">${escapeHtml(pg.nome)}</span></div></div>
 <p class="apt">${escapeHtml(arch.tratto)}</p>
 <div class="kp"><div><small>CA</small><b>${Engine.armorClass(pg)}</b></div><div><small>PF</small><b>${pg.pfmax}</b></div><div><small>Iniz.</small><b>${signed(Engine.initiativeTotal(pg))}</b></div><div><small>Ruolo</small><b class="aps">${escapeHtml(arch.ruolo)}</b></div></div>
 <small class="apl"><b>Armi:</b> ${escapeHtml(pg.att.map(attack => attack.nome).join(', '))}${spells ? `<br><b>Magia:</b> ${escapeHtml(spells)}` : ''}</small>
 <button type="button" class="pri apgo" id="qgo" data-qgo="${arch.id}">Entra nell'Avventura</button>
 <small class="apk">${noKey ? 'Senza una chiave IA il Narratore risponde offline, in breve; aggiungi la chiave gratuita in Impostazioni per la narrazione completa.' : 'Il Narratore IA è pronto: la scena parte subito.'} L’eroe viene salvato anche tra i tuoi personaggi.</small>`;
}
function selectArch(id, focus) {
  if (!archById(id)) return;
  selected = id;
  $$('#archg [data-arch]').forEach(card => {
    const on = card.dataset.arch === id;
    card.setAttribute('aria-checked', String(on));
    card.tabIndex = on ? 0 : -1;
    if (on && focus) card.focus();
  });
  renderPreview();
}
/* su schermi stretti l'anteprima sta sotto la galleria: dopo la scelta la si porta in vista */
const narrow = matchMedia('(max-width: 860px)');
$('#archg').addEventListener('click', event => {
  const card = event.target.closest('[data-arch]');
  if (!card) return;
  selectArch(card.dataset.arch);
  if (narrow.matches) $('#archp').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
$('#archg').addEventListener('dblclick', event => {
  const card = event.target.closest('[data-arch]');
  if (card) quickStart(card.dataset.arch);
});
$('#archg').addEventListener('keydown', event => {
  const cards = $$('#archg [data-arch]'),
    i = cards.findIndex(card => card.dataset.arch === selected),
    cols = Math.max(1, Math.round($('#archg').clientWidth / (cards[0]?.offsetWidth || 1))),
    step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[event.key];
  if (step) {
    event.preventDefault();
    selectArch(cards[(i + step + cards.length) % cards.length].dataset.arch, true);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    quickStart(selected);
  }
});
$('#archp').addEventListener('click', event => {
  const button = event.target.closest('[data-qgo]');
  if (button) quickStart(button.dataset.qgo);
});

/* ================= avvio rapido ================= */
/* il personaggio va nei "tuoi personaggi" una sola volta: se ne esiste già uno con lo stesso nome, si riusa */
function rosterCopy(arch) {
  const fresh = Core.cleanCharacter(clone(arch.pg));
  let found = Core.roster.find(character => normText(character.nome) === normText(fresh.nome));
  if (!found && Core.roster.length < 50) {
    found = clone(fresh);
    found.id = newId();
    found.src = '';
    Core.roster.push(found);
    Core.saveRoster();
  }
  const copy = clone(fresh);
  copy.id = '';
  copy.src = found ? found.id : '';
  copy.ownerPeerId = copy.ownerName = '';
  return Core.cleanCharacter(copy);
}
function quickStart(id) {
  const arch = archById(id);
  if (!arch || starting || UI.busy || Engine.rolling || AI.aiWork) return false;
  UI.showError('');
  if (Core.campaignIndex.length >= 30) {
    UI.showError('Hai raggiunto il limite di 30 campagne: eliminane una dalla lista «Crea Eroe o Continua».');
    showPath('c');
    return false;
  }
  starting = true;
  try {
    Core.save();
    const pg = rosterCopy(arch);
    Core.game = Core.newSession();
    Core.game.id = newId();
    Core.game.pl = [pg];
    Core.game.cfg = { cat: 'Fantasy classico', tipo: 'Campagna breve', rapida: arch.id };
    Core.game.regia = 'ai_full';
    Core.game.started = true;
    UI.navigate('play');
    UI.addEntry({ r: 'dm', t: arch.incipit });
    Core.game.snap = { li: 0, v: Core.game.pl.map(Core.volatileState), ch: 0, end: Core.game.log.length };
    Core.save();
    UI.renderRequests();
    UI.renderQuickSheet();
    UI.renderCampaignList();
    Media.VoceBardo.speakAuto(arch.incipit);
    Events.emit('quickStart', { arch: arch.id });
    if (UI.hasProvider()) writeSecretPlot(arch);
    else
      UI.Toast.show('Senza chiave il Narratore risponde offline, in breve. Aggiungi una chiave gratuita (Gemini, Groq, OpenRouter o Mistral) per la narrazione completa dell’IA.', {
        timeout: 12000,
        actions: [{ label: 'Apri Impostazioni', primary: true, run: () => UI.openSettings() }, { label: 'Più tardi' }]
      });
  } finally {
    starting = false;
  }
  return true;
}
/* trama segreta in background: la scena è già in partita, l'IA prepara solo antagonista e colpi di scena */
function writeSecretPlot(arch) {
  const session = Core.game;
  AI.askAI(
    Data.NARRATOR_RULES,
    [
      {
        role: 'user',
        content: `Prepara la trama segreta di una campagna breve che parte da questa scena iniziale, già mostrata al giocatore:\n«${arch.incipit}»\n\nPERSONAGGIO:\n${AI.pgSummary(session.pl[0], 0)}\n\nScrivi solo per uso interno: antagonista e suo obiettivo, struttura in tre atti, due colpi di scena non ovvi, tre PNG chiave con segreti, un aggancio personale al legame del personaggio. Massimo 300 parole, nessun tag.`
      }
    ],
    { temperature: 0.9, background: true }
  )
    .then(text => {
      if (Core.game !== session || !text) return;
      session.secret = String(text).slice(0, 8000);
      Core.saveSoon();
    })
    .catch(() => {});
}

/* ================= multigiocatore dalla home ================= */
$('#hhost').onclick = () => {
  if (!Core.game.started) {
    UI.toast('Per ospitare una stanza apri prima una campagna o creane una nuova.', 'err');
    showPath('c', true);
    return;
  }
  UI.openLobby();
  $('#lbhostb').focus();
};
$('#lobbyb').addEventListener('click', () => setTimeout(() => $('#lbcode').focus(), 0));
$('#htv').onclick = () => {
  UI.openLobby();
  $('#lbcode').focus();
  UI.toast('Inserisci il codice della stanza del Master e premi «Collega come Schermo Tavolo / TV».');
};

renderGallery();
/* la nota sotto «Entra nell'Avventura» cambia quando si aggiunge o si toglie una chiave */
let keyShown = null;
Events.on('state', () => {
  if (document.body.dataset.v !== 'home' || !('hasProvider' in UI)) return;
  const key = UI.hasProvider();
  if (key !== keyShown) {
    keyShown = key;
    renderPreview();
  }
});

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { showPath, renderGallery, selectArch, quickStart });
})(window.Cronache);
