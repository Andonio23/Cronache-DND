/* =====================================================================================
   CRONACHE — js/ai/prompts.js
   Prompt del Narratore
   Costruzione dei prompt: scheda fissa e stato dinamico dei personaggi, system prompt statico
   e dinamico (con il riassunto della mappa tattica: coordinate e distanze tra le pedine),
   messaggi da inviare al provider.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, UI } = C;
const { ABILITIES, ABILITY_NAMES, ARMORS, CAMPAIGN_TYPES, CLASSES, NARRATOR_RULES, SKILLS } = Data;
const { abilityMod, backgroundLabel, classLabel, hasJackOfAllTrades, initiativeTotal, profBonus, raceLabel, saveTotal, skillTotal } = Engine;
const { signed } = Core;

/* parte fissa della scheda: cambia raramente, quindi resta in testa al prompt e sfrutta la cache dei provider */
function pgStaticSheet(character, i) {
  const lines = [],
    prof = profBonus(character),
    addLine = (item, value, count) => {
      if (value && String(value).trim())
        lines.push(`${item}: ${String(value).replace(/\s+/g, ' ').trim().slice(0, count)}`);
    };
  lines.push(`### ${Core.pgName(i)}${character.giocatore ? ' (giocatore: ' + character.giocatore + ')' : ''}`);
  lines.push(
    `${[raceLabel(character), character.lignaggio].filter(Boolean).join(', ') || 'razza non indicata'} · ${classLabel(character) || 'classe non indicata'}${character.sottoclasse ? ' (' + character.sottoclasse + ')' : ''} livello ${character.livello}${character.multi ? ' + ' + character.multi : ''} · background ${backgroundLabel(character) || '—'} · ${character.allineamento || 'allineamento non indicato'}`
  );
  lines.push(
    `PF massimi ${character.pfmax} · CA ${Engine.armorClass(character)} · iniziativa ${signed(initiativeTotal(character))} · velocità ${character.velocita} · bonus di competenza ${signed(prof)} · Percezione passiva ${10 + skillTotal(character, 'percezione')} · dadi vita ${character.livello} (d${CLASSES[character.classe]?.d || '?'})`
  );
  lines.push(
    'Caratteristiche: ' +
      ABILITIES.map(
        abilityKey => `${abilityKey} ${character.car[abilityKey]} (${signed(abilityMod(character.car[abilityKey]))})`
      ).join(', ')
  );
  lines.push(
    'Tiri salvezza: ' +
      ABILITIES.map(
        abilityKey => `${abilityKey} ${signed(saveTotal(character, abilityKey))}${character.ts[abilityKey] ? '*' : ''}`
      ).join(', ') +
      ' (* = competente)'
  );
  const skillList = SKILLS.filter(skill => character.ab[skill[0]]).map(
    skill =>
      `${skill[1]} ${signed(skillTotal(character, skill[0]))}${character.ab[skill[0]] === 2 ? ' (maestria)' : ''}`
  );
  lines.push(
    'Abilità con competenza: ' +
      (skillList.join(', ') || 'nessuna') +
      (hasJackOfAllTrades(character) ? '. Factotum: metà competenza alle altre prove' : '') +
      '. Le altre abilità usano il modificatore della caratteristica.'
  );
  lines.push(
    'Attacchi: ' +
      Engine.weaponList(character)
        .map(abilityKey => {
          const info = Engine.attackInfo(character, abilityKey);
          return `${abilityKey.nome || 'senza nome'} ${signed(info.bon)} al colpire, danni ${info.dmg || '—'}${abilityKey.tipoD ? ' ' + abilityKey.tipoD : ''}${abilityKey.prop ? ' (' + abilityKey.prop + ')' : ''}`;
        })
        .join('; ')
  );
  const castAbility = Engine.spellAbility(character);
  if (castAbility || character.trucchetti || character.slot.some(slot => slot.t || slot.l))
    lines.push(
      `Incantesimi (${ABILITY_NAMES[castAbility] || 'caratteristica non indicata'}): CD ${Engine.spellSaveDC(character) ?? '—'}, attacco ${Engine.spellAttackBonus(character) != null ? signed(Engine.spellAttackBonus(character)) : '—'}. Trucchetti: ${character.trucchetti.replace(/\s+/g, ' ') || 'nessuno'}. ` +
        (character.slot
          .map((slot, j) =>
            slot.t || slot.l
              ? `${j + 1}° livello: ${slot.t} slot${slot.l ? ' — ' + slot.l.replace(/\s+/g, ' ').slice(0, 300) : ''}`
              : ''
          )
          .filter(Boolean)
          .join('; ') || 'Nessuno slot.')
    );
  addLine(
    'Armatura',
    (ARMORS[character.armatura] || ARMORS.nessuna)[0] +
      (character.scudo ? ' + scudo' : '') +
      (character.caBonus ? ', bonus ' + signed(character.caBonus) : ''),
    200
  );
  addLine('Competenze nelle armature', character.compArm, 200);
  addLine('Competenze nelle armi', character.compArmi, 200);
  addLine('Strumenti', character.compStr, 200);
  addLine('Linguaggi', character.lingue, 200);
  addLine('Resistenze e immunità', character.resist, 250);
  addLine('Equipaggiamento', character.equip, 700);
  addLine('Inventario', Engine.inventorySummary(character), 900);
  addLine(
    'Monete',
    [
      ['mp', character.mp],
      ['mo', character.mo],
      ['me', character.me],
      ['ma', character.ma],
      ['mr', character.mr]
    ]
      .filter(coin => coin[1])
      .map(coin => coin[1] + ' ' + coin[0])
      .join(', '),
    100
  );
  addLine('Tesoro', character.tesoro, 300);
  addLine('Privilegi e tratti', character.privilegi, 1000);
  addLine('Tratti caratteriali', character.pers, 250);
  addLine('Ideali', character.ideali, 200);
  addLine('Legami', character.legami, 200);
  addLine('Difetti', character.difetti, 200);
  /* Aspetto Fisico (Fase 10): entra nel contesto del Narratore fin dal primo turno */
  addLine(
    'Aspetto fisico',
    [
      character.eta && character.eta + ' anni',
      character.altezza,
      character.peso,
      character.corporatura && 'corporatura ' + character.corporatura,
      character.capelli && 'capelli ' + character.capelli,
      character.occhi && 'occhi ' + character.occhi,
      character.pelle && 'carnagione ' + character.pelle,
      character.cicatrici && 'cicatrici ' + character.cicatrici,
      character.tratti && 'tratti distintivi ' + character.tratti,
      character.aspetto
    ]
      .filter(Boolean)
      .join(', '),
    480
  );
  addLine('Alleati e organizzazioni', character.alleati, 250);
  addLine('Storia', character.storia, 700);
  addLine('Note', character.note, 300);
  return lines.join('\n');
}
/* parte variabile: cambia quasi a ogni turno, quindi va in fondo */
function pgDynamicState(character, i) {
  const ratio = character.pfmax ? character.pf / character.pfmax : 1,
    weapon = Engine.weaponList(character)[0];
  const parts = [
    `PF ${character.pf}/${character.pfmax}${character.pft ? ' + ' + character.pft + ' temporanei' : ''}`,
    'stato fisico ' +
      (character.pf <= 0
        ? 'privo di sensi'
        : ratio <= 0.25
          ? 'gravemente ferito'
          : ratio <= 0.5
            ? 'ferito'
            : ratio < 1
              ? 'lievemente ferito'
              : 'illeso'),
    ...(weapon && weapon.nome ? ['arma pronta ' + weapon.nome] : []),
    `dadi vita rimasti ${character.livello - character.dvSpesi}/${character.livello}`
  ];
  const slotList = character.slot
    .map((slot, j) => (slot.t ? `${j + 1}° ${slot.t - slot.u}/${slot.t}` : ''))
    .filter(Boolean);
  if (slotList.length) parts.push('slot disponibili ' + slotList.join(', '));
  if (character.cond.length || character.esaur)
    parts.push(
      'condizioni: ' +
        [...character.cond, character.esaur ? 'esaurimento ' + character.esaur : ''].filter(Boolean).join(', ')
    );
  if (character.pf === 0)
    parts.push(`a 0 PF, tiri contro la morte ${character.mS} successi e ${character.mF} fallimenti`);
  if (character.isp) parts.push('ha ispirazione');
  return `- ${Core.pgName(i)}: ${parts.join('; ')}.`;
}
const pgSummary = (character, i) =>
  pgStaticSheet(character, i) + '\nStato attuale: ' + pgDynamicState(character, i).replace(/^- [^:]*: /, '');
