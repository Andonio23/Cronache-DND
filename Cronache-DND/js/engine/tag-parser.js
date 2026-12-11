/* =====================================================================================
   CRONACHE — js/engine/tag-parser.js
   Parser dei tag del Narratore
   Riconoscimento e interpretazione dei tag ([PROVA], [TS], [ATTACCO], [PNG_ATTACCO],
   [INIZIATIVA], [PF], [SLOT], [CONDIZIONE] …) e relativi gestori, collegati a combat.js e
   state.js. I tag della mappa tattica ([MAPPA], [ELEMENTO], [PEDINA], [MUOVI],
   [RIMUOVI_PEDINA]) sono riconosciuti qui e applicati da js/engine/map.js; quelli dell'inventario
   ([OGGETTO], [MONETE]) da js/engine/inventory.js.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, UI } = C;
const { ABILITIES, ABILITY_NAMES, ABILITY_SYNONYMS, CLASSES, CONDITION_SYNONYMS, SKILLS, SKILL_BY_ID } = Data;
const { clampInt, newId, normText, signedSpaced } = Core;


/* ================= protocollo dei tag ================= */
const TAG_RE =
  /\[\s*(PROVA|TS[_ ]MORTE|TIRO[_ ]SALVEZZA|TS|PNG[_ ]ATTACCO|PNG[_ ]TIRO|ATTACCO|DANNI|DANNO|DADI|SCONTRO|INIZIATIVA|PF[_ ]TEMP|PF|SLOT|CONDIZIONE|ISPIRAZIONE|RIPOSO|TIRO|MAPPA|ELEMENTO|PEDINA|MUOVI|RIMUOVI[_ ]PEDINA|OGGETTO|MONETE)\b\s*:?\s*([^\[\]\n]{0,240})\]/;
const tagRegex = () => new RegExp(TAG_RE.source, 'gi');
/* un tag che contiene i segnaposto della sintassi (Nome, Bersaglio, CA n, arma…) è una spiegazione del protocollo, non un tiro: va ignorato e nascosto */
const PLACEHOLDER_WORDS = ['nome', 'bersaglio', 'contro bersaglio', 'ca n', 'cd n'],
  PLACEHOLDER_HINTS = new Set([
    ...PLACEHOLDER_WORDS,
    'arma',
    'arma o incantesimo',
    'formula',
    'motivo',
    'nemico',
    'abilita o caratteristica',
    'caratteristica',
    'abilita',
    '1d20 mod',
    'bonus',
    'danni',
    'n',
    'mod',
    'png',
    'personaggio',
    'bonus danni'
  ]);
const isPlaceholderTag = raw => {
  const list = String(raw || '')
    .split(/[,;|]/)
    .map(normText)
    .filter(Boolean);
  return (
    list.some(item => PLACEHOLDER_WORDS.includes(item)) || list.filter(item => PLACEHOLDER_HINTS.has(item)).length >= 2
  );
};
const tagKind = raw => {
  const text = raw.toUpperCase().replace(' ', '_');
  return text === 'TIRO_SALVEZZA' ? 'TS' : text === 'DANNI' ? 'DANNO' : text;
};
const PLAYER_TAG_KINDS = ['PROVA', 'TS', 'ATTACCO', 'DANNO', 'DADI', 'INIZIATIVA', 'TS_MORTE', 'TIRO'];
const TAG_LABELS = {
  PROVA: 'Prova',
  TS: 'Tiro salvezza',
  ATTACCO: 'Attacco',
  DANNO: 'Danni',
  DADI: 'Dadi',
  INIZIATIVA: 'Iniziativa',
  TS_MORTE: 'TS contro la morte',
  TIRO: 'Tiro'
};
const ALL_WORDS = [
  'tutti',
  'tutto il gruppo',
  'gruppo',
  'il gruppo',
  'ognuno',
  'ciascuno',
  'entrambi',
  'tutti i personaggi',
  'party'
];
const looksLikeName = text => /^[A-ZÀ-Ý]/.test(text.trim()) && text.trim().split(/\s+/).length <= 4;
function matchSkill(text) {
  const normalized = ' ' + normText(text);
  for (const skill of SKILLS) for (const synonym of skill[3]) if (normalized.includes(' ' + synonym)) return skill[0];
  return null;
}
function matchAbility(text) {
  const normalized = ' ' + normText(text) + ' ';
  for (const ability of ABILITIES)
    for (const synonym of ABILITY_SYNONYMS[ability])
      if (synonym.length <= 3 ? normalized.includes(' ' + synonym + ' ') : normalized.includes(' ' + synonym))
        return ability;
  return null;
}
function matchCondition(text) {
  const normalized = ' ' + normText(text) + ' ';
  for (const synonym in CONDITION_SYNONYMS) if (normalized.includes(' ' + synonym)) return CONDITION_SYNONYMS[synonym];
  return null;
}
function findPgIndex(text) {
  const normalized = ' ' + normText(text) + ' ';
  if (!normalized.trim()) return -1;
  for (let i = 0; i < Core.game.pl.length; i++) {
    const pgNorm = normText(Core.pgName(i));
    if (pgNorm && normalized.includes(' ' + pgNorm + ' ')) return i;
  }
  for (let i = 0; i < Core.game.pl.length; i++) {
    const firstName = normText(Core.pgName(i)).split(' ')[0];
    if (firstName && firstName.length >= 3 && normalized.includes(' ' + firstName + ' ')) return i;
  }
  return -1;
}
function parseTagArgs(raw) {
  const its = raw
      .split(/[,;|]/)
      .map(part => part.trim())
      .filter(Boolean),
    dcMatch = /(?:^|[^a-z])c\.?d\.?\s*:?\s*(\d{1,2})(?!\d)/i.exec(raw),
    acMatch = /(?:^|[^a-z])c\.?a\.?\s*:?\s*(\d{1,2})(?!\d)/i.exec(raw),
    normalized = normText(raw);
  const args = {
    items: [],
    cd: dcMatch ? +dcMatch[1] : null,
    ca: acMatch ? +acMatch[1] : null,
    adv: /\bsvantaggio\b/.test(normalized) ? -1 : /\bvantaggio\b/.test(normalized) ? 1 : 0,
    crit: /\bcritic/.test(normalized),
    who: [],
    all: false
  };
  for (const part of its) {
    const partNorm = normText(part);
    if (
      /^(c ?d|c ?a) ?\d+$/.test(partNorm) ||
      /^(con |in )?(vantaggio|svantaggio)$/.test(partNorm) ||
      /^critic/.test(partNorm)
    )
      continue;
    if (ALL_WORDS.includes(partNorm)) {
      args.all = true;
      continue;
    }
    const pgIdx = findPgIndex(part);
    if (pgIdx >= 0 && !args.who.includes(pgIdx)) args.who.push(pgIdx);
    args.items.push({ x: part, w: pgIdx });
  }
  return args;
}
const tagTargets = args =>
  args.who.length ? args.who : args.all ? Core.game.pl.map((_, i) => i) : [Math.min(Core.game.act, Core.game.pl.length - 1)];
