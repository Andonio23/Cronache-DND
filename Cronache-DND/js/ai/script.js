/* =====================================================================================
   CRONACHE — js/ai/script.js
   Narratore Fedele al Copione (Fase 8)
   - Stato: game.scriptCampaign { module, currentSceneIndex, completedScenes, ended, strictScript }
     (Core.cleanScriptCampaign). Il modulo è una Campagna Pronta (Data.CAMPAIGNS) o un copione incollato dal
     Master (AI.parseScriptText). Tutto resta sul dispositivo del Master: js/net/sync.js non lo spedisce e la
     partita ricevuta dai dispositivi non ha nemmeno la chiave.
   - Prompt: con un copione attivo il system prompt statico riceve AI.scriptPromptBlock() (Data.SCRIPT_RULES,
     sinossi, riassunto delle scene concluse e tutti i dettagli della SOLA scena corrente); le scene future non
     partono mai verso il modello.
   - Avanzamento: il Narratore scrive [AVANZA_SCENA] nel blocco <regia> (o, per sbaglio, nel testo: il filtro
     AI.splitDirection lo sposta comunque nel piano); js/ui/render-chat.js aggiunge l'introduzione della scena
     successiva alla stessa risposta e chiama AI.advanceScene. Il Master naviga a mano dal riquadro «Copione
     Attivo» (js/ui/script-panel.js). Senza chiave API l'avvio e ogni cambio scena pubblicano il readAloud.
   - Scontro preconfigurato della scena: AI.startSceneEncounter (mappa dell'ambiente + Regista Narrativo).
   - Fase 9: un libro / PDF caricato (js/engine/pdf-importer.js) è un modulo con module.book e un capitolo per scena
     (scene.text, pageStart, pageEnd). Al modello parte SOLO il testo del capitolo attivo, mai il resto del libro.
     Regia della campagna (game.cfg.fedelta, Data.FIDELITY_MODES): «libro» = 0 IA, nessuna chiamata ai provider
     (AI.bookOnly, controllato anche da AI.askAI); «ferrea» = Regola Ferrea, Data.IRON_RULES nel prompt e
     temperatura Data.IRON_TEMPERATURE (predefinita con un copione); «adattiva» = regia creativa standard.
     AI.publishExcerpt pubblica in cronaca un brano scelto dal Master (anche senza IA).
   Nessun import/export: pubblica in window.Cronache.AI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, Media, UI } = C;
const { clone, normText } = Core;

const LIM = Data.SCRIPT_LIMITS;
const ADVANCE_RE = /\[\s*AVANZA[ _-]?SCENA\s*\]/i;

/* ================= stato ================= */
const scriptOf = (session = Core.game) =>
  session && !session.remote && session.scriptCampaign && session.scriptCampaign.module ? session.scriptCampaign : null;
const scriptActive = session => !!scriptOf(session);
function currentScene(session) {
  const script = scriptOf(session);
  return script ? script.module.scenes[script.currentSceneIndex] || null : null;
}
/* indice della scena che segue quella corrente: nextSceneId se c'è, altrimenti la successiva in ordine; -1 alla fine */
function nextSceneIndex(session) {
  const script = scriptOf(session);
  if (!script) return -1;
  const scenes = script.module.scenes,
    scene = scenes[script.currentSceneIndex];
  if (scene && scene.nextSceneId) {
    const i = scenes.findIndex(other => other.id === scene.nextSceneId);
    if (i >= 0 && i !== script.currentSceneIndex) return i;
  }
  return script.currentSceneIndex + 1 < scenes.length ? script.currentSceneIndex + 1 : -1;
}
const nextScene = session => {
  const i = nextSceneIndex(session);
  return i >= 0 ? scriptOf(session).module.scenes[i] : null;
};
/* ================= regia della campagna (Fase 9) ================= */
const FIDELITY_IDS = Data.FIDELITY_MODES.map(mode => mode[0]);
/* modalità in vigore: «libro» vale sempre; con un copione il predefinito è la Regola Ferrea, senza è la Regia Adattiva */
function fidelity(session = Core.game) {
  const value = session && session.cfg ? session.cfg.fedelta : '';
  if (value === 'libro') return 'libro';
  if (scriptActive(session)) return value === 'adattiva' ? 'adattiva' : 'ferrea';
  return 'adattiva';
}
/* 0 IA — Solo Libro: nessuna chiamata ai provider, nemmeno con una chiave salvata (AI.askAI la rifiuta) */
const bookOnly = (session = Core.game) => !!session && !!session.started && !session.remote && fidelity(session) === 'libro';
const fidelityTemperature = (session = Core.game) => (fidelity(session) === 'ferrea' ? Data.IRON_TEMPERATURE : undefined);
function setFidelity(value, session = Core.game) {
  if (!session || session.remote || !FIDELITY_IDS.includes(value)) return false;
  if (value === 'ferrea' && !scriptActive(session)) return false;
  session.cfg.fedelta = value;
  Core.save();
  Events.emit('script', { fidelity: value });
  return true;
}

