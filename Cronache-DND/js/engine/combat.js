/* =====================================================================================
   CRONACHE — js/engine/combat.js
   Combattimento
   CA, attacchi e incantesimi della scheda, slot, condizioni, PF e riposi, iniziativa, ordine
   dei turni, turni dei nemici, tiri dei PNG.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, Events, UI } = C;
const { ARMORS, CLASSES, FULL_CASTER_SLOTS, SCALING_CANTRIPS, UNARMED, WEAPONS } = Data;
const { clampInt, isNumeric, newId, normText, signedSpaced } = Core;
const { abilityMod, profBonus } = Engine;

function armorClass(character) {
  if (isNumeric(character.caMan)) return clampInt(character.caMan, 10, 0, 40);
  const armor = ARMORS[character.armatura] || ARMORS.nessuna,
    value = armor[2] === 0 ? 0 : Math.min(abilityMod(character.car.DES), armor[2]);
  return (
    armor[1] +
    value +
    (armor[4] ? abilityMod(character.car[armor[4]]) : 0) +
    (character.scudo ? 2 : 0) +
    character.caBonus +
    Engine.inventoryAcBonus(character) /* bonus magici di armatura e scudo equipaggiati (js/engine/inventory.js) */
  );
}
const spellAbility = character => character.incCar || CLASSES[character.classe]?.inc || '';
const spellSaveDC = character => {
  const ability = spellAbility(character);
  return ability ? 8 + profBonus(character) + abilityMod(character.car[ability]) : null;
};
const spellAttackBonus = character => {
  const ability = spellAbility(character);
  return ability ? profBonus(character) + abilityMod(character.car[ability]) : null;
};
/* i trucchetti offensivi aumentano i dadi di danno al 5°, 11° e 17° livello del personaggio */
function cantripDamage(character, attack) {
  const danno = attack.danno || '';
  if (attack.tipo !== 'inc' || !SCALING_CANTRIPS.test(normText(attack.nome))) return danno;
  const tier = 1 + (character.livello >= 5) + (character.livello >= 11) + (character.livello >= 17),
    match = /^1d(\d+)(.*)$/.exec(danno.replace(/\s+/g, ''));
  return match && tier > 1 ? tier + 'd' + match[1] + match[2] : danno;
}
function attackInfo(character, attack) {
  let car = attack.car;
  if (car === 'ACC') car = abilityMod(character.car.DES) > abilityMod(character.car.FOR) ? 'DES' : 'FOR';
  if (car === 'INC') car = spellAbility(character) || 'INT';
  const mod = abilityMod(character.car[car] ?? 10),
    inc = attack.tipo === 'inc',
    bon = mod + (attack.comp || inc ? profBonus(character) : 0) + attack.magia,
    damageMod = (attack.modD ? mod : 0) + (inc ? 0 : attack.magia);
  const dice = cantripDamage(character, attack);
  return { ab: car, bon, dmg: dice + (dice && damageMod ? (damageMod > 0 ? '+' : '') + damageMod : '') };
}
function slotsByRule(character) {
  const classInfo = CLASSES[character.classe],
    livello = character.livello,
    slots = Array(9).fill(0);
  if (!classInfo || !classInfo.t) return slots;
  if (classInfo.t === 'full') FULL_CASTER_SLOTS[livello].forEach((count, i) => (slots[i] = count));
  else if (classInfo.t === 'half') {
    if (livello >= 2) FULL_CASTER_SLOTS[Math.ceil(livello / 2)].forEach((count, i) => (slots[i] = count));
  } else {
    slots[(livello >= 9 ? 5 : Math.ceil(livello / 2)) - 1] =
      livello >= 17 ? 4 : livello >= 11 ? 3 : livello >= 2 ? 2 : 1;
  }
  return slots;
}
function isProficientWith(character, weapon) {
  const normalized = normText(CLASSES[character.classe]?.armi || character.compArmi);
  if (!normalized) return true;
  if (normalized.includes('da guerra')) return true;
  if (weapon[4] === 's' && normalized.includes('semplici')) return true;
  const weaponNorm = normText(weapon[0]);
  const text = normalized.replace(/h/g, ''),
    pattern = new RegExp(
      '(^|[^a-z])' +
        weaponNorm
          .replace(/h/g, '')
          .split(' ')
          .map(part => part.replace(/[^a-z0-9]/g, '').replace(/[aeio]$/, '') + '[aeio]?')
          .join(' ') +
        '(?![a-z])'
    );
  return normalized.includes(weaponNorm) || pattern.test(text);
}
const weaponList = character => [...character.att, UNARMED];
function ensureWeapon(character, name) {
  const normalized = normText(name);
  if (!character || !normalized || character.att.length >= 20 || matchAttack(character, name, true) >= 0) return;
  if (/incantesim|trucchett|dardo di|raggio|dardo magic/.test(normalized)) return;
  const found =
    WEAPONS.find(weapon => normText(weapon[0]) === normalized) ||
    WEAPONS.filter(weapon => new RegExp('(^| )' + normText(weapon[0]) + '( |$)').test(normalized)).sort(
      (left, right) => right[0].length - left[0].length
    )[0];
  if (found && !character.att.some(attack => normText(attack.nome) === normText(found[0])))
    character.att.push({
      nome: found[0],
      tipo: found[6] ? 'distanza' : 'mischia',
      car: found[5],
      comp: isProficientWith(character, found),
      magia: 0,
      danno: found[1],
      tipoD: found[2],
      modD: true,
      prop: found[3]
    });
}
function matchAttack(character, name, strict) {
  const normalized = normText(name),
    attacks = weaponList(character);
  if (normalized) {
    let i = attacks.findIndex(attack => normText(attack.nome) === normalized);
    if (i < 0)
      i = attacks.findIndex(attack => {
        const attackNorm = normText(attack.nome);
        return attackNorm && (normalized.includes(attackNorm) || attackNorm.includes(normalized));
      });
    if (i >= 0) return i;
  }
  return strict ? -1 : 0;
}

