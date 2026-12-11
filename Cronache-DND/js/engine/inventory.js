/* =====================================================================================
   CRONACHE — js/engine/inventory.js
   Inventario, equipaggiamento, monete e riposi
   Oggetti della scheda (armi, armature, scudi, consumabili, oggetti vari) con peso e ingombro
   (Manuale del Giocatore: capacità di trasporto = Forza × 7,5 kg; regola variante dell'ingombro),
   monete (mr, ma, me, mo, mp) con resto automatico, "Equipaggia / Rimuovi" che aggiorna CA
   (armatura, scudo, bonus magici) e attacchi (bonus di attacco e danni) della scheda, consumabili
   (pozioni di guarigione, razioni, pergamene), Riposo breve (Dadi Vita) e Riposo lungo.
   Tag del Narratore applicati qui (riconosciuti in js/engine/tag-parser.js):
     [OGGETTO azione="aggiungi|rimuovi" nome="…" tipo="…" qty=1 pg="Nome"]  e forma libera
     [OGGETTO: Aria, +2 Pozione di guarigione];
     [MONETE delta="+15mo" pg="Nome"]  e forma libera [MONETE: Aria, +15 mo, -3 ma].
   Nessun import/export: pubblica in window.Cronache.Engine e window.Cronache.Data.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, UI } = C;
const { ARMORS, CLASSES, WEAPONS } = Data;
const { clampInt, clampNum, clampStr, isNumeric, newId, normText, signedSpaced } = Core;

/* ================= catalogo ================= */
/* pesi in kg (Manuale del Giocatore, edizione italiana) */
const WEAPON_WEIGHTS = {
  Randello: 1, Pugnale: 0.5, 'Randello pesante': 5, Ascia: 1, Giavellotto: 1, 'Martello leggero': 1, Mazza: 2,
  'Bastone ferrato': 2, Falcetto: 1, Lancia: 1.5, 'Balestra leggera': 2.5, Dardo: 0.125, 'Arco corto': 1, Fionda: 0,
  'Ascia da battaglia': 2, Mazzafrusto: 1, Falcione: 3, 'Ascia bipenne': 3.5, Spadone: 3, Alabarda: 3,
  'Lancia da cavaliere': 3, 'Spada lunga': 1.5, Maglio: 5, 'Morning star': 2, Picca: 9, Stocco: 1, Scimitarra: 1.5,
  'Spada corta': 1, Tridente: 2, 'Piccone da guerra': 1, 'Martello da guerra': 1, Frusta: 1.5, Cerbottana: 0.5,
  'Balestra a mano': 1.5, 'Balestra pesante': 9, 'Arco lungo': 1
};
const ARMOR_WEIGHTS = {
  imbottita: 4, cuoio: 5, borchiato: 6.5, pelle: 6, giaco: 10, scaglie: 22.5, piastre: 10, mezza: 20,
  anelli: 20, cotta: 27.5, strisce: 30, completa: 32.5
};
/* Forza minima delle armature pesanti: sotto, la velocità cala di 3 m */
const ARMOR_STRENGTH = { cotta: 13, strisce: 15, completa: 15 };
const ITEM_TYPES = {
  arma: 'Arma',
  armatura: 'Armatura',
  scudo: 'Scudo',
  consumabile: 'Consumabile',
  oggetto: 'Oggetto'
};
const ITEM_ICONS = { arma: '🗡', armatura: '🛡', scudo: '⛨', consumabile: '⚗', oggetto: '✦' };
/* [nome, tipo, peso kg, effetto (formula di cura o danno), nota] */
const CONSUMABLES = [
  ['Pozione di guarigione', 'consumabile', 0.25, 'cura 2d4+2', 'Bevila con un’azione: recuperi 2d4+2 PF.'],
  ['Pozione di guarigione superiore', 'consumabile', 0.25, 'cura 4d4+4', 'Recuperi 4d4+4 PF.'],
  ['Pozione di guarigione maggiore', 'consumabile', 0.25, 'cura 8d4+8', 'Recuperi 8d4+8 PF.'],
  ['Pozione di guarigione suprema', 'consumabile', 0.25, 'cura 10d4+20', 'Recuperi 10d4+20 PF.'],
  ['Razioni (1 giorno)', 'consumabile', 1, 'razione', 'Cibo secco per una giornata.'],
  ['Pergamena di incantesimo', 'consumabile', 0, 'pergamena', 'Lancia l’incantesimo scritto senza spendere slot; poi si sbriciola.'],
  ['Antidoto', 'consumabile', 0.25, '', 'Vantaggio ai tiri salvezza contro il veleno per 1 ora.'],
  ['Acqua santa (ampolla)', 'consumabile', 0.5, 'danni 2d6', '2d6 danni radiosi a un immondo o non morto (attacco a distanza, 6 m).'],
  ['Fuoco dell’alchimista (ampolla)', 'consumabile', 0.5, 'danni 1d4', '1d4 danni da fuoco all’inizio di ogni turno del bersaglio.'],
  ['Olio (ampolla)', 'consumabile', 0.5, '', 'Si può lanciare e incendiare: 5 danni da fuoco.'],
  ['Frecce (20)', 'consumabile', 0.5, '', 'Munizioni per archi.'],
  ['Quadrelli (20)', 'consumabile', 0.75, '', 'Munizioni per balestre.'],
  ['Torcia', 'consumabile', 0.5, '', 'Luce intensa 6 m e fioca per altri 6 m, per 1 ora.']
];
const GEAR = [
  ['Zaino', 2.5], ['Sacco a pelo', 3.5], ['Corda di canapa (15 m)', 5], ['Corda di seta (15 m)', 2.5],
  ['Otre', 2.5], ['Acciarino', 0.5], ['Lanterna schermabile', 1], ['Kit da guaritore', 1.5], ['Arnesi da scasso', 0.5],
  ['Kit da esploratore', 29.5], ['Kit da avventuriero', 21], ['Simbolo sacro', 0.5], ['Focus arcano', 1],
  ['Borsa per componenti', 1], ['Libro degli incantesimi', 1.5], ['Rampino', 2], ['Piede di porco', 2.5],
  ['Abiti da viaggiatore', 2], ['Mantello', 2], ['Specchio d’acciaio', 0.25], ['Pala', 2.5], ['Tenda (2 persone)', 10]
];
const ITEM_CATALOG = [
  ...WEAPONS.map(weapon => ({ nome: weapon[0], tipo: 'arma', peso: WEAPON_WEIGHTS[weapon[0]] ?? 1, ref: weapon[0] })),
  ...Object.keys(ARMOR_WEIGHTS).map(key => ({
    nome: ARMORS[key][0].replace(/\s*\(.*\)$/, ''),
    tipo: 'armatura',
    peso: ARMOR_WEIGHTS[key],
    ref: key
  })),
  { nome: 'Scudo', tipo: 'scudo', peso: 3, ref: 'scudo' },
  ...CONSUMABLES.map(item => ({ nome: item[0], tipo: item[1], peso: item[2], eff: item[3], note: item[4] })),
  ...GEAR.map(item => ({ nome: item[0], tipo: 'oggetto', peso: item[1] }))
];
const COINS = [
  ['mr', 1, 'rame'],
  ['ma', 10, 'argento'],
  ['me', 50, 'electrum'],
  ['mo', 100, 'oro'],
  ['mp', 1000, 'platino']
];
const COIN_KEYS = COINS.map(coin => coin[0]);

