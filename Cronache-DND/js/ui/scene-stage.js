/* =====================================================================================
   GRIMORIO — js/ui/scene-stage.js
   Palco della scena (Fase 10): un banner panoramico animato sopra la cronaca (#stage), disegnato su <canvas> a strati
   (cielo, luce che tremola, sagome lontane e vicine con parallasse leggera, particelle) per 8 biomi: taverna, foresta,
   cripta, montagna, corte, porto, battaglia, arcano. Nessuna immagine esterna: tutto è disegnato dal codice con i
   colori del tema (css/theme.css) letti al volo.
   - Il bioma si riconosce da solo dalla narrazione pubblica e dal luogo (game.world.place), «battaglia» durante uno
     scontro; nel dubbio resta quello di prima. Meteo (pioggia, neve, nebbia) dal testo.
   - «▾» comprime / espande il banner (localStorage «grimorio_scena»); sul telefono parte compresso.
   - «✦ Illustra» (solo con una chiave IA attiva, mai sui dispositivi remoti né in «0 IA») chiede al Narratore, con
     AI.askAI, una composizione JSON (bioma, ora, meteo, elementi da un elenco fisso, didascalia) che il palco disegna:
     non blocca nulla e, se fallisce, la scena resta quella di prima.
   - L'animazione gira solo in partita, con il banner aperto e visibile, la scheda in primo piano; con
     prefers-reduced-motion si disegna un solo fotogramma fermo.
   ===================================================================================== */
