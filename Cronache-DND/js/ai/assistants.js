/* =====================================================================================
   CRONACHE — js/ai/assistants.js
   Archivista e creazione schede con IA
   Memoria incrementale della campagna (Archivista) e creazione/completamento dei personaggi
   con l'IA, con riempimento deterministico di ripiego.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, UI } = C;
const { ABILITIES, ABILITY_SYNONYMS, ALIGNMENTS, ARCHIVIST_PROMPT, ARMORS, BACKGROUNDS, CHARACTER_PROMPT, CLASSES, CLASS_SKILLS, DEFAULT_SPELLS, PRIMARY_ABILITIES, RACES, RACE_BONUSES, SKILLS, SKILL_BY_ID, SUBRACES } = Data;
const { $, $$, clampInt, clampStr, clone, escapeHtml, isNumeric, newId, normText } = Core;
const { averageHp } = Engine;

function parseArchivist(text) {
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
  if (!data || typeof data !== 'object' || typeof data.chronicle !== 'string') return null;
  return { world: Core.cleanWorld(data), chronicle: data.chronicle };
}
function mergeWorld(old, world) {
  const key = quest => normText(quest.name || quest.title),
    keep = (newList, oldList, cap) => {
      newList = newList.filter(key);
      const seen = new Set(newList.map(key));
      return [...newList, ...oldList.filter(item => key(item) && !seen.has(key(item)))].slice(0, cap);
    };
  return {
    place: world.place || old.place,
    time: world.time || old.time,
    quests: keep(world.quests, old.quests, 40),
    npcs: keep(world.npcs, old.npcs, 60),
    foes: world.foes.filter(foe => foe.name)
  };
}
function excerpt(list) {
  return list
    .filter(entry => !entry.aside)
    .map(item => {
      const text = item.t
        .replace(/\[[^\]\n]*\]/g, '')
        .replace(/\*+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!text) return '';
      return item.r === 'dm'
        ? '- ' + text.slice(0, 200)
        : item.r === 'pg'
          ? '- ' + (item.n ? item.n + ': ' : '') + text.slice(0, 140)
          : '- ' + text.slice(0, 110);
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 1800);
}
function trimLog(session) {
  if (session.log.length <= 400) return;
  const value = Math.min(session.sum, session.wsync, session.log.length - 400);
  if (value <= 0) return;
  session.log.splice(0, value);
  session.sum -= value;
  session.wsync -= value;
  if (isNumeric(session.combat.turnLog)) session.combat.turnLog = Math.max(0, session.combat.turnLog - value);
  if (session.snap) {
    session.snap.li -= value;
    if (session.snap.end != null) session.snap.end -= value;
    if (session.snap.mem) {
      session.snap.mem.sum = Math.max(0, session.snap.mem.sum - value);
      session.snap.mem.wsync = Math.max(0, session.snap.mem.wsync - value);
    }
  }
}
let archivistBusy = false,
  archivistMsg = '';
const clockTime = () => new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
function setArchivistMsg(text) {
  archivistMsg = text;
  const qstEl = $('#qst');
  if (qstEl) qstEl.textContent = memoryLine();
}
const memoryLine = () =>
  `In memoria attiva: ${Math.max(0, Core.game.log.length - Core.game.sum)} messaggi${archivistMsg ? ' · ' + archivistMsg : ''}`;
async function updateMemory(force) {
  const item = Core.game;
  if (archivistBusy || !item.started) return;
  const count = item.log.length,
    win = count - item.sum,
    fresh = count - item.wsync;
  if (!force && fresh < 10 && win <= 22) return;
  const evs = item.log.slice(item.wsync, count).filter(entry => !entry.aside);
  if (!evs.length && !force) return;
  archivistBusy = true;
  setArchivistMsg('archivista al lavoro…');
  const ref = item.log[count - 1],
    notes0 = item.notes,
    copy = clone(item.world);
  const part = evs
    .map(
      entry =>
        ({ dm: 'Narratore', pg: entry.n || 'Giocatore', sys: 'Risultato' })[entry.r] +
        ': ' +
        entry.t.replace(/\s+/g, ' ').slice(0, 700)
    )
    .join('\n')
    .slice(-16000);
  let res = null;
  try {
    const text = await AI.askAI(
      ARCHIVIST_PROMPT,
      [
        {
          role: 'user',
          content:
            'MEMORIA ATTUALE:\n' +
            JSON.stringify({ ...copy, chronicle: notes0 }) +
            '\n\nNUOVI EVENTI:\n' +
            (part || '(nessuno)')
        }
      ],
      { background: true, temperature: 0.2, json: true }
    );
    res = parseArchivist(text);
  } catch (err) {
    res = null;
  }
  archivistBusy = false;
  if (Core.game !== item) {
    setArchivistMsg('');
    return;
  }
  const index = ref ? item.log.indexOf(ref) : -1;
  if (ref && index < 0) {
    setArchivistMsg('');
    return;
  }
  const end = index + 1;
  if (res) {
    let text = res.chronicle.trim();
    if (notes0.length > 1500 && text.length < notes0.length * 0.4)
      text = notes0 + '\n' + excerpt(item.log.slice(item.wsync, end));
    item.world = mergeWorld(item.world, res.world);
    const pcNames = item.pl.map(character => normText(character.nome)).filter(Boolean);
    item.world.npcs = item.world.npcs.filter(npc => {
      const name = normText(npc.name);
      return !pcNames.some(pc => name === pc || name.startsWith(pc + ' '));
    });
    item.notes = Core.capNotes(text);
    /* memoria episodica: luogo, PNG e missioni dell'archivista e la nuova cronaca (js/ai/story-memory.js) */
    AI.mergeStoryFromWorld(item);
    item.wsync = Math.max(item.wsync, end);
    item.arcFail = 0;
    /* la finestra dei messaggi inviati al Narratore (item.sum) la gestisce la memoria a lungo termine (js/ai/memory.js) */
    setArchivistMsg('memoria aggiornata alle ' + clockTime());
  } else {
    item.arcFail++;
    if (item.arcFail >= 2 && item.log.length - item.sum > 14) {
      const cut = item.log.length - 14,
        from = Math.max(item.sum, item.wsync);
      if (cut > from) {
        const extract = excerpt(item.log.slice(from, cut));
        if (extract) item.notes = Core.capNotes((item.notes ? item.notes + '\n' : '') + '[Estratto automatico]\n' + extract);
      }
      item.wsync = Math.max(item.wsync, cut);
      item.arcFail = 0;
      setArchivistMsg('archivista non disponibile: applicata la compressione di emergenza');
    } else setArchivistMsg('archivista non disponibile: riprovo al prossimo turno');
  }
  trimLog(item);
  Core.save();
  UI.renderNotebookSafe();
}

