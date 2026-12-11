/* =====================================================================================
   CRONACHE — js/ai/intents.js
   Regista Narrativo, livello 2: quando c'è un provider configurato, la narrazione del Master
   viene letta anche dall'IA, che restituisce un JSON di eventi per le frasi implicite ("il
   pavimento cede sotto di voi…"). Nulla di ciò che risponde è dato per buono: ogni evento è
   ricontrollato (personaggi, abilità, limiti) prima di arrivare a narrative-director.js.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Engine, UI } = C;
const { clampStr, normText } = Core;

const instructions = () => `ESTRATTORE DI INTENTI per una partita di Dungeons & Dragons 5ª edizione in italiano.
Leggi la narrazione del Master e rispondi SOLO con un oggetto JSON: {"eventi":[...]}.
Includi solo ciò che accade ADESSO ai personaggi. Ignora ricordi, racconti, dicerie, ipotesi, domande e minacce future.
Eventi possibili:
{"tipo":"prova","abilita":"percezione","ts":false,"chi":["tutti"],"cd":12}  (ts true = tiro salvezza su una caratteristica)
{"tipo":"combattimento","nemici":[{"nome":"Goblin","numero":2}]}  (solo se qualcuno sta attaccando i personaggi)
{"tipo":"danni","chi":["Nome"],"valore":6}   {"tipo":"cura","chi":["Nome"],"valore":6}
{"tipo":"condizione","chi":["Nome"],"nome":"prono"}
Se non succede nulla di questo: {"eventi":[]}.
Personaggi: ${Core.game.pl.map((_, i) => Core.pgName(i)).join(', ')}.`;

function people(list) {
  const out = new Set();
  for (const name of Array.isArray(list) ? list.slice(0, 8) : []) {
    if (Engine.ALL_WORDS.includes(normText(String(name)))) Core.game.pl.forEach((_, i) => out.add(i));
    else {
      const i = Engine.findPgIndex(String(name));
      if (i >= 0) out.add(i);
    }
  }
  return [...out];
}
const whole = (value, min, max) => (Number.isInteger(value) && value >= min && value <= max ? value : null);
const READERS = {
  prova(raw) {
    const words = String(raw.abilita || ''),
      save = raw.ts === true,
      skill = save ? null : Engine.matchSkill(words),
      ab = skill ? C.Data.SKILL_BY_ID[skill][2] : Engine.matchAbility(words),
      who = people(raw.chi);
    return (skill || ab) && who.length
      ? { type: 'check', kind: save ? 'ts' : 'prova', who, skill, ab, cd: whole(raw.cd, 5, 30) ?? 12, adv: 0 }
      : null;
  },
  combattimento(raw) {
    const foes = (Array.isArray(raw.nemici) ? raw.nemici : [])
      .slice(0, 4)
      .map(foe => ({ name: clampStr(foe?.nome, 40).replace(/[^A-Za-zÀ-ÿ' ]/g, '').trim(), n: whole(foe?.numero, 1, 6) ?? 1 }))
      .filter(foe => foe.name && Engine.findPgIndex(foe.name) < 0)
      .map(foe => {
        const found = Engine.findCreature(foe.name);
        return { ...foe, name: found?.exact ? found.creature.nome : foe.name, key: found ? found.creature.nome : '' };
      });
    return foes.length ? { type: 'combat', foes } : null;
  },
  danni: raw => hitPoints(raw, -1),
  cura: raw => hitPoints(raw, 1),
  condizione(raw) {
    const condition = Engine.matchCondition(String(raw.nome || '')),
      who = people(raw.chi);
    return condition && who.length ? { type: 'condition', who, condition, remove: false } : null;
  }
};
function hitPoints(raw, sign) {
  const value = whole(raw.valore, 1, 100),
    who = people(raw.chi);
  return value && who.length ? { type: 'hp', who, sign, delta: sign * value, formula: null } : null;
}
function readEvents(text) {
  const start = text.indexOf('{'),
    end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return [];
  }
  return (Array.isArray(data?.eventi) ? data.eventi : [])
    .slice(0, 6)
    .map(raw => (raw && Object.hasOwn(READERS, raw.tipo) ? READERS[raw.tipo](raw) : null))
    .filter(Boolean);
}
/* sempre risolta: senza provider, con un racconto al passato o con un errore di rete non propone nulla */
async function extractIntents(text) {
  if (!UI.hasProvider() || !Engine.narrationIsLive(text)) return [];
  try {
    const answer = await AI.askAI(instructions(), [{ role: 'user', content: clampStr(text, 2000) }], {
      background: true,
      temperature: 0,
      json: true
    });
    return readEvents(String(answer));
  } catch (err) {
    return [];
  }
}

Object.assign(AI, { extractIntents });
})(window.Cronache);
