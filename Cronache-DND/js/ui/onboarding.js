/* =====================================================================================
   GRIMORIO — js/ui/onboarding.js
   Portale d'ingresso (Fase 10, già «Taverna»): i quattro portali (Avventura Rapida, Campagne & PDF, Crea il tuo Eroe,
   Tavolo & Amici; gli id e i data-path della Fase 4 restano), la card «Storia in evidenza» (#hfeat), la galleria degli 8 Archetipi pronti (data/archetypes.js)
   e l'avvio in un clic di una partita con l'archetipo scelto: il personaggio entra nei tuoi
   personaggi, la campagna nasce con la regia «Narratore IA» e si apre con l'incipit offline
   dell'archetipo, senza attendere l'IA (che, se c'è un provider, scrive la trama segreta in
   background).
   Campagne Pronte & Copioni (Fase 8): le 4 campagne multi-scena di data/campaigns.js o un copione incollato dal
   Master (AI.parseScriptText), con un eroe scelto tra gli Archetipi e i propri personaggi; la partita nasce con
   game.scriptCampaign e si apre con l'introduzione della Scena 1 (anche offline, senza attendere l'IA).
   Fase 9: le 8 Storie Pronte con i filtri per tipologia (#scf: Tutte, One-Shot, Campagna Breve, Campagna Lunga,
   Episodica), la regia della storia (#scmode: «0 IA — Solo Libro», «Regola Ferrea» predefinita, «Regia Adattiva»)
   e la scheda «📄 Carica PDF / Copione» (#pdff): Engine.readBook estrae tutte le pagine con la barra #pdfp, divide il
   libro in capitoli con le loro pagine e la partita parte dal capitolo scelto (#pdfch).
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
  if (path === 's') heroOptions();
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
 ${pg.aspetto ? `<small class="apl apa"><b>Aspetto Fisico:</b> ${escapeHtml(pg.aspetto)}</small>` : ''}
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
    UI.showError('Hai raggiunto il limite di 30 campagne: eliminane una dalla lista «Crea il tuo Eroe».');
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

/* ================= Campagne Pronte & Copioni (Fase 8) ================= */
const CAMPAIGNS = Data.CAMPAIGNS;
let scriptSelected = CAMPAIGNS[0].id;
const campaignById = id => CAMPAIGNS.find(module => module.id === id) || null;
/* eroe: uno degli 8 Archetipi («a:id») o uno dei tuoi personaggi («r:id») */
function heroOptions() {
  const select = $('#schero'),
    current = select.value || 'a:' + selected;
  const mine = Core.roster.filter(character => character.nome);
  select.innerHTML =
    `<optgroup label="Archetipi pronti (livello 1)">${ARCH.map(arch => `<option value="a:${arch.id}">${escapeHtml(arch.titolo)} — ${escapeHtml(arch.pg.nome)}</option>`).join('')}</optgroup>` +
    (mine.length
      ? `<optgroup label="I tuoi personaggi">${mine
          .map(character => `<option value="r:${escapeHtml(character.id)}">${escapeHtml(character.nome)}${Engine.classLabel(character) ? ' — ' + escapeHtml(Engine.classLabel(character)) + ' ' + character.livello : ''}</option>`)
          .join('')}</optgroup>`
      : '');
  select.value = [...select.options].some(option => option.value === current) ? current : 'a:' + selected;
}
function heroCopy(value) {
  const [kind, id] = String(value || '').split(':');
  if (kind === 'r') {
    const found = Core.roster.find(character => character.id === id);
    if (found) {
      const copy = clone(found);
      copy.id = '';
      copy.src = found.id;
      copy.ownerPeerId = copy.ownerName = '';
      return Core.cleanCharacter(copy);
    }
  }
  return rosterCopy(archById(id) || archById(selected) || ARCH[0]);
}
const sceneCount = module => `${module.scenes.length} scene`;
const CATEGORY = Object.fromEntries(Data.CAMPAIGN_CATEGORIES.map(item => [item[0], item[1]]));
const categoryLabel = module => CATEGORY[module.category] || module.category || '';
/* filtri per tipologia (Fase 9): «Tutte» più le quattro tipologie di Data.CAMPAIGN_CATEGORIES */
let scriptFilter = 'tutte';
const visibleScripts = () => CAMPAIGNS.filter(module => scriptFilter === 'tutte' || module.category === scriptFilter);
function renderFilters() {
  const list = [['tutte', 'Tutte'], ...Data.CAMPAIGN_CATEGORIES];
  $('#scf').innerHTML = list
    .map(([id, label]) => {
      const n = id === 'tutte' ? CAMPAIGNS.length : CAMPAIGNS.filter(module => module.category === id).length;
      return `<button type="button" data-scf="${id}" aria-pressed="${id === scriptFilter}">${escapeHtml(label)} <small>${n}</small></button>`;
    })
    .join('');
}
function filterScripts(id) {
  if (id !== 'tutte' && !CATEGORY[id]) return false;
  scriptFilter = id;
  const list = visibleScripts();
  if (!list.some(module => module.id === scriptSelected) && list.length) scriptSelected = list[0].id;
  renderScripts();
  return true;
}
$('#scf').addEventListener('click', event => {
  const button = event.target.closest('[data-scf]');
  if (button) filterScripts(button.dataset.scf);
});
function renderScripts() {
  renderFilters();
  $('#scg').innerHTML = visibleScripts()
    .map(
      module =>
        `<button type="button" class="scc" role="radio" data-sc="${module.id}" data-cat="${escapeHtml(module.category)}" aria-checked="${module.id === scriptSelected}" tabindex="${module.id === scriptSelected ? 0 : -1}"><b class="sct">${escapeHtml(module.title)}</b><small class="scs">${escapeHtml(module.subtitle)}</small><span class="scy">${escapeHtml(module.synopsis)}</span><span class="scm"><span class="sck">${escapeHtml(categoryLabel(module))}</span><span>Livelli ${escapeHtml(module.levelRange)}</span><span>${escapeHtml(module.tone)}</span><span>${sceneCount(module)}</span></span></button>`
    )
    .join('');
  renderScriptPreview();
}
function renderScriptPreview() {
  const module = campaignById(scriptSelected);
  if (!module) return;
  const fights = module.scenes.filter(scene => scene.encounter).length,
    noKey = !('hasProvider' in UI) || !UI.hasProvider();
  $('#scp').innerHTML = `<small class="apr">${escapeHtml(categoryLabel(module))} · livelli ${escapeHtml(module.levelRange)}</small>
 <h2>${escapeHtml(module.title)}</h2>
 <p class="apt">${escapeHtml(module.subtitle)}</p>
 <p class="scsyn">${escapeHtml(module.synopsis)}</p>
 <div class="kp"><div><small>Scene</small><b>${module.scenes.length}</b></div><div><small>Livelli</small><b>${escapeHtml(module.levelRange)}</b></div><div><small>Scontri</small><b>${fights}</b></div><div><small>Tono</small><b class="aps">${escapeHtml(module.tone)}</b></div></div>
 <small class="apl"><b>Si comincia con:</b> ${escapeHtml(module.scenes[0].title)}</small>
 <small class="sccr">${module.inspiredBy ? `Ispirata a ${escapeHtml(module.inspiredBy)}. ` : ''}${escapeHtml(module.author || '')}${module.license ? ' · ' + escapeHtml(module.license) : ''}</small>
 <button type="button" class="pri apgo" id="scgo" data-scgo="${module.id}">📜 Inizia dalla Scena 1</button>
 <small class="apk">${noKey || $('#scmode').value === 'libro' ? 'Si gioca anche senza IA: introduzioni e azioni di ogni scena, e si avanza con «Succ. ▶» nel Menu ≡ → Copione Attivo.' : 'Il Narratore IA segue la storia scena dopo scena e avanza da solo quando la scena è risolta.'} Note segrete e scene future restano solo su questo dispositivo.</small>`;
}
/* regia con cui parte la storia: la Regola Ferrea è la scelta predefinita per Storie Pronte, copioni e libri */
function modeOptions() {
  const select = $('#scmode'),
    current = select.value || 'ferrea';
  select.innerHTML = Data.FIDELITY_MODES.map(([id, label]) => `<option value="${id}">${escapeHtml(label)}</option>`).join('');
  select.value = current;
}
$('#scmode').addEventListener('change', renderScriptPreview);
function selectScript(id, focus) {
  if (!campaignById(id)) return;
  scriptSelected = id;
  $$('#scg [data-sc]').forEach(card => {
    const on = card.dataset.sc === id;
    card.setAttribute('aria-checked', String(on));
    card.tabIndex = on ? 0 : -1;
    if (on && focus) card.focus();
  });
  renderScriptPreview();
}
$('#scg').addEventListener('click', event => {
  const card = event.target.closest('[data-sc]');
  if (!card) return;
  selectScript(card.dataset.sc);
  if (narrow.matches) $('#scp').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
$('#scg').addEventListener('keydown', event => {
  const cards = $$('#scg [data-sc]'),
    i = cards.findIndex(card => card.dataset.sc === scriptSelected),
    step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (step) {
    event.preventDefault();
    selectScript(cards[(i + step + cards.length) % cards.length].dataset.sc, true);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    startScript(campaignById(scriptSelected));
  }
});
$('#scp').addEventListener('click', event => {
  const button = event.target.closest('[data-scgo]');
  if (button) startScript(campaignById(button.dataset.scgo));
});
/* «Campagne Pronte» / «Incolla il tuo Copione» */
function showScriptView(view) {
  $$('#pps [data-scv]').forEach(tab => {
    const on = tab.dataset.scv === view;
    tab.setAttribute('aria-selected', String(on));
    tab.setAttribute('aria-pressed', String(on));
    tab.tabIndex = on ? 0 : -1;
  });
  $('#scl').hidden = view !== 'lib';
  $('#scpaste').hidden = view !== 'paste';
  $('#scpdf').hidden = view !== 'pdf';
  if (view === 'paste') previewPaste();
}
$$('#pps [data-scv]').forEach(tab => (tab.onclick = () => showScriptView(tab.dataset.scv)));
function previewPaste() {
  const text = $('#sctext').value,
    box = $('#scprev');
  if (!text.trim()) {
    box.className = 'scprev';
    box.textContent = 'Incolla o scrivi qui la tua avventura: verrà divisa in scene automaticamente.';
    return null;
  }
  const module = AI.parseScriptText($('#sctitle').value, text);
  if (!module) {
    box.className = 'scprev errt';
    box.textContent = `Il copione è troppo corto: servono almeno ${Data.SCRIPT_LIMITS.CUSTOM_TEXT_MIN} caratteri.`;
    return null;
  }
  box.className = 'scprev';
  box.innerHTML = `<b>Diviso in ${module.scenes.length} ${module.scenes.length === 1 ? 'scena' : 'scene'}:</b> ${module.scenes.map((scene, i) => `<span class="scps">${i + 1}. ${escapeHtml(scene.title)}${scene.dmNotes ? ' 🔒' : ''}${scene.encounter ? ' ⚔' : ''}</span>`).join('')}`;
  return module;
}
let pasteTimer = 0;
['#sctext', '#sctitle'].forEach(selector =>
  $(selector).addEventListener('input', () => {
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(previewPaste, 200);
  })
);
$('#scsample').onclick = () => {
  $('#sctitle').value = $('#sctitle').value || 'Il sigillo di Pratofondo';
  $('#sctext').value = Data.SCRIPT_SAMPLE;
  previewPaste();
  $('#sctext').focus();
};
$('#scimp').onclick = () => {
  const module = previewPaste();
  if (module) startScript(module);
  else $('#sctext').focus();
};
/* ================= Carica PDF / Copione (Fase 9) ================= */
let pdfBook = null,
  pdfReading = false;
const pdfStatus = (text, error) => {
  const box = $('#pdfst');
  box.textContent = text;
  box.classList.toggle('errt', !!error);
};
function renderPdfResult() {
  const box = $('#pdfres');
  box.hidden = !pdfBook;
  if (!pdfBook) return;
  const module = Engine.bookModule(pdfBook, $('#pdft').value);
  if (!$('#pdft').value) $('#pdft').value = module.title;
  const label = (scene, i) => `Cap. ${i + 1}${Engine.pageLabel(scene) ? ' • ' + Engine.pageLabel(scene) : ''} — ${scene.title}`;
  $('#pdfch').innerHTML = module.scenes.map((scene, i) => `<option value="${i}">${escapeHtml(label(scene, i))}</option>`).join('');
  $('#pdfl').innerHTML = module.scenes
    .map((scene, i) => `<li><b>${escapeHtml(scene.title)}</b><small>Cap. ${i + 1}${Engine.pageLabel(scene) ? ' • ' + escapeHtml(Engine.pageLabel(scene)) : ''} · ${scene.text.length.toLocaleString('it-IT')} caratteri</small></li>`)
    .join('');
}
async function readPdf(file) {
  if (!file || pdfReading) return;
  pdfReading = true;
  pdfBook = null;
  $('#pdft').value = '';
  renderPdfResult();
  const bar = $('#pdfp');
  $('#pdfbar').hidden = false;
  bar.max = 1;
  bar.value = 0;
  pdfStatus(`Lettura di «${file.name}»…`);
  try {
    const book = await Engine.readBook(file, {
      onProgress: (n, total) => {
        bar.max = total || 1;
        bar.value = n;
        pdfStatus(`Pagina ${n} di ${total}…`);
      }
    });
    if (!book.chapters.length) throw new Error('nessun capitolo riconosciuto');
    pdfBook = book;
    bar.value = bar.max;
    pdfStatus(
      `${book.kind === 'pdf' ? `${book.pages} pagine lette` : 'Testo letto'}: ${book.chapters.length} ${book.chapters.length === 1 ? 'capitolo' : 'capitoli'} ${book.mode === 'titoli' ? 'riconosciuti dai titoli' : 'in blocchi da circa 3.500 caratteri (nessun titolo riconosciuto)'}${book.parser === 'interno' ? ' · lettore interno' : ''}${book.truncated ? ' · libro troppo lungo: tenuta solo la prima parte' : ''}.`
    );
    renderPdfResult();
    Events.emit('bookRead', { chapters: book.chapters.length, pages: book.pages, kind: book.kind });
  } catch (err) {
    pdfStatus('Impossibile leggere il file: ' + ((err && err.message) || 'errore'), true);
  } finally {
    pdfReading = false;
  }
}
$('#pdff').addEventListener('change', event => readPdf(event.target.files && event.target.files[0]));
$('#pdft').addEventListener('change', renderPdfResult);
$('#pdfgo').onclick = () => {
  if (!pdfBook) return $('#pdff').focus();
  const module = Engine.bookModule(pdfBook, $('#pdft').value);
  if (module) startScript(module, { start: +$('#pdfch').value || 0 });
};

/* avvio: nuova campagna con il copione, regia «Narratore IA», introduzione della prima scena in cronaca */
function startScript(module, opts = {}) {
  if (!module || starting || UI.busy || Engine.rolling || AI.aiWork) return false;
  UI.showError('');
  if (Core.campaignIndex.length >= 30) {
    UI.showError('Hai raggiunto il limite di 30 campagne: eliminane una dalla lista «Crea il tuo Eroe».');
    showPath('c');
    return false;
  }
  const script = AI.newScriptCampaign(module);
  if (!script) return false;
  starting = true;
  try {
    Core.save();
    const pg = heroCopy($('#schero').value);
    Core.game = Core.newSession();
    Core.game.id = newId();
    Core.game.pl = [pg];
    Core.game.cfg = { cat: (CATEGORY[module.category] || module.category || 'Copione personale').slice(0, 60), tipo: module.category === 'lunga' ? 'Campagna lunga' : 'Campagna breve' };
    if (script.module.toneId) Core.game.cfg.tono = script.module.toneId;
    /* regia della storia (Fase 9): «Regola Ferrea» se non si sceglie altro */
    Core.game.cfg.fedelta = Data.FIDELITY_MODES.some(mode => mode[0] === (opts.fedelta || $('#scmode').value)) ? opts.fedelta || $('#scmode').value : 'ferrea';
    Core.game.regia = 'ai_full';
    Core.game.started = true;
    /* libro: si può cominciare da un capitolo qualsiasi (es. saltando l'introduzione per il Master) */
    if (Number.isInteger(opts.start) && opts.start > 0 && opts.start < script.module.scenes.length) script.currentSceneIndex = opts.start;
    Core.game.scriptCampaign = script;
    UI.navigate('play');
    AI.narrateSceneIntro();
    Core.game.snap = { li: 0, v: Core.game.pl.map(Core.volatileState), ch: 0, end: Core.game.log.length };
    Core.save();
    UI.renderQuickSheet();
    UI.renderCampaignList();
    UI.renderScriptPanel();
    Events.emit('scriptStart', { id: script.module.id, custom: script.module.custom });
    if (AI.bookOnly())
      UI.Toast.show('Modalità «0 IA — Solo Libro»: nessuna chiamata all’IA. Guida la storia dal Menu ≡ → Copione Attivo (capitoli, ◀ Prec. / Succ. ▶ e brani da pubblicare).', { timeout: 9000 });
    else if (!UI.hasProvider())
      UI.Toast.show('Senza chiave il copione si gioca offline: avanza con «Succ. ▶» nel Menu ≡ → Copione Attivo. Con una chiave gratuita il Narratore IA lo segue scena dopo scena.', {
        timeout: 12000,
        actions: [{ label: 'Apri Impostazioni', primary: true, run: () => UI.openSettings() }, { label: 'Più tardi' }]
      });
  } finally {
    starting = false;
  }
  return true;
}

/* ================= Storia in evidenza (Fase 10): anteprima compatta nella Home ================= */
/* cambia ogni giorno, tra le 8 Storie Pronte; un clic apre «Campagne & PDF» con la storia già scelta */
const featuredScript = () => CAMPAIGNS[Math.floor(Date.now() / 86400000) % CAMPAIGNS.length];
function renderFeatured() {
  const box = $('#hfeat'),
    module = featuredScript();
  if (!box || !module) return;
  const fights = module.scenes.filter(scene => scene.encounter).length;
  box.innerHTML = `<small class="hfk">Storia in evidenza</small><b class="hft">${escapeHtml(module.title)}</b><span class="scm"><span class="sck" data-cat="${escapeHtml(module.category)}">${escapeHtml(categoryLabel(module))}</span><span class="hfm">${escapeHtml(module.tone)}</span><span>${sceneCount(module)} · ${fights} scontri</span></span><p class="hfs">${escapeHtml(module.subtitle)}</p><button type="button" class="pri" data-hfeat="${module.id}">📜 Scopri l'avventura</button>`;
}
$('#hfeat')?.addEventListener('click', event => {
  const button = event.target.closest('[data-hfeat]');
  if (!button) return;
  showPath('s');
  showScriptView('lib');
  filterScripts('tutte');
  selectScript(button.dataset.hfeat);
  $('#scp').scrollIntoView({ block: 'nearest', behavior: Core.prefersReducedMotion() ? 'auto' : 'smooth' });
});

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
modeOptions();
renderScripts();
renderFeatured();
showScriptView('lib');
heroOptions();
/* la nota sotto «Entra nell'Avventura» cambia quando si aggiunge o si toglie una chiave */
let keyShown = null;
Events.on('state', () => {
  if (document.body.dataset.v !== 'home' || !('hasProvider' in UI)) return;
  const key = UI.hasProvider();
  if (key !== keyShown) {
    keyShown = key;
    renderPreview();
    renderScriptPreview();
  }
});

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { renderFeatured, showPath, renderGallery, selectArch, quickStart, renderScripts, selectScript, showScriptView, startScript, filterScripts, readPdf });
})(window.Cronache);