/* ================= completezza della scheda e creazione con IA ================= */
const hasText = value => typeof value === 'string' && value.trim().length >= 2;
const MISSING_TAB = {
  nome: 'id',
  razza: 'id',
  classe: 'id',
  background: 'id',
  allineamento: 'id',
  aspetto: 'id',
  car: 'car',
  ts: 'car',
  ab: 'car',
  pf: 'cmb',
  att: 'att',
  inc: 'inc',
  equip: 'eq',
  privilegi: 'st',
  pers: 'st',
  ideali: 'st',
  legami: 'st',
  difetti: 'st',
  storia: 'st'
};
const canCastSpells = character => {
  const classInfo = CLASSES[character.classe]?.t;
  return !!classInfo && (classInfo === 'half' ? character.livello >= 2 : true);
};
const skillsNeeded = character => (CLASSES[character.classe]?.sk ?? 2) + 1;
const skillCount = character => SKILLS.filter(skill => character.ab[skill[0]] > 0).length;
const hpMissing = character => !!character.classe && character.pfmax === 10 && averageHp(character) !== 10;
/* voci obbligatorie perché il Narratore possa condurre la campagna; ogni voce mancante blocca l'avvio */
function missingFields(character) {
  const list = [],
    add = (key, label) => list.push({ k: key, l: label, tab: MISSING_TAB[key] });
  if (!hasText(character.nome)) add('nome', 'Nome del personaggio');
  if (!character.razza || (character.razza === 'Altra' && !hasText(character.razzaAlt))) add('razza', 'Razza');
  if (!character.classe || (character.classe === 'Altro' && !hasText(character.classeAlt))) add('classe', 'Classe');
  if (!character.background || (character.background === 'Altro' && !hasText(character.bgAlt)))
    add('background', 'Background');
  if (!character.allineamento) add('allineamento', 'Allineamento');
  if (!hasText(character.aspetto)) add('aspetto', "Descrizione dell'aspetto");
  if (ABILITIES.every(ability => character.car[ability] === 10)) add('car', 'Punteggi di caratteristica');
  if (CLASSES[character.classe] && !ABILITIES.some(ability => character.ts[ability]))
    add('ts', 'Competenze nei tiri salvezza');
  if (skillCount(character) < skillsNeeded(character))
    add('ab', `Abilità con competenza (${skillCount(character)} su almeno ${skillsNeeded(character)})`);
  if (hpMissing(character)) add('pf', 'Punti ferita massimi');
  if (!character.att.length && !(CLASSES[character.classe]?.t && hasText(character.trucchetti)))
    add('att', 'Armi o attacchi');
  if (!hasText(character.equip)) add('equip', 'Equipaggiamento');
  if (
    canCastSpells(character) &&
    (!character.slot.some(slot => slot.t > 0) ||
      !(hasText(character.trucchetti) || character.slot.some(slot => hasText(slot.l))))
  )
    add('inc', 'Incantesimi e slot');
  if (!hasText(character.privilegi)) add('privilegi', 'Privilegi e tratti');
  if (!hasText(character.pers)) add('pers', 'Tratti caratteriali');
  if (!hasText(character.ideali)) add('ideali', 'Ideali');
  if (!hasText(character.legami)) add('legami', 'Legami');
  if (!hasText(character.difetti)) add('difetti', 'Difetti');
  if (!hasText(character.storia)) add('storia', 'Storia del personaggio');
  return list;
}
const asiCount = character =>
  [
    4,
    8,
    12,
    16,
    19,
    ...(character.classe === 'Guerriero' ? [6, 14] : []),
    ...(character.classe === 'Ladro' ? [10] : [])
  ].filter(level => level <= character.livello).length;
