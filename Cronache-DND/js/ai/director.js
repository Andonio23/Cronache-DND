/* =====================================================================================
   CRONACHE — js/ai/director.js
   Regia narrativa profonda (Fase 7)
   - Pensiero silenzioso: il Narratore IA scrive prima un piano tra <regia> e </regia>
     (Data.DIRECTOR_PLAN_RULES). Il filtro sta in js/ai/client.js (AI.splitDirection): il piano non arriva
     mai alla cronaca, al registro, alla voce né ai dispositivi; qui lo si legge (AI.applyDirection) per
     aggiornare Orologi di Tensione, atto, indizi seminati e profili dei PNG.
   - Scheda segreta della campagna game.secretPlot { antagonist, goal, currentAct, clues, sown, twist }:
     si riempie dal primo piano dell'IA quando è vuota (nessuna chiamata in più) oppure con «Genera / Rigenera
     Trama Segreta» (AI.generateSecretPlot, una chiamata su richiesta del Master).
   - Orologi di Tensione game.clocks [{ name, current, max }]: li apre e li fa avanzare l'IA, il Master li
     vede e li cambia nel Menu ≡ (js/ui/director-panel.js).
   - Mestiere del Narratore (Data.CRAFT_RULES): Fail Forward, divieto di cliché e di metagioco.
   Ciò che risponde l'IA non è fidato: nomi, numeri e atteggiamenti si ricontrollano e si limitano; nel dubbio
   non si fa nulla. Tutto resta sul dispositivo del Master: niente di questo entra in js/net/sync.js.
   Nessun import/export: pubblica in window.Cronache.AI.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Events } = C;
const { clampInt, normText } = Core;

const DD = Data.DEEP_DIRECTION;

/* ================= stato (sempre ripulito) ================= */
const plotOf = session => {
  if (!session.secretPlot || !Array.isArray(session.secretPlot.clues)) session.secretPlot = Core.cleanSecretPlot(session.secretPlot);
  return session.secretPlot;
};
const clocksOf = session => {
  if (!Array.isArray(session.clocks)) session.clocks = [];
  return session.clocks;
};
const plainName = text =>
  String(text || '')
    .replace(/[«»"“”*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const findClock = (session, name) => clocksOf(session).find(clock => normText(clock.name) === normText(name));

/* ================= Orologi di Tensione ================= */
function addClock(name, max, current, session = Core.game) {
  if (!session || session.remote) return null;
  name = plainName(name).slice(0, 60);
  if (!name || findClock(session, name) || clocksOf(session).length >= DD.CLOCKS_MAX) return null;
  max = clampInt(max, 4, DD.CLOCK_MIN, DD.CLOCK_MAX);
  const clock = { name, current: clampInt(current, 0, 0, max), max };
  session.clocks.push(clock);
  return clock;
}
function stepClock(index, delta, session = Core.game) {
  const clock = session && !session.remote && clocksOf(session)[index];
  if (!clock) return null;
  clock.current = clampInt(clock.current + delta, 0, 0, clock.max);
  return clock;
}
function removeClock(index, session = Core.game) {
  if (!session || session.remote || !clocksOf(session)[index]) return false;
  session.clocks.splice(index, 1);
  return true;
}

/* ================= lettura del piano <regia> =================
   righe riconosciute (maiuscole o minuscole, con o senza trattino iniziale):
   OROLOGIO: nome +1 | nome -1 | nome 2/4      ATTO: 2      INDIZIO: testo
   TRAMA: antagonista | obiettivo | colpo di scena      ANTAGONISTA: …  OBIETTIVO: …  COLPO DI SCENA: …  INDIZI: a; b; c
   PNG: Nome | voce: … | vuole: … | atteggiamento: amico/neutrale/diffidente/ostile
   le altre righe (FAIL FORWARD, TAG, note libere) restano piano e basta */
const attitudeOf = value => {
  const low = normText(value);
  if (!low) return '';
  if (/ostil|nemic|aggress|minacc/.test(low)) return 'ostile';
  if (/diffiden|sospett|caut|guardin|sfiduc|riluttan/.test(low)) return 'diffidente';
  if (/amic|allea|favorev|cordial|leale|devot/.test(low)) return 'amico';
  if (/neutr|indiffer|distacc/.test(low)) return 'neutrale';
  return '';
};
function parsePlan(plan) {
  const out = { clocks: [], act: 0, clues: [], plot: {}, npcs: [] };
  for (let line of String(plan || '').split(/\r?\n/)) {
    line = line.replace(/^\s*(?:[-*•·]+|\d+[.)])\s*/, '').replace(/\*\*/g, '').trim();
    const match = /^([A-Za-zÀ-ÿ ]{2,20}?)\s*:\s*(.+)$/.exec(line);
    if (!match) continue;
    const key = normText(match[1]).replace(/\s+/g, ' '),
      value = match[2].trim();
    if (/^(orologio|orologi|clock|tensione)$/.test(key)) {
      const body = value.replace(/\s*\([^)]*\)\s*$/, '').trim();
      let parsed = /^(.+?)\s*[:\-–—]?\s*(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(body);
      if (parsed) out.clocks.push({ name: plainName(parsed[1]), set: +parsed[2], max: +parsed[3] });
      else if ((parsed = /^(.+?)\s*[:\-–—]?\s*([+-]\s*\d{1,2})$/.exec(body)))
        out.clocks.push({ name: plainName(parsed[1]), delta: +parsed[2].replace(/\s+/g, '') });
    } else if (key === 'atto') {
      const act = /\b([123])\b/.exec(value);
      if (act) out.act = +act[1];
    } else if (key === 'indizio') out.clues.push(value);
    else if (key === 'trama') {
      const parts = value.split('|').map(part => part.trim());
      if (parts.length >= 2) out.plot = { antagonist: parts[0], goal: parts[1], twist: parts[2] || '' };
    } else if (key === 'antagonista') out.plot.antagonist = value;
    else if (key === 'obiettivo') out.plot.goal = value;
    else if (key === 'colpo di scena') out.plot.twist = value;
    else if (key === 'indizi') out.plot.clues = value.split(/\s*[;|]\s*/).filter(Boolean);
    else if (key === 'png') {
      const parts = value.split(/\s*[|;]\s*/),
        npc = { n: plainName(parts.shift()).replace(/\s*\(.*$/, '') };
      for (const part of parts) {
        const field = /^([A-Za-zÀ-ÿ ]{2,16}?)\s*[:=]\s*(.+)$/.exec(part);
        if (!field) continue;
        const label = normText(field[1]);
        if (/^(voce|tono|stile|parla)/.test(label)) npc.v = field[2].trim();
        else if (/^(vuole|desider|obiettivo|scopo)/.test(label)) npc.d = field[2].trim();
        else if (/^(atteggiamento|attitudine|verso)/.test(label)) npc.a = attitudeOf(field[2]);
      }
      out.npcs.push(npc);
    }
  }
  return out;
}
/* un nome di PNG plausibile: iniziale maiuscola, poche parole, mai il nome di un personaggio giocante */
function npcNameOk(name, session) {
  if (!/^[A-ZÀ-Ý][\p{L}'’ -]{1,59}$/u.test(name) || name.split(/\s+/).length > 4) return false;
  const key = normText(name);
  return !session.pl.some(character => {
    const pc = normText(character.nome);
    return pc && (pc === key || pc.split(' ')[0] === key.split(' ')[0]);
  });
}
/* applica il piano alla partita del Master; restituisce un riepilogo di ciò che è cambiato */
function applyDirection(plan, session = Core.game) {
  const done = { clocks: [], act: 0, sown: 0, plot: false, npcs: [] };
  plan = String(plan || '').slice(0, 4000);
  if (!session || session.remote || !plan.trim()) return done;
  session.regiaPlan = plan.trim().slice(0, DD.PLAN_MAX);
  const parsed = parsePlan(plan),
    plot = plotOf(session);
  /* orologi: avanzano solo quelli già aperti; si apre un orologio solo con «nome n/max» */
  for (const item of parsed.clocks) {
    if (!item.name || item.name.length > 60) continue;
    const clock = findClock(session, item.name);
    if (item.max) {
      if (clock) {
        clock.max = clampInt(item.max, clock.max, DD.CLOCK_MIN, DD.CLOCK_MAX);
        clock.current = clampInt(item.set, clock.current, 0, clock.max);
        done.clocks.push(clock.name);
      } else if (addClock(item.name, item.max, item.set, session)) done.clocks.push(plainName(item.name).slice(0, 60));
    } else if (clock && item.delta) {
      clock.current = clampInt(clock.current + Math.max(-3, Math.min(3, item.delta)), clock.current, 0, clock.max);
      done.clocks.push(clock.name);
    }
  }
  if (parsed.act && parsed.act !== plot.currentAct) {
    plot.currentAct = parsed.act;
    done.act = parsed.act;
  }
  /* scheda segreta vuota: la riempie il primo piano dell'IA (le voci già scritte dal Master non si toccano) */
  const draft = parsed.plot;
  for (const [field, max] of [
    ['antagonist', 160],
    ['goal', 400],
    ['twist', 400]
  ])
    if (draft[field] && !plot[field]) {
      plot[field] = plainName(draft[field]).slice(0, max);
      done.plot = true;
    }
  if (draft.clues && draft.clues.length && !plot.clues.length) {
    plot.clues = draft.clues.map(clue => String(clue).slice(0, 200).trim()).filter(Boolean).slice(0, DD.CLUES_MAX);
    done.plot = true;
  }
  /* indizi seminati: si segna quello della scheda che somiglia di più a ciò che dice il piano */
  for (const clue of parsed.clues) {
    const words = new Set(normText(clue).split(/[^a-z0-9]+/).filter(word => word.length > 3));
    let best = -1,
      score = 1;
    plot.clues.forEach((text, i) => {
      const common = normText(text)
        .split(/[^a-z0-9]+/)
        .filter(word => word.length > 3 && words.has(word)).length;
      if (common > score) {
        best = i;
        score = common;
      }
    });
    if (best >= 0 && !plot.sown.includes(best)) {
      plot.sown.push(best);
      done.sown++;
    }
  }
  /* profili dei PNG nella memoria episodica: voce, desiderio, atteggiamento */
  const memory = session.storyMemory;
  for (const npc of parsed.npcs) {
    if (!npcNameOk(npc.n, session) || !(npc.v || npc.d || npc.a)) continue;
    const profile = { n: npc.n.slice(0, 60), r: '' };
    if (npc.v) profile.v = String(npc.v).slice(0, 120);
    if (npc.d) profile.d = String(npc.d).slice(0, 160);
    if (npc.a) profile.a = npc.a;
    AI.upsertNpcProfile(profile, session);
    if (memory && memory.npcs.some(item => item.n === profile.n)) done.npcs.push(profile.n);
  }
  Events.emit('direction');
  return done;
}

/* ================= blocchi del prompt ================= */
/* parte fissa: cambia solo quando cambia la scheda segreta, quindi sta nel system prompt statico */
function secretPlotBlock(session = Core.game) {
  const plot = plotOf(session);
  if (!Core.secretPlotReady(plot)) return '';
  const lines = ['SCHEDA SEGRETA DELLA CAMPAGNA (solo per te: non rivelarla, falla emergere un indizio alla volta):'];
  if (plot.antagonist) lines.push('- Antagonista: ' + plot.antagonist);
  if (plot.goal) lines.push('- Obiettivo: ' + plot.goal);
  lines.push(`- Atto attuale: ${plot.currentAct} di 3`);
  if (plot.clues.length)
    lines.push('- Indizi da disseminare:\n' + plot.clues.map((clue, i) => `  ${i + 1}. ${clue}${plot.sown.includes(i) ? ' (già seminato)' : ''}`).join('\n'));
  if (plot.twist) lines.push('- Colpo di scena latente (preparalo, non svelarlo prima del tempo): ' + plot.twist);
  return lines.join('\n');
}
/* regole fisse della regia profonda: pensiero da regista e mestiere del Narratore */
const directionRules = () => Data.DIRECTOR_PLAN_RULES + '\n\n' + Data.CRAFT_RULES;
/* PNG in scena: citati negli ultimi messaggi del registro */
function scenePeople(session = Core.game) {
  const memory = session.storyMemory;
  if (!memory || !Array.isArray(memory.npcs) || !memory.npcs.length) return [];
  const recent = normText(
    session.log
      .filter(entry => !entry.aside)
      .slice(-DD.SCENE_ENTRIES)
      .map(entry => entry.t)
      .join(' ')
  );
  return memory.npcs.filter(npc => {
    const name = normText(npc.n);
    return name && new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(recent);
  });
}
/* parte variabile: orologi, atto, profili dei PNG in scena e (se manca) la richiesta di riempire la scheda segreta */
function directionStateBlock(session = Core.game) {
  const lines = [],
    plot = plotOf(session),
    clocks = clocksOf(session);
  if (clocks.length)
    lines.push(
      'OROLOGI DI TENSIONE (segreti, non nominarli: falli sentire nella scena; per farne avanzare uno scrivi nella regia OROLOGIO: nome +1):\n' +
        clocks
          .map(clock => `- ${clock.name}: ${clock.current}/${clock.max}${clock.current >= clock.max ? ' — PIENO: la sua conseguenza scatta ora, in questa scena' : clock.max - clock.current === 1 ? ' — a un passo dalla conseguenza' : ''}`)
          .join('\n')
    );
  else lines.push('OROLOGI DI TENSIONE: nessuno aperto. Aprine uno nella regia (OROLOGIO: nome 0/4) quando nasce una minaccia a tempo.');
  const people = scenePeople(session).filter(npc => npc.v || npc.d || npc.a);
  if (people.length)
    lines.push(
      'PNG IN SCENA (profili di voce: rispettali):\n' +
        people
          .slice(-6)
          .map(npc => `- ${npc.n}${npc.r ? ' (' + npc.r + ')' : ''}: ${[npc.v && 'voce ' + npc.v, npc.d && 'vuole ' + npc.d, npc.a && 'atteggiamento ' + npc.a].filter(Boolean).join('; ')}`)
          .join('\n')
    );
  /* con un copione (Fase 8) la trama è già scritta: niente richiesta di inventarne una */
  if (AI.scriptActive(session)) lines.push(`ATTO ATTUALE: ${plot.currentAct} di 3. La trama è quella del COPIONE: non scrivere righe TRAMA: o INDIZI: nella regia.`);
  else if (!Core.secretPlotReady(plot))
    lines.push(
      'SCHEDA SEGRETA VUOTA: in questa risposta aggiungi nella regia le righe TRAMA: antagonista | obiettivo | colpo di scena e INDIZI: indizio 1; indizio 2; indizio 3' +
        (session.secret ? ', coerenti con la TRAMA SEGRETA già scritta.' : '.')
    );
  else lines.push(`ATTO ATTUALE: ${plot.currentAct} di 3.`);
  return lines.join('\n');
}

/* ================= «Genera / Rigenera Trama Segreta» ================= */
const firstJson = text => {
  const match = /\{[\s\S]*\}/.exec(String(text || ''));
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch (err) {
    return null;
  }
};
async function generateSecretPlot(opts = {}) {
  const session = Core.game;
  if (!session || !session.started || session.remote) throw new Error('Apri una campagna sul dispositivo del Master.');
  const context = [
    session.cfg.cat || session.cfg.tipo ? `CAMPAGNA: categoria ${session.cfg.cat || 'libera'}, formato ${session.cfg.tipo || 'libero'}.` : '',
    'PERSONAGGI:\n' + session.pl.map(AI.pgSummary).join('\n\n'),
    session.secret ? 'TRAMA GIÀ ABBOZZATA:\n' + session.secret.slice(0, 2500) : '',
    AI.storyMemoryBlock(session),
    session.notes ? 'CRONACA:\n' + session.notes.slice(-2500) : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const text = await AI.askAI(Data.SECRET_PLOT_PROMPT, [{ role: 'user', content: context + '\n\nScrivi ora la scheda segreta in JSON.' }], {
    json: true,
    temperature: 0.9,
    signal: opts.signal
  });
  if (Core.game !== session) return null;
  const raw = firstJson(text),
    plot = Core.cleanSecretPlot(raw);
  if (!raw || !Core.secretPlotReady(plot)) throw new Error("L'IA non ha restituito una trama leggibile: riprova.");
  session.secretPlot = plot;
  Core.save();
  Events.emit('direction');
  return plot;
}

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  addClock,
  stepClock,
  removeClock,
  attitudeOf,
  parsePlan,
  applyDirection,
  secretPlotBlock,
  directionRules,
  scenePeople,
  directionStateBlock,
  generateSecretPlot
});
})(window.Cronache);