/* ================= punti ferita e stato ================= */
const addCondition = (character, condition) => {
    if (!character.cond.includes(condition)) character.cond.push(condition);
  },
  removeCondition = (character, condition) => {
    character.cond = character.cond.filter(item => item !== condition);
  };
function applyHpChange(i, delta, crit) {
  const character = Core.game.pl[i],
    who = Core.pgName(i),
    before = character.pf;
  if (delta < 0) {
    let damage = -delta;
    const absorbed = Math.min(character.pft, damage);
    character.pft -= absorbed;
    damage -= absorbed;
    const abs = absorbed ? ` (${absorbed} assorbiti dai PF temporanei)` : '';
    if (before === 0 && damage > 0) {
      if (character.mS >= 3) character.mS = 0;
      if (damage >= character.pfmax) {
        character.mF = 3;
        return `${who} è a 0 PF e subisce ${damage} danni, pari o superiori ai PF massimi: muore.`;
      }
      character.mF = Math.min(3, character.mF + (crit ? 2 : 1));
      return `${who} è a 0 PF e subisce danni: ${crit ? 'due fallimenti' : 'un fallimento'} al tiro salvezza contro la morte (${character.mF}/3)${character.mF >= 3 ? '. Muore.' : '.'}`;
    }
    character.pf = Math.max(0, before - damage);
    let message2 = `${who}: PF ${before} → ${character.pf}/${character.pfmax}${abs}.`;
    if (character.pf === 0 && before > 0) {
      if (damage - before >= character.pfmax) {
        character.mF = 3;
        message2 += ` Il danno in eccesso supera i PF massimi: morte istantanea.`;
      } else {
        addCondition(character, 'Privo di sensi');
        character.mS = 0;
        character.mF = 0;
        message2 += ` Scende a 0 PF e cade privo di sensi.`;
      }
    }
    return message2;
  }
  if (character.mF >= 3) return `${who} è morto: le cure normali non hanno effetto.`;
  character.pf = Math.min(character.pfmax, before + delta);
  if (character.pf === before) return `${who} ha già i PF al massimo (${character.pf}/${character.pfmax}).`;
  let message = `${who}: PF ${before} → ${character.pf}/${character.pfmax} (+${character.pf - before}).`;
  if (before === 0 && character.pf > 0) {
    removeCondition(character, 'Privo di sensi');
    character.mS = 0;
    character.mF = 0;
    message += ' Riprende i sensi.';
  }
  return message;
}
function longRest(character) {
  character.pf = character.pfmax;
  character.pft = 0;
  character.slot.forEach(slot => (slot.u = 0));
  character.dvSpesi = Math.max(0, character.dvSpesi - Math.max(1, Math.floor(character.livello / 2)));
  character.esaur = Math.max(0, character.esaur - 1);
  character.mS = 0;
  character.mF = 0;
  removeCondition(character, 'Privo di sensi');
}
/* ===== tracker del combattimento ===== */
function addToInitiative(name, init, tieBreak, pgIdx) {
  let combat = Core.game.combat;
  if (!combat.active) {
    combat = Core.game.combat = Core.newCombat();
    combat.active = true;
  }
  const cur = combat.order[combat.turnIdx],
    key = normText(name);
  let existing = combat.order.find(combatant =>
    pgIdx >= 0 ? combatant.pgIdx === pgIdx : !combatant.isPg && normText(combatant.name) === key
  );
  if (existing) {
    existing.init = init;
    existing.tb = tieBreak;
    existing.name = name;
  } else combat.order.push({ name, init, tb: tieBreak, isPg: pgIdx >= 0, pgIdx: pgIdx, hpNote: '' });
  combat.order.sort((one, other) => other.init - one.init || other.tb - one.tb || other.isPg - one.isPg);
  combat.turnIdx = combat.began ? Math.max(0, combat.order.indexOf(cur)) : 0;
  if (combat.initiativePending) Events.emit('combatOrder');
  if (Core.game.started) syncCombatUi();
}
/* ===== fase d'iniziativa: i nemici hanno già tirato, i personaggi tirano uno a uno (virtuale o dado fisico) ===== */
const INITIATIVE_TITLE = '⚔️ Scontro in arrivo — Tirate per l’iniziativa!';
const initiativeOpen = () => !!(Core.game.combat.active && Core.game.combat.initiativePending);
/* tiri ancora da fare prima che la partita possa andare avanti */
const awaitingRolls = () => Core.game.pend.length > 0 || initiativeOpen();
/* personaggi in scontro che non hanno ancora un posto nell'ordine */
function initiativeWaiting() {
  const combat = Core.game.combat;
  if (!Core.game.started || !combat.active) return [];
  return Core.game.pl
    .map((_, i) => i)
    .filter(i => Core.game.pl[i].mF < 3 && !combat.order.some(combatant => combatant.isPg && combatant.pgIdx === i));
}
/* id: card già scritta da chi chiama (card:false); keepList: lo Schermo del Master tiene le sue voci */
function openInitiative({ id = Math.random().toString(36).slice(2, 10), card = true, keepList = false } = {}) {
  if (Core.game.remote) return false;
  let combat = Core.game.combat;
  if (!combat.active) {
    combat = Core.game.combat = Core.newCombat();
    combat.active = true;
  }
  if (combat.initiativePending || !initiativeWaiting().length) return false;
  combat.initiativePending = true;
  combat.iniId = id;
  Events.emit('initiativeOpen', keepList);
  if (card) UI.addEntry({ r: 'sys', t: INITIATIVE_TITLE, nx: { id, k: 'combat', state: '', title: INITIATIVE_TITLE } });
  syncCombatUi();
  return true;
}
function refreshInitiativeUi() {
  Core.save();
  UI.refreshNarrativeCards();
  if (document.body.dataset.v !== 'play') return;
  UI.renderTurnChips();
  UI.renderQuickSheet();
  UI.renderRequests();
  UI.renderMap();
  UI.renderMasterPanel();
}
function startRoundOne() {
  const combat = Core.game.combat;
  if (Core.game.remote || UI.busy || !initiativeOpen() || !combat.order.some(combatant => combatant.isPg)) return false;
  Object.assign(combat, { initiativePending: false, round: 1, turnIdx: 0, acted: false, kl: -1, auto: 0, turnLog: Core.game.log.length });
  UI.logSystem(`⚔ Round 1: apre ${combat.order[0].name}.`);
  Events.emit('combatOrder');
  syncCombatUi(); /* rimette in coda gli attacchi dichiarati prima dell'iniziativa */
  refreshInitiativeUi();
  if (!Core.game.pend.length) {
    Core.game.chain = 0;
    UI.reply();
  }
  return true;
}
function recordInitiative(pg, die, detail) {
  if (!initiativeWaiting().includes(pg)) return '';
  const combat = Core.game.combat,
    bonus = Engine.initiativeTotal(Core.game.pl[pg]);
  if (!combat.initiativePending) combat.began = true; /* chi entra a scontro avviato non cambia il turno in corso */
  addToInitiative(Core.pgName(pg), die + bonus, bonus, pg);
  return `${Core.pgName(pg)} ${die + bonus} (${detail} ${signedSpaced(bonus)})`;
}
/* registra le righe dei tiri e, se nessuno manca, avvia il Round 1 */
function finishInitiative(lines) {
  if (!lines.length) return false;
  UI.logSystem('Iniziativa — ' + lines.join('; '));
  Events.emit('combatOrder');
  if (!(initiativeOpen() && !initiativeWaiting().length && startRoundOne())) refreshInitiativeUi();
  return true;
}
const canRollInitiative = () => !Core.game.remote && !UI.busy && !Engine.rolling;
/* dado fisico: il risultato del d20 al tavolo, il modificatore lo aggiunge il programma */
function enterInitiative(pg, die) {
  if (!canRollInitiative() || !Number.isInteger(die) || die < 1 || die > 20) return false;
  const line = recordInitiative(pg, die, `dado fisico ${die}`);
  /* Fase 10: con i dadi 3D il dado fisico compare già sulla faccia scritta, con il bonus e il totale (senza attese) */
  const member = Core.game.pl[pg];
  if (line && member && UI.Dice3D && UI.Dice3D.enabled())
    UI.Dice3D.play({ dice: [{ s: 20, v: die }], label: `${Core.pgName(pg)} · Iniziativa (dado fisico)`, physical: true, info: Engine.d20Info(member, { v: die }, 'DES', Engine.initiativeTotal(member), 'Bonus', { pg }) });
  return line ? finishInitiative([line]) : false;
}
/* tiro virtuale: uno o più personaggi in attesa (tutti se non si indica quali) */
async function rollInitiativeFor(pgs) {
  if (!canRollInitiative()) return false;
  const rolls = initiativeWaiting()
    .filter(pg => !pgs || pgs.includes(pg))
    .map(pg => {
      const member = Core.game.pl[pg],
        rolled = Engine.rollD20(Engine.combineAdvantage(0, Engine.conditionAdvantage(member, 'ini')), Engine.isLucky(member));
      return { pg, rolled, total: rolled.v + Engine.initiativeTotal(member) };
    });
  if (!rolls.length) return false;
  const session = Core.game;
  Engine.rolling = true;
  try {
    await Engine.showDice(
      rolls.flatMap(item => Engine.d20Faces(item.rolled)),
      'Iniziativa',
      rolls.map(item => Core.pgName(item.pg) + ' ' + item.total).join(' · ')
    );
  } finally {
    Engine.rolling = false;
  }
  if (Core.game !== session) return false;
  return finishInitiative(rolls.map(item => recordInitiative(item.pg, item.rolled.v, item.rolled.txt)).filter(Boolean));
}
/* avvio a mano (Schermo del Master): i nemici tirano, poi tocca ai personaggi */
function startEncounter(foes) {
  if (!canRollInitiative()) return false;
  Core.game.combat = Core.newCombat();
  Core.game.combat.active = true;
  for (const foe of foes) addToInitiative(foe.name, Engine.rollD20(0).v + foe.mod, foe.mod, -1);
  const opened = openInitiative({ keepList: true });
  refreshInitiativeUi();
  return opened;
}
function foeNote(combatant) {
  const found = Core.game.world.foes.find(
    foe =>
      foe.name &&
      (normText(foe.name) === normText(combatant.name) || normText(combatant.name).startsWith(normText(foe.name) + ' '))
  );
  return found ? [found.hpNote, found.status].filter(Boolean).join(' · ') : combatant.hpNote;
}
const currentCombatant = () => Core.game.combat.order[Core.game.combat.turnIdx],
  pgOfCombatant = combatant => (combatant && combatant.isPg ? Core.game.pl[combatant.pgIdx] : null);
