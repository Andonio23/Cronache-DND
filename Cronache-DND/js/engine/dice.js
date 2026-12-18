/* =====================================================================================
   CRONACHE — js/engine/dice.js
   Dadi
   Tiri crittografici, d20 con vantaggio/svantaggio e "Fortunato", parsing e tiro delle
   formule, vantaggio da condizioni, animazione e valori del D20.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, Events, Media, UI } = C;
const { ARMORS } = Data;
const { $, normText, prefersReducedMotion, signedSpaced, wait } = Core;


/* ================= dadi ================= */
const rollDie = sides => {
  const words = new Uint32Array(1),
    lim = 4294967296 - (4294967296 % sides);
  do crypto.getRandomValues(words);
  while (words[0] >= lim);
  return 1 + (words[0] % sides);
};
/* lucky = tratto halfling "Fortunato": un 1 naturale sul d20 si ritira e vale il nuovo risultato */
function rollD20(adv, lucky) {
  let rerolled = false;
  const rollOne = () => {
    const value = rollDie(20);
    if (!lucky || value !== 1) return { value, shown: String(value) };
    const again = rollDie(20);
    rerolled = true;
    return { value: again, shown: `1→${again}` };
  };
  const first = rollOne();
  const luckNote = () => (rerolled ? ' (Fortunato: 1 ritirato)' : '');
  if (!adv) return { v: first.value, d: [first.value], txt: `d20 [${first.shown}]${luckNote()}` };
  const second = rollOne(),
    best = adv > 0 ? Math.max(first.value, second.value) : Math.min(first.value, second.value);
  return {
    v: best,
    d: [first.value, second.value],
    txt: `2d20 con ${adv > 0 ? 'vantaggio' : 'svantaggio'} [${first.shown}, ${second.shown}] → ${best}${luckNote()}`
  };
}
const isLucky = character => !!character && character.razza === 'Halfling';
/* razze di taglia Piccola: svantaggio con le armi pesanti */
const isSmall = character => !!character && ['Halfling', 'Gnomo'].includes(character.razza);
const d20Faces = d20Roll =>
  d20Roll.d.map((value, j) => ({ s: 20, v: value, x: d20Roll.d.length > 1 && j !== d20Roll.d.indexOf(d20Roll.v) }));
const FORMULA_RE =
  /(?:^|[^a-zà-ÿ0-9])((?:\d{1,3})?\s?d\s?(?:\d{1,4}|%)(?:\s*[+-]\s*(?:(?:\d{1,3})?\s?d\s?(?:\d{1,4}|%)|\d{1,4}(?![\d]*\s?d)))*)/i;
const findFormula = text => {
  const match = FORMULA_RE.exec(String(text));
  return match ? match[1].trim() : null;
};
function parseFormula(formula) {
  formula = String(formula).toLowerCase().replace(/\s+/g, '').replace(/d%/g, 'd100');
  if (!formula || formula.length > 60) return null;
  const termRe = /([+-]?)(?:(\d{0,3})d(\d{1,4})|(\d{1,4}))/y,
    list = [];
  let constant = 0,
    dice = 0,
    any = false,
    match;
  while (termRe.lastIndex < formula.length) {
    const lastIndex = termRe.lastIndex;
    match = termRe.exec(formula);
    if (!match || termRe.lastIndex === lastIndex) return null;
    if (lastIndex > 0 && !match[1]) return null;
    const sgn = match[1] === '-' ? -1 : 1;
    if (match[3] !== undefined) {
      const count = match[2] === '' ? 1 : +match[2],
        sides = +match[3];
      if (count < 1 || sides < 2 || sides > 1000) return null;
      dice += count;
      list.push({ n: count, s: sides, sgn });
    } else constant += sgn * +match[4];
    any = true;
  }
  return any && dice <= 60 ? { g: list, k: constant } : null;
}
function rollFormula(formula, crit) {
  const list = [];
  let total = formula.k;
  for (const group of formula.g) {
    const count = group.n * (crit ? 2 : 1);
    for (let i = 0; i < count; i++) {
      const value = rollDie(group.s);
      list.push({ s: group.s, v: group.sgn * value });
      total += group.sgn * value;
    }
  }
  return { t: total, r: list };
}
const formulaText = (formula, crit) =>
  formula.g
    .map((group, i) => (group.sgn < 0 ? '-' : i ? '+' : '') + group.n * (crit ? 2 : 1) + 'd' + group.s)
    .join('') || '';
const rollText = (formula, rolled, crit) =>
  `${formulaText(formula, crit)}${formula.g.length ? ' [' + rolled.r.map(die => die.v).join(', ') + ']' : ''}${formula.k ? (formula.g.length ? ' ' : '') + (formula.g.length ? signedSpaced(formula.k) : formula.k) : ''} = ${rolled.t}`;