/* nuovo stato del copione per un modulo (già pronto o importato): parte sempre dalla prima scena */
const newScriptCampaign = module => Core.cleanScriptCampaign({ module: clone(module), currentSceneIndex: 0, completedScenes: [], strictScript: true });
const progressOf = script => ({ currentSceneIndex: script.currentSceneIndex, completedScenes: script.completedScenes.slice(), ended: script.ended });

/* ================= introduzione della scena (pubblica) ================= */
/* niente emoji in testa: la prima lettera del messaggio diventa il capolettera della cronaca */
const sceneIntroText = scene => (scene ? `**${scene.title}**\n\n${scene.readAloud || ''}`.trim() : '');
/* l'ultimo messaggio del Narratore contiene l'introduzione della scena? (azioni rapide della scena) */
const containsIntro = (text, scene) => !!scene && !!scene.readAloud && String(text || '').includes(scene.readAloud.slice(0, 120));
/* pubblica in cronaca l'introduzione della scena corrente: vale anche senza chiave API (nessuna chiamata) */
function narrateSceneIntro(session = Core.game) {
  const scene = currentScene(session);
  if (!scene || session !== Core.game || UI.busy || Engine.rolling) return false;
  const text = sceneIntroText(scene);
  UI.addEntry({ r: 'dm', t: text });
  if (session.master) session.master.wait = false;
  Core.save();
  Media.VoceBardo.speakAuto(text);
  UI.renderRequests();
  UI.renderQuickActions();
  Events.emit('script', { intro: scene.id });
  return true;
}

/* pubblica in cronaca un brano del capitolo / della scena corrente scelto dal Master (testo del libro, nessuna IA) */
function publishExcerpt(text, session = Core.game) {
  const scene = currentScene(session),
    clean = String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, LIM.EXCERPT_MAX);
  if (!scene || !clean || session !== Core.game || UI.busy || Engine.rolling) return false;
  UI.addEntry({ r: 'dm', t: clean });
  if (session.master) session.master.wait = false;
  Core.save();
  Media.VoceBardo.speakAuto(clean);
  UI.renderRequests();
  UI.renderQuickActions();
  Events.emit('script', { excerpt: scene.id });
  return true;
}

/* ================= navigazione ================= */
/* porta il copione alla scena index; con publish ne narra subito l'introduzione */
function gotoScene(index, opts = {}, session = Core.game) {
  const script = scriptOf(session);
  if (!script || !Number.isInteger(index) || index < 0 || index >= script.module.scenes.length) return false;
  const from = script.module.scenes[script.currentSceneIndex];
  if (opts.complete && from && !script.completedScenes.includes(from.id)) script.completedScenes.push(from.id);
  script.currentSceneIndex = index;
  script.ended = false;
  /* tornando indietro, la scena ritrovata non è più conclusa */
  const here = script.module.scenes[index];
  script.completedScenes = script.completedScenes.filter(id => id !== here.id);
  Core.save();
  Events.emit('script', { scene: here.id });
  if (opts.publish) narrateSceneIntro(session);
  return true;
}
/* scena successiva: la corrente diventa conclusa; all'ultima il copione si chiude */
function advanceScene(opts = {}, session = Core.game) {
  const script = scriptOf(session);
  if (!script) return null;
  const i = nextSceneIndex(session);
  if (i < 0) {
    const last = script.module.scenes[script.currentSceneIndex];
    if (last && !script.completedScenes.includes(last.id)) script.completedScenes.push(last.id);
    if (!script.ended) {
      script.ended = true;
      UI.logSystem(`📜 Copione concluso: «${script.module.title}». Potete continuare a giocare liberamente.`);
    }
    Core.save();
    Events.emit('script', { ended: true });
    return { ended: true };
  }
  gotoScene(i, { complete: true, publish: !!opts.publish }, session);
  return { scene: script.module.scenes[i] };
}
function previousScene(opts = {}, session = Core.game) {
  const script = scriptOf(session);
  if (!script || script.currentSceneIndex <= 0) return false;
  return gotoScene(script.currentSceneIndex - 1, opts, session);
}
/* l'IA ha chiesto di avanzare? (riga [AVANZA_SCENA] nel piano <regia>) */
const wantsAdvance = plan => ADVANCE_RE.test(String(plan || ''));