function npcFromTag(args, excl) {
  if (args.who.length || args.all) return null;
  const found = args.items
    .slice(1)
    .reverse()
    .find(item => item.w < 0 && looksLikeName(item.x) && !excl(item.x));
  return found ? found.x : null;
}
const TAG_HANDLERS = {};
async function requestCheck(kind, raw) {
  const args = parseTagArgs(raw);
  let skillId = null,
    ability = null;
  for (const item of args.items) {
    if (kind === 'prova' && !skillId) skillId = matchSkill(item.x);
    if (!ability) ability = matchAbility(item.x);
  }
  if (skillId) ability = SKILL_BY_ID[skillId][2];
  const lab = (args.items.find(item => item.w < 0) || {}).x || '',
    npc = npcFromTag(args, text => matchSkill(text) || matchAbility(text));
  /* [PROVA] e [TS] sono dei personaggi: tira il Narratore solo per un PNG o nemico già noto, altrimenti un nome sconosciuto (es. "Audace") è un refuso */
  if (npc && Engine.isKnownFoe(npc)) {
    if (Engine.dryRun) return false;
    await Engine.npcD20(
      npc,
      (kind === 'ts' ? 'Tiro salvezza' : 'Prova') +
        (skillId
          ? ' di ' + SKILL_BY_ID[skillId][1]
          : ability
            ? (kind === 'ts' ? ' su ' : ' di ') + ABILITY_NAMES[ability]
            : lab
              ? ' (' + lab + ')'
              : ''),
      args.cd,
      Engine.parseBonus(raw.replace(/c\.?d\.?\s*\d+/gi, '')) || 0,
      args.adv
    );
    return true;
  }
  for (const pgIdx of tagTargets(args))
    Engine.addCard({ k: kind, w: pgIdx, sk: skillId, ab: ability, cd: args.cd, adv: args.adv, lab, why: raw.slice(0, 80) });
  return false;
}
TAG_HANDLERS.PROVA = raw => requestCheck('prova', raw);
TAG_HANDLERS.TS = raw => requestCheck('ts', raw);
TAG_HANDLERS.ATTACCO = async raw => {
  const args = parseTagArgs(raw),
    isT = item => /^contro\s+/i.test(item.x),
    tIt = args.items.find(isT),
    tPg = tIt && tIt.w >= 0 ? tIt.w : -1;
  let text = tIt ? tIt.x.replace(/^contro\s+/i, '').trim() : '';
  const atk = [...new Set(args.items.filter(item => !isT(item) && item.w >= 0).map(item => item.w))],
    free = args.items.filter(item => !isT(item) && item.w < 0),
    active = Engine.combatLive() && Engine.currentCombatant();
  if (!atk.length && !args.all && tPg >= 0) {
    if (Engine.dryRun) return false;
    const diceText = Engine.findFormula(raw),
      nameParts = free.filter(item => !(diceText && item.x.includes(diceText)) && !/^[+-]?\s*\d/.test(item.x)),
      who = nameParts.length > 1 ? nameParts[nameParts.length - 1].x : active && !active.isPg ? active.name : 'Nemico',
      weaponText = nameParts[0] && nameParts[0].x !== who ? nameParts[0].x : 'attacco';
    const bonus = Engine.parseBonus(
      (diceText ? raw.replace(diceText, ' ') : raw).replace(/(^|[^a-z])c\.?[ad]\.?\s*:?\s*\d+/gi, ' ')
    );
    return TAG_HANDLERS.PNG_ATTACCO(
      [
        who,
        weaponText,
        ...(bonus != null ? [(bonus < 0 ? '-' : '+') + Math.abs(bonus)] : []),
        Core.pgName(tPg),
        ...(diceText ? [diceText] : [])
      ].join(', ')
    );
  }
  const attackers = atk.length
      ? atk
      : args.all
        ? Core.game.pl.map((_, i) => i)
        : [active && active.isPg ? active.pgIdx : Math.min(Core.game.act, Core.game.pl.length - 1)],
    firstPg = Core.game.pl[attackers[0]],
    cut = text2 =>
      text2
        .replace(/\s*[+-]\s*\d.*$/, '')
        .replace(/\s+al colpire.*$/i, '')
        .trim();
  let weaponIdx = free.findIndex(item => firstPg && Engine.matchAttack(firstPg, cut(item.x), true) >= 0);
  if (weaponIdx < 0) weaponIdx = free.findIndex(item => Engine.isWeaponName(item.x));
  if (weaponIdx < 0) weaponIdx = 0;
  const weaponName = cut(free[weaponIdx] ? free[weaponIdx].x : '');
  if (!text) {
    const candidates = free.filter((item, i) => i !== weaponIdx && looksLikeName(item.x) && !Engine.isWeaponName(item.x));
    if (candidates.length) text = candidates[candidates.length - 1].x;
  }
  const hold = !Engine.dryRun && !Engine.combatLive() && (Core.game.combat.active || Engine.msgHasInitiative || Engine.startsFight(text));
  if (hold) {
    if (!Core.game.combat.active) {
      Core.game.combat = Core.newCombat();
      Core.game.combat.active = true;
    }
    if (text && !Engine.heldFoes.includes(text)) Engine.heldFoes.push(text);
  }
  for (const pgIdx of attackers) {
    if (!Core.game.pl[pgIdx]) continue;
    Engine.ensureWeapon(Core.game.pl[pgIdx], weaponName);
    const card = { k: 'att', w: pgIdx, at: weaponName, ca: args.ca, adv: args.adv, ...(text ? { tg: text } : {}) };
    if (hold) {
      card.id = newId();
      Core.game.combat.held = (Core.game.combat.held || []).filter(heldCard => heldCard.w !== pgIdx);
      Core.game.combat.held.push(card);
      continue;
    }
    if (active && active.isPg && active.pgIdx === pgIdx) {
      const turnKey = Core.game.id + ':' + Core.game.combat.round + ':' + Core.game.combat.turnIdx;
      if (Engine.turnAttacks.k !== turnKey) Engine.turnAttacks = { k: turnKey, n: 0 };
      Engine.turnAttacks.n++;
      if (Engine.turnAttacks.n > Engine.attacksPerTurn(Core.game.pl[pgIdx]) + 1) card.over = true;
    }
    Engine.addCard(card);
  }
  if (hold) {
    const who_ = attackers
      .filter(pgIdx => Core.game.pl[pgIdx])
      .map(Core.pgName)
      .join(', ');
    if (!Engine.msgHasInitiative && !Core.game.pend.some(card => card.k === 'ini')) Engine.addCard({ k: 'ini', w: -1 });
    UI.logSystem(
      `⚔ Inizia un combattimento${text ? ' contro ' + text : ''}: prima si tira l'iniziativa. L'attacco di ${who_} verrà tirato al suo turno.`
    );
  }
  return false;
};
/* danni che un personaggio subisce (anche autoinflitti): vanno in [PF], non in [DADI] */
const SELF_DAMAGE_RE =
  /autoinfli|autolesion|subit|subisce|su se stess|a se stess|sanguinament|emorragi|si ferisce|ferirsi/;