/* ================= modello e pulizia ================= */
const ITEM_TYPE_WORDS = [
  [/^(arm[ai]|weapon|spad|ascia|arco|balestr|pugnal|martell|lanci)/, 'arma'],
  [/^(armatur|armor|corazz|cotta|giaco)/, 'armatura'],
  [/^(scud|shield)/, 'scudo'],
  [/^(consumab|pozion|razion|pergamen|munizion|frecc|quadrell|cibo|elisir|veleno|antidot)/, 'consumabile'],
  [/^(oggett|altro|tesor|gemm|attrezz|equip|item|strument|chiav|mappa|lettera)/, 'oggetto']
];
function itemType(value, fallback = 'oggetto') {
  const normalized = normText(value);
  if (Object.hasOwn(ITEM_TYPES, normalized)) return normalized;
  for (const [re, kind] of ITEM_TYPE_WORDS) if (re.test(normalized)) return kind;
  return fallback;
}
const ARTICLE_RE = /^(un|una|uno|il|lo|la|i|gli|le|l|dei|delle|degli|del|della|dello)\s+/;
const stripArticle = text => normText(text).replace(ARTICLE_RE, '');
/* sinonimi comuni → nome del catalogo */
const ITEM_ALIASES = [
  [/^razion/, 'Razioni (1 giorno)'],
  [/^(frecc)/, 'Frecce (20)'],
  [/^(quadrell)/, 'Quadrelli (20)'],
  [/^pozion[ei] (di )?cura$|^pozion[ei]$/, 'Pozione di guarigione'],
  [/^corda$/, 'Corda di canapa (15 m)'],
  [/^torc/, 'Torcia'],
  [/^pergamen/, 'Pergamena di incantesimo']
];
function findCatalog(name) {
  const normalized = stripArticle(name);
  if (!normalized) return null;
  const exact = ITEM_CATALOG.find(item => normText(item.nome) === normalized);
  if (exact) return exact;
  const alias = ITEM_ALIASES.find(entry => entry[0].test(normalized));
  if (alias && !/ di guarigione /.test(' ' + normalized + ' ')) return ITEM_CATALOG.find(item => item.nome === alias[1]);
  /* il nome del catalogo è contenuto nel testo: vince il più lungo ("pozione di guarigione superiore" prima di "pozione di guarigione") */
  const contained = ITEM_CATALOG.filter(item => {
    const itemNorm = normText(item.nome).replace(/ \d+ m$| \d+$| 1 giorno$/, '');
    return new RegExp('(^| )' + itemNorm + '( |$)').test(normalized);
  }).sort((left, right) => right.nome.length - left.nome.length);
  if (contained[0]) return contained[0];
  /* testo abbreviato ("pozione di guar"): vince il nome più corto che inizia così */
  if (normalized.length >= 5) {
    const prefix = ITEM_CATALOG.filter(item => normText(item.nome).startsWith(normalized)).sort(
      (left, right) => left.nome.length - right.nome.length
    );
    if (prefix[0]) return prefix[0];
  }
  return alias ? ITEM_CATALOG.find(item => item.nome === alias[1]) : null;
}
function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const nome = clampStr(raw.nome, 80).trim();
  if (!nome) return null;
  const tipo = itemType(raw.tipo);
  return {
    id: clampStr(raw.id, 16) || newId(),
    nome,
    tipo,
    qty: clampInt(raw.qty, 1, 0, 9999),
    peso: clampNum(raw.peso, 0, 0, 999),
    eq: raw.eq === true && ['arma', 'armatura', 'scudo', 'oggetto'].includes(tipo),
    ref: clampStr(raw.ref, 60),
    magia: clampInt(raw.magia, 0, -5, 10),
    eff: clampStr(raw.eff, 60),
    note: clampStr(raw.note, 300)
  };
}
const cleanInventory = list =>
  Array.isArray(list)
    ? list
        .slice(0, 120)
        .map(cleanItem)
        .filter(item => item && item.qty > 0)
    : [];
