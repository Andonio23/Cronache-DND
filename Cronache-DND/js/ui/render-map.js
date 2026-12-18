/* =====================================================================================
   CRONACHE — js/ui/render-map.js
   Mappa tattica: disegno e interazione
   Pannello "Mappa" della barra laterale (scheda a scomparsa accanto a Scheda, Dadi e
   Quaderno, anche nel cassetto mobile), espandibile. Disegno su <canvas> in stile
   pergamena, inchiostro e oro: temi procedurali (dungeon, taverna, bosco, strada, tempio,
   grotta) e ostacoli disegnati dal codice, senza immagini esterne. Griglia da 1,5 m con
   coordinate, zoom e trascinamento (mouse, rotellina, touch e pinch), pulsante "Centra".
   Pedine trascinabili con barra PF, iniziali e simbolo di fazione, anteprima del movimento
   (verde entro la velocità, ambra entro lo Scatto) e righello in metri. Strumenti di misura e
   aree degli incantesimi (linea, sfera, cono), pennello per gli ostacoli, elenco delle pedine
   con aggiunta, rinomina e rimozione. Le regole (distanze, movimento, aree) sono in
   js/engine/map.js.
   Dipendenze di caricamento: dopo js/core/utils.js e js/engine/map.js.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, UI } = C;
const { $, $$, escapeHtml } = Core;

const mobileQuery = matchMedia('(max-width: 860px)');
const INK = '#2b2118',
  GOLD = '#d9a441',
  GOLD2 = '#f0cf86',
  PARCH = 'rgba(236,224,196,.92)';
const FACTION_LOOK = {
  pg: { from: '#f6d995', to: '#b5862c', text: '#1c140b', glyph: '★' },
  alleato: { from: '#9fdcc4', to: '#3c7864', text: '#0d1a15', glyph: '✚' },
  nemico: { from: '#de7a6b', to: '#74271f', text: '#f8ead2', glyph: '☠' }
};
const THEME_LOOK = {
  dungeon: { base: '#b9a27b', line: '#5a4630' },
  taverna: { base: '#b88f5e', line: '#5c3d22' },
  bosco: { base: '#a9a577', line: '#4b5032' },
  strada: { base: '#aca677', line: '#5f4b30' },
  tempio: { base: '#d2c5a3', line: '#6b5a3e' },
  grotta: { base: '#a38d6a', line: '#4d3d2a' }
};
const TOOL_HINTS = {
  move: 'Trascina una pedina per spostarla (verde: velocità, ambra: Scatto). Trascina lo sfondo per scorrere; rotellina o due dita per lo zoom.',
  linea: 'Tocca il quadretto di partenza e trascina: distanza sulla griglia e linea larga 1,5 m.',
  sfera: "Tocca un incrocio della griglia (il punto d'origine) e trascina per scegliere il raggio.",
  cono: "Tocca un incrocio della griglia (il punto d'origine) e trascina nella direzione del cono.",
  disegna: "Tocca o trascina sui quadretti per aggiungere l'elemento scelto; sopra uno uguale lo togli. Con la gomma cancelli qualsiasi elemento.",
  nebbia: 'Nebbia di guerra: tocca o trascina per rivelare o nascondere le aree. Nella Vista Giocatori le zone coperte restano nere.',
  pedina: 'Tocca un quadretto per piazzare la pedina descritta qui sotto (nome, fazione, PF e taglia).'
};
/* strumenti che modificano la mappa: solo nella Vista Master */
const EDIT_TOOLS = ['disegna', 'nebbia', 'pedina'];
const masterView = () => UI.isMasterView(),
  fogActive = map => !!(map && map.fog) && UI.regiaFog();
/* nella Vista Giocatori le pedine sotto la nebbia non si vedono e non si toccano */
/* su un dispositivo remoto arrivano solo le pedine visibili (le filtra il Master) */
const tokenVisible = (map, tok) => !!Core.game.remote || masterView() || !fogActive(map) || !Engine.mapTokenHidden(map, tok);
/* un Giocatore muove soltanto la pedina del proprio personaggio; lo Schermo Tavolo nessuna */
const canMove = tok => !Core.game.remote || (Core.game.you >= 0 && Engine.mapTokenPg(tok) === Core.game.you);

/* stato della vista (solo in memoria) */
const view = { s: 32, ox: 0, oy: 0, mapId: '', fit: 32 };
let tool = 'move',
  paintType = 'muro',
  paintMode = 'auto',
  fogHide = false,
  fogSize = 1,
  selected = '',
  drag = null,
  pan = null,
  pinch = null,
  measure = null,
  paint = null,
  userClosed = false,
  expanded = false,
  drawQueued = 0,
  listDirty = false,
  lastTab = 'a',
  statusText = '';
const pointers = new Map();
const staticCache = { key: '', canvas: null };
let reachCache = { key: '', cost: null };

