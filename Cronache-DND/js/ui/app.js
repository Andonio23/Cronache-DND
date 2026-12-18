/* =====================================================================================
   CRONACHE — js/ui/app.js
   Applicazione
   Avvio dell'app, toast, aspetto, systemHtml, home e campagne, cassetti, impostazioni e
   provider, import/export, chiavi cifrate, controlli audio e voce, PWA e tutti i listener
   degli eventi del DOM.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, Media, UI } = C;
const { CAMPAIGN_TYPES, CATEGORIES, NARRATOR_RULES } = Data;
const { $, $$, clampInt, clampNum, clone, emitState, escapeHtml, newId, normText, setPath, store } = Core;
const { pgSubtitle } = Engine;

const showError = message => {
  $('#err').textContent = message;
  $('#herr').textContent = message;
};
/* ================= notifiche non bloccanti (toast) ================= */
/* sostituiscono alert() e confirm(): se è aperta una finestra modale il contenitore si sposta dentro di lei, così resta visibile e cliccabile */
const Toast = (() => {
  const box = () => document.getElementById('toasts');
  const host = () => {
    let dialog = null;
    try {
      dialog =
        [...document.querySelectorAll('dialog')].filter(elem => elem.open && elem.matches(':modal')).pop() || null;
    } catch (err) {
      dialog = [...document.querySelectorAll('dialog[open]')].pop() || null;
    }
    return dialog || document.body;
  };
  const place = () => {
    const container = box(),
      elem = host();
    if (container && container.parentElement !== elem) elem.appendChild(container);
  };
  document.addEventListener(
    'close',
    event => {
      if (event.target && event.target.tagName === 'DIALOG') setTimeout(place, 0);
    },
    true
  );
  function remove(elem) {
    if (!elem || !elem.isConnected || elem.classList.contains('out')) return;
    elem.classList.add('out');
    setTimeout(() => elem.remove(), 200);
  }
  function show(msg, opts = {}) {
    const elem = box();
    if (!elem) return null;
    place();
    const toastEl = document.createElement('div');
    toastEl.className = 'toast' + (opts.kind ? ' ' + opts.kind : '');
    toastEl.setAttribute('role', opts.kind === 'err' ? 'alert' : 'status');
    const textEl = document.createElement('p');
    textEl.textContent = msg;
    toastEl.appendChild(textEl);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tx';
    closeBtn.textContent = '✕';
    closeBtn.setAttribute('aria-label', 'Chiudi la notifica');
    closeBtn.onclick = () => {
      remove(toastEl);
      opts.onClose && opts.onClose();
    };
    toastEl.appendChild(closeBtn);
    if (opts.actions && opts.actions.length) {
      const acts = document.createElement('div');
      acts.className = 'tacts';
      opts.actions.forEach(action => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = action.label;
        if (action.primary) btn.className = 'pri';
        btn.onclick = () => {
          remove(toastEl);
          action.run && action.run();
        };
        acts.appendChild(btn);
      });
      toastEl.appendChild(acts);
    }
    elem.appendChild(toastEl);
    const plain = [...elem.children].filter(
      toastItem => !toastItem.querySelector('.tacts') && !toastItem.classList.contains('out')
    );
    while (plain.length > 3) remove(plain.shift());
    const timeout = opts.timeout ?? (opts.actions ? 0 : opts.kind === 'err' ? 8000 : 5000);
    if (timeout) setTimeout(() => remove(toastEl), timeout);
    return toastEl;
  }
  function ask(msg, resolve = 'Conferma', cancelLabel = 'Annulla') {
    return new Promise(res => {
      let done = false;
      const fin = answer => {
        if (!done) {
          done = true;
          res(answer);
        }
      };
      const elem = show(msg, {
        actions: [
          { label: resolve, primary: true, run: () => fin(true) },
          { label: cancelLabel, run: () => fin(false) }
        ],
        onClose: () => fin(false)
      });
      if (!elem) {
        fin(false);
        return;
      }
      const primaryBtn = elem.querySelector('.tacts .pri');
      if (primaryBtn) primaryBtn.focus();
    });
  }
  return { show, ask };
})();
const toast = (msg, kind) => Toast.show(msg, { kind });
function applyUI() {
  const style = document.documentElement.style;
  style.setProperty('--fs', Core.uiPrefs.fs + 'px');
  style.setProperty('--ns', Core.uiPrefs.ns + 'px');
  style.setProperty('--d', Core.uiPrefs.d);
  $('[data-u=fs]').value = Core.uiPrefs.fs;
  $('[data-u=ns]').value = Core.uiPrefs.ns;
  $('[data-u=d]').value = Core.uiPrefs.d;
  $('#v1').textContent = Core.uiPrefs.fs + ' px';
  $('#v2').textContent = Core.uiPrefs.ns + ' px';
  $('#v3').textContent = Math.round(Core.uiPrefs.d * 100) + '%';
  $('[data-u=dz]').value = Core.uiPrefs.dz;
  $('#v4').textContent =
    Core.uiPrefs.dz < 1 ? 'veloce' : Core.uiPrefs.dz < 1.4 ? 'normale' : Core.uiPrefs.dz < 2 ? 'lenta' : 'molto lenta';
  $('#dtap').checked = Core.uiPrefs.dt;
}
/* esiti evidenziati nelle righe dei dadi; la fine di un turno diventa un separatore */
/* risultato naturale del d20 di una riga di registro: 2d20 con vantaggio/svantaggio (→ tenuto), d20 [n] (anche
   «1→n» del Fortunato), dado fisico n o d20 lanciato dalla scheda «Dadi»; 0 se la riga non contiene un d20 */
function naturalD20(text) {
  const match = /2d20 con (?:vantaggio|svantaggio) \[[^\]]*\] → (\d{1,2})|\bd20 \[(?:\d{1,2}→)?(\d{1,2})\]|\bdado fisico (\d{1,2})\b|\bd20 \(tiro libero\): (\d{1,2})\b/.exec(text);
  return match ? +(match[1] || match[2] || match[3] || match[4]) : 0;
}
const NAT_BADGES = {
  20: '<span class="nat n20" title="20 naturale sul d20">NAT 20 • CRITICO</span>',
  1: '<span class="nat n1" title="1 naturale sul d20">NAT 1 • FALLIMENTO CRITICO</span>'
};
function systemHtml(text) {
  if (/^.{1,60} termina il turno\.$/.test(text)) return `<div class="m sys sep"><span>${escapeHtml(text)}</span></div>`;
  const nat = naturalD20(text),
    badge = NAT_BADGES[nat] || '';
  const html = escapeHtml(text).replace(
    /(COLPO CRITICO|critico automatico[^.→]*|20 naturale: torna a 1 PF e riprende i sensi)|(COLPITO|SUCCESSO|\bsuccesso\b|Riprende i sensi|è stabile)|(MANCATO(?: \(1 naturale\))?|FALLIMENTO|\bfallimento\b|due fallimenti|un fallimento|muore\b|Muore\b|morte istantanea|cade privo di sensi)|(PF \d+ → \d+\/\d+)/g,
    (match, crit, good, bad, hpChange) => {
      /* variazione dei PF: verso il basso o verso l'alto, per la micro-animazione della riga nuova */
      const hp = hpChange && /PF (\d+) → (\d+)/.exec(match),
        dir = hp ? (+hp[2] < +hp[1] ? ' dn' : +hp[2] > +hp[1] ? ' up' : '') : '';
      return `<b class="${crit ? 'cr' : good ? 'ok' : bad ? 'ko' : 'pf' + dir}">${match}</b>`;
    }
  );
  return `<div class="m sys${nat === 20 || nat === 1 ? ' nat' + nat : ''}">${badge}${html}</div>`;
}

/* ================= home, campagne e personaggi ================= */
const formatDate = timestamp =>
  timestamp ? new Date(timestamp).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : '';
let armedCampaignDelete = null,
  armedPgDelete = null;