(function (C) {
'use strict';
const { AI, Core, Events, UI } = C;
const { $, escapeHtml, normText, prefersReducedMotion, store } = Core;

const KEY = 'grimorio_scena';
const BIOMES = [
  ['taverna', 'Taverna', '🍺'],
  ['foresta', 'Foresta', '🌲'],
  ['cripta', 'Cripta', '🕯'],
  ['montagna', 'Montagna', '⛰'],
  ['corte', 'Corte', '🏰'],
  ['porto', 'Porto', '⚓'],
  ['battaglia', 'Battaglia', '⚔'],
  ['arcano', 'Arcano', '✨']
];
const IDS = BIOMES.map(item => item[0]);
/* riconoscimento (vince il bioma nominato per ultimo nel testo) */
const BIOME_RE = [
  ['taverna', /\b(tavern|locand|osteri|bancone|boccal|focolare|oste\b|sala comune)/g],
  ['foresta', /\b(forest|bosc[oh]i?\b|radur|selv[ae]|sottobosc|alberi|querc|sentiero tra)/g],
  ['cripta', /\b(cripta|tomb[ae]|sepolcr|catacomb|mausole|ossari|sarcofag|cimiter|sotterrane|dungeon|grott|cavern|segrete)/g],
  ['montagna', /\b(montagn|monti\b|picc[oh]i?\b|vett[ae]|valico|ghiacciai|nevai|rupe|crinale|passo di montagna)/g],
  ['corte', /\b(castell|palazz|corte\b|sala del trono|trono|regin[ae]|re\b|nobil|ballo|maniero|cittadella)/g],
  ['porto', /\b(porto|molo|banchin|nave|navi\b|vascell|marinai|baia|mare\b|faro|darsena|pontile)/g],
  ['arcano', /\b(arcan|incantat|portale magic|portale|cristall|torre del mago|piano astrale|astrale|laboratorio alchemic)/g]
];
const WEATHER_RE = [
  ['pioggia', /\b(pioggia|piove|piovig|temporal|tempest|acquazzon)/g],
  ['neve', /\b(neve|nevica|tormenta|bufera|gelo)/g],
  ['nebbia', /\b(nebbi|foschi|bruma|caligine)/g]
];
const lastMatch = (text, table) => {
  let best = '',
    at = -1;
  for (const [id, re] of table)
    for (const match of text.matchAll(re))
      if (match.index > at) {
        at = match.index;
        best = id;
      }
  return best;
};
function detect(text) {
  const low = normText(text || '');
  return { biome: lastMatch(low, BIOME_RE), weather: lastMatch(low, WEATHER_RE) };
}

/* ================= stato ================= */
const state = {
  biome: 'taverna',
  weather: '',
  manual: false,
  collapsed: store.get(KEY) ? store.get(KEY) === '0' : matchMedia('(max-width: 768px)').matches,
  illus: null /* { gameId, bioma, ora, meteo, elementi, titolo } */,
  illustrating: false,
  seenLog: -1,
  seenGame: null
};
/* durante uno scontro il palco si ritira da solo (la scena è la mappa); «▸» lo riapre fino alla fine dello scontro */
let combatFold = true;
/* sui dispositivi lo scontro si legge dal tracker che manda il Master (game.combat resta privato) */
const inCombat = () => !!(Core.game && Core.game.started && (Core.game.remote ? Core.game.tracker && Core.game.tracker.active : Core.game.combat && Core.game.combat.active));
const folded = () => (Core.lobby && Core.lobby.role === 'display' ? false : inCombat() ? combatFold : state.collapsed);
let frames = 0,
  running = false,
  raf = 0,
  visible = true;

/* ================= colori dal tema ================= */
let pal = null;
function readPalette() {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const read = (name, fallback) => {
    probe.style.color = `var(${name})`;
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(probe).color);
    return m ? m[1].split(',').slice(0, 3).map(Number) : fallback;
  };
  pal = {
    bg: read('--bg', [11, 13, 16]),
    panel: read('--panel', [20, 24, 29]),
    panel2: read('--panel2', [15, 19, 23]),
    acc: read('--acc', [217, 164, 65]),
    gold: read('--gold2', [240, 207, 134]),
    deep: read('--gold3', [156, 111, 34]),
    ink: read('--ink', [232, 229, 219]),
    mute: read('--mute', [150, 150, 140]),
    bad: read('--bad', [201, 96, 79]),
    ok: read('--ok', [111, 170, 120]),
    shade: read('--shade', [0, 0, 0]),
    light: read('--light', [255, 255, 255])
  };
  probe.remove();
}
Events.on('themeChange', () => {
  pal = null;
  paintOnce();
});
const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
/* tinta di ogni bioma: [cielo alto, cielo basso, luce, sagome] come miscele dei colori del tema */
function tint(biome, hour) {
  const night = hour === 'notte',
    dusk = hour === 'tramonto' || hour === 'alba';
  const base = {
    taverna: [mix(pal.shade, pal.deep, 0.28), mix(pal.panel, pal.deep, 0.42), pal.acc, mix(pal.shade, pal.panel, 0.55)],
    foresta: [mix(pal.bg, pal.ok, 0.3), mix(pal.panel, pal.ok, 0.45), mix(pal.gold, pal.ok, 0.3), mix(pal.shade, pal.ok, 0.22)],
    cripta: [mix(pal.shade, pal.panel2, 0.7), mix(pal.panel, pal.mute, 0.25), mix(pal.gold, pal.acc, 0.4), mix(pal.shade, pal.panel2, 0.4)],
    montagna: [mix(pal.panel2, pal.mute, 0.45), mix(pal.panel, pal.light, 0.18), pal.gold, mix(pal.shade, pal.mute, 0.3)],
    corte: [mix(pal.bg, pal.deep, 0.35), mix(pal.panel, pal.gold, 0.35), pal.gold, mix(pal.shade, pal.panel, 0.55)],
    porto: [mix(pal.bg, pal.mute, 0.35), mix(pal.panel, pal.mute, 0.4), pal.gold, mix(pal.shade, pal.panel2, 0.55)],
    battaglia: [mix(pal.shade, pal.bad, 0.4), mix(pal.panel, pal.bad, 0.5), mix(pal.bad, pal.gold, 0.4), mix(pal.shade, pal.bad, 0.18)],
    arcano: [mix(pal.shade, pal.acc, 0.25), mix(pal.panel2, pal.acc, 0.5), pal.gold, mix(pal.shade, pal.acc, 0.12)]
  }[biome] || [pal.bg, pal.panel, pal.acc, pal.shade];
  if (night) return [mix(base[0], pal.shade, 0.45), mix(base[1], pal.shade, 0.4), base[2], mix(base[3], pal.shade, 0.3)];
  if (dusk) return [base[0], mix(base[1], pal.acc, 0.35), base[2], base[3]];
  return base;
}

/* ================= generatore pseudo-casuale con seme (sagome stabili per luogo) ================= */
function seeded(seedText) {
  let h = 2166136261;
  for (const ch of String(seedText)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 100000) / 100000;
  };
}

/* ================= DOM ================= */
const box = $('#stage');
let canvas = null,
  g = null,
  W = 0,
  H = 0,
  pointerX = 0;
function ensureDom() {
  if (!box || box.querySelector('.stgc')) return;
  box.innerHTML = `<canvas class="stgc" aria-hidden="true"></canvas><div class="stgo"><span class="stgb" aria-hidden="true"></span><span class="stgt"><b class="stgn"></b><small class="stgp"></small></span></div><div class="stgk"><button type="button" class="stgi" data-stage="illustra" title="Chiedi al Narratore di illustrare la scena (non interrompe il gioco)" hidden>✦ Illustra</button><button type="button" class="stgx" data-stage="toggle" aria-expanded="true" aria-controls="stage" aria-label="Comprimi la scena">▾</button></div>`;
  canvas = box.querySelector('.stgc');
  g = canvas.getContext('2d');
}
function resize() {
  if (!canvas) return false;
  const rect = canvas.getBoundingClientRect(),
    dpr = Math.min(2, window.devicePixelRatio || 1);
  if (!rect.width || !rect.height) return false;
  if (Math.round(rect.width * dpr) !== canvas.width || Math.round(rect.height * dpr) !== canvas.height) {
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    layers = null;
  }
  W = rect.width;
  H = rect.height;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return true;
}

