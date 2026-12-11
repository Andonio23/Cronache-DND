/* =====================================================================================
   CRONACHE — js/engine/rules.js
   Calcoli della scheda
   Modificatori, bonus di competenza, totali di abilità, tiri salvezza, iniziativa, PF medi ed
   etichette della scheda.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { Data, Engine } = C;
const { CLASSES, SKILL_BY_ID } = Data;


/* ================= calcoli della scheda ================= */
const abilityMod = score => Math.floor((score - 10) / 2);
const profBonus = character => 2 + Math.floor((character.livello - 1) / 4);
const hasJackOfAllTrades = character => character.classe === 'Bardo' && character.livello >= 2;
const skillTotal = (character, skillId) => {
  const skill = SKILL_BY_ID[skillId],
    prof = profBonus(character),
    rank = character.ab[skillId];
  return (
    abilityMod(character.car[skill[2]]) +
    (rank === 2 ? 2 * prof : rank === 1 ? prof : hasJackOfAllTrades(character) ? Math.floor(prof / 2) : 0)
  );
};
const abilityCheckTotal = (character, ability) =>
  abilityMod(character.car[ability]) + (hasJackOfAllTrades(character) ? Math.floor(profBonus(character) / 2) : 0);
const saveTotal = (character, ability) =>
  abilityMod(character.car[ability]) + (character.ts[ability] ? profBonus(character) : 0);
const initiativeTotal = character =>
  abilityMod(character.car.DES) +
  (hasJackOfAllTrades(character) ? Math.floor(profBonus(character) / 2) : 0) +
  character.iniBonus;
function averageHp(character) {
  const classInfo = CLASSES[character.classe]?.d || 8,
    mod = abilityMod(character.car.COS);
  let value = Math.max(1, classInfo + mod);
  for (let i = 2; i <= character.livello; i++) value += Math.max(1, classInfo / 2 + 1 + mod);
  return value;
}
const raceLabel = character => (character.razza === 'Altra' ? character.razzaAlt : character.razza),
  classLabel = character => (character.classe === 'Altro' ? character.classeAlt : character.classe),
  backgroundLabel = character => (character.background === 'Altro' ? character.bgAlt : character.background);
const pgSubtitle = character =>
  [raceLabel(character), classLabel(character) && classLabel(character) + ' liv. ' + character.livello]
    .filter(Boolean)
    .join(' · ') || 'Scheda da completare';

/* ----- esportazione nel namespace ----- */
Object.assign(Engine, {
  abilityMod,
  profBonus,
  hasJackOfAllTrades,
  skillTotal,
  abilityCheckTotal,
  saveTotal,
  initiativeTotal,
  averageHp,
  raceLabel,
  classLabel,
  backgroundLabel,
  pgSubtitle
});
})(window.Cronache);
