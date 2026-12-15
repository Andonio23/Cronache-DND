/* =====================================================================================
   CRONACHE — js/ai/story-memory.js
   Regia IA evoluta (Fase 6)
   - Memoria episodica: game.storyMemory { summary, npcs, locations, activeQuests } aggiornata a
     ogni messaggio del Narratore con un'estrazione locale leggera (frasi riconoscibili, nel dubbio
     niente) e, quando c'è un provider, con i dati strutturati dell'archivista (js/ai/assistants.js:
     luogo, PNG, missioni, cronaca). Entra nel contesto del Narratore in forma compatta.
   - Stile registico: tono e lunghezza scelti nel Menu ≡ (game.cfg.tono / game.cfg.lung), regole
     contro le ripetizioni e aperture recenti da non riusare.
   - Narratore offline: senza chiavi API risponde con descrizioni coerenti con il tono, la classe
     del personaggio, l'esito dell'ultimo tiro e la memoria della storia (nessun tag, nessun tiro).
   - Profili dei PNG (Fase 7): voce (v), desiderio (d) e atteggiamento (a: amico, neutrale, diffidente, ostile)
     dal piano <regia> del Narratore (js/ai/director.js) e dall'archivista; entrano nel prompt quando il PNG è in scena.
   La memoria è privata del Master: non entra in js/net/sync.js.
   Nessun import/export: pubblica in window.Cronache.AI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, UI } = C;
const { normText } = Core;

const SM = Data.STORY_MEMORY;
const TONE_IDS = Data.NARRATIVE_TONES.map(tone => tone[0]),
  LENGTH_IDS = Data.NARRATIVE_LENGTHS.map(length => length[0]);

/* ================= tono e lunghezza della campagna ================= */
const narrativeStyle = (session = Core.game) => {
  const cfg = (session && session.cfg) || {};
  return {
    tono: TONE_IDS.includes(cfg.tono) ? cfg.tono : TONE_IDS[0],
    lung: LENGTH_IDS.includes(cfg.lung) ? cfg.lung : 'bilanciata'
  };
};
function setNarrativeStyle(key, value) {
  const session = Core.game;
  if (!session || session.remote) return false;
  if (key === 'tono' && TONE_IDS.includes(value)) session.cfg.tono = value;
  else if (key === 'lung' && LENGTH_IDS.includes(value)) session.cfg.lung = value;
  else return false;
  Core.save();
  return true;
}
/* blocco fisso del system prompt: cambia solo quando il giocatore sceglie un altro tono o un'altra lunghezza */
function styleRules() {
  const style = narrativeStyle(),
    tone = Data.NARRATIVE_TONES.find(item => item[0] === style.tono),
    length = Data.NARRATIVE_LENGTHS.find(item => item[0] === style.lung);
  return [
    'REGIA E STILE (prevalgono sulle indicazioni generali di tono e lunghezza):',
    `- Tono «${tone[1]}»: ${tone[2]}`,
    `- Lunghezza «${length[1]}»: ${length[2]}`,
    '- Non far mai agire, parlare, pensare o decidere i personaggi giocanti al posto dei giocatori: descrivi il mondo, i PNG e le conseguenze di ciò che hanno dichiarato, poi fermati.',
    '- Evita le aperture ripetitive: non iniziare due risposte di fila con le stesse parole né con formule logore («Improvvisamente», «Mentre», «All\'improvviso», «Il silenzio…»).',
    '- Privilegia dettagli sensoriali concreti (un odore, un suono, una superficie al tatto, la temperatura, la luce) al posto degli aggettivi generici.',
    '- Tieni conto dello stato reale dei personaggi nello STATO ATTUALE (PF, condizioni, arma in pugno, slot e incantesimi): un eroe ferito o avvelenato lo si vede nella scena.',
    '- Chiudi con tensione narrativa o con un gancio interattivo concreto (un pericolo che incombe, un PNG che aspetta una risposta, una scelta aperta), senza elencare opzioni se non richiesto.'
  ].join('\n');
}
/* aperture delle ultime risposte del Narratore, da non ripetere */
function recentOpenings(session = Core.game, count = 3) {
  const result = [];
  for (let i = session.log.length - 1; i >= 0 && result.length < count; i--) {
    const entry = session.log[i];
    if (entry.r !== 'dm' || entry.aside) continue;
    const words = cleanText(entry.t).split(/\s+/).filter(Boolean).slice(0, 5).join(' ');
    if (words) result.push(words);
  }
  return result;
}

