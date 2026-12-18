/* =====================================================================================
   CRONACHE — js/ui/render-chat.js
   Chat e partita
   Messaggi del Narratore (markdown sicuro, bolle in streaming), carte e badge dei tiri,
   richieste di tiro, scelte rapide, turni di gruppo, banner di combattimento, invio azioni,
   rigenerazione, tiri liberi.
   Il codice è quello dell'originale, riga per riga; cambiano solo i riferimenti ad altri moduli
   (nome → Layer.nome) e l'import iniziale dei dati statici. Il corpo non è indentato di proposito.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Data, Engine, Events, Media, UI } = C;
const { ABILITIES, ABILITY_NAMES, AUTO_FAIL_CONDITIONS, SKILLS, SKILL_BY_ID, UNARMED } = Data;
const { abilityCheckTotal, initiativeTotal, saveTotal, skillTotal } = Engine;
const { $, $$, clampInt, clone, escapeHtml, normText, signed, signedSpaced } = Core;

/* sul dispositivo di un Giocatore il registro è quello del Master: le righe si spediscono a lui */
const logSystem = text => (Core.game.remote ? Events.emit('remoteLog', text) : addEntry({ r: 'sys', t: text }));

/* ================= tiri dei giocatori ================= */
/* condizioni, tratti razziali e arma che incidono sul d20 di una carta */
function cardConditions(card) {
  const character = Core.game.pl[card.w],
    attack = card.k === 'att' && character ? Engine.weaponList(character)[card.ai ?? Engine.matchAttack(character, card.at)] : null;
  return Engine.conditionAdvantage(character, card.k, card.ab, card.sk, card.why, attack);
}
function cardAdvantage(card) {
  if (card.ua != null) return card.ua;
  const character = Core.game.pl[card.w];
  if (!character) return card.adv;
  const kind = card.k === 'prova' ? 'prova' : card.k === 'ts' ? 'ts' : card.k === 'att' ? 'att' : 'x';
  return kind === 'x' ? 0 : Engine.combineAdvantage(card.adv, cardConditions(card));
}
function cardLabel(card) {
  const character = Core.game.pl[card.w];
  if (!character) return 'Tiro';
  if (card.k === 'prova')
    return `${Core.pgName(card.w)} · Prova di ${card.sk ? SKILL_BY_ID[card.sk][1] : card.ab ? ABILITY_NAMES[card.ab] : card.lab || 'caratteristica'}${card.cd != null ? ' · CD ' + card.cd : ''}`;
  if (card.k === 'ts')
    return `${Core.pgName(card.w)} · Tiro salvezza su ${card.ab ? ABILITY_NAMES[card.ab] : card.lab || '?'}${card.cd != null ? ' · CD ' + card.cd : ''}`;
  if (card.k === 'att')
    return `${Core.pgName(card.w)} · Attacco${card.tg ? ' contro ' + card.tg : ''}${card.over ? ' · ⚠ oltre gli attacchi previsti in questo turno: annulla se non è un privilegio' : ''}`;
  if (card.k === 'dan') {
    const attack = Engine.weaponList(character)[card.ai] || Engine.weaponList(character)[0];
    return `${Core.pgName(card.w)} · Danni con ${attack.nome}${card.crit ? ' (critico)' : ''}${card.nc ? " — se l'attacco va a segno" : ''}`;
  }
  if (card.k === 'dadi') return `${Core.pgName(card.w)} · ${card.why} · ${card.f}${card.crit ? ' (critico)' : ''}`;
  if (card.k === 'morte')
    return `${Core.pgName(card.w)} · Tiro salvezza contro la morte (${character.mS} successi, ${character.mF} fallimenti)`;
  return 'Tiro';
}
function cardDetail(card) {
  const character = Core.game.pl[card.w];
  if (!character) return '';
  if (card.k === 'prova') {
    const mod = card.sk ? skillTotal(character, card.sk) : card.ab ? abilityCheckTotal(character, card.ab) : 0;
    return `d20 ${signedSpaced(mod)}${card.sk && character.ab[card.sk] ? (character.ab[card.sk] === 2 ? ' (maestria)' : ' (competente)') : ''}`;
  }
  if (card.k === 'ts') {
    if (!card.ab) return 'd20';
    if (
      (card.ab === 'FOR' || card.ab === 'DES') &&
      character.cond.some(condition => AUTO_FAIL_CONDITIONS.includes(condition))
    )
      return 'fallimento automatico per la condizione';
    return `d20 ${signedSpaced(saveTotal(character, card.ab))}${character.ts[card.ab] ? ' (competente)' : ''}`;
  }
  if (card.k === 'dan') {
    const attack = Engine.weaponList(character)[card.ai] || Engine.weaponList(character)[0];
    return Engine.attackInfo(character, attack).dmg + (card.crit ? ' · dadi raddoppiati' : '');
  }
  return '';
}
function renderRequests() {
  const logEl = $('#log'),
    atEnd = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40;
  UI.refreshNarrativeCards();
  drawRequests();
  UI.renderQuickActions();
  if (atEnd) logEl.scrollTop = logEl.scrollHeight; /* il pannello dei tiri accorcia la cronaca: l'ultima riga resta in vista */
}
function drawRequests() {
  const reqEl = $('#req'),
    pend = Core.game.pend || [];
  $('#in').placeholder = inputPlaceholder();
  if (!pend.length) {
    reqEl.innerHTML = '';
    reqEl.hidden = true;
    return;
  }
  reqEl.hidden = false;
  reqEl.innerHTML =
    `<div class="rqh"><b>Tiri richiesti</b><button class="lnk" data-cancel>Annulla i tiri</button></div>` +
    pend
      .map(card => {
        const character = Core.game.pl[card.w],
          d20k = ['prova', 'ts', 'att'].includes(card.k),
          adv = cardAdvantage(card),
          why = character && d20k && card.ua == null ? cardConditions(card).w : [];
        const advSel = d20k
          ? `<select data-cadv="${card.id}" aria-label="Vantaggio">${[
              [0, 'Normale'],
              [1, 'Vantaggio'],
              [-1, 'Svantaggio']
            ]
              .map(
                option => `<option value="${option[0]}" ${option[0] === adv ? 'selected' : ''}>${option[1]}</option>`
              )
              .join('')}</select>`
          : '';
        const wsel =
          card.k === 'att' && character
            ? `<select data-cw="${card.id}" aria-label="Arma">${Engine.weaponList(character)
                .map((attack, i) => {
                  const info = Engine.attackInfo(character, attack);
                  return `<option value="${i}" ${i === (card.ai ?? Engine.matchAttack(character, card.at)) ? 'selected' : ''}>${escapeHtml(attack.nome || 'Senza nome')} (${signed(info.bon)}, ${escapeHtml(info.dmg)})</option>`;
                })
                .join('')}</select>`
            : '';
        const text =
          card.k === 'dan'
            ? `<input data-cex="${card.id}" value="${escapeHtml(card.ex || '')}" placeholder="Dadi extra, es. 2d6" maxlength="40" style="width:150px">`
            : '';
        const det = cardDetail(card);
        return `<div class="rq"><div class="rl"><b>${escapeHtml(cardLabel(card))}</b>${det || why.length ? `<small>${escapeHtml(det)}${why.length ? (det ? ' · ' : '') + Engine.advantageName(adv) + ' per: ' + escapeHtml(why.join(', ')) : ''}</small>` : ''}</div>${wsel}${advSel}${text}${card.k === 'dan' && card.nc ? `<button data-skip="${card.id}">Non serve</button>` : ''}<button class="pri" data-roll="${card.id}">Tira</button></div>`;
      })
      .join('');
  if (busy) $$('#req button,#req select,#req input').forEach(elem => (elem.disabled = true));
}
async function rollCard(id) {
  if (busy || Engine.rolling) return;
  const i = Core.game.pend.findIndex(die => die.id === id);
  if (i < 0) return;
  const card = Core.game.pend[i];
  if (Core.game.remote) {
    /* il dado lo tira il Master: la carta sparisce e torna se la richiesta non va a buon fine */
    Core.game.pend.splice(i, 1);
    renderRequests();
    const intent = card.nx ? { type: 'check' } : { type: 'dice', kind: 'card' };
    Events.emit('intent', { ...intent, id, ua: card.ua, ai: card.ai, ex: card.ex });
    return;
  }
  if (!Core.game.pl[card.w]) {
    Core.game.pend.splice(i, 1);
    renderRequests();
    return;
  }
  const character = Core.game.pl[card.w],
    who = Core.pgName(card.w),
    adv = ['prova', 'ts', 'att'].includes(card.k) ? cardAdvantage(card) : 0;
  let txt = '';
  if (card.k === 'dan' || card.k === 'dadi') {
    const attack = card.k === 'dan' ? Engine.weaponList(character)[card.ai] || Engine.weaponList(character)[0] : null,
      formula = Engine.parseFormula(card.k === 'dan' ? Engine.attackInfo(character, attack).dmg : card.f);
    if (!formula) {
      UI.showError(
        card.k === 'dan'
          ? `La formula dei danni di "${attack.nome}" non è valida (${attack.danno || 'vuota'}): correggila nella scheda, ad esempio 1d8.`
          : 'Formula non valida.'
      );
      return;
    }
    let extraFormula = null;
    if (card.k === 'dan' && card.ex) {
      extraFormula = Engine.parseFormula(card.ex);
      if (!extraFormula) {
        UI.showError('Dadi extra non validi: scrivi ad esempio 2d6.');
        return;
      }
    }
  }
  Core.game.pend.splice(i, 1);
  UI.showError('');
  Engine.rolling = true;
  renderRequests();
  try {
    if (card.k === 'prova') {
      const mod = card.sk ? skillTotal(character, card.sk) : card.ab ? abilityCheckTotal(character, card.ab) : 0,
        rank = card.sk ? character.ab[card.sk] : 0,
        lab = card.sk
          ? `Prova di ${SKILL_BY_ID[card.sk][1]} (${SKILL_BY_ID[card.sk][2]}${rank === 2 ? ', maestria' : rank === 1 ? ', competente' : ''})`
          : card.ab
            ? `Prova di ${ABILITY_NAMES[card.ab]}`
            : `Prova (${card.lab || 'generica'})`;
      const rolled = Engine.rollD20(adv, Engine.isLucky(character)),
        total = rolled.v + mod,
        success = card.cd != null ? total >= card.cd : null;
      await Engine.showDice(
        Engine.d20Faces(rolled),
        `${who} · ${lab}`,
        total + (success == null ? '' : success ? ' · successo' : ' · fallimento'),
        false,
        Engine.d20Info(character, rolled, card.sk ? SKILL_BY_ID[card.sk][2] : card.ab, mod, rank === 2 ? 'Maestria' : rank === 1 ? 'Competenza' : 'Bonus', { dc: card.cd ?? null, pg: card.w })
      );
      txt = `${who} · ${lab}: ${rolled.txt} ${signedSpaced(mod)} = ${total}${card.cd != null ? ` contro CD ${card.cd} → ${success ? 'SUCCESSO' : 'FALLIMENTO'}` : ''}`;
    } else if (card.k === 'ts') {
      if (
        card.ab &&
        (card.ab === 'FOR' || card.ab === 'DES') &&
        character.cond.some(die => AUTO_FAIL_CONDITIONS.includes(die))
      )
        txt = `${who} · Tiro salvezza su ${ABILITY_NAMES[card.ab]}: FALLIMENTO automatico (${character.cond.filter(die => AUTO_FAIL_CONDITIONS.includes(die)).join(', ')})`;
      else {
        const mod = card.ab ? saveTotal(character, card.ab) : 0,
          lab = `Tiro salvezza su ${card.ab ? ABILITY_NAMES[card.ab] : card.lab || '?'}${card.ab && character.ts[card.ab] ? ' (competente)' : ''}`,
          rolled = Engine.rollD20(adv, Engine.isLucky(character)),
          total = rolled.v + mod,
          success = card.cd != null ? total >= card.cd : null;
        await Engine.showDice(
          Engine.d20Faces(rolled),
          `${who} · ${lab}`,
          total + (success == null ? '' : success ? ' · successo' : ' · fallimento'),
          false,
          Engine.d20Info(character, rolled, card.ab, mod, 'Competenza', { dc: card.cd ?? null, pg: card.w })
        );
        txt = `${who} · ${lab}: ${rolled.txt} ${signedSpaced(mod)} = ${total}${card.cd != null ? ` contro CD ${card.cd} → ${success ? 'SUCCESSO' : 'FALLIMENTO'}` : ''}`;
      }
    } else if (card.k === 'att') {
      const attackIdx = card.ai ?? Engine.matchAttack(character, card.at),
        attack = Engine.weaponList(character)[attackIdx] || UNARMED,
        info = Engine.attackInfo(character, attack),
        rolled = Engine.rollD20(adv, Engine.isLucky(character)),
        total = rolled.v + info.bon,
        crit = rolled.v === 20,
        natOne = rolled.v === 1,
        hit = !natOne && (crit || (card.ca != null && total >= card.ca));
      const out = natOne
        ? 'MANCATO (1 naturale)'
        : crit
          ? 'COLPO CRITICO'
          : card.ca != null
            ? hit
              ? 'COLPITO'
              : 'MANCATO'
            : '';
      await Engine.showDice(
        Engine.d20Faces(rolled),
        `${who} · ${attack.nome}`,
        natOne ? 'mancato' : crit ? 'critico!' : card.ca != null ? (hit ? 'colpito' : 'mancato') : String(total),
        false,
        Engine.d20Info(character, rolled, info.ab, info.bon, 'Competenza e magia', {
          pg: card.w,
          ...(card.ca != null || crit || natOne ? { dc: card.ca ?? null, target: 'CA', success: hit, okText: crit ? 'Colpo critico' : 'Colpito', koText: 'Mancato' } : {})
        })
      );
      txt = `${who} · Attacco con ${attack.nome}${card.tg ? ' contro ' + card.tg : ''}: ${rolled.txt} ${signedSpaced(info.bon)} = ${total}${card.ca != null && !crit && !natOne ? ' contro CA ' + card.ca : ''}${out ? ' → ' + out : ''}`;
      if (!natOne && (hit || card.ca == null))
        Core.game.pend.unshift({
          id: Math.random().toString(36).slice(2, 9),
          k: 'dan',
          w: card.w,
          ai: attackIdx,
          crit,
          nc: card.ca == null && !crit
        });
    } else if (card.k === 'dan') {
      const attack = Engine.weaponList(character)[card.ai] || Engine.weaponList(character)[0],
        formula = Engine.parseFormula(Engine.attackInfo(character, attack).dmg),
        rolled = Engine.rollFormula(formula, card.crit),
        extraFormula = card.ex ? Engine.parseFormula(card.ex) : null,
        extraRolled = extraFormula ? Engine.rollFormula(extraFormula, card.crit) : null,
        tot = Math.max(0, rolled.t + (extraRolled ? extraRolled.t : 0));
      await Engine.showDice(
        [...rolled.r, ...(extraRolled ? extraRolled.r : [])].map(die => ({ s: die.s, v: Math.abs(die.v) })),
        `${who} · danni con ${attack.nome}`,
        `${tot}${attack.tipoD ? ' ' + attack.tipoD : ''}`
      );
      txt = `${who} · Danni con ${attack.nome}${card.crit ? ' (critico: dadi raddoppiati)' : ''}: ${Engine.rollText(formula, rolled, card.crit)}${extraRolled ? ` + extra ${Engine.rollText(extraFormula, extraRolled, card.crit)}` : ''}${extraRolled || rolled.t < 0 ? ' → totale ' + tot : ''} danni${attack.tipoD ? ' ' + attack.tipoD : ''}`;
    } else if (card.k === 'dadi') {
      const formula = Engine.parseFormula(card.f),
        rolled = Engine.rollFormula(formula, card.crit);
      await Engine.showDice(
        rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) })),
        `${who} · ${card.why}`,
        String(rolled.t)
      );
      txt = `${who} · ${card.why}: ${Engine.rollText(formula, rolled, card.crit)}`;
    } else if (card.k === 'morte') {
      const deathRoll = Engine.rollD20(0, Engine.isLucky(character)),
        value = deathRoll.v,
        luck = deathRoll.txt.includes('Fortunato')
          ? ` (Fortunato: ${deathRoll.txt.slice(5, deathRoll.txt.indexOf(']'))})`
          : '';
      await Engine.showDice([{ s: 20, v: value }], `${who} · TS contro la morte`, value >= 10 ? 'successo' : 'fallimento');
      if (value === 20) {
        character.pf = 1;
        character.mS = 0;
        character.mF = 0;
        Engine.removeCondition(character, 'Privo di sensi');
        txt = `${who} · Tiro salvezza contro la morte: d20 [20]${luck} → 20 naturale: torna a 1 PF e riprende i sensi.`;
      } else {
        if (value === 1) character.mF = Math.min(3, character.mF + 2);
        else if (value < 10) character.mF++;
        else character.mS++;
        txt = `${who} · Tiro salvezza contro la morte: d20 [${value}]${luck} → ${value === 1 ? '1 naturale: due fallimenti' : value < 10 ? 'fallimento' : 'successo'} (successi ${character.mS}/3, fallimenti ${character.mF}/3)`;
        if (character.mF >= 3) txt += '. Tre fallimenti: il personaggio muore.';
        else if (character.mS >= 3) {
          character.mS = 3;
          character.mF = 0;
          txt +=
            '. Tre successi: è stabile, a 0 PF e privo di sensi (non tira più contro la morte finché non subisce danni).';
        }
      }
    }
  } finally {
    Engine.rolling = false;
  }
  if (txt && card.nx) txt = Engine.narrationRolled(card, txt);
  if (txt) logSystem(txt);
  Core.save();
  renderRequests();
  UI.renderQuickSheet();
  if (!Engine.awaitingRolls()) {
    Core.game.chain = 0;
    if (card.kick)
      reply(
        `Il tiro contro la morte di ${who} è appena stato tirato dal programma. Esito ufficiale: «${txt}». Riporta esattamente questo esito e questi conteggi di successi e fallimenti, senza cambiarli. Narra in poche righe cosa si vede, senza far agire né attaccare altri combattenti: i turni seguono l'iniziativa e non puoi chiedere altri tiri contro la morte.`,
        true
      );
    else reply();
  }
}

