/* =====================================================================================
   CRONACHE — js/ui/render-inventory.js
   Inventario e riposi nella scheda
   Componente "Inventario" (monete MO/MA/MR, ME/MP, peso e ingombro, oggetti con
   Equipaggia/Rimuovi, Usa, quantità, aggiunta dal catalogo) mostrato nella scheda rapida
   (scope "mini", personaggio attivo della partita) e nella scheda Equipaggiamento dell'editor
   (scope "ed"), e tasti rapidi "Riposo breve" (spesa dei Dadi Vita) e "Riposo lungo".
   Regole e dati in js/engine/inventory.js. Nessun import/export: pubblica in window.Cronache.UI.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Data, Engine, UI } = C;
const { CLASSES, ITEM_CATALOG, ITEM_ICONS, ITEM_TYPES } = Data;
const { $, clampInt, clampNum, escapeHtml, signed, signedSpaced } = Core;

/* catalogo per il completamento automatico del nome dell'oggetto */
{
  const list = $('#invcat');
  if (list) list.innerHTML = ITEM_CATALOG.map(item => `<option value="${escapeHtml(item.nome)}"></option>`).join('');
}

/* ================= componente inventario ================= */
const scopeCharacter = scope =>
  scope === 'ed' ? (UI.editor ? UI.editor.o : null) : Core.game.started ? Core.currentPg() : null;
const scopePgIdx = scope => {
  const character = scopeCharacter(scope);
  return character && Core.game.started ? Core.game.pl.indexOf(character) : -1;
};
const COIN_NAMES = { mo: "d'oro", ma: "d'argento", mr: 'di rame', me: 'di electrum', mp: 'di platino' };
const coinInput = (character, key) =>
  `<label class="coin c-${key}"><small>${key.toUpperCase()}</small><input type="number" min="0" max="9999999" inputmode="numeric" data-coin="${key}" value="${character[key]}" aria-label="Monete ${COIN_NAMES[key]}"></label>`;
function inventoryHtml(character, scope) {
  Engine.seedInventory(character);
  const enc = Engine.encumbrance(character),
    pct = clampNum((enc.weight / Math.max(1, enc.capacity)) * 100, 0, 0, 100);
  const coins =
    scope === 'mini'
      ? `<div class="coins" role="group" aria-label="Monete">${['mo', 'ma', 'mr'].map(key => coinInput(character, key)).join('')}</div>
 <details class="coinx"><summary>Electrum e platino</summary><div class="coins">${['me', 'mp'].map(key => coinInput(character, key)).join('')}</div></details>
 <div class="row coinq"><input data-coinq maxlength="60" placeholder="Es. +15 mo, -3 ma" aria-label="Guadagna o spendi monete"><button type="button" data-coinapply>Applica</button></div>`
      : '<small>Le monete si modificano qui sotto, nella sezione Monete.</small>';
  const rows =
    (character.inv || [])
      .map(item => {
        const actions = [];
        if (item.tipo === 'consumabile')
          actions.push(`<button type="button" data-invuse="${item.id}" title="Usa ${escapeHtml(item.nome)}">Usa</button>`);
        else
          actions.push(
            `<button type="button" class="ive" data-inveq="${item.id}" aria-pressed="${item.eq}">${item.eq ? 'Rimuovi' : 'Equipaggia'}</button>`
          );
        actions.push(
          `<button type="button" class="cd" data-invdec="${item.id}" aria-label="Togli un pezzo di ${escapeHtml(item.nome)}">−</button><button type="button" class="cd" data-invinc="${item.id}" aria-label="Aggiungi un pezzo di ${escapeHtml(item.nome)}">+</button><button type="button" class="cd" data-invdel="${item.id}" aria-label="Elimina ${escapeHtml(item.nome)}">×</button>`
        );
        const detail = [
          ITEM_TYPES[item.tipo],
          item.peso ? Engine.kg(item.peso * item.qty) : '',
          item.magia ? 'magico ' + signed(item.magia) : '',
          /^(cura|danni) /.test(item.eff) ? item.eff : ''
        ]
          .filter(Boolean)
          .join(' · ');
        return `<div class="ivr${item.eq ? ' ivon' : ''}"><span class="ivi" aria-hidden="true">${ITEM_ICONS[item.tipo]}</span><span class="ivn"><b>${escapeHtml(item.nome)}${item.qty > 1 ? ` <i>×${item.qty}</i>` : ''}</b><small>${escapeHtml(detail)}${item.eq ? ' · <em>equipaggiato</em>' : ''}</small></span><span class="iva">${actions.join('')}</span></div>`;
      })
      .join('') || '<small>Inventario vuoto: aggiungi armi, armature, pozioni e oggetti.</small>';
  return `<div class="inv" data-invscope="${scope}">
 <h3>Inventario</h3>
 ${coins}
 <div class="enc lv${enc.level}"><div class="encb" role="meter" aria-label="Peso trasportato" aria-valuemin="0" aria-valuemax="${enc.capacity}" aria-valuenow="${enc.weight}"><i style="width:${pct}%"></i><b style="left:${(enc.light / enc.capacity) * 100}%"></b><b style="left:${(enc.heavy / enc.capacity) * 100}%"></b></div><small>Peso ${Engine.kg(enc.weight)} su ${Engine.kg(enc.capacity)} · ${escapeHtml(enc.label)}${enc.armorNote ? ' · ' + escapeHtml(enc.armorNote) : ''}</small></div>
 <div class="ivl">${rows}</div>
 <div class="row ivadd"><input list="invcat" data-invname maxlength="80" placeholder="Oggetto dal catalogo o nome libero" aria-label="Nome dell'oggetto da aggiungere"><select data-invtype aria-label="Tipo di oggetto"><option value="">Tipo automatico</option>${Object.entries(ITEM_TYPES)
   .map(([key, label]) => `<option value="${key}">${label}</option>`)
   .join('')}</select><input type="number" data-invqty min="1" max="999" value="1" inputmode="numeric" aria-label="Quantità"><button type="button" data-invadd>+ Aggiungi</button></div>
 <small>Equipaggia armature, scudi e armi per aggiornare da soli CA, bonus di attacco e danni. Per un oggetto magico scrivi il bonus nel nome (es. «Spada lunga +1»).</small>
</div>`;
}
function renderEditorInventory() {
  const box = $('#inved');
  if (box && UI.editor) box.innerHTML = inventoryHtml(UI.editor.o, 'ed');
}
/* dopo una modifica: si salva e si ridisegna la scheda giusta */
function inventoryChanged(scope) {
  if (scope === 'ed') {
    renderEditorInventory();
    UI.renderAttacks();
    UI.fillEditor();
    UI.editorSave();
  } else {
    Core.save();
    UI.renderQuickSheet();
  }
}
const logOrToast = (scope, text) => {
  if (!text) return;
  if (scope === 'mini' && Core.game.started) UI.logSystem(text);
  else UI.toast(text);
};