function makeItem(name, tipo, qty, extra = {}) {
  const found = findCatalog(name),
    kind = tipo ? itemType(tipo, found ? found.tipo : 'oggetto') : found ? found.tipo : itemType(name);
  const sameKind = found && found.tipo === kind,
    asked = stripArticle(name),
    catalogNorm = sameKind ? normText(found.nome) : '';
  /* il nome del catalogo vale se il testo è lo stesso oggetto senza aggiunte ("corda di canapa" → "Corda di canapa (15 m)");
     "Spada lunga +1" o "Pugnale del re" restano come scritti */
  const canonical =
    sameKind && (catalogNorm === asked || normText(found.nome.replace(/\s*\(.*\)$/, '')) === asked || (asked.length >= 5 && catalogNorm.startsWith(asked)));
  return cleanItem({
    nome: canonical ? found.nome : clampStr(name, 80).trim(),
    tipo: kind,
    qty: qty ?? 1,
    peso: isNumeric(extra.peso) ? +extra.peso : sameKind ? found.peso : 0,
    ref: sameKind ? found.ref || '' : '',
    magia: extra.magia || magicBonusFromName(name),
    eff: extra.eff || (sameKind ? found.eff || '' : ''),
    note: extra.note || (sameKind ? found.note || '' : '')
  });
}
/* "Spada lunga +1" → bonus magico 1 */
const magicBonusFromName = name => {
  const match = /(?:^|\s)\+([1-3])(?:\s|$)/.exec(String(name || ''));
  return match ? +match[1] : 0;
};

/* ================= peso e ingombro ================= */
const coinCount = character => COIN_KEYS.reduce((sum, key) => sum + (character[key] || 0), 0);
function inventoryWeight(character) {
  const items = (character.inv || []).reduce((sum, item) => sum + item.peso * item.qty, 0);
  return Math.round((items + (coinCount(character) / 50) * 0.5) * 100) / 100;
}
function encumbrance(character) {
  const strength = character.car.FOR,
    weight = inventoryWeight(character),
    capacity = strength * 7.5,
    light = strength * 2.5,
    heavy = strength * 5;
  let level = 0,
    label = 'Carico leggero';
  if (weight > capacity) {
    level = 3;
    label = 'Sovraccarico: velocità 1,5 m';
  } else if (weight > heavy) {
    level = 2;
    label = 'Pesantemente ingombrato: −6 m e svantaggio a prove, attacchi e TS di FOR, DES e COS';
  } else if (weight > light) {
    level = 1;
    label = 'Ingombrato: velocità −3 m';
  }
  const armor = ARMOR_STRENGTH[character.armatura];
  const armorNote = armor && strength < armor ? `Forza ${armor} richiesta dall'armatura: velocità −3 m` : '';
  return { weight, capacity, light, heavy, level, label, armorNote };
}
const kg = value => String(Math.round(value * 100) / 100).replace('.', ',') + ' kg';