TAG_HANDLERS.DADI = async raw => {
  const diceText = Engine.findFormula(raw),
    formula = diceText && Engine.parseFormula(diceText);
  if (!formula) return false;
  const args = parseTagArgs(raw),
    others = args.items.filter(item => item.w < 0 && !Engine.findFormula(item.x)).map(item => item.x);
  if (args.who.length && SELF_DAMAGE_RE.test(normText(raw))) {
    if (Engine.dryRun) return false;
    const withPf = new Set(currentTags.filter(tag => tag[0] === 'PF').flatMap(tag => parseTagArgs(tag[1]).who));
    let need = false;
    for (const pgIdx of args.who) {
      if (withPf.has(pgIdx)) {
        UI.logSystem(`${Core.pgName(pgIdx)}: il danno subito è già applicato con [PF], il tiro ${diceText} viene ignorato.`);
        need = true;
      } else if (await TAG_HANDLERS.PF(`${Core.pgName(pgIdx)}, -${diceText}`, [])) need = true;
    }
    return need;
  }
  let npc = null;
  if (
    !args.who.length &&
    !args.all &&
    others.length >= 2 &&
    looksLikeName(others[others.length - 1]) &&
    Engine.isKnownFoe(others[others.length - 1])
  )
    npc = others.pop();
  const why = others[0] || 'Tiro';
  if (npc) {
    if (Engine.dryRun) return false;
    await Engine.npcRoll(npc, why, formula, args.crit, args.cd);
    return true;
  }
  for (const pgIdx of tagTargets(args)) Engine.addCard({ k: 'dadi', w: pgIdx, f: diceText, why, crit: args.crit });
  return false;
};
TAG_HANDLERS.DANNO = async raw => {
  const args = parseTagArgs(raw),
    pgIdx = tagTargets(args)[0],
    character = Core.game.pl[pgIdx];
  const weaponItem =
    character && args.items.find(weaponItem2 => weaponItem2.w < 0 && Engine.matchAttack(character, weaponItem2.x, true) >= 0);
  if (weaponItem && !args.all) {
    Engine.addCard({ k: 'dan', w: pgIdx, ai: Engine.matchAttack(character, weaponItem.x, true), crit: args.crit, nc: true });
    return false;
  }
  return TAG_HANDLERS.DADI(raw);
};
TAG_HANDLERS.INIZIATIVA = async raw => {
  const args = parseTagArgs(raw || ''),
    others = args.items.filter(item => item.w < 0 && !/^iniziativa$/i.test(item.x) && !/^[+-]?\s*\d+$/.test(item.x));
  if (!args.who.length && !args.all && others.length && looksLikeName(others[0])) {
    if (Engine.dryRun) return false;
    const bonus = Engine.parseBonus(raw);
    await Engine.npcRoll(others[0], 'Iniziativa', Engine.parseFormula('1d20' + (bonus ? (bonus > 0 ? '+' : '') + bonus : '')));
    return true;
  }
  if (args.who.length) args.who.forEach(pgIdx => Engine.addCard({ k: 'ini', w: pgIdx }));
  else Engine.addCard({ k: 'ini', w: -1 });
  return false;
};
TAG_HANDLERS.TS_MORTE = async raw => {
  const args = parseTagArgs(raw || '');
  let feedback = false;
  if (!Engine.dryRun && Engine.combatLive()) return false; /* in combattimento tira il programma, al turno del personaggio */
  for (const pgIdx of tagTargets(args)) {
    const character = Core.game.pl[pgIdx];
    if (character.pf === 0 && character.mF < 3 && character.mS < 3) Engine.addCard({ k: 'morte', w: pgIdx });
    else if (!Engine.dryRun) {
      feedback = true;
      UI.logSystem(
        character.mF >= 3
          ? `${Core.pgName(pgIdx)} è morto: nessun tiro contro la morte.`
          : character.pf > 0
            ? `${Core.pgName(pgIdx)} ha ${character.pf}/${character.pfmax} PF: è cosciente e può agire. Il tiro contro la morte spetta solo a chi è a 0 PF, quindi non c'è nessun tiro. Correggi la narrazione: ${Core.pgName(pgIdx)} non è privo di sensi.`
            : `${Core.pgName(pgIdx)} è a 0 PF ma stabile: nessun tiro contro la morte.`
      );
    }
  }
  return feedback;
};
TAG_HANDLERS.TIRO = async raw => {
  const normalized = normText(raw);
  if (Engine.findFormula(raw)) return TAG_HANDLERS.DADI(raw);
  if (/iniziativa/.test(normalized))
    return TAG_HANDLERS.INIZIATIVA(raw.replace(/iniziativa/gi, '').replace(/c\.?d\.?\s*:?\s*\d+/gi, ''));
  if (/attacc|colpir/.test(normalized))
    return TAG_HANDLERS.ATTACCO(raw.replace(/(^|[^a-z])c\.?d\.?(?=\s*:?\s*\d)/i, '$1CA'));
  if (/salvezza/.test(normalized)) return TAG_HANDLERS.TS(raw.replace(/tiro salvezza|salvezza/gi, ''));
  return TAG_HANDLERS.PROVA(raw);
};
TAG_HANDLERS.PNG_ATTACCO = async raw => {
  const diceText = Engine.findFormula(raw),
    formula = diceText && Engine.parseFormula(diceText),
    parts = raw
      .split(/[,;|]/)
      .map(die => die.trim())
      .filter(Boolean);
  const bon = Engine.parseBonus(
    (diceText ? raw.replace(diceText, ' ') : raw).replace(/(^|[^a-z])c\.?[ad]\.?\s*:?\s*\d+/gi, ' ')
  );
  const args = parseTagArgs(raw),
    tgt = args.who.length ? args.who[0] : -1,
    target = tgt >= 0 ? Core.game.pl[tgt] : null;
  if (target && target.mF >= 3 && !Engine.dryRun) {
    UI.logSystem(
      `${Core.pgName(tgt)} è già morto: l'attacco non ha effetto. Non farlo più attaccare: narra le conseguenze e, se non resta nessun altro personaggio in piedi, chiudi la scena.`
    );
    return true;
  }
  const names = parts.filter(
    die =>
      !(diceText && die.includes(diceText)) &&
      !/^[+-]?\s*\d/.test(die) &&
      findPgIndex(die) < 0 &&
      !/^(c\.?[ad]\.?\s*\d|con |vantaggio|svantaggio)/i.test(die)
  );
  const who = names[0] || 'Nemico',
    weap = names[1] || 'attacco';
  Engine.foeJoinsCombat(who);
  const typ = diceText ? (parts.find(die => die.includes(diceText)) || '').replace(diceText, '').trim() : '',
    attackBonus = bon ?? 3;
  let adv = args.adv;
  if (target)
    adv = Engine.combineAdvantage(adv, {
      a: ['Accecato', 'Paralizzato', 'Pietrificato', 'Stordito', 'Privo di sensi', 'Trattenuto'].some(condition =>
        target.cond.includes(condition)
      ),
      d: target.cond.includes('Invisibile')
    });
  const d20Roll = Engine.rollD20(adv),
    total = d20Roll.v + attackBonus,
    crit = d20Roll.v === 20,
    natOne = d20Roll.v === 1,
    targetAc = target ? Engine.armorClass(target) : args.ca,
    hit = !natOne && (crit || (targetAc != null && total >= targetAc));
  const autoCrit =
      !!target &&
      hit &&
      !crit &&
      ['Privo di sensi', 'Paralizzato'].some(condition => target.cond.includes(condition)) &&
      !/arco|balestr|dard|freccia|frecce|fionda|raggio|incantesim|sparo|giavellott|lancio|sputo/i.test(
        weap + ' ' + typ
      ),
    isCrit = crit || autoCrit; /* colpo ravvicinato su bersaglio privo di sensi o paralizzato = critico */
  let txt = `${who} · ${weap}${target ? ' contro ' + Core.pgName(tgt) : ''}: ${d20Roll.txt} ${signedSpaced(attackBonus)}${bon == null ? ' (bonus non indicato)' : ''} = ${total}${targetAc != null && !crit && !natOne ? ' contro CA ' + targetAc : ''} → ${natOne ? 'MANCATO (1 naturale)' : crit ? 'COLPO CRITICO' : targetAc == null ? 'esito a giudizio del Narratore' : hit ? (autoCrit ? 'COLPITO · critico automatico (bersaglio privo di sensi o paralizzato, a distanza ravvicinata)' : 'COLPITO') : 'MANCATO'}`;
  await Engine.showDice(
    Engine.d20Faces(d20Roll),
    `${who} · ${weap}`,
    natOne ? 'mancato' : crit ? 'critico!' : hit ? 'colpito' : targetAc == null ? String(total) : 'mancato',
    true
  );
  if (hit && formula) {
    const damageRoll = Engine.rollFormula(formula, isCrit),
      dmg = Math.max(0, damageRoll.t);
    txt += `. Danni ${Engine.rollText(formula, damageRoll, isCrit).replace(/= -?\d+$/, '= ' + dmg)}${typ ? ' ' + typ : ''}`;
    await Engine.showDice(
      damageRoll.r.map(die => ({ s: die.s, v: Math.abs(die.v) })),
      `Danni${target ? ' a ' + Core.pgName(tgt) : ''}`,
      String(dmg),
      true
    );
    if (target) {
      txt += '. ' + Engine.applyHpChange(tgt, -dmg, isCrit);
      Core.game.lastDmg.push({ w: tgt, n: dmg });
    }
  } else if (hit && !formula) txt += '. Danni non indicati: stabiliscili e applicali con [PF].';
  Engine.markActed(who);
  UI.logSystem(txt);
  return true;
};
TAG_HANDLERS.PNG_TIRO = async raw => {
  const parts = raw
      .split(/[,;|]/)
      .map(part => part.trim())
      .filter(Boolean),
    name = parts[0] || 'PNG',
    diceText = Engine.findFormula(raw);
  let formula = diceText && Engine.parseFormula(diceText);
  if (!formula) {
    const bonus = Engine.parseBonus(raw.replace(/c\.?d\.?\s*:?\s*\d+/gi, ''));
    formula = Engine.parseFormula('1d20' + (bonus ? (bonus > 0 ? '+' : '') + bonus : ''));
  }
  const args = parseTagArgs(raw),
    why =
      parts
        .slice(1)
        .find(
          part => !Engine.findFormula(part) && !/^[+-]?\s*\d+$/.test(part) && !/^c\.?d/i.test(part) && !/vantaggio/i.test(part)
        ) || 'tiro';
  if (!/iniziativa/i.test(why)) Engine.foeJoinsCombat(name);
  if (!/iniziativa|salvezza|\bts\b|prova|percezione|furtiv/i.test(why)) Engine.markActed(name);
  await Engine.npcRoll(name, why, formula, args.crit, args.cd, args.adv);
  return true;
};
TAG_HANDLERS.SCONTRO = async raw => {
  const parts = raw
      .split(/[,;|]/)
      .map(part => part.trim())
      .filter(Boolean),
    normalized = normText(parts[0] || '');
  if (/^(fine|termin|conclus|final|chius)/.test(normalized)) {
    if (Core.game.combat.active) Engine.endCombat();
    return false;
  }
  if (/^(rimuov|elimin|togli|esci|fuori)/.test(normalized))
    for (const nme of parts.slice(1)) {
      const i = Core.game.combat.order.findIndex(combatant => !combatant.isPg && normText(combatant.name) === normText(nme));
      if (i >= 0) Engine.removeCombatant(i);
    }
  return false;
};
TAG_HANDLERS.PF = async (raw, prev) => {
  const args = parseTagArgs(raw);
  if (!args.who.length) return false;
  const who = args.who[0],
    character = Core.game.pl[who];
  const set = /(\d{1,3})\s*\/\s*(\d{1,3})/.exec(raw);
  if (set && !/[+-]\s*\d/.test(raw.replace(set[0], ''))) {
    const value = clampInt(set[1], character.pf, 0, character.pfmax),
      delta2 = value - character.pf;
    if (!delta2 || (delta2 < 0 && prev.some(prev2 => prev2.w === who && prev2.n === -delta2))) return false;
    UI.logSystem(Engine.applyHpChange(who, delta2));
    return false;
  }
  const diceText = Engine.findFormula(raw);
  if (diceText) {
    const formula = Engine.parseFormula(diceText);
    if (!formula) return false;
    const before = raw.slice(0, raw.indexOf(diceText)),
      heal = /\+\s*$/.test(before) || /cur|guari|recuper/.test(normText(raw)),
      rolled = Engine.rollFormula(formula);
    await Engine.showDice(
      rolled.r.map(prev2 => ({ s: prev2.s, v: Math.abs(prev2.v) })),
      `${Core.pgName(who)} · ${heal ? 'cure' : 'danni'}`,
      String(rolled.t),
      true
    );
    const value = Math.max(0, rolled.t);
    UI.logSystem(
      `${Core.pgName(who)} · ${heal ? 'cure' : 'danni'}: ${Engine.rollText(formula, rolled)}. ` +
        Engine.applyHpChange(who, heal ? value : -value)
    );
    if (!heal) Core.game.lastDmg.push({ w: who, n: value });
    return true;
  }
  let delta = null;
  const match = /(?:^|[^\w])([+-])\s*(\d{1,3})(?!\d)/.exec(raw);
  if (match) delta = (match[1] === '-' ? -1 : 1) * +match[2];
  else {
    const numMatch = /(\d{1,3})/.exec(raw);
    if (numMatch) {
      if (/dann|perde|ferit/.test(normText(raw))) delta = -numMatch[1];
      else if (/cur|guari|recuper/.test(normText(raw))) delta = +numMatch[1];
    }
  }
  if (!delta) return false;
  if (delta < 0 && prev.some(prev2 => prev2.w === who && prev2.n === -delta)) return false;
  UI.logSystem(Engine.applyHpChange(who, delta));
  if (delta < 0) Core.game.lastDmg.push({ w: who, n: -delta });
  return false;
};
TAG_HANDLERS.PF_TEMP = async raw => {
  const args = parseTagArgs(raw);
  if (!args.who.length) return false;
  const who = args.who[0],
    character = Core.game.pl[who],
    match = /(\d{1,3})/.exec(raw.replace(Core.pgName(who), ''));
  if (!match) return false;
  const amount = +match[1];
  if (amount > character.pft) {
    character.pft = amount;
    UI.logSystem(`${Core.pgName(who)} ottiene ${amount} PF temporanei.`);
  }
  return false;
};
TAG_HANDLERS.SLOT = async raw => {
  const args = parseTagArgs(raw);
  if (!args.who.length) return false;
  const who = args.who[0],
    character = Core.game.pl[who],
    match = /(?:^|[^\d])([1-9])(?!\d)/.exec(raw.replace(Core.pgName(who), ''));
  if (!match) return false;
  const level = +match[1],
    slot = character.slot[level - 1];
  if (slot.u < slot.t) {
    slot.u++;
    UI.logSystem(`${Core.pgName(who)} usa uno slot di ${level}° livello (rimasti ${slot.t - slot.u}/${slot.t}).`);
  } else UI.logSystem(`${Core.pgName(who)} non ha slot di ${level}° livello disponibili (${slot.t - slot.u}/${slot.t}).`);
  return false;
};
TAG_HANDLERS.CONDIZIONE = async raw => {
  const args = parseTagArgs(raw);
  if (!args.who.length) return false;
  const who = args.who[0],
    character = Core.game.pl[who];
  for (const item of args.items) {
    if (item.w >= 0 && normText(item.x) === normText(Core.pgName(who))) continue;
    const normalized = normText(item.x),
      rem = /^\s*-/.test(item.x) || /rimoss|rimuov|termin|non e piu|finisce|svanisce|guarit/.test(normalized);
    if (/esauriment/.test(normalized)) {
      const match = /([+-]?)\s*(\d)/.exec(item.x);
      const delta = match ? (match[1] === '-' ? -1 : 1) * +match[2] : rem ? -1 : 1;
      const esaur = character.esaur;
      character.esaur = Math.max(0, Math.min(6, match && !match[1] ? +match[2] : esaur + delta));
      if (character.esaur !== esaur) UI.logSystem(`${Core.pgName(who)}: esaurimento ${esaur} → ${character.esaur}.`);
      continue;
    }
    const condition = matchCondition(item.x);
    if (!condition) continue;
    if (rem && character.cond.includes(condition)) {
      Engine.removeCondition(character, condition);
      UI.logSystem(`${Core.pgName(who)} non è più ${condition.toLowerCase()}.`);
    } else if (!rem && !character.cond.includes(condition)) {
      Engine.addCondition(character, condition);
      UI.logSystem(`${Core.pgName(who)} ora è ${condition.toLowerCase()}.`);
    }
  }
  return false;
};
TAG_HANDLERS.ISPIRAZIONE = async raw => {
  const args = parseTagArgs(raw);
  if (!args.who.length) return false;
  const who = args.who[0],
    character = Core.game.pl[who],
    off = /-|usa|spende|perde/.test(raw.replace(Core.pgName(who), ''));
  if (off && character.isp) {
    character.isp = false;
    UI.logSystem(`${Core.pgName(who)} usa la sua ispirazione.`);
  } else if (!off && !character.isp) {
    character.isp = true;
    UI.logSystem(`${Core.pgName(who)} ottiene ispirazione.`);
  }
  return false;
};
TAG_HANDLERS.RIPOSO = async raw => {
  if (/lung/.test(normText(raw))) {
    Core.game.pl.forEach(Engine.longRest);
    UI.logSystem(
      'Riposo lungo: PF, slot e tiri contro la morte ripristinati, recuperata metà dei dadi vita, esaurimento ridotto di 1.'
    );
  } else {
    Core.game.pl.forEach(character => {
      if (CLASSES[character.classe]?.t === 'pact') character.slot.forEach(slot => (slot.u = 0));
    });
    UI.logSystem('Riposo breve: ogni personaggio può spendere dadi vita dalla propria scheda.');
  }
  return false;
};
/* mappa tattica: [MAPPA tema="…" w=12 h=10], [ELEMENTO tipo="…" x=0 y=0 w=1 h=1 label="…"],
   [PEDINA id="…" nome="…" fazione="nemico|alleato|pg" x=0 y=0], [MUOVI id="…" x=0 y=0], [RIMUOVI_PEDINA id="…"] */
