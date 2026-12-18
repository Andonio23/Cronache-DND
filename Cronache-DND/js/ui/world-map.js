/* =====================================================================================
   GRIMORIO — js/ui/world-map.js
   Mappa del Mondo (Fase 10): nella scheda Mappa un interruttore «🗺 Mappa del Mondo | ♟ Scacchiera Tattica»
   ([data-wmv], stato su #mpan[data-wmv]). La Mappa del Mondo è una pergamena SVG disegnata dal codice (nessuna
   immagine) con sentieri, rosa dei venti, rilievi e boschi, e segnaposto cliccabili:
   - sul Master con un copione o un libro (§12–13): le scene in ordine lungo il sentiero, «Sei qui» sulla scena
     corrente, «Esplorato» per le concluse, «Scoperto» per la prossima, «Sconosciuto» (???) per le altre; il titolo
     vero delle scene future resta solo nell'anteprima del Master (.solo-master);
   - ovunque: i luoghi pubblici del Codex (narrazione pubblica e game.world.place), «Sei qui» sul luogo attuale,
     «Esplorato» per quelli già visitati in questa sessione, «Scoperto» per quelli solo nominati.
   Un tocco su un segnaposto apre l'anteprima; il Master ha «📜 Vai alla scena» (AI.gotoScene) e «🧭 Viaggia»
   (UI.sendAction). Uno scontro riporta sempre alla Scacchiera Tattica. I dispositivi remoti vedono solo i luoghi
   pubblici: il copione non arriva mai fin lì (js/net/sync.js).
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Events, UI } = C;
const { $, $$, escapeHtml, normText } = Core;

const pan = $('#mpan'),
  box = $('#wmap');
let view = 'tattica',
  selected = '',
  lastCombat = false;
const visited = new WeakMap(); /* partita → Set dei luoghi in cui si è stati (solo in memoria) */

