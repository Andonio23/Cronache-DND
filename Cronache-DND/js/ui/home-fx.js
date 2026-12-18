/* =====================================================================================
   GRIMORIO — js/ui/home-fx.js
   Atmosfera viva del portale d'ingresso (Fase 10): un canvas leggero dietro la Home con braci che salgono,
   polvere dorata e un bagliore caldo che respira. I colori arrivano dalle variabili del tema attivo
   (--acc, --gold2, --gold3: si rileggono a ogni cambio di tema), nessun colore fisso.
   Risparmio energetico: gira solo quando la Home è visibile (body[data-v="home"]) e la scheda è in primo
   piano; con prefers-reduced-motion disegna un solo fotogramma fermo. Al massimo ~30 fotogrammi al secondo.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, UI } = C;
const { $, prefersReducedMotion } = Core;

const canvas = $('#hfx'),
  ctx = canvas ? canvas.getContext('2d') : null;
let raf = 0,
  last = 0,
  frames = 0,
  w = 0,
  h = 0,
  dpr = 1,
  palette = null,
  parts = [];

/* colori del tema: variabili CSS lette dal documento, convertite dal browser in rgb() */
function readPalette() {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const read = name => {
    probe.style.color = `var(${name})`;
    const match = /rgba?\(([^)]+)\)/.exec(getComputedStyle(probe).color);
    return match ? match[1].split(',').slice(0, 3).map(value => +value) : [217, 164, 65];
  };
  palette = { acc: read('--acc'), gold: read('--gold2'), deep: read('--gold3') };
  probe.remove();
}
const rgba = (rgb, alpha) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(3)})`;

function resize() {
  if (!canvas) return;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  w = canvas.clientWidth || innerWidth;
  h = canvas.clientHeight || innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const count = Math.round(Math.min(70, Math.max(24, (w * h) / 22000)));
  while (parts.length < count) parts.push(spawn(true));
  parts.length = count;
}
/* brace (grande, calda, lenta) o granello di polvere dorata (piccolo, rapido, tremolante) */
function spawn(anywhere) {
  const ember = Math.random() < 0.38;
  return {
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : h + 10,
    r: ember ? 1.4 + Math.random() * 2.2 : 0.6 + Math.random() * 1.1,
    vy: ember ? 8 + Math.random() * 16 : 14 + Math.random() * 26,
    vx: (Math.random() - 0.5) * 6,
    ph: Math.random() * Math.PI * 2,
    life: 0.5 + Math.random() * 0.5,
    ember
  };
}
function draw(time) {
  if (!palette) readPalette();
  ctx.clearRect(0, 0, w, h);
  /* bagliore caldo in basso: respira lentamente come un focolare */
  const breathe = 0.75 + 0.25 * Math.sin(time / 1700) * Math.sin(time / 610 + 1);
  const glow = ctx.createRadialGradient(w * 0.5, h * 1.05, 10, w * 0.5, h * 1.05, Math.max(w, h) * 0.75);
  glow.addColorStop(0, rgba(palette.acc, 0.16 * breathe));
  glow.addColorStop(0.45, rgba(palette.deep, 0.06 * breathe));
  glow.addColorStop(1, rgba(palette.deep, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  for (const p of parts) {
    const flick = 0.55 + 0.45 * Math.sin(time / (p.ember ? 260 : 140) + p.ph),
      fade = Math.max(0, Math.min(1, p.y / (h * 0.9))) * p.life;
    ctx.beginPath();
    ctx.fillStyle = rgba(p.ember ? palette.acc : palette.gold, (p.ember ? 0.55 : 0.4) * flick * fade);
    if (p.ember) {
      ctx.shadowColor = rgba(palette.acc, 0.6 * fade);
      ctx.shadowBlur = 8;
    } else ctx.shadowBlur = 0;
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}
function step(dt, time) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    p.y -= p.vy * dt;
    p.x += (p.vx + Math.sin(time / 900 + p.ph) * 7) * dt;
    if (p.y < -12 || p.x < -20 || p.x > w + 20) parts[i] = spawn(false);
  }
}
function loop(time) {
  raf = 0;
  if (!active()) return;
  raf = requestAnimationFrame(loop);
  if (time - last < 33) return; /* ~30 fps bastano per le braci */
  const dt = Math.min(0.1, (time - last) / 1000 || 0.033);
  last = time;
  step(dt, time);
  draw(time);
  frames++;
}
const visible = () => !!canvas && document.body.dataset.v === 'home' && document.visibilityState !== 'hidden';
const active = () => visible() && !prefersReducedMotion();
function start() {
  if (!canvas || raf) return;
  if (!w) resize();
  if (!visible()) return;
  if (prefersReducedMotion()) {
    draw(0); /* un solo fotogramma fermo: nessuna animazione */
    return;
  }
  last = performance.now();
  raf = requestAnimationFrame(loop);
}
function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
const sync = () => (visible() ? start() : stop());

if (canvas) {
  resize();
  addEventListener('resize', () => {
    resize();
    if (!raf && visible()) draw(performance.now());
  });
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => {
    stop();
    sync();
  });
  Events.on('themeChange', () => {
    palette = null;
    if (!raf && visible()) draw(performance.now());
  });
  sync();
}

/* ----- esportazione nel namespace ----- */
UI.HomeFx = {
  start,
  stop,
  get running() {
    return !!raf;
  },
  get frames() {
    return frames;
  }
};
})(window.Cronache);