function systemPromptStatic() {
  const pgCount = Core.game.pl.length,
    cfg = Core.game.cfg,
    typeDesc = CAMPAIGN_TYPES[cfg.tipo];
  return (
    NARRATOR_RULES +
    '\n\n' +
    AI.styleRules() +
    /* regia profonda (js/ai/director.js): pensiero silenzioso <regia>, Fail Forward, divieto di cliché e metagioco */
    '\n\n' +
    AI.directionRules() +
    (pgCount > 1
      ? `\n\nAl tavolo giocano ${pgCount} personaggi a turno dallo stesso dispositivo: i messaggi dei giocatori iniziano con il nome del personaggio. Dai spazio a tutti.`
      : '') +
    '\n\nSCHEDE DEI PERSONAGGI (parte fissa; PF, slot e condizioni attuali sono nello STATO ATTUALE):\n' +
    Core.game.pl.map(pgStaticSheet).join('\n\n') +
    (cfg.cat || typeDesc
      ? `\n\nCAMPAGNA: categoria ${cfg.cat || 'a scelta del Narratore'}; formato ${cfg.tipo || 'libero'}${typeDesc ? ' (' + typeDesc + ')' : ''}.`
      : '') +
    `\n\nTRAMA SEGRETA (non rivelarla): ${Core.game.secret || 'nessuna'}` +
    (AI.secretPlotBlock() ? '\n\n' + AI.secretPlotBlock() : '') +
    /* Narratore Fedele al Copione (js/ai/script.js): regole ferree e la sola scena corrente, in fondo perché prevalga */
    (AI.scriptActive() ? '\n\n' + AI.scriptPromptBlock() : '')
  );
}
function systemPromptDynamic() {
  const world = Core.game.world,
    lines = ['=== STATO ATTUALE DELLA CAMPAGNA (memoria ufficiale, aggiornata dal programma) ==='];
  lines.push('CRONACA DEGLI EVENTI PRECEDENTI:\n' + (Core.game.notes || 'nessuna, la campagna è appena iniziata.'));
  /* memoria a lungo termine (js/ai/memory.js): luoghi visitati e scelte fatte dei messaggi ormai fuori finestra */
  const longTerm = AI.memorySummary();
  if (longTerm) lines.push(longTerm);
  /* memoria episodica compatta (js/ai/story-memory.js): riassunto, luoghi, PNG, missioni attive, aperture recenti */
  const episodic = AI.storyMemoryBlock();
  if (episodic) lines.push(episodic);
  /* regia profonda: Orologi di Tensione, atto, profili dei PNG in scena (privati del Master) */
  lines.push(AI.directionStateBlock());
  lines.push(`LUOGO: ${world.place || 'non registrato'}\nMOMENTO: ${world.time || 'non registrato'}`);
  const questList = world.quests.filter(fighter => fighter.title);
  lines.push(
    'MISSIONI:' +
      (questList.length
        ? '\n' +
          questList
            .map(fighter => `- [${fighter.status}] ${fighter.title}${fighter.note ? ' — ' + fighter.note : ''}`)
            .join('\n')
        : ' nessuna registrata')
  );
  const npcList = world.npcs.filter(fighter => fighter.name);
  lines.push(
    'PNG INCONTRATI:' +
      (npcList.length
        ? '\n' +
          npcList
            .map(
              fighter =>
                `- ${fighter.name}${fighter.role ? ' (' + fighter.role + ')' : ''}, ${fighter.attitude}${fighter.note ? ' — ' + fighter.note : ''}`
            )
            .join('\n')
        : ' nessuno registrato')
  );
  const foeList = world.foes.filter(fighter => fighter.name);
  lines.push(
    'NEMICI IN SCENA:' +
      (foeList.length
        ? '\n' +
          foeList
            .map(
              fighter =>
                `- ${fighter.name}${fighter.hpNote ? ' — ' + fighter.hpNote : ''}${fighter.status ? ' — ' + fighter.status : ''}`
            )
            .join('\n')
        : ' nessuno')
  );
  lines.push('PERSONAGGI ORA:\n' + Core.game.pl.map(pgDynamicState).join('\n'));
  const played = Core.game.log.filter(active => active.r === 'pg').length,
    typeDesc = CAMPAIGN_TYPES[Core.game.cfg.tipo];
  const combat = Core.game.combat,
    queue = UI.queuedActions();
  const live = Engine.combatLive();
  if (live) {
    const active = Engine.currentCombatant();
    lines.push(
      `COMBATTIMENTO IN CORSO, round ${combat.round}. Ordine di iniziativa: ${combat.order.map((fighter, i) => `${i === combat.turnIdx ? '>> ' : ''}${fighter.name} ${fighter.init}`).join(', ')}.\nSTA AGENDO ORA: ${active.name} (${active.isPg ? 'personaggio giocante' : 'nemico'}). ` +
        (active.isPg
          ? (Engine.pgDeclaredThisTurn()
              ? ''
              : `IMPORTANTE: in questo turno il giocatore di ${active.name} non ha ancora dichiarato nulla. Non far compiere azioni a ${active.name} e non scrivere tag a suo nome: descrivi in poche righe la situazione e chiedigli cosa fa. `) +
            `Il turno di ${active.name} resta aperto finché il giocatore non preme "Termina turno": in uno o più messaggi può muoversi, compiere un'azione (più eventuali Attacchi Extra), un'azione bonus e interagire con un oggetto. Risolvi solo ciò che dichiara, con i tag dei tiri. In questo turno NON far agire alcun nemico (unica eccezione: un attacco di opportunità provocato dal suo movimento, scrivendo "attacco di opportunità" al posto dell'arma). Non dire di chi è il turno dopo: lo gestisce il programma.`
          : `Fai agire SOLO ${active.name}: movimento e azione, con [PNG_ATTACCO: ${active.name}, …] o [PNG_TIRO: ${active.name}, …] (a parole se non attacca). Non far agire altri nemici né i personaggi: i personaggi possono solo fare tiri salvezza causati da ${active.name}. Poi fermati: il programma passa al turno successivo.`) +
        `${combat.order.some(fighter => !fighter.isPg) ? '' : " ATTENZIONE: nell'ordine non c'è nessun nemico. Se ci sono nemici in scena scrivi ora per ciascuno [PNG_TIRO: Nome, Iniziativa, 1d20+mod]; se lo scontro è finito scrivi [SCONTRO: fine]."} Se un nemico muore, fugge o si arrende scrivi [SCONTRO: rimuovi, Nome]; quando non restano nemici scrivi [SCONTRO: fine]. Se arrivano nuovi nemici scrivi per ciascuno [PNG_TIRO: Nome, Iniziativa, 1d20+mod] (non [INIZIATIVA]).`
    );
  } else if (combat.active && (combat.order.length || combat.initiativePending))
    lines.push('INIZIATIVA IN CORSO: aspetta i tiri di tutti i personaggi prima di far agire qualcuno.');
  if (combat.held && combat.held.length)
    lines.push(
      'ATTACCHI GIÀ DICHIARATI: ' +
        combat.held
          .map(
            heldCard =>
              `${Core.pgName(heldCard.w)} con ${heldCard.at || 'la sua arma'}${heldCard.tg ? ' contro ' + heldCard.tg : ''}`
          )
          .join('; ') +
        ". Il programma li tirerà al turno di chi li ha dichiarati: non narrarne l'esito e non scrivere di nuovo il loro [ATTACCO]."
    );
  /* mappa tattica: coordinate attuali delle pedine e distanze reciproche in metri */
  lines.push(Engine.mapSummary());
  lines.push(
    `TURNO: azioni dei giocatori finora ${played}${typeDesc ? ` (formato ${Core.game.cfg.tipo}: regola il ritmo di conseguenza)` : ''}.${queue.length ? ` I giocatori hanno dichiarato insieme le azioni di questo round (${queue.length}): risolvile tutte in un'unica scena coerente, rispettando l'ordine d'iniziativa se c'è un combattimento.` : Core.game.pl.length > 1 && !live ? ` Ha agito per ultimo ${Core.pgName(Core.game.act)}; il prossimo è ${Core.pgName(Core.game.cur)}.` : ''}`
  );
  lines.push('=== FINE STATO ATTUALE ===');
  return lines.join('\n\n');
}
const systemPrompt = () => systemPromptStatic() + '\n\n' + systemPromptDynamic();
function buildMessages(extra, dyn) {
  const messages = [],
    add = (role, text) => {
      const label = messages[messages.length - 1];
      label && label.role === role ? (label.content += '\n' + text) : messages.push({ role, content: text });
    };
  let inQ = false;
  for (const entry of Core.game.log.slice(Core.game.sum)) {
    if (entry.aside) continue;
    if (entry.r === 'dm') {
      inQ = false;
      add('assistant', entry.t);
    } else if (entry.r === 'sys') add('user', '[Risultato] ' + entry.t);
    else if (entry.q) {
      if (!inQ) {
        add('user', "AZIONI DEL ROUND (dichiarate insieme dai giocatori, da risolvere in un'unica scena coerente):");
        inQ = true;
      }
      add('user', '- ' + (entry.n ? entry.n + ': ' : '') + entry.t);
    } else {
      inQ = false;
      add('user', (entry.n ? entry.n + ': ' : '') + (entry.qs ? "(domanda, non è un'azione) " : '') + entry.t);
    }
  }
  if (extra) add('user', '(' + extra + ')');
  if (!messages.length || messages[0].role !== 'user')
    messages.unshift({ role: 'user', content: '(Inizia la sessione)' });
  if (dyn) {
    const lastMsg = messages[messages.length - 1];
    if (lastMsg.role === 'user') lastMsg.content = dyn + '\n\n' + lastMsg.content;
    else messages.push({ role: 'user', content: dyn + '\n\n(Continua la narrazione.)' });
  }
  return messages;
}

/* ----- esportazione nel namespace ----- */
Object.assign(AI, {
  pgStaticSheet,
  pgDynamicState,
  pgSummary,
  systemPromptStatic,
  systemPromptDynamic,
  systemPrompt,
  buildMessages
});
})(window.Cronache);
