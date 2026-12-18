/* =====================================================================================
   CRONACHE — js/ui/render-sheet.js
   Scheda del personaggio
   Scheda rapida (barre PF, caratteristiche, slot, condizioni, riposi, inventario e incantesimi
   lanciabili), quaderno (con la memoria a lungo termine), editor completo della scheda con calcoli
   automatici e modali di creazione/modifica del PG. Inventario e riposi: js/ui/render-inventory.js;
   compendio: js/ui/render-compendium.js; memoria a lungo termine: js/ai/memory.js.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, UI } = C;
const { ABILITIES, ABILITY_NAMES, ALIGNMENTS, ARMORS, BACKGROUNDS, CLASSES, CONDITIONS, RACES, SKILLS, SKILL_BY_ID, WEAPONS } = Data;
const { $, $$, clampInt, clampNum, escapeHtml, getPath, isNumeric, newId, normText, prefersReducedMotion, setPath, signed, signedSpaced } = Core;
const { abilityMod, averageHp, hasJackOfAllTrades, initiativeTotal, pgSubtitle, profBonus, saveTotal, skillTotal } = Engine;


/* ================= quaderno ================= */
let notebookDirty = false;
function renderNotebook() {
  const qpanEl = $('#qpan');
  if (!qpanEl || !Core.game.started) return;
  const world = Core.game.world;
  notebookDirty = false;
  const sel = (path, opts, value) =>
    `<select data-w="${path}">${opts.map(option => `<option ${option === value ? 'selected' : ''}>${option}</option>`).join('')}</select>`;
  const quests = world.quests
    .map((quest, i) => [quest, i])
    .sort((left, right) => (left[0].status !== 'attiva') - (right[0].status !== 'attiva'));
  qpanEl.innerHTML = `<div class="row" style="justify-content:space-between"><small id="qst" style="flex:1">${escapeHtml(AI.memoryLine())}</small><button data-qsync>Aggiorna memoria</button></div>
 <small>Il Narratore riceve tutto questo a ogni turno. Si aggiorna da solo; puoi correggerlo.</small>
 <h3>Dove e quando</h3>
 <label class="f"><span>Luogo attuale</span><input data-w="place" maxlength="200" value="${escapeHtml(world.place)}" placeholder="Non ancora registrato"></label>
 <label class="f"><span>Momento</span><input data-w="time" maxlength="200" value="${escapeHtml(world.time)}" placeholder="Giorno, ora, luce, meteo"></label>
 <h3>Missioni</h3>${quests.map(([quest, i]) => `<div class="qi"><div class="row"><input data-w="quests.${i}.title" maxlength="120" value="${escapeHtml(quest.title)}" placeholder="Titolo" aria-label="Titolo della missione">${sel(`quests.${i}.status`, Core.QUEST_STATUSES, quest.status)}<button class="cd" data-wdel="quests.${i}" aria-label="Elimina la missione">×</button></div><input data-w="quests.${i}.note" maxlength="300" value="${escapeHtml(quest.note)}" placeholder="Note"></div>`).join('') || '<small>Nessuna missione registrata.</small>'}
 <button class="lnk" data-wadd="quests">+ Aggiungi missione</button>
 <h3>PNG incontrati</h3>${world.npcs.map((npc, i) => `<div class="qi"><div class="row"><input data-w="npcs.${i}.name" maxlength="80" value="${escapeHtml(npc.name)}" placeholder="Nome" aria-label="Nome del PNG">${sel(`npcs.${i}.attitude`, Core.NPC_ATTITUDES, npc.attitude)}<button class="cd" data-wdel="npcs.${i}" aria-label="Elimina il PNG">×</button></div><input data-w="npcs.${i}.role" maxlength="120" value="${escapeHtml(npc.role)}" placeholder="Ruolo"><input data-w="npcs.${i}.note" maxlength="300" value="${escapeHtml(npc.note)}" placeholder="Note"></div>`).join('') || '<small>Nessun PNG registrato.</small>'}
 <button class="lnk" data-wadd="npcs">+ Aggiungi PNG</button>
 <h3>Nemici in scena</h3>${world.foes.map((combatant, i) => `<div class="qi"><div class="row"><input data-w="foes.${i}.name" maxlength="80" value="${escapeHtml(combatant.name)}" placeholder="Nome" aria-label="Nome del nemico"><button class="cd" data-wdel="foes.${i}" aria-label="Elimina il nemico">×</button></div><div class="row"><input data-w="foes.${i}.hpNote" maxlength="120" value="${escapeHtml(combatant.hpNote)}" placeholder="Ferite"><input data-w="foes.${i}.status" maxlength="120" value="${escapeHtml(combatant.status)}" placeholder="Stato"></div></div>`).join('') || '<small>Nessun nemico in scena.</small>'}
 <button class="lnk" data-wadd="foes">+ Aggiungi nemico</button>
${AI.memoryNotebookHtml()}
 <h3>Cronaca</h3><textarea rows="12" maxlength="${Core.NOTES_MAX}" data-k="notes">${escapeHtml(Core.game.notes)}</textarea><small id="qlen">${Core.game.notes.length}/${Core.NOTES_MAX} caratteri</small>
 <details class="solo-master"><summary>Trama del Master (spoiler)</summary><textarea rows="8" maxlength="8000" data-k="secret">${escapeHtml(Core.game.secret)}</textarea></details>`;
}
function renderNotebookSafe() {
  const qpanEl = $('#qpan');
  if (qpanEl && qpanEl.contains(document.activeElement)) {
    notebookDirty = true;
    const qstEl = $('#qst');
    if (qstEl) qstEl.textContent = AI.memoryLine();
    return;
  }
  renderNotebook();
}
let lastHpView = null;
/* ritratto della scheda: l'avatar dell'archetipo (Avventura Rapida o stessa classe), altrimenti le iniziali in cornice */
function portraitHtml(character) {
  const list = Data.ARCHETYPES || [],
    arch =
      list.find(item => item.id === Core.game.cfg.rapida && item.pg.nome === character.nome) ||
      list.find(item => item.pg.classe === character.classe);
  if (arch) return `<span class="hpt" aria-hidden="true">${arch.avatar}</span>`;
  const initials = escapeHtml(
    String(character.nome || '?')
      .split(/\s+/)
      .map(word => word[0] || '')
      .join('')
      .slice(0, 2)
      .toUpperCase()
  );
  return `<span class="hpt" aria-hidden="true"><svg class="arav" viewBox="0 0 64 64" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="32" cy="32" r="29" opacity=".55"/><circle cx="32" cy="32" r="25.5" opacity=".9"/></g><text x="32" y="39" text-anchor="middle" fill="currentColor" font-size="19" font-family="Cinzel, Georgia, serif">${initials}</text></svg></span>`;
}
/* ================= Fase 10: paper-doll dell'equipaggiamento ================= */
/* 7 slot cliccabili intorno alla sagoma: ogni slot mostra l'oggetto indossato e apre la scelta tra gli oggetti
   dell'inventario adatti, con gli stessi [data-inveq] / [data-invuse] dell'inventario (js/ui/render-inventory.js):
   equipaggiare da qui o dall'elenco è la stessa cosa e aggiorna CA, attacchi e danni. */