const sortedCampaigns = () => [...Core.campaignIndex].sort((left, right) => right.ts - left.ts);
function renderCampaignList() {
  const list = sortedCampaigns(),
    text = list.length
      ? list
          .map(
            character =>
              `<div class="ci" ${Core.game.started && character.id === Core.game.id ? 'aria-current="true"' : ''}><button class="cb" data-open="${character.id}"><b>${escapeHtml(character.t || 'Campagna')}</b><small>${escapeHtml([character.s, character.n + (character.n === 1 ? ' messaggio' : ' messaggi'), formatDate(character.ts)].filter(Boolean).join(' · '))}</small></button><button class="cd" data-del="${character.id}" aria-label="Elimina la campagna">${armedCampaignDelete === character.id ? 'Sicuro?' : '×'}</button></div>`
          )
          .join('')
      : '<small>Nessuna campagna salvata.</small>';
  $('#clist').innerHTML = text;
  $('#hcamps').innerHTML = text;
}
function renderHome() {
  renderCampaignList();
  $('#hpgs').innerHTML = Core.roster.length
    ? Core.roster
        .map(
          character =>
            `<div class="ci"><button class="cb" data-pg="${character.id}"><b>${escapeHtml(character.nome || 'Senza nome')}</b><small>${escapeHtml(pgSubtitle(character))} · CA ${Engine.armorClass(character)} · PF ${character.pfmax}${AI.missingFields(character).length ? ` · <em class="miss">incompleta (${AI.missingFields(character).length})</em>` : ''}</small></button><button class="cd" data-pgx="${character.id}" title="Esporta il personaggio" aria-label="Esporta il personaggio">⤓</button><button class="cd" data-pgdel="${character.id}" aria-label="Elimina il personaggio">${armedPgDelete === character.id ? 'Sicuro?' : '×'}</button></div>`
        )
        .join('')
    : '<small>Nessun personaggio. Creane uno: servirà per iniziare una campagna.</small>';
  const contEl = $('#cont');
  contEl.hidden = !Core.game.started;
  contEl.textContent =
    'Continua · ' +
    Core.game.pl
      .map((_, i) => Core.pgName(i))
      .join(', ')
      .slice(0, 40);
  $('#hinfo').textContent =
    Core.storage.kind === 'idb'
      ? ''
      : Core.storage.kind === 'ls'
        ? "Attenzione: in questo browser si usa l'archivio di riserva (circa 5 MB). Esporta un backup con regolarità."
        : 'Attenzione: in questo browser il salvataggio automatico non è disponibile. Usa Esporta per non perdere i dati.';
}
let opening = false;
async function openCampaign(id) {
  if (UI.busy || Engine.rolling || opening) return;
  if (Core.game.started && Core.game.id === id) {
    navigate('play');
    return;
  }
  Core.save();
  opening = true;
  let campaign;
  try {
    campaign = await Core.loadCampaign(id);
  } finally {
    opening = false;
  }
  if (!campaign) {
    Core.campaignIndex = Core.campaignIndex.filter(meta => meta.id !== id);
    Core.storage.put('kv', 'idx', Core.campaignIndex);
    renderCampaignList();
    return;
  }
  Core.game = campaign;
  fixLegacy();
  Core.storage.put('kv', 'cur', id);
  showError('');
  $('#st').textContent = '';
  navigate('play');
}
async function deleteCampaign(id) {
  if (UI.busy || Engine.rolling) return;
  if (armedCampaignDelete !== id) {
    armedCampaignDelete = id;
    renderCampaignList();
    setTimeout(() => {
      if (armedCampaignDelete === id) {
        armedCampaignDelete = null;
        renderCampaignList();
      }
    }, 3000);
    return;
  }
  armedCampaignDelete = null;
  Core.storage.del('camps', id);
  Core.campaignIndex = Core.campaignIndex.filter(meta => meta.id !== id);
  Core.storage.put('kv', 'idx', Core.campaignIndex);
  if (Core.game.id === id) {
    Core.game = Core.newSession();
    clearTimeout(Core.saveTimer);
    const nextMeta = sortedCampaigns()[0],
      campaign = nextMeta && (await Core.loadCampaign(nextMeta.id));
    if (campaign) {
      Core.game = campaign;
      fixLegacy();
      Core.storage.put('kv', 'cur', campaign.id);
    }
    if (currentView === 'play') navigate(campaign ? 'play' : 'home');
    else renderHome();
  } else renderCampaignList();
}
function deletePg(id) {
  if (armedPgDelete !== id) {
    armedPgDelete = id;
    renderHome();
    setTimeout(() => {
      if (armedPgDelete === id) {
        armedPgDelete = null;
        renderHome();
      }
    }, 3000);
    return;
  }
  armedPgDelete = null;
  Core.roster = Core.roster.filter(character => character.id !== id);
  Core.saveRoster();
  renderHome();
}
function downloadJson(name, obj) {
  const elem = document.createElement('a');
  elem.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }));
  elem.download = name.replace(/[^\w\- .]+/g, '-') + '.json';
  elem.click();
  setTimeout(() => URL.revokeObjectURL(elem.href), 1000);
}
function fixLegacy() {
  if (Core.game.legacy) {
    delete Core.game.legacy;
    const entry = Core.game.log[Core.game.log.length - 1],
      session = Core.game;
    if (entry && entry.r === 'dm' && !entry.aside && !Core.game.pend.length)
      Engine.processNarratorTags(entry.t, true).then(() => {
        if (Core.game === session) {
          Core.save();
          if (document.body.dataset.v === 'play') UI.renderRequests();
        }
      });
  }
}
/* ================= cassetti laterali: Esc, focus trap e ritorno del focus ================= */
/* "sb" è la scheda laterale (cassetto solo sotto gli 860 px), "cl" l'elenco delle campagne (sempre un cassetto) */
const Drawer = (() => {
  const mobile = matchMedia('(max-width: 860px)');
  let openDrawer = null,
    opener = null;
  const drawerEl = kind => (kind === 'cl' ? $('#camps') : $('aside'));
  const isDrawer = kind => kind === 'cl' || mobile.matches;
  const focusables = root =>
    [...root.querySelectorAll('button,[href],input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')].filter(
      elem => !elem.disabled && !elem.closest('[hidden]') && elem.getClientRects().length > 0
    );
  function sync() {
    const elem = $('aside'),
      campsEl = $('#camps');
    if (campsEl) campsEl.inert = openDrawer !== 'cl';
    if (elem) elem.inert = mobile.matches && openDrawer !== 'sb';
    $('#cmenu')?.setAttribute('aria-expanded', String(openDrawer === 'cl'));
  }
  function open(kind, from) {
    if (openDrawer && openDrawer !== kind) close(false);
    if (!isDrawer(kind)) return;
    openDrawer = kind;
    opener = from || document.activeElement;
    document.body.classList.add(kind);
    sync();
    const focusables2 = focusables(drawerEl(kind)),
      first = focusables2.find(elem => elem.matches('[aria-selected=true],[aria-current]')) || focusables2[0];
    if (first) first.focus({ preventScroll: true });
  }
  function close(restore = true) {
    if (openDrawer === 'sb') UI.mapOnDrawerClose();
    document.body.classList.remove('sb', 'cl');
    if (!openDrawer) {
      sync();
      return;
    }
    openDrawer = null;
    sync();
    if (restore && opener && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  document.addEventListener('keydown', event => {
    if (!openDrawer || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = drawerEl(openDrawer),
      callback = focusables(root);
    if (!callback.length) {
      event.preventDefault();
      return;
    }
    const first = callback[0],
      last = callback[callback.length - 1],
      activeElement = document.activeElement;
    if (!root.contains(activeElement)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  mobile.addEventListener('change', () => {
    if (openDrawer === 'sb' && !mobile.matches) close(false);
    else sync();
  });
  return {
    open,
    close,
    toggle: (kind, from) => (openDrawer === kind ? close() : open(kind, from)),
    sync,
    get current() {
      return openDrawer;
    }
  };
})();
let currentView = 'home';
const navigate = view => {
  currentView = view;
  route();
};
function route() {
  const text =
    currentView === 'play' && !Core.game.started ? 'home' : currentView === 'ed' && !UI.editor ? 'home' : currentView;
  document.body.dataset.v = text;
  Drawer.close(false);
  if (text === 'play') {
    Engine.reactMode = false;
    Engine.pointToActivePg();
    UI.renderTurnChips();
    UI.drawLog();
    UI.renderRequests();
    UI.renderQuickSheet();
    UI.renderFreeRollOptions();
    UI.renderNotebook();
    UI.renderMap();
    UI.setBusy(UI.busy);
    applyVista();
  }
  if (text === 'home') renderHome();
  emitState();
}
/* in partita, la modalità «0 IA — Solo Libro» (Fase 9) fa come se non ci fossero chiavi: Narratore offline e nessuna chiamata */
const hasProvider = () =>
  Core.providers.some(provider => provider.on && (provider.key || provider.local)) && !(document.body.dataset.v === 'play' && AI.bookOnly());
let wantNewCampaign = false,
  picked = [];
/* stato per provider dei pulsanti "Elenca modelli" e "Testa" (solo in memoria) */
const PLIST = {},
  PTEST = {};
function providerExtra(i) {
  const provider = Core.providers[i],
    listState = PLIST[provider.name],
    testState = PTEST[provider.name];
  let html = '';
  if (listState && listState.busy) html += "<small>Scarico l'elenco dei modelli…</small>";
  else if (listState && listState.err)
    html += `<small class="pvko">Elenco non disponibile: ${escapeHtml(listState.err)}</small>`;
  else if (listState && listState.list) {
    html += listState.list.length
      ? `<div class="row"><select data-pmsel="${i}" aria-label="Modelli disponibili" style="flex:1 1 200px;width:auto">${listState.list.map(item => `<option value="${escapeHtml(item)}">${escapeHtml(item)}${listState.free && listState.free(item) ? ' · gratuito' : ''}</option>`).join('')}</select><button type="button" data-puse="${i}">Usa questo</button></div><small>${listState.list.length} modelli disponibili con questa chiave.</small>`
      : '<small class="pvko">Il provider non ha restituito modelli utilizzabili.</small>';
  }
  if (testState)
    html += testState.busy
      ? '<small>Test in corso…</small>'
      : `<small class="${testState.ok ? 'pvok' : 'pvko'}">${escapeHtml(testState.msg)}</small>`;
  return html;
}
const refreshProviderResult = i => {
  const elem = $(`#prov [data-pres="${i}"]`);
  if (elem) elem.innerHTML = providerExtra(i);
};
function renderProviders() {
  const now = Date.now();
  $('#prov').innerHTML = Core.providers
    .map((provider, i) => {
      const list = AI.providerModels(provider)
          .filter(model => AI.COOLDOWN[AI.modelKey(provider, model)] > now)
          .map(model => `${model} (${Math.ceil((AI.COOLDOWN[AI.modelKey(provider, model)] - now) / 1000)} s)`),
        dead = AI.providerModels(provider).filter(model => AI.DEAD.has(AI.modelKey(provider, model)));
      return `<div class="pv${provider.custom ? ' pvl' : ''}"><label class="ck"><input type="checkbox" data-i="${i}" data-f="on" ${provider.on ? 'checked' : ''}><b>${escapeHtml(provider.name)}</b>${AI.providerPaused(provider, now) ? '<small style="display:inline;color:var(--bad)"> · in pausa</small>' : ''}</label>${provider.custom ? `<label class="f"><span>Endpoint compatibile OpenAI</span><input data-i="${i}" data-f="url" maxlength="300" inputmode="url" spellcheck="false" value="${escapeHtml(provider.url)}" placeholder="http://localhost:1234/v1" aria-label="Endpoint dell'AI locale"></label><small>LM Studio: <code>http://localhost:1234/v1</code> · Ollama: <code>http://localhost:11434/v1</code>. Avvia il server sul tuo PC con CORS abilitato (in LM Studio: «Enable CORS»; in Ollama: variabile OLLAMA_ORIGINS=*). Nessun dato lascia il tuo computer.</small>` : ''}${provider.local && !provider.custom ? '' : `<input type="password" autocomplete="off" placeholder="${Core.uiPrefs.ack ? (provider.custom ? 'Chiave API (facoltativa)' : 'Chiave API') : 'Prima spunta la conferma qui sopra'}" data-i="${i}" data-f="key" value="${escapeHtml(provider.key)}" ${Core.uiPrefs.ack ? '' : 'disabled'}${provider.custom ? ' aria-label="Chiave API facoltativa dell\'AI locale"' : ''}>`}<input data-i="${i}" data-f="model" maxlength="300" value="${escapeHtml(provider.model)}" aria-label="Modelli"><div class="row"><button type="button" data-plist="${i}">Elenca modelli</button><button type="button" data-ptest="${i}">Testa</button></div><div class="pvr" data-pres="${i}" aria-live="polite">${providerExtra(i)}</div><label class="ck"><input type="checkbox" data-i="${i}" data-f="bg" ${provider.bg ? 'checked' : ''}><span>Usalo per primo per i riassunti in background</span></label>${list.length ? `<small style="color:var(--bad)">In pausa per limite di richieste: ${escapeHtml(list.join(', '))}</small>` : ''}${dead.length ? `<small style="color:var(--bad)">Non disponibili in questa sessione: ${escapeHtml(dead.join(', '))}</small>` : ''}</div>`;
    })
    .join('');
}
async function providerListModels(i) {
  const provider = Core.providers[i];
  if (!provider || (PLIST[provider.name] && PLIST[provider.name].busy)) return;
  PLIST[provider.name] = { busy: true };
  refreshProviderResult(i);
  try {
    PLIST[provider.name] = await AI.listModels(provider);
  } catch (err) {
    PLIST[provider.name] = {
      err: err.message === 'Failed to fetch' ? 'connessione bloccata dal browser o dalla rete' : err.message || 'errore'
    };
  }
  refreshProviderResult(i);
}
async function providerTest(i) {
  const provider = Core.providers[i];
  if (!provider || (PTEST[provider.name] && PTEST[provider.name].busy)) return;
  const model = AI.providerModels(provider)[0];
  if (!model) {
    PTEST[provider.name] = { ok: false, msg: '✗ Nessun modello indicato.' };
    refreshProviderResult(i);
    return;
  }
  if (!provider.key && !provider.local) {
    PTEST[provider.name] = { ok: false, msg: '✗ Inserisci prima la chiave API.' };
    refreshProviderResult(i);
    return;
  }
  PTEST[provider.name] = { busy: true };
  refreshProviderResult(i);
  const now = performance.now();
  try {
    await AI.callModel(
      provider,
      model,
      'Sei un test di connessione. Rispondi soltanto con la parola OK.',
      [{ role: 'user', content: 'Test: rispondi OK.' }],
      { temperature: 0 }
    );
    AI.DEAD.delete(AI.modelKey(provider, model));
    delete AI.COOLDOWN[AI.modelKey(provider, model)];
    PTEST[provider.name] = { ok: true, msg: `✓ Funziona (${model}, ${Math.round(performance.now() - now)} ms)` };
  } catch (err) {
    PTEST[provider.name] = {
      ok: false,
      msg: `✗ ${model}: ${err.message === 'Failed to fetch' ? 'connessione bloccata dal browser o dalla rete' : err.message || 'errore'}`
    };
  }
  refreshProviderResult(i);
}
function providerUseModel(i) {
  const provider = Core.providers[i],
    select = $(`#prov [data-pmsel="${i}"]`);
  if (!provider || !select || !select.value) return;
  const model = select.value;
  provider.model = [model, ...AI.providerModels(provider).filter(other => other !== model)].join(', ').slice(0, 300);
  AI.clearProviderState(provider.name);
  delete PTEST[provider.name];
  Core.save();
  renderProviders();
  const select2 = $(`#prov [data-pmsel="${i}"]`);
  if (select2) select2.value = model;
}
const openSettings = message => {
  renderProviders();
  $('#setmsg').textContent = message || '';
  $('#exp').disabled = !Core.game.started;
  $('#kmsg').textContent = '';
  $('#kp1').value = $('#kp2').value = '';
  $('#ack').checked = Core.uiPrefs.ack;
  $('#kimp').disabled = !Core.uiPrefs.ack;
  renderDbInfo();
  UI.syncRegiaSelects();
  $('#set').showModal();
};
async function renderDbInfo() {
  const dbinfoEl = $('#dbinfo');
  if (!dbinfoEl) return;
  const kind = Core.storage.kind;
  let text =
    kind === 'idb'
      ? 'Archivio: IndexedDB del browser, senza il limite dei 5 MB.'
      : kind === 'ls'
        ? 'Archivio di riserva: localStorage (circa 5 MB). Esporta backup con regolarità.'
        : 'Archivio non disponibile: i dati restano solo finché la pagina è aperta. Esporta spesso.';
  const estimate = await Core.storage.estimate();
  if (estimate) text += ` Spazio usato: ${(estimate.usage / 1048576).toFixed(1)} MB.`;
  if (estimate && estimate.persisted) text += ' Protezione contro la cancellazione automatica attiva.';
  dbinfoEl.textContent = text;
}
function openNewCampaign() {
  if (UI.busy) return;
  Drawer.close(false);
  showError('');
  if (Core.campaignIndex.length >= 30) {
    showError('Hai raggiunto il limite di 30 campagne: eliminane una dalla lista.');
    return;
  }
  /* senza chiavi API si può comunque creare una campagna con un Master umano: il controllo è in createCampaign */
  $('#set').close();
  UI.syncRegiaSelects();
  picked = picked.filter(id => Core.roster.some(character => character.id === id));
  UI.renderPicks();
  $('#dlgerr').textContent = '';
  $('#dlg').showModal();
}
async function createCampaign() {
  if (UI.busy) return;
  if (!picked.length) {
    $('#dlgerr').textContent = 'Scegli almeno un personaggio.';
    return;
  }
  const inc = picked
    .map(id => Core.roster.find(character => character.id === id))
    .filter(character => character && AI.missingFields(character).length);
  if (inc.length) {
    AI.renderPickWarning();
    $('#dlgerr').textContent = 'Non si può iniziare: completa le schede segnalate qui sopra.';
    return;
  }
  if (AI.aiWork) return;
  const amb = $('#amb').value.trim(),
    cat = $('#cat').value,
    tipo = $('#tipo').value,
    regia = Core.cleanRegia($('#regia').value);
  if (regia !== 'human_master' && !hasProvider()) {
    $('#dlg').close();
    wantNewCampaign = true;
    openSettings(
      'Per iniziare serve almeno una chiave API gratuita: spunta la conferma sulle chiavi, inseriscila qui sotto (i link per ottenerla sono nel testo), poi premi Chiudi. Con la regia «Master umano» la chiave non serve.'
    );
    return;
  }
  const list = picked
    .map(id => Core.roster.find(character => character.id === id))
    .filter(Boolean)
    .map(character => {
      const copy = clone(character);
      copy.src = character.id;
      copy.id = '';
      copy.ownerPeerId = copy.ownerName = '';
      return Core.cleanCharacter(copy);
    });
  if (!list.length) return;
  Core.save();
  const prev = Core.game;
  $('#dlg').close();
  Core.game = Core.newSession();
  Core.game.id = newId();
  Core.game.pl = list;
  Core.game.cfg = { cat, tipo };
  Core.game.regia = regia;
  Core.game.started = true;
  navigate('play');
  if (regia === 'human_master') {
    /* nessuna chiamata all'IA: la scena iniziale la scrive il Master */
    UI.addEntry({
      r: 'sys',
      t: `Campagna creata con la regia «Master umano»: la narrazione dell'IA è spenta. Il Master apre la scena dalla scheda «Master»${amb ? ' (ambientazione: ' + amb + ')' : ''}.`
    });
    Core.game.master.wait = true;
    Core.save();
    UI.applyRegiaUi();
    UI.renderRequests();
    UI.renderQuickSheet();
    renderCampaignList();
    $('[data-t="g"]')?.click();
    Events.emit('campaignCreated', { regia });
    return;
  }
  UI.setBusy(true);
  showError('');
  UI.genController = new AbortController();
  const live = UI.liveBubble(false, text => {
    const i = text.indexOf('===SCENA===');
    return i < 0 || regia !== 'ai_full' ? '' : text.slice(i + 11);
  });
  try {
    const text = await AI.askAI(
      NARRATOR_RULES,
      [
        {
          role: 'user',
          content: `Crea una nuova campagna. Categoria: ${cat || 'a tua scelta, originale'}. Formato: ${tipo}, cioè ${CAMPAIGN_TYPES[tipo]}. Ambientazione e tono: ${amb || 'nessuna indicazione, scegli tu'}.\n\nPERSONAGGI (schede complete): usa razza, classe, background, legami e storia per agganciarli alla trama.\n${Core.game.pl.map(AI.pgSummary).join('\n\n')}\n\nRispondi con due sezioni. Prima una riga ===TRAMA=== seguita da: antagonista e suo obiettivo, struttura adatta al formato, due colpi di scena non ovvi, tre PNG chiave con segreti, un legame o un motivo personale per ciascun personaggio (massimo 350 parole, uso interno). Poi una riga ===SCENA=== seguita dalla scena iniziale che coinvolge tutti i personaggi, senza spoiler, che termina con una situazione aperta. Nella scena usa i tag del protocollo solo se serve davvero un tiro.`
        }
      ],
      { signal: UI.genController.signal, temperature: 0.9, onDelta: text2 => live.set(text2), onReset: () => live.reset() }
    );
    UI.genController = null;
    live.done();
    const i = text.indexOf('===SCENA==='),
      sec = (i >= 0 ? text.slice(0, i) : text).replace('===TRAMA===', '').trim(),
      scene = (i >= 0 ? text.slice(i + 11) : text).trim();
    Core.game.secret = sec.slice(0, 8000);
    Core.game.snap = { li: 0, v: Core.game.pl.map(Core.volatileState), ch: 0 };
    if (regia === 'ai_full') {
      UI.addEntry({ r: 'dm', t: scene.slice(0, 8000) });
      Media.VoceBardo.speakAuto(scene.slice(0, 8000));
      await Engine.processNarratorTags(Core.game.log[0].t);
    } else {
      /* regia con Master umano: la scena iniziale va al Master, che la legge o la corregge prima di pubblicarla */
      const master = Core.game.master;
      if (regia === 'hybrid_director') master.gobbo.unshift(UI.resolveGobbo('### DA LEGGERE\n' + scene.slice(0, 7000)));
      else {
        master.chat.push({ r: 'ai', t: scene.slice(0, 6000) });
        master.draft = scene.slice(0, 8000);
      }
      master.wait = true;
      UI.addEntry({ r: 'sys', t: `Campagna creata con la regia «${Data.REGIA_MODES[regia].nome}»: la scena iniziale è nel pannello del Master.` });
    }
    Core.game.snap.end = Core.game.log.length;
    setTimeout(() => AI.updateMemory(true), 0);
  } catch (err) {
    UI.genController = null;
    live.done();
    showError(err.stopped ? 'Creazione della campagna interrotta.' : err.message);
    Core.game = prev;
    UI.setBusy(false);
    navigate('home');
    return;
  }
  Core.save();
  UI.setBusy(false);
  UI.renderRequests();
  UI.renderQuickSheet();
  renderCampaignList();
  if (regia !== 'ai_full') {
    UI.applyRegiaUi();
    $('[data-t="g"]')?.click();
  }
  Events.emit('campaignCreated', { regia });
}
async function importFile(file) {
  try {
    if (file.size > 2e8) throw 0;
    const j = JSON.parse(await file.text());
    /* backup completo (Fase 11B): stessa conferma e stesso ripristino sicuro del Menu ≡ (può superare i 15 MB) */
    if (j && j.format === Core.Backup.FORMAT) {
      if ($('#set').open) $('#set').close();
      UI.restoreBackup(j);
      return;
    }
    if (file.size > 15e6) throw 0;
    if (j && j.type === 'cronache-backup') {
      let campaignCount = 0,
        pgCount = 0;
      Core.save();
      for (const item of Array.isArray(j.campaigns) ? j.campaigns : []) {
        if (Core.campaignIndex.length >= 30) break;
        try {
          const imported = Core.cleanCampaign(item);
          imported.id = newId();
          delete imported.legacy;
          Core.storage.put('camps', imported.id, imported);
          Core.campaignIndex.push(Core.campaignMeta(imported));
          campaignCount++;
        } catch (err) {}
      }
      for (const item of Array.isArray(j.pgs) ? j.pgs : []) {
        if (Core.roster.length >= 50) break;
        const character = Core.cleanCharacter(item);
        character.id = newId();
        Core.roster.push(character);
        pgCount++;
      }
      Core.storage.put('kv', 'idx', Core.campaignIndex);
      Core.saveRoster();
      $('#set').close();
      navigate('home');
      toast(`Backup importato: ${campaignCount} campagne e ${pgCount} personaggi.`, 'ok');
      return;
    }
    if (j && !Array.isArray(j.log) && (j.type === 'cronache-pg' || j.pg || j.car)) {
      if (Core.roster.length >= 50) {
        toast('Hai raggiunto il limite di 50 personaggi.', 'err');
        return;
      }
      const character = Core.cleanCharacter(j.pg || j);
      character.id = newId();
      character.src = '';
      Core.roster.push(character);
      Core.saveRoster();
      $('#set').close();
      navigate('home');
      toast(`Personaggio importato: ${character.nome || 'senza nome'}.`, 'ok');
      return;
    }
    const campaign = Core.cleanCampaign(j);
    if (!campaign.started) throw 0;
    if (Core.campaignIndex.length >= 30) {
      toast('Hai raggiunto il limite di 30 campagne: eliminane una prima di importare.', 'err');
      return;
    }
    Core.save();
    campaign.id = newId();
    Core.game = campaign;
    fixLegacy();
    let added = 0;
    Core.game.pl.forEach(pgCount => {
      if (Core.roster.length < 50 && !Core.roster.some(character => normText(character.nome) === normText(pgCount.nome))) {
        const campaignCount = clone(pgCount);
        campaignCount.id = newId();
        campaignCount.src = '';
        Core.roster.push(campaignCount);
        pgCount.src = campaignCount.id;
        added++;
      }
    });
    Core.saveRoster();
    Core.save();
    $('#set').close();
    navigate('play');
    if (added)
      $('#st').textContent =
        `${added === 1 ? '1 personaggio aggiunto' : added + ' personaggi aggiunti'} ai tuoi personaggi`;
  } catch (item) {
    toast('File non valido: scegli una campagna, un personaggio o un backup esportati da GRIMORIO (o da Cronache).', 'err');
  }
}

/* ================= eventi ================= */
$('#edb').innerHTML = UI.editorHtml();
$('#etabs').innerHTML = UI.EDITOR_TABS.map(
  tab => `<button data-tab="${tab[0]}" role="tab">${tab[1]}<i class="bd" hidden></i></button>`
).join('');
$('#dice').innerHTML = [4, 6, 8, 10, 12, 20, 100].map(value => `<button data-d="${value}">d${value}</button>`).join('');
$('#cat').innerHTML =
  '<option value="">A scelta del Narratore</option>' +
  CATEGORIES.map(category => `<option>${escapeHtml(category)}</option>`).join('');
$('#tipo').innerHTML = Object.keys(CAMPAIGN_TYPES)
  .map(key => `<option>${escapeHtml(key)}</option>`)
  .join('');
$('#tipo').value = 'Campagna breve';
$('#tipo').onchange = () => {
  $('#tipod').textContent = CAMPAIGN_TYPES[$('#tipo').value];
};
$('#tipo').onchange();
document.addEventListener('input', UI.editorInput);
document.addEventListener('change', UI.editorInput);
document.addEventListener('input', event => {
  const target = event.target;
  if (target.dataset.k && Core.game.started) {
    Core.game[target.dataset.k] = target.value.slice(0, +target.getAttribute('maxlength') || 8000);
    if (target.dataset.k === 'notes') {
      const qlenEl = $('#qlen');
      if (qlenEl) qlenEl.textContent = Core.game.notes.length + '/' + Core.NOTES_MAX + ' caratteri';
    }
    Core.saveSoon();
  } else if (target.dataset.w && Core.game.started) {
    setPath(Core.game.world, target.dataset.w, target.value.slice(0, +target.getAttribute('maxlength') || 300));
    Core.saveSoon();
  } else if (target.dataset.u) {
    Core.uiPrefs[target.dataset.u] = +target.value;
    applyUI();
    store.set('cr_ui', JSON.stringify(Core.uiPrefs));
  } else if (target.dataset.f) {
    const provider = Core.providers[+target.dataset.i];
    if (provider) {
      if (target.dataset.f === 'url') {
        /* endpoint dell'AI locale: si accetta solo un indirizzo http(s) valido */
        const url = Core.cleanEndpoint(target.value);
        target.classList.toggle('bad', !url);
        if (!url || !provider.custom) return;
        provider.url = url;
      } else provider[target.dataset.f] = target.type === 'checkbox' ? target.checked : target.value.trim();
      if (target.dataset.f === 'key' || target.dataset.f === 'model' || target.dataset.f === 'url') {
        AI.clearProviderState(provider.name);
        if (PTEST[provider.name] && !PTEST[provider.name].busy) {
          delete PTEST[provider.name];
          refreshProviderResult(+target.dataset.i);
        }
      }
      Core.saveSoon();
    }
  } else if (target.dataset.hp && Core.game.started) {
    const character = Core.currentPg();
    if (target.value === '') return;
    if (target.dataset.hp === 'pf') character.pf = clampInt(target.value, character.pf, 0, character.pfmax);
    else character.pft = clampInt(target.value, 0, 0, 999);
    const hpbEl = $('#hpb');
    if (hpbEl) hpbEl.style.width = clampNum((character.pf / character.pfmax) * 100, 0, 0, 100) + '%';
    Core.saveSoon();
  } else if (target.dataset.cex) {
    const found = Core.game.pend.find(card => card.id === target.dataset.cex);
    if (found) {
      found.ex = target.value.slice(0, 40);
      Core.saveSoon();
    }
  }
});
document.addEventListener('change', event => {
  const target = event.target;
  if (target.dataset.hp && Core.game.started) UI.renderQuickSheet();
  else if (target.dataset.cadv) {
    const found = Core.game.pend.find(card => card.id === target.dataset.cadv);
    if (found) {
      found.ua = +target.value;
      Core.saveSoon();
      UI.renderRequests();
    }
  } else if (target.dataset.cw) {
    const found = Core.game.pend.find(card => card.id === target.dataset.cw);
    if (found) {
      found.ai = +target.value;
      Core.saveSoon();
      UI.renderRequests();
    }
  }
});
document.addEventListener('click', event => {
  const gen = value => event.target.closest(value);
  let elem;
  if ((elem = gen('[data-plist]'))) providerListModels(+elem.dataset.plist);
  else if ((elem = gen('[data-ptest]'))) providerTest(+elem.dataset.ptest);
  else if ((elem = gen('[data-puse]'))) providerUseModel(+elem.dataset.puse);
  else if ((elem = gen('[data-open]'))) openCampaign(elem.dataset.open);
  else if ((elem = gen('[data-del]'))) deleteCampaign(elem.dataset.del);
  else if ((elem = gen('[data-pg]'))) {
    const found = Core.roster.find(character => character.id === elem.dataset.pg);
    if (found) UI.openEditor(found, 'roster');
  } else if ((elem = gen('[data-pgdel]'))) deletePg(elem.dataset.pgdel);
  else if ((elem = gen('[data-pgx]'))) {
    const found = Core.roster.find(character => character.id === elem.dataset.pgx);
    if (found) downloadJson('cronache-pg-' + (found.nome || 'personaggio'), { type: 'cronache-pg', v: 2, pg: found });
  } else if ((elem = gen('[data-pick]'))) {
    const id = elem.dataset.pick,
      i = picked.indexOf(id);
    if (i >= 0) picked.splice(i, 1);
    else if (picked.length < 6) picked.push(id);
    else $('#dlgerr').textContent = 'Al massimo 6 personaggi.';
    UI.renderPicks();
  } else if (gen('[data-newpg]')) UI.newPgEditor();
  else if (gen('[data-aifill]')) AI.editorAiFill();
  else if (gen('[data-aicancel]')) {
    if (AI.aiWork) AI.aiWork.ctl.abort();
  } else if ((elem = gen('[data-gotab]'))) {
    UI.editorTab(elem.dataset.gotab);
    scrollTo(0, 0);
  } else if (gen('[data-pickfix]')) AI.pickAiFill();
  else if ((elem = gen('[data-pgopen]'))) {
    const found = Core.roster.find(character => character.id === elem.dataset.pgopen);
    if (found && !AI.aiWork) {
      $('#dlg').close();
      UI.openEditor(found, 'roster');
    }
  } else if (gen('[data-aiq]')) AI.openAiCreator('camp');
  else if ((elem = gen('[data-act]'))) UI.editorAction(elem.dataset.act, elem);
  else if ((elem = gen('[data-delatt]'))) {
    UI.editor.o.att.splice(+elem.dataset.delatt, 1);
    UI.renderAttacks();
    UI.fillEditor();
    UI.editorSave();
  } else if ((elem = gen('[data-tab]'))) UI.editorTab(elem.dataset.tab);
  else if ((elem = gen('[data-roll]'))) UI.rollCard(elem.dataset.roll);
  else if ((elem = gen('[data-skip]')) && Core.game.remote) {
    Events.emit('intent', { type: 'dice', kind: 'skip', id: elem.dataset.skip });
    Core.game.pend = Core.game.pend.filter(card => card.id !== elem.dataset.skip);
    UI.renderRequests();
  } else if ((elem = gen('[data-skip]'))) {
    if (UI.busy || Engine.rolling) return;
    const found = Core.game.pend.find(card => card.id === elem.dataset.skip);
    Core.game.pend = Core.game.pend.filter(card => card.id !== elem.dataset.skip);
    if (found) UI.logSystem(`${Core.pgName(found.w)} non tira i danni (l'attacco non va a segno).`);
    Core.save();
    UI.renderRequests();
    if (!Engine.awaitingRolls()) {
      Core.game.chain = 0;
      UI.reply();
    }
  } else if ((elem = gen('[data-wadd]'))) {
    const wadd = elem.dataset.wadd,
      world = Core.game.world[wadd],
      cap = { quests: 40, npcs: 60, foes: 15 }[wadd];
    if (world.length < cap) {
      world.push(
        wadd === 'quests'
          ? { title: '', status: 'attiva', note: '' }
          : wadd === 'npcs'
            ? { name: '', role: '', attitude: 'sconosciuto', note: '' }
            : { name: '', hpNote: '', status: '' }
      );
      UI.renderNotebook();
      const callback = $$(`#qpan [data-w^="${wadd}.${world.length - 1}."]`)[0];
      if (callback) callback.focus();
      Core.saveSoon();
    }
  } else if ((elem = gen('[data-wdel]'))) {
    const [key, i] = elem.dataset.wdel.split('.');
    Core.game.world[key].splice(+i, 1);
    UI.renderNotebook();
    Core.saveSoon();
  } else if (gen('[data-qsync]')) {
    if (!AI.archivistBusy && !UI.busy) AI.updateMemory(true);
  } else if (gen('[data-cancel]')) {
    if (UI.busy || Engine.rolling || Core.game.remote) return;
    Core.game.pend = [];
    Core.save();
    UI.renderRequests();
    showError('');
    if (Core.game.combat.acted) Engine.settleTurn();
  } else if ((elem = gen('[data-hpd]')) && Core.game.started) {
    const character = Core.currentPg();
    if (!character) return;
    Engine.applyHpChange(Core.game.cur, +elem.dataset.hpd);
    Core.saveSoon();
    UI.renderQuickSheet();
  } else if ((elem = gen('[data-sl]')) && Core.game.started) {
    const slot = Core.currentPg()?.slot[+elem.dataset.sl];
    if (!slot) return;
    if (elem.dataset.sf === '1') {
      if (slot.u < slot.t) slot.u++;
    } else if (slot.u > 0) slot.u--;
    Core.saveSoon();
    UI.renderQuickSheet();
  } else if (gen('[data-cbnext]')) Engine.advanceTurn();
  else if (gen('[data-endturn]')) Engine.endPlayerTurn();
  else if (gen('[data-rx]')) {
    if (UI.busy || Engine.rolling) return;
    Engine.reactMode = !Engine.reactMode;
    UI.renderTurnChips();
    UI.updateGroupUi();
    $('#in').focus();
  } else if (gen('[data-kick]')) {
    if (UI.busy || Engine.rolling) return;
    Core.game.combat.auto = 0;
    Engine.runAutoTurn(true);
  } else if (gen('[data-cbend]')) Engine.endCombat();
  else if ((elem = gen('[data-cbdel]'))) Engine.removeCombatant(+elem.dataset.cbdel);
  else if ((elem = gen('[data-gm]'))) {
    if (UI.busy) return;
    Core.game.mode = elem.dataset.gm === 'group' ? 'group' : 'now';
    Core.save();
    UI.updateGroupUi();
    UI.renderRequests();
  } else if (gen('[data-qundo]')) UI.undoQueued();
  else if ((elem = gen('[data-mini]'))) {
    UI.openEditor(Core.currentPg(), 'camp');
  } else if ((elem = gen('#who [data-i]')) && !Core.game.remote) {
    Core.game.cur = +elem.dataset.i;
    UI.renderTurnChips();
    UI.renderQuickSheet();
    UI.renderFreeRollOptions();
    Core.saveSoon();
  } else if ((elem = gen('[data-d]')) && Core.game.remote) {
    Events.emit('intent', { type: 'dice', kind: 'die', sides: +elem.dataset.d });
  } else if ((elem = gen('[data-d]')) && Core.game.started && !UI.busy && !Engine.rolling) {
    const value = +elem.dataset.d,
      value2 = Engine.rollDie(value);
    Engine.showDice(
      [{ s: value, v: value2 }],
      'd' + value + (Core.game.pl.length > 1 ? ' · ' + Core.pgName(Core.game.cur) : ''),
      String(value2)
    ).then(() => {
      UI.logSystem(`${Core.pgName(Core.game.cur)} · d${value} (tiro libero): ${value2}`);
      Core.save();
    });
  } else if (armedCampaignDelete && !gen('[data-del]')) {
    armedCampaignDelete = null;
    renderCampaignList();
  }
});
$('#go').onclick = () => (UI.busy ? UI.abortGeneration() : UI.sendAction());
$('#flush').onclick = UI.flushGroupTurn;
$('#cbb').onclick = () => {
  UI.mapOnTab('a');
  $$('aside [data-p]').forEach(elem => (elem.hidden = elem.dataset.p !== 'a'));
  $$('[data-t]').forEach(elem => elem.setAttribute('aria-selected', elem.dataset.t === 'a'));
  Drawer.open('sb', $('#cbb'));
};
/* ▾ della barra dello scontro: mostra o nasconde ordine d'iniziativa, Reazione e Chiudi scontro */
document.addEventListener('click', event => {
  if (!event.target.closest?.('#cbn [data-cbx]')) return;
  Engine.combatPanelOpen = !Engine.combatPanelOpen;
  UI.renderCombatBanner();
  $('#cbn [data-cbx]')?.focus({ preventScroll: true });
});
const growInput = () => {
  const inEl = $('#in');
  inEl.style.height = 'auto';
  inEl.style.height = Math.min(inEl.scrollHeight + 2, innerHeight * 0.32) + 'px';
};
$('#in').addEventListener('input', growInput);
$('#in').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    UI.sendAction();
  }
};
$('#opt').onclick = () => {
  if (Core.game.started && !UI.busy && !Engine.rolling)
    UI.reply(
      "I giocatori chiedono aiuto: elenca 3 azioni possibili, brevi e molto diverse tra loro (una prudente, una audace, una insolita), coerenti con le schede, senza far avanzare la scena e senza usare tag. Formato: tre righe che iniziano con 1., 2. e 3., ciascuna con un'etichetta in grassetto (**Prudente:**, **Audace:**, **Insolita:**) seguita dall'azione in seconda persona."
    );
};
$('#rg').onclick = UI.regenerate;
$('#frgo').onclick = () => UI.freeRoll();
$('#ffgo').onclick = async () => {
  if (!Core.game.started || UI.busy || Engine.rolling) return;
  const text = $('#ff').value.trim(),
    formula = Engine.parseFormula(text);
  if (!formula) {
    showError('Formula non valida: scrivi ad esempio 2d6+3.');
    return;
  }
  showError('');
  if (Core.game.remote) return Events.emit('intent', { type: 'dice', kind: 'formula', formula: text });
  const rolled = Engine.rollFormula(formula);
  await Engine.showDice(
    rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) })),
    text,
    String(rolled.t)
  );
  UI.logSystem(`${Core.pgName(Core.game.cur)} · ${text} (tiro libero): ${Engine.rollText(formula, rolled)}`);
  Core.save();
};
$$('[data-t]').forEach(
  elem =>
    (elem.onclick = () => {
      $$('aside [data-p]').forEach(elem2 => (elem2.hidden = elem2.dataset.p !== elem.dataset.t));
      $$('[data-t]').forEach(elem2 => elem2.setAttribute('aria-selected', elem2 === elem));
      if (elem.dataset.t === 'q') UI.renderNotebook();
      UI.mapOnTab(elem.dataset.t);
    })
);
$('#qpan').addEventListener('focusout', () =>
  setTimeout(() => {
    if (UI.notebookDirty && !$('#qpan').contains(document.activeElement)) UI.renderNotebook();
  }, 0)
);
/* i badge PF/CA dell'intestazione aprono la scheda dell'eroe: nel cassetto sotto gli 860 px, nella barra laterale sopra */
$('#sbt').onclick = () => {
  const sheetTab = $('.tabs [data-t="a"]'),
    onSheet = sheetTab?.getAttribute('aria-selected') === 'true';
  if (Drawer.current === 'sb' && onSheet) {
    Drawer.close();
    return;
  }
  if (!onSheet) sheetTab?.click();
  if (matchMedia('(max-width: 860px)').matches) Drawer.open('sb', $('#sbt'));
};
$('#sbx').onclick = $('#cclose').onclick = $('#scrim').onclick = () => Drawer.close();
$('#cmenu').onclick = () => {
  if (Drawer.current === 'cl') {
    Drawer.close();
    return;
  }
  renderCampaignList();
  Drawer.open('cl', $('#cmenu'));
};
/* Menu Strumenti (Fase 5): le voci che aprono altro chiudono il menu; Esporta e Backup usano i pulsanti delle Impostazioni */
$('#camps').addEventListener('click', event => {
  const elem = event.target.closest('[data-mx], [data-mclose]');
  if (!elem || elem.disabled) return;
  if (elem.dataset.mx) $('#' + elem.dataset.mx)?.click();
  if (elem.matches('[data-mclose]') && Drawer.current === 'cl') Drawer.close(false);
});
Drawer.sync();
$('#back').onclick = () => navigate('home');
$('#cont').onclick = () => navigate('play');
$('#n1').onclick = openNewCampaign;
$('#cnew').onclick = openNewCampaign;
$('#cx').onclick = () => $('#dlg').close();
$('#mk').onclick = createCampaign;
$('#npg').onclick = UI.newPgEditor;
$('#npgai').onclick = () => AI.openAiCreator('');
$('#aigo').onclick = AI.aiCreate;
$('#aicx').onclick = () => $('#aid').close();
$('#aid').addEventListener('close', () => {
  if (AI.aiWork && !AI.aiWork.pick) AI.aiWork.ctl.abort();
  if (AI.aiReturnTo === 'camp' && !AI.aiWork) {
    AI.aiReturnTo = '';
    setTimeout(() => {
      if (!$('#aid').open && !$('#dlg').open) openNewCampaign();
    }, 0);
  }
});
document.addEventListener(
  'toggle',
  event => {
    if (event.target.classList && event.target.classList.contains('edmiss')) AI.missingOpen = event.target.open;
  },
  true
);
$('#edback').onclick = () => {
  if (UI.editor.kind === 'roster') {
    Core.saveRoster();
    navigate('home');
  } else {
    Core.save();
    navigate('play');
  }
  UI.editor = null;
};
$('#edroster').onclick = () => {
  const character = UI.editor.o;
  let i = Core.roster.findIndex(rosterPg => rosterPg.id === character.src);
  if (i < 0) i = Core.roster.findIndex(rosterPg => normText(rosterPg.nome) === normText(character.nome));
  if (i >= 0) character.src = Core.roster[i].id;
  const copy = clone(character);
  copy.src = '';
  if (i >= 0) {
    copy.id = character.src;
    Core.roster[i] = copy;
  } else {
    if (Core.roster.length >= 50) {
      toast('Hai raggiunto il limite di 50 personaggi.', 'err');
      return;
    }
    copy.id = newId();
    character.src = copy.id;
    Core.roster.push(copy);
  }
  Core.saveRoster();
  Core.save();
  $('#eds').textContent = 'Salvato nei tuoi personaggi';
};
$('#sethome').onclick = $('#setb').onclick = () => openSettings();
$('#sx').onclick = () => $('#set').close();
$('#set').addEventListener('close', () => {
  const pgIdx = wantNewCampaign;
  wantNewCampaign = false;
  Core.save();
  if (pgIdx && hasProvider()) openNewCampaign();
});
$('#nokey').onclick = () => {
  Core.providers.forEach(provider => (provider.key = ''));
  Media.VoceBardo.forgetKeys();
  [PTEST, PLIST, AI.COOLDOWN].forEach(store2 => Object.keys(store2).forEach(key => delete store2[key]));
  AI.DEAD.clear();
  AI.NO_JSON_MODE.clear();
  Core.save();
  renderProviders();
  keyMessage('Tutte le chiavi sono state cancellate da questo browser.');
};
$$('[data-pre]').forEach(
  elem =>
    (elem.onclick = () => {
      Core.uiPrefs = { ...Core.UI_PRESETS[elem.dataset.pre], ack: Core.uiPrefs.ack, dz: Core.uiPrefs.dz, dt: Core.uiPrefs.dt };
      applyUI();
      store.set('cr_ui', JSON.stringify(Core.uiPrefs));
    })
);
$('#exp').onclick = () => {
  if (!Core.game.started) return;
  Core.save();
  downloadJson('cronache-' + Core.game.pl.map((_, i) => Core.pgName(i)).join('-'), Core.game);
};
/* «Backup completo» delle Impostazioni (raggiungibile anche dalla Home) = «Esporta backup completo» del Menu ≡ (Fase 11B) */
$('#bak').onclick = () => UI.exportFullBackup();
$$('.imp').forEach(elem => (elem.onclick = () => $('#imp').click()));
$('#imp').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file && !UI.busy && !Engine.rolling) importFile(file);
};
const keyMessage = text => {
  $('#kmsg').textContent = text;
};
$('#dtap').onchange = event => {
  Core.uiPrefs.dt = event.target.checked;
  store.set('cr_ui', JSON.stringify(Core.uiPrefs));
};
$('#ack').onchange = event => {
  Core.uiPrefs.ack = event.target.checked;
  store.set('cr_ui', JSON.stringify(Core.uiPrefs));
  $('#kimp').disabled = !Core.uiPrefs.ack;
  renderProviders();
};
$('#kexp').onclick = async () => {
  const pass1 = $('#kp1').value,
    pass2 = $('#kp2').value;
  if (pass1.length < 8) {
    keyMessage('La passphrase deve avere almeno 8 caratteri.');
    return;
  }
  if (pass1 !== pass2) {
    keyMessage('Le due passphrase non coincidono.');
    return;
  }
  keyMessage('Cifratura in corso…');
  try {
    const sealed = await Core.sealKeys(pass1);
    downloadJson('cronache-chiavi-cifrate', sealed);
    $('#kp1').value = $('#kp2').value = '';
    keyMessage(`Esportate ${sealed.n} chiavi in un file cifrato. Per aprirlo servono il file e la passphrase.`);
  } catch (err) {
    keyMessage(err.message || 'Esportazione non riuscita.');
  }
};
$('#kimp').onclick = () => {
  if (!Core.uiPrefs.ack) {
    keyMessage('Prima spunta la conferma sulle chiavi.');
    return;
  }
  if ($('#kp1').value.length < 1) {
    keyMessage('Scrivi prima la passphrase del file nel primo campo.');
    return;
  }
  $('#kfile').click();
};
$('#kfile').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 200000) throw new Error('Il file è troppo grande per essere un file di chiavi.');
    keyMessage('Decifratura in corso…');
    let j;
    try {
      j = JSON.parse(await file.text());
    } catch (err) {
      throw new Error('Il file non è leggibile.');
    }
    const keys = await Core.openKeys(j, $('#kp1').value);
    if (!keys.length) throw new Error('Il file non contiene chiavi per i provider di questa versione.');
    if (
      !(await Toast.ask(
        `Importare ${keys.length} chiavi (${keys.map(key => key.name).join(', ')})? Sostituiscono quelle già presenti per gli stessi provider.`,
        'Importa',
        'Annulla'
      ))
    ) {
      keyMessage('Importazione annullata.');
      return;
    }
    keys.forEach(key => {
      if (key.name === Core.VOICE_KEY) {
        Media.VoceBardo.setElKey(key.key);
        return;
      }
      const found = Core.providers.find(provider => provider.name === key.name);
      if (found) found.key = key.key;
    });
    Core.save();
    renderProviders();
    $('#kp1').value = $('#kp2').value = '';
    keyMessage(`Importate ${keys.length} chiavi.`);
  } catch (err) {
    keyMessage(err.message || 'Importazione non riuscita.');
  }
};