/* ================= registro ================= */
const miniMarkdown = text =>
  escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\n/g, '<br>');
function formatNarrator(text, aside) {
  text = text.replace(/\*{1,2}\s*(\[[^\]\n]{1,250}\])\s*\*{1,2}/g, '$1');
  let out = '',
    last = 0;
  const tagRe = Engine.tagRegex();
  let match;
  while ((match = tagRe.exec(text))) {
    out += miniMarkdown(text.slice(last, match.index));
    const kind = Engine.tagKind(match[1]);
    if (!aside && Engine.PLAYER_TAG_KINDS.includes(kind) && !Engine.isPlaceholderTag(match[2])) {
      let raw = (match[2] || '').trim();
      if (kind === 'ATTACCO') raw = raw.replace(/,?\s*(?:^|[^a-z])c\.?a\.?\s*:?\s*\d+/i, '');
      out += `<span class="tg">${escapeHtml(Engine.TAG_LABELS[kind] + (raw ? ': ' + raw : ''))}</span>`;
    }
    last = match.index + match[0].length;
  }
  out += miniMarkdown(text.slice(last));
  return out.replace(/(<br>\s*){3,}/g, '<br><br>').replace(/^(<br>\s*)+|(<br>\s*)+$/g, '');
}
const TYPING_BUBBLE = '<div class="m dm typ" aria-label="Il Narratore sta scrivendo"><i></i><i></i><i></i></div>';
const TYPING_DOTS = '<span class="typ" aria-label="Il Narratore sta scrivendo"><i></i><i></i><i></i></span>';
/* attesa della narrazione (Fase 10): i tre puntini più uno scheletro di righe che «respira» finché arriva il testo */
const LIVE_WAIT = TYPING_DOTS + '<span class="skel" aria-hidden="true"><i></i><i></i><i></i></span>';
/* testo mostrabile durante lo streaming: niente ragionamento interno, niente tag non ancora chiusi, niente grassetto a metà */
function streamSafe(text) {
  text = AI.stripThinking(text, true);
  const i = text.lastIndexOf('[');
  if (i >= 0 && text.indexOf(']', i) < 0) text = text.slice(0, i);
  if ((text.match(/\*\*/g) || []).length % 2) text = text.slice(0, text.lastIndexOf('**'));
  return text.replace(/\s+$/, '');
}
function liveBubble(aside, view) {
  const logEl = $('#log');
  $('.typ')?.remove();
  const elem = document.createElement('div');
  elem.className = 'm nw ' + (aside ? 'aside' : 'dm') + ' live';
  elem.innerHTML = LIVE_WAIT;
  logEl.appendChild(elem);
  logEl.scrollTop = logEl.scrollHeight;
  let txt = '',
    paintTimer = null;
  const paint = () => {
    paintTimer = null;
    const text = streamSafe(view ? view(txt) : txt),
      near = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 160;
    elem.innerHTML = text ? formatNarrator(text, aside) : LIVE_WAIT;
    if (near) logEl.scrollTop = logEl.scrollHeight;
  };
  return {
    set(text) {
      txt = text;
      if (!paintTimer) paintTimer = setTimeout(paint, 50);
    },
    reset() {
      txt = '';
      clearTimeout(paintTimer);
      paintTimer = null;
      elem.innerHTML = LIVE_WAIT;
    },
    done() {
      clearTimeout(paintTimer);
      elem.remove();
    }
  };
}
let genController = null;
const abortGeneration = () => {
  if (genController) genController.abort();
};
/* ================= Fase 10: card di dialogo dei PNG ================= */
/* chi parla in un messaggio del Narratore: un nome noto vicino a una battuta tra virgolette e a un verbo di parola
   («…», sussurra Doran / Doran: «…»). Nel dubbio niente; mai un personaggio dei giocatori. Nomi noti: il diario
   (game.world.npcs), la memoria e la scena del copione sul Master (solo i nomi), il Codex pubblico ovunque, e i nomi
   che la frase stessa presenta. Ruolo e atteggiamento si mostrano solo se il dispositivo li conosce già. */
