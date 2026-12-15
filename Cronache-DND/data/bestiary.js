/* =====================================================================================
   CRONACHE — data/bestiary.js
   Bestiario essenziale per gli scontri avviati dalla narrazione del Master: statistiche base di
   creature comuni, quanto basta per pedina, iniziativa e primo attacco; serve anche agli scontri preconfigurati
   delle Campagne Pronte (data/campaigns.js).
   Include materiale tratto dal System Reference Document 5.1 di Wizards of the Coast LLC,
   distribuito con licenza Creative Commons Attribution 4.0 (CC-BY-4.0):
   https://creativecommons.org/licenses/by/4.0/legalcode
   Colonne: nome, forme plurali, CA, PF, mod. Destrezza, attacco, bonus al colpire, danni, taglia
   (quadretti di lato sulla mappa).
   ===================================================================================== */
(function (C) {
'use strict';
const BESTIARY = [
  ['Goblin', ['goblin'], 15, 7, 2, 'Scimitarra', 4, '1d6+2', 1],
  ['Coboldo', ['coboldi'], 12, 5, 2, 'Pugnale', 4, '1d4+2', 1],
  ['Orco', ['orchi'], 13, 15, 1, 'Ascia bipenne', 5, '1d12+3', 1],
  ['Hobgoblin', ['hobgoblin'], 18, 11, 1, 'Spada lunga', 3, '1d8+1', 1],
  ['Bugbear', ['bugbear'], 16, 27, 2, 'Mazzafrusto', 4, '2d8+2', 1],
  ['Gnoll', ['gnoll'], 15, 22, 1, 'Lancia', 4, '1d6+2', 1],
  ['Bandito', ['banditi'], 12, 11, 1, 'Scimitarra', 3, '1d6+1', 1],
  ['Guardia', ['guardie'], 16, 11, 1, 'Lancia', 3, '1d6+1', 1],
  ['Cultista', ['cultisti'], 12, 9, 1, 'Scimitarra', 3, '1d6+1', 1],
  ['Scheletro', ['scheletri'], 13, 13, 2, 'Spada corta', 4, '1d6+2', 1],
  ['Zombi', ['zombi', 'zombie'], 8, 22, -2, 'Schianto', 3, '1d6+1', 1],
  ['Ghoul', ['ghoul'], 12, 22, 2, 'Artigli', 4, '2d4+2', 1],
  ['Ombra', ['ombre'], 12, 16, 2, 'Risucchio di forza', 4, '2d6+2', 1],
  ['Lupo', ['lupi'], 13, 11, 2, 'Morso', 4, '2d4+2', 1],
  ['Worg', ['worg'], 13, 26, 1, 'Morso', 5, '2d6+3', 2],
  ['Ratto gigante', ['ratti giganti'], 12, 7, 2, 'Morso', 4, '1d4+2', 1],
  ['Ragno gigante', ['ragni giganti'], 14, 26, 3, 'Morso', 5, '1d8+3', 2],
  ['Ogre', ['ogre', 'ogri'], 11, 59, -1, 'Clava pesante', 6, '2d8+4', 2],
  ['Orsogufo', ['orsigufi', 'orsogufi'], 13, 59, 1, 'Artigli', 7, '2d8+5', 2],
  ['Troll', ['troll'], 15, 84, 1, 'Artigli', 7, '2d6+4', 2],
  /* creature degli scontri delle Campagne Pronte (data/campaigns.js) */
  ['Armatura animata', ['armature animate'], 18, 33, 0, 'Schianto', 4, '1d6+2', 1],
  ['Pipistrello gigante', ['pipistrelli giganti'], 13, 22, 3, 'Morso', 5, '1d6+3', 2],
  ['Melma grigia', ['melme grigie'], 8, 22, -2, 'Pseudopodo', 3, '1d6+1', 1],
  ['Progenie vampirica', ['progenie vampiriche'], 15, 82, 3, 'Artigli', 6, '2d4+3', 1],
  ['Teppista', ['teppisti'], 11, 32, 0, 'Mazza', 4, '1d6+2', 1],
  ['Spia', ['spie'], 12, 27, 2, 'Spada corta', 4, '1d6+2', 1],
  /* creature delle 8 avventure della Fase 9 (data/campaigns.js) */
  ['Drago bianco cucciolo', ['draghi bianchi cuccioli'], 16, 32, 0, 'Morso', 4, '1d10+2', 1],
  ['Cane intermittente', ['cani intermittenti'], 13, 22, 3, 'Morso', 3, '1d6+1', 1],
  ['Lupo mannaro', ['lupi mannari'], 12, 58, 1, 'Morso', 4, '1d8+2', 1],
  ['Uomo lucertola', ['uomini lucertola'], 15, 22, 0, 'Mazza pesante', 4, '1d6+2', 1],
  ['Arbusto risvegliato', ['arbusti risvegliati'], 9, 10, -1, 'Graffio', 1, '1d4-1', 1],
  ['Albero risvegliato', ['alberi risvegliati'], 13, 59, -2, 'Schianto', 6, '3d6+4', 3],
  ['Mago', ['maghi'], 12, 40, 2, 'Pugnale', 5, '1d4+2', 1]
].map(([nome, plurali, ca, pf, des, attacco, bonus, danni, dim]) => ({ nome, plurali, ca, pf, des, attacco, bonus, danni, dim }));
/* per un nome sconosciuto: un avversario di basso livello */
const GENERIC_FOE = { nome: 'Nemico', plurali: [], ca: 12, pf: 15, des: 1, attacco: 'Attacco', bonus: 3, danni: '1d8+1', dim: 1 };

Object.assign(C.Data, { BESTIARY, GENERIC_FOE });
})(window.Cronache);