const PD_SLOTS = [
  ['testa', 'Testa', '⛑'],
  ['amuleto', 'Amuleto', '📿'],
  ['mano', 'Mano principale', '⚔'],
  ['secondaria', 'Mano secondaria', '🛡'],
  ['corpo', 'Armatura / Corpo', '🥋'],
  ['anelli', 'Anelli', '💍'],
  ['zaino', 'Zaino', '🎒']
];
const PD_RE = {
  testa: /\b(elm|cappucc|cappell|corona|diadem|cerchiett|maschera|occhial|copricapo|cappa del)/,
  amuleto: /\b(amulet|collan|ciondol|medaglion|talisman|pendent|simbolo sacro|monile)/,
  anelli: /\banell/
};
let pdOpen = '';
function dollSlots(character) {
  const inv = character.inv || [],
    slots = Object.fromEntries(PD_SLOTS.map(slot => [slot[0], []])),
    shield = inv.some(item => item.tipo === 'scudo' && item.eq),
    armed = inv.filter(item => item.tipo === 'arma' && item.eq);
  for (const item of inv) {
    const name = normText(item.nome);
    let slot = item.tipo === 'armatura' ? 'corpo' : item.tipo === 'scudo' ? 'secondaria' : item.tipo === 'arma' ? 'mano' : '';
    if (!slot) slot = ['testa', 'amuleto', 'anelli'].find(key => PD_RE[key].test(name)) || 'zaino';
    if (slot === 'mano' && item.eq && !shield && armed.indexOf(item) === 1) slot = 'secondaria';
    slots[slot].push(item);
  }
  return slots;
}
const pdCandidates = (slots, key) =>
  key === 'mano' ? slots.mano.concat(slots.secondaria.filter(item => item.tipo === 'arma')) : key === 'secondaria' ? slots.secondaria.concat(slots.mano.filter(item => !item.eq)) : key === 'zaino' ? slots.zaino : slots[key];