/* ================= monete ================= */
const COIN_WORDS = [
  [/^(mp|pp|platino)/, 'mp'],
  [/^(mo|gp|oro|d ?oro|aurei)/, 'mo'],
  [/^(me|ep|electrum)/, 'me'],
  [/^(ma|sp|argento|d ?argento)/, 'ma'],
  [/^(mr|cp|rame|di rame)/, 'mr']
];
const coinKey = word => {
  const normalized = normText(word)
    .replace(/^monet[ae] (d )?/, '')
    .replace(/^pezz[io] (d )?/, '');
  for (const [re, key] of COIN_WORDS) if (re.test(normalized)) return key;
  return null;
};
/* "+15mo -3 ma, 20 monete d'argento" → { mo: 15, ma: 17 } ; senza unità valgono monete d'oro */
function parseCoinDelta(text) {
  const out = {},
    source = String(text || '').replace(/[−–—]/g, '-');
  const re = /([+-])?\s*(\d{1,7})\s*(m[oaerp]\b|[gsecp]p\b|monet[ae]\s+d['’]?\s*\w+|pezz[io]\s+d['’]?\s*\w+|oro\b|argento\b|rame\b|electrum\b|platino\b)?/gi;
  let match,
    found = false,
    sign = 1;
  while ((match = re.exec(source))) {
    if (!match[2]) continue;
    if (match[1]) sign = match[1] === '-' ? -1 : 1;
    const key = match[3] ? coinKey(match[3]) : 'mo';
    if (!key) continue;
    out[key] = (out[key] || 0) + sign * +match[2];
    found = true;
  }
  return found ? out : null;
}
const coinTotal = character => COINS.reduce((sum, [key, value]) => sum + (character[key] || 0) * value, 0);
const coinsText = (delta, signedText) =>
  COINS.slice()
    .reverse()
    .filter(([key]) => delta[key])
    .map(([key]) => (signedText && delta[key] > 0 ? '+' : '') + delta[key] + ' ' + key)
    .join(', ');
/* applica un delta: le spese che superano le monete di quel taglio si pagano con gli altri tagli, con resto */
function applyCoins(character, delta) {
  const positives = {},
    cost = COINS.reduce((sum, [key, value]) => sum + (delta[key] < 0 ? -delta[key] * value : 0), 0);
  COINS.forEach(([key]) => {
    if (delta[key] > 0) positives[key] = delta[key];
  });
  if (cost > coinTotal(character) + COINS.reduce((sum, [key, value]) => sum + (positives[key] || 0) * value, 0))
    return { ok: false, why: 'monete insufficienti' };
  COINS.forEach(([key]) => {
    if (positives[key]) character[key] = Math.min(9999999, character[key] + positives[key]);
  });
  /* prima si paga con lo stesso taglio */
  let debt = 0;
  COINS.forEach(([key, value]) => {
    if (delta[key] < 0) {
      const pay = Math.min(character[key], -delta[key]);
      character[key] -= pay;
      debt += (-delta[key] - pay) * value;
    }
  });
  /* poi con i tagli più piccoli, quindi si spezzano quelli più grandi dando il resto */
  for (const [key, value] of COINS) {
    if (debt <= 0) break;
    const use = Math.min(character[key], Math.ceil(debt / value));
    character[key] -= use;
    debt -= use * value;
  }
  if (debt < 0) {
    let change = -debt;
    for (const [key, value] of COINS.slice().reverse()) {
      if (key === 'me' || key === 'mp') continue;
      const coins = Math.floor(change / value);
      character[key] += coins;
      change -= coins * value;
    }
  }
  return { ok: true };
}

/* ================= equipaggiamento ================= */
const defaultArmor = character =>
  character.classe === 'Barbaro' ? 'barb' : character.classe === 'Monaco' ? 'monk' : 'nessuna';
const weaponFor = item => WEAPONS.find(weapon => normText(weapon[0]) === normText(item.ref || item.nome));
/* bonus magici di armatura e scudo indossati: si sommano alla CA calcolata in Engine.armorClass */
const inventoryAcBonus = character =>
  (character.inv || [])
    .filter(item => item.eq && (item.tipo === 'armatura' || item.tipo === 'scudo'))
    .reduce((sum, item) => sum + item.magia, 0);