/* ================= memoria episodica ================= */
const memoryOf = session => {
  if (!session.storyMemory || !Array.isArray(session.storyMemory.npcs)) session.storyMemory = Core.cleanStoryMemory(session.storyMemory);
  return session.storyMemory;
};
const TAG_RE = /\[[A-Z_ÀÈÉÌÒÙ]{2,}[^\]]*\]/g;
const cleanText = text =>
  String(text || '')
    .replace(TAG_RE, ' ')
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const NAME = "[A-ZÀÈÉÌÒÙ][a-zàèéìòù'’]{2,}(?:\\s+(?:[A-ZÀÈÉÌÒÙ][a-zàèéìòù'’]{2,}))?";
const ROLES =
  'oste|ostessa|locandiere|locandiera|fabbro|mercante|guardia|capitano|capitana|sacerdote|sacerdotessa|chierico|mago|maga|strega|stregone|bardo|sindaco|borgomastro|cavaliere|contadino|contadina|pescatore|cacciatore|cacciatrice|erborista|alchimista|ladro|ladra|mendicante|bambina|bambino|ragazzo|ragazza|monaco|monaca|priore|badessa|barone|baronessa|conte|contessa|principe|principessa|druido|druida|sentinella|eremita|guaritore|guaritrice|carovaniere|traghettatore|bibliotecario|bibliotecaria|archivista|studioso|studiosa|nobile|scriba|mercenario|mercenaria|veggente|anziano|anziana|vedova|tessitrice|minatore|nano|nana|elfo|elfa|gnomo|gnoma';
/* «Il»/«il»: solo l'iniziale può essere maiuscola (il nome proprio invece deve esserlo) */
const anyCase = words =>
  words
    .split('|')
    .map(word => `[${word[0].toUpperCase()}${word[0]}]${word.slice(1)}`)
    .join('|');
const NPC_ROLE_RE = new RegExp(`\\b(?:(?:${anyCase('il|la|lo|un|una|del|della|dello|dal|dalla|al|alla|col|con il|con la')})\\s+|(?:${anyCase('l|dell|all|dall|un')})['’])(?:vecchio\\s+|vecchia\\s+|giovane\\s+|anziano\\s+|anziana\\s+)?(${ROLES})\\s+(${NAME})`, 'g');
const NPC_NAME_RE = new RegExp(`\\b(?:${anyCase('si chiama|di nome|chiamato|chiamata|mi chiamo|il mio nome è')})\\s+(${NAME})`, 'g');
const PLACE_KINDS =
  'villaggio|città|borgo|paese|cittadella|porto|fortezza|forte|castello|torre|tempio|santuario|abbazia|monastero|cripta|catacombe|miniera|foresta|bosco|palude|valle|passo|lago|fiume|rovine|locanda|taverna|osteria|biblioteca|mercato|cimitero|grotta|caverna|isola|baia|regno|contea';
