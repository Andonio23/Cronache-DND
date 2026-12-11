/* =====================================================================================
   CRONACHE — data/dnd-rules.js
   Regole D&D 5e (2014) come dati statici: caratteristiche, abilità, classi, razze, sottorazze,
   background, allineamenti, armature, armi, condizioni (con sinonimi), slot degli incantatori,
   progressione dei trucchetti, abilità e caratteristiche per classe, incantesimi predefiniti.
   Pubblica tutto in window.Cronache.Data (stessi nomi delle costanti del file originale).
   Dipendenze di caricamento: dopo js/core/namespace.js
   Il corpo del file NON è indentato di proposito: le stringhe multilinea (prompt) devono restare identiche al carattere.
   ===================================================================================== */
(function (C) {
'use strict';
/* ----- abilità, competenze, classi, razze, background, equipaggiamento, condizioni, slot ----- */
/* ================= regole D&D 5e (2014) ================= */
const ABILITIES = ['FOR', 'DES', 'COS', 'INT', 'SAG', 'CAR'];
const ABILITY_NAMES = {
  FOR: 'Forza',
  DES: 'Destrezza',
  COS: 'Costituzione',
  INT: 'Intelligenza',
  SAG: 'Saggezza',
  CAR: 'Carisma'
};
const ABILITY_SYNONYMS = {
  FOR: ['forza', 'for', 'str', 'strength'],
  DES: ['destrezza', 'des', 'dex', 'dexterity'],
  COS: ['costituzione', 'cos', 'constitution'],
  INT: ['intelligenza', 'int', 'intelligence'],
  SAG: ['saggezza', 'sag', 'wis', 'wisdom'],
  CAR: ['carisma', 'car', 'cha', 'charisma']
};
const SKILLS = [
  ['acrobazia', 'Acrobazia', 'DES', ['acrobazi', 'acrobatics', 'equilibrio']],
  ['addestrare', 'Addestrare Animali', 'SAG', ['addestra', 'animal handling']],
  ['arcano', 'Arcano', 'INT', ['arcano', 'arcana', 'arcani']],
  ['atletica', 'Atletica', 'FOR', ['atletica', 'athletics']],
  ['furtivita', 'Furtività', 'DES', ['furtiv', 'stealth', 'nascondersi']],
  ['indagare', 'Indagare', 'INT', ['indaga', 'indagine', 'investiga', 'investigation']],
  ['inganno', 'Inganno', 'CAR', ['inganno', 'ingannare', 'deception', 'mentire']],
  ['intimidire', 'Intimidire', 'CAR', ['intimid']],
  ['intrattenere', 'Intrattenere', 'CAR', ['intratten', 'esibizione', 'performance']],
  ['intuizione', 'Intuizione', 'SAG', ['intuizione', 'insight']],
  ['medicina', 'Medicina', 'SAG', ['medicina', 'medicine']],
  ['natura', 'Natura', 'INT', ['natura', 'nature']],
  ['percezione', 'Percezione', 'SAG', ['percezione', 'perception']],
  ['persuasione', 'Persuasione', 'CAR', ['persuasione', 'persuadere', 'persuasion']],
  ['rapidita', 'Rapidità di Mano', 'DES', ['rapidita', 'sleight', 'borseggi']],
  ['religione', 'Religione', 'INT', ['religione', 'religion']],
  ['sopravvivenza', 'Sopravvivenza', 'SAG', ['sopravvivenza', 'survival']],
  ['storia', 'Storia', 'INT', ['storia', 'history']]
];
const SKILL_BY_ID = Object.fromEntries(SKILLS.map(skill => [skill[0], skill]));
const CLASSES = {
  Barbaro: {
    d: 12,
    ts: ['FOR', 'COS'],
    inc: '',
    sk: 2,
    arm: 'Armature leggere e medie, scudi',
    armi: 'Armi semplici e da guerra'
  },
  Bardo: {
    d: 8,
    ts: ['DES', 'CAR'],
    inc: 'CAR',
    t: 'full',
    sk: 3,
    arm: 'Armature leggere',
    armi: 'Armi semplici, balestre a mano, spade lunghe, stocchi, spade corte'
  },
  Chierico: {
    d: 8,
    ts: ['SAG', 'CAR'],
    inc: 'SAG',
    t: 'full',
    sk: 2,
    arm: 'Armature leggere e medie, scudi',
    armi: 'Armi semplici'
  },
  Druido: {
    d: 8,
    ts: ['INT', 'SAG'],
    inc: 'SAG',
    t: 'full',
    sk: 2,
    arm: 'Armature leggere e medie, scudi (non di metallo)',
    armi: 'Randelli, pugnali, dardi, giavellotti, mazze, bastoni ferrati, scimitarre, falcetti, fionde, lance'
  },
  Guerriero: {
    d: 10,
    ts: ['FOR', 'COS'],
    inc: '',
    sk: 2,
    arm: 'Tutte le armature, scudi',
    armi: 'Armi semplici e da guerra'
  },
  Ladro: {
    d: 8,
    ts: ['DES', 'INT'],
    inc: '',
    sk: 4,
    arm: 'Armature leggere',
    armi: 'Armi semplici, balestre a mano, spade lunghe, stocchi, spade corte'
  },
  Mago: {
    d: 6,
    ts: ['INT', 'SAG'],
    inc: 'INT',
    t: 'full',
    sk: 2,
    arm: 'Nessuna',
    armi: 'Pugnali, dardi, fionde, bastoni ferrati, balestre leggere'
  },
  Monaco: { d: 8, ts: ['FOR', 'DES'], inc: '', sk: 2, arm: 'Nessuna', armi: 'Armi semplici, spade corte' },
  Paladino: {
    d: 10,
    ts: ['SAG', 'CAR'],
    inc: 'CAR',
    t: 'half',
    sk: 2,
    arm: 'Tutte le armature, scudi',
    armi: 'Armi semplici e da guerra'
  },
  Ranger: {
    d: 10,
    ts: ['FOR', 'DES'],
    inc: 'SAG',
    t: 'half',
    sk: 3,
    arm: 'Armature leggere e medie, scudi',
    armi: 'Armi semplici e da guerra'
  },
  Stregone: {
    d: 6,
    ts: ['COS', 'CAR'],
    inc: 'CAR',
    t: 'full',
    sk: 2,
    arm: 'Nessuna',
    armi: 'Pugnali, dardi, fionde, bastoni ferrati, balestre leggere'
  },
  Warlock: { d: 8, ts: ['SAG', 'CAR'], inc: 'CAR', t: 'pact', sk: 2, arm: 'Armature leggere', armi: 'Armi semplici' }
};
const RACES = {
  Umano: { v: '9 m', b: '+1 a tutte le caratteristiche', tr: 'Linguaggi: Comune e un linguaggio a scelta.' },
  Nano: {
    v: '7,5 m',
    b: 'COS +2 (Nano delle colline: SAG +1; Nano delle montagne: FOR +2)',
    tr: 'Scurovisione 18 m; Resilienza nanica (vantaggio ai TS contro veleno, resistenza ai danni da veleno); Esperto di pietre; addestramento nelle armi naniche.'
  },
  Elfo: {
    v: '9 m',
    b: 'DES +2 (Alto elfo: INT +1; Elfo dei boschi: SAG +1)',
    tr: "Scurovisione 18 m; Sensi acuti (competenza in Percezione); Retaggio fatato (vantaggio ai TS contro l'essere affascinato, immune al sonno magico); Trance."
  },
  Halfling: {
    v: '7,5 m',
    b: 'DES +2 (Piedelesto: CAR +1; Tozzo: COS +1)',
    tr: "Fortunato (ritira gli 1 naturali su attacchi, prove e TS); Coraggioso (vantaggio ai TS contro l'essere spaventato); Agilità halfling."
  },
  Dragonide: {
    v: '9 m',
    b: 'FOR +2, CAR +1',
    tr: 'Discendenza draconica; Arma a soffio (TS con CD 8 + COS + competenza, 2d6 al 1° livello); resistenza al tipo di danno della discendenza.'
  },
  Gnomo: {
    v: '7,5 m',
    b: 'INT +2',
    tr: 'Scurovisione 18 m; Astuzia gnomesca (vantaggio ai TS di INT, SAG e CAR contro la magia).'
  },
  Mezzelfo: {
    v: '9 m',
    b: 'CAR +2 e +1 a due caratteristiche a scelta',
    tr: 'Scurovisione 18 m; Retaggio fatato; Versatilità nelle abilità (competenza in due abilità a scelta).'
  },
  Mezzorco: {
    v: '9 m',
    b: 'FOR +2, COS +1',
    tr: 'Scurovisione 18 m; Minaccioso (competenza in Intimidire); Tenacia implacabile (una volta per riposo lungo resta a 1 PF invece di scendere a 0); Attacchi selvaggi (un dado di danno in più sui critici in mischia).'
  },
  Tiefling: {
    v: '9 m',
    b: 'CAR +2, INT +1',
    tr: 'Scurovisione 18 m; Resistenza infernale (resistenza ai danni da fuoco); Eredità infernale (Taumaturgia; Intimorire infernale al 3° livello; Oscurità al 5°).'
  }
};
const BACKGROUNDS = {
  Accolito: ['intuizione', 'religione'],
  'Artigiano di gilda': ['intuizione', 'persuasione'],
  Ciarlatano: ['inganno', 'rapidita'],
  Criminale: ['inganno', 'furtivita'],
  Eremita: ['medicina', 'religione'],
  'Eroe popolare': ['addestrare', 'sopravvivenza'],
  Forestiero: ['atletica', 'sopravvivenza'],
  Intrattenitore: ['acrobazia', 'intrattenere'],
  Marinaio: ['atletica', 'percezione'],
  Monello: ['rapidita', 'furtivita'],
  Nobile: ['storia', 'persuasione'],
  Saggio: ['arcano', 'storia'],
  Soldato: ['atletica', 'intimidire']
};
const ALIGNMENTS = [
  'Legale buono',
  'Neutrale buono',
  'Caotico buono',
  'Legale neutrale',
  'Neutrale',
  'Caotico neutrale',
  'Legale malvagio',
  'Neutrale malvagio',
  'Caotico malvagio'
];
/* [nome, base, max DES, svantaggio Furtività, caratteristica extra] */
const ARMORS = {
  nessuna: ['Nessuna armatura (10 + DES)', 10, 99, 0],
  imbottita: ['Imbottita (leggera)', 11, 99, 1],
  cuoio: ['Cuoio (leggera)', 11, 99, 0],
  borchiato: ['Cuoio borchiato (leggera)', 12, 99, 0],
  pelle: ['Pelle (media)', 12, 2, 0],
  giaco: ['Giaco di maglia (media)', 13, 2, 0],
  scaglie: ['Corazza di scaglie (media)', 14, 2, 1],
  piastre: ['Corazza a piastre (media)', 14, 2, 0],
  mezza: ['Mezza armatura (media)', 15, 2, 1],
  anelli: ['Corazza ad anelli (pesante)', 14, 0, 1],
  cotta: ['Cotta di maglia (pesante)', 16, 0, 1],
  strisce: ['Corazza a strisce (pesante)', 17, 0, 1],
  completa: ['Armatura completa (pesante)', 18, 0, 1],
  barb: ['Difesa senza armatura del Barbaro (10 + DES + COS)', 10, 99, 0, 'COS'],
  monk: ['Difesa senza armatura del Monaco (10 + DES + SAG)', 10, 99, 0, 'SAG'],
  magica: ['Armatura magica, incantesimo (13 + DES)', 13, 99, 0]
};
/* [nome, danni, tipo, proprietà, s=semplice g=da guerra, caratteristica, a distanza] */
const WEAPONS = [
  ['Randello', '1d4', 'contundenti', 'Leggera', 's', 'FOR'],
  ['Pugnale', '1d4', 'perforanti', 'Accurata, leggera, lancio (6/18 m)', 's', 'ACC'],
  ['Randello pesante', '1d8', 'contundenti', 'A due mani', 's', 'FOR'],
  ['Ascia', '1d6', 'taglienti', 'Leggera, lancio (6/18 m)', 's', 'FOR'],
  ['Giavellotto', '1d6', 'perforanti', 'Lancio (9/36 m)', 's', 'FOR'],
  ['Martello leggero', '1d4', 'contundenti', 'Leggera, lancio (6/18 m)', 's', 'FOR'],
  ['Mazza', '1d6', 'contundenti', '', 's', 'FOR'],
  ['Bastone ferrato', '1d6', 'contundenti', 'Versatile (1d8)', 's', 'FOR'],
  ['Falcetto', '1d4', 'taglienti', 'Leggera', 's', 'FOR'],
  ['Lancia', '1d6', 'perforanti', 'Lancio (6/18 m), versatile (1d8)', 's', 'FOR'],
  ['Balestra leggera', '1d8', 'perforanti', 'Munizioni (24/96 m), ricarica, a due mani', 's', 'DES', 1],
  ['Dardo', '1d4', 'perforanti', 'Accurata, lancio (6/18 m)', 's', 'ACC', 1],
  ['Arco corto', '1d6', 'perforanti', 'Munizioni (24/96 m), a due mani', 's', 'DES', 1],
  ['Fionda', '1d4', 'contundenti', 'Munizioni (9/36 m)', 's', 'DES', 1],
  ['Ascia da battaglia', '1d8', 'taglienti', 'Versatile (1d10)', 'g', 'FOR'],
  ['Mazzafrusto', '1d8', 'contundenti', '', 'g', 'FOR'],
  ['Falcione', '1d10', 'taglienti', 'Pesante, portata, a due mani', 'g', 'FOR'],
  ['Ascia bipenne', '1d12', 'taglienti', 'Pesante, a due mani', 'g', 'FOR'],
  ['Spadone', '2d6', 'taglienti', 'Pesante, a due mani', 'g', 'FOR'],
  ['Alabarda', '1d10', 'taglienti', 'Pesante, portata, a due mani', 'g', 'FOR'],
  ['Lancia da cavaliere', '1d12', 'perforanti', 'Portata, speciale', 'g', 'FOR'],
  ['Spada lunga', '1d8', 'taglienti', 'Versatile (1d10)', 'g', 'FOR'],
  ['Maglio', '2d6', 'contundenti', 'Pesante, a due mani', 'g', 'FOR'],
  ['Morning star', '1d8', 'perforanti', '', 'g', 'FOR'],
  ['Picca', '1d10', 'perforanti', 'Pesante, portata, a due mani', 'g', 'FOR'],
  ['Stocco', '1d8', 'perforanti', 'Accurata', 'g', 'ACC'],
  ['Scimitarra', '1d6', 'taglienti', 'Accurata, leggera', 'g', 'ACC'],
  ['Spada corta', '1d6', 'perforanti', 'Accurata, leggera', 'g', 'ACC'],
  ['Tridente', '1d6', 'perforanti', 'Lancio (6/18 m), versatile (1d8)', 'g', 'FOR'],
  ['Piccone da guerra', '1d8', 'perforanti', '', 'g', 'FOR'],
  ['Martello da guerra', '1d8', 'contundenti', 'Versatile (1d10)', 'g', 'FOR'],
  ['Frusta', '1d4', 'taglienti', 'Accurata, portata', 'g', 'ACC'],
  ['Cerbottana', '1', 'perforanti', 'Munizioni (7,5/30 m), ricarica', 'g', 'DES', 1],
  ['Balestra a mano', '1d6', 'perforanti', 'Munizioni (9/36 m), leggera, ricarica', 'g', 'DES', 1],
  ['Balestra pesante', '1d10', 'perforanti', 'Munizioni (30/120 m), pesante, ricarica, a due mani', 'g', 'DES', 1],
  ['Arco lungo', '1d8', 'perforanti', 'Munizioni (45/180 m), pesante, a due mani', 'g', 'DES', 1]
];
const CONDITIONS = [
  'Accecato',
  'Affascinato',
  'Afferrato',
  'Assordato',
  'Avvelenato',
  'Incapacitato',
  'Invisibile',
  'Paralizzato',
  'Pietrificato',
  'Privo di sensi',
  'Prono',
  'Spaventato',
  'Stordito',
  'Trattenuto'
];
const CONDITION_SYNONYMS = {
  'privo di sensi': 'Privo di sensi',
  svenut: 'Privo di sensi',
  incoscient: 'Privo di sensi',
  prono: 'Prono',
  'a terra': 'Prono',
  spaventat: 'Spaventato',
  paura: 'Spaventato',
  avvelenat: 'Avvelenato',
  accecat: 'Accecato',
  cieco: 'Accecato',
  affascinat: 'Affascinato',
  afferrat: 'Afferrato',
  assordat: 'Assordato',
  incapacitat: 'Incapacitato',
  invisibil: 'Invisibile',
  paralizzat: 'Paralizzato',
  pietrificat: 'Pietrificato',
  stordit: 'Stordito',
  trattenut: 'Trattenuto',
  immobilizzat: 'Trattenuto'
};
const AUTO_FAIL_CONDITIONS = ['Paralizzato', 'Pietrificato', 'Privo di sensi', 'Stordito'];
const FULL_CASTER_SLOTS = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1]
];
const UNARMED = {
  nome: "Colpo senz'armi",
  tipo: 'mischia',
  car: 'FOR',
  comp: true,
  magia: 0,
  danno: '1',
  tipoD: 'contundenti',
  modD: true,
  prop: ''
};