function equipItem(character, id) {
  const item = (character.inv || []).find(entry => entry.id === id);
  if (!item) return '';
  if (item.tipo === 'consumabile') return '';
  if (item.eq) return unequipItem(character, id);
  if (item.tipo === 'armatura') {
    character.inv.forEach(other => {
      if (other !== item && other.tipo === 'armatura' && other.eq) other.eq = false;
    });
    character.armatura = Object.hasOwn(ARMORS, item.ref) ? item.ref : character.armatura;
    character.caMan = '';
  } else if (item.tipo === 'scudo') {
    character.inv.forEach(other => {
      if (other !== item && other.tipo === 'scudo' && other.eq) other.eq = false;
    });
    character.scudo = true;
    character.caMan = '';
  } else if (item.tipo === 'arma') {
    character.att = character.att.filter(attack => attack.inv !== item.id);
    if (character.att.length >= 20) return 'Limite di 20 attacchi raggiunto: elimina un attacco dalla scheda.';
    const weapon = weaponFor(item);
    /* un attacco già presente con lo stesso nome (scheda compilata a mano) viene collegato all'oggetto */
    const existing = character.att.find(attack => !attack.inv && normText(attack.nome) === normText(item.nome));
    if (existing) {
      existing.inv = item.id;
      existing.magia = item.magia || existing.magia;
    } else
      character.att.push({
        nome: item.nome,
        tipo: weapon ? (weapon[6] ? 'distanza' : 'mischia') : 'mischia',
        car: weapon ? weapon[5] : 'FOR',
        comp: weapon ? Engine.isProficientWith(character, weapon) : true,
        magia: item.magia,
        danno: weapon ? weapon[1] : /^danni\s+/.test(item.eff) ? item.eff.replace(/^danni\s+/, '') : '1d4',
        tipoD: weapon ? weapon[2] : '',
        modD: true,
        prop: weapon ? weapon[3] : item.note.slice(0, 160),
        inv: item.id
      });
  }
  item.eq = true;
  return '';
}
function unequipItem(character, id) {
  const item = (character.inv || []).find(entry => entry.id === id);
  if (!item || !item.eq) return '';
  item.eq = false;
  if (item.tipo === 'armatura' && character.armatura === item.ref) character.armatura = defaultArmor(character);
  if (item.tipo === 'scudo' && !character.inv.some(other => other.tipo === 'scudo' && other.eq)) character.scudo = false;
  if (item.tipo === 'arma') character.att = character.att.filter(attack => attack.inv !== item.id);
  return '';
}
function addItem(character, data) {
  if (!character.inv) character.inv = [];
  const item = cleanItem(data);
  if (!item) return null;
  const same = character.inv.find(
    other => normText(other.nome) === normText(item.nome) && other.tipo === item.tipo && other.magia === item.magia
  );
  if (same) {
    same.qty = Math.min(9999, same.qty + item.qty);
    return same;
  }
  if (character.inv.length >= 120) return null;
  character.inv.push(item);
  return item;
}
/* toglie qty pezzi (tutti se qty manca); se l'oggetto finisce viene anche rimosso dall'equipaggiamento */
function removeItem(character, idOrName, qty) {
  const list = character.inv || [];
  let item = list.find(entry => entry.id === idOrName);
  if (!item) {
    const normalized = stripArticle(idOrName);
    item =
      list.find(entry => normText(entry.nome) === normalized) ||
      list.find(entry => normText(entry.nome).includes(normalized) || normalized.includes(normText(entry.nome)));
  }
  if (!item) return null;
  const taken = Math.min(item.qty, qty == null ? item.qty : qty);
  item.qty -= taken;
  if (item.qty <= 0) {
    unequipItem(character, item.id);
    character.inv = list.filter(entry => entry !== item);
  }
  return { item, taken };
}