/* ================= prompt: Modalità Copione Fedele ================= */
function npcLine(npc) {
  return `- ${npc.name}: ${[npc.voice && 'voce ' + npc.voice, npc.attitude && 'atteggiamento ' + npc.attitude, npc.knows && 'sa: ' + npc.knows].filter(Boolean).join('; ') || 'nessuna scheda'}`;
}
function encounterLine(encounter) {
  if (!encounter) return 'nessuno scontro previsto in questa scena.';
  return `${encounter.foes.map(foe => (foe.n > 1 ? foe.n + ' × ' : '') + foe.name + (foe.key && foe.key !== foe.name ? ' (' + foe.key + ')' : '')).join(', ')}${encounter.mapName ? ' — luogo: ' + encounter.mapName : ''}.`;
}
/* parte statica (cambia solo con la scena): regole ferree, sinossi, scene concluse e la sola scena corrente */
/* libro / PDF: solo il capitolo attivo (titolo, pagine e testo, al massimo AI_CHAPTER_MAX caratteri) */
function bookPromptBlock(script, scene, rules) {
  const total = script.module.scenes.length,
    pages = scene.pageStart ? ` (pag. ${scene.pageStart}${scene.pageEnd > scene.pageStart ? '–' + scene.pageEnd : ''})` : '',
    text = scene.text || scene.readAloud || '',
    cut = text.length > LIM.AI_CHAPTER_MAX;
  return [
    rules,
    `LIBRO: «${script.module.title}». Conosci soltanto il capitolo attivo qui sotto: gli altri capitoli non ti vengono forniti e non devi immaginarli.`,
    `TESTO ATTIVO — CAPITOLO ${script.currentSceneIndex + 1} di ${total}: ${scene.title}${pages}`,
    text.slice(0, LIM.AI_CHAPTER_MAX) + (cut ? '\n[… il capitolo prosegue oltre questo punto: non inventare il seguito]' : ''),
    script.ended
      ? 'LIBRO CONCLUSO: chiudi le conseguenze rimaste senza aprire nuove trame e senza scrivere [AVANZA_SCENA].'
      : 'Quando ciò che il capitolo attivo propone è concluso, scrivi [AVANZA_SCENA] nella regia: il programma passerà al capitolo successivo.'
  ].join('\n\n');
}
function scriptPromptBlock(session = Core.game) {
  const script = scriptOf(session),
    scene = currentScene(session);
  if (!script || !scene) return '';
  /* Regola Ferrea: le regole del copione più il divieto assoluto di inventare */
  const rules = fidelity(session) === 'ferrea' ? Data.SCRIPT_RULES + '\n\n' + Data.IRON_RULES : Data.SCRIPT_RULES;
  if (script.module.book) return bookPromptBlock(script, scene, rules);
  const scenes = script.module.scenes,
    done = scenes.filter(item => script.completedScenes.includes(item.id)),
    next = nextScene(session);
  const lines = [
    rules,
    `COPIONE: «${script.module.title}»${script.module.subtitle ? ' — ' + script.module.subtitle : ''}${script.module.levelRange ? ' (livelli ' + script.module.levelRange + ')' : ''}.`,
    'SINOSSI GENERALE:\n' + (script.module.synopsis || 'non indicata.'),
    'SCENE GIÀ GIOCATE (riassunto):\n' +
      (done.length ? done.map(item => `- ${item.title}: concluso quando ${item.advanceCondition ? item.advanceCondition.charAt(0).toLowerCase() + item.advanceCondition.slice(1) : 'i personaggi sono andati avanti.'}`).join('\n') : '- nessuna: la storia comincia ora.'),
    `SCENA CORRENTE (${script.currentSceneIndex + 1} di ${scenes.length}) — id ${scene.id}: ${scene.title}`,
    "TESTO D'INGRESSO (già letto ai giocatori, non ripeterlo parola per parola):\n" + (scene.readAloud || '—'),
    'NOTE SEGRETE DEL MASTER (solo per te):\n' + (scene.dmNotes || 'nessuna.'),
    'PNG DELLA SCENA (interpretali secondo la scheda):\n' + (scene.npcs.length ? scene.npcs.map(npcLine).join('\n') : '- nessun PNG con un nome in questa scena.'),
    'SCONTRO PREVISTO: ' + encounterLine(scene.encounter),
    'CONDIZIONE PER AVANZARE: ' + (scene.advanceCondition || 'i personaggi completano ciò che la scena propone e decidono di proseguire.'),
    script.ended
      ? 'COPIONE CONCLUSO: tutte le scene sono state giocate. Chiudi le conseguenze rimaste con un epilogo coerente, senza aprire nuove trame e senza scrivere [AVANZA_SCENA].'
      : next
        ? `SCENA SUCCESSIVA (nextSceneId): ${next.id}. Non conosci il suo contenuto: non anticiparla.`
        : 'SCENA SUCCESSIVA (nextSceneId): nessuna, questa è la scena finale. Quando la condizione è soddisfatta scrivi [AVANZA_SCENA] nella regia e narra la conclusione.'
  ];
  return lines.join('\n\n');
}