const combatLive = () => {
  const combat = Core.game.combat;
  return !!(
    Core.game.started &&
    combat.active &&
    combat.order.length &&
    combat.order.some(combatant => combatant.isPg && Core.game.pl[combatant.pgIdx] && Core.game.pl[combatant.pgIdx].mF < 3) &&
    !combat.initiativePending
  );
};
const isPgOut = character => !character || character.mF >= 3 || (character.pf === 0 && character.mS >= 3),
  isDying = character =>
    !!character &&
    character.pf === 0 &&
    character.mF < 3 &&
    character.mS < 3; /* fuori dall'ordine dei turni: morto o stabile a terra; morente: tira contro la morte */
const isAutoTurn = combatant => !!combatant && (!combatant.isPg || isDying(pgOfCombatant(combatant)));
const isSameFoe = (nameA, nameB) => nameA === nameB || nameA.startsWith(nameB + ' ') || nameB.startsWith(nameA + ' ');
let reactMode = false;
function pointToActivePg() {
  const live = combatLive() && currentCombatant();
  if (live && live.isPg && Core.game.pl[live.pgIdx]) Core.game.cur = live.pgIdx;
}
function releaseHeldAttacks() {
  const combat = Core.game.combat;
  if (!combat.held || !combat.held.length) return false;
  combat.held = combat.held.filter(heldCard => Core.game.pl[heldCard.w] && !isPgOut(Core.game.pl[heldCard.w]));
  if (!combatLive()) return false;
  const combatant = currentCombatant();
  if (!combatant || !combatant.isPg) return false;
  const mine = combat.held.filter(heldCard => heldCard.w === combatant.pgIdx);
  if (!mine.length) return false;
  combat.held = combat.held.filter(heldCard => heldCard.w !== combatant.pgIdx);
  if (pgOfCombatant(combatant).pf > 0)
    mine.forEach(heldCard => {
      if (Core.game.pend.length < 12) {
        heldCard.id = newId();
        Core.game.pend.push(heldCard);
      }
    });
  combat.acted = true;
  return true;
}
function syncCombatUi() {
  reactMode = false;
  pointToActivePg();
  const released = releaseHeldAttacks();
  if (document.body.dataset.v === 'play') {
    UI.renderTurnChips();
    UI.renderFreeRollOptions();
    UI.renderQuickSheet();
    if (released) UI.renderRequests();
  }
}
function markActed(name) {
  const combat = Core.game.combat;
  if (!combat.active) return;
  const normalized = normText(name);
  if (!combat.done.some(mark => mark.n === normalized && mark.r === combat.round))
    combat.done.push({ n: normalized, r: combat.round });
}
/* avanza al prossimo combattente: salta i personaggi morti e i nemici che hanno già agito in questo round */
function nextCombatant() {
  const combat = Core.game.combat,
    count = combat.order.length;
  if (!combat.active || !count) return;
  combat.began = true;
  for (let step = 0; step < count; step++) {
    combat.turnIdx++;
    if (combat.turnIdx >= count) {
      combat.turnIdx = 0;
      combat.round++;
    }
    const combatant = combat.order[combat.turnIdx];
    if (combatant.isPg) {
      const character = Core.game.pl[combatant.pgIdx];
      if (character && isPgOut(character)) continue;
      break;
    }
    const key = normText(combatant.name),
      index = combat.done.findIndex(mark => mark.r === combat.round && isSameFoe(mark.n, key));
    if (index >= 0) {
      combat.done.splice(index, 1);
      continue;
    }
    break;
  }
  combat.done = combat.done.filter(mark => mark.r >= combat.round - 1);
  combat.turnLog = Core.game.log.length;
  Events.emit('combatTurn');
  syncCombatUi();
}
const autoDirective = combatant =>
  combatant.isPg
    ? `Turno di ${combatant.name}: è a 0 PF e privo di sensi. Il programma tira il suo tiro contro la morte: non fargli compiere azioni.`
    : `Turno del nemico: ${combatant.name} agisce ora secondo l'iniziativa (round ${Core.game.combat.round}). Chiamalo con il suo nome esatto (${combatant.name}), senza numerarlo diversamente. Fai svolgere solo il suo movimento e la sua azione, con [PNG_ATTACCO: ${combatant.name}, …] o [PNG_TIRO: ${combatant.name}, …] (a parole se non attacca). Non far agire altri nemici né i personaggi e non scrivere di chi è il turno dopo: lo decide il programma.`;