/* ----- progressione dei trucchetti offensivi ----- */
const SCALING_CANTRIPS =
  /^(dardo di fuoco|raggio di gelo|beffa crudele|produrre fiamma|fiamma sacra|stretta folgorante|tocco gelido|spruzzo velenoso|spruzzo di veleno)$/;
/* i trucchetti offensivi aumentano i dadi di danno al 5°, 11° e 17° livello del personaggio */

/* ----- completamento del personaggio: abilità di classe, caratteristiche primarie, bonus di razza, sottorazze ----- */
const CLASS_SKILLS = {
  Barbaro: ['addestrare', 'atletica', 'intimidire', 'natura', 'percezione', 'sopravvivenza'],
  Chierico: ['storia', 'intuizione', 'medicina', 'persuasione', 'religione'],
  Druido: ['arcano', 'addestrare', 'intuizione', 'medicina', 'natura', 'percezione', 'religione', 'sopravvivenza'],
  Guerriero: [
    'acrobazia',
    'addestrare',
    'atletica',
    'storia',
    'intuizione',
    'intimidire',
    'percezione',
    'sopravvivenza'
  ],
  Ladro: [
    'acrobazia',
    'atletica',
    'inganno',
    'intuizione',
    'intimidire',
    'indagare',
    'percezione',
    'intrattenere',
    'persuasione',
    'rapidita',
    'furtivita'
  ],
  Mago: ['arcano', 'storia', 'intuizione', 'indagare', 'medicina', 'religione'],
  Monaco: ['acrobazia', 'atletica', 'storia', 'intuizione', 'religione', 'furtivita'],
  Paladino: ['atletica', 'intuizione', 'intimidire', 'medicina', 'persuasione', 'religione'],
  Ranger: ['addestrare', 'atletica', 'intuizione', 'indagare', 'natura', 'percezione', 'furtivita', 'sopravvivenza'],
  Stregone: ['arcano', 'inganno', 'intuizione', 'intimidire', 'persuasione', 'religione'],
  Warlock: ['arcano', 'inganno', 'storia', 'intimidire', 'indagare', 'natura', 'religione']
};
const PRIMARY_ABILITIES = {
  Barbaro: ['FOR', 'COS', 'DES', 'SAG', 'CAR', 'INT'],
  Bardo: ['CAR', 'DES', 'COS', 'INT', 'SAG', 'FOR'],
  Chierico: ['SAG', 'COS', 'FOR', 'CAR', 'DES', 'INT'],
  Druido: ['SAG', 'COS', 'DES', 'INT', 'CAR', 'FOR'],
  Guerriero: ['FOR', 'COS', 'DES', 'SAG', 'INT', 'CAR'],
  Ladro: ['DES', 'INT', 'COS', 'CAR', 'SAG', 'FOR'],
  Mago: ['INT', 'COS', 'DES', 'SAG', 'CAR', 'FOR'],
  Monaco: ['DES', 'SAG', 'COS', 'FOR', 'INT', 'CAR'],
  Paladino: ['FOR', 'CAR', 'COS', 'SAG', 'DES', 'INT'],
  Ranger: ['DES', 'SAG', 'COS', 'FOR', 'INT', 'CAR'],
  Stregone: ['CAR', 'COS', 'DES', 'SAG', 'INT', 'FOR'],
  Warlock: ['CAR', 'COS', 'DES', 'SAG', 'INT', 'FOR']
};
const RACE_BONUSES = {
  Umano: { FOR: 1, DES: 1, COS: 1, INT: 1, SAG: 1, CAR: 1 },
  Nano: { COS: 2 },
  Elfo: { DES: 2 },
  Halfling: { DES: 2 },
  Dragonide: { FOR: 2, CAR: 1 },
  Gnomo: { INT: 2 },
  Mezzelfo: { CAR: 2 },
  Mezzorco: { FOR: 2, COS: 1 },
  Tiefling: { CAR: 2, INT: 1 }
};
const SUBRACES = {
  Nano: [
    ['colline', 'Nano delle colline', { SAG: 1 }],
    ['montagn', 'Nano delle montagne', { FOR: 2 }]
  ],
  Elfo: [
    ['alto', 'Alto elfo', { INT: 1 }],
    ['bosch', 'Elfo dei boschi', { SAG: 1 }]
  ],
  Halfling: [
    ['piedelest', 'Halfling piedelesto', { CAR: 1 }],
    ['tozz', 'Halfling tozzo', { COS: 1 }]
  ]
};