function setView(next, opts = {}) {
  view = next === 'mondo' ? 'mondo' : 'tattica';
  if (pan) pan.dataset.wmv = view;
  $$('button[data-wmv]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.wmv === view)));
  if (view === 'mondo') render();
  if (!opts.silent) Events.emit('worldMapView', { view });
}

/* ================= dati ================= */
const W = 360,
  H = 300;
function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
function scriptPins(game) {
  const sc = !game.remote && game.scriptCampaign;
  if (!sc || !sc.module || !Array.isArray(sc.module.scenes) || !sc.module.scenes.length) return [];
  const scenes = sc.module.scenes.slice(0, 12),
    cur = sc.currentSceneIndex,
    done = new Set(sc.completedScenes || []),
    n = scenes.length,
    perRow = n <= 4 ? n : Math.ceil(n / 2);
  return scenes.map((scene, i) => {
    const row = Math.floor(i / perRow),
      col = row % 2 ? perRow - 1 - (i % perRow) : i % perRow,
      x = 46 + (col * (W - 92)) / Math.max(1, perRow - 1),
      y = (n <= 4 ? 150 : 96 + row * 112) + ((hash(scene.id) % 30) - 15);
    const status = i === cur && !sc.ended ? 'qui' : done.has(scene.id) || i < cur || sc.ended ? 'esplorato' : i === cur + 1 ? 'scoperto' : 'sconosciuto';
    return {
      key: 'sc:' + i,
      kind: 'scena',
      index: i,
      x,
      y,
      status,
      name: status === 'sconosciuto' ? '???' : scene.title,
      secret: scene.title,
      text: status === 'esplorato' || status === 'qui' ? String(scene.readAloud || scene.text || '').slice(0, 200) : '',
      encounter: !!scene.encounter
    };
  });
}
function placePins(game, avoid) {
  const places = UI.Codex ? UI.Codex.build().luoghi : [],
    seen = visited.get(game) || new Set(),
    pins = [];
  for (const place of places.slice(0, 10)) {
    const h = hash(place.n);
    let x = 40 + (h % (W - 80)),
      y = 40 + ((h >>> 9) % (H - 80));
    /* si allontana dai segnaposto già messi */
    for (let tries = 0; tries < 30; tries++) {
      const near = [...avoid, ...pins].find(pin => Math.hypot(pin.x - x, pin.y - y) < 62);
      if (!near) break;
      x = 40 + ((x - 40 + 71 + tries * 13) % (W - 80));
      y = 40 + ((y - 40 + 47 + tries * 29) % (H - 80));
    }
    pins.push({
      key: 'pl:' + normText(place.n),
      kind: 'luogo',
      x,
      y,
      status: place.here ? 'qui' : seen.has(normText(place.n)) ? 'esplorato' : 'scoperto',
      name: place.n,
      text: place.s || '',
      k: place.k || ''
    });
  }
  return pins;
}
function pins() {
  const game = Core.game;
  if (!game || !game.started) return [];
  const scenes = scriptPins(game);
  return [...scenes, ...placePins(game, scenes)];
}

/* ================= disegno ================= */
const STATUS = { qui: 'Sei qui', esplorato: 'Esplorato', scoperto: 'Scoperto', sconosciuto: 'Sconosciuto' };
const ICON = { qui: '📍', esplorato: '✓', scoperto: '◆', sconosciuto: '?' };
function decorations(seed) {
  const out = [];
  let h = seed;
  const rnd = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 1000) / 1000;
  };
  for (let i = 0; i < 9; i++) {
    const x = 20 + rnd() * (W - 40),
      y = 24 + rnd() * (H - 48);
    out.push(
      rnd() < 0.5
        ? `<path class="wmm" d="M${x - 14} ${y + 8} L${x - 4} ${y - 8} L${x + 2} ${y} L${x + 8} ${y - 12} L${x + 18} ${y + 8}Z"/>`
        : `<g class="wmt"><circle cx="${x}" cy="${y}" r="5"/><circle cx="${x + 8}" cy="${y + 3}" r="4"/><circle cx="${x - 7}" cy="${y + 4}" r="4"/></g>`
    );
  }
  return out.join('');
}
function pathThrough(list) {
  if (list.length < 2) return '';
  let d = `M${list[0].x} ${list[0].y}`;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1],
      b = list[i],
      mx = (a.x + b.x) / 2;
    d += ` C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`;
  }
  return d;
}
function render() {
  if (!box) return;
  const game = Core.game;
  if (!game || !game.started) {
    box.innerHTML = '';
    return;
  }
  const list = pins(),
    scenes = list.filter(pin => pin.kind === 'scena'),
    here = list.find(pin => pin.status === 'qui'),
    master = !game.remote,
    title = (!game.remote && game.scriptCampaign && game.scriptCampaign.module && game.scriptCampaign.module.title) || game.world.place || 'Terre conosciute';
  const svg = `<svg class="wms" viewBox="0 0 ${W} ${H}" role="group" aria-label="Mappa del Mondo: ${escapeHtml(title)}">
<defs><filter id="wmgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.22 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<radialGradient id="wmvig" cx="50%" cy="50%" r="70%"><stop offset="60%" class="wmv0"/><stop offset="100%" class="wmv1"/></radialGradient></defs>
<rect class="wmp" x="2" y="2" width="${W - 4}" height="${H - 4}" rx="14"/><rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="14" filter="url(#wmgrain)" class="wmg"/><rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="14" fill="url(#wmvig)"/>
<rect class="wmb" x="9" y="9" width="${W - 18}" height="${H - 18}" rx="10"/>
${decorations(hash(game.id || title))}
<g class="wmc" transform="translate(${W - 40} 40)"><circle r="18"/><path d="M0 -22 L4 0 L0 22 L-4 0Z"/><path d="M-22 0 L0 4 L22 0 L0 -4Z"/><text y="-25" text-anchor="middle">N</text></g>
<text class="wmtt" x="22" y="30">${escapeHtml(title.slice(0, 34))}</text>
${scenes.length > 1 ? `<path class="wmr" d="${pathThrough(scenes)}"/>` : ''}
${list
  .map(
    pin => `<g class="wmpin s-${pin.status}${selected === pin.key ? ' sel' : ''}" data-wmpin="${escapeHtml(pin.key)}" role="button" tabindex="0" aria-label="${escapeHtml(pin.name)}: ${STATUS[pin.status]}" transform="translate(${Math.round(pin.x)} ${Math.round(pin.y)})">
<circle class="wmh" r="24"/>${pin.status === 'qui' ? '<circle class="wmpulse" r="15"/>' : ''}<circle class="wmd" r="11"/><text class="wmi" y="4" text-anchor="middle">${ICON[pin.status]}</text>
<text class="wml" y="${pin.y > H - 50 ? -20 : 27}" text-anchor="middle">${escapeHtml(pin.name.length > 22 ? pin.name.slice(0, 21) + '…' : pin.name)}</text></g>`
  )
  .join('')}
</svg>`;
  const chosen = list.find(pin => pin.key === selected);
  const preview = chosen
    ? `<div class="wmpv" role="region" aria-label="Anteprima: ${escapeHtml(chosen.name)}"><div class="wmph"><b>${escapeHtml(chosen.name)}</b><span class="wmst s-${chosen.status}">${STATUS[chosen.status]}</span></div>
${chosen.kind === 'scena' && chosen.status === 'sconosciuto' ? `<small>Ancora da scoprire.</small>${master ? `<small class="solo-master">Copione: Scena ${chosen.index + 1} · ${escapeHtml(chosen.secret)}</small>` : ''}` : ''}
${chosen.text ? `<p>${escapeHtml(chosen.text)}${chosen.text.length >= 200 ? '…' : ''}</p>` : chosen.kind === 'luogo' ? `<small>${escapeHtml(chosen.k || 'Luogo citato dal Narratore')}</small>` : ''}
${chosen.encounter && chosen.status !== 'sconosciuto' ? '<small>⚔ Qui c\'è uno scontro.</small>' : ''}
<div class="row wmpa">${master && chosen.kind === 'scena' && chosen.status !== 'qui' ? `<button type="button" class="pri solo-master" data-wmgo="${chosen.index}">📜 Vai alla scena</button>` : ''}${master && chosen.kind === 'luogo' && chosen.status !== 'qui' ? `<button type="button" class="pri solo-master" data-wmtravel="${escapeHtml(chosen.name)}">🧭 Viaggia</button>` : ''}<button type="button" data-wmclose>Chiudi</button></div></div>`
    : `<small class="wmhint">${list.length ? `${here ? `📍 Sei qui: ${escapeHtml(here.name)}. ` : ''}Tocca un segnaposto per l'anteprima.` : 'La mappa si riempie man mano che il Narratore nomina luoghi e scene.'}</small>`;
  const legend = `<div class="wmleg" aria-hidden="true">${Object.keys(STATUS)
    .map(key => `<span class="wmst s-${key}">${ICON[key]} ${STATUS[key]}</span>`)
    .join('')}</div>`;
  const tappe = list.length
    ? `<div class="wmlist" role="list" aria-label="Tappe della mappa">${list.map(pin => `<button type="button" role="listitem" class="wmli s-${pin.status}" data-wmpin="${escapeHtml(pin.key)}" aria-pressed="${selected === pin.key}"><span aria-hidden="true">${ICON[pin.status]}</span>${escapeHtml(pin.name)}<small>${STATUS[pin.status]}</small></button>`).join('')}</div>`
    : '';
  box.innerHTML = svg + preview + legend + tappe;
}