/* ================= copione personale incollato dal Master ================= */
/* titolo di scena: «# …», «Scena 2: …», «Capitolo terzo», «Atto II — …», «3. …»; una frase che comincia per
   «Parte del villaggio…» non lo è (dopo il numero serve la fine della riga o un separatore) */
const HEADING_RE =
  /^\s*(?:#{1,4}\s*\S.{0,118}|(?:scena|capitolo|atto|parte|episodio)\s+(?:\d{1,2}|[ivxlc]{1,5}|prim[oa]|second[oa]|terz[oa]|quart[oa]|quint[oa]|sest[oa]|settim[oa]|ottav[oa]|non[oa]|decim[oa]|finale|iniziale|unic[oa])\s*(?:[:.)\-–—]\s*.{0,110})?|\d{1,2}\s*[.)]\s+\S.{0,110})$/i;
const LABELS = [
  [/^(?:segret[oi]|note?(?:\s+(?:del\s+)?master)?|dm|master|dietro le quinte)\s*:\s*/i, 'dmNotes'],
  [/^(?:png|personaggio|personaggi)\s*:\s*/i, 'npc'],
  [/^(?:avanza(?:mento)?|condizione|per avanzare|prossima scena)\s*:\s*/i, 'advance'],
  [/^(?:azioni(?:\s+rapide)?|suggeriment[oi])\s*:\s*/i, 'actions'],
  [/^(?:scontro|nemici|incontro)\s*:\s*/i, 'encounter']
];
const stripHeading = line =>
  line
    .replace(/^\s*#{1,4}\s*/, '')
    .replace(/^\s*\d{1,2}\s*[.)]\s+/, '')
    .replace(/\*\*/g, '')
    .trim();
function parseNpc(text) {
  const parts = text.split(/\s*[|;]\s*/),
    npc = { name: parts.shift().replace(/\s*[—–-]\s.*$/, '').trim(), voice: '', attitude: '', knows: '' };
  for (const part of parts) {
    const field = /^([A-Za-zÀ-ÿ ]{2,16}?)\s*[:=]\s*(.+)$/.exec(part);
    if (!field) continue;
    const label = normText(field[1]);
    if (/^(voce|tono|parla)/.test(label)) npc.voice = field[2].trim();
    else if (/^(atteggiamento|attitudine|verso)/.test(label)) npc.attitude = AI.attitudeOf(field[2]);
    else if (/^(sa|conosce|segreto|vuole)/.test(label)) npc.knows = field[2].trim();
  }
  return npc;
}
/* «3 Goblin, 1 Bugbear @ grotta», «Goblin x3; Lupo» */
function parseEncounter(text) {
  const [list, place] = text.split(/\s*@\s*|\s+mappa\s*:\s*/i);
  const foes = list
    .split(/\s*[,;+]\s*|\s+e\s+/)
    .map(item => {
      item = item.trim();
      let match = /^(\d{1,2})\s*[x×]?\s*(.+)$/i.exec(item),
        n = 1,
        name = item;
      if (match) [, n, name] = match;
      else if ((match = /^(.+?)\s*[x×]\s*(\d{1,2})$/i.exec(item))) [, name, n] = match;
      name = name.replace(/[^A-Za-zÀ-ÿ' ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!name) return null;
      const found = Engine.findCreature(name);
      return { name: found ? found.creature.nome : name.charAt(0).toUpperCase() + name.slice(1), key: found ? found.creature.nome : '', n: +n || 1 };
    })
    .filter(Boolean);
  return foes.length ? { map: place || 'dungeon', mapName: place ? place.trim() : '', foes } : null;
}
function chunkScenes(lines) {
  const chunks = [];
  let lead = [],
    current = null;
  for (const line of lines) {
    if (HEADING_RE.test(line) && stripHeading(line)) {
      current = { title: stripHeading(line), body: [] };
      chunks.push(current);
    } else if (current) current.body.push(line);
    else lead.push(line);
  }
  if (chunks.length) return { lead: lead.join('\n').trim(), chunks };
  /* nessun titolo: una scena per paragrafo (righe vuote), accorpando se sono troppi */
  const paragraphs = lines
    .join('\n')
    .split(/\n\s*\n/)
    .map(text => text.trim())
    .filter(Boolean);
  const size = Math.ceil(paragraphs.length / LIM.SCENES_MAX) || 1,
    groups = [];
  for (let i = 0; i < paragraphs.length; i += size) groups.push(paragraphs.slice(i, i + size).join('\n\n'));
  return { lead: '', chunks: groups.map((text, i) => ({ title: '', body: text.split('\n'), index: i })) };
}
function parseScriptText(title, text) {
  text = String(text || '')
    .replace(/\r\n?/g, '\n')
    .slice(0, LIM.CUSTOM_TEXT_MAX);
  if (text.trim().length < LIM.CUSTOM_TEXT_MIN) return null;
  const { lead, chunks } = chunkScenes(text.split('\n'));
  const scenes = chunks.slice(0, LIM.SCENES_MAX).map((chunk, i) => {
    const scene = { id: 'c' + (i + 1), title: '', readAloud: '', dmNotes: '', npcs: [], advanceCondition: '', nextSceneId: '', encounter: null, quickActions: [] },
      read = [],
      notes = [];
    let field = 'read';
    for (const raw of chunk.body) {
      const line = raw.trim();
      if (!line) {
        if (field === 'read') read.push('');
        continue;
      }
      const label = LABELS.find(([re]) => re.test(line));
      if (!label) {
        (field === 'dmNotes' ? notes : read).push(line);
        continue;
      }
      const value = line.replace(label[0], '').trim();
      field = 'read';
      if (label[1] === 'dmNotes') {
        notes.push(value);
        field = 'dmNotes';
      } else if (label[1] === 'npc') scene.npcs.push(parseNpc(value));
      else if (label[1] === 'advance') scene.advanceCondition = value;
      else if (label[1] === 'actions') scene.quickActions = value.split(/\s*[;|]\s*/).filter(Boolean);
      else if (label[1] === 'encounter') scene.encounter = parseEncounter(value);
    }
    scene.readAloud = read.join('\n').trim();
    scene.dmNotes = notes.join('\n').trim();
    const firstLine = scene.readAloud.split(/[.!?\n]/)[0].trim();
    scene.title = chunk.title || `Scena ${i + 1}: ${firstLine.split(/\s+/).slice(0, 6).join(' ') || 'senza titolo'}`;
    if (!scene.readAloud) scene.readAloud = chunk.title || firstLine;
    return scene;
  });
  scenes.forEach((scene, i) => (scene.nextSceneId = scenes[i + 1] ? scenes[i + 1].id : ''));
  const firstText = scenes[0] ? scenes[0].readAloud : '';
  return Core.cleanScriptModule({
    id: 'personale',
    custom: true,
    title: String(title || '').trim() || 'Il mio Copione',
    subtitle: 'Copione personale',
    tone: 'Personale',
    category: 'Copione personale',
    synopsis: lead || firstText.slice(0, 400),
    scenes
  });
}

/* ================= scontro preconfigurato della scena ================= */
function startSceneEncounter(session = Core.game) {
  const scene = currentScene(session);
  if (!scene || !scene.encounter || session !== Core.game || UI.busy || Engine.rolling) return false;
  const combat = session.combat;
  if (combat.active && (combat.initiativePending || combat.order.some(fighter => !fighter.isPg))) return false;
  const encounter = scene.encounter;
  /* la mappa dell'ambiente della scena: se ce n'è già una con lo stesso nome si riusa */
  if (!session.map || (encounter.mapName && session.map.nome !== encounter.mapName))
    Engine.mapCreate({ tema: encounter.map, w: 12, h: 10, nome: encounter.mapName || scene.title.slice(0, 40) });
  const done = Engine.applyNarration([{ type: 'combat', who: [], foes: encounter.foes.map(foe => ({ name: foe.name, n: foe.n, key: foe.key })) }]);
  if (done) {
    Core.save();
    UI.renderMap();
    Events.emit('script', { encounter: scene.id });
  }
  return done;
}

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  scriptActive,
  currentScene,
  nextScene,
  nextSceneIndex,
  newScriptCampaign,
  scriptProgress: (session = Core.game) => (scriptOf(session) ? progressOf(scriptOf(session)) : null),
  sceneIntroText,
  containsIntro,
  narrateSceneIntro,
  gotoScene,
  advanceScene,
  previousScene,
  wantsAdvance,
  scriptPromptBlock,
  parseScriptText,
  startSceneEncounter,
  publishExcerpt,
  fidelity,
  bookOnly,
  fidelityTemperature,
  setFidelity
});
})(window.Cronache);