/* ================= riposi ================= */
let restState = null; /* riposo breve in corso: { key, healed, spent } */
const restKey = () => Core.game.id + ':' + Core.game.cur;
function restHtml(character) {
  const open = !!restState && restState.key === restKey(),
    left = Engine.hitDiceLeft(character),
    die = CLASSES[character.classe]?.d;
  return `<div class="rest" role="group" aria-label="Riposi"><button type="button" data-rest="short" aria-expanded="${open}">☾ Riposo breve</button><button type="button" data-rest="long">✦ Riposo lungo</button></div>${
    open
      ? `<div class="restp" role="region" aria-label="Riposo breve in corso"><small>Riposo breve (almeno 1 ora): spendi i Dadi Vita uno alla volta. Disponibili ${left}/${character.livello}${die ? ` · d${die} ${signedSpaced(Engine.abilityMod(character.car.COS))} COS` : ''}.${restState.spent ? ` Spesi ${restState.spent}, recuperati ${restState.healed} PF.` : ''}</small><div class="row"><button type="button" class="pri" data-rest="hd" ${left && character.pf < character.pfmax ? '' : 'disabled'}>Spendi un dado vita</button><button type="button" data-rest="end">Termina il riposo</button></div></div>`
      : ''
  }`;
}
async function restAction(kind) {
  if (!Core.game.started || UI.busy || Engine.rolling) return;
  const i = Core.game.cur,
    character = Core.currentPg();
  if (!character) return;
  if ((kind === 'short' || kind === 'long') && (Engine.combatLive() || Engine.initiativeOpen() || (Core.game.remote && Core.game.tracker.active))) {
    UI.toast('Non si può riposare durante uno scontro.', 'err');
    return;
  }
  if (kind === 'short') {
    if (restState && restState.key === restKey()) {
      restState = null;
    } else {
      restState = { key: restKey(), healed: 0, spent: 0 };
      Engine.shortRestStart(character);
      UI.logSystem(
        `${Core.pgName(i)} inizia un riposo breve.${CLASSES[character.classe]?.t === 'pact' ? ' Gli slot del Patto tornano disponibili.' : ''}`
      );
    }
  } else if (kind === 'hd') {
    const result = Engine.spendHitDie(character);
    if (!result.ok) {
      UI.toast(result.msg, 'err');
      return;
    }
    await Engine.showDice([{ s: result.die, v: result.value }], 'Dado vita', `+${result.healed} PF`);
    if (restState) {
      restState.spent++;
      restState.healed += result.healed;
    }
    UI.logSystem(`${Core.pgName(i)} ${result.msg}`);
  } else if (kind === 'end') {
    if (restState) UI.logSystem(`${Core.pgName(i)} termina il riposo breve${restState.spent ? `: ${restState.spent} dadi vita spesi, ${restState.healed} PF recuperati` : ''}.`);
    restState = null;
  } else if (kind === 'long') {
    restState = null;
    const before = { pf: character.pf, dv: Engine.hitDiceLeft(character) };
    Engine.longRest(character);
    UI.logSystem(
      `${Core.pgName(i)} completa un riposo lungo: PF ${before.pf} → ${character.pf}/${character.pfmax}, dadi vita ${before.dv} → ${Engine.hitDiceLeft(character)}/${character.livello}, tutti gli slot incantesimo ripristinati${character.esaur ? `, esaurimento ${character.esaur}` : ''}.`
    );
    UI.toast('Riposo lungo completato.');
  }
  Core.save();
  UI.renderQuickSheet();
}