/* ----- incantesimi predefiniti per classe (livello 1) ----- */
const DEFAULT_SPELLS = {
  Bardo: ['Beffa crudele, Mano magica', 'Parola guaritrice, Charme su persone, Sussurri dissonanti, Sonno'],
  Chierico: ['Fiamma sacra, Taumaturgia, Guida', 'Cura ferite, Benedizione, Parola guaritrice, Scudo della fede'],
  Druido: ['Druidismo, Produrre fiamma', 'Charme su persone, Bacche benefiche, Onda tonante, Parlare con gli animali'],
  Mago: ['Luce, Mano magica, Dardo di fuoco', 'Armatura magica, Dardo incantato, Scudo, Sonno'],
  Stregone: ['Raggio di gelo, Dardo di fuoco, Mano magica, Illusione minore', 'Dardo incantato, Scudo'],
  Warlock: ['Esplosione occulta, Illusione minore', 'Maleficio, Armatura di Agathys'],
  Paladino: ['', 'Cura ferite, Benedizione, Punire divino'],
  Ranger: ['', 'Marchio del cacciatore, Parlare con gli animali']
};

Object.assign(C.Data, {
  ABILITIES,
  ABILITY_NAMES,
  ABILITY_SYNONYMS,
  SKILLS,
  SKILL_BY_ID,
  CLASSES,
  RACES,
  BACKGROUNDS,
  ALIGNMENTS,
  ARMORS,
  WEAPONS,
  CONDITIONS,
  CONDITION_SYNONYMS,
  AUTO_FAIL_CONDITIONS,
  FULL_CASTER_SLOTS,
  UNARMED,
  SCALING_CANTRIPS,
  CLASS_SKILLS,
  PRIMARY_ABILITIES,
  RACE_BONUSES,
  SUBRACES,
  DEFAULT_SPELLS
});
})(window.Cronache);