/* ================= sagome ================= */
let layers = null,
  particles = [];
const hourOf = () => (state.illus && state.illus.ora) || hourFromWorld();
function hourFromWorld() {
  const time = normText((Core.game && Core.game.world && Core.game.world.time) || '');
  if (/notte|mezzanotte|buio/.test(time)) return 'notte';
  if (/tramonto|sera|crepuscol|vespro/.test(time)) return 'tramonto';
  if (/alba|aurora|mattin/.test(time)) return 'alba';
  return '';
}
function ridge(rand, y, amp, step, jag) {
  const pts = [];
  for (let x = -40; x <= W + 80; x += step) pts.push([x, y - rand() * amp - (jag ? (x / step) % 2 ? amp * 0.4 : 0 : 0)]);
  return pts;
}
function buildLayers() {
  const biome = state.illus ? state.illus.bioma : state.biome,
    rand = seeded(biome + '|' + ((Core.game && Core.game.world && Core.game.world.place) || '') + '|' + (state.illus ? state.illus.titolo : '')),
    L = { far: [], mid: [], near: [], props: [] };
  const add = (list, kind, x, y, s) => list.push({ kind, x, y, s });
  switch (biome) {
    case 'foresta':
      L.far = ridge(rand, H * 0.62, H * 0.12, 40);
      for (let x = -20; x < W + 40; x += 18 + rand() * 22) add(L.mid, 'pino', x, H * (0.72 + rand() * 0.08), 0.6 + rand() * 0.5);
      for (let x = -30; x < W + 60; x += 50 + rand() * 70) add(L.near, rand() < 0.5 ? 'pino' : 'quercia', x, H * 1.02, 1 + rand() * 0.6);
      break;
    case 'cripta':
      for (let x = 0; x < W + 120; x += 110) add(L.mid, 'arco', x, H, 1);
      for (let x = 30; x < W + 60; x += 140 + rand() * 60) add(L.near, 'candela', x, H * 0.96, 1);
      break;
    case 'montagna':
      L.far = ridge(rand, H * 0.5, H * 0.32, 70, true);
      L.mid = ridge(rand, H * 0.75, H * 0.2, 55, true);
      for (let x = -20; x < W + 40; x += 30 + rand() * 40) add(L.near, 'pino', x, H * 1.02, 0.5 + rand() * 0.4);
      break;
    case 'corte':
      L.far = ridge(rand, H * 0.8, H * 0.06, 60);
      add(L.mid, 'castello', W * (0.3 + rand() * 0.4), H * 0.86, 1);
      for (let x = 20; x < W; x += 160 + rand() * 80) add(L.near, 'stendardo', x, H, 0.9 + rand() * 0.3);
      break;
    case 'porto':
      add(L.mid, 'faro', W * (0.08 + rand() * 0.12), H * 0.7, 1);
      for (let i = 0; i < 3; i++) add(L.mid, 'nave', W * (0.35 + i * 0.22 + rand() * 0.06), H * 0.74, 0.7 + rand() * 0.5);
      add(L.near, 'mare', 0, H * 0.74, 1);
      break;
    case 'battaglia':
      L.far = ridge(rand, H * 0.7, H * 0.14, 50);
      for (let x = 10; x < W; x += 34 + rand() * 50) add(L.mid, rand() < 0.3 ? 'stendardo' : 'lancia', x, H * 0.86, 0.6 + rand() * 0.4);
      for (let x = 40; x < W; x += 220 + rand() * 120) add(L.near, 'tenda', x, H, 1 + rand() * 0.3);
      break;
    case 'arcano':
      for (let i = 0; i < 7; i++) add(L.mid, 'cristallo', rand() * W, H * (0.35 + rand() * 0.4), 0.5 + rand() * 0.8);
      add(L.near, 'cerchio', W * (0.4 + rand() * 0.2), H * 0.92, 1);
      L.far = ridge(rand, H * 0.85, H * 0.05, 60);
      break;
    default:
      /* taverna: travi, lanterne, focolare, tavoli e botti */
      for (let x = 30; x < W; x += 130 + rand() * 60) add(L.mid, 'lanterna', x, H * (0.18 + rand() * 0.1), 1);
      add(L.mid, 'focolare', W * (0.72 + rand() * 0.15), H, 1);
      for (let x = 10; x < W; x += 90 + rand() * 90) add(L.near, rand() < 0.5 ? 'botte' : 'tavolo', x, H, 0.8 + rand() * 0.4);
  }
  /* elementi dell'illustrazione dell'IA (da un elenco fisso: dati non fidati) */
  for (const el of (state.illus && state.illus.elementi) || []) add(L.props, el, W * (0.15 + rand() * 0.7), H * 0.9, 0.8 + rand() * 0.4);
  layers = L;
}
function poly(points, color, baseY = H + 2) {
  if (!points.length) return;
  g.beginPath();
  g.moveTo(points[0][0], baseY);
  for (const [x, y] of points) g.lineTo(x, y);
  g.lineTo(points[points.length - 1][0], baseY);
  g.closePath();
  g.fillStyle = color;
  g.fill();
}
function shape(item, inkRgb, glow, t) {
  const { kind, x, y, s } = item,
    ink = rgba(inkRgb);
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = ink;
  g.strokeStyle = ink;
  const flick = 0.75 + 0.25 * Math.sin(t * 9 + x) * Math.sin(t * 5.3 + x * 0.3);
  const halo = (r, a) => {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, rgba(glow, a * flick));
    grad.addColorStop(1, rgba(glow, 0));
    g.fillStyle = grad;
    g.fillRect(-r, -r, r * 2, r * 2);
    g.fillStyle = ink;
  };
  switch (kind) {
    case 'pino':
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(-18 + i * 4, -i * 16);
        g.lineTo(0, -34 - i * 16);
        g.lineTo(18 - i * 4, -i * 16);
        g.fill();
      }
      g.fillRect(-2, 0, 4, 6);
      break;
    case 'quercia':
      g.fillRect(-4, -26, 8, 26);
      g.beginPath();
      g.arc(0, -40, 22, 0, Math.PI * 2);
      g.arc(-16, -30, 15, 0, Math.PI * 2);
      g.arc(16, -30, 15, 0, Math.PI * 2);
      g.fill();
      break;
    case 'arco':
      g.beginPath();
      g.rect(-55, -H, 18, H);
      g.rect(37, -H, 18, H);
      g.moveTo(-55, -H * 0.62);
      g.quadraticCurveTo(0, -H * 1.1, 55, -H * 0.62);
      g.lineTo(55, -H);
      g.lineTo(-55, -H);
      g.fill();
      break;
    case 'candela':
      g.translate(0, -16);
      halo(26, 0.55);
      g.fillRect(-2.5, 0, 5, 16);
      g.fillStyle = rgba(glow, 0.95);
      g.beginPath();
      g.ellipse(0, -3, 2.4, 5 * flick, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'castello':
      for (const [tx, tw, th] of [[-90, 26, 70], [-50, 70, 50], [30, 26, 86], [64, 22, 60]]) {
        g.fillRect(tx, -th, tw, th);
        for (let c = 0; c < tw; c += 8) g.fillRect(tx + c, -th - 6, 5, 6);
      }
      g.fillStyle = rgba(glow, 0.8 * flick);
      for (const [wx, wy] of [[-80, -50], [37, -64], [70, -40], [-20, -30]]) g.fillRect(wx, wy, 4, 7);
      break;
    case 'stendardo':
      g.fillRect(-1.5, -70, 3, 70);
      g.beginPath();
      g.moveTo(1.5, -68);
      g.quadraticCurveTo(14, -64 + Math.sin(t * 3 + x) * 4, 26, -62);
      g.lineTo(18, -54);
      g.lineTo(26, -46);
      g.quadraticCurveTo(14, -48 + Math.sin(t * 3 + x) * 4, 1.5, -50);
      g.fill();
      break;
    case 'lancia':
      g.rotate(-0.15 + Math.sin(x) * 0.12);
      g.fillRect(-1, -60, 2, 60);
      g.beginPath();
      g.moveTo(-3, -60);
      g.lineTo(0, -70);
      g.lineTo(3, -60);
      g.fill();
      break;
    case 'tenda':
      g.beginPath();
      g.moveTo(-50, 0);
      g.lineTo(0, -46);
      g.lineTo(50, 0);
      g.fill();
      g.fillStyle = rgba(glow, 0.35 * flick);
      g.beginPath();
      g.moveTo(-8, 0);
      g.lineTo(0, -16);
      g.lineTo(8, 0);
      g.fill();
      break;
    case 'faro':
      g.beginPath();
      g.moveTo(-10, 0);
      g.lineTo(-6, -60);
      g.lineTo(6, -60);
      g.lineTo(10, 0);
      g.fill();
      g.translate(0, -66);
      halo(70, 0.5);
      g.fillStyle = rgba(glow, 0.9);
      g.fillRect(-5, -4, 10, 8);
      break;
    case 'nave':
      g.translate(0, Math.sin(t * 1.2 + x) * 1.5);
      g.beginPath();
      g.moveTo(-40, -10);
      g.lineTo(40, -10);
      g.lineTo(30, 2);
      g.lineTo(-32, 2);
      g.fill();
      g.fillRect(-1.5, -62, 3, 52);
      g.beginPath();
      g.moveTo(2, -58);
      g.lineTo(26, -20);
      g.lineTo(2, -16);
      g.fill();
      break;
    case 'mare': {
      const sea = g.createLinearGradient(0, 0, 0, H);
      sea.addColorStop(0, rgba(mix(inkRgb, glow, 0.1), 0.9));
      sea.addColorStop(1, rgba(inkRgb, 1));
      g.fillStyle = sea;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = rgba(glow, 0.25);
      for (let i = 0; i < 9; i++) {
        const yy = 6 + i * 7,
          off = (t * (10 + i * 3)) % 60;
        g.beginPath();
        for (let xx = -60 + off; xx < W; xx += 60) {
          g.moveTo(xx, yy);
          g.lineTo(xx + 18 + i * 2, yy);
        }
        g.stroke();
      }
      break;
    }
    case 'cristallo':
      g.translate(0, Math.sin(t * 0.9 + x) * 5);
      halo(30, 0.4);
      g.fillStyle = rgba(mix(inkRgb, glow, 0.5), 0.9);
      g.beginPath();
      g.moveTo(0, -24);
      g.lineTo(9, 0);
      g.lineTo(0, 24);
      g.lineTo(-9, 0);
      g.fill();
      break;
    case 'cerchio':
      g.scale(1, 0.28);
      g.lineWidth = 3;
      g.strokeStyle = rgba(glow, 0.65 * flick);
      for (const r of [70, 54]) {
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.stroke();
      }
      g.rotate(t * 0.3);
      for (let i = 0; i < 8; i++) {
        g.rotate(Math.PI / 4);
        g.fillStyle = rgba(glow, 0.8);
        g.fillRect(58, -3, 8, 6);
      }
      break;
    case 'lanterna':
      g.fillRect(-0.7, -40, 1.4, 40);
      halo(40, 0.5);
      g.fillStyle = rgba(glow, 0.9 * flick);
      g.fillRect(-5, 0, 10, 12);
      break;
    case 'focolare':
      g.fillRect(-70, -70, 140, 70);
      g.fillStyle = rgba(mix(inkRgb, pal.shade, 0.5), 1);
      g.fillRect(-46, -46, 92, 46);
      g.translate(0, -14);
      halo(110, 0.6);
      g.fillStyle = rgba(glow, 0.95);
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.ellipse(i * 12, 0, 6, 16 * (0.7 + 0.3 * Math.sin(t * 8 + i * 2)), 0, 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'botte':
      g.beginPath();
      g.ellipse(0, -18, 15, 18, 0, 0, Math.PI * 2);
      g.fill();
      break;
    case 'tavolo':
      g.fillRect(-34, -26, 68, 5);
      g.fillRect(-30, -21, 4, 21);
      g.fillRect(26, -21, 4, 21);
      break;
    /* elementi dell'illustrazione */
    case 'luna':
      g.translate(0, -H * 0.62);
      halo(50, 0.45);
      g.fillStyle = rgba(mix(glow, pal.light, 0.4), 0.95);
      g.beginPath();
      g.arc(0, 0, 13, 0, Math.PI * 2);
      g.fill();
      break;
    case 'sole':
      g.translate(0, -H * 0.55);
      halo(80, 0.55);
      g.fillStyle = rgba(glow, 0.95);
      g.beginPath();
      g.arc(0, 0, 18, 0, Math.PI * 2);
      g.fill();
      break;
    case 'torre':
      g.fillRect(-12, -96, 24, 96);
      g.beginPath();
      g.moveTo(-17, -96);
      g.lineTo(0, -124);
      g.lineTo(17, -96);
      g.fill();
      g.fillStyle = rgba(glow, 0.8 * flick);
      g.fillRect(-3, -76, 6, 9);
      break;
    case 'rovine':
      for (const [rx, rh] of [[-50, 50], [-20, 30], [10, 62], [40, 24]]) g.fillRect(rx, -rh, 16, rh);
      g.fillRect(-56, -54, 50, 8);
      break;
    case 'fuoco':
      g.translate(0, -8);
      halo(70, 0.6);
      g.fillStyle = rgba(glow, 0.95);
      for (let i = -1; i <= 1; i++) {
        g.beginPath();
        g.ellipse(i * 8, 0, 5, 13 * (0.7 + 0.3 * Math.sin(t * 9 + i)), 0, 0, Math.PI * 2);
        g.fill();
      }
      break;
    case 'statua':
      g.fillRect(-14, -12, 28, 12);
      g.fillRect(-6, -56, 12, 44);
      g.beginPath();
      g.arc(0, -63, 7, 0, Math.PI * 2);
      g.fill();
      break;
    case 'ponte':
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(-110, -10);
      g.quadraticCurveTo(0, -60, 110, -10);
      g.stroke();
      break;
    case 'cascata':
      g.fillStyle = rgba(mix(inkRgb, pal.light, 0.35), 0.5);
      for (let i = 0; i < 5; i++) g.fillRect(-14 + i * 6, -110 + ((t * 60 + i * 13) % 20), 3, 110);
      break;
    case 'portale':
      g.translate(0, -50);
      halo(60, 0.55);
      g.lineWidth = 5;
      g.strokeStyle = rgba(glow, 0.9 * flick);
      g.beginPath();
      g.ellipse(0, 0, 22, 40, 0, 0, Math.PI * 2);
      g.stroke();
      break;
    default:
  }
  g.restore();
}
/* ================= particelle ================= */
function particleKind() {
  const weather = (state.illus && state.illus.meteo) || state.weather;
  if (weather === 'pioggia') return 'rain';
  if (weather === 'neve') return 'snow';
  if (weather === 'nebbia') return 'fog';
  const biome = state.illus ? state.illus.bioma : state.biome;
  return { taverna: 'ember', battaglia: 'ember', foresta: 'spore', arcano: 'spark', cripta: 'fog', porto: 'fog', montagna: 'snow', corte: 'dust' }[biome] || 'dust';
}
function spawn(kind, init) {
  const p = { kind, x: Math.random() * W, y: init ? Math.random() * H : kind === 'ember' || kind === 'spark' ? H + 4 : kind === 'fog' ? Math.random() * H : -6, life: 1 };
  if (kind === 'rain') Object.assign(p, { vx: -40, vy: 380 + Math.random() * 120, r: 1 });
  else if (kind === 'snow') Object.assign(p, { vx: 8, vy: 18 + Math.random() * 20, r: 1 + Math.random() * 1.6 });
  else if (kind === 'fog') Object.assign(p, { x: init ? Math.random() * W : -120, vx: 6 + Math.random() * 10, vy: 0, r: 50 + Math.random() * 60 });
  else if (kind === 'ember') Object.assign(p, { vx: (Math.random() - 0.5) * 14, vy: -(18 + Math.random() * 26), r: 0.8 + Math.random() * 1.4 });
  else Object.assign(p, { vx: (Math.random() - 0.5) * 8, vy: -(4 + Math.random() * 10), r: 0.7 + Math.random() * 1.3 });
  return p;
}
function stepParticles(dt, t) {
  const kind = particleKind(),
    max = kind === 'rain' ? 70 : kind === 'fog' ? 7 : 40;
  particles = particles.filter(p => p.kind === kind);
  while (particles.length < max) particles.push(spawn(kind, true));
  const glow = tint(state.illus ? state.illus.bioma : state.biome, hourOf())[2];
  for (const p of particles) {
    p.x += (p.vx + (kind === 'snow' || kind === 'spore' ? Math.sin(t + p.y * 0.05) * 6 : 0)) * dt;
    p.y += p.vy * dt;
    if (p.y > H + 8 || p.y < -10 || p.x < -140 || p.x > W + 140) Object.assign(p, spawn(kind, false));
    if (kind === 'rain') {
      g.strokeStyle = rgba(mix(pal.ink, pal.light, 0.2), 0.35);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x + p.vx * 0.03, p.y + p.vy * 0.03);
      g.stroke();
    } else if (kind === 'fog') {
      const grad = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      grad.addColorStop(0, rgba(mix(pal.mute, pal.ink, 0.3), 0.16));
      grad.addColorStop(1, rgba(pal.mute, 0));
      g.fillStyle = grad;
      g.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
    } else {
      const color = kind === 'snow' ? mix(pal.ink, pal.light, 0.5) : kind === 'spore' ? mix(pal.ok, pal.gold, 0.5) : glow;
      g.fillStyle = rgba(color, kind === 'snow' ? 0.8 : 0.55 + 0.45 * Math.sin(t * 6 + p.x));
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/* ================= disegno ================= */
function draw(t, dt) {
  if (!pal) readPalette();
  if (!layers) buildLayers();
  const biome = state.illus ? state.illus.bioma : state.biome,
    [skyTop, skyLow, glow, ink] = tint(biome, hourOf()),
    sway = Math.sin(t * 0.07) * 10 + pointerX * 14;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, rgba(skyTop));
  sky.addColorStop(1, rgba(skyLow));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  /* luce diffusa che respira */
  const lx = W * (biome === 'taverna' ? 0.8 : 0.7),
    ly = H * (biome === 'taverna' ? 0.9 : 0.35),
    breathe = 0.85 + 0.15 * Math.sin(t * 1.3) * Math.sin(t * 2.9);
  const light = g.createRadialGradient(lx, ly, 0, lx, ly, W * 0.55);
  light.addColorStop(0, rgba(glow, 0.32 * breathe));
  light.addColorStop(1, rgba(glow, 0));
  g.fillStyle = light;
  g.fillRect(0, 0, W, H);
  /* strati con parallasse */
  const layer = (offset, fn) => {
    g.save();
    g.translate(offset, 0);
    fn();
    g.restore();
  };
  layer(sway * 0.25, () => {
    poly(layers.far, rgba(mix(ink, skyLow, 0.55)));
  });
  layer(sway * 0.5, () => {
    if (biome === 'montagna') poly(layers.mid, rgba(mix(ink, skyLow, 0.3)));
    for (const item of layers.mid) shape(item, mix(ink, skyLow, 0.28), glow, t);
  });
  layer(sway, () => {
    for (const item of layers.props) shape(item, mix(ink, skyLow, 0.12), glow, t);
    for (const item of layers.near) shape(item, ink, glow, t);
  });
  stepParticles(dt, t);
  /* vignetta per leggere il testo sopra */
  const vig = g.createLinearGradient(0, 0, W, 0);
  vig.addColorStop(0, rgba(pal.shade, 0.55));
  vig.addColorStop(0.45, rgba(pal.shade, 0));
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
}
let last = 0;
function loop(now) {
  if (!running) return;
  raf = requestAnimationFrame(loop);
  if (now - last < 33) return; /* ~30 fps bastano */
  const dt = Math.min(0.06, (now - last) / 1000 || 0.03);
  last = now;
  if (!resize()) return;
  draw(now / 1000, dt);
  frames++;
}
const shouldRun = () =>
  !!box && !box.hidden && document.body.dataset.v === 'play' && !folded() && document.visibilityState === 'visible' && visible && !prefersReducedMotion();
function paintOnce() {
  if (!box || box.hidden || folded() || !resize()) return;
  draw(performance.now() / 1000, 0.03);
}
function sync() {
  const go = shouldRun();
  if (go && !running) {
    running = true;
    last = 0;
    raf = requestAnimationFrame(loop);
  } else if (!go && running) {
    running = false;
    cancelAnimationFrame(raf);
  }
  if (!go) requestAnimationFrame(paintOnce);
}

/* ================= etichette, comandi e riconoscimento ================= */
function render() {
  if (!box) return;
  ensureDom();
  const playing = !!(Core.game && Core.game.started);
  box.hidden = !playing;
  if (!playing) return sync();
  const biome = state.illus ? state.illus.bioma : state.biome,
    info = BIOMES.find(item => item[0] === biome) || BIOMES[0],
    world = Core.game.world || {};
  box.dataset.biome = biome;
  const fold = folded();
  box.classList.toggle('col', fold);
  box.querySelector('.stgb').textContent = info[2];
  box.querySelector('.stgn').textContent = state.illus && state.illus.titolo ? state.illus.titolo : world.place || info[1];
  box.querySelector('.stgp').textContent = [world.place && !(state.illus && state.illus.titolo) ? info[1] : '', world.time, state.illus ? '✦ illustrata dal Narratore' : ''].filter(Boolean).join(' · ');
  const toggle = box.querySelector('[data-stage=toggle]');
  toggle.setAttribute('aria-expanded', String(!fold));
  toggle.setAttribute('aria-label', fold ? 'Espandi la scena' : 'Comprimi la scena');
  toggle.textContent = fold ? '▸' : '▾';
  const menu = $('#stgm');
  if (menu) {
    menu.setAttribute('aria-pressed', String(!fold));
    menu.querySelector('small').textContent = fold ? 'Spento' : 'Acceso';
  }
  const ill = box.querySelector('[data-stage=illustra]');
  ill.hidden = !canIllustrate();
  ill.disabled = state.illustrating;
  ill.textContent = state.illustrating ? '✦ Illustro…' : '✦ Illustra';
  sync();
}
function setBiome(id, opts = {}) {
  if (!IDS.includes(id)) return false;
  const changed = id !== state.biome;
  state.biome = id;
  if (opts.manual) state.manual = true;
  if (changed) {
    layers = null;
    if (!opts.keepIllus) state.illus = null;
    Events.emit('stageBiome', { id });
  }
  render();
  return changed;
}
function scan() {
  const game = Core.game;
  if (!game || !game.started) return;
  if (game !== state.seenGame) {
    state.seenGame = game;
    state.seenLog = -1;
    state.illus = null;
    state.manual = false;
    layers = null;
  }
  if (inCombat()) {
    if (state.biome !== 'battaglia') {
      state.before = state.biome;
      setBiome('battaglia', { keepIllus: false });
    }
    return;
  }
  combatFold = true;
  if (state.biome === 'battaglia' && state.before) {
    const back = state.before;
    state.before = '';
    setBiome(back);
  }
  const log = game.log || [];
  if (log.length === state.seenLog) return;
  const from = state.seenLog < 0 ? Math.max(0, log.length - 6) : state.seenLog;
  state.seenLog = log.length;
  const text = log
    .slice(from)
    .filter(entry => entry && entry.r === 'dm' && !entry.aside)
    .map(entry => entry.t)
    .join('\n');
  const place = (game.world && game.world.place) || '';
  /* un luogo nuovo vince sul testo; altrimenti decide la narrazione più recente */
  const found = detect(text),
    byPlace = place && place !== state.place ? detect(place).biome : '';
  state.place = place;
  if (found.weather) state.weather = found.weather;
  const next = byPlace || found.biome;
  if (next && next !== 'battaglia' && !state.manual) setBiome(next);
  else render();
}
Events.on('state', scan);
Events.on('combatEnd', scan);
/* la cronaca remota ha una lunghezza massima: a ogni aggiornamento si rilegge la coda (gli strati restano) */
Events.on('remote', () => {
  state.seenLog = -1;
  scan();
});

/* ================= «✦ Illustra»: composizione JSON dall'IA ================= */
const ELEMENTS = ['luna', 'sole', 'torre', 'rovine', 'fuoco', 'statua', 'ponte', 'cascata', 'portale', 'faro', 'nave', 'castello', 'cristallo', 'tenda', 'lanterna', 'quercia', 'pino'];
const ILLUSTRATE_PROMPT = `Sei l'illustratore di un gioco di ruolo fantasy. Leggi la scena e componi un quadro scegliendo SOLO tra le opzioni date.
Rispondi con un solo oggetto JSON, senza altro testo:
{"bioma": uno tra ${IDS.join(', ')},
 "ora": uno tra alba, giorno, tramonto, notte,
 "meteo": uno tra sereno, pioggia, neve, nebbia,
 "elementi": da 0 a 4 elementi tra ${ELEMENTS.join(', ')},
 "titolo": il luogo in al massimo 5 parole}`;
const canIllustrate = () =>
  !!(Core.game && Core.game.started && !Core.game.remote && UI.hasProvider && UI.hasProvider() && !(AI.bookOnly && AI.bookOnly()));
function cleanIllustration(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pick = (value, list, fallback) => (list.includes(normText(value)) ? normText(value) : fallback);
  const bioma = pick(raw.bioma, IDS, '');
  if (!bioma) return null;
  return {
    bioma,
    ora: pick(raw.ora, ['alba', 'giorno', 'tramonto', 'notte'], ''),
    meteo: pick(raw.meteo, ['sereno', 'pioggia', 'neve', 'nebbia'], ''),
    elementi: [...new Set((Array.isArray(raw.elementi) ? raw.elementi : []).map(normText).filter(el => ELEMENTS.includes(el)))].slice(0, 4),
    titolo: Core.clampStr(String(raw.titolo || '').replace(/<[^>]*>/g, '').replace(/[<>]/g, ''), 40).trim()
  };
}
async function illustrate() {
  if (!canIllustrate() || state.illustrating) return false;
  const session = Core.game,
    recent = session.log
      .filter(entry => entry.r === 'dm' && !entry.aside)
      .slice(-2)
      .map(entry => Core.clampStr(AI.stripThinking ? AI.stripThinking(entry.t) : entry.t, 1200))
      .join('\n\n');
  state.illustrating = true;
  render();
  try {
    const text = await AI.askAI(ILLUSTRATE_PROMPT, [{ role: 'user', content: `Luogo: ${session.world.place || 'sconosciuto'}\nOra: ${session.world.time || '—'}\n\nScena:\n${recent || 'Inizio dell\'avventura.'}` }], {
      json: true,
      temperature: 0.6
    });
    if (Core.game !== session) return false;
    const match = /\{[\s\S]*\}/.exec(String(text || ''));
    let raw = null;
    try {
      raw = match ? JSON.parse(match[0]) : null;
    } catch (err) {}
    const ill = cleanIllustration(raw);
    if (!ill) throw new Error('vuota');
    state.illus = ill;
    state.biome = ill.bioma;
    state.weather = ill.meteo === 'sereno' ? '' : ill.meteo;
    layers = null;
    return true;
  } catch (err) {
    if (UI.Toast) UI.Toast.show('Il Narratore non è riuscito a illustrare la scena: resta quella di prima.', { kind: 'info', timeout: 5000 });
    return false;
  } finally {
    state.illustrating = false;
    render();
  }
}

/* ================= eventi ================= */
function toggleStage() {
  if (inCombat()) combatFold = !combatFold;
  else {
    state.collapsed = !state.collapsed;
    store.set(KEY, state.collapsed ? '0' : '1');
  }
  render();
}
$('#stgm')?.addEventListener('click', toggleStage);
document.addEventListener('click', event => {
  const button = event.target.closest('[data-stage]');
  if (!button || !box || !box.contains(button)) return;
  if (button.dataset.stage === 'toggle') toggleStage();
  else if (button.dataset.stage === 'illustra') illustrate();
});
document.addEventListener('visibilitychange', sync);
window.addEventListener('resize', () => {
  layers = null;
  sync();
});
box?.addEventListener('pointermove', event => {
  const rect = box.getBoundingClientRect();
  pointerX = ((event.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * -1;
});
if (box && 'IntersectionObserver' in window)
  new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting);
    sync();
  }).observe(box);
new MutationObserver(() => {
  render();
}).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', sync);
render();

/* ----- esportazione nel namespace ----- */
UI.SceneStage = {
  BIOMES,
  ELEMENTS,
  detect,
  setBiome,
  illustrate,
  cleanIllustration,
  canIllustrate,
  render,
  toggle: toggleStage,
  get biome() {
    return state.illus ? state.illus.bioma : state.biome;
  },
  get weather() {
    return (state.illus && state.illus.meteo !== 'sereno' && state.illus.meteo) || state.weather;
  },
  get illustration() {
    return state.illus;
  },
  get collapsed() {
    return folded();
  },
  get running() {
    return running;
  },
  get frames() {
    return frames;
  }
};
})(window.Cronache);