/* chiamata silenziosa al Narratore per il turno di un nemico (o di un personaggio a 0 PF) */
function runAutoTurn(force) {
  const combat = Core.game.combat;
  if (!combatLive() || UI.busy || Engine.rolling || Core.game.pend.length || (combat.acted && !force)) return null;
  if (!force && skipActedFoe()) return runAutoTurn();
  let combatant = currentCombatant();
  for (
    let step = 0;
    step < combat.order.length &&
    combatant &&
    combatant.isPg &&
    Core.game.pl[combatant.pgIdx] &&
    isPgOut(Core.game.pl[combatant.pgIdx]);
    step++
  ) {
    combat.acted = false;
    nextCombatant();
    combatant = currentCombatant();
  }
  if (!isAutoTurn(combatant)) return null;
  if (
    !force &&
    combat.auto > combat.order.length * (Core.game.pl.every(character => isDying(character) || isPgOut(character)) ? 8 : 1)
  ) {
    UI.showError('Iniziativa in pausa dopo troppi turni automatici di fila. Usa "Fai agire" o "Prossimo turno".');
    Core.save();
    UI.renderQuickSheet();
    return null;
  }
  combat.auto++;
  combat.acted = true;
  combat.kl = Core.game.log.length;
  Core.game.chain = 0;
  if (combatant.isPg) {
    const card = { k: 'morte', w: combatant.pgIdx, kick: true };
    addCard(card);
    Core.save();
    return UI.rollCard(card.id);
  } /* il tiro contro la morte lo tira il programma, all'inizio del turno del personaggio */
  Core.save();
  return UI.reply(autoDirective(combatant), true);
}
/* se il Narratore ha già fatto agire il nemico di turno (es. subito dopo l'iniziativa), il turno passa senza richiamarlo */
function npcNameFromTag(raw) {
  const diceText = Engine.findFormula(raw),
    parts = raw
      .split(/[,;|]/)
      .map(part => part.trim())
      .filter(Boolean);
  return (
    parts.filter(
      part =>
        !(diceText && part.includes(diceText)) &&
        !/^[+-]?\s*\d/.test(part) &&
        Engine.findPgIndex(part) < 0 &&
        !/^(c\.?[ad]\.?\s*\d|con |vantaggio|svantaggio)/i.test(part)
    )[0] || ''
  );
}
/* controlla che la risposta del Narratore faccia agire solo chi è di turno: restituisce i tag fuori turno e il motivo */
/* il giocatore di turno ha già dichiarato un'azione in questo turno? (salvataggi senza marcatore: si presume di sì) */
function pgDeclaredThisTurn() {
  const combat = Core.game.combat;
  if (!isNumeric(combat.turnLog)) return true;
  return Core.game.log
    .slice(combat.turnLog)
    .some(entry => entry.r === 'pg' && !entry.qs && !entry.aside && !/^\(Reazione fuori turno\)/.test(entry.t));
}
function turnViolations(text) {
  const bad = [],
    why = new Set();
  if (!combatLive()) return { bad, why: [] };
  const active = currentCombatant(),
    cleanText = String(text).replace(/[−–—]/g, '-'),
    tagRe = Engine.tagRegex();
  let match;
  const lastPg = [...Core.game.log].reverse().find(entry => entry.r === 'pg'),
    isReaction = !!lastPg && /^\(Reazione fuori turno\)/.test(lastPg.t);
  while ((match = tagRe.exec(cleanText))) {
    const kind = Engine.tagKind(match[1]),
      raw = match[2] || '';
    if (Engine.isPlaceholderTag(raw)) continue;
    if (kind === 'PNG_ATTACCO') {
      const npcName = npcNameFromTag(raw);
      if (!npcName) continue;
      if (active.isPg) {
        if (
          isReaction ||
          /opportunit|reazion/i.test(raw + ' ' + cleanText.slice(Math.max(0, match.index - 160), match.index))
        )
          continue;
        bad.push(match[0]);
        why.add(
          `È il turno di ${active.name} (personaggio): ${npcName} non può attaccare ora, a parte un attacco di opportunità.`
        );
      } else if (!isSameFoe(normText(npcName), normText(active.name))) {
        bad.push(match[0]);
        why.add(`È il turno di ${active.name}: ${npcName} deve aspettare il proprio turno nell'ordine di iniziativa.`);
      }
    } else if (kind === 'ATTACCO' && !isReaction) {
      const args = Engine.parseTagArgs(raw);
      if (args.who.length && !args.who.every(npcName => active.isPg && npcName === active.pgIdx)) {
        bad.push(match[0]);
        why.add(`È il turno di ${active.name}: ${args.who.map(Core.pgName).join(', ')} non può attaccare ora.`);
      } else if (active.isPg && !pgDeclaredThisTurn()) {
        bad.push(match[0]);
        why.add(
          `Il giocatore di ${active.name} non ha ancora dichiarato cosa fa in questo turno: non farlo agire al suo posto. Descrivi la situazione in poche righe e chiedigli cosa fa.`
        );
      }
    } else if ((kind === 'DADI' || kind === 'PROVA') && !isReaction && active.isPg && !pgDeclaredThisTurn()) {
      const args = Engine.parseTagArgs(raw);
      if (!args.who.length || args.who.includes(active.pgIdx)) {
        bad.push(match[0]);
        why.add(
          `Il giocatore di ${active.name} non ha ancora dichiarato cosa fa in questo turno: non chiedere tiri a suo nome finché non agisce.`
        );
      }
    }
  }
  return { bad, why: [...why] };
}
function skipActedFoe() {
  const combat = Core.game.combat,
    combatant = currentCombatant();
  if (!combat.active || !combatant || combatant.isPg) return false;
  const normalized = normText(combatant.name),
    index = combat.done.findIndex(mark => mark.r === combat.round && isSameFoe(mark.n, normalized));
  if (index < 0) return false;
  combat.done.splice(index, 1);
  combat.acted = false;
  combat.kl = -1;
  nextCombatant();
  Core.save();
  return true;
}
/* a fine ciclo di risposta: il combattente che ha agito passa il turno */
function settleTurn() {
  const combat = Core.game.combat;
  if (
    combat.active &&
    Core.game.started &&
    Core.game.pl.length &&
    Core.game.pl.every(character => character.mF >= 3) &&
    !UI.busy &&
    !Engine.rolling
  ) {
    UI.logSystem(
      'Tutti i personaggi sono morti: lo scontro si interrompe. Il Narratore può chiudere la scena; per continuare serve un miracolo (o una nuova campagna).'
    );
    endCombat();
    return null;
  }
  if (!combatLive() || UI.busy || Engine.rolling || Core.game.pend.length) return null;
  if (!combat.acted && skipActedFoe()) return runAutoTurn();
  const active = currentCombatant(),
    activePg = pgOfCombatant(active),
    stay =
      !!activePg &&
      activePg.pf > 0 &&
      activePg.mF < 3; /* il turno di un personaggio cosciente finisce solo con "Termina turno" */
  if (combat.acted && !stay) {
    combat.acted = false;
    combat.kl = -1;
    const nameKey = normText(active.name);
    combat.done = combat.done.filter(mark => !(mark.r === combat.round && isSameFoe(mark.n, nameKey)));
    nextCombatant();
  } else syncCombatUi();
  Core.save();
  return runAutoTurn();
}
function combatNext() {
  const combat = Core.game.combat;
  if (!combat.active || !combat.order.length || combat.initiativePending) return;
  combat.acted = false;
  combat.kl = -1;
  nextCombatant();
  Core.save();
  UI.renderQuickSheet();
}
const END_TURN_RE =
  /^(fine( del)? turno|termin[oa] (il )?(mio )?turno|passo( il turno)?|ho finito( il turno)?)[.!\s]*$/i;