function paperDollHtml(character) {
  const slots = dollSlots(character),
    worn = key => (key === 'zaino' ? null : slots[key].find(item => item.eq));
  const button = ([key, label, icon]) => {
    const item = worn(key),
      count = key === 'zaino' ? slots.zaino.reduce((sum, entry) => sum + (entry.eq ? 0 : entry.qty), 0) : 0;
    const value = key === 'zaino' ? (count ? `${count} oggett${count === 1 ? 'o' : 'i'}` : 'vuoto') : item ? item.nome : '—';
    return `<button type="button" class="pds${item || count ? ' on' : ''}" data-pd="${key}" aria-expanded="${pdOpen === key}" aria-label="${escapeHtml(label)}: ${escapeHtml(value)}"><span class="pdi" aria-hidden="true">${icon}</span><span class="pdt"><small>${escapeHtml(label)}</small><b>${escapeHtml(value)}</b></span></button>`;
  };
  const on = key => (worn(key) ? ' on' : '');
  const figure = `<svg class="pdf" viewBox="0 0 80 150" aria-hidden="true"><circle class="pdz${on('testa')}" cx="40" cy="18" r="12"/><path class="pdz${on('amuleto')}" d="M33 32 Q40 42 47 32" fill="none"/><path class="pdz${on('corpo')}" d="M24 36 Q40 30 56 36 L58 84 L22 84Z"/><path class="pdz${on('mano')}" d="M22 38 L10 78 L16 80 L26 50Z"/><path class="pdz${on('secondaria')}" d="M58 38 L70 78 L64 80 L54 50Z"/><circle class="pdz${on('anelli')}" cx="13" cy="84" r="3.5"/><path class="pdz" d="M25 86 L37 86 L36 144 L26 144Z M43 86 L55 86 L54 144 L44 144Z"/></svg>`;
  let chooser = '';
  if (pdOpen) {
    const [key, label] = PD_SLOTS.find(slot => slot[0] === pdOpen) || [];
    const list = key ? pdCandidates(slots, key) : [];
    chooser = `<div class="pdc" role="region" aria-label="${escapeHtml(label || '')}"><b>${escapeHtml(label || '')}</b>${
      list.length
        ? list
            .map(
              item =>
                `<div class="pdr${item.eq ? ' on' : ''}"><span>${escapeHtml(item.nome)}${item.qty > 1 ? ` ×${item.qty}` : ''}</span>${
                  item.tipo === 'consumabile'
                    ? `<button type="button" data-invuse="${item.id}">Usa</button>`
                    : `<button type="button" data-inveq="${item.id}" aria-pressed="${item.eq}">${item.eq ? 'Rimuovi' : key === 'zaino' && item.tipo === 'oggetto' && !PD_RE.testa.test(normText(item.nome)) ? 'Tieni pronto' : 'Equipaggia'}</button>`
                }</div>`
            )
            .join('')
        : `<small>Nessun oggetto adatto nell'inventario: aggiungilo qui sotto.</small>`
    }</div>`;
  }
  return `<div class="pd" data-invscope="mini">${PD_SLOTS.slice(0, 3).map(button).join('')}${figure}${PD_SLOTS.slice(3, 6).map(button).join('')}${button(PD_SLOTS[6])}${chooser}</div>`;
}
document.addEventListener('click', event => {
  const slot = event.target.closest('[data-pd]');
  if (!slot) return;
  pdOpen = pdOpen === slot.dataset.pd ? '' : slot.dataset.pd;
  renderQuickSheet();
  const again = $(`#mini [data-pd="${pdOpen}"]`);
  if (again) again.focus();
});
/* Aspetto Fisico in una riga, modificabile dalla scheda completa */
function appearanceLine(character) {
  const parts = [
    character.capelli && 'capelli ' + character.capelli,
    character.occhi && 'occhi ' + character.occhi,
    character.corporatura && 'corporatura ' + character.corporatura,
    character.cicatrici && character.cicatrici,
    character.tratti && character.tratti
  ].filter(Boolean);
  const text = parts.length ? parts.join(' · ') : character.aspetto || '';
  return `<div class="hasp"><small>Aspetto Fisico</small><span>${text ? escapeHtml(text.slice(0, 220)) : '<i>Non descritto: il Narratore immagina il tuo aspetto.</i>'}</span><button type="button" class="lnk" data-mini="ed" aria-label="Modifica l'Aspetto Fisico nella scheda completa">✎ Modifica</button></div>`;
}
function renderQuickSheet() {
  UI.updateCombatBadge();
  UI.renderTopBar();
  UI.updateGroupUi();
  const character = Core.currentPg(),
    miniEl = $('#mini');
  if (!character || !miniEl) return;
  if (Core.game.remote && Core.game.you < 0) {
    miniEl.innerHTML = '<small>Scegli il tuo personaggio dalla lobby (menu ≡ in alto, «Lobby &amp; Schermo Tavolo»).</small>';
    return;
  }
  const hpKey = Core.game.id + ':' + Core.game.cur,
    hpValue = character.pf + character.pft,
    prev = lastHpView && lastHpView.k === hpKey ? lastHpView.v : null;
  lastHpView = { k: hpKey, v: hpValue };
  const text = character.slot
    .map((slot, i) =>
      slot.t
        ? `<div class="sr"><span>${i + 1}° livello</span><span class="dots" role="group" aria-label="Slot di ${i + 1}° livello">${Array.from(
            { length: slot.t },
            (_, j) =>
              j < slot.t - slot.u
                ? `<button class="dot" data-sl="${i}" data-sf="1" aria-label="Slot ${i + 1}° livello disponibile: usalo"></button>`
                : `<button class="dot e" data-sl="${i}" data-sf="0" aria-label="Slot ${i + 1}° livello speso: ripristinalo"></button>`
          ).join('')}</span></div>`
        : ''
    )
    .join('');
  const typed = UI.diceMemo(miniEl);
  const ratio = character.pfmax ? clampNum((character.pf / character.pfmax) * 100, 0, 0, 100) : 0,
    hpState = character.pf === 0 ? ' dn' : ratio <= 25 ? ' low' : '',
    weapons = Engine.weaponList(character);
  /* Fase 5: tre card tattili. 1. Identità & Vita · 2. Parametri & Caratteristiche (abilità dentro il box della
     caratteristica) · 3. Azioni, Armi & Incantesimi; poi l'inventario. Ogni tiro resta un [data-qroll]. */
  miniEl.innerHTML = `<section class="hc hcid" aria-label="Identità e punti ferita"><div class="mh">${portraitHtml(character)}<div class="mhn"><span class="mn">${escapeHtml(Core.pgName(Core.game.cur))}</span><small>${escapeHtml(pgSubtitle(character))}${character.isp ? ' · ispirazione' : ''}</small></div><div class="mhb"><button type="button" data-cmpopen title="Compendio rapido: incantesimi, condizioni e azioni">📖 Compendio</button><button type="button" data-codex title="Codex Vivo: persone, luoghi, missioni e oggetti">📚 Codex</button><button data-mini="ed">Scheda completa</button></div></div>${appearanceLine(character)}${AI.missingFields(character).length ? `<button class="lnk" data-mini="ed">⚠ Scheda incompleta: ${AI.missingFields(character).length} voci da completare</button>` : ''}
 <div class="hpv${hpState}"><div class="hpn"><small>Punti ferita</small><b>${character.pf}</b><span>/ ${character.pfmax}</span>${character.pft ? `<em>+${character.pft} temporanei</em>` : ''}</div><div class="hp" role="meter" aria-label="Punti ferita" aria-valuemin="0" aria-valuemax="${character.pfmax}" aria-valuenow="${character.pf}"><i id="hpb" style="width:${ratio}%"></i></div></div>
 <div class="hq" role="group" aria-label="Punti ferita rapidi"><button class="dmg" data-hpd="-5">−5</button><button class="dmg" data-hpd="-1">−1</button><button class="heal" data-hpd="1">+1</button><button class="heal" data-hpd="5">+5</button></div>
 <div class="row hpr"><label><small>PF attuali</small><input type="number" min="0" max="${character.pfmax}" data-hp="pf" value="${character.pf}"></label><label><small>Temporanei</small><input type="number" min="0" max="999" data-hp="pft" value="${character.pft}"></label></div>
 ${UI.restHtml(character)}
 ${character.pf === 0 ? `<small style="color:var(--bad)">A 0 PF · contro la morte: ${character.mS} successi, ${character.mF} fallimenti</small>` : ''}
 ${
   character.cond.length || character.esaur
     ? `<div class="cc">${[...character.cond, character.esaur ? 'Esaurimento ' + character.esaur : '']
         .filter(Boolean)
         .map(condition => `<span>${escapeHtml(condition)}</span>`)
         .join('')}</div>`
     : ''
 }</section>
 <section class="hc hcpar" aria-labelledby="hch2"><h3 id="hch2" class="hch">Parametri &amp; Caratteristiche</h3>
 <div class="kp"><div><small>CA</small><b>${Engine.armorClass(character)}</b></div><div><small>Iniz.</small><button type="button" class="qr" data-qroll="ini" aria-label="Tira l'iniziativa: d20 ${signed(initiativeTotal(character))}"><b>${signed(initiativeTotal(character))}</b></button></div><div><small>Vel.</small><b>${escapeHtml(character.velocita || '—')}</b></div><div><small>Comp.</small><b>${signed(profBonus(character))}</b></div></div>
 <small class="qrh">🎲 Un tocco su modificatore, tiro salvezza o abilità tira il d20 e lo scrive in cronaca.</small>
 <div class="g6">${ABILITIES.map(ability => `<div class="gb"><div class="gbh"><small>${ability}</small><b>${character.car[ability]}</b></div><button type="button" class="qr qab" data-qroll="ab:${ability}" aria-label="Prova di ${ABILITY_NAMES[ability]}: d20 ${signed(Engine.abilityCheckTotal(character, ability))}"><i>${signed(abilityMod(character.car[ability]))}</i></button><button type="button" class="qr qts" data-qroll="ts:${ability}" aria-label="Tiro salvezza su ${ABILITY_NAMES[ability]}: d20 ${signed(saveTotal(character, ability))}">TS ${signed(saveTotal(character, ability))}${character.ts[ability] ? ' ●' : ''}</button>${SKILLS.filter(skill => skill[2] === ability).map(skill => `<button type="button" class="qr qrow" data-qroll="sk:${skill[0]}" aria-label="Prova di ${skill[1]}: d20 ${signed(skillTotal(character, skill[0]))}"><span>${skill[1]}${character.ab[skill[0]] ? (character.ab[skill[0]] === 2 ? ' ●●' : ' ●') : ''}</span><b>${signed(skillTotal(character, skill[0]))}</b></button>`).join('')}</div>`).join('')}</div>
 <div class="mlist"><div><span>Percezione passiva</span><b>${10 + skillTotal(character, 'percezione')}</b></div></div></section>
 <section class="hc hcact" aria-labelledby="hch3"><h3 id="hch3" class="hch">Azioni, Armi &amp; Incantesimi</h3>
 <div class="hwl">${weapons
   .map((attack, i) => {
     const info = Engine.attackInfo(character, attack),
       name = escapeHtml(attack.nome || 'Senza nome');
     return `<div class="hw"><span class="hwn">${name}</span><button type="button" class="qr hwa" data-qroll="at:${i}" aria-label="Attacco con ${escapeHtml(attack.nome || 'arma')}: d20 ${signed(info.bon)}"><small>Attacco</small><b>${signed(info.bon)}</b></button><button type="button" class="qr hwd" data-qroll="dm:${i}" aria-label="Danni con ${escapeHtml(attack.nome || 'arma')}: ${escapeHtml(info.dmg)}"><small>Danni</small><b>${escapeHtml(info.dmg)}</b></button></div>`;
   })
   .join('') || '<small>Nessuna arma: aggiungila dalla scheda completa.</small>'}</div>
 ${text || Engine.spellAbility(character) ? `<h3>Incantesimi</h3>${UI.spellButtonsHtml(character)}<div class="mlist">${Engine.spellAbility(character) ? `<div><span>CD / attacco</span><b>${Engine.spellSaveDC(character)} / ${signed(Engine.spellAttackBonus(character))}</b></div>` : ''}${text}</div>${text ? '<small>Tocca un cerchio pieno per spendere uno slot, uno vuoto per ripristinarlo.</small>' : ''}` : ''}</section>
 <section class="hc hcpd" aria-labelledby="hch4"><h3 id="hch4" class="hch">Equipaggiamento</h3>${Core.game.remote && Core.game.you < 0 ? '' : paperDollHtml(character)}</section>
 <section class="hc hcinv">${UI.inventoryHtml(character, 'mini')}</section>`;
  typed();
  if (prev != null && prev !== hpValue) hpEffect(miniEl, hpValue - prev);
}
/* scheda a un clic: modificatori, tiri salvezza, abilità, iniziativa e attacchi tirano il dado (lo stesso tiro libero
   della scheda «Dadi», con il vantaggio scelto lì; da un dispositivo remoto diventa la richiesta DICE_ROLL al Master) */