/* ================= utilità di disegno ================= */
function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16),
    f = c => Math.max(0, Math.min(255, Math.round(c + amount * 255)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function initials(name) {
  const words = String(name || '?').trim().split(/\s+/);
  const last = words[words.length - 1];
  if (words.length > 1 && /^\d+$/.test(last)) return (words[0][0] || '?').toUpperCase() + last.slice(0, 2);
  if (words.length > 1) return ((words[0][0] || '') + (words[1][0] || '')).toUpperCase();
  return (words[0].slice(0, 1).toUpperCase() + words[0].slice(1, 2).toLowerCase()) || '?';
}
const SERIF = '"Cinzel", "Cormorant Garamond", Georgia, serif',
  SANS = '"Figtree", system-ui, sans-serif';

/* ================= pavimento procedurale dei temi ================= */
function paintFloor(ctx, map, P, rnd) {
  const W = map.w * P,
    H = map.h * P,
    look = THEME_LOOK[map.tema] || THEME_LOOK.dungeon;
  ctx.fillStyle = look.base;
  ctx.fillRect(0, 0, W, H);
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  if (map.tema === 'dungeon') {
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        ctx.fillStyle = shade(look.base, (rnd() - 0.5) * 0.12);
        ctx.fillRect(x * P + 1, y * P + 1, P - 2, P - 2);
        ctx.strokeStyle = 'rgba(255,244,214,.22)';
        ctx.lineWidth = Math.max(1, P * 0.03);
        line(x * P + 2, y * P + P - 2, x * P + 2, y * P + 2);
        line(x * P + 2, y * P + 2, x * P + P - 2, y * P + 2);
        ctx.strokeStyle = 'rgba(48,32,16,.28)';
        line(x * P + P - 2, y * P + 2, x * P + P - 2, y * P + P - 2);
        line(x * P + 2, y * P + P - 2, x * P + P - 2, y * P + P - 2);
        if (rnd() < 0.14) {
          ctx.strokeStyle = 'rgba(43,33,24,.45)';
          ctx.lineWidth = Math.max(0.8, P * 0.02);
          ctx.beginPath();
          let cx = x * P + P * (0.2 + rnd() * 0.6),
            cy = y * P + P * (0.2 + rnd() * 0.6);
          ctx.moveTo(cx, cy);
          for (let k = 0; k < 3; k++) {
            cx += (rnd() - 0.5) * P * 0.4;
            cy += (rnd() - 0.5) * P * 0.4;
            ctx.lineTo(cx, cy);
          }
          ctx.stroke();
        }
      }
  } else if (map.tema === 'taverna') {
    const rowH = P / 2;
    for (let r = 0; r < map.h * 2; r++) {
      let x = -rnd() * P * 2;
      while (x < W) {
        const len = P * (1.6 + rnd() * 2.4);
        ctx.fillStyle = shade(look.base, (rnd() - 0.5) * 0.16);
        ctx.fillRect(x, r * rowH, len, rowH);
        ctx.strokeStyle = 'rgba(60,36,16,.55)';
        ctx.lineWidth = Math.max(1, P * 0.03);
        ctx.strokeRect(x, r * rowH, len, rowH);
        ctx.strokeStyle = 'rgba(70,44,20,.18)';
        ctx.lineWidth = Math.max(0.6, P * 0.015);
        for (let g = 0; g < 2; g++) {
          const gy = r * rowH + rowH * (0.3 + g * 0.35 + (rnd() - 0.5) * 0.1);
          ctx.beginPath();
          ctx.moveTo(x + 2, gy);
          ctx.bezierCurveTo(x + len * 0.3, gy + (rnd() - 0.5) * rowH * 0.4, x + len * 0.7, gy + (rnd() - 0.5) * rowH * 0.4, x + len - 2, gy);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(40,26,12,.55)';
        ctx.fillRect(x + P * 0.12, r * rowH + rowH / 2 - 1, 2, 2);
        ctx.fillRect(x + len - P * 0.12, r * rowH + rowH / 2 - 1, 2, 2);
        x += len;
      }
    }
  } else if (map.tema === 'bosco' || map.tema === 'strada') {
    for (let i = 0; i < map.w * map.h * 1.6; i++) {
      ctx.fillStyle = `rgba(${70 + rnd() * 40},${90 + rnd() * 40},${40 + rnd() * 20},${0.08 + rnd() * 0.14})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * W, rnd() * H, P * (0.2 + rnd() * 0.5), P * (0.12 + rnd() * 0.3), rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    let top = 0,
      bottom = 0;
    if (map.tema === 'strada') {
      const mid = H / 2,
        half = Math.max(P, H * 0.16),
        edge = k => Math.sin(k / W * 9 + 1.3) * P * 0.18 + Math.sin(k / W * 23) * P * 0.08;
      top = mid - half;
      bottom = mid + half;
      ctx.fillStyle = '#c4aa7c';
      ctx.beginPath();
      ctx.moveTo(0, top + edge(0));
      for (let k = 0; k <= W; k += P / 4) ctx.lineTo(k, top + edge(k));
      for (let k = W; k >= 0; k -= P / 4) ctx.lineTo(k, bottom - edge(k + 40));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(80,58,30,.45)';
      ctx.lineWidth = Math.max(1, P * 0.035);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(90,64,34,.28)';
      ctx.lineWidth = Math.max(1, P * 0.05);
      [mid - half * 0.45, mid + half * 0.45].forEach(ry => {
        ctx.beginPath();
        for (let k = 0; k <= W; k += P / 3) ctx[k ? 'lineTo' : 'moveTo'](k, ry + Math.sin(k / P) * P * 0.04);
        ctx.stroke();
      });
      ctx.strokeStyle = 'rgba(60,44,26,.32)';
      ctx.lineWidth = Math.max(0.6, P * 0.02);
      for (let i = 0; i < map.w * 5; i++) {
        const cx = rnd() * W,
          cy = top + P * 0.25 + rnd() * (bottom - top - P * 0.5);
        ctx.beginPath();
        ctx.ellipse(cx, cy, P * (0.08 + rnd() * 0.08), P * (0.06 + rnd() * 0.05), rnd() * 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(52,62,30,.55)';
    ctx.lineWidth = Math.max(0.7, P * 0.025);
    for (let i = 0; i < map.w * map.h * (map.tema === 'bosco' ? 1.4 : 0.8); i++) {
      const cx = rnd() * W,
        cy = rnd() * H;
      if (map.tema === 'strada' && cy > top - P * 0.2 && cy < bottom + P * 0.2) continue;
      const len = P * (0.08 + rnd() * 0.1);
      ctx.beginPath();
      ctx.moveTo(cx - len * 0.6, cy - len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + len * 0.6, cy - len);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - len * 1.2);
      ctx.stroke();
    }
    if (map.tema === 'bosco')
      for (let i = 0; i < map.w * map.h * 0.25; i++) {
        ctx.fillStyle = `rgba(${150 + rnd() * 60},${90 + rnd() * 40},40,${0.25 + rnd() * 0.2})`;
        ctx.beginPath();
        ctx.ellipse(rnd() * W, rnd() * H, P * 0.06, P * 0.035, rnd() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
  } else if (map.tema === 'tempio') {
    for (let y = 0; y < map.h; y++)
      for (let x = 0; x < map.w; x++) {
        ctx.fillStyle = (x + y) % 2 ? shade(look.base, -0.07 + (rnd() - 0.5) * 0.04) : shade(look.base, 0.03 + (rnd() - 0.5) * 0.04);
        ctx.fillRect(x * P, y * P, P, P);
      }
    ctx.strokeStyle = 'rgba(90,78,56,.2)';
    ctx.lineWidth = Math.max(0.7, P * 0.02);
    for (let i = 0; i < map.w * map.h * 0.35; i++) {
      const sx = rnd() * W,
        sy = rnd() * H;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx + (rnd() - 0.5) * P, sy + (rnd() - 0.5) * P, sx + (rnd() - 0.5) * P * 2, sy + (rnd() - 0.5) * P * 2, sx + (rnd() - 0.5) * P * 2.5, sy + (rnd() - 0.5) * P * 2.5);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(176,128,40,.55)';
    ctx.lineWidth = Math.max(1, P * 0.05);
    ctx.strokeRect(P * 0.25, P * 0.25, W - P * 0.5, H - P * 0.5);
  } else {
    /* grotta */
    for (let i = 0; i < map.w * map.h * 0.5; i++) {
      const cx = rnd() * W,
        cy = rnd() * H,
        r = P * (0.6 + rnd() * 1.8),
        g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r),
        dark = rnd() < 0.6;
      g.addColorStop(0, dark ? 'rgba(60,42,24,.22)' : 'rgba(255,240,205,.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.strokeStyle = 'rgba(58,42,26,.22)';
    ctx.lineWidth = Math.max(0.8, P * 0.025);
    for (let i = 0; i < Math.max(4, (map.w * map.h) / 18); i++) {
      const cx = rnd() * W,
        cy = rnd() * H,
        r = P * (0.8 + rnd() * 1.6),
        n = 14;
      ctx.beginPath();
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2,
          rr = r * (0.75 + 0.25 * Math.sin(a * 3 + i));
        ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.7);
      }
      ctx.stroke();
    }
    for (let i = 0; i < map.w * map.h * 2; i++) {
      ctx.fillStyle = `rgba(40,28,16,${0.15 + rnd() * 0.25})`;
      ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * P * 0.05, 1 + rnd() * P * 0.05);
    }
  }
  /* grana della carta, macchie e bordi bruniti */
  for (let i = 0; i < map.w * map.h * 4; i++) {
    ctx.fillStyle = `rgba(70,45,20,${rnd() * 0.07})`;
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  for (let i = 0; i < 3; i++) {
    const cx = rnd() * W,
      cy = rnd() * H,
      r = P * (1 + rnd() * 2),
      g = ctx.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    g.addColorStop(0, 'rgba(120,80,30,.05)');
    g.addColorStop(0.9, 'rgba(110,70,25,.12)');
    g.addColorStop(1, 'rgba(110,70,25,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.hypot(W, H) * 0.56);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(70,40,12,.5)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);
}

/* ================= ostacoli ed elementi scenici ================= */
function paintElement(ctx, item, P, rnd) {
  const rx = item.x * P,
    ry = item.y * P,
    rw = item.w * P,
    rh = item.h * P,
    lw = Math.max(1, P * 0.04);
  ctx.save();
  if (item.tipo === 'muro') {
    ctx.fillStyle = '#30261b';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.strokeStyle = 'rgba(217,164,65,.17)';
    ctx.lineWidth = Math.max(0.8, P * 0.025);
    for (let k = -rh; k < rw + rh; k += P / 4) {
      ctx.beginPath();
      ctx.moveTo(rx + k, ry);
      ctx.lineTo(rx + k - rh, ry + rh);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = '#140e08';
    ctx.lineWidth = lw * 1.4;
    ctx.strokeRect(rx + lw / 2, ry + lw / 2, rw - lw, rh - lw);
    ctx.strokeStyle = 'rgba(240,207,134,.3)';
    ctx.lineWidth = Math.max(0.8, P * 0.02);
    ctx.strokeRect(rx + lw * 1.6, ry + lw * 1.6, rw - lw * 3.2, rh - lw * 3.2);
  } else if (item.tipo === 'porta') {
    const horizontal = item.w >= item.h,
      inset = P * 0.08;
    ctx.fillStyle = 'rgba(48,38,27,.85)';
    if (horizontal) {
      ctx.fillRect(rx, ry + rh * 0.38, P * 0.12, rh * 0.24);
      ctx.fillRect(rx + rw - P * 0.12, ry + rh * 0.38, P * 0.12, rh * 0.24);
    } else {
      ctx.fillRect(rx + rw * 0.38, ry, rw * 0.24, P * 0.12);
      ctx.fillRect(rx + rw * 0.38, ry + rh - P * 0.12, rw * 0.24, P * 0.12);
    }
    const dx = horizontal ? rx + inset + P * 0.06 : rx + rw * 0.3,
      dy = horizontal ? ry + rh * 0.3 : ry + inset + P * 0.06,
      dw = horizontal ? rw - 2 * inset - P * 0.12 : rw * 0.4,
      dh = horizontal ? rh * 0.4 : rh - 2 * inset - P * 0.12;
    ctx.fillStyle = '#7b5331';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw;
    ctx.strokeRect(dx, dy, dw, dh);
    ctx.strokeStyle = 'rgba(30,18,8,.45)';
    ctx.lineWidth = Math.max(0.6, P * 0.02);
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      if (horizontal) {
        ctx.moveTo(dx + (dw * k) / 4, dy);
        ctx.lineTo(dx + (dw * k) / 4, dy + dh);
      } else {
        ctx.moveTo(dx, dy + (dh * k) / 4);
        ctx.lineTo(dx + dw, dy + (dh * k) / 4);
      }
      ctx.stroke();
    }
    ctx.fillStyle = GOLD;
    ctx.beginPath();
    ctx.arc(horizontal ? dx + dw * 0.85 : dx + dw / 2, horizontal ? dy + dh / 2 : dy + dh * 0.85, Math.max(1.5, P * 0.05), 0, Math.PI * 2);
    ctx.fill();
  } else if (item.tipo === 'copertura') {
    for (let y = 0; y < item.h; y++)
      for (let x = 0; x < item.w; x++) {
        const cx = rx + x * P + P * 0.13,
          cy = ry + y * P + P * 0.13,
          s = P * 0.74;
        ctx.fillStyle = shade('#8d6b43', (rnd() - 0.5) * 0.1);
        ctx.fillRect(cx, cy, s, s);
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw;
        ctx.strokeRect(cx, cy, s, s);
        ctx.strokeStyle = 'rgba(43,33,24,.55)';
        ctx.lineWidth = Math.max(0.7, P * 0.025);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + s, cy + s);
        ctx.moveTo(cx + s, cy);
        ctx.lineTo(cx, cy + s);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,236,196,.25)';
        ctx.beginPath();
        ctx.moveTo(cx + 1.5, cy + s - 1.5);
        ctx.lineTo(cx + 1.5, cy + 1.5);
        ctx.lineTo(cx + s - 1.5, cy + 1.5);
        ctx.stroke();
      }
  } else if (item.tipo === 'acqua') {
    roundRect(ctx, rx + 1, ry + 1, rw - 2, rh - 2, Math.min(rw, rh) * 0.22);
    const g = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
    g.addColorStop(0, 'rgba(64,112,128,.7)');
    g.addColorStop(1, 'rgba(40,82,100,.75)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(26,46,56,.75)';
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(226,238,232,.5)';
    ctx.lineWidth = Math.max(0.7, P * 0.03);
    for (let y = 0; y < item.h * 2; y++) {
      const wy = ry + (y + 0.5) * (P / 2),
        phase = rnd() * 6;
      ctx.beginPath();
      for (let k = 0; k <= rw; k += P / 8) ctx[k ? 'lineTo' : 'moveTo'](rx + k, wy + Math.sin(k / (P * 0.18) + phase) * P * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  } else if (item.tipo === 'fuoco') {
    for (let y = 0; y < item.h; y++)
      for (let x = 0; x < item.w; x++) {
        const cx = rx + (x + 0.5) * P,
          cy = ry + (y + 0.5) * P,
          glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, P * 0.7);
        glow.addColorStop(0, 'rgba(255,170,60,.55)');
        glow.addColorStop(1, 'rgba(255,120,30,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(cx - P * 0.7, cy - P * 0.7, P * 1.4, P * 1.4);
        const flame = (scale, color) => {
          ctx.beginPath();
          ctx.moveTo(cx, cy - P * 0.36 * scale);
          ctx.bezierCurveTo(cx + P * 0.26 * scale, cy - P * 0.05 * scale, cx + P * 0.24 * scale, cy + P * 0.3 * scale, cx, cy + P * 0.3 * scale);
          ctx.bezierCurveTo(cx - P * 0.24 * scale, cy + P * 0.3 * scale, cx - P * 0.26 * scale, cy - P * 0.05 * scale, cx, cy - P * 0.36 * scale);
          ctx.fillStyle = color;
          ctx.fill();
        };
        flame(1 + (rnd() - 0.5) * 0.15, '#c4523f');
        flame(0.62, GOLD);
        flame(0.3, '#fff0c0');
        ctx.strokeStyle = 'rgba(43,33,24,.6)';
        ctx.lineWidth = Math.max(0.6, P * 0.02);
        ctx.beginPath();
        ctx.moveTo(cx - P * 0.3, cy + P * 0.34);
        ctx.lineTo(cx + P * 0.3, cy + P * 0.26);
        ctx.moveTo(cx - P * 0.28, cy + P * 0.26);
        ctx.lineTo(cx + P * 0.28, cy + P * 0.36);
        ctx.stroke();
      }
  } else if (item.tipo === 'altare') {
    const inset = P * 0.1,
      g = ctx.createLinearGradient(rx, ry, rx, ry + rh);
    g.addColorStop(0, '#b0a48c');
    g.addColorStop(1, '#7f7461');
    ctx.fillStyle = g;
    ctx.fillRect(rx + inset, ry + inset, rw - inset * 2, rh - inset * 2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = lw;
    ctx.strokeRect(rx + inset, ry + inset, rw - inset * 2, rh - inset * 2);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = Math.max(1, P * 0.035);
    ctx.strokeRect(rx + inset * 1.8, ry + inset * 1.8, rw - inset * 3.6, rh - inset * 3.6);
    ctx.fillStyle = GOLD;
    ctx.font = `600 ${Math.max(8, Math.round(Math.min(rw, rh) * 0.42))}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✶', rx + rw / 2, ry + rh / 2);
    [rx + inset * 2.6, rx + rw - inset * 2.6].forEach(cx => {
      ctx.fillStyle = '#efe4c8';
      ctx.fillRect(cx - P * 0.03, ry + inset * 2, P * 0.06, P * 0.14);
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.arc(cx, ry + inset * 1.8, Math.max(1.2, P * 0.035), 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}
function paintLabel(ctx, item, P) {
  if (!item.label) return;
  const size = Math.max(9, Math.round(P * 0.3));
  ctx.save();
  ctx.font = `600 ${size}px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cx = (item.x + item.w / 2) * P,
    cy = (item.y + item.h / 2) * P + (item.tipo === 'altare' ? P * 0.42 : 0);
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size * 0.32);
  ctx.strokeStyle = PARCH;
  ctx.strokeText(item.label, cx, cy, Math.max(P * 2, item.w * P));
  ctx.fillStyle = INK;
  ctx.fillText(item.label, cx, cy, Math.max(P * 2, item.w * P));
  ctx.restore();
}
/* livello statico (pavimento + elementi) disegnato una volta e riusato finché la mappa non cambia */
function staticLayer(map) {
  const key = [map.id, map.tema, map.w, map.h, JSON.stringify(map.el)].join('|');
  if (staticCache.key === key && staticCache.canvas) return staticCache.canvas;
  const P = Math.max(16, Math.min(48, Math.floor(1600 / Math.max(map.w, map.h)))),
    canvas = staticCache.canvas || document.createElement('canvas');
  canvas.width = map.w * P;
  canvas.height = map.h * P;
  const ctx = canvas.getContext('2d'),
    rnd = seeded(map.id + map.tema);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  paintFloor(ctx, map, P, rnd);
  const order = ['acqua', 'fuoco', 'copertura', 'altare', 'muro', 'porta'];
  [...map.el].sort((a, b) => order.indexOf(a.tipo) - order.indexOf(b.tipo)).forEach(item => paintElement(ctx, item, P, rnd));
  map.el.forEach(item => paintLabel(ctx, item, P));
  staticCache.key = key;
  staticCache.canvas = canvas;
  return canvas;
}

/* ================= vista: dimensioni, zoom, coordinate ================= */
const canvasEl = () => $('#mcv');
function boxSize() {
  const box = $('#mbox');
  return box ? { w: box.clientWidth, h: box.clientHeight } : { w: 0, h: 0 };
}
const LABEL_MARGIN = 0.9;
function fitView(map) {
  const { w, h } = boxSize();
  if (!w || !h) return false;
  const s = Math.max(4, Math.min((w - 10) / (map.w + LABEL_MARGIN + 0.3), (h - 10) / (map.h + LABEL_MARGIN + 0.3)));
  view.s = view.fit = s;
  view.ox = (w - (map.w + LABEL_MARGIN) * s) / 2 + LABEL_MARGIN * s;
  view.oy = (h - (map.h + LABEL_MARGIN) * s) / 2 + LABEL_MARGIN * s;
  view.mapId = map.id;
  return true;
}
const toWorld = (px, py) => ({ x: (px - view.ox) / view.s, y: (py - view.oy) / view.s });
function zoomAt(px, py, factor) {
  const world = toWorld(px, py),
    s = Math.max(Math.min(4, view.fit * 0.5), Math.min(140, view.s * factor));
  view.s = s;
  view.ox = px - world.x * s;
  view.oy = py - world.y * s;
  scheduleDraw();
}
function localPoint(event) {
  const rect = canvasEl().getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}
/* centro di un quadretto in coordinate dello schermo (client), utile ai test e alle scorciatoie */
function mapCellCenter(x, y) {
  const rect = canvasEl().getBoundingClientRect();
  return { x: rect.left + view.ox + (x + 0.5) * view.s, y: rect.top + view.oy + (y + 0.5) * view.s };
}
function hitToken(map, world) {
  const cx = Math.floor(world.x),
    cy = Math.floor(world.y);
  for (let i = map.tk.length - 1; i >= 0; i--) {
    const tok = map.tk[i];
    if (!tokenVisible(map, tok)) continue;
    if (cx >= tok.x && cx < tok.x + tok.dim && cy >= tok.y && cy < tok.y + tok.dim) return tok;
  }
  return null;
}
const panelVisible = () => document.body.dataset.v === 'play' && !!$('#mpan') && !$('#mpan').hidden;
function scheduleDraw() {
  if (drawQueued) return;
  drawQueued = requestAnimationFrame(() => {
    drawQueued = 0;
    drawMap();
  });
}

/* ================= disegno dinamico ================= */
function activeToken(map) {
  if (Core.game.remote) return map.tk.find(tok => tok.id === Core.game.tracker.turnTk) || null;
  if (!Engine.combatLive()) return null;
  const active = Engine.currentCombatant();
  if (!active) return null;
  return (
    map.tk.find(tok =>
      active.isPg ? Engine.mapTokenPg(tok) === active.pgIdx : tok.fz !== 'pg' && Engine.isSameFoe(Core.normText(tok.nome), Core.normText(active.name))
    ) || null
  );
}
function reachFor(map, tok) {
  const speed = Math.floor(Engine.mapTokenSpeed(tok) / Engine.MAP_CELL_M),
    key = [map.id, map.rev, tok.id, tok.x, tok.y, speed, map.dg, Core.game.pl.map(p => p.pf + p.cond.join()).join('|')].join(':');
  if (reachCache.key !== key) {
    reachCache = {
      key,
      cost: Engine.mapReach(map, tok, speed * 2),
      terrain: Engine.mapTerrain(map),
      occ: Engine.mapOccupancy(map, tok.id),
      speed
    };
  }
  return reachCache;
}
function drawToken(ctx, map, tok, sx, sy, opts) {
  const s = view.s,
    r = Math.max(4, s * 0.42 * tok.dim),
    look = FACTION_LOOK[tok.fz] || FACTION_LOOK.nemico,
    hp = Engine.mapTokenHp(tok),
    grey = hp.dead || hp.down;
  ctx.save();
  if (opts.ghost) ctx.globalAlpha = 0.35;
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath();
  ctx.ellipse(sx + r * 0.08, sy + r * 0.16, r, r * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();
  if (opts.turn) {
    ctx.strokeStyle = GOLD2;
    ctx.lineWidth = Math.max(2, s * 0.06);
    ctx.beginPath();
    ctx.arc(sx, sy, r + Math.max(3, s * 0.1), 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217,164,65,.45)';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    ctx.arc(sx, sy, r + Math.max(6, s * 0.18), 0, Math.PI * 2);
    ctx.stroke();
  }
  const g = ctx.createRadialGradient(sx - r * 0.35, sy - r * 0.4, r * 0.1, sx, sy, r);
  g.addColorStop(0, grey ? '#b5b0a5' : look.from);
  g.addColorStop(1, grey ? '#5d5850' : look.to);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, s * 0.05);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,205,.35)';
  ctx.lineWidth = Math.max(1, s * 0.02);
  ctx.beginPath();
  ctx.arc(sx, sy, r * 0.82, Math.PI * 1.05, Math.PI * 1.75);
  ctx.stroke();
  if (r >= 8) {
    ctx.fillStyle = grey ? '#1d1a16' : look.text;
    ctx.font = `700 ${Math.round(r * (initials(tok.nome).length > 2 ? 0.62 : 0.78))}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(tok.nome), sx, sy + r * 0.04);
    const br = Math.max(5, r * 0.36),
      bx = sx + r * 0.72,
      by = sy - r * 0.72;
    ctx.fillStyle = '#1a140d';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = tok.fz === 'nemico' ? '#f0b3a8' : tok.fz === 'alleato' ? '#9fdcc4' : GOLD2;
    ctx.font = `700 ${Math.round(br * 1.25)}px ${SANS}`;
    ctx.fillText(look.glyph, bx, by + br * 0.06);
  }
  if (grey) {
    ctx.strokeStyle = hp.dead ? '#8c342b' : 'rgba(43,33,24,.85)';
    ctx.lineWidth = Math.max(2, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.7, sy - r * 0.7);
    ctx.lineTo(sx + r * 0.7, sy + r * 0.7);
    if (hp.dead) {
      ctx.moveTo(sx + r * 0.7, sy - r * 0.7);
      ctx.lineTo(sx - r * 0.7, sy + r * 0.7);
    }
    ctx.stroke();
  }
  /* barra PF in miniatura: esatta per i personaggi, stimata (dalle note del quaderno) per gli altri */
  const bw = r * 1.6,
    bh = Math.max(3, s * 0.09),
    bx = sx - bw / 2,
    by = sy + r + Math.max(2, s * 0.05);
  ctx.fillStyle = 'rgba(20,14,8,.85)';
  ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
  const ratio = Math.max(0, Math.min(1, hp.r));
  ctx.fillStyle = hp.known || hp.est ? (ratio > 0.5 ? '#5fa38a' : ratio > 0.25 ? GOLD : '#c9604f') : 'rgba(152,153,143,.6)';
  ctx.fillRect(bx, by, bw * ratio, bh);
  if (!hp.known) {
    ctx.strokeStyle = 'rgba(20,14,8,.6)';
    ctx.lineWidth = 1;
    for (let k = bh; k < bw; k += bh * 1.4) {
      ctx.beginPath();
      ctx.moveTo(bx + k, by);
      ctx.lineTo(bx + k - bh, by + bh);
      ctx.stroke();
    }
  }
  if (opts.sel) {
    ctx.setLineDash([Math.max(3, s * 0.12), Math.max(2, s * 0.08)]);
    ctx.strokeStyle = GOLD2;
    ctx.lineWidth = Math.max(1.5, s * 0.045);
    ctx.beginPath();
    ctx.arc(sx, sy, r + Math.max(2, s * 0.06), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (s >= 30 && !opts.ghost) {
    ctx.font = `600 ${Math.round(Math.min(13, s * 0.27))}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const ty = by + bh + 2,
      label = tok.nome.length > 16 ? tok.nome.slice(0, 15) + '…' : tok.nome;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20,14,8,.85)';
    ctx.strokeText(label, sx, ty);
    ctx.fillStyle = '#f3e6c6';
    ctx.fillText(label, sx, ty);
  }
  ctx.restore();
}
function pill(ctx, text, x, y, color) {
  ctx.save();
  ctx.font = `600 12px ${SANS}`;
  const w = ctx.measureText(text).width + 14,
    h = 22;
  let px = x + 12,
    py = y - h - 8;
  const cw = canvasEl().clientWidth;
  if (px + w > cw - 4) px = x - w - 12;
  if (py < 4) py = y + 12;
  roundRect(ctx, px, py, w, h, 6);
  ctx.fillStyle = 'rgba(18,14,10,.92)';
  ctx.fill();
  ctx.strokeStyle = color || GOLD;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color || GOLD2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, px + 7, py + h / 2 + 0.5);
  ctx.restore();
}
function fillCells(ctx, map, cells, fill, stroke) {
  const s = view.s;
  ctx.fillStyle = fill;
  for (const i of cells) ctx.fillRect(view.ox + (i % map.w) * s, view.oy + Math.floor(i / map.w) * s, s, s);
  if (stroke && s >= 10) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    for (const i of cells) ctx.strokeRect(view.ox + (i % map.w) * s + 0.5, view.oy + Math.floor(i / map.w) * s + 0.5, s - 1, s - 1);
  }
}
function drawMap() {
  const map = Core.game.map,
    canvas = canvasEl();
  if (!map || !canvas || !panelVisible()) return;
  const { w: cw, h: ch } = boxSize();
  if (!cw || !ch) return;
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  if (view.mapId !== map.id) {
    selected = '';
    measure = null;
    fitView(map);
  }
  const ctx = canvas.getContext('2d'),
    s = view.s,
    W = map.w * s,
    H = map.h * s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const bg = ctx.createRadialGradient(cw / 2, ch / 2, 10, cw / 2, ch / 2, Math.max(cw, ch) * 0.8);
  bg.addColorStop(0, '#1e1913');
  bg.addColorStop(1, '#0a0c0e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cw, ch);
  /* pergamena con ombra sul tavolo */
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.65)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#3a2c1c';
  ctx.fillRect(view.ox, view.oy, W, H);
  ctx.restore();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(staticLayer(map), view.ox, view.oy, W, H);
  /* griglia da 1,5 m, linee più marcate ogni 5 quadretti (7,5 m) */
  if (s >= 5) {
    for (let k = 0; k <= map.w; k++) {
      ctx.strokeStyle = k % 5 ? 'rgba(43,33,24,.26)' : 'rgba(43,33,24,.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(view.ox + k * s) + 0.5, view.oy);
      ctx.lineTo(Math.round(view.ox + k * s) + 0.5, view.oy + H);
      ctx.stroke();
    }
    for (let k = 0; k <= map.h; k++) {
      ctx.strokeStyle = k % 5 ? 'rgba(43,33,24,.26)' : 'rgba(43,33,24,.5)';
      ctx.beginPath();
      ctx.moveTo(view.ox, Math.round(view.oy + k * s) + 0.5);
      ctx.lineTo(view.ox + W, Math.round(view.oy + k * s) + 0.5);
      ctx.stroke();
    }
  }
  /* cornice d'oro */
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.strokeRect(view.ox - 3, view.oy - 3, W + 6, H + 6);
  ctx.strokeStyle = 'rgba(217,164,65,.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(view.ox - 6.5, view.oy - 6.5, W + 13, H + 13);
  /* coordinate (le stesse dei tag: x verso est, y verso sud, da 0) */
  const step = s >= 16 ? 1 : s >= 8 ? 2 : 5;
  ctx.font = `600 ${Math.round(Math.max(9, Math.min(13, s * 0.34)))}px ${SANS}`;
  ctx.fillStyle = '#c9b27a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = 0; x < map.w; x += step) ctx.fillText(String(x), view.ox + (x + 0.5) * s, view.oy - Math.max(14, s * 0.45));
  ctx.textAlign = 'right';
  for (let y = 0; y < map.h; y += step) ctx.fillText(String(y), view.ox - Math.max(9, s * 0.3), view.oy + (y + 0.5) * s);
  /* anteprima del movimento: verde entro la velocità, ambra entro lo Scatto */
  const focusTok = drag ? map.tk.find(tok => tok.id === drag.id) : tool === 'move' ? map.tk.find(tok => tok.id === selected) : null;
  if (focusTok) {
    const reach = reachFor(map, focusTok),
      green = [],
      amber = [];
    for (let i = 0; i < reach.cost.length; i++) {
      const c = reach.cost[i];
      if (c > reach.speed * 2 || c === 0) continue;
      if (!Engine.mapCanStand(map, focusTok, i % map.w, Math.floor(i / map.w), reach.terrain, reach.occ)) continue;
      (c <= reach.speed ? green : amber).push(i);
    }
    fillCells(ctx, map, amber, 'rgba(217,164,65,.2)', 'rgba(156,111,34,.4)');
    fillCells(ctx, map, green, 'rgba(95,163,138,.27)', 'rgba(47,104,84,.5)');
  }
  /* area dello strumento di misura */
  if (measure && measure.res) {
    const res = measure.res,
      o = res.origin;
    fillCells(ctx, map, res.cells, 'rgba(201,96,79,.28)', 'rgba(140,52,43,.55)');
    ctx.save();
    ctx.strokeStyle = '#f0b3a8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    if (res.kind === 'linea') {
      ctx.moveTo(view.ox + o.x * s, view.oy + o.y * s);
      ctx.lineTo(view.ox + o.tx * s, view.oy + o.ty * s);
    } else if (res.kind === 'sfera') ctx.arc(view.ox + o.x * s, view.oy + o.y * s, res.squares * s, 0, Math.PI * 2);
    else {
      const len = res.squares * s,
        ex = o.ux * len,
        ey = o.uy * len;
      ctx.moveTo(view.ox + o.x * s, view.oy + o.y * s);
      ctx.lineTo(view.ox + o.x * s + ex - ey / 2, view.oy + o.y * s + ey + ex / 2);
      ctx.lineTo(view.ox + o.x * s + ex + ey / 2, view.oy + o.y * s + ey - ex / 2);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#f0b3a8';
    ctx.beginPath();
    ctx.arc(view.ox + o.x * s, view.oy + o.y * s, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const end = measure.end || { x: o.x * s + view.ox, y: o.y * s + view.oy };
    pill(ctx, res.label, end.x, end.y, '#f0b3a8');
  }
  /* pedine */
  const turnTok = activeToken(map);
  for (const tok of map.tk) {
    if (!tokenVisible(map, tok)) continue;
    if (drag && drag.id === tok.id && drag.moved) {
      drawToken(ctx, map, tok, view.ox + (tok.x + tok.dim / 2) * s, view.oy + (tok.y + tok.dim / 2) * s, { ghost: true });
      continue;
    }
    drawToken(ctx, map, tok, view.ox + (tok.x + tok.dim / 2) * s, view.oy + (tok.y + tok.dim / 2) * s, {
      sel: tok.id === selected,
      turn: turnTok === tok
    });
  }
  if (fogActive(map)) drawFog(ctx, map);
  /* pedina trascinata, quadretto di arrivo e righello in metri */
  if (drag && drag.moved) {
    const tok = map.tk.find(item => item.id === drag.id);
    if (tok) {
      const info = dragInfo(map, tok),
        fromX = view.ox + (tok.x + tok.dim / 2) * s,
        fromY = view.oy + (tok.y + tok.dim / 2) * s,
        toX = view.ox + (drag.tx + tok.dim / 2) * s,
        toY = view.oy + (drag.ty + tok.dim / 2) * s;
      ctx.save();
      ctx.strokeStyle = info.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(view.ox + drag.tx * s + 1, view.oy + drag.ty * s + 1, tok.dim * s - 2, tok.dim * s - 2);
      ctx.strokeStyle = 'rgba(20,14,8,.8)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
      ctx.strokeStyle = info.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      drawToken(ctx, map, tok, drag.px, drag.py, { sel: true });
      pill(ctx, info.short, drag.px, drag.py, info.color);
    }
  }
}
/* nebbia di guerra: nera e opaca per i giocatori, velata e tratteggiata per il Master */
function drawFog(ctx, map) {
  const s = view.s,
    players = !masterView();
  ctx.save();
  ctx.beginPath();
  for (let y = 0; y < map.h; y++) {
    let x = 0;
    while (x < map.w) {
      if (map.fog[y * map.w + x] !== '1') {
        x++;
        continue;
      }
      const start = x;
      while (x < map.w && map.fog[y * map.w + x] === '1') x++;
      ctx.rect(view.ox + start * s - 0.5, view.oy + y * s - 0.5, (x - start) * s + 1, s + 1);
    }
  }
  ctx.fillStyle = players ? '#0d0b09' : 'rgba(12,10,8,.5)';
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = players ? 'rgba(217,164,65,.07)' : 'rgba(217,164,65,.32)';
  ctx.lineWidth = 1;
  const W = map.w * s,
    H = map.h * s,
    gap = Math.max(6, s / 3);
  ctx.beginPath();
  for (let k = -H; k < W; k += gap) {
    ctx.moveTo(view.ox + k, view.oy + H);
    ctx.lineTo(view.ox + k + H, view.oy);
  }
  ctx.stroke();
  ctx.restore();
}
/* esito del trascinamento: distanza in metri, costo del percorso e se resta entro velocità o Scatto */
function dragInfo(map, tok) {
  const reach = reachFor(map, tok),
    straight = Engine.mapSquares(drag.tx - tok.x, drag.ty - tok.y, map.dg),
    free = Engine.mapCanStand(map, tok, drag.tx, drag.ty, reach.terrain, reach.occ),
    cost = reach.cost[drag.ty * map.w + drag.tx],
    reachable = cost <= reach.speed * 2,
    path = reachable ? cost : straight,
    speedM = Engine.mapMeters(reach.speed),
    dashM = Engine.mapMeters(reach.speed * 2);
  let state, color;
  if (!free) {
    state = 'quadretto occupato o bloccato';
    color = '#c9604f';
  } else if (reachable && cost <= reach.speed) {
    state = 'entro la velocità (' + speedM + ')';
    color = '#7fc7a9';
  } else if (reachable) {
    state = 'con Scatto (fino a ' + dashM + ')';
    color = GOLD2;
  } else {
    state = 'oltre lo Scatto (' + dashM + ')';
    color = '#f0b3a8';
  }
  const meters = Engine.mapMeters(path);
  return {
    color,
    free,
    short: `${meters}${reachable && cost !== straight ? ' (percorso)' : ''}`,
    long: `${tok.nome} → (${drag.tx},${drag.ty}): ${meters}${reachable && cost !== straight ? ' di percorso, ' + Engine.mapMeters(straight) + ' in linea' : ''} · ${state}`
  };
}

/* ================= pannello: barra degli strumenti, elenco pedine, stato ================= */
function setStatus(text) {
  if (text === statusText) return;
  statusText = text;
  const el = $('#mstat');
  if (el) el.textContent = text;
}
function defaultStatus() {
  const map = Core.game.map,
    tok = map && map.tk.find(item => item.id === selected);
  if (measure && measure.res)
    return measure.res.label + (measure.res.hit.length ? ' · nell’area: ' + measure.res.hit.join(', ') : ' · nessuna pedina nell’area');
  if (tok && tool === 'move') {
    const hp = Engine.mapTokenHp(tok),
      speed = Engine.mapTokenSpeed(tok);
    return `${tok.nome} (${tok.x},${tok.y})${hp.t ? ' · ' + hp.t : ''} · velocità ${Engine.mapMeters(speed / Engine.MAP_CELL_M)}, Scatto ${Engine.mapMeters((speed * 2) / Engine.MAP_CELL_M)}. Frecce della tastiera per spostarla di un quadretto.`;
  }
  return TOOL_HINTS[tool];
}
function setBadge(on) {
  ['#mapbd', '#mtbd'].forEach(selector => {
    const el = $(selector);
    if (el) el.hidden = !on;
  });
}
function updateTopButton() {
  const button = $('#mapb');
  if (button) button.hidden = !(Core.game.started && Core.game.map);
}
function setExpanded(on) {
  expanded = !!on;
  document.body.classList.toggle('mapx', expanded);
  if (Core.game.map) fitBoxHeight(Core.game.map);
  const button = $('#mexp');
  if (button) {
    button.setAttribute('aria-pressed', String(expanded));
    button.textContent = expanded ? '⤡' : '⤢';
    button.setAttribute('aria-label', expanded ? 'Riduci la mappa' : 'Espandi la mappa');
    button.title = expanded ? 'Riduci la mappa' : 'Espandi la mappa';
  }
  view.mapId = '';
  scheduleDraw();
}
function selectAsideTab(tab) {
  $$('aside [data-p]').forEach(elem => (elem.hidden = elem.dataset.p !== tab));
  $$('[data-t]').forEach(elem => elem.setAttribute('aria-selected', String(elem.dataset.t === tab)));
}
const mapTabSelected = () => $('[data-t="m"]')?.getAttribute('aria-selected') === 'true';
/* chi riceve il fuoco quando il cassetto della mappa si chiude: il comando VISIBILE che apre la mappa (Fase 11E).
   #mapb resta nel DOM solo come stato ed è sempre nascosto: non deve mai riceverlo. */
const shownControl = elem => !!elem && elem.isConnected && !elem.closest('[hidden]') && elem.getClientRects().length > 0;
const mapOpener = opener =>
  [opener, $('#mtab [data-mt="mappa"]'), $('#cbn [data-vsmap]'), $('#sbt'), $('#cmenu')].find(
    elem => shownControl(elem) && elem.id !== 'mapb'
  ) || null;
/* apre il pannello della mappa: scheda "Mappa" e, sotto gli 860 px, il cassetto laterale */
function mapOpen(fromUser, opener) {
  selectAsideTab('m');
  lastTab = 'm';
  if (fromUser) userClosed = false;
  setBadge(false);
  if (mobileQuery.matches && UI.Drawer.current !== 'sb') UI.Drawer.open('sb', mapOpener(opener));
  renderMap();
}
/* il programma segnala una novità: 'new' = mappa nuova, 'combat' = inizia uno scontro, '' = solo ridisegno */
function mapNotify(kind) {
  updateTopButton();
  if (!kind || !Core.game.map) {
    if (panelVisible()) renderMap();
    return;
  }
  if (kind === 'new') view.mapId = '';
  const shown = mapTabSelected() && (!mobileQuery.matches || UI.Drawer.current === 'sb');
  if (document.body.dataset.v !== 'play' || userClosed) {
    if (!shown) setBadge(true);
    renderMap();
    return;
  }
  if (shown) renderMap();
  else mapOpen(false);
}
/* cambio di scheda nella barra laterale (clic dell'utente) */
function mapOnTab(tab) {
  if (tab === 'm') {
    userClosed = false;
    setBadge(false);
    lastTab = 'm';
    renderMap();
    return;
  }
  if (lastTab === 'm' && Core.game.map) userClosed = true;
  lastTab = tab;
  if (expanded) setExpanded(false);
}
/* il cassetto mobile si chiude mentre mostra la mappa: conta come chiusura manuale */
function mapOnDrawerClose() {
  if (mobileQuery.matches && mapTabSelected() && Core.game.map) userClosed = true;
  if (expanded) setExpanded(false);
}
function tokenRows(map) {
  if (!map.tk.length) return '<small>Nessuna pedina. Aggiungine una qui sotto oppure metti sulla mappa i personaggi.</small>';
  const master = masterView();
  return map.tk
    .filter(tok => tokenVisible(map, tok))
    .map(tok => {
      const options = Object.entries({ pg: 'PG', alleato: 'Alleato', nemico: 'Nemico' })
        .map(([key, label]) => `<option value="${key}"${key === tok.fz ? ' selected' : ''}>${label}</option>`)
        .join('');
      return `<div class="mtk${tok.id === selected ? ' on' : ''}"><button class="mtc mf-${tok.fz}" data-msel="${escapeHtml(tok.id)}" aria-label="Seleziona ${escapeHtml(tok.nome)} sulla mappa" title="Seleziona">${escapeHtml(initials(tok.nome))}</button><input data-mtn="${escapeHtml(tok.id)}" value="${escapeHtml(tok.nome)}" maxlength="40" aria-label="Nome della pedina"><select data-mtz="${escapeHtml(tok.id)}" aria-label="Fazione di ${escapeHtml(tok.nome)}">${options}</select>${master && tok.fz !== 'pg' ? `<input class="mtpf" data-mtpf="${escapeHtml(tok.id)}" value="${tok.pf != null && tok.pfmax ? tok.pf + '/' + tok.pfmax : ''}" maxlength="9" placeholder="PF" inputmode="numeric" aria-label="Punti ferita di ${escapeHtml(tok.nome)} (attuali/massimi)" title="PF attuali/massimi, es. 7/11">` : ''}${master && fogActive(map) && Engine.mapTokenHidden(map, tok) ? '<small title="Sotto la nebbia: i giocatori non la vedono">🌫</small>' : ''}<small>${tok.x},${tok.y}</small><button class="cd solo-master" data-mtdel="${escapeHtml(tok.id)}" aria-label="Rimuovi ${escapeHtml(tok.nome)} dalla mappa">×</button></div>`;
    })
    .join('');
}
function fillSelect(selector, entries, value) {
  const el = $(selector);
  if (!el) return;
  if (!el.options.length) el.innerHTML = entries.map(([key, label]) => `<option value="${key}">${escapeHtml(label)}</option>`).join('');
  if (value != null && document.activeElement !== el) el.value = value;
}
/* aggiorna il pannello (elenco pedine, opzioni) e ridisegna */
function renderMap() {
  updateTopButton();
  const panel = $('#mpan');
  if (!panel) return;
  const map = Core.game.map;
  if (map && !map.tk.some(tok => tok.id === selected)) selected = '';
  fillSelect('#mntema', Object.entries(Engine.MAP_THEMES), null);
  fillSelect('#mptype', Object.entries(Engine.MAP_ELEMENTS).map(([key, info]) => [key, info.nome]), paintType);
  $('#mempty').hidden = !!map;
  $('#mmain').hidden = !map;
  if (!map) {
    setStatus('');
    return;
  }
  fillSelect('#mtheme', Object.entries(Engine.MAP_THEMES), map.tema);
  const wEl = $('#mw'),
    hEl = $('#mh'),
    diagEl = $('#mdiag');
  if (document.activeElement !== wEl) wEl.value = map.w;
  if (document.activeElement !== hEl) hEl.value = map.h;
  if (document.activeElement !== diagEl) diagEl.value = String(map.dg);
  const list = $('#mtoks');
  if (list.contains(document.activeElement)) listDirty = true;
  else {
    listDirty = false;
    list.innerHTML = tokenRows(map);
  }
  renderInitiativeStrip();
  fitBoxHeight(map);
  if (EDIT_TOOLS.includes(tool) && (!masterView() || (tool === 'nebbia' && !UI.regiaFog()))) tool = 'move';
  $$('[data-mtool]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mtool === tool)));
  $('#mpaint').hidden = tool !== 'disegna';
  $('#mfogp').hidden = tool !== 'nebbia';
  $('#mfogn').textContent = map.fog ? `${Engine.mapFogCount(map)} quadretti coperti su ${map.w * map.h}` : 'Nessuna area coperta';
  if (!drag) setStatus(defaultStatus());
  scheduleDraw();
}
/* Fase 5 · barra d'iniziativa orizzontale in cima alla mappa (il CSS la mostra sui telefoni): turni in fila,
   quello in corso evidenziato, e «Fine turno» quando tocca al personaggio di questo dispositivo */
function initiativeStripHtml() {
  const game = Core.game;
  let rows, live, round;
  if (game.remote) {
    const tracker = game.tracker;
    if (!tracker || !tracker.active) return '';
    live = !tracker.pending;
    round = tracker.round;
    rows = tracker.list.map(item => ({ name: item.name, init: item.init, on: item.on, down: item.down }));
  } else {
    const combat = game.combat;
    if (!game.started || !combat.active || (!combat.order.length && !combat.initiativePending)) return '';
    live = Engine.combatLive();
    round = combat.round;
    rows = combat.order
      .map((combatant, i) => ({
        name: combatant.name,
        init: combatant.init,
        on: live && i === combat.turnIdx,
        down: combatant.isPg && (game.pl[combatant.pgIdx]?.pf === 0 || game.pl[combatant.pgIdx]?.mF >= 3)
      }))
      .concat(Engine.initiativeWaiting().map(pg => ({ name: Core.pgName(pg), init: null })));
  }
  const active = !game.remote && live ? Engine.currentCombatant() : null,
    idle = !UI.busy && !Engine.rolling && !game.pend.length,
    mine = active && !Engine.isAutoTurn(active) && active.isPg && game.cur === active.pgIdx && !Engine.reactMode && !UI.busy;
  return `<b class="mib">${live ? 'R' + round : 'Iniziativa'}</b><ol class="mio">${rows
    .map(
      row =>
        `<li class="${row.on ? 'on' : ''}${row.down ? ' dn' : ''}"${row.on ? ' aria-current="true"' : ''}><i>${row.init ?? '–'}</i>${escapeHtml(row.name)}</li>`
    )
    .join('')}</ol>${mine ? `<button type="button" class="pri" data-endturn${idle ? '' : ' disabled'}>Fine turno</button>` : ''}`;
}
function renderInitiativeStrip() {
  const box = $('#minit');
  if (!box) return;
  const html = initiativeStripHtml();
  box.hidden = !html;
  if (box.dataset.h === html) return;
  box.dataset.h = html;
  box.innerHTML = html;
  box.querySelector('li.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
/* altezza del riquadro proporzionata alla mappa (nella vista espansa decide il CSS) */
function fitBoxHeight(map) {
  const box = $('#mbox');
  if (!box) return;
  if (expanded) {
    box.style.height = '';
    return;
  }
  const width = box.clientWidth || 320,
    ideal = (width * (map.h + LABEL_MARGIN + 0.5)) / (map.w + LABEL_MARGIN + 0.5),
    height = Math.round(Math.max(220, Math.min(innerHeight * 0.62, ideal)));
  if (box.style.height !== height + 'px') box.style.height = height + 'px';
}
function saveMap() {
  Core.save();
}
/* dopo aver spostato una pedina: salvataggio, oppure richiesta al Master */
function commitMove(tok) {
  if (Core.game.remote) Events.emit('intent', { type: 'move', token: tok.id, x: tok.x, y: tok.y });
  else saveMap();
}
function centerCell(map) {
  const { w, h } = boxSize(),
    world = toWorld(w / 2, h / 2);
  return { x: Math.max(0, Math.min(map.w - 1, Math.floor(world.x))), y: Math.max(0, Math.min(map.h - 1, Math.floor(world.y))) };
}

/* nuova pedina dai campi sotto l'elenco: al centro della vista oppure nel quadretto toccato con lo strumento Pedina */
function placeNewToken(map, spot) {
  const nameEl = $('#mtnew'),
    fz = $('#mtfz').value,
    count = map.tk.filter(tok => tok.fz === fz).length + 1,
    name = nameEl.value.trim() || (fz === 'pg' ? 'Personaggio ' : fz === 'alleato' ? 'Alleato ' : 'Nemico ') + count,
    pfEl = $('#mtpf'),
    pf = pfEl && /^\d{1,4}$/.test(pfEl.value.trim()) && +pfEl.value > 0 ? +pfEl.value : null,
    dim = $('#mtdim') ? +$('#mtdim').value || 1 : 1,
    at = spot || centerCell(map),
    tok = Engine.mapPlaceToken(map, { nome: name, fz, dim, pf, pfmax: pf }, at.x, at.y);
  if (!tok) {
    setStatus('Nessun quadretto libero per una nuova pedina.');
    return null;
  }
  Engine.mapTouch(map);
  nameEl.value = '';
  selected = tok.id;
  saveMap();
  renderMap();
  setStatus(`${tok.nome} aggiunto in (${tok.x},${tok.y})${pf ? ' con ' + pf + ' PF' : ''}.${spot ? '' : ' Trascinalo dove serve.'}`);
  return tok;
}

/* ================= puntatore: mouse, penna e touch ================= */
function onPointerDown(event) {
  const map = Core.game.map,
    canvas = canvasEl();
  if (!map || (event.pointerType === 'mouse' && event.button !== 0)) return;
  canvas.focus({ preventScroll: true });
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch (err) {}
  const point = localPoint(event);
  pointers.set(event.pointerId, point);
  event.preventDefault();
  if (pointers.size === 2) {
    /* secondo dito: si passa al pinch e si annulla il gesto in corso */
    drag = null;
    pan = null;
    paint = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: view.s, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, world: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
    scheduleDraw();
    return;
  }
  if (pointers.size > 2) return;
  const world = toWorld(point.x, point.y);
  if (tool === 'move') {
    const tok = hitToken(map, world);
    if (tok && canMove(tok)) {
      drag = { id: tok.id, sx: point.x, sy: point.y, px: point.x, py: point.y, gx: world.x - tok.x, gy: world.y - tok.y, tx: tok.x, ty: tok.y, moved: false };
      canvas.style.cursor = 'grabbing';
    } else pan = { sx: point.x, sy: point.y, ox: view.ox, oy: view.oy, moved: false };
  } else if (tool === 'disegna') {
    const x = Math.floor(world.x),
      y = Math.floor(world.y);
    if (x >= 0 && y >= 0 && x < map.w && y < map.h) {
      const has = map.el.some(item => item.tipo === paintType && x >= item.x && x < item.x + item.w && y >= item.y && y < item.y + item.h);
      paint = { mode: paintMode === 'auto' ? (has ? 'del' : 'add') : paintMode, last: '' };
      paintAt(map, x, y);
    }
  } else if (tool === 'nebbia') {
    paint = { mode: 'fog', last: '' };
    paintAt(map, Math.floor(world.x), Math.floor(world.y));
  } else if (tool === 'pedina') {
    const x = Math.floor(world.x),
      y = Math.floor(world.y);
    if (x >= 0 && y >= 0 && x < map.w && y < map.h) placeNewToken(map, { x, y });
  } else {
    measure = { kind: tool, a: world, b: world, end: point, res: Engine.mapArea(map, tool, world, world) };
    setStatus(defaultStatus());
  }
  scheduleDraw();
}
function paintAt(map, x, y) {
  const key = x + ',' + y;
  if (!paint || paint.last === key || x < 0 || y < 0 || x >= map.w || y >= map.h) return;
  paint.last = key;
  if (paint.mode === 'fog') {
    if (Engine.mapFogPaint(map, x, y, fogHide, fogSize)) paint.changed = true;
    return;
  }
  if (paint.mode === 'erase') {
    if (Engine.mapToggleElement(map, x, y, paintType, 'del')) paint.changed = true;
    return;
  }
  if (paint.mode === 'del') {
    if (!map.el.some(item => item.tipo === paintType && x >= item.x && x < item.x + item.w && y >= item.y && y < item.y + item.h)) return;
    Engine.mapToggleElement(map, x, y, paintType);
  } else Engine.mapToggleElement(map, x, y, paintType, 'add');
  paint.changed = true;
}
function onPointerMove(event) {
  const map = Core.game.map,
    canvas = canvasEl();
  if (!map) return;
  const point = localPoint(event);
  if (!pointers.has(event.pointerId)) {
    if (event.pointerType === 'mouse' && tool === 'move') canvas.style.cursor = hitToken(map, toWorld(point.x, point.y)) ? 'grab' : '';
    return;
  }
  pointers.set(event.pointerId, point);
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()],
      d = Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    view.s = Math.max(Math.min(4, view.fit * 0.5), Math.min(140, (pinch.s * d) / pinch.d));
    view.ox = mid.x - pinch.world.x * view.s;
    view.oy = mid.y - pinch.world.y * view.s;
    scheduleDraw();
    return;
  }
  const world = toWorld(point.x, point.y);
  if (drag) {
    const tok = map.tk.find(item => item.id === drag.id);
    if (!tok) return;
    if (!drag.moved && Math.hypot(point.x - drag.sx, point.y - drag.sy) < 5) return;
    drag.moved = true;
    drag.px = point.x;
    drag.py = point.y;
    drag.tx = Math.max(0, Math.min(map.w - tok.dim, Math.floor(world.x - drag.gx + 0.5)));
    drag.ty = Math.max(0, Math.min(map.h - tok.dim, Math.floor(world.y - drag.gy + 0.5)));
    setStatus(dragInfo(map, tok).long);
    scheduleDraw();
  } else if (pan) {
    if (!pan.moved && Math.hypot(point.x - pan.sx, point.y - pan.sy) < 4) return;
    pan.moved = true;
    view.ox = pan.ox + point.x - pan.sx;
    view.oy = pan.oy + point.y - pan.sy;
    scheduleDraw();
  } else if (paint) {
    paintAt(map, Math.floor(world.x), Math.floor(world.y));
    scheduleDraw();
  } else if (measure && !['move', ...EDIT_TOOLS].includes(tool)) {
    measure.b = world;
    measure.end = point;
    measure.res = Engine.mapArea(map, measure.kind, measure.a, world);
    setStatus(defaultStatus());
    scheduleDraw();
  }
}
function onPointerUp(event) {
  const map = Core.game.map,
    canvas = canvasEl();
  pointers.delete(event.pointerId);
  try {
    canvas.releasePointerCapture(event.pointerId);
  } catch (err) {}
  if (pinch) {
    if (pointers.size < 2) pinch = null;
    return;
  }
  if (!map) return;
  if (drag) {
    const tok = map.tk.find(item => item.id === drag.id),
      cancelled = event.type === 'pointercancel';
    if (tok && drag.moved && !cancelled) {
      const info = dragInfo(map, tok);
      if (Engine.mapMoveTo(map, tok.id, drag.tx, drag.ty)) {
        selected = tok.id;
        drag = null;
        commitMove(tok);
        renderMap();
        setStatus(`${tok.nome} ora è in (${tok.x},${tok.y}). ${info.long.split(' · ').slice(1).join(' · ')}`);
        canvas.style.cursor = '';
        return;
      }
      setStatus(`${tok.nome} non può fermarsi lì: ${info.free ? 'stesso quadretto' : 'quadretto occupato o bloccato'}.`);
    } else if (tok && !drag.moved) {
      selected = selected === tok.id ? '' : tok.id;
      renderMap();
    }
    drag = null;
    canvas.style.cursor = '';
    scheduleDraw();
    return;
  }
  if (pan) {
    if (!pan.moved && selected) {
      selected = '';
      renderMap();
    }
    pan = null;
    return;
  }
  if (paint) {
    if (paint.changed) saveMap();
    paint = null;
    renderMap();
  }
}
function onWheel(event) {
  if (!Core.game.map) return;
  event.preventDefault();
  const point = localPoint(event);
  zoomAt(point.x, point.y, Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) * 0.0018));
}
function onKey(event) {
  const map = Core.game.map;
  if (!map) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] },
    { w, h } = boxSize();
  if (arrows[event.key]) {
    event.preventDefault();
    const [dx, dy] = arrows[event.key],
      tok = map.tk.find(item => item.id === selected);
    if (tok && tool === 'move' && canMove(tok)) {
      if (Engine.mapMoveTo(map, tok.id, tok.x + dx, tok.y + dy)) {
        commitMove(tok);
        renderMap();
      } else setStatus(`${tok.nome} non può spostarsi in quella direzione.`);
    } else {
      view.ox -= dx * view.s;
      view.oy -= dy * view.s;
      scheduleDraw();
    }
  } else if (event.key === '+' || event.key === '=') zoomAt(w / 2, h / 2, 1.2);
  else if (event.key === '-' || event.key === '_') zoomAt(w / 2, h / 2, 1 / 1.2);
  else if (event.key === '0' || event.key.toLowerCase() === 'c') {
    fitView(map);
    scheduleDraw();
  } else if (event.key === 'Escape' && (selected || measure)) {
    event.stopPropagation();
    selected = '';
    measure = null;
    renderMap();
  }
}

/* ================= collegamenti agli eventi ================= */
{
  const canvas = canvasEl();
  if (canvas) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('lostpointercapture', event => {
      if (pointers.has(event.pointerId)) onPointerUp(event);
    });
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKey);
    canvas.addEventListener('contextmenu', event => event.preventDefault());
  }
  const box = $('#mbox');
  if (box && typeof ResizeObserver === 'function') {
    let seenW = 0,
      seenH = 0;
    new ResizeObserver(() => {
      const { w, h } = boxSize(),
        map = Core.game.map;
      if (w === seenW && h === seenH) return;
      const widthChanged = w !== seenW;
      seenW = w;
      seenH = h;
      if (!w || !h || !map) return;
      /* si adatta e ridisegna subito, prima che il browser dipinga: il canvas non appare mai stirato.
         La pedina selezionata e la misura restano (si azzerano solo cambiando mappa). */
      if (!drag && !pinch && view.mapId === map.id) fitView(map);
      drawMap();
      /* nuova larghezza (maniglia, finestra): al fotogramma successivo si ricalcola l'altezza del riquadro */
      if (widthChanged)
        requestAnimationFrame(() => {
          if (Core.game.map) fitBoxHeight(Core.game.map);
        });
    }).observe(box);
  }
  const panel = $('#mpan');
  if (panel) {
    panel.addEventListener('click', async event => {
      const target = event.target.closest('button');
      if (!target || !panel.contains(target)) return;
      const map = Core.game.map;
      if (target.dataset.mtool) {
        tool = target.dataset.mtool;
        measure = null;
        drag = null;
        paint = null;
        renderMap();
      } else if (target.dataset.msel && map) {
        selected = selected === target.dataset.msel ? '' : target.dataset.msel;
        tool = 'move';
        renderMap();
      } else if (target.dataset.mtdel && map) {
        const tok = map.tk.find(item => item.id === target.dataset.mtdel);
        if (tok && Engine.mapRemoveToken(map, tok.id)) {
          saveMap();
          renderMap();
          setStatus(`${tok.nome} rimosso dalla mappa.`);
        }
      } else if (target.id === 'mtadd' && map) placeNewToken(map, null);
      else if ((target.id === 'mfogall' || target.id === 'mfogclr') && map) {
        if (Engine.mapFogAll(map, target.id === 'mfogall')) saveMap();
        renderMap();
        setStatus(target.id === 'mfogall' ? 'Tutta la mappa è coperta dalla nebbia: rivela le aree con il pennello.' : 'Nebbia rimossa: i giocatori vedono tutta la mappa.');
      } else if (target.id === 'mpgs' && map) {
        const added = Engine.mapAddParty(map);
        if (added) saveMap();
        renderMap();
        setStatus(added ? `Personaggi aggiunti: ${added}.` : 'Tutti i personaggi sono già sulla mappa.');
      } else if (target.id === 'mnew') {
        const created = Engine.mapCreate({ tema: $('#mntema').value, w: $('#mnw').value, h: $('#mnh').value });
        Engine.mapAddParty(created);
        view.mapId = '';
        saveMap();
        mapOpen(true);
      } else if (target.id === 'mapply' && map) {
        Engine.mapResize(map, $('#mw').value, $('#mh').value, $('#mtheme').value, +$('#mdiag').value === 1 ? 1 : 0);
        view.mapId = '';
        saveMap();
        renderMap();
      } else if (target.id === 'mdel' && map) {
        if (!(await UI.Toast.ask('Eliminare la mappa tattica? Pedine ed elementi andranno persi.', 'Elimina'))) return;
        Core.game.map = null;
        selected = '';
        measure = null;
        if (expanded) setExpanded(false);
        saveMap();
        renderMap();
      } else if (target.id === 'mzi' || target.id === 'mzo') {
        const { w, h } = boxSize();
        zoomAt(w / 2, h / 2, target.id === 'mzi' ? 1.25 : 0.8);
      } else if (target.id === 'mctr' && map) {
        fitView(map);
        scheduleDraw();
      } else if (target.id === 'mexp') setExpanded(!expanded);
    });
    panel.addEventListener('change', event => {
      const target = event.target,
        map = Core.game.map;
      if (target.id === 'mptype') {
        paintType = target.value;
        return;
      }
      if (target.id === 'mpmode' || target.id === 'mfogm' || target.id === 'mfogr') {
        if (target.id === 'mpmode') paintMode = ['add', 'erase'].includes(target.value) ? target.value : 'auto';
        else if (target.id === 'mfogm') fogHide = target.value === 'hide';
        else fogSize = +target.value || 1;
        return;
      }
      if (!map) return;
      const tok = map.tk.find(item => item.id === (target.dataset.mtn || target.dataset.mtz || target.dataset.mtpf));
      if (!tok) return;
      if (target.dataset.mtpf) {
        const match = /^\s*(\d{1,4})\s*(?:\/\s*(\d{1,4}))?\s*$/.exec(target.value);
        if (match) {
          const max = Math.max(1, +(match[2] || tok.pfmax || match[1]));
          tok.pfmax = max;
          tok.pf = Math.min(+match[1], max);
        } else if (!target.value.trim()) tok.pf = tok.pfmax = null;
        target.value = tok.pf != null && tok.pfmax ? tok.pf + '/' + tok.pfmax : '';
        Events.emit('mapHp', tok);
      } else if (target.dataset.mtn) {
        const name = target.value.trim().slice(0, 40);
        if (name) tok.nome = name;
        else target.value = tok.nome;
      } else if (Object.hasOwn(Engine.MAP_FACTIONS, target.value)) tok.fz = target.value;
      Engine.mapTouch(map);
      saveMap();
      scheduleDraw();
    });
    panel.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target.id === 'mtnew') {
        event.preventDefault();
        $('#mtadd').click();
      } else if (event.key === 'Enter' && (event.target.dataset.mtn || event.target.dataset.mtpf)) event.target.blur();
    });
    panel.addEventListener('focusout', () =>
      setTimeout(() => {
        if (listDirty && !$('#mtoks').contains(document.activeElement)) renderMap();
      }, 0)
    );
  }
  /* larghezza scelta a mano per la barra laterale: la vista espansa della mappa le cede il passo */
  Events.on('asideResize', () => {
    if (expanded && !mobileQuery.matches) setExpanded(false);
  });
  Events.on('state', () => {
    renderInitiativeStrip();
    updateTopButton();
    if (document.body.dataset.v !== 'play' && expanded) setExpanded(false);
    if (panelVisible() && !drag && !pinch) renderMap();
  });
  mobileQuery.addEventListener('change', () => {
    view.mapId = '';
    scheduleDraw();
  });
}

/* ----- esportazione nel namespace ----- */
Object.assign(UI, {
  renderMap,
  renderInitiativeStrip,
  drawMap,
  mapNotify,
  mapOpen,
  mapOnTab,
  mapOnDrawerClose,
  mapCellCenter
});
})(window.Cronache);