/* ================= eventi ================= */
document.addEventListener('click', async event => {
  const elem =
    event.target.closest &&
    event.target.closest('[data-inveq],[data-invuse],[data-invdec],[data-invinc],[data-invdel],[data-invadd],[data-coinapply],[data-rest]');
  if (!elem) return;
  if (elem.dataset.rest) {
    restAction(elem.dataset.rest);
    return;
  }
  const box = elem.closest('[data-invscope]');
  if (!box) return;
  const scope = box.dataset.invscope,
    character = scopeCharacter(scope);
  if (!character) return;
  const id = elem.dataset.inveq || elem.dataset.invuse || elem.dataset.invdec || elem.dataset.invinc || elem.dataset.invdel;
  if (elem.dataset.inveq) {
    const item = character.inv.find(entry => entry.id === id);
    const message = Engine.equipItem(character, id);
    if (message) UI.toast(message, 'err');
    else if (item && scope === 'mini')
      UI.logSystem(
        `${Core.pgName(scopePgIdx(scope))} ${item.eq ? 'equipaggia' : 'ripone'} ${item.nome}: CA ${Engine.armorClass(character)}${item.tipo === 'arma' && item.eq ? `, attacco ${signed(Engine.attackInfo(character, character.att.find(attack => attack.inv === item.id) || Data.UNARMED).bon)}` : ''}.`
      );
  } else if (elem.dataset.invuse) {
    if (UI.busy || Engine.rolling) return;
    logOrToast(scope, await Engine.useItem(character, id, scopePgIdx(scope)));
  } else if (elem.dataset.invdec) Engine.removeItem(character, id, 1);
  else if (elem.dataset.invinc) {
    const item = character.inv.find(entry => entry.id === id);
    if (item) item.qty = Math.min(9999, item.qty + 1);
  } else if (elem.dataset.invdel) Engine.removeItem(character, id);
  else if (elem.dataset.invadd !== undefined) {
    const nameEl = box.querySelector('[data-invname]'),
      name = nameEl.value.trim();
    if (!name) {
      nameEl.focus();
      return;
    }
    const qty = clampInt(box.querySelector('[data-invqty]').value, 1, 1, 999),
      item = Engine.addItem(character, Engine.makeItem(name, box.querySelector('[data-invtype]').value, qty));
    if (!item) {
      UI.toast('Inventario pieno (120 oggetti).', 'err');
      return;
    }
  } else if (elem.dataset.coinapply !== undefined) {
    const input = box.querySelector('[data-coinq]'),
      delta = Engine.parseCoinDelta(input.value);
    if (!delta) {
      UI.toast('Scrivi ad esempio «+15 mo» oppure «-3 ma, -5 mr».', 'err');
      return;
    }
    const result = Engine.applyCoins(character, delta);
    if (!result.ok) {
      UI.toast('Monete insufficienti per questa spesa.', 'err');
      return;
    }
    logOrToast(scope, `${Core.pgName(scopePgIdx(scope))} aggiorna la borsa: ${Engine.coinsText(delta, true)}.`);
  }
  inventoryChanged(scope);
});
document.addEventListener('change', event => {
  const target = event.target;
  if (!target.dataset || !target.dataset.coin) return;
  const box = target.closest('[data-invscope]'),
    character = box && scopeCharacter(box.dataset.invscope);
  if (!character || target.value === '') return;
  character[target.dataset.coin] = clampInt(target.value, character[target.dataset.coin], 0, 9999999);
  inventoryChanged(box.dataset.invscope);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !event.target.dataset) return;
  const box = event.target.closest && event.target.closest('[data-invscope]');
  if (!box) return;
  if (event.target.dataset.invname !== undefined || event.target.dataset.invqty !== undefined) {
    event.preventDefault();
    box.querySelector('[data-invadd]').click();
  } else if (event.target.dataset.coinq !== undefined) {
    event.preventDefault();
    box.querySelector('[data-coinapply]').click();
  }
});
/* nell'editor, Forza e monete cambiano peso e capacità: si aggiorna la barra dell'ingombro */
document.addEventListener('input', event => {
  const path = event.target.dataset && event.target.dataset.e;
  /* dopo il gestore dell'editor (registrato più tardi in app.js), che applica il valore alla scheda */
  if (path && /^(mr|ma|me|mo|mp|car\.FOR|armatura|scudo)$/.test(path) && event.target.closest('#edb'))
    setTimeout(renderEditorInventory, 0);
});

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  inventoryHtml,
  renderEditorInventory,
  inventoryChanged,
  restHtml,
  restAction
});
Object.defineProperty(UI, 'restState', {
  get: () => restState,
  set: value => {
    restState = value;
  },
  enumerable: true,
  configurable: true
});
})(window.Cronache);