const MAP_TAG_KINDS = ['MAPPA', 'ELEMENTO', 'PEDINA', 'MUOVI', 'RIMUOVI_PEDINA'];
MAP_TAG_KINDS.forEach(kind => {
  TAG_HANDLERS[kind] = async raw => Engine.mapApplyTag(kind, raw);
});
/* inventario e monete: [OGGETTO azione="aggiungi|rimuovi" nome="…" tipo="…" qty=1 pg="Nome"] e
   [MONETE delta="+15mo" pg="Nome"], anche in forma libera ([OGGETTO: Aria, +2 Pozione di guarigione],
   [MONETE: Aria, -3 ma]); applicati da js/engine/inventory.js */
const INVENTORY_TAG_KINDS = ['OGGETTO', 'MONETE'];
INVENTORY_TAG_KINDS.forEach(kind => {
  TAG_HANDLERS[kind] = async raw => Engine.inventoryApplyTag(kind, raw);
});
let currentTags = []; /* tag del messaggio in elaborazione, per i controlli incrociati tra tag */
async function processNarratorTags(text, dry) {
  Engine.dryRun = !!dry;
  const prev = Core.game.lastDmg || [];
  if (!dry) Core.game.lastDmg = [];
  let need = false;
  const tagRe = tagRegex();
  let tags = [],
    match;
  text = text.replace(/[−–—]/g, '-');
  while ((match = tagRe.exec(text))) if (!isPlaceholderTag(match[2])) tags.push([tagKind(match[1]), match[2] || '']);
  currentTags = tags;
  const mapInitiative = tags.some(tag => tag[0] === 'INIZIATIVA');
  if (!dry) Engine.mapBeginTags();
  Engine.msgHasInitiative = tags.some(tag => tag[0] === 'INIZIATIVA');
  Engine.heldFoes = [];
  if (!dry && Core.game.combat.began && tags.some(tag => tag[0] === 'INIZIATIVA')) {
    const combat = Core.game.combat,
      textNorm = normText(text),
      foes = combat.order.filter(combatant => !combatant.isPg);
    /* a scontro in corso [INIZIATIVA] non lo azzera (rinforzi: entrano con il loro PNG_TIRO); è un nuovo scontro solo se i vecchi nemici non ci sono più */
    if (
      combat.active &&
      foes.some(
        foe =>
          textNorm.includes(normText(foe.name)) ||
          Core.game.world.foes.some(foe2 => foe2.name && Engine.isSameFoe(normText(foe2.name), normText(foe.name))) ||
          Core.game.log.slice(-30).some(entry => entry.r === 'sys' && entry.t.includes(foe.name + ' ·'))
      )
    )
      tags = tags.filter(tag => tag[0] !== 'INIZIATIVA');
    else Core.game.combat = Core.newCombat();
  }
  /* rete di sicurezza: uno scontro che parte con un attacco ma senza iniziativa non viene risolto; il programma la richiede prima */
  if (!dry) {
    const combat = Core.game.combat,
      atk = tags.filter(tag => tag[0] === 'PNG_ATTACCO');
    if (
      atk.length &&
      !combat.began &&
      !Engine.combatLive() &&
      !tags.some(tag => tag[0] === 'INIZIATIVA') &&
      !Core.game.pend.some(card => card.k === 'ini')
    ) {
      const names = [...new Set(atk.map(tag => Engine.npcNameFromTag(tag[1]) || 'Nemico'))];
      tags = tags.filter(tag => tag[0] !== 'PNG_ATTACCO');
      names.forEach(name2 => {
        if (!(
          Core.game.combat.active &&
          Core.game.combat.order.some(combatant => !combatant.isPg && Engine.isSameFoe(normText(combatant.name), normText(name2)))
        ))
          Engine.addToInitiative(name2, Engine.rollD20(0).v, 0, -1);
      });
      Engine.addCard({ k: 'ini', w: -1 });
      UI.logSystem(
        "Lo scontro è iniziato senza iniziativa: il programma la richiede ora. Gli attacchi del Narratore verranno risolti dopo, nell'ordine dei turni."
      );
    }
  }
  try {
    for (const [kind, raw] of tags) {
      if (dry && !PLAYER_TAG_KINDS.includes(kind)) continue;
      try {
        if (await TAG_HANDLERS[kind](raw, prev)) need = true;
      } catch (err) {
        console.warn('tag', kind, err);
      }
    }
  } finally {
    Engine.dryRun = false;
  }
  /* il bersaglio di un attacco che apre lo scontro entra nell'ordine; se il Narratore ha già tirato la sua iniziativa con [PNG_TIRO] resta quella */
  if (!dry) {
    for (const name2 of Engine.heldFoes)
      if (
        Core.game.combat.active &&
        !Core.game.combat.order.some(combatant => !combatant.isPg && Engine.isSameFoe(normText(combatant.name), normText(name2)))
      ) {
        const d20Roll = Engine.rollD20(0);
        Engine.addToInitiative(name2, d20Roll.v, 0, -1);
        UI.logSystem(`${name2} entra nell'ordine di iniziativa con ${d20Roll.v} (d20 senza modificatore).`);
      }
    Engine.heldFoes = [];
  }
  /* scontro con soli nemici in ordine (il Narratore ha tirato la loro iniziativa e ha dimenticato [INIZIATIVA]): tocca ai personaggi */
  if (!dry) {
    const combat = Core.game.combat;
    if (
      combat.active &&
      combat.order.length &&
      !combat.order.some(combatant => combatant.isPg) &&
      !Core.game.pend.some(card => card.k === 'ini')
    ) {
      Engine.addCard({ k: 'ini', w: -1 });
      UI.logSystem("Lo scontro è iniziato: tira l'iniziativa dei personaggi.");
    }
  }
  /* mappa tattica: nuova mappa, pedine dei combattenti all'inizio dello scontro, nemici sconfitti */
  if (!dry) {
    try {
      Engine.mapAfterTags(mapInitiative);
    } catch (err) {
      console.warn('mappa', err);
    }
  }
  return need;
}

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, {
  TAG_RE,
  tagRegex,
  PLACEHOLDER_WORDS,
  PLACEHOLDER_HINTS,
  isPlaceholderTag,
  tagKind,
  PLAYER_TAG_KINDS,
  TAG_LABELS,
  ALL_WORDS,
  looksLikeName,
  matchSkill,
  matchAbility,
  matchCondition,
  findPgIndex,
  parseTagArgs,
  tagTargets,
  npcFromTag,
  TAG_HANDLERS,
  MAP_TAG_KINDS,
  INVENTORY_TAG_KINDS,
  requestCheck,
  SELF_DAMAGE_RE,
  processNarratorTags
});
Object.defineProperty(Engine, 'currentTags', {
  get: () => currentTags,
  set: value => {
    currentTags = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