function setScores(character, ordine) {
  const rank = [];
  (Array.isArray(ordine) ? ordine : []).forEach(item => {
    const normalized = normText(item),
      found = ABILITIES.find(
        ability => ability.toLowerCase() === normalized || ABILITY_SYNONYMS[ability].includes(normalized)
      );
    if (found && !rank.includes(found)) rank.push(found);
  });
  (PRIMARY_ABILITIES[character.classe] || ABILITIES).forEach(value => {
    if (!rank.includes(value)) rank.push(value);
  });
  const std = [15, 14, 13, 12, 10, 8],
    scores = {};
  rank.forEach((ability, i) => (scores[ability] = std[i]));
  const add = bonuses => {
    for (const ability in bonuses) scores[ability] += bonuses[ability];
  };
  if (RACE_BONUSES[character.razza]) add(RACE_BONUSES[character.razza]);
  if (character.razza === 'Mezzelfo')
    rank
      .filter(ability => ability !== 'CAR')
      .slice(0, 2)
      .forEach(ability => scores[ability]++);
  const sub = SUBRACES[character.razza];
  if (sub) {
    let found = sub.find(item => normText(character.lignaggio).includes(item[0]));
    if (!found) found = sub.find(item => rank.slice(0, 3).includes(Object.keys(item[2])[0])) || sub[0];
    character.lignaggio = found[1];
    add(found[2]);
  }
  for (let i = 0; i < asiCount(character); i++) {
    const found = rank.find(item => scores[item] <= 18);
    if (!found) break;
    scores[found] += 2;
  }
  ABILITIES.forEach(ability => (character.car[ability] = Math.min(20, scores[ability])));
  return rank;
}
const toList = value =>
  Array.isArray(value)
    ? value.map(item => String(item).trim()).filter(Boolean)
    : typeof value === 'string'
      ? value
          .split(/[,;\n]/)
          .map(item => item.trim())
          .filter(Boolean)
      : [];