/* ================= consumabili ================= */
const healFormula = item => (/^cura\s+(.+)$/.exec(item.eff || '') || [])[1] || '';
/* usa un consumabile del personaggio i (indice in Core.game.pl, oppure -1 fuori dalla partita) */
async function useItem(character, id, pgIdx) {
  const item = (character.inv || []).find(entry => entry.id === id);
  if (!item || item.tipo !== 'consumabile' || item.qty <= 0) return null;
  const who = pgIdx >= 0 ? Core.pgName(pgIdx) : character.nome || 'Il personaggio';
  const formula = healFormula(item);
  let text;
  if (formula && Engine.parseFormula(formula)) {
    const parsed = Engine.parseFormula(formula),
      rolled = Engine.rollFormula(parsed, false);
    await Engine.showDice(
      rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) })),
      item.nome,
      '+' + Math.max(0, rolled.t) + ' PF'
    );
    if (pgIdx >= 0) text = `${who} usa ${item.nome}: ${Engine.rollText(parsed, rolled)} PF. ` + Engine.applyHpChange(pgIdx, Math.max(0, rolled.t));
    else {
      const before = character.pf;
      character.pf = Math.min(character.pfmax, character.pf + Math.max(0, rolled.t));
      text = `${who} usa ${item.nome}: PF ${before} → ${character.pf}/${character.pfmax}.`;
    }
  } else if (item.eff === 'razione') text = `${who} consuma una razione (${item.qty - 1} rimaste).`;
  else if (item.eff === 'pergamena') text = `${who} legge ${item.nome}: la pergamena si sbriciola dopo il lancio.`;
  else text = `${who} usa ${item.nome}${item.qty > 1 ? ` (${item.qty - 1} rimasti)` : ''}.`;
  removeItem(character, item.id, 1);
  return text;
}

/* ================= riposi ================= */
/* Riposo breve: all'inizio gli slot del Patto del Warlock tornano disponibili */
function shortRestStart(character) {
  if (CLASSES[character.classe]?.t === 'pact') character.slot.forEach(slot => (slot.u = 0));
}
/* spende un Dado Vita: d(classe) + mod COS (minimo 0); restituisce { ok, msg, die, value, healed } */
function spendHitDie(character) {
  const die = CLASSES[character.classe]?.d;
  if (!die) return { ok: false, msg: 'Scegli prima la classe: serve per sapere il tipo di dado vita.' };
  if (character.dvSpesi >= character.livello) return { ok: false, msg: 'Nessun dado vita disponibile.' };
  if (character.pf >= character.pfmax) return { ok: false, msg: 'I PF sono già al massimo.' };
  if (character.mF >= 3) return { ok: false, msg: 'Il personaggio è morto.' };
  const value = Engine.rollDie(die),
    conMod = Engine.abilityMod(character.car.COS),
    healed = Math.max(0, value + conMod),
    before = character.pf;
  character.dvSpesi++;
  character.pf = Math.min(character.pfmax, character.pf + healed);
  if (before === 0 && character.pf > 0) {
    Engine.removeCondition(character, 'Privo di sensi');
    character.mS = 0;
    character.mF = 0;
  }
  return {
    ok: true,
    die,
    value,
    healed: character.pf - before,
    msg: `spende un dado vita: d${die} [${value}] ${signedSpaced(conMod)} = ${healed} → PF ${before} → ${character.pf}/${character.pfmax} (dadi vita rimasti ${character.livello - character.dvSpesi}/${character.livello}).`
  };
}
const hitDiceLeft = character => Math.max(0, character.livello - character.dvSpesi);

