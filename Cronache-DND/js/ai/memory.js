/* =====================================================================================
   CRONACHE — js/ai/memory.js
   Memoria a lungo termine
   Quando la conversazione attiva supera MEMORY_WINDOW (25) messaggi, i messaggi più vecchi
   vengono compressi in un riassunto strutturato (luoghi visitati, scelte fatte, PNG incontrati,
   missioni attive) salvato nel Quaderno della campagna (game.ltm per luoghi e scelte, game.world
   per PNG e missioni) e iniettato nel system prompt al posto dei messaggi antichi, che escono
   dalla finestra inviata al Narratore (game.sum avanza; il registro completo resta visibile).
   La compressione usa l'IA in background (prompt LTM_PROMPT in formato JSON); se nessun provider
   risponde si applica un riassunto deterministico, così la finestra resta sempre entro il limite.
   La cronaca narrativa (game.notes) resta compito dell'archivista (js/ai/assistants.js), che legge
   il registro completo e non dipende dalla finestra.
   Nessun import/export: pubblica in window.Cronache.AI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, UI } = C;
const { clampInt, clampStr, escapeHtml, normText } = Core;

const MEMORY_WINDOW = 25 /* messaggi oltre i quali si comprime */,
  MEMORY_KEEP = 15 /* messaggi recenti che restano integri dopo la compressione */,
  PLACES_MAX = 40,
  CHOICES_MAX = 60;

const LTM_PROMPT = `Sei l'archivista della memoria a lungo termine di una campagna di Dungeons & Dragons 5e. Ricevi la MEMORIA A LUNGO TERMINE attuale in JSON e un BLOCCO DI MESSAGGI VECCHI che stanno per uscire dalla conversazione del Narratore. Rispondi SOLO con un oggetto JSON valido, senza testo prima o dopo e senza blocchi di codice, con esattamente queste chiavi:
{"luoghi":[{"nome":"","nota":""}],"scelte":[{"chi":"","scelta":"","conseguenza":""}],"npcs":[{"name":"","role":"","attitude":"sconosciuto","note":""}],"quests":[{"title":"","status":"attiva","note":""}]}
Regole:
- luoghi: i luoghi visitati o attraversati nel blocco (stanza, edificio, zona o città), con una nota breve su cosa vi è successo o cosa contiene.
- scelte: le decisioni significative prese dai personaggi giocanti nel blocco (chi, cosa hanno scelto) e la conseguenza nota; ignora le azioni banali.
- npcs: i PNG incontrati o nominati che contano (mai i personaggi giocanti), con ruolo, attitude verso il gruppo ("amichevole", "neutrale", "ostile" o "sconosciuto") e una nota.
- quests: le missioni emerse o aggiornate, con status "attiva", "completata" o "fallita".
- Riporta solo voci nuove o aggiornate dal blocco; frasi brevi in italiano; non inventare nulla che non sia nel blocco.`;

/* ================= modello ================= */
const newMemory = () => ({ luoghi: [], scelte: [], blocchi: 0, msgs: 0 });
function cleanMemory(raw) {
  const memory = newMemory();
  if (!raw || typeof raw !== 'object') return memory;
  const list = (value, max) => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object').slice(-max) : []);
  memory.luoghi = list(raw.luoghi, PLACES_MAX)
    .map(place => ({ n: clampStr(place.n, 100).trim(), d: clampStr(place.d, 240).trim() }))
    .filter(place => place.n);
  memory.scelte = list(raw.scelte, CHOICES_MAX)
    .map(choice => ({ t: clampStr(choice.t, 300).trim(), c: clampStr(choice.c, 240).trim() }))
    .filter(choice => choice.t);
  memory.blocchi = clampInt(raw.blocchi, 0, 0, 1e6);
  memory.msgs = clampInt(raw.msgs, 0, 0, 1e7);
  return memory;
}
const memoryOf = session => {
  if (!session.ltm || !Array.isArray(session.ltm.luoghi)) session.ltm = newMemory();
  return session.ltm;
};