const canWearArmor = (character, armorKey) => {
  const normalized = normText(CLASSES[character.classe]?.arm || '');
  return (
    armorKey !== 'nessuna' &&
    (normalized.includes('tutte') ||
      (['imbottita', 'cuoio', 'borchiato'].includes(armorKey) && normalized.includes('legger')) ||
      (['pelle', 'giaco', 'scaglie', 'piastre', 'mezza'].includes(armorKey) && normalized.includes('medie')))
  );
};
/* parte deterministica: dati che le regole stabiliscono da sole */
function deterministicFill(character) {
  if (CLASSES[character.classe] && !ABILITIES.some(ability => character.ts[ability])) UI.applyClass(character);
  if (hpMissing(character) && !ABILITIES.every(ability => character.car[ability] === 10)) {
    character.pfmax = averageHp(character);
    character.pf = character.pfmax;
  }
}
/* applica la risposta dell'IA validandola; riempie solo le voci mancanti e non sovrascrive mai ciò che c'è già */
function applyAI(character, data, need) {
  data = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const textOf = (key, maxLen) =>
    clampStr(
      Array.isArray(data[key])
        ? data[key].join(', ')
        : typeof data[key] === 'string'
          ? data[key]
          : typeof data[key] === 'number'
            ? String(data[key])
            : '',
      maxLen
    ).trim();
  const pickFrom = (spells, list) => list.find(item => normText(item) === normText(spells)) || '';
  if (need.has('nome') && textOf('nome', 60).length >= 2) character.nome = textOf('nome', 60);
  if (need.has('razza')) {
    const race = pickFrom(textOf('razza', 40), Object.keys(RACES));
    if (race) character.razza = race;
    else if (textOf('razzaAlt', 60) || textOf('razza', 60)) {
      character.razza = 'Altra';
      character.razzaAlt = textOf('razzaAlt', 60) || textOf('razza', 60);
    }
  }
  if (!character.lignaggio && textOf('lignaggio', 80) && need.has('razza'))
    character.lignaggio = textOf('lignaggio', 80);
  if (need.has('classe')) {
    const cls = pickFrom(textOf('classe', 40), Object.keys(CLASSES));
    if (cls) character.classe = cls;
    else if (textOf('classe', 60)) {
      character.classe = 'Altro';
      character.classeAlt = textOf('classe', 60);
    }
    if (!character.sottoclasse) character.sottoclasse = textOf('sottoclasse', 80);
  }
  if (need.has('background')) {
    const background = pickFrom(textOf('background', 40), Object.keys(BACKGROUNDS));
    if (background) character.background = background;
    else if (textOf('background', 60)) {
      character.background = 'Altro';
      character.bgAlt = textOf('background', 60);
    }
  }
  if (need.has('allineamento')) {
    const value = pickFrom(textOf('allineamento', 40), ALIGNMENTS);
    if (value) character.allineamento = value;
  }
  if (need.has('classe') || need.has('ts')) if (CLASSES[character.classe]) UI.applyClass(character);
  if (need.has('background')) UI.applyBackground(character);
  if (need.has('razza')) UI.applyRace(character);
  let rank = PRIMARY_ABILITIES[character.classe] || ABILITIES;
  if (need.has('car')) {
    const prevAvgHp = character.classe ? averageHp(character) : 0,
      auto = character.pfmax === 10 || character.pfmax === prevAvgHp;
    rank = setScores(character, data.ordine);
    if (character.classe && auto) {
      character.pfmax = averageHp(character);
      character.pf = character.pfmax;
    }
  } else if (
    character.classe &&
    character.pfmax === 10 &&
    character.pf === 10 &&
    !ABILITIES.every(value => character.car[value] === 10)
  ) {
    character.pfmax = averageHp(character);
    character.pf = character.pfmax;
  }
  if (need.has('ab')) {
    const cls = CLASS_SKILLS[character.classe] || SKILLS.map(slot => slot[0]),
      abilityRank = key => {
        const i = rank.indexOf(SKILL_BY_ID[key][2]);
        return i < 0 ? 9 : i;
      };
    const prefs = toList(data.abilita)
      .map(item => (SKILL_BY_ID[normText(item)] ? normText(item) : Engine.matchSkill(item)))
      .filter(Boolean);
    const take = (list, count) => {
      for (const key of list) {
        if (count <= 0) break;
        if (!character.ab[key]) {
          character.ab[key] = 1;
          count--;
        }
      }
      return count;
    };
    const left = take(
      prefs.filter(key => cls.includes(key)),
      CLASSES[character.classe]?.sk ?? 2
    );
    if (left > 0)
      take(
        [...cls].sort((value, background) => abilityRank(value) - abilityRank(background)),
        left
      );
    if (character.razza === 'Mezzelfo')
      take(
        [
          ...prefs,
          ...SKILLS.map(slot => slot[0]).sort((value, background) => abilityRank(value) - abilityRank(background))
        ],
        2
      );
    take(
      [...cls].sort((value, background) => abilityRank(value) - abilityRank(background)),
      Math.max(0, skillsNeeded(character) - skillCount(character))
    );
    const expertiseCount =
      character.classe === 'Ladro'
        ? character.livello >= 6
          ? 4
          : 2
        : character.classe === 'Bardo' && character.livello >= 3
          ? character.livello >= 10
            ? 4
            : 2
          : 0;
    if (expertiseCount && !SKILLS.some(slot => character.ab[slot[0]] === 2)) {
      const have = SKILLS.map(slot => slot[0]).filter(key => character.ab[key] === 1),
        want = toList(data.maestria)
          .map(item => (SKILL_BY_ID[normText(item)] ? normText(item) : Engine.matchSkill(item)))
          .filter(key => key && have.includes(key));
      [
        ...want,
        ...(character.classe === 'Ladro'
          ? ['furtivita', 'percezione', 'inganno', 'rapidita', 'indagare']
          : have.sort((value, background) => abilityRank(value) - abilityRank(background))),
        ...have
      ]
        .filter((key, i, all) => have.includes(key) && all.indexOf(key) === i)
        .slice(0, expertiseCount)
        .forEach(key => (character.ab[key] = 2));
    }
  }
  if (need.has('att')) {
    const attacksBefore = character.att.length;
    toList(data.armi)
      .slice(0, 4)
      .forEach(name2 => Engine.ensureWeapon(character, name2));
    for (let i = character.att.length - 1; i >= attacksBefore; i--)
      if (!character.att[i].comp) character.att.splice(i, 1);
    (Array.isArray(data.attacchiIncantesimo) ? data.attacchiIncantesimo : []).slice(0, 3).forEach(value => {
      const nome = clampStr(value && value.nome, 60).trim(),
        dice = clampStr(value && value.danno, 40).replace(/\s+/g, '');
      if (
        nome &&
        Engine.parseFormula(dice) &&
        character.att.length < 20 &&
        !character.att.some(item => normText(item.nome) === normText(nome))
      )
        character.att.push({
          nome,
          tipo: 'inc',
          car: 'INC',
          comp: true,
          magia: 0,
          danno: dice,
          tipoD: clampStr(value.tipoD, 40),
          modD: false,
          prop: ''
        });
    });
    if (!character.att.length)
      for (const name2 of ['Spada lunga', 'Spada corta', 'Mazza', 'Bastone ferrato', 'Pugnale', 'Randello']) {
        Engine.ensureWeapon(character, name2);
        if (character.att.length && !character.att[character.att.length - 1].comp) character.att.pop();
        if (character.att.length) break;
      }
    if (!character.att.length) Engine.ensureWeapon(character, 'Pugnale');
  }
  if ((need.has('att') || need.has('equip')) && character.armatura === 'nessuna') {
    const key = pickFrom(textOf('armatura', 20), Object.keys(ARMORS));
    if (key && canWearArmor(character, key)) character.armatura = key;
    if (data.scudo === true && /scudi/.test(normText(CLASSES[character.classe]?.arm || ''))) character.scudo = true;
  }
  if (need.has('equip') && character.armatura === 'nessuna' && CLASSES[character.classe]) {
    const value = normText(CLASSES[character.classe].arm || ''),
      key = value.includes('tutte')
        ? character.car.FOR >= 13
          ? 'cotta'
          : 'giaco'
        : value.includes('medie')
          ? 'scaglie'
          : value.includes('legger')
            ? 'cuoio'
            : '';
    if (key && canWearArmor(character, key)) character.armatura = key;
    if (/scudi/.test(value) && !character.scudo && !character.att.some(item => /due mani/i.test(item.prop || '')))
      character.scudo = true;
  }
  if (need.has('equip')) {
    let equipText = textOf('equip', 900);
    const weaponNames = character.att.filter(value => value.tipo !== 'inc').map(value => value.nome);
    if (weaponNames.some(pgIdx => !normText(equipText).includes(normText(pgIdx))))
      equipText = 'Armi: ' + weaponNames.join(', ') + '. ' + equipText;
    const armorRow = ARMORS[character.armatura];
    if (
      armorRow &&
      !['nessuna', 'barb', 'monk'].includes(character.armatura) &&
      !normText(equipText).includes(normText(armorRow[0].split(' (')[0]).split(' ')[0])
    )
      equipText = 'Armatura: ' + armorRow[0].replace(/ \(.*\)/, '') + '. ' + equipText;
    character.equip = equipText.trim();
    if (!character.mo) character.mo = clampInt(data.mo, 0, 0, 300);
    if (!hasText(character.compStr)) character.compStr = textOf('compStr', 300);
  }
  if (need.has('inc') && CLASSES[character.classe]?.t) {
    if (!character.slot.some(slot => slot.t > 0))
      Engine.slotsByRule(character).forEach((spells, i) => (character.slot[i].t = spells));
    if (!hasText(character.trucchetti)) character.trucchetti = textOf('trucchetti', 800);
    const inc = data.incantesimi && typeof data.incantesimi === 'object' ? data.incantesimi : {};
    character.slot.forEach((slot, i) => {
      if (slot.t > 0 && !hasText(slot.l)) {
        const spells = inc[i + 1] ?? inc[String(i + 1)];
        slot.l = clampStr(Array.isArray(spells) ? spells.join(', ') : typeof spells === 'string' ? spells : '', 600);
      }
    });
    const defaults = DEFAULT_SPELLS[character.classe];
    if (defaults && !hasText(character.trucchetti) && !character.slot.some(slot => hasText(slot.l))) {
      character.trucchetti = defaults[0];
      const firstSlot = character.slot.find(slot => slot.t > 0);
      if (firstSlot) firstSlot.l = defaults[1];
    }
  }
  if (need.has('privilegi')) {
    let text = textOf('privilegi', 3000);
    const race = RACES[character.razza];
    if (race && !normText(text).includes(normText(character.razza)))
      text += (text ? '\n' : '') + `${character.razza}: ${race.tr}`;
    character.privilegi = text.trim();
    if (!hasText(character.lingue)) character.lingue = textOf('lingue', 120);
  }
  if (need.has('aspetto')) {
    character.aspetto = textOf('aspetto', 700);
    ['eta', 'altezza', 'peso', 'occhi', 'pelle', 'capelli'].forEach(key => {
      if (!hasText(character[key])) character[key] = textOf(key, 40);
    });
  }
  ['pers', 'ideali', 'legami', 'difetti'].forEach(key => {
    if (need.has(key)) character[key] = textOf(key, 600);
  });
  if (need.has('storia')) {
    character.storia = textOf('storia', 2500);
    if (!hasText(character.alleati)) character.alleati = textOf('alleati', 400);
  }
  deterministicFill(character);
}
const AI_KEYS = {
  nome: ['nome'],
  razza: ['razza', 'razzaAlt', 'lignaggio'],
  classe: ['classe', 'sottoclasse'],
  background: ['background'],
  allineamento: ['allineamento'],
  aspetto: ['aspetto', 'eta', 'altezza', 'peso', 'occhi', 'pelle', 'capelli'],
  car: ['ordine'],
  ab: ['abilita', 'maestria'],
  att: ['armi', 'attacchiIncantesimo', 'armatura', 'scudo'],
  equip: ['equip', 'mo', 'compStr', 'armatura', 'scudo'],
  inc: ['trucchetti', 'incantesimi'],
  privilegi: ['privilegi', 'lingue'],
  pers: ['pers'],
  ideali: ['ideali'],
  legami: ['legami'],
  difetti: ['difetti'],
  storia: ['storia', 'alleati']
};
function pgBrief(character) {
  const list = [`Livello ${character.livello}`];
  [
    ['Nome', character.nome],
    ['Razza', character.razza === 'Altra' ? character.razzaAlt : character.razza],
    ['Sottorazza', character.lignaggio],
    ['Classe', character.classe === 'Altro' ? character.classeAlt : character.classe],
    ['Sottoclasse', character.sottoclasse],
    ['Background', character.background === 'Altro' ? character.bgAlt : character.background],
    ['Allineamento', character.allineamento],
    ['Aspetto', character.aspetto],
    ['Equipaggiamento', character.equip],
    ['Armi', character.att.map(attack => attack.nome).join(', ')],
    ['Privilegi', character.privilegi],
    ['Tratti', character.pers],
    ['Ideali', character.ideali],
    ['Legami', character.legami],
    ['Difetti', character.difetti],
    ['Storia', character.storia]
  ].forEach(([label, value]) => {
    if (hasText(value)) list.push(`${label}: ${String(value).replace(/\s+/g, ' ').slice(0, 300)}`);
  });
  if (!ABILITIES.every(ability => character.car[ability] === 10))
    list.push('Caratteristiche: ' + ABILITIES.map(ability => ability + ' ' + character.car[ability]).join(', '));
  return list.join('\n');
}
function parseAiJson(text) {
  text = String(text || '').replace(/```(?:json)?/gi, '');
  const i = text.indexOf('{'),
    j = text.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try {
    const data = JSON.parse(text.slice(i, j + 1));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (err) {
    return null;
  }
}
let aiWork = null;
/* completa la scheda: parte deterministica, poi fino a 2 richieste all'IA solo per ciò che manca */
async function completeCharacter(character, hint, opts = {}) {
  deterministicFill(character);
  for (let attempt = 0; attempt < 2; attempt++) {
    const need = new Set(missingFields(character).map(field => field.k));
    need.delete('ts');
    need.delete('pf');
    if (!need.size) break;
    const keys = [...new Set([...need].flatMap(key => AI_KEYS[key] || []))];
    opts.step && opts.step(attempt ? 'Completo le voci rimaste…' : 'Compilo la scheda…');
    const text = await AI.askAI(
      CHARACTER_PROMPT,
      [
        {
          role: 'user',
          content: `Scheda attuale (rispettala):\n${pgBrief(character)}\n\n${hint ? 'Idea del giocatore: ' + hint + '\n\n' : ''}Compila queste chiavi JSON: ${keys.join(', ')}.`
        }
      ],
      { background: true, temperature: attempt ? 0.4 : 0.8, signal: opts.signal, json: true }
    );
    const data = parseAiJson(text);
    if (!data) {
      if (attempt) throw new Error("L'IA non ha risposto nel formato atteso: riprova.");
      continue;
    }
    applyAI(character, data, need);
  }
  deterministicFill(character);
  return missingFields(character);
}
const aiReady = () => {
  if (UI.hasProvider()) return true;
  UI.openSettings(
    "Per usare l'IA serve almeno una chiave API: spunta la conferma sulle chiavi, inseriscila qui sotto, poi premi Chiudi."
  );
  return false;
};
function aiErrorText(err) {
  return err && err.stopped ? 'Operazione interrotta.' : (err && err.message) || 'errore';
}
/* stato della scheda nell'editor */
let missingOpen = false,
  aiNote = '';
function editorStatus() {
  const edstatEl = $('#edstat');
  if (!edstatEl || !UI.editor) return;
  const character = UI.editor.o,
    missing = missingFields(character),
    byTab = {};
  missing.forEach(field => (byTab[field.tab] = (byTab[field.tab] || 0) + 1));
  $$('#etabs button').forEach(elem => {
    const count = byTab[elem.dataset.tab] || 0,
      i = elem.querySelector('.bd');
    if (i) {
      i.hidden = !count;
      i.textContent = count;
    }
  });
  const working = !!aiWork;
  edstatEl.className = 'edstat ' + (missing.length ? 'bad' : 'ok');
  edstatEl.innerHTML = `<div class="tx">${working ? `<b>${escapeHtml(aiWork.msg)}</b>` : missing.length ? `<b>Mancano ${missing.length} ${missing.length === 1 ? 'voce' : 'voci'}</b> per poter usare il personaggio in una campagna.` : '<b>✓ Scheda completa</b> e pronta per la campagna.'}${aiNote && !working ? `<small>${escapeHtml(aiNote)}</small>` : ''}</div>${working ? '<button data-aicancel>Annulla</button>' : `<button id="aifill" class="${missing.length ? 'pri lit' : ''}" data-aifill ${missing.length ? '' : 'disabled'}>✨ Completa con IA</button>`}${missing.length && !working ? `<details class="edmiss"${missingOpen ? ' open' : ''}><summary>Riepilogo delle voci mancanti</summary><ul>${missing.map(field => `<li><button class="lnk" data-gotab="${field.tab}">${escapeHtml(field.l)}</button></li>`).join('')}</ul></details>` : ''}`;
}
async function editorAiFill() {
  if (!UI.editor || aiWork || !aiReady()) return;
  const character = UI.editor.o,
    before = new Set(missingFields(character).map(field => field.k)),
    ctl = new AbortController();
  aiNote = '';
  aiWork = { msg: 'Compilo la scheda…', ctl };
  editorStatus();
  try {
    const left = await completeCharacter(character, '', {
      signal: ctl.signal,
      step: text => {
        aiWork.msg = text;
        editorStatus();
      }
    });
    const done = missingFields(character);
    const fixed = [...before].filter(key => !done.some(mark => mark.k === key)).length;
    aiNote = left.length
      ? `Compilate ${fixed} voci; ne restano ${left.length}: riprova con "Completa con IA" o scrivile a mano. Ricontrolla sempre il risultato.`
      : `Compilate ${fixed} ${fixed === 1 ? 'voce' : 'voci'}. Ricontrolla il risultato e correggilo come vuoi.`;
  } catch (err) {
    aiNote = 'Completamento non riuscito: ' + aiErrorText(err);
  }
  aiWork = null;
  if (UI.editor && UI.editor.o === character) {
    UI.renderAttacks();
    UI.fillEditor();
    UI.editorSave();
  } else if (UI.editor === null) {
  }
}
function renderPickWarning() {
  const bad = UI.picked
      .map(id => Core.roster.find(character => character.id === id))
      .filter(character => character && missingFields(character).length),
    pkwarnEl = $('#pkwarn'),
    pick = aiWork && aiWork.pick;
  $('#mk').disabled = !!bad.length || !!pick;
  pkwarnEl.hidden = !bad.length && !pick;
  pkwarnEl.innerHTML = pick
    ? `<b>${escapeHtml(aiWork.msg)}</b> <button data-aicancel>Annulla</button>`
    : bad.length
      ? `<b>Non puoi ancora iniziare:</b> ${bad.length === 1 ? 'una scheda è incompleta' : bad.length + ' schede sono incomplete'}.<ul>${bad.map(character => `<li><button class="lnk" data-pgopen="${character.id}">${escapeHtml(character.nome || 'Senza nome')}</button> · mancano ${missingFields(character).length} voci</li>`).join('')}</ul><button class="pri lit" data-pickfix>✨ Completa le schede con IA</button>`
      : '';
}
async function pickAiFill() {
  if (aiWork || !aiReady()) return;
  const bad = UI.picked
      .map(id => Core.roster.find(character => character.id === id))
      .filter(character => character && missingFields(character).length),
    ctl = new AbortController();
  aiWork = { msg: 'Compilo le schede…', ctl, pick: true };
  renderPickWarning();
  $('#dlgerr').textContent = '';
  let done = 0;
  try {
    for (const character of bad) {
      done++;
      aiWork.msg = `Compilo la scheda di ${character.nome || 'personaggio'} (${done} di ${bad.length})…`;
      renderPickWarning();
      await completeCharacter(character, '', { signal: ctl.signal });
      Core.saveRoster();
    }
  } catch (err) {
    $('#dlgerr').textContent = 'Completamento non riuscito: ' + aiErrorText(err);
  }
  aiWork = null;
  Core.saveRoster();
  UI.renderPicks();
}
/* creazione di un personaggio intero */
let aiReturnTo = '';
function openAiCreator(ret) {
  if (aiWork) return;
  if (Core.roster.length >= 50) {
    UI.toast('Hai raggiunto il limite di 50 personaggi.', 'err');
    return;
  }
  if (!aiReady()) return;
  aiReturnTo = ret || '';
  $('#air').innerHTML =
    '<option value="">Scelta dell\'IA</option>' +
    Object.keys(RACES)
      .map(key => `<option>${escapeHtml(key)}</option>`)
      .join('');
  $('#aik').innerHTML =
    '<option value="">Scelta dell\'IA</option>' +
    Object.keys(CLASSES)
      .map(key => `<option>${escapeHtml(key)}</option>`)
      .join('');
  $('#aierr').textContent = '';
  $('#aist').textContent = '';
  $('#aigo').disabled = false;
  $('#dlg').close();
  $('#aid').showModal();
}
async function aiCreate() {
  if (aiWork || !aiReady()) return;
  const character = Core.blankCharacter();
  character.id = newId();
  character.livello = clampInt($('#ail').value, 1, 1, 20);
  const race = $('#air').value,
    cls = $('#aik').value,
    nm0 = $('#ain').value.trim().slice(0, 60),
    idea = $('#aic').value.trim().slice(0, 300);
  if (Object.hasOwn(RACES, race)) {
    character.razza = race;
    UI.applyRace(character);
  }
  if (Object.hasOwn(CLASSES, cls)) {
    character.classe = cls;
    UI.applyClass(character);
  }
  if (nm0) character.nome = nm0;
  const ctl = new AbortController();
  aiWork = { msg: '', ctl };
  $('#aigo').disabled = true;
  $('#aierr').textContent = '';
  try {
    const left = await completeCharacter(character, idea, {
      signal: ctl.signal,
      step: text => {
        $('#aist').textContent = text;
      }
    });
    Core.roster.push(character);
    Core.saveRoster();
    aiWork = null;
    $('#aid').close();
    if (aiReturnTo === 'camp') {
      UI.picked = UI.picked.filter(id => Core.roster.some(other => other.id === id));
      if (UI.picked.length < 6) UI.picked.push(character.id);
      UI.openNewCampaign();
    } else {
      UI.openEditor(character, 'roster');
      aiNote = left.length
        ? `Creato con ${left.length} voci ancora da completare: usa "Completa con IA".`
        : "Personaggio creato dall'IA. Ricontrolla la scheda e modificala come vuoi.";
      editorStatus();
    }
    return;
  } catch (err) {
    $('#aierr').textContent = 'Creazione non riuscita: ' + aiErrorText(err);
  }
  aiWork = null;
  $('#aigo').disabled = false;
  $('#aist').textContent = '';
}

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  parseArchivist,
  mergeWorld,
  excerpt,
  trimLog,
  clockTime,
  setArchivistMsg,
  memoryLine,
  updateMemory,
  hasText,
  MISSING_TAB,
  canCastSpells,
  skillsNeeded,
  skillCount,
  hpMissing,
  missingFields,
  asiCount,
  setScores,
  toList,
  canWearArmor,
  deterministicFill,
  applyAI,
  AI_KEYS,
  pgBrief,
  parseAiJson,
  completeCharacter,
  aiReady,
  aiErrorText,
  editorStatus,
  editorAiFill,
  renderPickWarning,
  pickAiFill,
  openAiCreator,
  aiCreate
});
Object.defineProperty(AI, 'archivistBusy', {
  get: () => archivistBusy,
  set: value => {
    archivistBusy = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(AI, 'archivistMsg', {
  get: () => archivistMsg,
  set: value => {
    archivistMsg = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(AI, 'aiWork', {
  get: () => aiWork,
  set: value => {
    aiWork = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(AI, 'missingOpen', {
  get: () => missingOpen,
  set: value => {
    missingOpen = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(AI, 'aiNote', {
  get: () => aiNote,
  set: value => {
    aiNote = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(AI, 'aiReturnTo', {
  get: () => aiReturnTo,
  set: value => {
    aiReturnTo = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