/* ================= controlli audio: barra superiore, landing, impostazioni ================= */
(() => {
  const audio = Media.BardoAudio,
    popover = $('#bpop'),
    menuBtn = $('#bardo'),
    playBtn = $('#bpl'),
    fileInput = $('#bfile'),
    audioWrap = $('.bw');
  const panelHtml =
    () => `<div class="ba-row"><button type="button" class="pri" data-ba="toggle"></button><select data-ba="sc" aria-label="Scenario sonoro">${[
      ...new Set(audio.scenes.map(scene => scene[2]))
    ]
      .map(
        group =>
          `<optgroup label="${escapeHtml(group)}">${audio.scenes
            .filter(scene => scene[2] === group)
            .map(scene => `<option value="${scene[0]}">${escapeHtml(scene[1])}</option>`)
            .join('')}</optgroup>`
      )
      .join('')}</select></div>
 <div class="ba-row"><button type="button" data-ba="file">Carica MP3, OGG o WAV…</button><small data-ba="fname"></small></div>
 <label><small>Volume <b data-ba="volv" style="color:var(--acc)"></b></small><input type="range" min="0" max="100" step="1" data-ba="vol" aria-label="Volume dell'atmosfera"></label>
 <label class="ck"><input type="checkbox" data-ba="auto"><span>Cambia musica automaticamente in combattimento</span></label>
 <label class="ck"><input type="checkbox" data-ba="sfx"><span>Effetti sonori dadi</span></label>
 <small data-ba="msg" role="status"></small>`;
  $$('.ba').forEach(elem => (elem.innerHTML = panelHtml()));
  const sync = () => {
    const state = audio.st;
    $$('[data-ba=toggle]').forEach(button => {
      button.textContent = state.on ? '⏸ Pausa' : '▶ Avvia';
      button.setAttribute('aria-pressed', String(state.on));
    });
    $$('[data-ba=sc]').forEach(elem => {
      if (elem.value !== state.sc) elem.value = state.sc;
      const option = elem.querySelector('option[value=file]');
      if (option) option.textContent = 'Brano personale' + (state.file ? ' · ' + state.file : ' (carica…)');
    });
    $$('[data-ba=vol]').forEach(elem => {
      if (+elem.value !== state.vol) elem.value = state.vol;
    });
    $$('[data-ba=volv]').forEach(elem => (elem.textContent = state.vol + '%'));
    $$('[data-ba=auto]').forEach(elem => (elem.checked = state.auto));
    $$('[data-ba=sfx]').forEach(elem => (elem.checked = state.sfx));
    $$('[data-ba=fname]').forEach(
      elem => (elem.textContent = state.file ? 'Brano: ' + state.file : 'Nessun brano caricato')
    );
    const message =
      state.msg ||
      (state.on && state.cmb && state.auto && state.eff === 'scontro' ? 'Scontro in corso: musica da battaglia.' : '');
    $$('[data-ba=msg]').forEach(elem => (elem.textContent = message));
    audioWrap.classList.toggle('on', state.on && state.running);
    playBtn.textContent = state.on ? '⏸' : '▶';
    const label = state.on ? "Metti in pausa la musica d'atmosfera" : "Avvia la musica d'atmosfera";
    playBtn.setAttribute('aria-label', label);
    playBtn.title = label;
  };
  audio.onChange(sync);
  sync();
  document.addEventListener('click', event => {
    const elem = event.target.closest('[data-ba]');
    if (!elem) return;
    const key = elem.dataset.ba;
    if (key === 'toggle') audio.toggle();
    else if (key === 'file') fileInput.click();
  });
  document.addEventListener('change', event => {
    const target = event.target;
    if (!target.dataset || !target.dataset.ba) return;
    const key = target.dataset.ba;
    if (key === 'sc') {
      if (target.value === 'file' && !audio.st.file) {
        target.value = audio.st.sc;
        fileInput.click();
      } else audio.setScene(target.value);
    } else if (key === 'auto') audio.setAuto(target.checked);
    else if (key === 'sfx') audio.setSfx(target.checked);
  });
  document.addEventListener('input', event => {
    const target = event.target;
    if (target.dataset && target.dataset.ba === 'vol') audio.setVol(target.value);
  });
  fileInput.onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) audio.loadFile(file);
  };
  /* piccolo pannello sotto il pulsante della barra superiore */
  const place = () => {
    const rect = menuBtn.getBoundingClientRect(),
      value = Math.min(340, innerWidth * 0.92);
    popover.style.top = Math.min(rect.bottom + 8, innerHeight - 80) + 'px';
    popover.style.left = Math.max(8, Math.min(rect.right - value, innerWidth - value - 8)) + 'px';
  };
  const openP = () => {
    popover.hidden = false;
    place();
    menuBtn.setAttribute('aria-expanded', 'true');
  };
  const closeP = () => {
    popover.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  };
  menuBtn.onclick = () => (popover.hidden ? openP() : closeP());
  playBtn.onclick = () => audio.toggle();
  document.addEventListener(
    'pointerdown',
    event => {
      if (!popover.hidden && !event.target.closest('#bpop,#bardo')) closeP();
    },
    true
  );
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !popover.hidden) {
      closeP();
      menuBtn.focus();
    }
  });
  addEventListener('resize', () => {
    if (!popover.hidden) place();
  });
  new MutationObserver(() => {
    if (document.body.dataset.v !== 'play') closeP();
  }).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
})();