/* il giocatore chiude il proprio turno: si passa al combattente successivo */
function endPlayerTurn() {
  const combat = Core.game.combat;
  if (!combatLive() || UI.busy || Engine.rolling) return;
  if (Core.game.pend.length) {
    UI.showError('Prima completa i tiri richiesti, oppure annullali.');
    return;
  }
  const combatant = currentCombatant();
  if (!combatant || !combatant.isPg) return;
  UI.showError('');
  combat.acted = false;
  combat.kl = -1;
  combat.auto = 0;
  const normalized = normText(combatant.name);
  combat.done = combat.done.filter(mark => !(mark.r === combat.round && isSameFoe(mark.n, normalized)));
  UI.logSystem(`${combatant.name} termina il turno.`);
  nextCombatant();
  Core.save();
  UI.renderRequests();
  UI.renderQuickSheet();
  return runAutoTurn();
}
function advanceTurn() {
  if (UI.busy || Engine.rolling) return;
  const live = combatLive() && currentCombatant();
  if (live && live.isPg && !isAutoTurn(live) && pgOfCombatant(live) && pgOfCombatant(live).pf > 0)
    return endPlayerTurn();
  combatNext();
  Core.game.combat.auto = 0;
  return runAutoTurn();
}
function removeCombatant(i) {
  const combat = Core.game.combat;
  if (!combat.order[i]) return;
  const wasCur = i === combat.turnIdx,
    removed = combat.order[i];
  combat.order.splice(i, 1);
  Events.emit('combatRemove', removed.name);
  if (!removed.isPg) Engine.mapFoeDown(removed.name); /* esce anche dalla mappa tattica */
  if (!combat.order.length) Core.game.combat = Core.newCombat();
  else {
    if (i < combat.turnIdx) combat.turnIdx--;
    else if (wasCur) {
      combat.acted = false;
      combat.kl = -1;
      combat.turnLog = Core.game.log.length;
      if (combat.turnIdx >= combat.order.length) {
        combat.turnIdx = 0;
        if (combat.began) combat.round++;
      }
    }
    syncCombatUi();
  }
  Core.save();
  UI.renderQuickSheet();
}
function endCombat() {
  Events.emit('combatEnd');
  reactMode = false;
  Core.game.combat = Core.newCombat();
  Core.save();
  if (document.body.dataset.v === 'play') {
    UI.renderTurnChips();
    UI.renderQuickSheet();
  }
}
let combatPanelOpen = false;
const addCard = card => {
  if (card.k === 'ini') return openInitiative(); /* l'iniziativa non è una carta: è la fase interattiva */
  if (Core.game.pend.length < 12) {
    card.id = Math.random().toString(36).slice(2, 9);
    Core.game.pend.push(card);
  }
};
let dryRun = false;
async function npcRoll(name, why, formula, crit, difficulty, adv) {
  let txt, total, dice;
  if (adv && formula.g.length === 1 && formula.g[0].n === 1 && formula.g[0].s === 20) {
    const d20Roll = Engine.rollD20(adv);
    total = d20Roll.v + formula.k;
    dice = Engine.d20Faces(d20Roll);
    txt = `${d20Roll.txt}${formula.k ? ' ' + signedSpaced(formula.k) : ''} = ${total}`;
  } else {
    const rolled = Engine.rollFormula(formula, crit);
    total = rolled.t;
    dice = rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) }));
    txt = Engine.rollText(formula, rolled, crit);
  }
  await Engine.showDice(dice, `${name} · ${why}`, String(total), true);
  if (!dryRun && /iniziativa/i.test(why)) addToInitiative(name, total, formula.k || 0, -1);
  UI.logSystem(
    `${name} · ${why}: ${txt}${difficulty != null ? ` contro CD ${difficulty} → ${total >= difficulty ? 'SUCCESSO' : 'FALLIMENTO'}` : ''} (tiro del Narratore)`
  );
}
const npcD20 = (name, why, difficulty, bonus, adv) =>
  npcRoll(name, why, Engine.parseFormula('1d20' + (bonus ? (bonus > 0 ? '+' : '') + bonus : '')), false, difficulty, adv);