/* ================= fusione ================= */
const keyOf = value => normText(value);
function addPlace(memory, name, note) {
  name = clampStr(name, 100).trim();
  if (!name) return;
  note = clampStr(note, 240).trim();
  const found = memory.luoghi.find(place => keyOf(place.n) === keyOf(name));
  if (found) {
    if (note) found.d = note;
    /* il luogo rivisitato torna in fondo (più recente) */
    memory.luoghi = [...memory.luoghi.filter(place => place !== found), found];
  } else memory.luoghi.push({ n: name, d: note });
  if (memory.luoghi.length > PLACES_MAX) memory.luoghi = memory.luoghi.slice(-PLACES_MAX);
}
function addChoice(memory, text, consequence) {
  text = clampStr(text, 300).trim();
  if (!text) return;
  if (memory.scelte.some(choice => keyOf(choice.t) === keyOf(text))) return;
  memory.scelte.push({ t: text, c: clampStr(consequence, 240).trim() });
  if (memory.scelte.length > CHOICES_MAX) memory.scelte = memory.scelte.slice(-CHOICES_MAX);
}
function mergeList(oldList, newList, keyName, cap) {
  const result = oldList.slice();
  newList.forEach(item => {
    const key = keyOf(item[keyName]);
    if (!key) return;
    const i = result.findIndex(old => keyOf(old[keyName]) === key);
    if (i >= 0) {
      const merged = { ...result[i] };
      Object.keys(item).forEach(field => {
        if (item[field] && !(field === 'attitude' && item[field] === 'sconosciuto')) merged[field] = item[field];
      });
      result[i] = merged;
    } else result.push(item);
  });
  return result.slice(-cap);
}
function parseMemory(text) {
  text = String(text || '').replace(/```(?:json)?/gi, '');
  const i = text.indexOf('{'),
    j = text.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  let data;
  try {
    data = JSON.parse(text.slice(i, j + 1));
  } catch (err) {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  if (!['luoghi', 'scelte', 'npcs', 'quests', 'place'].some(key => key in data)) return null;
  const arr = value => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : []);
  const world = Core.cleanWorld({ quests: arr(data.quests), npcs: arr(data.npcs) });
  return {
    luoghi: arr(data.luoghi)
      .map(place => ({ n: clampStr(place.nome ?? place.name ?? place.n, 100), d: clampStr(place.nota ?? place.note ?? place.d, 240) }))
      .concat(typeof data.place === 'string' && data.place.trim() ? [{ n: clampStr(data.place, 100), d: '' }] : []),
    scelte: arr(data.scelte).map(choice => ({
      t: [clampStr(choice.chi, 60).trim(), clampStr(choice.scelta ?? choice.t ?? choice.testo, 240).trim()].filter(Boolean).join(': '),
      c: clampStr(choice.conseguenza ?? choice.c, 240)
    })),
    npcs: world.npcs,
    quests: world.quests
  };
}
/* riassunto senza IA: ogni azione dichiarata da un giocatore è una scelta, il luogo attuale è un luogo visitato */
function deterministicSummary(session, entries) {
  const pcNames = session.pl.map(character => character.nome).filter(Boolean);
  const choices = entries
    .filter(entry => entry.r === 'pg' && !entry.qs && !entry.aside)
    .map(entry => {
      const text = entry.t.replace(/\s+/g, ' ').trim().slice(0, 220);
      return { t: (entry.n || pcNames[0] || 'Il gruppo') + ': ' + text, c: '' };
    });
  return {
    luoghi: session.world.place ? [{ n: session.world.place, d: '' }] : [],
    scelte: choices.slice(-12),
    npcs: [],
    quests: []
  };
}
function applySummary(session, summary, count) {
  const memory = memoryOf(session);
  summary.luoghi.forEach(place => addPlace(memory, place.n, place.d));
  summary.scelte.forEach(choice => addChoice(memory, choice.t, choice.c));
  const pcNames = session.pl.map(character => normText(character.nome)).filter(Boolean);
  const npcs = summary.npcs.filter(npc => {
    const name = normText(npc.name);
    return name && !pcNames.some(pc => name === pc || name.startsWith(pc + ' '));
  });
  session.world.npcs = mergeList(session.world.npcs, npcs, 'name', 60);
  session.world.quests = mergeList(session.world.quests, summary.quests.filter(quest => quest.title), 'title', 40);
  memory.blocchi++;
  memory.msgs += count;
}

/* ================= compressione ================= */
let ltmBusy = false,
  ltmMsg = '';
const activeCount = session => Math.max(0, session.log.length - session.sum);
const needsCompression = session => !!session && session.started && activeCount(session) > MEMORY_WINDOW;
function excerptFor(entries) {
  return entries
    .filter(entry => !entry.aside)
    .map(
      entry =>
        ({ dm: 'Narratore', pg: entry.n || 'Giocatore', sys: 'Risultato' })[entry.r] +
        ': ' +
        entry.t
          .replace(/\[[^\]\n]*\]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 600)
    )
    .filter(line => !/:\s*$/.test(line))
    .join('\n')
    .slice(-14000);
}
/* comprime i messaggi più vecchi della finestra; force = comprime anche sotto il limite (pulsante del Quaderno) */
async function compressMemory(force) {
  const session = Core.game;
  if (ltmBusy || !session.started) return false;
  if (!needsCompression(session) && !(force && activeCount(session) > MEMORY_KEEP)) return false;
  const cutIdx = session.log.length - MEMORY_KEEP,
    from = session.sum;
  if (cutIdx <= from) return false;
  const lastRef = session.log[cutIdx - 1],
    entries = session.log.slice(from, cutIdx);
  ltmBusy = true;
  setMemoryMsg('compressione della memoria…');
  let summary = null;
  if (UI.hasProvider() && entries.some(entry => !entry.aside)) {
    try {
      const memory = memoryOf(session);
      const text = await AI.askAI(
        LTM_PROMPT,
        [
          {
            role: 'user',
            content:
              'MEMORIA A LUNGO TERMINE:\n' +
              JSON.stringify({
                luoghi: memory.luoghi.map(place => place.n),
                scelte: memory.scelte.slice(-10).map(choice => choice.t),
                npcs: session.world.npcs.map(npc => npc.name),
                quests: session.world.quests.map(quest => quest.title)
              }) +
              '\n\nBLOCCO DI MESSAGGI VECCHI:\n' +
              (excerptFor(entries) || '(nessuno)')
          }
        ],
        { background: true, temperature: 0.2, json: true }
      );
      summary = parseMemory(text);
    } catch (err) {
      summary = null;
    }
  }
  ltmBusy = false;
  if (Core.game !== session) {
    setMemoryMsg('');
    return false;
  }
  /* il registro può essere cambiato durante l'attesa (nuovi messaggi, "Rigenera"): si ritrova il punto di taglio */
  const end = session.log.indexOf(lastRef) + 1;
  if (end <= session.sum) {
    setMemoryMsg('');
    return false;
  }
  const used = summary || deterministicSummary(session, session.log.slice(session.sum, end));
  applySummary(session, used, end - session.sum);
  session.sum = end;
  setMemoryMsg(
    (summary ? 'memoria a lungo termine aggiornata' : 'memoria a lungo termine aggiornata (riassunto automatico)') +
      ' alle ' +
      new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  );
  Core.save();
  UI.renderNotebookSafe();
  return true;
}
function setMemoryMsg(text) {
  ltmMsg = text;
  const elem = document.querySelector('#qltm');
  if (elem) elem.textContent = memoryStatus();
}
const memoryStatus = () => {
  const memory = memoryOf(Core.game);
  return (
    `Finestra attiva: ${activeCount(Core.game)}/${MEMORY_WINDOW} messaggi · compressi ${memory.msgs} messaggi in ${memory.blocchi} ${memory.blocchi === 1 ? 'blocco' : 'blocchi'}` +
    (ltmMsg ? ' · ' + ltmMsg : '')
  );
};

/* ================= iniezione nel system prompt ================= */
function memorySummary() {
  const session = Core.game,
    memory = memoryOf(session);
  if (!memory.luoghi.length && !memory.scelte.length) return '';
  const lines = [
    `MEMORIA A LUNGO TERMINE (riassunto strutturato dei ${memory.msgs} messaggi più vecchi, che non vedi più nella conversazione; PNG e missioni sono già negli elenchi qui sotto):`
  ];
  if (memory.luoghi.length)
    lines.push('LUOGHI VISITATI:\n' + memory.luoghi.map(place => `- ${place.n}${place.d ? ' — ' + place.d : ''}`).join('\n'));
  if (memory.scelte.length)
    lines.push(
      'SCELTE FATTE:\n' + memory.scelte.slice(-25).map(choice => `- ${choice.t}${choice.c ? ' → ' + choice.c : ''}`).join('\n')
    );
  return lines.join('\n');
}

/* ================= Quaderno ================= */
function memoryNotebookHtml() {
  const memory = memoryOf(Core.game);
  return `<h3>Memoria a lungo termine</h3>
 <small id="qltm">${escapeHtml(memoryStatus())}</small>
 <small>Oltre ${MEMORY_WINDOW} messaggi i più vecchi vengono riassunti qui e nei PNG e nelle missioni: il Narratore riceve il riassunto al posto dei messaggi antichi.</small>
 <h4 class="ltmh">Luoghi visitati</h4>${memory.luoghi.map((place, i) => `<div class="qi"><div class="row"><input data-ltm="luoghi.${i}.n" maxlength="100" value="${escapeHtml(place.n)}" aria-label="Luogo"><button class="cd" data-ltmdel="luoghi.${i}" aria-label="Elimina il luogo">×</button></div><input data-ltm="luoghi.${i}.d" maxlength="240" value="${escapeHtml(place.d)}" placeholder="Nota"></div>`).join('') || '<small>Nessun luogo registrato.</small>'}
 <h4 class="ltmh">Scelte fatte</h4>${memory.scelte.map((choice, i) => `<div class="qi"><div class="row"><input data-ltm="scelte.${i}.t" maxlength="300" value="${escapeHtml(choice.t)}" aria-label="Scelta"><button class="cd" data-ltmdel="scelte.${i}" aria-label="Elimina la scelta">×</button></div><input data-ltm="scelte.${i}.c" maxlength="240" value="${escapeHtml(choice.c)}" placeholder="Conseguenza"></div>`).join('') || '<small>Nessuna scelta registrata.</small>'}
 <div class="row"><button class="lnk" data-ltmadd="luoghi">+ Luogo</button><button class="lnk" data-ltmadd="scelte">+ Scelta</button><button class="lnk" data-ltmnow>Comprimi ora</button></div>`;
}
document.addEventListener('input', event => {
  const target = event.target;
  if (!target.dataset || !target.dataset.ltm || !Core.game.started) return;
  const [list, i, field] = target.dataset.ltm.split('.'),
    memory = memoryOf(Core.game),
    item = memory[list] && memory[list][+i];
  if (!item || !['n', 'd', 't', 'c'].includes(field)) return;
  item[field] = target.value.slice(0, +target.getAttribute('maxlength') || 240);
  Core.saveSoon();
});
document.addEventListener('click', event => {
  const elem = event.target.closest && event.target.closest('[data-ltmdel],[data-ltmadd],[data-ltmnow]');
  if (!elem || !Core.game.started) return;
  const memory = memoryOf(Core.game);
  if (elem.dataset.ltmdel) {
    const [list, i] = elem.dataset.ltmdel.split('.');
    if (memory[list]) memory[list].splice(+i, 1);
  } else if (elem.dataset.ltmadd) {
    const list = elem.dataset.ltmadd;
    if (list === 'luoghi' && memory.luoghi.length < PLACES_MAX) memory.luoghi.push({ n: 'Nuovo luogo', d: '' });
    if (list === 'scelte' && memory.scelte.length < CHOICES_MAX) memory.scelte.push({ t: 'Nuova scelta', c: '' });
  } else {
    if (!UI.busy) compressMemory(true);
    return;
  }
  Core.saveSoon();
  UI.renderNotebook();
});

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  MEMORY_WINDOW,
  MEMORY_KEEP,
  LTM_PROMPT,
  newMemory,
  cleanMemory,
  parseMemory,
  deterministicSummary,
  applySummary,
  needsCompression,
  compressMemory,
  memoryStatus,
  memorySummary,
  memoryNotebookHtml
});
Object.defineProperty(AI, 'ltmBusy', {
  get: () => ltmBusy,
  set: value => {
    ltmBusy = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