/* ================= eventi ================= */
document.addEventListener('click', event => {
  const sw = event.target.closest('button[data-wmv]');
  if (sw) return setView(sw.dataset.wmv);
  if (!box || !box.contains(event.target)) return;
  const pin = event.target.closest('[data-wmpin]');
  if (pin) {
    selected = selected === pin.dataset.wmpin ? '' : pin.dataset.wmpin;
    render();
    return;
  }
  if (event.target.closest('[data-wmclose]')) {
    selected = '';
    render();
    return;
  }
  const go = event.target.closest('[data-wmgo]');
  if (go && !Core.game.remote && AI.gotoScene) {
    AI.gotoScene(+go.dataset.wmgo);
    selected = '';
    render();
    return;
  }
  const travel = event.target.closest('[data-wmtravel]');
  if (travel && !Core.game.remote) {
    selected = '';
    render();
    /* come le Azioni Rapide: il testo passa dalla casella del messaggio e da UI.sendAction */
    const input = $('#in');
    if (!input || input.disabled) return;
    input.value = `Ci mettiamo in viaggio verso ${travel.dataset.wmtravel}.`;
    UI.sendAction();
  }
});
box?.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-wmpin]')) {
    event.preventDefault();
    event.target.closest('[data-wmpin]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }
});
Events.on('state', () => {
  const game = Core.game;
  if (!game || !game.started) return;
  const place = normText((game.world && game.world.place) || '');
  if (place) {
    if (!visited.has(game)) visited.set(game, new Set());
    visited.get(game).add(place);
  }
  /* uno scontro riporta sempre alla scacchiera */
  const combat = !!(game.combat && game.combat.active);
  if (combat && !lastCombat && view === 'mondo') setView('tattica');
  lastCombat = combat;
  if (view === 'mondo') render();
});
Events.on('script', () => view === 'mondo' && render());
setView('tattica', { silent: true });

/* ----- esportazione nel namespace ----- */
UI.WorldMap = {
  setView,
  render,
  pins,
  get view() {
    return view;
  }
};
})(window.Cronache);