const parseBonus = text => {
  const match = /(?:^|[^\w])([+-])\s*(\d{1,2})(?!\d)(?!\s*d)/.exec(text);
  return match ? (match[1] === '-' ? -1 : 1) * +match[2] : null;
};
const isWeaponName = text => {
  const normalized = normText(text);
  if (!normalized) return false;
  return (
    Core.game.pl.some(character =>
      character.att.some(attack => {
        const attackNorm = normText(attack.nome);
        return attackNorm && (normalized.includes(attackNorm) || attackNorm.includes(normalized));
      })
    ) ||
    WEAPONS.some(weapon => normalized.includes(normText(weapon[0]))) ||
    /incantesim|trucchett|colpo|pugn|senz armi|arma|attacc|mischia|distanza|arco|spada|ascia|balestr|lama|stocco/.test(
      normalized
    )
  );
};
/* attacchi per azione di Attacco (Attacco Extra) + uno con l'azione bonus: oltre, la carta avvisa */
const attacksPerTurn = character => {
  const normalized = normText(character.classe || ''),
    livello = character.livello;
  if (/guerriero/.test(normalized)) return livello >= 20 ? 4 : livello >= 11 ? 3 : livello >= 5 ? 2 : 1;
  return /barbaro|paladino|ranger|monaco/.test(normalized) && livello >= 5 ? 2 : 1;
};
let turnAttacks = { k: '', n: 0 };
const isKnownFoe = name2 => {
  const nameNorm = normText(name2);
  return (
    !!nameNorm &&
    (Core.game.combat.order.some(combatant => !combatant.isPg && isSameFoe(normText(combatant.name), nameNorm)) ||
      Core.game.world.foes.some(foe => foe.name && isSameFoe(normText(foe.name), nameNorm)) ||
      Core.game.world.npcs.some(npc => npc.name && isSameFoe(normText(npc.name), nameNorm)))
  );
};
/* [ATTACCO] è sempre di un personaggio. Un nome sconosciuto è il bersaglio; un nemico che attacca un personaggio con il tag sbagliato diventa un [PNG_ATTACCO].
   Fuori dal combattimento l'attacco apre lo scontro: si tira l'iniziativa e l'attacco resta in attesa del turno del personaggio. */