/* ================= tag del Narratore ================= */
/* attributi chiave="valore" (anche chiave=valore e chiave:'valore'); restituisce anche il testo restante */
function parseAttrs(raw) {
  const attrs = {},
    text = String(raw || '')
      .replace(/[“”«»„]/g, '"')
      .replace(/[‘’]/g, "'");
  const rest = text.replace(/([A-Za-zÀ-ÿ_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,;|"']+))/g, (all, key, a, b, c) => {
    attrs[normText(key).replace(/ /g, '')] = String(a ?? b ?? c ?? '').trim();
    return ' ';
  });
  return { attrs, rest };
}
const ADD_RE = /^(aggiung|ottien|ottenut|trov|ricev|prend|raccogli|acquist|compr|guadagn|add|\+)/,
  REMOVE_RE = /^(rimuov|tolt|togli|perd|consum|usa\b|usat|vend|ced|lasci|spes|spend|regal|dona|distrutt|rott|remove|-)/;
/* destinatari: attributo pg/chi/personaggio, nomi in testa alle parti del tag ("Aria, …" o "Aria perde …"),
   "tutti"; altrimenti chi ha agito per ultimo. Restituisce le parti senza i nomi dei personaggi. */
function tagTargets(attrs, parts) {
  const everyone = () => Core.game.pl.map((_, i) => i);
  const who = [];
  let all = false;
  const named = attrs.pg || attrs.chi || attrs.personaggio || attrs.a || attrs.per || '';
  if (named) {
    if (Engine.ALL_WORDS.includes(normText(named))) all = true;
    else {
      const i = Engine.findPgIndex(named);
      if (i >= 0) who.push(i);
    }
  }
  const rest = parts
    .map(part => {
      const text = part.trim(),
        normalized = normText(text);
      if (Engine.ALL_WORDS.includes(normalized)) {
        all = true;
        return '';
      }
      for (let i = 0; i < Core.game.pl.length; i++) {
        const full = normText(Core.pgName(i)),
          first = full.split(' ')[0];
        for (const candidate of [full, first]) {
          if (candidate.length < 3 || !(normalized === candidate || normalized.startsWith(candidate + ' '))) continue;
          if (!who.includes(i)) who.push(i);
          return text
            .split(/\s+/)
            .slice(candidate.split(' ').length)
            .join(' ');
        }
      }
      return text;
    })
    .filter(Boolean);
  if (all) return { who: everyone(), rest };
  if (who.length) return { who, rest };
  return { who: [clampInt(Core.game.act, 0, 0, Core.game.pl.length - 1)], rest, implicit: true };
}
function parseItemTag(raw) {
  const { attrs, rest } = parseAttrs(raw);
  const parts = rest
    .split(/[,;|]/)
    .map(part => part.trim())
    .filter(Boolean);
  const targets = tagTargets(attrs, parts);
  let action = attrs.azione || attrs.action || attrs.op || '',
    name = attrs.nome || attrs.name || attrs.oggetto || attrs.item || '',
    tipo = attrs.tipo || attrs.type || attrs.categoria || '',
    qty = attrs.qty ?? attrs.quantita ?? attrs.q ?? attrs.n ?? attrs.numero ?? '';
  targets.rest.forEach(part => {
    let text = part;
    const normalized = normText(text);
    if (!action && /^[+-]/.test(text.trim())) action = text.trim()[0] === '-' ? 'rimuovi' : 'aggiungi';
    if (!action && (ADD_RE.test(normalized) || REMOVE_RE.test(normalized))) {
      const word = normalized.split(' ')[0];
      action = REMOVE_RE.test(word) ? 'rimuovi' : 'aggiungi';
      text = text.replace(/^\s*\S+\s*/, '');
      if (!text.trim()) return;
    }
    text = text.replace(/^\s*[+-]\s*/, '');
    const numOnly = /^(\d{1,4})\s*(x|×|pz|pezzi)?$/i.exec(text.trim());
    if (numOnly) {
      if (qty === '') qty = numOnly[1];
      return;
    }
    if (!tipo && Object.hasOwn(ITEM_TYPES, normText(text))) {
      tipo = normText(text);
      return;
    }
    const lead = /^(\d{1,4})\s*(?:x|×)?\s+(.+)$/i.exec(text.trim()) || /^(.+?)\s*(?:x|×)\s*(\d{1,4})$/i.exec(text.trim());
    if (lead && !name) {
      const isFirstNum = /^\d/.test(lead[1]);
      if (qty === '') qty = isFirstNum ? lead[1] : lead[2];
      name = isFirstNum ? lead[2] : lead[1];
      return;
    }
    if (!name) name = text.trim().replace(new RegExp(ARTICLE_RE.source, 'i'), '');
  });
  action = REMOVE_RE.test(normText(action) || '') || normText(action) === 'rimuovi' ? 'rimuovi' : 'aggiungi';
  return {
    action,
    name: clampStr(name, 80).trim(),
    tipo,
    qty: isNumeric(qty) ? clampInt(qty, 1, 1, 9999) : null,
    magia: isNumeric(attrs.magia ?? attrs.bonus) ? clampInt(attrs.magia ?? attrs.bonus, 0, -5, 10) : 0,
    peso: isNumeric(attrs.peso) ? +attrs.peso : null,
    who: targets.who
  };
}
function parseCoinTag(raw) {
  const { attrs, rest } = parseAttrs(raw);
  const parts = rest
    .split(/[,;|]/)
    .map(part => part.trim())
    .filter(Boolean);
  const targets = tagTargets(attrs, parts);
  const source =
    (attrs.delta || attrs.importo || attrs.valore || attrs.monete || attrs.qty || '') +
    ' ' +
    targets.rest.join(' ');
  let text = source;
  if (/\b(perd|spend|pag|cede|dona|sottra|tolt)/.test(normText(source)) && !/[+-]\s*\d/.test(source))
    text = '-' + source.replace(/^[^\d]*/, '');
  return { delta: parseCoinDelta(text), who: targets.who };
}
function inventoryApplyTag(kind, raw) {
  if (!Core.game.started || !Core.game.pl.length) return false;
  if (kind === 'MONETE') {
    const { delta, who } = parseCoinTag(raw);
    if (!delta) return false;
    who.forEach(i => {
      const character = Core.game.pl[i];
      const result = applyCoins(character, delta);
      UI.logSystem(
        result.ok
          ? `${Core.pgName(i)}: ${coinsText(delta, true)} → borsa: ${coinsText(Object.fromEntries(COIN_KEYS.map(key => [key, character[key]]))) || 'vuota'}.`
          : `${Core.pgName(i)} non ha abbastanza monete per ${coinsText(delta, true)} (ha ${coinsText(Object.fromEntries(COIN_KEYS.map(key => [key, character[key]]))) || 'la borsa vuota'}).`
      );
    });
    return false;
  }
  const tag = parseItemTag(raw);
  if (!tag.name) return false;
  tag.who.forEach(i => {
    const character = Core.game.pl[i];
    if (tag.action === 'rimuovi') {
      const removed = removeItem(character, tag.name, tag.qty);
      UI.logSystem(
        removed
          ? `${Core.pgName(i)} perde ${removed.item.nome}${removed.taken > 1 ? ' ×' + removed.taken : ''}${removed.item.qty > 0 ? ` (ne restano ${removed.item.qty})` : ''}.`
          : `${Core.pgName(i)} non ha «${tag.name}» nell'inventario.`
      );
    } else {
      const item = addItem(character, makeItem(tag.name, tag.tipo, tag.qty ?? 1, { magia: tag.magia, peso: tag.peso }));
      if (item)
        UI.logSystem(
          `${Core.pgName(i)} ottiene ${item.nome}${(tag.qty ?? 1) > 1 ? ' ×' + tag.qty : ''} (${ITEM_TYPES[item.tipo].toLowerCase()}${item.peso ? ', ' + kg(item.peso) : ''}): ora nell'inventario${item.qty > 1 ? ' ×' + item.qty : ''}.`
        );
    }
  });
  return false;
}
/* testo dell'inventario per la scheda del Narratore */
function inventorySummary(character) {
  const list = (character.inv || []).map(
    item =>
      `${item.nome}${item.magia ? ' ' + (item.magia > 0 ? '+' : '') + item.magia : ''}${item.qty > 1 ? ' ×' + item.qty : ''}${item.eq ? ' (equipaggiato)' : ''}`
  );
  if (!list.length) return '';
  const enc = encumbrance(character);
  return list.join(', ') + ` — peso ${kg(enc.weight)} su ${kg(enc.capacity)}${enc.level ? ' (' + enc.label.split(':')[0].toLowerCase() + ')' : ''}`;
}
/* importa nell'inventario gli oggetti riconoscibili del vecchio campo di testo "Equipaggiamento" e gli
   oggetti già indossati (armatura, scudo, armi negli attacchi), una sola volta per personaggio (invSeed) */
function seedInventory(character) {
  if (!character || character.invSeed) return false;
  character.invSeed = true;
  if (!Array.isArray(character.inv)) character.inv = [];
  if (character.inv.length) return false;
  if (character.armatura && ARMOR_WEIGHTS[character.armatura]) {
    const item = addItem(character, makeItem(ARMORS[character.armatura][0].replace(/\s*\(.*\)$/, ''), 'armatura', 1));
    if (item) item.eq = true;
  }
  if (character.scudo) {
    const item = addItem(character, makeItem('Scudo', 'scudo', 1));
    if (item) item.eq = true;
  }
  character.att.forEach(attack => {
    const weapon = WEAPONS.find(entry => normText(entry[0]) === normText(attack.nome));
    if (!weapon || attack.inv) return;
    const item = addItem(character, makeItem(weapon[0], 'arma', 1, { magia: attack.magia }));
    if (item) {
      item.eq = true;
      attack.inv = item.id;
    }
  });
  String(character.equip || '')
    .split(/[,;\n]+/)
    .forEach(part => {
      const match = /^\s*(\d{1,3})\s*(?:x|×)?\s+(.+)$/i.exec(part),
        found = findCatalog(match ? match[2] : part);
      if (!found || !['consumabile', 'oggetto'].includes(found.tipo)) return;
      if (character.inv.some(item => item.nome === found.nome)) return;
      addItem(character, makeItem(found.nome, found.tipo, match ? +match[1] : 1));
    });
  return character.inv.length > 0;
}

/* ----- esportazione nel namespace ----- */
Object.assign(Data, {
  ITEM_CATALOG,
  ITEM_TYPES,
  ITEM_ICONS,
  COINS
});
Object.assign(Engine, {
  itemType,
  findCatalog,
  cleanItem,
  cleanInventory,
  makeItem,
  inventoryWeight,
  encumbrance,
  kg,
  parseCoinDelta,
  coinTotal,
  coinsText,
  applyCoins,
  inventoryAcBonus,
  equipItem,
  unequipItem,
  addItem,
  removeItem,
  useItem,
  shortRestStart,
  spendHitDie,
  hitDiceLeft,
  parseItemTag,
  parseCoinTag,
  inventoryApplyTag,
  inventorySummary,
  seedInventory
});
})(window.Cronache);