const SPEECH_VERBS =
  'dic[eo]|disse|sussurr\\w*|mormor\\w*|rispond\\w*|rispose|ringhi\\w*|esclam\\w*|chied\\w*|chiese|grid\\w*|borbott\\w*|sibil\\w*|replic\\w*|aggiung\\w*|annunci\\w*|ruggisc\\w*|bisbigli\\w*|urla\\w*|comment\\w*|spieg\\w*|ammett\\w*|insist\\w*|tuon\\w*|ride|sorrid\\w*|ordin\\w*|avvert\\w*|prosegu\\w*|incalz\\w*|sbott\\w*|implor\\w*|conferm\\w*';
const QUOTE_RE = /[«“"]([^«»“”"\n]{2,400})[»”"]/g;
function knownNpcs() {
  const game = Core.game,
    out = new Map();
  const add = (name, role, attitude) => {
    name = String(name || '').trim();
    if (name.length < 2 || name.length > 60) return;
    const key = normText(name),
      old = out.get(key) || { n: name, r: '', a: '' };
    old.r = old.r || role || '';
    old.a = old.a || attitude || '';
    out.set(key, old);
  };
  if (!game.remote) {
    (game.world.npcs || []).forEach(npc => add(npc.name, npc.role, npc.attitude));
    (game.storyMemory && Array.isArray(game.storyMemory.npcs) ? game.storyMemory.npcs : []).forEach(npc => add(npc.n, npc.r));
    const scene = AI.currentScene && AI.scriptActive && AI.scriptActive() ? AI.currentScene() : null;
    (scene && scene.npcs ? scene.npcs : []).forEach(npc => add(npc.name, ''));
  }
  if (UI.Codex) UI.Codex.build().persone.forEach(npc => add(npc.n, npc.r));
  return out;
}
function npcSpeaker(text) {
  if (!text || !Core.game || !Core.game.started) return null;
  const plain = String(text).replace(/\*\*?/g, '');
  if (!/[«“"]/.test(plain)) return null;
  const known = knownNpcs();
  if (AI.extractStory) AI.extractStory(plain, Core.game).npcs.forEach(npc => !known.has(normText(npc.n)) && known.set(normText(npc.n), { n: npc.n, r: npc.r || '', a: '' }));
  const pcs = Core.game.pl.map(pg => normText(pg.nome)).filter(Boolean);
  const names = [...known.values()].filter(npc => !pcs.some(pc => pc === normText(npc.n) || pc.split(' ')[0] === normText(npc.n).split(' ')[0]));
  if (!names.length) return null;
  const verb = new RegExp(`\\b(?:${SPEECH_VERBS})\\b`, 'i');
  for (const match of plain.matchAll(QUOTE_RE)) {
    const before = plain.slice(Math.max(0, match.index - 90), match.index),
      after = plain.slice(match.index + match[0].length, match.index + match[0].length + 70);
    for (const npc of names) {
      const esc = npc.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const nameRe = new RegExp(`(^|[^\\p{L}])${esc}(?![\\p{L}])`, 'iu');
      /* «…», sussurra (il vecchio) Doran — Doran sussurra: «…» — Doran: «…» */
      const afterHit = nameRe.test(after) && verb.test(after.slice(0, (after.search(nameRe) >= 0 ? after.search(nameRe) : 0) + npc.n.length + 30));
      const tail = before.slice(-60),
        beforeHit = nameRe.test(tail) && (verb.test(tail.slice(tail.search(nameRe))) || new RegExp(`${esc}\\s*:\\s*$`, 'iu').test(before));
      if (afterHit || beforeHit)
        return { n: npc.n, r: npc.r, a: Core.game.remote ? '' : npc.a && npc.a !== 'sconosciuto' ? npc.a : '', line: match[1].trim().slice(0, 240) };
    }
  }
  return null;
}
const ATTITUDE_LABEL = { amichevole: 'Amichevole', neutrale: 'Neutrale', ostile: 'Ostile' };
function npcCardHtml(speaker) {
  if (!speaker) return '';
  return `<div class="npcd" data-npc="${escapeHtml(speaker.n)}">${UI.npcPortrait ? UI.npcPortrait(speaker.n, 'npcp') : ''}<div class="npcm"><b>${escapeHtml(speaker.n)}</b>${speaker.r ? `<small>${escapeHtml(speaker.r)}</small>` : ''}</div>${ATTITUDE_LABEL[speaker.a] ? `<span class="npca a-${speaker.a}" title="Atteggiamento verso il gruppo">${ATTITUDE_LABEL[speaker.a]}</span>` : ''}</div>`;
}
const entryHtml = entry =>
  entry.nx
    ? UI.narrativeCardHtml(entry)
    : entry.r === 'dm'
    ? `<div class="m ${entry.aside ? 'aside' : 'dm'}">${entry.aside ? '' : npcCardHtml(npcSpeaker(entry.t))}${formatNarrator(entry.t, entry.aside)}<div class="rlw"><button type="button" class="rl" data-vo-replay aria-label="Riascolta questo messaggio del Narratore">▶ Riascolta</button></div></div>`
    : entry.r === 'pg'
      ? `<div class="m pg">${entry.n ? `<b class="who">${escapeHtml(entry.n)}</b>` : ''}${entry.qs ? '<small class="qtag">Domanda · il turno continua</small>' : ''}${miniMarkdown(entry.t)}</div>`
      : UI.systemHtml(entry.t);
/* «✦ Opzioni» e «↻ Rigenera» (Fase 5): un solo gruppo #mctl, nell'angolo dell'ultimo messaggio del Narratore;
   senza messaggi del Narratore resta nella barra (.aux). Prima di riscrivere la cronaca torna nella barra, così
   gli id #opt e #rg esistono sempre */
const msgControls = $('#mctl');
function parkMessageControls() {
  const bar = $('.aux');
  if (msgControls && bar && msgControls.parentElement !== bar) bar.insertBefore(msgControls, bar.querySelector('.kb'));
}
function placeMessageControls() {
  if (!msgControls) return;
  const all = $('#log').querySelectorAll('.m.dm:not(.live):not(.typ) > .rlw'),
    host = all[all.length - 1];
  if (!host) return parkMessageControls();
  if (msgControls.parentElement !== host) host.appendChild(msgControls);
}
function addEntry(entry) {
  /* il piano <regia> non entra mai nel registro pubblico, qualunque sia la fonte del testo (Fase 7) */
  if (entry.r === 'dm' && /<\s*\/?\s*regia\b|\[\s*AVANZA[ _-]?SCENA/i.test(entry.t)) entry.t = AI.stripDirection(entry.t).trim();
  Core.game.log.push(entry);
  /* memoria episodica: ogni messaggio del Narratore (IA, Master umano o offline) aggiorna PNG, luoghi e missioni */
  if (entry.r === 'dm' && !entry.aside && !Core.game.remote) AI.updateStoryMemory(entry.t);
  if (document.body.dataset.v !== 'play') return;
  const logEl = $('#log');
  $('.typ')?.remove();
  logEl.insertAdjacentHTML('beforeend', entryHtml(entry));
  logEl.lastElementChild?.classList.add('nw');
  placeMessageControls();
  if (busy) logEl.insertAdjacentHTML('beforeend', TYPING_BUBBLE);
  logEl.scrollTop = logEl.scrollHeight;
  UI.renderQuickActions();
}
function drawLog() {
  const logEl = $('#log');
  parkMessageControls();
  UI.keepDice(logEl, () => (logEl.innerHTML = Core.game.log.map(entryHtml).join('') + (busy ? TYPING_BUBBLE : '')));
  placeMessageControls();
  logEl.scrollTop = logEl.scrollHeight;
  UI.renderQuickActions();
}
let busy = false;
function setBusy(value) {
  busy = value;
  ['#opt', '#rg', '#in'].forEach(selector => ($(selector).disabled = value));
  const goEl = $('#go');
  goEl.disabled = false;
  goEl.textContent = value ? 'Ferma' : 'Invia';
  goEl.className = value ? 'stop' : 'pri';
  goEl.setAttribute('aria-label', value ? 'Ferma la generazione' : 'Invia');
  $$('#req button,#req select,#req input').forEach(elem => (elem.disabled = value));
  $('.typ')?.remove();
  updateGroupUi();
  UI.renderQuickActions();
  if (value && document.body.dataset.v === 'play') {
    $('#st').textContent = '';
    const logEl = $('#log');
    logEl.insertAdjacentHTML('beforeend', TYPING_BUBBLE);
    logEl.scrollTop = logEl.scrollHeight;
  }
}
/* senza chiavi API il Narratore risponde offline (js/ai/story-memory.js): tono, classe, esito dei tiri e memoria */
let offlineHinted = false;
async function offlineReply() {
  const session = Core.game;
  setBusy(true);
  UI.showError('');
  await Core.wait(380);
  if (Core.game !== session) {
    setBusy(false);
    return;
  }
  const lastAction = [...session.log].reverse().find(entry => entry.r === 'pg'),
    text = AI.offlineNarration(lastAction ? lastAction.t : '', session);
  addEntry({ r: 'dm', t: text });
  Core.save();
  setBusy(false);
  Media.VoceBardo.speakAuto(text);
  renderRequests();
  UI.renderQuickSheet();
  /* un solo avviso: quello dell'Avventura Rapida (js/ui/onboarding.js) dice già la stessa cosa */
  if (!offlineHinted && !/offline/.test($('#toasts').textContent)) {
    offlineHinted = true;
    UI.Toast.show(
      'Narratore offline: risposte brevi e atmosferiche. Aggiungi una chiave gratuita in Impostazioni per la narrazione completa dell\'IA.',
      { timeout: 9000, actions: [{ label: 'Apri Impostazioni', primary: true, run: () => UI.openSettings() }, { label: 'Più tardi' }] }
    );
  }
}
async function reply(extra, auto, isQuestion) {
  if (busy || Core.game.remote) return;
  /* con un Master umano la narrazione dell'IA è spenta: decide js/ui/master-panel.js */
  if (UI.regiaMode() !== 'ai_full') return UI.masterReply(extra, auto, isQuestion);
  /* le richieste a parte («✦ Opzioni») e le continuazioni automatiche restano compito dell'IA */
  if (!UI.hasProvider() && !extra && !auto) return offlineReply();
  const session = Core.game,
    aside = !!extra && !auto;
  let again = false,
    live = null,
    success = false,
    skip = null,
    plan = '';
  setBusy(true);
  UI.showError('');
  genController = new AbortController();
  Media.VoceBardo.begin(auto);
  if (document.body.dataset.v === 'play') live = liveBubble(aside);
  try {
    const opts = {
      signal: genController.signal,
      onDelta: text2 => {
        live && live.set(text2);
        Media.VoceBardo.feed(text2);
      },
      onReset: () => {
        live && live.reset();
        Media.VoceBardo.reset();
      },
      /* pensiero silenzioso del Narratore (js/ai/director.js): resta sul dispositivo del Master */
      onPlan: value => {
        plan = value;
      },
      /* Regola Ferrea (Fase 9): temperatura bassa; altrimenti quella predefinita di AI.askAI */
      temperature: AI.fidelityTemperature()
    };
    let text = await AI.askAI(AI.systemPromptStatic(), AI.buildMessages(extra, AI.systemPromptDynamic()), opts);
    if (!aside && !isQuestion && Core.game === session && Engine.combatLive()) {
      let violations = Engine.turnViolations(text);
      if (violations.bad.length) {
        text = await AI.askAI(
          AI.systemPromptStatic(),
          AI.buildMessages(
            (extra ? extra + '\n' : '') +
              'CORREZIONE DEL PROGRAMMA: ' +
              violations.why.join(' ') +
              ' Riscrivi la risposta da capo rispettando il turno.',
            AI.systemPromptDynamic()
          ),
          opts
        );
        violations = Engine.turnViolations(text);
      }
      if (violations.bad.length) {
        violations.bad.forEach(character => {
          text = text.replace(character, '');
        });
        skip = violations.why;
      }
    }
    /* copione (Fase 8): [AVANZA_SCENA] nel piano porta alla scena successiva, la cui introduzione si aggiunge a
       questa stessa risposta (una sola voce di registro: «Rigenera» annulla anche il cambio di scena) */
    const sceneStep = !aside && !isQuestion && Core.game === session && AI.scriptActive() && AI.wantsAdvance(plan),
      upcoming = sceneStep ? AI.nextScene() : null;
    if (upcoming) text = text.replace(/\s+$/, '') + '\n\n' + AI.sceneIntroText(upcoming);
    Media.VoceBardo.flushStream(text);
    genController = null;
    live && live.done();
    live = null;
    if (Core.game !== session) return;
    if (isQuestion) {
      addEntry({
        r: 'dm',
        t:
          text
            .replace(Engine.tagRegex(), '')
            .replace(/\n{3,}/g, '\n\n')
            .trim() || text
      });
      Core.save();
    } else if (aside) {
      addEntry({ r: 'dm', t: text, aside: true });
      Core.save();
    } else {
      Core.game.snap = {
        li: Core.game.log.length,
        v: Core.game.pl.map(Core.volatileState),
        cb: clone(Core.game.combat),
        ax: auto ? extra : '',
        ch: Core.game.chain,
        mem: {
          w: clone(Core.game.world),
          notes: Core.game.notes,
          wsync: Core.game.wsync,
          sum: Core.game.sum,
          ltm: clone(Core.game.ltm),
          sm: clone(Core.game.storyMemory),
          sp: clone(Core.game.secretPlot),
          ck: clone(Core.game.clocks),
          ...(AI.scriptActive() ? { sc: AI.scriptProgress() } : {})
        },
        mp: Core.game.map ? clone(Core.game.map) : null
      };
      addEntry({ r: 'dm', t: text });
      if (plan) AI.applyDirection(plan);
      if (sceneStep) AI.advanceScene();
      if (skip) logSystem('Ignorato dal programma (fuori turno): ' + skip.join(' '));
      const need = await Engine.processNarratorTags(text);
      Core.game.snap.end = Core.game.log.length;
      Core.save();
      again = need && !Engine.awaitingRolls() && Core.game.chain < 3;
      if (again) Core.game.chain++;
      AI.updateMemory();
      AI.compressMemory();
    }
    success = true;
  } catch (err) {
    live && live.done();
    Media.VoceBardo.stop();
    if (Core.game === session) {
      /* doppio fallimento (dopo l'auto-retry silenzioso di AI.askAI): messaggio chiaro e «Riprova», nessun gergo */
      UI.showError(err.stopped ? 'Generazione interrotta. Premi "Rigenera risposta" per riprovare.' : AI.friendlyError(err));
      $('#st').textContent = '';
      if (!err.stopped && !/Solo Libro/.test(err.message || '') && document.body.dataset.v === 'play')
        UI.Toast.show(AI.friendlyError(err), {
          kind: 'err',
          timeout: 10000,
          actions: [{ label: 'Riprova', primary: true, run: () => !busy && Core.game === session && reply(extra, auto, isQuestion) }, { label: 'Chiudi' }]
        });
    }
  } finally {
    genController = null;
    setBusy(false);
    if (Core.game === session && document.body.dataset.v === 'play') {
      renderRequests();
      UI.renderQuickSheet();
    }
  }
  if (again && Core.game === session) {
    Media.VoceBardo.chain();
    return reply();
  }
  if (success && !aside && !isQuestion && Core.game === session) return Engine.settleTurn();
}

/* ===== turno di gruppo ===== */
function queuedActions() {
  const list = [];
  for (let i = Core.game.log.length - 1; i >= 0; i--) {
    const entry = Core.game.log[i];
    if (entry.aside) continue;
    if (entry.r === 'dm') break;
    if (entry.r === 'pg') {
      if (entry.q) list.unshift(entry);
      else break;
    }
  }
  return list;
}
function updateGroupUi() {
  const multi = Core.game.pl.length > 1 && Core.game.started,
    queue = multi ? queuedActions() : [],
    flushEl = $('#flush'),
    qsEl = $('#qs');
  if (!flushEl || !qsEl) return;
  flushEl.hidden = !queue.length || busy;
  flushEl.disabled = busy;
  flushEl.textContent = `Invia turno al Master (${queue.length} ${queue.length === 1 ? 'azione' : 'azioni'})`;
  const done = new Set(queue.map(entry => entry.pi));
  qsEl.hidden = !queue.length || busy;
  qsEl.innerHTML = queue.length
    ? '<span>In coda:</span>' +
      Core.game.pl
        .map((_, i) =>
          done.has(i)
            ? `<span class="ok">✓ ${escapeHtml(Core.pgName(i))}</span>`
            : `<span class="wt">${escapeHtml(Core.pgName(i))}</span>`
        )
        .join('') +
      '<button class="lnk" data-qundo>Annulla ultima</button>'
    : '';
  $$('#who [data-gm]').forEach(elem => elem.setAttribute('aria-pressed', String(elem.dataset.gm === Core.game.mode)));
  const live = Engine.combatLive();
  $$('#who [data-gm]').forEach(quest => {
    quest.disabled = live;
    quest.title = live ? "Durante lo scontro vale l'ordine di iniziativa" : '';
  });
  {
    const elem = $('#who .seg');
    if (elem) elem.hidden = live;
  }
  $('#in').placeholder = inputPlaceholder();
  renderCombatBanner();
}
function inputPlaceholder() {
  if (Core.game.pend.length) return 'Prima completa i tiri richiesti';
  if (UI.initiativeView().pending) return 'Prima si tira l’iniziativa';
  if (Engine.combatLive()) {
    const combatant = Engine.currentCombatant();
    if (Engine.reactMode) return `Reazione di ${Core.pgName(Core.game.cur)}: cosa fa?`;
    if (Engine.isAutoTurn(combatant)) return `Ora agisce ${combatant.name}…`;
    return Core.game.cur === combatant.pgIdx
      ? Core.game.combat.acted
        ? `Altro per ${combatant.name}? Oppure scrivi «fine turno»`
        : `Cosa fa ${combatant.name}?`
      : `Fuori turno: tocca a ${combatant.name}`;
  }
  return Core.game.mode === 'group' && Core.game.pl.length > 1 ? `Cosa fa ${Core.pgName(Core.game.cur)}?` : 'Cosa fai?';
}
/* barra tattica dello scontro (Fase 5): una riga da ~44px in cima alla cronaca con round, turno, Mappa, il comando
   principale (Fine turno / Fai agire / Annulla reazione) e ▾ per l'ordine d'iniziativa, Reazione e Chiudi scontro */
function combatOrderHtml(view) {
  const combat = Core.game.combat;
  return combat.order
    .map((combatant, i) => {
      const character = combatant.isPg ? Core.game.pl[combatant.pgIdx] : null,
        on = !view.pending && i === combat.turnIdx,
        note = character
          ? `PF ${character.pf}/${character.pfmax}${character.pft ? ' +' + character.pft : ''}${character.mF >= 3 ? ' · morto' : character.cond.length ? ' · ' + character.cond.join(', ') : ''}`
          : Engine.foeNote(combatant);
      return `<li class="${on ? 'on' : ''}${character && (character.pf === 0 || character.mF >= 3) ? ' dn' : ''}"${on ? ' aria-current="true"' : ''}><b class="cin">${combatant.init}</b><span class="cn">${escapeHtml(combatant.name)}</span>${note ? `<small>${escapeHtml(note)}</small>` : ''}<button type="button" class="cd" data-cbdel="${i}" aria-label="Rimuovi ${escapeHtml(combatant.name)} dallo scontro">×</button></li>`;
    })
    .concat(
      Engine.initiativeWaiting().map(pg => `<li class="wait"><b class="cin">–</b><span class="cn">${escapeHtml(Core.pgName(pg))}</span>${UI.initiativeControls(pg)}</li>`)
    )
    .join('');
}
function renderCombatBanner() {
  UI.renderInitiativeStrip(); /* la barra d'iniziativa della mappa (telefono) segue gli stessi turni */
  const banner = $('#cbn');
  if (!banner) return;
  const combat = Core.game.combat;
  if (Core.game.remote || !Core.game.started || !combat.active || (!combat.order.length && !combat.initiativePending)) {
    banner.hidden = true;
    banner.innerHTML = '';
    banner.dataset.k = '';
    return;
  }
  banner.hidden = false;
  const view = UI.initiativeView(),
    live = Engine.combatLive(),
    /* chi deve ancora tirare l'iniziativa (anche a Round iniziato) trova qui i propri comandi: la barra si apre */
    open = !!Engine.combatPanelOpen || Engine.initiativeWaiting().length > 0;
  let title,
    sub,
    main = '';
  if (!live) {
    const waiting = Engine.initiativeWaiting().map(Core.pgName);
    title = `<b>Iniziativa</b> • ${waiting.length ? 'mancano ' + escapeHtml(waiting.join(', ')) : 'tutti pronti'}`;
    sub = 'I turni partono quando tutti hanno tirato l’iniziativa: i comandi per tirare sono nella card in cronaca.';
  } else {
    const active = Engine.currentCombatant(),
      auto = Engine.isAutoTurn(active),
      idle = !busy && !Engine.rolling && !Core.game.pend.length;
    title = `<b class="cbrn">R${combat.round}</b> • Turno di <b>${escapeHtml(active.name)}</b>`;
    sub = Engine.reactMode
      ? `Reazione di ${escapeHtml(Core.pgName(Core.game.cur))}: scrivi cosa fa. Il turno non avanza.`
      : auto
        ? busy
          ? `${escapeHtml(active.name)} sta agendo…`
          : active.isPg
            ? 'È a 0 PF: tiro salvezza contro la morte.'
            : 'Agisce il Narratore.'
        : Core.game.cur === active.pgIdx
          ? combat.acted
            ? "Puoi ancora muoverti o usare l'azione bonus, poi Fine turno."
            : 'Movimento, azione e azione bonus. Le domande con «?» non consumano il turno.'
          : `Fuori turno: stai guardando ${escapeHtml(Core.pgName(Core.game.cur))}. Tocca a ${escapeHtml(active.name)}.`;
    if (Engine.reactMode) main = busy ? '' : '<button type="button" class="pri" data-rx>Annulla reazione</button>';
    else if (!auto && active.isPg && Core.game.cur === active.pgIdx && !busy)
      main = `<button type="button" class="pri${combat.acted ? ' lit' : ''}" data-endturn${idle ? '' : ' disabled'}>Fine turno</button>`;
    else if (auto && idle)
      main = `<button type="button" class="pri" data-kick aria-label="Fai agire ${escapeHtml(active.name)}" title="Fai agire ${escapeHtml(active.name)}">Fai agire</button>`;
  }
  const tools = [
    live && !busy && !Engine.reactMode
      ? '<button type="button" data-rx title="Reazione o azione fuori turno (Scudo, attacco di opportunità…)">Reazione</button>'
      : '',
    live && !busy ? '<button type="button" data-cbnext>Prossimo turno</button>' : '',
    live ? '' : UI.initiativeMasterButtons(view),
    '<button type="button" data-cbend>Chiudi scontro</button>'
  ].join('');
  const extra = open
    ? `<div class="cbx" id="cbx"><small>${sub}</small><ol class="cbo" aria-label="Ordine d’iniziativa">${combatOrderHtml(view)}</ol><div class="row">${tools}</div></div>`
    : '';
  banner.className = 'cbar' + (open ? ' open' : '') + (Engine.reactMode ? ' rx' : '') + (banner.classList.contains('flip') ? ' flip' : '');
  if (!banner.onanimationend) banner.onanimationend = () => banner.classList.remove('flip');
  /* i comandi d'iniziativa passano da UI.keepDice: il dado fisico in digitazione non si perde */
  UI.keepDice(banner, () => (banner.innerHTML = `<div class="cbr"><span class="cbi" aria-hidden="true">⚔️</span><span class="cbt" title="${escapeHtml(sub.replace(/<[^>]+>/g, ''))}">${title}</span><button type="button" class="cbm" data-vsmap aria-label="Apri la mappa tattica" title="Mappa tattica e iniziativa"><span aria-hidden="true">🗺️</span><span class="cbl">Mappa</span></button>${main}<button type="button" class="cbv" data-cbx aria-expanded="${open}" aria-label="${open ? 'Nascondi' : 'Mostra'} ordine d’iniziativa, Reazione e Chiudi scontro" title="Ordine d’iniziativa e comandi dello scontro"><span aria-hidden="true">▾</span></button></div>${extra}`));
  const turnKey = live ? combat.round + ':' + combat.turnIdx : 'ini';
  if (banner.dataset.k && banner.dataset.k !== turnKey) {
    banner.classList.remove('flip');
    void banner.offsetWidth;
    banner.classList.add('flip');
  }
  banner.dataset.k = turnKey;
}
/* le "3 opzioni" sono note a margine che il Narratore non rivede: una risposta come "2" o "audace" viene sostituita dal testo dell'opzione scelta */
function parseOptions(text) {
  const out = [];
  for (const line of String(text || '')
    .split(/\n+/)
    .map(option => option.trim())
    .filter(Boolean)) {
    const match = /^(?:\d+\s*[.)]|[-*•])\s+(.*)$/.exec(line);
    if (match) out.push(match[1]);
    else if (/^\*\*[^*]{2,40}\*\*/.test(line)) out.push(line);
    else if (out.length) out[out.length - 1] += ' ' + line;
  }
  return out
    .map(option => {
      const match = /^\*\*([^*]{2,40}?)\*\*\s*[:.\-–]?\s*/.exec(option);
      return {
        lab: match ? normText(match[1]) : '',
        t: (match ? option.slice(match[0].length) : option).replace(/\*+/g, '').trim()
      };
    })
    .filter(option => option.t.length > 3);
}
function pickOption(text) {
  if (text.length > 40) return null;
  let i = Core.game.log.length - 1;
  while (i >= 0 && Core.game.log[i].r === 'sys') i--;
  const entry = Core.game.log[i];
  if (!entry || entry.r !== 'dm' || !entry.aside) return null;
  const options = parseOptions(entry.t);
  if (options.length < 2) return null;
  const answer = normText(text)
    .replace(/^(?:opzione|scelgo|scelta|la|il|numero|faccio)\s+/, '')
    .trim();
  if (!answer) return null;
  const choice =
    { uno: 1, prima: 1, primo: 1, due: 2, seconda: 2, secondo: 2, tre: 3, terza: 3, terzo: 3 }[answer] ||
    (/^\d$/.test(answer) ? +answer : 0);
  if (choice) return options[choice - 1] ? options[choice - 1].t : null;
  const firstWord = answer.split(' ')[0];
  if (firstWord.length < 3) return null;
  const option =
    options.find(option2 => option2.lab && option2.lab.split(' ').includes(firstWord)) ||
    (firstWord.length >= 5 ? options.find(option2 => normText(option2.t).startsWith(answer)) : null);
  return option ? option.t : null;
}
function nextFreePlayer(from, done) {
  const character = Core.game.pl.length;
  for (let step = 1; step <= character; step++) {
    const i = (from + step) % character;
    if (!done.has(i)) return i;
  }
  return -1;
}
const clearInput = () => {
  $('#in').value = '';
  $('#in').style.height = '';
};
/* request = { text, pg }: azione arrivata dal dispositivo di un Giocatore (js/net/sync.js). Non tocca la casella
   del Master e, se non si può eseguire, restituisce il motivo invece di mostrarlo qui. */
function sendAction(request) {
  const fail = message => (request ? message : void UI.showError(message));
  let text = (request ? request.text : $('#in').value).trim();
  if (!text || !Core.game.started) return;
  if (Core.game.remote) {
    clearInput();
    Events.emit('intent', { type: 'chat', text });
    return;
  }
  if (busy || Engine.rolling) return request ? 'Il tavolo è occupato: riprova tra poco.' : undefined;
  if (Core.game.pend.length) return fail('Prima completa i tiri richiesti, oppure annullali.');
  if (Engine.initiativeOpen()) return fail('Prima si tira l’iniziativa.');
  const who_ = request ? request.pg : Core.game.cur,
    multi = Core.game.pl.length > 1,
    live = Engine.combatLive(),
    combat = Core.game.combat;
  let isReaction = false;
  if (live) {
    const active = Engine.currentCombatant();
    if (!request && Engine.reactMode) isReaction = true;
    else if (Engine.isAutoTurn(active)) return fail(`Ora agisce ${active.name}: attendi, oppure usa "Reazione / Fuori turno".`);
    else if (who_ !== active.pgIdx)
      return fail(`Non è il tuo turno: tocca a ${active.name}.${request ? '' : ' Per una reazione usa "Reazione / Fuori turno".'}`);
  }
  Core.game.cur = who_;
  if (live && !isReaction && Engine.END_TURN_RE.test(text)) {
    if (!request) $('#in').value = '';
    Engine.endPlayerTurn();
    return;
  }
  {
    const option = !isReaction && pickOption(text);
    if (option) text = option;
  }
  const isQuestion =
    live && !isReaction && /\?[\s"'»”)]*$/.test(text); /* in combattimento una domanda non consuma il turno */
  const grp = multi && Core.game.mode === 'group' && !live;
  Core.game.act = Core.game.cur;
  Core.game.chain = 0;
  if (!request) {
    UI.showError('');
    clearInput();
  }
  combat.auto = 0;
  addEntry({
    r: 'pg',
    t: isReaction ? '(Reazione fuori turno) ' + text : text,
    n: multi ? Core.pgName(Core.game.cur) : '',
    ...(grp ? { q: true, pi: Core.game.cur } : {}),
    ...(isQuestion ? { qs: true } : {})
  });
  if (live) {
    if (isReaction) Engine.syncCombatUi();
    else if (!isQuestion) combat.acted = true;
    Core.save();
    if (isQuestion) {
      const who = Core.pgName(Core.game.cur);
      reply(
        `${who} ha fatto una DOMANDA, non un'azione: rispondi in breve con ciò che ${who} vede o sa (posizioni, distanze, aspetto e condizioni visibili dei nemici), senza far accadere nulla, senza tag e senza far agire nessuno. Il turno di ${who} continua.`,
        true,
        true
      );
    } else reply();
    return;
  }
  if (grp) {
    const nextIdx = nextFreePlayer(Core.game.cur, new Set(queuedActions().map(active => active.pi)));
    if (nextIdx < 0) {
      flushGroupTurn();
      return;
    }
    Core.game.cur = nextIdx;
    renderTurnChips();
    UI.renderQuickSheet();
    renderFreeRollOptions();
    renderRequests();
    Core.save();
    return;
  }
  if (multi) {
    Core.game.cur = (Core.game.cur + 1) % Core.game.pl.length;
    renderTurnChips();
    UI.renderQuickSheet();
    renderFreeRollOptions();
  }
  Core.save();
  reply();
}
function flushGroupTurn() {
  if (busy || Engine.rolling || !Core.game.started || !queuedActions().length) return;
  if (Engine.awaitingRolls()) {
    UI.showError(Core.game.pend.length ? 'Prima completa i tiri richiesti, oppure annullali.' : 'Prima si tira l’iniziativa.');
    return;
  }
  Core.game.chain = 0;
  const combat = Core.game.combat,
    active = combat.active && combat.order[combat.turnIdx];
  Core.game.cur = active && active.isPg && Core.game.pl[active.pgIdx] ? active.pgIdx : 0;
  renderTurnChips();
  renderFreeRollOptions();
  Core.save();
  reply();
}
function undoQueued() {
  if (busy || Engine.rolling) return;
  const queue = queuedActions();
  if (!queue.length) return;
  const lastQueued = queue[queue.length - 1],
    i = Core.game.log.lastIndexOf(lastQueued);
  if (i < 0) return;
  Core.game.log.splice(i, 1);
  Core.game.cur = clampInt(lastQueued.pi, Core.game.cur, 0, Core.game.pl.length - 1);
  $('#in').value = lastQueued.t;
  renderTurnChips();
  drawLog();
  UI.renderQuickSheet();
  renderFreeRollOptions();
  Core.save();
}
function regenerate() {
  if (!Core.game.started || busy || Engine.rolling) return;
  /* con un Master umano la narrazione è sua: niente da rigenerare (il Gobbo si richiama dal pannello Master) */
  if (UI.regiaMode() !== 'ai_full') return;
  const log = Core.game.log;
  let lastIdx = -1;
  {
    const combat = Core.game.combat;
    if (Engine.combatLive() && combat.kl >= 0 && log.length === combat.kl && Engine.isAutoTurn(Engine.currentCombatant())) {
      reply(Engine.autoDirective(Engine.currentCombatant()), true);
      return;
    }
  }
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].r === 'pg') break;
    if (log[i].r === 'dm' && !log[i].aside) {
      lastIdx = i;
      break;
    }
  }
  if (
    lastIdx < 0 ||
    (Core.game.snap && Core.game.snap.li === lastIdx && Core.game.snap.end != null && log.length > Core.game.snap.end && !Core.game.pend.length)
  ) {
    reply();
    return;
  }
  if (Core.game.snap && Core.game.snap.li === lastIdx) {
    Core.restoreVolatile(Core.game.snap.v);
    if (Core.game.snap.cb) Core.game.combat = Core.cleanCombat(Core.game.snap.cb, Core.game.pl.length);
    if ('mp' in Core.game.snap) Core.game.map = Engine.cleanMap(Core.game.snap.mp);
    Core.game.chain = Core.game.snap.ch;
    const mem = Core.game.snap.mem;
    if (mem) {
      Core.game.world = Core.cleanWorld(mem.w);
      Core.game.notes = mem.notes;
      Core.game.wsync = Math.min(mem.wsync, lastIdx);
      Core.game.sum = Math.min(mem.sum, lastIdx);
      if (mem.ltm) Core.game.ltm = AI.cleanMemory(mem.ltm);
      if (mem.sm) Core.game.storyMemory = Core.cleanStoryMemory(mem.sm);
      if (mem.sp) Core.game.secretPlot = Core.cleanSecretPlot(mem.sp);
      if (mem.ck) Core.game.clocks = Core.cleanClocks(mem.ck);
      if (mem.sc && AI.scriptActive()) Object.assign(Core.game.scriptCampaign, Core.cleanScriptProgress(mem.sc, Core.game.scriptCampaign.module.scenes));
    }
  }
  const text = Core.game.snap && Core.game.snap.li === lastIdx ? Core.game.snap.ax : '';
  log.length = lastIdx;
  Core.game.pend = [];
  Core.game.snap = null;
  Core.game.lastDmg = [];
  if (Core.game.sum > log.length) Core.game.sum = log.length;
  if (Core.game.wsync > log.length) Core.game.wsync = log.length;
  UI.renderNotebookSafe();
  drawLog();
  renderRequests();
  UI.renderQuickSheet();
  UI.renderMap();
  Core.save();
  reply(text || undefined, !!text);
}

/* ================= scheda rapida e tiri liberi ================= */
function updateCombatBadge() {
  const cbbEl = $('#cbb'),
    combat = Core.game.combat;
  if (!cbbEl) return;
  const started = Core.game.started && combat.active && (combat.order.length || combat.initiativePending);
  cbbEl.hidden = !started;
  if (started) cbbEl.textContent = combat.initiativePending ? '⚔ Iniziativa' : `⚔ R${combat.round} · ${combat.order[combat.turnIdx].name}`;
}
function renderTurnChips() {
  const whoEl = $('#who');
  whoEl.hidden = Core.game.pl.length < 2;
  whoEl.innerHTML =
    Core.game.pl.length < 2
      ? ''
      : '<small style="align-self:center">Turno</small>' +
        Core.game.pl
          .map((_, i) => {
            const combatant = Engine.combatLive() && !Engine.reactMode ? Engine.currentCombatant() : null,
              off = combatant && !(combatant.isPg && combatant.pgIdx === i);
            return `<button class="chip${off ? ' off' : ''}" data-i="${i}" aria-pressed="${i === Core.game.cur}"${off ? ' title="Fuori turno"' : ''}>${escapeHtml(Core.pgName(i))}</button>`;
          })
          .join('') +
        '<span class="seg" role="group" aria-label="Modalità di risposta"><button data-gm="now" aria-pressed="false">Risposta immediata</button><button data-gm="group" aria-pressed="false">Turno di gruppo</button></span>';
  updateGroupUi();
  renderTopBar();
}
/* intestazione a una riga (Fase 5): nome del PG attivo e badge live di PF e CA, che aprono la scheda */
function renderTopBar() {
  const game = Core.game,
    title = $('#ttl'),
    pg = game.started ? Core.currentPg() : null;
  if (!title) return;
  title.textContent = pg ? Core.pgName(game.cur) : 'Campagna';
  title.title = game.pl.map((_, i) => Core.pgName(i)).join(', ');
  const hp = $('#hpf'),
    ac = $('#hca'),
    box = $('#hbpf'),
    button = $('#sbt');
  if (!hp || !ac || !box || !button) return;
  if (!pg || !pg.car || !(game.remote ? game.you === game.cur : true)) {
    hp.textContent = ac.textContent = '–';
    box.className = 'hbpf';
    button.setAttribute('aria-label', "Apri la scheda dell'eroe");
    return;
  }
  const armor = Engine.armorClass(pg),
    name = Core.pgName(game.cur);
  hp.textContent = `${pg.pf}/${pg.pfmax}${pg.pft ? ' +' + pg.pft : ''}`;
  ac.textContent = String(armor);
  box.className = 'hbpf' + (pg.pf === 0 ? ' dn' : pg.pfmax > 0 && pg.pf <= pg.pfmax / 4 ? ' low' : '');
  const label = `Scheda di ${name}: PF ${pg.pf} su ${pg.pfmax}, CA ${armor}`;
  button.setAttribute('aria-label', label);
  button.title = label;
}
function renderFreeRollOptions() {
  const character = Core.currentPg();
  if (!character) return;
  $('#frk').innerHTML =
    `<optgroup label="Abilità">${SKILLS.map(skill => `<option value="sk:${skill[0]}">${skill[1]} (${signed(skillTotal(character, skill[0]))})</option>`).join('')}</optgroup><optgroup label="Caratteristiche">${ABILITIES.map(ability => `<option value="ab:${ability}">Prova di ${ABILITY_NAMES[ability]} (${signed(abilityCheckTotal(character, ability))})</option>`).join('')}</optgroup><optgroup label="Tiri salvezza">${ABILITIES.map(ability => `<option value="ts:${ability}">TS ${ABILITY_NAMES[ability]} (${signed(saveTotal(character, ability))})</option>`).join('')}</optgroup><optgroup label="Combattimento"><option value="ini">Iniziativa (${signed(initiativeTotal(character))})</option>${Engine.weaponList(
      character
    )
      .map(
        (attack, i) =>
          `<option value="at:${i}">Attacco: ${escapeHtml(attack.nome)} (${signed(Engine.attackInfo(character, attack).bon)})</option><option value="dm:${i}">Danni: ${escapeHtml(attack.nome)} (${escapeHtml(Engine.attackInfo(character, attack).dmg)})</option>`
      )
      .join('')}</optgroup>`;
}
/* request = { pg, ref, adv }: tiro libero chiesto dal dispositivo di un Giocatore */
async function freeRoll(request) {
  if (!Core.game.started) return;
  const ref = request ? request.ref : $('#frk').value,
    adv = request ? request.adv : +$('#fradv').value;
  if (Core.game.remote) return Events.emit('intent', { type: 'dice', kind: 'free', ref, adv });
  if (busy || Engine.rolling) return;
  const pg = request ? request.pg : Core.game.cur,
    character = Core.game.pl[pg],
    who = Core.pgName(pg),
    [kind, value] = String(ref).split(':');
  const known = {
    sk: () => Object.hasOwn(SKILL_BY_ID, value),
    ab: () => ABILITIES.includes(value),
    ts: () => ABILITIES.includes(value),
    ini: () => true,
    at: () => !!Engine.weaponList(character)[+value],
    dm: () => !!Engine.weaponList(character)[+value]
  };
  if (!character || !Object.hasOwn(known, kind) || !known[kind]()) return;
  let txt = '';
  if (kind === 'dm') {
    const attack = Engine.weaponList(character)[+value],
      formula = Engine.parseFormula(Engine.attackInfo(character, attack).dmg);
    if (!formula) {
      UI.showError('Formula dei danni non valida nella scheda.');
      return;
    }
    const rolled = Engine.rollFormula(formula);
    await Engine.showDice(
      rolled.r.map(die => ({ s: die.s, v: Math.abs(die.v) })),
      `${who} · danni con ${attack.nome}`,
      String(rolled.t)
    );
    txt = `${who} · Danni con ${attack.nome} (tiro libero): ${Engine.rollText(formula, rolled)}${attack.tipoD ? ' ' + attack.tipoD : ''}`;
  } else {
    let mod, lab;
    if (kind === 'sk') {
      mod = skillTotal(character, value);
      lab = 'Prova di ' + SKILL_BY_ID[value][1];
    } else if (kind === 'ab') {
      mod = abilityCheckTotal(character, value);
      lab = 'Prova di ' + ABILITY_NAMES[value];
    } else if (kind === 'ts') {
      mod = saveTotal(character, value);
      lab = 'Tiro salvezza su ' + ABILITY_NAMES[value];
    } else if (kind === 'ini') {
      mod = initiativeTotal(character);
      lab = 'Iniziativa';
    } else {
      const attack = Engine.weaponList(character)[+value];
      mod = Engine.attackInfo(character, attack).bon;
      lab = 'Attacco con ' + attack.nome;
    }
    const rolled = Engine.rollD20(adv, Engine.isLucky(character)),
      total = rolled.v + mod,
      ability = kind === 'sk' ? SKILL_BY_ID[value][2] : kind === 'ab' || kind === 'ts' ? value : kind === 'ini' ? 'DES' : Engine.attackInfo(character, Engine.weaponList(character)[+value]).ab;
    await Engine.showDice(Engine.d20Faces(rolled), `${who} · ${lab}`, String(total), false, Engine.d20Info(character, rolled, ability, mod, kind === 'ini' ? 'Bonus' : 'Competenza', { pg }));
    if (kind === 'ini') {
      if (Engine.initiativeWaiting().includes(pg)) return void Engine.finishInitiative([Engine.recordInitiative(pg, rolled.v, rolled.txt)]);
      Engine.addToInitiative(who, total, mod, pg);
    }
    txt = `${who} · ${lab} (tiro libero): ${rolled.txt} ${signedSpaced(mod)} = ${total}`;
  }
  logSystem(txt);
  Core.save();
}

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  npcSpeaker,
  npcCardHtml,
  logSystem,
  cardConditions,
  cardAdvantage,
  cardLabel,
  cardDetail,
  renderRequests,
  rollCard,
  miniMarkdown,
  formatNarrator,
  TYPING_BUBBLE,
  TYPING_DOTS,
  streamSafe,
  liveBubble,
  abortGeneration,
  entryHtml,
  addEntry,
  drawLog,
  placeMessageControls,
  setBusy,
  reply,
  queuedActions,
  updateGroupUi,
  inputPlaceholder,
  renderCombatBanner,
  parseOptions,
  pickOption,
  nextFreePlayer,
  sendAction,
  flushGroupTurn,
  undoQueued,
  regenerate,
  combatOrderHtml,
  updateCombatBadge,
  renderTurnChips,
  renderTopBar,
  renderFreeRollOptions,
  freeRoll
});
Object.defineProperty(UI, 'genController', {
  get: () => genController,
  set: value => {
    genController = value;
  },
  enumerable: true,
  configurable: true
});
Object.defineProperty(UI, 'busy', {
  get: () => busy,
  set: value => {
    busy = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