let msgHasInitiative = false,
  heldFoes = [];
/* colpire un oggetto (porta, serratura, cassa…) non apre uno scontro: conta la prima parola del bersaglio, così "Guardiano di pietra" resta una creatura */
const OBJECT_RE =
  /^(porta|portone|portal|cancell|serratur|lucchett|cass|forzier|scrign|baul|barile|botte|sacc|muro|mura|parete|statua|catena|corda|fune|albero|tronco|ramo|roccia|masso|pietra|finestr|sigill|manichin|bersaglio|oggett|mobil|tavol|sedia|scaffal|colonn|pilastr|grata|sbarr|specchi|cristall|vas|urna|sarcofag|bara|leva|ponte|carro|tenda|lampad|lantern|run|altar|piedistall|idol|totem|gong|campan|trappol|lira|libro|tomo|pergamen|arazz|ceppo|legna|ghiaccio|vetro|teca|botola|pavimento|soffitto)/;
const LIVING_RE =
  /anim|vivent|golem|costrutt|guardian|mimic|spirit|non mort|scheletr|zombi|fantasm|demon|diavol|drag|bestia|creatur|mostr/;
function isObjectTarget(name2) {
  const stripped = normText(name2).replace(/^(?:la|il|lo|l|i|gli|le|una|un|uno|quella|quel|questa|questo)\s+/, '');
  if (!stripped || isKnownFoe(name2) || LIVING_RE.test(stripped)) return false;
  return OBJECT_RE.test(stripped.split(' ')[0]);
}
/* l'attacco apre uno scontro solo se c'è una creatura da combattere */
const startsFight = target =>
  target
    ? !isObjectTarget(target)
    : Core.game.world.foes.some(foe => foe.name) || Core.game.world.npcs.some(npc => npc.name && npc.attitude === 'ostile');