document.addEventListener('click', event => {
  const elem = event.target.closest('[data-qroll]');
  if (!elem || !Core.game.started || elem.disabled) return;
  UI.freeRoll({ pg: Core.game.cur, ref: elem.dataset.qroll, adv: clampInt($('#fradv')?.value, 0, -1, 1) });
});
/* lampo sulla barra dei PF e numero che sale: −danni in rosso, +cure in verde */
function hpEffect(elem, delta) {
  if (prefersReducedMotion()) return;
  const cls = delta < 0 ? 'hit' : 'heal';
  elem.querySelectorAll('.hp,.hpr,.kp').forEach(part => part.classList.add(cls));
  const hpRow = elem.querySelector('.hpr');
  if (hpRow) {
    hpRow.style.position = 'relative';
    const floater = document.createElement('span');
    floater.className = 'fl ' + (delta < 0 ? 'd' : 'h');
    floater.textContent = (delta > 0 ? '+' : '−') + Math.abs(delta);
    floater.setAttribute('aria-hidden', 'true');
    hpRow.appendChild(floater);
    setTimeout(() => floater.remove(), 1200);
  }
}

/* ================= editor della scheda ================= */
const fieldText = (label, path, extra = '') =>
  `<label class="f"><span>${label}</span><input data-e="${path}" maxlength="80" ${extra}></label>`;
const fieldNumber = (label, path, min, max) =>
  `<label class="f"><span>${label}</span><input type="number" data-e="${path}" data-n min="${min}" max="${max}" inputmode="numeric"></label>`;
const fieldArea = (label, path, rows = 3, maxLen = 4000) =>
  `<label class="f w"><span>${label}</span><textarea data-e="${path}" rows="${rows}" maxlength="${maxLen}"></textarea></label>`;
const fieldSelect = (label, path, options, extra = '') =>
  `<label class="f"><span>${label}</span><select data-e="${path}" ${extra}>${options.map(option => (Array.isArray(option) ? `<option value="${escapeHtml(option[0])}">${escapeHtml(option[1])}</option>` : `<option>${escapeHtml(option)}</option>`)).join('')}</select></label>`;
