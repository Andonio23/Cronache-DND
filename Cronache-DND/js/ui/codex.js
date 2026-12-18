/* =====================================================================================
   GRIMORIO — js/ui/codex.js
   Codex Vivo (Fase 10): l'enciclopedia della campagna in 4 sezioni — Persone, Luoghi, Missioni, Oggetti — con ricerca
   istantanea. Si costruisce SOLO da dati pubblici, uguali su ogni dispositivo:
   - la narrazione pubblica del registro (messaggi del Narratore non «a parte», ripuliti come per i dispositivi da
     Net.publicNarration) letta con l'estrazione locale AI.extractStory (nel dubbio niente, mai il nome di un PG);
   - il luogo attuale (game.world.place, pubblico);
   - l'inventario dei personaggi di questo dispositivo (tutti sul Master, il proprio su un Giocatore).
   Mai storyMemory, profili dei PNG, trama segreta, orologi, copione o note del Master.
   Si apre dal Menu ≡ (Regole & Tour) e dalla scheda Eroe con [data-codex]; dialog #cxd con #cxq, [data-cxs], #cxl.
   Qui vive anche UI.npcPortrait(name): ritratto SVG deterministico (stesso nome, stesso volto) con i colori del tema.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Events, UI } = C;
const { $, $$, escapeHtml, normText } = Core;

/* ================= ritratto SVG deterministico ================= */
function hashName(name) {
  let h = 2166136261;
  for (const ch of normText(name)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const mixFill = (a, b, pct) => `style="fill:color-mix(in srgb, var(${a}) ${pct}%, var(${b}))"`;
function npcPortrait(name, cls = 'npcp') {
  const h = hashName(name),
    bit = (shift, mod) => (h >>> shift) % mod;
  const skin = mixFill('--gold2', '--panel', 38 + bit(0, 5) * 9),
    hair = mixFill(['--gold3', '--bad', '--mute', '--ink', '--acc'][bit(3, 5)], '--shade', 30 + bit(6, 4) * 12),
    cloak = mixFill(['--acc', '--ok', '--bad', '--gold3', '--mute'][bit(9, 5)], '--panel2', 35 + bit(12, 3) * 12),
    eye = mixFill('--ink', '--shade', 80);
  const rx = 13 + bit(14, 4),
    ry = 16 + bit(16, 3),
    hairStyle = bit(18, 5),
    beard = bit(21, 4) === 0,
    hood = bit(23, 5) === 0,
    scar = bit(26, 6) === 0;
  const hairPath = [
    `<path d="M${32 - rx - 1} 30 Q32 ${10 - bit(28, 3)} ${32 + rx + 1} 30 Q${32 + rx} 18 32 14 Q${32 - rx} 18 ${32 - rx - 1} 30Z" ${hair}/>`,
    `<path d="M${32 - rx - 2} 34 Q${30 - rx} 12 32 12 Q${34 + rx} 12 ${32 + rx + 2} 34 L${32 + rx + 3} 52 L${32 + rx - 3} 36 Q32 20 ${32 - rx + 3} 36 L${32 - rx - 3} 52Z" ${hair}/>`,
    `<path d="M${32 - rx} 26 Q32 8 ${32 + rx} 26 Q32 18 ${32 - rx} 26Z" ${hair}/>`,
    `<ellipse cx="32" cy="13" rx="6" ry="5" ${hair}/><path d="M${32 - rx} 28 Q32 10 ${32 + rx} 28 Q32 20 ${32 - rx} 28Z" ${hair}/>`,
    ''
  ][hairStyle];
  return `<svg class="${cls}" viewBox="0 0 64 64" role="img" aria-label="Ritratto di ${escapeHtml(name)}"><rect width="64" height="64" rx="12" ${mixFill('--panel2', '--shade', 85)}/><path d="M6 64 Q8 46 32 44 Q56 46 58 64Z" ${cloak}/>${hood ? `<path d="M${32 - rx - 7} 50 Q${30 - rx} 6 32 6 Q${34 + rx} 6 ${32 + rx + 7} 50 L${32 + rx} 50 Q32 18 ${32 - rx} 50Z" ${cloak}/>` : ''}<ellipse cx="32" cy="32" rx="${rx}" ry="${ry}" ${skin}/>${hood ? '' : hairPath}<ellipse cx="${32 - rx * 0.38}" cy="31" rx="1.8" ry="${1.4 + bit(29, 2) * 0.5}" ${eye}/><ellipse cx="${32 + rx * 0.38}" cy="31" rx="1.8" ry="${1.4 + bit(29, 2) * 0.5}" ${eye}/><path d="M${29 - bit(30, 2)} ${40 + ry * 0.1} Q32 ${42 + bit(1, 3) - 1} ${35 + bit(30, 2)} ${40 + ry * 0.1}" fill="none" style="stroke:color-mix(in srgb, var(--shade) 55%, var(--gold3))" stroke-width="1.4" stroke-linecap="round"/>${beard ? `<path d="M${32 - rx + 2} 36 Q32 ${54 + bit(2, 4)} ${32 + rx - 2} 36 Q32 44 ${32 - rx + 2} 36Z" ${hair}/>` : ''}${scar ? `<path d="M${32 + rx * 0.2} 24 L${32 + rx * 0.55} 36" style="stroke:color-mix(in srgb, var(--bad) 70%, var(--panel))" stroke-width="1.3"/>` : ''}</svg>`;
}

/* ================= dati pubblici ================= */
const SECTIONS = [
  ['persone', 'Persone', '👤'],
  ['luoghi', 'Luoghi', '🗺'],
  ['missioni', 'Missioni', '📜'],
  ['oggetti', 'Oggetti', '🎒']
];
const stripTags = text => String(text || '').replace(/\[[^\]\n]{1,200}\]/g, ' ');
const publicText = entry => stripTags(C.Net && C.Net.publicNarration ? C.Net.publicNarration(entry.t, false) : entry.t);
/* frase che contiene il nome (l'ultima menzione: la più aggiornata) */
function snippet(text, name) {
  const plain = String(text || '').replace(/\*\*?|__|#+ /g, '').replace(/\s+/g, ' '),
    key = normText(name);
  /* una frase finisce al punto seguito da una maiuscola o da una virgoletta d'apertura: «…guai?», borbotta resta intera */
  const sentences = plain.split(/(?<=[.!?…][»”"]?)\s+(?=[A-ZÀ-Ý«“"])/u);
  for (let i = sentences.length - 1; i >= 0; i--) if (normText(sentences[i]).includes(key)) return sentences[i].trim().slice(0, 220);
  return '';
}
let cache = { game: null, len: -1, data: null };
function build() {
  const game = Core.game;
  if (!game || !game.started) return { persone: [], luoghi: [], missioni: [], oggetti: [] };
  const own = mine(game);
  const sig = game.log.length + '|' + (game.world && game.world.place) + '|' + JSON.stringify(own.map(pg => (pg.inv || []).map(item => item.id + item.qty + item.eq)));
  if (cache.game === game && cache.len === sig) return cache.data;
  const people = new Map(),
    places = new Map(),
    quests = new Map();
  game.log.forEach((entry, turn) => {
    if (!entry || entry.r !== 'dm' || entry.aside) return;
    const text = publicText(entry),
      found = AI.extractStory ? AI.extractStory(text, game) : { npcs: [], locations: [], quests: [] };
    for (const npc of found.npcs) {
      const key = normText(npc.n),
        old = people.get(key) || { n: npc.n, r: '', count: 0, first: turn };
      old.r = npc.r || old.r;
      old.count++;
      old.last = turn;
      old.s = snippet(text, npc.n) || old.s;
      people.set(key, old);
    }
    for (const place of found.locations) {
      const key = normText(place.n),
        old = places.get(key) || { n: place.n, k: place.k, count: 0, first: turn };
      old.count++;
      old.last = turn;
      old.s = snippet(text, place.n) || old.s;
      places.set(key, old);
    }
    for (const quest of found.quests) {
      const key = normText(quest.q);
      if (!quests.has(key)) quests.set(key, { q: quest.q, first: turn, s: snippet(text, quest.q.split(' ').slice(-1)[0]) });
    }
  });
  const here = normText((game.world && game.world.place) || '');
  if (here && ![...places.keys()].some(key => here.includes(key) || key.includes(here)))
    places.set(here, { n: game.world.place, k: 'luogo attuale', count: 1, first: game.log.length, last: game.log.length, s: '' });
  const luoghi = [...places.values()].map(place => ({ ...place, here: !!here && (here.includes(normText(place.n)) || normText(place.n).includes(here)) }));
  const oggetti = [];
  own.forEach(pg =>
    (pg.inv || []).forEach(item => oggetti.push({ n: item.nome, qty: item.qty, eq: item.eq, tipo: item.tipo, owner: pg.nome || 'Eroe', note: item.eff || item.note || '' }))
  );
  const data = {
    persone: [...people.values()].sort((a, b) => b.last - a.last).slice(0, 80),
    luoghi: luoghi.sort((a, b) => b.here - a.here || b.last - a.last).slice(0, 80),
    missioni: [...quests.values()].sort((a, b) => b.first - a.first).slice(0, 40),
    oggetti: oggetti.slice(0, 200)
  };
  cache = { game, len: sig, data };
  return data;
}
/* personaggi di questo dispositivo: tutti sul Master (o in solitario), il proprio su un Giocatore, nessuno sullo Schermo */
function mine(game) {
  if (!game.remote) return game.pl;
  if (Core.lobby && Core.lobby.role === 'display') return [];
  const you = game.pl[game.cur];
  return you && you.inv ? [you] : [];
}

/* ================= interfaccia ================= */
let section = 'persone';
const dialog = $('#cxd');
function itemHtml(kind, item) {
  if (kind === 'persone')
    return `<li class="cxi">${npcPortrait(item.n, 'cxp')}<div><b>${escapeHtml(item.n)}</b>${item.r ? `<small class="cxr">${escapeHtml(item.r)}</small>` : ''}<p>${escapeHtml(item.s || '')}</p><small class="cxm">Citato ${item.count === 1 ? 'una volta' : item.count + ' volte'}</small></div></li>`;
  if (kind === 'luoghi')
    return `<li class="cxi"><span class="cxic" aria-hidden="true">${item.here ? '📍' : '🗺'}</span><div><b>${escapeHtml(item.n)}</b>${item.here ? '<small class="cxh">Sei qui</small>' : ''}<small class="cxr">${escapeHtml(item.k || '')}</small><p>${escapeHtml(item.s || '')}</p></div></li>`;
  if (kind === 'missioni')
    return `<li class="cxi"><span class="cxic" aria-hidden="true">📜</span><div><b>${escapeHtml(item.q)}</b><p>${escapeHtml(item.s || '')}</p></div></li>`;
  return `<li class="cxi"><span class="cxic" aria-hidden="true">${item.eq ? '🛡' : '🎒'}</span><div><b>${escapeHtml(item.n)}${item.qty > 1 ? ` ×${item.qty}` : ''}</b><small class="cxr">${escapeHtml(item.owner)}${item.eq ? ' · equipaggiato' : ''}</small>${item.note ? `<p>${escapeHtml(item.note)}</p>` : ''}</div></li>`;
}
const searchable = (kind, item) => normText(kind === 'missioni' ? item.q + ' ' + item.s : [item.n, item.r, item.k, item.s, item.owner, item.note].filter(Boolean).join(' '));
function render() {
  if (!dialog) return;
  const data = build(),
    query = normText($('#cxq').value || '').trim();
  $$('#cxd [data-cxs]').forEach(button => {
    const kind = button.dataset.cxs,
      count = data[kind].length;
    button.setAttribute('aria-pressed', String(kind === section));
    button.querySelector('.cxc').textContent = count;
  });
  /* con una ricerca si guarda in tutte le sezioni */
  const kinds = query ? SECTIONS.map(item => item[0]) : [section];
  const groups = kinds
    .map(kind => [kind, data[kind].filter(item => !query || searchable(kind, item).includes(query))])
    .filter(([, list]) => list.length);
  const total = groups.reduce((sum, [, list]) => sum + list.length, 0);
  $('#cxn').textContent = query ? `${total} risultat${total === 1 ? 'o' : 'i'} per «${$('#cxq').value.trim()}»` : '';
  $('#cxl').innerHTML = groups.length
    ? groups
        .map(([kind, list]) => `${query ? `<h3 class="cxg">${SECTIONS.find(item => item[0] === kind)[1]}</h3>` : ''}<ul class="cxu" data-cxk="${kind}">${list.map(item => itemHtml(kind, item)).join('')}</ul>`)
        .join('')
    : `<p class="cxe">${query ? 'Nessun risultato.' : { persone: 'Ancora nessuno: i nomi compaiono qui man mano che il Narratore li presenta.', luoghi: 'Ancora nessun luogo esplorato.', missioni: 'Nessuna missione per ora.', oggetti: 'Lo zaino è vuoto.' }[section]}</p>`;
}
function open(kind) {
  if (!dialog || !Core.game.started) return;
  if (kind && SECTIONS.some(item => item[0] === kind)) section = kind;
  $('#cxq').value = '';
  render();
  if (!dialog.open) dialog.showModal();
  $('#cxq').focus();
  Events.emit('codexOpen', { section });
}
document.addEventListener('click', event => {
  const opener = event.target.closest('[data-codex]');
  if (opener) return open(opener.dataset.codex);
  const tab = event.target.closest('#cxd [data-cxs]');
  if (tab) {
    section = tab.dataset.cxs;
    $('#cxq').value = '';
    render();
    return;
  }
  if (event.target.closest('#cxx')) dialog.close();
});
$('#cxq')?.addEventListener('input', render);
Events.on('state', () => {
  if (dialog && dialog.open) render();
});

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  npcPortrait,
  Codex: {
    SECTIONS,
    open,
    build,
    render,
    get section() {
      return section;
    }
  }
});
})(window.Cronache);