function foeJoinsCombat(name) {
  const combat = Core.game.combat;
  if (
    dryRun ||
    !name ||
    !combat.active ||
    !combat.order.some(combatant => combatant.isPg) ||
    combat.order.some(combatant => !combatant.isPg && isSameFoe(normText(combatant.name), normText(name)))
  )
    return;
  const d20Roll = Engine.rollD20(0);
  addToInitiative(name, d20Roll.v, 0, -1);
  UI.logSystem(
    `${name} entra nell'ordine di iniziativa con ${d20Roll.v} (d20 senza modificatore: il Narratore non aveva tirato la sua iniziativa).`
  );
}

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, {
  armorClass,
  spellAbility,
  spellSaveDC,
  spellAttackBonus,
  cantripDamage,
  attackInfo,
  slotsByRule,
  isProficientWith,
  weaponList,
  ensureWeapon,
  matchAttack,
  addCondition,
  removeCondition,
  applyHpChange,
  longRest,
  addToInitiative,
  INITIATIVE_TITLE,
  initiativeOpen,
  awaitingRolls,
  initiativeWaiting,
  openInitiative,
  startRoundOne,
  recordInitiative,
  finishInitiative,
  enterInitiative,
  rollInitiativeFor,
  startEncounter,
  foeNote,
  currentCombatant,
  pgOfCombatant,
  combatLive,
  isPgOut,
  isDying,
  isAutoTurn,
  isSameFoe,
  pointToActivePg,
  releaseHeldAttacks,
  syncCombatUi,
  markActed,
  nextCombatant,
  autoDirective,
  runAutoTurn,
  npcNameFromTag,
  pgDeclaredThisTurn,
  turnViolations,
  skipActedFoe,
  settleTurn,
  combatNext,
  END_TURN_RE,
  endPlayerTurn,
  advanceTurn,
  removeCombatant,
  endCombat,
  addCard,
  npcRoll,
  npcD20,
  parseBonus,
  isWeaponName,
  attacksPerTurn,
  isKnownFoe,
  OBJECT_RE,
  LIVING_RE,
  isObjectTarget,
  startsFight,
  foeJoinsCombat
});
Object.defineProperty(Engine, 'reactMode', {
  get: () => reactMode,
  set: value => {
    reactMode = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Engine, 'combatPanelOpen', {
  get: () => combatPanelOpen,
  set: value => {
    combatPanelOpen = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Engine, 'dryRun', {
  get: () => dryRun,
  set: value => {
    dryRun = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Engine, 'turnAttacks', {
  get: () => turnAttacks,
  set: value => {
    turnAttacks = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Engine, 'msgHasInitiative', {
  get: () => msgHasInitiative,
  set: value => {
    msgHasInitiative = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(Engine, 'heldFoes', {
  get: () => heldFoes,
  set: value => {
    heldFoes = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