const fieldCheck = (label, path) =>
  `<label class="f ck"><input type="checkbox" data-e="${path}"><span>${label}</span></label>`;
const fieldOutput = (label, key) => `<div class="out"><small>${label}</small><b data-c="${key}"></b></div>`;
const EDITOR_TABS = [
  ['id', 'Identità'],
  ['car', 'Caratteristiche e abilità'],
  ['cmb', 'Combattimento'],
  ['att', 'Attacchi'],
  ['inc', 'Incantesimi'],
  ['eq', 'Equipaggiamento'],
  ['st', 'Privilegi e storia']
];
function editorHtml() {
  const keys = Object.keys;
  return `
<div data-et="id">
 <div class="fg">${fieldText('Nome del personaggio', 'nome', 'maxlength="60"')}${fieldText('Nome del giocatore', 'giocatore', 'maxlength="60"')}
 ${fieldSelect('Razza', 'razza', [['', '—'], ...keys(RACES), ['Altra', 'Altra…']])}${fieldText('Razza (altra)', 'razzaAlt', 'data-show="razza=Altra"')}${fieldText('Sottorazza o lignaggio', 'lignaggio')}
 ${fieldSelect('Classe', 'classe', [['', '—'], ...keys(CLASSES), ['Altro', 'Altra…']])}${fieldText('Classe (altra)', 'classeAlt', 'data-show="classe=Altro"')}${fieldText('Sottoclasse', 'sottoclasse')}${fieldNumber('Livello', 'livello', 1, 20)}${fieldText('Altre classi (multiclasse)', 'multi', 'placeholder="es. Guerriero 2"')}
 ${fieldSelect('Background', 'background', [['', '—'], ...keys(BACKGROUNDS), ['Altro', 'Altro…']])}${fieldText('Background (altro)', 'bgAlt', 'data-show="background=Altro"')}
 ${fieldSelect('Allineamento', 'allineamento', [['', '—'], ...ALIGNMENTS])}${fieldNumber('Punti esperienza', 'pe', 0, 9999999)}${fieldCheck('Ispirazione', 'isp')}</div>
 <p class="hint" data-c="h.razza"></p><button class="lnk" data-act="rtr" id="rtr" hidden>Aggiungi i tratti razziali a Privilegi e tratti</button>
 <p class="hint" data-c="h.classe"></p><p class="hint" data-c="h.bg"></p>
 <h3>Aspetto Fisico</h3><p class="hint">Come appare il tuo eroe: il Narratore lo descrive così fin dalla prima scena.</p><div class="fg">${fieldText('Capelli', 'capelli', 'placeholder="es. neri, raccolti in una treccia"')}${fieldText('Occhi', 'occhi', 'placeholder="es. grigi come l\'acciaio"')}${fieldText('Corporatura', 'corporatura', 'placeholder="es. snello e nervoso"')}${fieldText('Cicatrici', 'cicatrici', 'placeholder="es. una sul sopracciglio sinistro"')}${fieldText('Tratti distintivi', 'tratti', 'placeholder="es. tatuaggio runico sul polso"')}${fieldText('Carnagione', 'pelle')}${fieldText('Età', 'eta')}${fieldText('Altezza', 'altezza')}${fieldText('Peso', 'peso')}</div>${fieldArea("Descrizione dell'aspetto", 'aspetto', 3)}
</div>
<div data-et="car" hidden>
 <p class="hint">Inserisci i punteggi finali, già con i bonus razziali. Matrice standard: 15, 14, 13, 12, 10, 8.</p>
 <div class="abg">${ABILITIES.map(ability => `<label class="abx"><span>${ABILITY_NAMES[ability]}</span><input type="number" data-e="car.${ability}" data-n min="1" max="30" inputmode="numeric"><b data-c="mod.${ability}"></b></label>`).join('')}</div>
 <div class="fg" style="margin-top:10px">${fieldOutput('Bonus di competenza', 'pb')}${fieldOutput('Percezione passiva', 'pp')}</div>
 <h3>Tiri salvezza</h3><div class="rows">${ABILITIES.map(ability => `<label class="rw"><input type="checkbox" data-e="ts.${ability}" aria-label="Competenza"><span>${ABILITY_NAMES[ability]}</span><b data-c="ts.${ability}"></b></label>`).join('')}</div>
 <h3>Abilità</h3><p class="hint" data-c="h.sk"></p>
 <div class="rows">${SKILLS.map(skill => `<label class="rw"><select data-e="ab.${skill[0]}" data-n min="0" max="2" aria-label="Competenza"><option value="0">—</option><option value="1">Competente</option><option value="2">Maestria</option></select><span>${skill[1]} <small style="display:inline">(${skill[2]})</small></span><b data-c="sk.${skill[0]}"></b></label>`).join('')}</div>
 <h3>Altre competenze e linguaggi</h3><div class="fg">${fieldText('Armature', 'compArm', 'maxlength="300"')}${fieldText('Armi', 'compArmi', 'maxlength="300"')}${fieldText('Strumenti', 'compStr', 'maxlength="300"')}${fieldText('Linguaggi', 'lingue', 'maxlength="300"')}</div>
</div>
<div data-et="cmb" hidden>
 <div class="fg g4">${fieldSelect(
   'Armatura',
   'armatura',
   keys(ARMORS).map(key => [key, ARMORS[key][0]])
 )}${fieldCheck('Scudo (+2)', 'scudo')}${fieldOutput('Classe Armatura', 'ca')}${fieldNumber('Altri bonus alla CA', 'caBonus', -10, 10)}${fieldText('CA manuale', 'caMan', 'maxlength="2" inputmode="numeric" placeholder="automatica"')}${fieldNumber('Bonus iniziativa', 'iniBonus', -10, 20)}${fieldOutput('Iniziativa', 'ini')}${fieldText('Velocità', 'velocita')}</div>
 <h3>Punti ferita</h3><div class="fg">${fieldNumber('PF massimi', 'pfmax', 1, 999)}${fieldNumber('PF attuali', 'pf', 0, 999)}${fieldNumber('PF temporanei', 'pft', 0, 999)}<button data-act="hp">Calcola PF (media)</button></div>
 <h3>Dadi vita</h3><div class="fg">${fieldOutput('Disponibili', 'dv')}${fieldNumber('Dadi vita spesi', 'dvSpesi', 0, 20)}<button data-act="spend">Spendi un dado vita</button><button data-act="long">Riposo lungo</button></div>
 <h3>Tiri salvezza contro la morte</h3><div class="fg">${fieldNumber('Successi', 'mS', 0, 3)}${fieldNumber('Fallimenti', 'mF', 0, 3)}</div>
 <h3>Condizioni</h3><div class="conds">${CONDITIONS.map(condition => `<label class="ck"><input type="checkbox" data-cond="${condition}"><span>${condition}</span></label>`).join('')}</div>
 <div class="fg" style="margin-top:8px">${fieldNumber('Livello di esaurimento (0-6)', 'esaur', 0, 6)}</div>${fieldArea('Resistenze, immunità e vulnerabilità', 'resist', 2, 600)}
</div>
<div data-et="att" hidden>
 <p class="hint">Bonus di attacco e danni si calcolano da caratteristica, competenza e bonus magico. "Accurata" usa la migliore tra Forza e Destrezza. Il colpo senz'armi è sempre disponibile.</p>
 <div id="atl"></div>
 <div class="row"><select id="wsel" style="flex:1 1 220px"><option value="">Aggiungi un'arma del manuale…</option><optgroup label="Armi semplici">${WEAPONS.map((weapon, i) => (weapon[4] === 's' ? `<option value="${i}">${weapon[0]} (${weapon[1]} ${weapon[2]})</option>` : '')).join('')}</optgroup><optgroup label="Armi da guerra">${WEAPONS.map((weapon, i) => (weapon[4] === 'g' ? `<option value="${i}">${weapon[0]} (${weapon[1]} ${weapon[2]})</option>` : '')).join('')}</optgroup></select><button data-act="addw">Aggiungi arma</button><button data-act="adda">Attacco o incantesimo personalizzato</button></div>
</div>
<div data-et="inc" hidden>
 <div class="fg">${fieldSelect('Caratteristica da incantatore', 'incCar', [['', 'Automatica'], ...ABILITIES.map(ability => [ability, ABILITY_NAMES[ability]])])}${fieldOutput('CD dei tiri salvezza', 'spdc')}${fieldOutput('Bonus di attacco', 'spatk')}<button data-act="slots">Slot secondo le regole</button></div>
 <p class="hint">Gli incantesimi che richiedono un tiro per colpire vanno aggiunti anche in Attacchi, con caratteristica "da incantatore".</p>
 ${fieldArea('Trucchetti', 'trucchetti', 2, 1500)}
 ${Array.from(
   { length: 9 },
   (_, i) =>
     `<div class="box"><b>${i + 1}° livello</b><div class="fg">${fieldNumber('Slot totali', `slot.${i}.t`, 0, 9)}${fieldNumber('Slot usati', `slot.${i}.u`, 0, 9)}</div>${fieldArea('Incantesimi conosciuti o preparati', `slot.${i}.l`, 2, 1500)}</div>`
 ).join('')}
</div>
<div data-et="eq" hidden>
 <div id="inved"></div>
 ${fieldArea('Equipaggiamento (note libere)', 'equip', 4)}
 <h3>Monete</h3><div class="fg">${fieldNumber('Rame (mr)', 'mr', 0, 9999999)}${fieldNumber('Argento (ma)', 'ma', 0, 9999999)}${fieldNumber('Electrum (me)', 'me', 0, 9999999)}${fieldNumber('Oro (mo)', 'mo', 0, 9999999)}${fieldNumber('Platino (mp)', 'mp', 0, 9999999)}</div>
 ${fieldArea('Tesoro', 'tesoro', 3)}
</div>
<div data-et="st" hidden>
 ${fieldArea('Privilegi e tratti (di classe, razza, background e talenti)', 'privilegi', 7)}
 <div class="fg" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">${fieldArea('Tratti caratteriali', 'pers', 3, 800)}${fieldArea('Ideali', 'ideali', 3, 800)}${fieldArea('Legami', 'legami', 3, 800)}${fieldArea('Difetti', 'difetti', 3, 800)}</div>
 ${fieldArea('Alleati e organizzazioni', 'alleati', 3)}${fieldArea('Storia del personaggio', 'storia', 6)}${fieldArea('Note aggiuntive', 'note', 3)}
</div>`;
}
let editor = null,
  editorSaveTimer;