/* ================= controlli della voce: barra superiore, popover, impostazioni, "Riascolta" ================= */
(() => {
  const voice = Media.VoceBardo,
    voiceWrap = $('#vw'),
    toggleBtn = $('#vtg'),
    pauseBtn = $('#vpp'),
    skipBtn = $('#vsk');
  /* 1 → «1.0x», 1.15 → «1.15x», 1.2 → «1.2x» */
  const rateLabel = rate => {
    const fixed = (+rate || 1).toFixed(2).replace(/0$/, '');
    return fixed + 'x';
  };
  /* 6 profili del Narratore (Fase 10): scelta con un tocco e «▶ Ascolta» per sentirne il timbro senza sceglierlo */
  const profileCards = () =>
    voice.PRESETS.map(
      profile =>
        `<div class="vpc"><button type="button" role="radio" data-vprof="${profile.id}" aria-checked="false"><b>${escapeHtml(profile.nome)}</b><small>${escapeHtml(profile.tratto)} · ${profile.g === 'm' ? 'voce maschile' : 'voce femminile'}</small></button><button type="button" class="vpl" data-vprev="${profile.id}" aria-label="Ascolta anteprima di ${escapeHtml(profile.nome)}" title="Ascolta anteprima">▶ Ascolta</button></div>`
    ).join('');
  const panelHtml =
    () => `<div class="vl"><small>Profilo del Narratore</small><div class="vprof" role="radiogroup" aria-label="Profilo vocale del Narratore">${profileCards()}</div></div>
 <label class="vl"><small>Motore vocale</small><select data-vo="engine" aria-label="Motore vocale">${voice.ENGINES.map(engine => `<option value="${engine[0]}">${escapeHtml(engine[1])}</option>`).join('')}</select></label>
 <label><small>Volume voce <b data-vo="volv" style="color:var(--acc)"></b></small><input type="range" min="0" max="100" step="1" data-vo="vol" aria-label="Volume della voce"></label>
 <label class="vl"><small>Chiave API ElevenLabs (facoltativa)</small><input type="password" data-vo="elkey" autocomplete="new-password" spellcheck="false" maxlength="200" placeholder="Incolla qui la chiave" aria-label="Chiave API ElevenLabs"></label>
 <label class="vl"><small>Voice ID ElevenLabs (facoltativo)</small><input type="text" data-vo="elvoice" autocomplete="off" spellcheck="false" maxlength="60" placeholder="Vuoto: voce predefinita" aria-label="Voice ID ElevenLabs"></label>
 <div class="ba-row"><button type="button" data-vo="test">▶ Prova la voce</button><small data-vo="used"></small></div>
 <small data-vo="msg" role="status"></small>
 <small class="vnote">Gemini TTS usa la chiave Gemini dei provider IA. In modalità Auto, se Gemini o ElevenLabs sono esauriti o non raggiungibili, la voce passa da sola a quella del browser. La chiave ElevenLabs resta solo in questo browser, come le altre: non entra mai nei salvataggi e si sposta solo con il file cifrato delle chiavi.</small>`;
  $$('[data-vopanel]').forEach(elem => (elem.innerHTML = panelHtml()));
  let lastReplayBtn = null;
  const sync = () => {
    const state = voice.st;
    toggleBtn.setAttribute('aria-pressed', String(state.on));
    toggleBtn.querySelector('.vi').textContent = state.on ? '🔊' : '🔇';
    toggleBtn.querySelector('.bl').textContent = state.on ? 'Voce ON' : 'Voce OFF';
    const label = state.on
      ? 'Narrazione vocale attiva: tocca per disattivarla'
      : 'Narrazione vocale spenta: tocca per attivarla';
    toggleBtn.setAttribute('aria-label', label);
    toggleBtn.title = label;
    voiceWrap.classList.toggle('on', state.on);
    voiceWrap.classList.toggle('say', state.speaking);
    voiceWrap.classList.toggle('act', state.act);
    pauseBtn.disabled = !state.act;
    skipBtn.disabled = !state.act;
    pauseBtn.textContent = state.paused ? '▶' : '⏸';
    const pauseLabel = state.paused ? 'Riprendi la narrazione' : 'Metti in pausa la narrazione';
    pauseBtn.setAttribute('aria-label', pauseLabel);
    pauseBtn.title = pauseLabel;
    $$('[data-vprof]').forEach(elem => elem.setAttribute('aria-checked', String(elem.dataset.vprof === state.preset)));
    $$('[data-vprev]').forEach(elem => elem.classList.toggle('pl', state.preview === elem.dataset.vprev && state.act));
    $$('[data-vo=engine]').forEach(elem => {
      if (elem.value !== state.engine) elem.value = state.engine;
    });
    $$('[data-vo=vol]').forEach(elem => {
      if (+elem.value !== state.vol) elem.value = state.vol;
    });
    $$('[data-vo=volv]').forEach(elem => (elem.textContent = state.vol + '%'));
    /* velocità del Narratore (Menu ≡ → Regia IA & Voce/Musica) */
    const rateText = rateLabel(state.rate);
    $$('[data-vo=rate]').forEach(elem => {
      if (Math.abs(+elem.value - state.rate) > 0.001) elem.value = state.rate;
      elem.setAttribute('aria-valuetext', rateText);
    });
    $$('#vrv').forEach(elem => (elem.textContent = rateText));
    $$('[data-vrate]').forEach(elem =>
      elem.setAttribute('aria-pressed', String(Math.abs(+elem.dataset.vrate - state.rate) < 0.001))
    );
    $$('[data-vo=elkey]').forEach(elem => {
      if (document.activeElement !== elem && elem.value !== state.elKey) elem.value = state.elKey;
    });
    $$('[data-vo=elvoice]').forEach(elem => {
      if (document.activeElement !== elem && elem.value !== state.elVoice) elem.value = state.elVoice;
    });
    $$('[data-vo=used]').forEach(elem => (elem.textContent = state.used ? 'In uso: ' + state.used : ''));
    $$('[data-vo=msg]').forEach(elem => (elem.textContent = state.msg));
    const replayBtn = state.replayFor;
    if (lastReplayBtn && lastReplayBtn !== replayBtn && lastReplayBtn.isConnected) {
      lastReplayBtn.classList.remove('pl');
      lastReplayBtn.textContent = '▶ Riascolta';
      lastReplayBtn.setAttribute('aria-label', 'Riascolta questo messaggio del Narratore');
    }
    if (replayBtn && replayBtn.isConnected) {
      replayBtn.classList.add('pl');
      replayBtn.textContent = '■ Ferma';
      replayBtn.setAttribute('aria-label', 'Ferma la lettura');
    }
    lastReplayBtn = replayBtn;
  };
  voice.onChange(sync);
  sync();
  toggleBtn.onclick = () => voice.setOn(!voice.st.on);
  pauseBtn.onclick = () => voice.togglePause();
  skipBtn.onclick = () => voice.skip();
  document.addEventListener('click', event => {
    const elem = event.target.closest('[data-vo-replay]');
    if (elem) {
      if (voice.st.replayFor === elem) {
        voice.stop();
        return;
      }
      if (UI.busy) {
        elem.title = 'Attendi la fine della risposta del Narratore';
        return;
      }
      const elem2 = elem.closest('.m');
      if (!elem2) return;
      const elem3 = elem2.cloneNode(true);
      elem3.querySelectorAll('.rlw,.tg,.typ').forEach(elem4 => elem4.remove());
      elem3.querySelectorAll('br').forEach(elem4 => elem4.replaceWith('\n'));
      voice.speakText(elem3.textContent, elem);
      return;
    }
    const profileBtn = event.target.closest('[data-vprof]');
    if (profileBtn) {
      voice.setPreset(profileBtn.dataset.vprof);
      return;
    }
    const previewBtn = event.target.closest('[data-vprev]');
    if (previewBtn) {
      voice.previewProfile(previewBtn.dataset.vprev);
      return;
    }
    const rateBtn = event.target.closest('[data-vrate]');
    if (rateBtn) {
      voice.setRate(rateBtn.dataset.vrate);
      return;
    }
    if (event.target.closest('[data-vo=test]')) voice.speakText(voice.SAMPLE);
  });
  document.addEventListener('change', event => {
    const target = event.target,
      dataset = target.dataset && target.dataset.vo;
    if (!dataset) return;
    if (dataset === 'engine') voice.setEngine(target.value);
  });
  document.addEventListener('input', event => {
    const target = event.target,
      dataset = target.dataset && target.dataset.vo;
    if (!dataset) return;
    if (dataset === 'vol') voice.setVol(target.value);
    else if (dataset === 'rate') voice.setRate(target.value);
    else if (dataset === 'elkey') voice.setElKey(target.value);
    else if (dataset === 'elvoice') voice.setElVoice(target.value);
  });
})();