const DIE_SHAPES = {
  4: '50,8 94,86 6,86',
  6: '14,14 86,14 86,86 14,86',
  8: '50,5 92,50 50,95 8,50',
  10: '50,5 90,38 50,95 10,38',
  12: '50,5 93,37 76,90 24,90 7,37',
  20: '50,4 91,27 91,73 50,96 9,73 9,27',
  100: '32,6 68,6 94,32 94,68 68,94 32,94 6,68 6,32'
};
const OCTAGON_SHAPE = '50,6 80,18 94,50 80,82 50,94 20,82 6,50 20,18';
let rolling = false;
/* info (facoltativo, Fase 10): { natural, mods: [[etichetta, valore]…], total, dc, success, target, okText, koText, pg }
   per la sequenza teatrale dei dadi 3D (js/ui/dice-3d.js): dado → bonus uno alla volta → verdetto */
async function showDice(dice, label, res, fast, info) {
  if (!dice.length) return;
  Events.emit('diceShow', { dice: dice.slice(0, 6).map(die => ({ s: die.s, v: Math.abs(die.v), x: !!die.x })), label, res: res == null ? '' : String(res), info: info || null });
  if (UI.Dice3D && UI.Dice3D.enabled()) {
    rolling = true;
    try {
      await UI.Dice3D.play({ dice, label, res, info, fast, hold: !fast && Core.uiPrefs.dt && !(navigator.webdriver && !window.__realDice) });
    } finally {
      rolling = false;
    }
    return;
  }
  rolling = true;
  const trayEl = $('#tray'),
    red = prefersReducedMotion();
  let off = () => {},
    spin = false;
  try {
    const part = dice.slice(0, 12);
    trayEl.innerHTML = `<div class="dbox"><div class="drow ${part.length === 1 ? 'one' : ''}">${part.map(die => `<div class="die"><svg viewBox="0 0 100 100"><polygon points="${DIE_SHAPES[die.s] || OCTAGON_SHAPE}"/>${die.s === 20 ? '<path d="M50 24L74 66H26Z"/>' : ''}<text x="50" y="61" text-anchor="middle"></text></svg></div>`).join('')}</div>${dice.length > 12 ? `<p class="dl">+${dice.length - 12} dadi</p><br>` : ''}<p class="dl"></p></div>`;
    trayEl.classList.add('on');
    const els = [...trayEl.querySelectorAll('.die')],
      list = els.map(elem => elem.querySelector('text')),
      lab = trayEl.querySelector('.dl:last-child');
    lab.textContent = label;
    els.forEach(elem => elem.classList.add('tumble'));
    const auto = navigator.webdriver && !window.__realDice,
      speed = auto ? 1 : Core.uiPrefs.dz,
      hold = Core.uiPrefs.dt && !auto;
    Media.BardoAudio.roll(part.length, red ? 150 : (fast ? 650 : 1000) * speed);
    /* un tocco (o Invio/Spazio/Esc) salta il rotolamento; con "resta finché non tocchi" un secondo tocco chiude */
    const tap = () => {
      off();
      return new Promise(resolve => {
        const onTap = event => {
          if (event.type === 'keydown' && !['Enter', ' ', 'Escape'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          off();
          resolve();
        };
        off = () => {
          trayEl.removeEventListener('pointerdown', onTap);
          document.removeEventListener('keydown', onTap, true);
          off = () => {};
        };
        trayEl.addEventListener('pointerdown', onTap);
        document.addEventListener('keydown', onTap, true);
      });
    };
    /* numeri che scorrono durante il rotolamento: requestAnimationFrame, al massimo uno ogni 110 ms */
    spin = true;
    let lastSpin = 0;
    const spinFrame = timestamp => {
      if (!spin) return;
      if (timestamp - lastSpin >= 110) {
        lastSpin = timestamp;
        list.forEach((elem, i) => (elem.textContent = 1 + Math.floor(Math.random() * part[i].s)));
      }
      requestAnimationFrame(spinFrame);
    };
    requestAnimationFrame(spinFrame);
    await Promise.race([wait(red ? 150 : (fast ? 650 : 1000) * speed), tap()]);
    spin = false;
    list.forEach((elem, i) => {
      elem.textContent = Math.abs(part[i].v);
      if (String(Math.abs(part[i].v)).length > 2) elem.setAttribute('font-size', '26');
    });
    els.forEach((elem, i) => {
      elem.classList.remove('tumble');
      elem.classList.add('land');
      if (part[i].x) elem.classList.add('drop');
      else if (part[i].s === 20) {
        if (part[i].v === 20) elem.classList.add('crit');
        if (part[i].v === 1) elem.classList.add('fumble');
      }
    });
    Media.BardoAudio.land(part);
    lab.textContent = res ? label + ' · ' + res : label;
    if (hold) {
      trayEl
        .querySelector('.dbox')
        .insertAdjacentHTML('beforeend', '<small class="dhint">Tocca lo schermo per continuare</small>');
      await wait(250);
      await Promise.race([tap(), wait(30000)]);
    } else await Promise.race([wait(red ? 400 : (fast ? 750 : 1150) * speed), tap()]);
  } finally {
    spin = false;
    off();
    trayEl.classList.remove('on');
    trayEl.innerHTML = '';
    rolling = false;
  }
}

/* ================= vantaggio e condizioni ================= */
/* reason: testo del tag (per i tiri salvezza indica la causa, es. "contro paura"); attack: arma usata negli attacchi */
function conditionAdvantage(character, kind, ability, skillId, reason, attack) {
  let advantage = false,
    disadvantage = false;
  const list = [],
    has = condition => character.cond.includes(condition),
    cause = normText(reason || '');
  if (kind === 'att' && attack && isSmall(character) && /pesant/i.test(attack.prop || '')) {
    disadvantage = true;
    list.push('arma pesante per una creatura Piccola');
  }
  if (kind === 'ts' && cause) {
    const race = character.razza;
    const racial =
      race === 'Halfling' && /spavent|paura|terror/.test(cause)
        ? 'Coraggioso'
        : race === 'Nano' && /velen/.test(cause)
          ? 'Resilienza nanica'
          : (race === 'Elfo' || race === 'Mezzelfo') && /affascin|charme|ammali|sonno magico/.test(cause)
            ? 'Retaggio fatato'
            : race === 'Gnomo' && ['INT', 'SAG', 'CAR'].includes(ability) && /magi|incantesim/.test(cause)
              ? 'Astuzia gnomesca'
              : '';
    if (racial) {
      advantage = true;
      list.push(racial);
    }
  }
  if (kind === 'att') {
    ['Accecato', 'Avvelenato', 'Prono', 'Spaventato', 'Trattenuto'].forEach(condition => {
      if (has(condition)) {
        disadvantage = true;
        list.push(condition);
      }
    });
    if (character.esaur >= 3) {
      disadvantage = true;
      list.push('esaurimento ' + character.esaur);
    }
    if (has('Invisibile')) {
      advantage = true;
      list.push('Invisibile');
    }
  }
  if (kind === 'prova' || kind === 'ini') {
    ['Avvelenato', 'Spaventato'].forEach(condition => {
      if (has(condition)) {
        disadvantage = true;
        list.push(condition);
      }
    });
    if (character.esaur >= 1) {
      disadvantage = true;
      list.push('esaurimento ' + character.esaur);
    }
    if (kind === 'prova' && skillId === 'furtivita' && (ARMORS[character.armatura] || [])[3]) {
      disadvantage = true;
      list.push('armatura');
    }
  }
  if (kind === 'ts') {
    if (character.esaur >= 3) {
      disadvantage = true;
      list.push('esaurimento ' + character.esaur);
    }
    if (ability === 'DES' && has('Trattenuto')) {
      disadvantage = true;
      list.push('Trattenuto');
    }
  }
  return { a: advantage, d: disadvantage, w: list };
}
const combineAdvantage = (base, condInfo) => {
  const advantage = base > 0 || condInfo.a,
    disadvantage = base < 0 || condInfo.d;
  return advantage && disadvantage ? 0 : advantage ? 1 : disadvantage ? -1 : 0;
};
const advantageName = adv => (adv > 0 ? 'vantaggio' : adv < 0 ? 'svantaggio' : '');
/* scomposizione di un modificatore per i dadi 3D: caratteristica + il resto (competenza, maestria, bonus) */
const ABILITY_SHORT = { FOR: 'FOR', DES: 'DES', COS: 'COS', INT: 'INT', SAG: 'SAG', CAR: 'CAR' };
function bonusParts(character, ability, total, restLabel) {
  if (!Object.hasOwn(ABILITY_SHORT, ability)) ability = ''; /* ACC / INC degli incantesimi: un solo bonus */
  const base = ability && character && character.car ? Engine.abilityMod(character.car[ability] ?? 10) : 0,
    parts = [];
  if (ability) parts.push([ABILITY_SHORT[ability] || ability, base]);
  const rest = total - (ability ? base : 0);
  if (rest) parts.push([restLabel || 'Bonus', rest]);
  return parts;
}
/* info completo di un tiro di d20 per Engine.showDice */
const d20Info = (character, d20Roll, ability, mod, restLabel, extra = {}) => ({
  natural: d20Roll.v,
  mods: bonusParts(character, ability, mod, restLabel),
  total: d20Roll.v + mod,
  ...extra
});

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, {
  rollDie,
  rollD20,
  isLucky,
  isSmall,
  d20Faces,
  FORMULA_RE,
  findFormula,
  parseFormula,
  rollFormula,
  formulaText,
  rollText,
  DIE_SHAPES,
  OCTAGON_SHAPE,
  showDice,
  conditionAdvantage,
  combineAdvantage,
  advantageName,
  bonusParts,
  d20Info
});
Object.defineProperty(Engine, 'rolling', {
  get: () => rolling,
  set: value => {
    rolling = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