function renderAttacks() {
  const character = editor.o;
  $('#atl').innerHTML =
    character.att
      .map(
        (attack, i) =>
          `<div class="box"><div class="fg">${fieldText('Nome', `att.${i}.nome`, 'maxlength="60"')}${fieldSelect(
            'Tipo',
            `att.${i}.tipo`,
            [
              ['mischia', 'Arma da mischia'],
              ['distanza', 'Arma a distanza'],
              ['inc', 'Incantesimo']
            ]
          )}${fieldSelect('Caratteristica', `att.${i}.car`, [['ACC', 'Accurata (FOR o DES)'], ...ABILITIES.map(ability => [ability, ABILITY_NAMES[ability]]), ['INC', 'Da incantatore']])}${fieldText('Danni (dadi)', `att.${i}.danno`, 'maxlength="40" placeholder="es. 1d8"')}${fieldText('Tipo di danno', `att.${i}.tipoD`, 'maxlength="40"')}${fieldNumber('Bonus magico', `att.${i}.magia`, -5, 10)}${fieldCheck('Competente', `att.${i}.comp`)}${fieldCheck('Somma il modificatore ai danni', `att.${i}.modD`)}</div>${fieldText('Proprietà e note', `att.${i}.prop`, 'maxlength="160"')}<div class="atr"><b data-c="atk.${i}"></b><button data-delatt="${i}">Elimina</button></div></div>`
      )
      .join('') || '<p class="hint">Nessun attacco: aggiungi le armi del personaggio.</p>';
}
function fillEditor() {
  const character = editor.o;
  $$('#edb [data-e]').forEach(elem => {
    const value = getPath(character, elem.dataset.e);
    if (elem.type === 'checkbox') elem.checked = !!value;
    else elem.value = value ?? '';
  });
  $$('#edb [data-cond]').forEach(elem => (elem.checked = character.cond.includes(elem.dataset.cond)));
  UI.renderEditorInventory();
  updateComputed();
}
function updateComputed() {
  const character = editor.o,
    set = (key, value) => $$(`#edb [data-c="${key}"]`).forEach(elem => (elem.textContent = value));
  ABILITIES.forEach(ability => {
    set('mod.' + ability, signed(abilityMod(character.car[ability])));
    set('ts.' + ability, signed(saveTotal(character, ability)));
  });
  SKILLS.forEach(skill => set('sk.' + skill[0], signed(skillTotal(character, skill[0]))));
  set('pb', signed(profBonus(character)));
  set('pp', 10 + skillTotal(character, 'percezione'));
  set('ca', Engine.armorClass(character));
  set('ini', signed(initiativeTotal(character)));
  const classInfo = CLASSES[character.classe],
    raceInfo = RACES[character.razza],
    bgSkills = BACKGROUNDS[character.background];
  set('dv', `${character.livello - character.dvSpesi} su ${character.livello} (d${classInfo ? classInfo.d : '?'})`);
  set('spdc', Engine.spellSaveDC(character) ?? '—');
  set('spatk', Engine.spellAttackBonus(character) != null ? signed(Engine.spellAttackBonus(character)) : '—');
  character.att.forEach((ability, i) => {
    const info = Engine.attackInfo(character, ability);
    set(
      'atk.' + i,
      `Attacco ${signed(info.bon)} · Danni ${info.dmg || '—'} ${ability.tipoD}` +
        (Engine.parseFormula(info.dmg) ? '' : ' · formula dei danni non valida')
    );
  });
  set('h.razza', raceInfo ? `${character.razza}: ${raceInfo.b}. Velocità ${raceInfo.v}. ${raceInfo.tr}` : '');
  $('#rtr').hidden = !raceInfo;
  set(
    'h.classe',
    classInfo
      ? `${character.classe}: dado vita d${classInfo.d} · tiri salvezza ${classInfo.ts.map(ability => ABILITY_NAMES[ability]).join(' e ')}${classInfo.inc ? ' · incantatore (' + ABILITY_NAMES[classInfo.inc] + ')' : ''} · scegli ${classInfo.sk} abilità della classe.${hasJackOfAllTrades(character) ? ' Factotum: metà competenza alle prove senza competenza.' : ''}`
      : ''
  );
  set(
    'h.bg',
    bgSkills
      ? `${character.background}: competenza in ${bgSkills.map(key => SKILL_BY_ID[key][1]).join(' e ')} (già segnate nelle abilità).`
      : ''
  );
  set(
    'h.sk',
    classInfo
      ? `Abilità con competenza: ${SKILLS.filter(skill => character.ab[skill[0]]).length}. Di norma: ${classInfo.sk} dalla classe, 2 dal background, più eventuali tratti razziali.`
      : ''
  );
  $$('#edb [data-show]').forEach(elem => {
    const [key, value] = elem.dataset.show.split('=');
    elem.closest('label').hidden = character[key] !== value;
  });
  $('#edt').textContent = character.nome || 'Nuovo personaggio';
  AI.editorStatus();
}
function editorSave() {
  $('#eds').textContent = 'Salvataggio…';
  clearTimeout(editorSaveTimer);
  editorSaveTimer = setTimeout(() => {
    if (!editor) return;
    if (editor.kind === 'roster') Core.saveRoster();
    else Core.save();
    $('#eds').textContent = 'Salvato';
  }, 350);
}
function applyClass(character) {
  const classInfo = CLASSES[character.classe];
  if (!classInfo) return;
  ABILITIES.forEach(ability => (character.ts[ability] = classInfo.ts.includes(ability)));
  if (!character.compArm) character.compArm = classInfo.arm;
  if (!character.compArmi) character.compArmi = classInfo.armi;
  if (character.armatura === 'nessuna') {
    if (character.classe === 'Barbaro') character.armatura = 'barb';
    if (character.classe === 'Monaco') character.armatura = 'monk';
  }
}
function applyBackground(character) {
  (BACKGROUNDS[character.background] || []).forEach(skillId => {
    if (!character.ab[skillId]) character.ab[skillId] = 1;
  });
}
function applyRace(character) {
  const raceInfo = RACES[character.razza];
  if (raceInfo) character.velocita = raceInfo.v;
  if (character.razza === 'Elfo' && !character.ab.percezione) character.ab.percezione = 1;
  if (character.razza === 'Mezzorco' && !character.ab.intimidire) character.ab.intimidire = 1;
}
function editorInput(event) {
  const target = event.target;
  if (!editor || !target.closest('#edb')) return;
  const character = editor.o;
  if (target.dataset.cond) {
    const cond = target.dataset.cond;
    if (target.checked) Engine.addCondition(character, cond);
    else Engine.removeCondition(character, cond);
    editorChanged();
    return;
  }
  const path = target.dataset.e;
  if (!path) return;
  let value;
  if (target.type === 'checkbox') value = target.checked;
  else if (target.dataset.n !== undefined) {
    if (target.value === '') return;
    value = clampInt(target.value, 0, +target.getAttribute('min'), +target.getAttribute('max'));
  } else value = target.value.slice(0, +target.getAttribute('maxlength') || 4000);
  if (path === 'caMan' && value !== '' && !isNumeric(value)) return;
  setPath(character, path, value);
  if (path === 'pfmax' || path === 'pf') character.pf = Math.min(character.pf, character.pfmax);
  if (path === 'livello') character.dvSpesi = Math.min(character.dvSpesi, character.livello);
  const match = /^slot\.(\d)\.(t|u)$/.exec(path);
  if (match) {
    const slot = character.slot[+match[1]];
    slot.u = Math.min(slot.u, slot.t);
  }
  if (event.type === 'change' && ['classe', 'background', 'razza'].includes(path)) {
    if (path === 'classe') applyClass(character);
    if (path === 'background') applyBackground(character);
    if (path === 'razza') applyRace(character);
    fillEditor();
  }
  editorChanged();
}
function editorChanged() {
  updateComputed();
  editorSave();
}
function editorTab(tab) {
  $$('#edb [data-et]').forEach(elem => (elem.hidden = elem.dataset.et !== tab));
  $$('#etabs button').forEach(elem => elem.setAttribute('aria-selected', elem.dataset.tab === tab));
}
function openEditor(character, kind) {
  editor = { o: character, kind };
  AI.aiNote = '';
  $('#edroster').hidden = kind !== 'camp';
  $('#eds').textContent = '';
  renderAttacks();
  fillEditor();
  editorTab('id');
  UI.navigate('ed');
  scrollTo(0, 0);
}
async function editorAction(action, button) {
  const character = editor.o;
  if (action === 'hp') {
    const old = character.pfmax;
    character.pfmax = averageHp(character);
    if (character.pf === old || character.pf > character.pfmax) character.pf = character.pfmax;
  } else if (action === 'spend') {
    const classInfo = CLASSES[character.classe]?.d;
    if (!classInfo) {
      UI.toast('Scegli prima la classe: serve per sapere il tipo di dado vita.', 'err');
      return;
    }
    if (character.dvSpesi >= character.livello) {
      UI.toast('Nessun dado vita disponibile.', 'err');
      return;
    }
    if (character.pf >= character.pfmax) {
      UI.toast('I PF sono già al massimo.');
      return;
    }
    const value = Engine.rollDie(classInfo),
      conMod = abilityMod(character.car.COS),
      healed = Math.max(0, value + conMod);
    character.dvSpesi++;
    const before = character.pf;
    character.pf = Math.min(character.pfmax, character.pf + healed);
    await Engine.showDice([{ s: classInfo, v: value }], 'Dado vita', `+${character.pf - before} PF`);
    if (editor.kind === 'camp') {
      const i = Core.game.pl.indexOf(character);
      if (i >= 0)
        UI.logSystem(
          `${Core.pgName(i)} spende un dado vita: d${classInfo} [${value}] ${signedSpaced(conMod)} = ${healed} → PF ${before} → ${character.pf}/${character.pfmax}.`
        );
    }
  } else if (action === 'long') {
    Engine.longRest(character);
    if (editor.kind === 'camp') {
      const i = Core.game.pl.indexOf(character);
      if (i >= 0) UI.logSystem(`${Core.pgName(i)} completa un riposo lungo: PF e slot ripristinati.`);
    }
  } else if (action === 'slots') {
    if (!CLASSES[character.classe]?.t) {
      UI.toast('La classe scelta non ha slot incantesimo.', 'err');
      return;
    }
    Engine.slotsByRule(character).forEach((count, i) => {
      character.slot[i].t = count;
      character.slot[i].u = Math.min(character.slot[i].u, count);
    });
  } else if (action === 'addw') {
    const i = $('#wsel').value;
    if (i === '') return;
    if (character.att.length >= 20) return;
    const weapon = WEAPONS[+i];
    character.att.push({
      nome: weapon[0],
      tipo: weapon[6] ? 'distanza' : 'mischia',
      car: weapon[5],
      comp: Engine.isProficientWith(character, weapon),
      magia: 0,
      danno: weapon[1],
      tipoD: weapon[2],
      modD: true,
      prop: weapon[3]
    });
    $('#wsel').value = '';
    renderAttacks();
  } else if (action === 'adda') {
    if (character.att.length >= 20) return;
    character.att.push({
      nome: 'Nuovo attacco',
      tipo: 'inc',
      car: 'INC',
      comp: true,
      magia: 0,
      danno: '1d10',
      tipoD: '',
      modD: false,
      prop: ''
    });
    renderAttacks();
  } else if (action === 'rtr') {
    const raceInfo = RACES[character.razza];
    if (raceInfo && !character.privilegi.includes(raceInfo.tr))
      character.privilegi =
        (character.privilegi ? character.privilegi + '\n' : '') + `${character.razza}: ${raceInfo.tr}`;
  }
  fillEditor();
  editorSave();
}
function renderPicks() {
  const picksEl = $('#picks');
  picksEl.innerHTML = Core.roster.length
    ? Core.roster
        .map(attack => {
          const i = UI.picked.indexOf(attack.id);
          return `<button type="button" class="pk" data-pick="${attack.id}" aria-pressed="${i >= 0}"><span class="pkn">${i >= 0 ? i + 1 : ''}</span><b>${escapeHtml(attack.nome || 'Senza nome')}</b><small>${escapeHtml(pgSubtitle(attack))}${AI.missingFields(attack).length ? ` · <em class="miss">incompleta (${AI.missingFields(attack).length})</em>` : ''}</small></button>`;
        })
        .join('')
    : '<small>Non hai ancora personaggi.</small><button type="button" data-newpg>Crea il primo personaggio</button>';
  AI.renderPickWarning();
}
function newPgEditor() {
  if (Core.roster.length >= 50) {
    UI.toast('Hai raggiunto il limite di 50 personaggi.', 'err');
    return;
  }
  const character = Core.blankCharacter();
  character.id = newId();
  Core.roster.push(character);
  Core.saveRoster();
  $('#dlg').close();
  openEditor(character, 'roster');
}

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  renderNotebook,
  renderNotebookSafe,
  renderQuickSheet,
  hpEffect,
  fieldText,
  fieldNumber,
  fieldArea,
  fieldSelect,
  fieldCheck,
  fieldOutput,
  EDITOR_TABS,
  editorHtml,
  renderAttacks,
  fillEditor,
  updateComputed,
  editorSave,
  applyClass,
  applyBackground,
  applyRace,
  editorInput,
  editorChanged,
  editorTab,
  openEditor,
  editorAction,
  renderPicks,
  newPgEditor
});
Object.defineProperty(UI, 'notebookDirty', {
  get: () => notebookDirty,
  set: value => {
    notebookDirty = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'lastHpView', {
  get: () => lastHpView,
  set: value => {
    lastHpView = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'editor', {
  get: () => editor,
  set: value => {
    editor = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'editorSaveTimer', {
  get: () => editorSaveTimer,
  set: value => {
    editorSaveTimer = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