const PLACE_RE = new RegExp(`\\b(${anyCase(PLACE_KINDS)})\\s+(?:(?:di|del|della|dello|dei|degli|delle|d'|d’)\\s*)?(${NAME})`, 'g');
const QUEST_RE =
  /\b(?:ti|vi) (?:chiede|chiedono|prega|pregano|supplica|supplicano|incarica|incaricano|implora|implorano|domanda) di ([^.!?;«»"“”]{6,110})/gi;
const QUEST2_RE = /\b(?:la tua|la vostra) missione (?:è|sarà) (?:di |quella di )?([^.!?;«»"“”]{6,110})/gi;
/* parole che iniziano una frase con la maiuscola ma non sono nomi propri */
const NOT_NAMES = new Set(
  'Il Lo La Gli Le Un Una Uno Dei Del Della Nel Nella Sul Sulla Con Per Tra Fra Che Chi Non Ma Poi Ora Qui Lì Là Questo Questa Quello Quella Quando Mentre Dove Come Tu Voi Lui Lei Loro Ogni Nessuno Sei Sono Era Ecco Dio Dei Signore Signora'.split(
    ' '
  )
);
const capFirst = text => text.charAt(0).toUpperCase() + text.slice(1);
const trimName = name => {
  const parts = name.split(/\s+/);
  while (parts.length && NOT_NAMES.has(parts[parts.length - 1])) parts.pop();
  return parts.join(' ');
};

/* estrazione locale: solo frasi riconoscibili («il fabbro Doran», «villaggio di Rovescolle», «ti chiede di…») */
function extractStory(text, session = Core.game) {
  const plain = cleanText(text),
    found = { npcs: [], locations: [], quests: [] };
  if (!plain) return found;
  const pcs = session.pl.map(character => normText(character.nome)).filter(Boolean);
  const isPc = name => {
    const key = normText(name);
    return pcs.some(pc => pc === key || pc.startsWith(key + ' ') || key.startsWith(pc + ' ') || pc.split(' ')[0] === key);
  };
  const addNpc = (name, role) => {
    name = trimName(name);
    if (!name || NOT_NAMES.has(name.split(' ')[0]) || isPc(name)) return;
    if (!found.npcs.some(npc => normText(npc.n) === normText(name))) found.npcs.push({ n: name, r: role || '' });
  };
  for (const match of plain.matchAll(NPC_ROLE_RE)) addNpc(match[2], match[1].toLowerCase());
  for (const match of plain.matchAll(NPC_NAME_RE)) addNpc(match[1], '');
  for (const match of plain.matchAll(PLACE_RE)) {
    const name = trimName(match[2]);
    if (!name || NOT_NAMES.has(name) || isPc(name)) continue;
    if (!found.locations.some(place => normText(place.n) === normText(name))) found.locations.push({ n: name, k: match[1].toLowerCase() });
  }
  for (const re of [QUEST_RE, QUEST2_RE])
    for (const match of plain.matchAll(re)) {
      const quest = capFirst(match[1].trim().replace(/[,:]\s*$/, ''));
      if (quest.split(/\s+/).length >= 2 && !found.quests.some(item => normText(item.q) === normText(quest))) found.quests.push({ q: quest });
    }
  return found;
}

/* fusione: l'elemento già noto torna in fondo (più recente); le liste restano corte */
function upsert(list, item, key, cap, turn) {
  const id = normText(item[key]);
  if (!id) return;
  const index = list.findIndex(old => normText(old[key]) === id);
  if (index >= 0) {
    const old = list.splice(index, 1)[0];
    Object.keys(item).forEach(field => {
      if (item[field]) old[field] = item[field];
    });
    old.t = turn;
    list.push(old);
  } else list.push({ ...item, t: turn });
  if (list.length > cap) list.splice(0, list.length - cap);
}
const firstSentence = text => {
  const plain = cleanText(text);
  const match = /^(.{20,220}?[.!?…])(\s|$)/.exec(plain);
  return (match ? match[1] : plain.slice(0, 160)).trim();
};
/* riassunto compatto: la coda della cronaca dell'archivista (se c'è) e gli ultimi sviluppi del registro */
function buildSummary(session, memory) {
  const parts = [];
  const notes = cleanText(session.notes || '').replace(/\[Estratto automatico\]/g, '');
  if (notes) {
    const tail = notes.slice(-SM.CHRONICLE_TAIL);
    parts.push(tail.length < notes.length ? '…' + tail.replace(/^[^.!?]*[.!?]\s*/, '') : tail);
  }
  const beats = [];
  for (let i = session.log.length - 1; i >= 0 && beats.length < SM.BEATS; i--) {
    const entry = session.log[i];
    if (entry.aside || entry.r === 'sys') continue;
    if (entry.r === 'dm') beats.unshift(firstSentence(entry.t));
    else if (entry.r === 'pg' && !entry.qs) beats.unshift((entry.n ? entry.n + ': ' : '') + cleanText(entry.t).slice(0, 90));
  }
  if (beats.length) parts.push('Ultimi sviluppi: ' + beats.join(' → '));
  return parts.join(' ').slice(-SM.SUMMARY_MAX);
}

/* aggiornamento a ogni messaggio del Narratore (estrazione locale) */
function updateStoryMemory(text, session = Core.game) {
  if (!session || session.remote) return null;
  const memory = memoryOf(session);
  memory.turn = Math.min(1e6, memory.turn + 1);
  const found = extractStory(text, session);
  found.npcs.forEach(npc => upsert(memory.npcs, npc, 'n', SM.NPCS_MAX, memory.turn));
  found.locations.forEach(place => upsert(memory.locations, place, 'n', SM.PLACES_MAX, memory.turn));
  found.quests.forEach(quest => upsert(memory.activeQuests, quest, 'q', SM.QUESTS_MAX, memory.turn));
  memory.summary = buildSummary(session, memory);
  return found;
}
/* aggiornamento strutturato dall'IA: luogo, PNG e missioni dell'archivista, poi il riassunto con la nuova cronaca */
function mergeStoryFromWorld(session = Core.game) {
  if (!session || session.remote) return;
  const memory = memoryOf(session),
    world = session.world || {};
  if (world.place) upsert(memory.locations, { n: String(world.place).slice(0, 80), k: '' }, 'n', SM.PLACES_MAX, memory.turn);
  (world.npcs || [])
    .filter(npc => npc && npc.name)
    .forEach(npc => {
      const item = { n: String(npc.name).slice(0, 60), r: String(npc.role || '').slice(0, 40) };
      if (WORLD_ATTITUDE[npc.attitude]) item.a = WORLD_ATTITUDE[npc.attitude];
      upsert(memory.npcs, item, 'n', SM.NPCS_MAX, memory.turn);
    });
  const quests = (world.quests || []).filter(quest => quest && quest.title);
  quests
    .filter(quest => quest.status === 'attiva')
    .forEach(quest => upsert(memory.activeQuests, { q: String(quest.title).slice(0, 120) }, 'q', SM.QUESTS_MAX, memory.turn));
  /* le missioni che l'archivista segna come concluse escono da quelle attive */
  const closed = quests.filter(quest => quest.status !== 'attiva').map(quest => normText(quest.title));
  memory.activeQuests = memory.activeQuests.filter(quest => !closed.includes(normText(quest.q)));
  memory.summary = buildSummary(session, memory);
}
/* profilo di un PNG (voce, desiderio, atteggiamento) dal piano di regia: stessa fusione dell'estrazione locale */
function upsertNpcProfile(profile, session = Core.game) {
  if (!session || session.remote || !profile || !profile.n) return;
  const memory = memoryOf(session);
  upsert(memory.npcs, profile, 'n', SM.NPCS_MAX, memory.turn);
}
/* atteggiamento dell'archivista (amichevole, neutrale, ostile, sconosciuto) → profilo del PNG */
const WORLD_ATTITUDE = { amichevole: 'amico', neutrale: 'neutrale', ostile: 'ostile' };
/* blocco compatto per lo STATO ATTUALE del Narratore */
function storyMemoryBlock(session = Core.game) {
  const memory = memoryOf(session),
    lines = [];
  if (memory.summary) lines.push('Riassunto: ' + memory.summary);
  if (memory.locations.length)
    lines.push('Luoghi: ' + memory.locations.slice(-8).map(place => place.n + (place.k ? ' (' + place.k + ')' : '')).join(' · '));
  if (memory.npcs.length) lines.push('PNG: ' + memory.npcs.slice(-12).map(npc => npc.n + (npc.r ? ' (' + npc.r + ')' : '')).join(' · '));
  if (memory.activeQuests.length) lines.push('Missioni attive: ' + memory.activeQuests.slice(-6).map(quest => quest.q).join(' · '));
  if (!lines.length) return '';
  const openings = recentOpenings(session);
  return (
    'MEMORIA EPISODICA (filo della storia: non contraddirla, non perdere PNG, luoghi e missioni):\n' +
    lines.join('\n').slice(0, SM.BLOCK_MAX) +
    (openings.length ? '\nAPERTURE RECENTI DA NON RIPETERE: ' + openings.map(text => '«' + text + '…»').join(', ') : '')
  );
}

/* ================= Narratore offline (senza chiavi API) ================= */
const OFFLINE = Data.OFFLINE_NARRATION;
const hashOf = text => {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619) >>> 0;
  return value;
};
const pick = (list, seed, avoid) => {
  let index = seed % list.length;
  if (avoid && list.length > 1 && list[index].slice(0, 24) === avoid.slice(0, 24)) index = (index + 1) % list.length;
  return list[index];
};
function actionIntent(text) {
  const low = normText(text);
  for (const [intent, re] of OFFLINE.INTENTS) if (re.test(low)) return intent;
  return 'generico';
}
/* esito dell'ultimo tiro dopo l'ultima risposta del Narratore (prima o dopo l'azione): 20/1 naturale, successo o fallimento */
function lastOutcome(session) {
  for (let i = session.log.length - 1; i >= 0; i--) {
    const entry = session.log[i];
    if (entry.r === 'dm') break;
    if (entry.r !== 'sys') continue;
    const nat = UI.naturalD20(entry.t);
    if (nat === 20) return 'nat20';
    if (nat === 1) return 'nat1';
    if (/\b(successo|riesce|colpisce|colpito|supera)\b/i.test(entry.t)) return 'ok';
    if (/\b(fallimento|fallisce|manca|mancato|non supera)\b/i.test(entry.t)) return 'ko';
  }
  return '';
}
function offlineNarration(action, session = Core.game) {
  const style = narrativeStyle(session),
    character = session.pl[session.cur] || session.pl[0] || {},
    memory = memoryOf(session),
    previous = recentOpenings(session, 1)[0] || '',
    seed = hashOf(String(action || '') + '|' + session.log.length + '|' + memory.turn);
  const intent = actionIntent(action || ''),
    outcome = lastOutcome(session),
    flavor = OFFLINE.CLASS_FLAVOR[character.classe] || OFFLINE.CLASS_FLAVOR._;
  const parts = [];
  parts.push(pick(OFFLINE.OPEN[style.tono], seed, previous));
  if (outcome === 'nat20' || outcome === 'nat1') parts.push(pick(OFFLINE.NAT[outcome], seed >>> 3));
  const reactions = OFFLINE.REACT[intent] || OFFLINE.REACT.generico;
  parts.push(pick(reactions[outcome === 'nat20' ? 'ok' : outcome === 'nat1' ? 'ko' : outcome || 'neutro'], seed >>> 5).replace('{fl}', flavor));
  if (character.pfmax && character.pf > 0 && character.pf <= character.pfmax / 3) parts.push(pick(OFFLINE.HURT, seed >>> 7));
  const quest = memory.activeQuests[memory.activeQuests.length - 1],
    place = memory.locations[memory.locations.length - 1];
  if (quest && seed % 3 === 0) parts.push(OFFLINE.QUEST.replace('{q}', quest.q.charAt(0).toLowerCase() + quest.q.slice(1)));
  else if (place && seed % 3 === 1) parts.push(OFFLINE.PLACE.replace('{p}', place.n));
  parts.push(pick(OFFLINE.CLOSE[style.tono], seed >>> 9));
  /* lunghezza: Rapida = un paragrafo, Bilanciata e Cinematografica vanno a capo prima del gancio finale */
  if (style.lung === 'rapida') return parts.join(' ');
  const close = parts.pop();
  if (style.lung === 'cinematografica') parts.push(pick(OFFLINE.DETAIL[style.tono], seed >>> 11));
  return parts.join(' ') + '\n\n' + close;
}

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  narrativeStyle,
  setNarrativeStyle,
  styleRules,
  recentOpenings,
  extractStory,
  updateStoryMemory,
  mergeStoryFromWorld,
  upsertNpcProfile,
  storyMemoryBlock,
  offlineNarration,
  actionIntent
});
})(window.Cronache);