/* ================= tono e lunghezza del Narratore (Menu ≡ → Regia IA & Voce/Musica) ================= */
(() => {
  const fill = (selector, list) =>
    ($(selector).innerHTML = list.map(item => `<option value="${item[0]}">${escapeHtml(item[1])}</option>`).join(''));
  fill('#rtono', Data.NARRATIVE_TONES);
  fill('#rlung', Data.NARRATIVE_LENGTHS);
  const sync = () => {
    const style = AI.narrativeStyle();
    $('#rtono').value = style.tono;
    $('#rlung').value = style.lung;
  };
  document.addEventListener('change', event => {
    const key = event.target.dataset && event.target.dataset.nstyle;
    if (!key) return;
    AI.setNarrativeStyle(key, event.target.value);
    sync();
  });
  $('#cmenu').addEventListener('click', sync);
  Events.on('state', sync);
  sync();
})();

/* ================= Vista Storia / Vista Tavolo Completo ================= */
/* preferenza di questo dispositivo (localStorage); senza scelta: Vista Storia per i Giocatori remoti e per le
   campagne nate dall'Avventura Rapida, Tavolo Completo per tutti gli altri (Master con campagne tattiche) */
const VISTA_KEY = 'cronache_vista';
const narrowScreen = matchMedia('(max-width: 860px)');
const vistaMode = () => {
  if (Core.lobby.role === 'display') return 'completa';
  const saved = store.get(VISTA_KEY);
  if (saved === 'storia' || saved === 'completa') return saved;
  return Core.lobby.role === 'client' || (Core.game.started && Core.game.cfg.rapida) ? 'storia' : 'completa';
};
function applyVista() {
  const body = document.body,
    mode = vistaMode(),
    entering = body.dataset.vista !== mode;
  if (entering) body.dataset.vista = mode;
  $$('[data-vmode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.vmode === mode)));
  /* scontro in Vista Storia: la scheda «Mappa» resta visibile (la barra dello scontro #cbn porta alla mappa) */
  const combat = mode === 'storia' && Core.game.started && Core.game.combat.active;
  body.classList.toggle('vsmap', !!combat);
  /* entrando in Vista Storia da una scheda che sparisce (Dadi, Quaderno, Master) si torna alla scheda dell'eroe */
  if (mode === 'storia' && entering) {
    const tab = $('.tabs [data-t][aria-selected="true"]');
    if (tab && ['b', 'q', 'g'].includes(tab.dataset.t)) $('.tabs [data-t="a"]').click();
  }
}
function setVista(mode) {
  if (mode !== 'storia' && mode !== 'completa') return;
  store.set(VISTA_KEY, mode);
  applyVista();
  Events.emit('vista', mode);
}
$$('[data-vmode]').forEach(button => (button.onclick = () => setVista(button.dataset.vmode)));
document.addEventListener('click', event => {
  const elem = event.target.closest('[data-vsmap]');
  if (!elem) return;
  $('.tabs [data-t="m"]').click();
  if (narrowScreen.matches) Drawer.open('sb', elem);
});
Events.on('state', applyVista);
Events.on('state', () => {
  if (document.body.dataset.v === 'play') UI.renderTopBar();
});
Events.on('lobby', applyVista);
applyVista();

/* ================= PWA: icona, manifest in linea, uscita sicura ================= */
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0c0f12"/><g fill="none" stroke="#d9a441" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"><path d="M256 66 421 161V351L256 446 91 351V161Z"/><path d="M256 130 372 330H140Z"/><path d="M256 66V130M256 130 91 161M256 130 421 161M421 161 372 330M91 161 140 330M421 351 372 330M91 351 140 330M256 446 372 330M256 446 140 330"/></g><text x="256" y="298" text-anchor="middle" font-family="Georgia,serif" font-weight="700" font-size="84" fill="#d9a441">20</text></svg>';
(() => {
  const addLink = (rel, href, extra) => {
    const elem = document.createElement('link');
    elem.rel = rel;
    elem.href = href;
    if (extra) Object.assign(elem, extra);
    document.head.appendChild(elem);
  };
  const svg = 'data:image/svg+xml,' + encodeURIComponent(ICON);
  addLink('icon', svg, { type: 'image/svg+xml' });
  const png = size =>
    new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        try {
          const elem = document.createElement('canvas');
          elem.width = elem.height = size;
          elem.getContext('2d').drawImage(img, 0, 0, size, size);
          resolve(elem.toDataURL('image/png'));
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = svg;
    });
  (async () => {
    const [value, value2, value3] = await Promise.all([png(192), png(512), png(180)]);
    if (value3) addLink('apple-touch-icon', value3);
    if (!/^https?:$/.test(location.protocol)) return;
    const base = location.origin + location.pathname,
      icons = [{ src: svg, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }];
    if (value) icons.push({ src: value, sizes: '192x192', type: 'image/png', purpose: 'any' });
    if (value2)
      icons.push(
        { src: value2, sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: value2, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      );
    const value4 = {
      id: base,
      name: Core.APP_BRAND.name,
      short_name: Core.APP_BRAND.name,
      description: Core.APP_BRAND.short,
      lang: 'it',
      start_url: base,
      scope: base.slice(0, base.lastIndexOf('/') + 1),
      display: 'standalone',
      orientation: 'any',
      background_color: '#0c0f12',
      theme_color: '#0c0f12',
      categories: ['games', 'entertainment'],
      icons
    };
    addLink('manifest', 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(value4)));
  })();
})();
/* non perdere una risposta in corso o un salvataggio non ancora scritto chiudendo la scheda per sbaglio */
addEventListener('beforeunload', event => {
  if (UI.busy || Core.storage.pending()) {
    event.preventDefault();
    event.returnValue = '';
  }
});
const flushAll = () => {
  try {
    Core.saveData();
    Core.saveRoster();
  } catch (err) {}
};
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushAll();
});
Core.boot();

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  showError,
  Toast,
  toast,
  applyUI,
  naturalD20,
  systemHtml,
  formatDate,
  sortedCampaigns,
  renderCampaignList,
  renderHome,
  openCampaign,
  deleteCampaign,
  deletePg,
  downloadJson,
  fixLegacy,
  Drawer,
  navigate,
  route,
  hasProvider,
  PLIST,
  PTEST,
  providerExtra,
  refreshProviderResult,
  renderProviders,
  providerListModels,
  providerTest,
  providerUseModel,
  openSettings,
  renderDbInfo,
  openNewCampaign,
  createCampaign,
  importFile,
  growInput,
  keyMessage,
  ICON,
  flushAll,
  vistaMode,
  applyVista,
  setVista
});
Object.defineProperty(UI, 'armedCampaignDelete', {
  get: () => armedCampaignDelete,
  set: value => {
    armedCampaignDelete = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'armedPgDelete', {
  get: () => armedPgDelete,
  set: value => {
    armedPgDelete = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'opening', {
  get: () => opening,
  set: value => {
    opening = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'currentView', {
  get: () => currentView,
  set: value => {
    currentView = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'wantNewCampaign', {
  get: () => wantNewCampaign,
  set: value => {
    wantNewCampaign = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'picked', {
  get: () => picked,
  set: value => {
    picked = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
