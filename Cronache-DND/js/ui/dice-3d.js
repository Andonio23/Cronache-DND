/* =====================================================================================
   GRIMORIO — js/ui/dice-3d.js
   Dadi 3D teatrali (Fase 10): un overlay leggero su <canvas> (nessuna libreria, CSP-safe) che lancia d4, d6, d8, d10,
   d12 e d20 come veri poliedri illuminati (icosaedro, dodecaedro, trapezoedro…), con rotazione che rallenta,
   rimbalzo smorzato e atterraggio ESATTO sulla faccia estratta dal motore dei dadi (js/engine/dice.js).
   Sequenza in 3 battute:
     1. rotolio e rimbalzo, con effetto sonoro sintetizzato e navigator.vibrate([18, 25, 12]) dove c'è;
     2. i bonus si aggiungono uno alla volta («d20: 14» → «+3» → «+2» → «= 19»);
     3. verdetto contro la CD: bagliore d'oro e scintille su «Superata» / «NAT 20», bordo cremisi e vibrazione su
        «Fallita» / «NAT 1».
   Interruttore «Animazione 3D» nel Menu ≡ → Impostazioni & Esporta (#d3dt, localStorage «grimorio_dadi3d»); con
   prefers-reduced-motion si torna da soli alla versione rapida (il vassoio della Fase 1). Il dado fisico già esistente
   (risultato scritto a mano) si mostra senza rotolio, direttamente sulla faccia indicata.
   Engine.showDice chiama UI.Dice3D.play solo quando UI.Dice3D.enabled() è vero.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, Media, UI } = C;
const { $, prefersReducedMotion, store, wait } = Core;

const PREF_KEY = 'grimorio_dadi3d';
let pref = store.get(PREF_KEY) !== '0';

/* ================= geometria dei poliedri ================= */
const PHI = (1 + Math.sqrt(5)) / 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm = a => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  centroid = pts => norm(pts.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]], [0, 0, 0]));
/* ordina i vertici di una faccia in senso antiorario visti da fuori */
function orderFace(verts, idx) {
  const pts = idx.map(i => verts[i]),
    c = pts.reduce((acc, p) => [acc[0] + p[0] / pts.length, acc[1] + p[1] / pts.length, acc[2] + p[2] / pts.length], [0, 0, 0]),
    n = norm(c),
    u = norm(sub(pts[0], c)),
    w = cross(n, u);
  return idx
    .map(i => {
      const d = sub(verts[i], c);
      return [i, Math.atan2(dot(d, w), dot(d, u))];
    })
    .sort((a, b) => a[1] - b[1])
    .map(item => item[0]);
}
function solid(verts, faces) {
  verts = verts.map(norm);
  faces = faces.map(face => orderFace(verts, face));
  const normals = faces.map(face => {
    const [a, b, c] = face.map(i => verts[i]);
    let n = norm(cross(sub(b, a), sub(c, a)));
    if (dot(n, centroid(face.map(i => verts[i]))) < 0) n = n.map(x => -x);
    return n;
  });
  /* baricentro vero della faccia (non riportato sulla sfera): il numero resta dentro la faccia */
  const centers = faces.map(face => face.reduce((acc, i) => acc.map((x, k) => x + verts[i][k] / face.length), [0, 0, 0]));
  return { verts, faces, normals, centers };
}
function icosahedron() {
  const v = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) v.push([0, a, b * PHI], [a, b * PHI, 0], [b * PHI, 0, a]);
  const near = (i, j) => Math.abs(Math.hypot(...sub(v[i], v[j])) - 2) < 1e-6,
    faces = [];
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) if (near(i, j) && near(j, k) && near(i, k)) faces.push([i, j, k]);
  return { v, faces };
}
const SOLIDS = {};
function build() {
  const ico = icosahedron();
  SOLIDS[20] = solid(ico.v, ico.faces);
  /* dodecaedro: duale dell'icosaedro (un vertice per faccia, una faccia per vertice) */
  const dv = ico.faces.map(face => centroid(face.map(i => ico.v[i])));
  SOLIDS[12] = solid(
    dv,
    ico.v.map((_, i) => ico.faces.map((face, f) => (face.includes(i) ? f : -1)).filter(f => f >= 0))
  );
  SOLIDS[8] = solid(
    [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
    [0, 1].flatMap(x => [2, 3].flatMap(y => [4, 5].map(z => [x, y, z])))
  );
  const cube = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) cube.push([x, y, z]);
  SOLIDS[6] = solid(cube, [0, 1, 2].flatMap(axis => [-1, 1].map(sign => cube.map((p, i) => (p[axis] === sign ? i : -1)).filter(i => i >= 0))));
  SOLIDS[4] = solid([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]);
  /* d10: trapezoedro pentagonale (aquiloni piani con anello a ±h) */
  const h = 0.1056,
    ring = Array.from({ length: 10 }, (_, k) => [Math.cos((k * Math.PI) / 5), Math.sin((k * Math.PI) / 5), k % 2 ? -h : h]),
    d10 = [[0, 0, 1], [0, 0, -1], ...ring],
    U = k => 2 + (k % 10);
  SOLIDS[10] = solid(d10, [
    ...[0, 1, 2, 3, 4].map(j => [0, U(2 * j), U(2 * j + 1), U(2 * j + 2)]),
    ...[0, 1, 2, 3, 4].map(j => [1, U(2 * j + 1), U(2 * j + 2), U(2 * j + 3)])
  ]);
}
build();
const shapeFor = sides => SOLIDS[sides] || (sides === 100 ? SOLIDS[10] : SOLIDS[20]);

/* ================= quaternioni ================= */
const qAxis = (axis, angle) => {
  const s = Math.sin(angle / 2);
  return [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
};
const qMul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]
];
function qRot(q, v) {
  const [w, x, y, z] = q,
    ix = w * v[0] + y * v[2] - z * v[1],
    iy = w * v[1] + z * v[0] - x * v[2],
    iz = w * v[2] + x * v[1] - y * v[0],
    iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
/* rotazione che porta la normale n verso chi guarda (asse +z) */
function faceToViewer(n) {
  const z = [0, 0, 1],
    c = dot(n, z);
  if (c > 0.99999) return [1, 0, 0, 0];
  if (c < -0.99999) return qAxis([1, 0, 0], Math.PI);
  return qAxis(norm(cross(n, z)), Math.acos(c));
}
const randomAxis = () => norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]);

/* ================= colori dal tema ================= */
let palette = null;
function readPalette() {
  const probe = document.createElement('i');
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const read = (name, fallback) => {
    probe.style.color = `var(${name})`;
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(probe).color);
    return m ? m[1].split(',').slice(0, 3).map(Number) : fallback;
  };
  palette = {
    acc: read('--acc', [217, 164, 65]),
    gold: read('--gold2', [240, 207, 134]),
    deep: read('--gold3', [156, 111, 34]),
    panel: read('--panel2', [15, 19, 23]),
    ink: read('--ink', [232, 229, 219]),
    bad: read('--bad', [201, 96, 79])
  };
  probe.remove();
}
Events.on('themeChange', () => (palette = null));
const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const css = (rgb, alpha = 1) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;

/* ================= overlay ================= */
const box = $('#d3d');
let canvas = null,
  g = null,
  cw = 0,
  ch = 0,
  plays = 0,
  last = null;
function layout() {
  if (!box.querySelector('.d3box'))
    box.innerHTML = '<div class="d3box"><p class="d3l"></p><canvas class="d3c" aria-hidden="true"></canvas><div class="d3s" role="status" aria-live="polite"></div><p class="d3v"></p><small class="d3h">Tocca per continuare</small></div>';
  canvas = box.querySelector('.d3c');
  g = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1),
    rect = canvas.getBoundingClientRect();
  cw = rect.width || 320;
  ch = rect.height || 240;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const FONT_K = { 4: 0.42, 6: 0.5, 8: 0.4, 10: 0.34, 12: 0.34, 20: 0.3 };
function drawDie(die, q, x, y, R, landed) {
  const shape = die.shape,
    L = norm([-0.45, 0.55, 0.9]),
    project = p => {
      const persp = 4.2 / (4.2 - p[2]);
      return [x + p[0] * R * persp, y - p[1] * R * persp];
    };
  const verts = shape.verts.map(v => qRot(q, v)),
    pts = verts.map(project);
  shape.faces.forEach((face, f) => {
    const n = qRot(q, shape.normals[f]);
    if (n[2] <= 0.001) return; /* solido convesso: basta scartare le facce girate */
    const light = Math.max(0, dot(n, L)),
      top = landed && f === die.face,
      base = mix(palette.panel, top ? palette.gold : palette.acc, (die.dim ? 0.25 : 0.42) + 0.5 * light);
    g.beginPath();
    face.forEach((i, k) => (k ? g.lineTo(pts[i][0], pts[i][1]) : g.moveTo(pts[i][0], pts[i][1])));
    g.closePath();
    g.fillStyle = css(base);
    g.fill();
    g.lineWidth = top ? 2.2 : 1.3;
    g.strokeStyle = css(top ? palette.gold : mix(palette.gold, palette.panel, 0.35), die.dim ? 0.5 : 0.9);
    g.stroke();
    if (n[2] > 0.35) {
      const c = project(qRot(q, shape.centers[f])),
        size = Math.max(9, R * (FONT_K[die.sides] || 0.3) * (0.55 + 0.45 * n[2]) * (top ? 1.15 : 1));
      g.font = `700 ${size}px Cinzel, Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = css(top ? palette.ink : mix(palette.ink, palette.panel, 0.25), (die.dim ? 0.45 : 1) * Math.min(1, (n[2] - 0.3) * 2.2));
      const label = die.labels[f];
      g.fillText(label === 6 || label === 9 ? label + '.' : String(label), c[0], c[1] + size * 0.04);
    }
  });
}
/* scintille d'oro del verdetto */
let sparks = [];
function spawnSparks(x, y, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2,
      v = 60 + Math.random() * 220;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 1, r: 1 + Math.random() * 2.4 });
  }
}
function drawSparks(dt) {
  sparks = sparks.filter(s => (s.life -= dt * 0.9) > 0);
  for (const s of sparks) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vy += 260 * dt;
    g.beginPath();
    g.fillStyle = css(palette.gold, s.life);
    g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    g.fill();
  }
}

/* ================= sequenza teatrale ================= */
const signed = value => (value < 0 ? '−' : '+') + Math.abs(value);
/* passi della seconda battuta e verdetto della terza, calcolati prima di lanciare: sono il «copione» del tiro */
function script(dice, info, res) {
  const live = dice.filter(d => !d.x);
  const d20 = live.find(d => d.s === 20);
  const steps = [];
  let verdict = { cls: '', text: res ? String(res) : '' };
  if (info && info.natural != null) {
    steps.push({ t: `d20: ${info.natural}`, k: 'die' });
    (info.mods || []).filter(m => m && m[1]).forEach(m => steps.push({ t: signed(m[1]), l: m[0], k: 'mod' }));
    steps.push({ t: `= ${info.total}`, k: 'tot' });
    const nat20 = info.natural === 20,
      nat1 = info.natural === 1;
    if (info.dc != null || info.success != null) {
      const ok = info.success != null ? info.success : info.total >= info.dc;
      const against = info.dc != null ? ` · ${info.target || 'CD'} ${info.dc}` : '';
      verdict = nat20 && ok
        ? { cls: 'crit', text: `NAT 20! ${info.okText || 'Superata'}${against}` }
        : nat1 && !ok
          ? { cls: 'fumble', text: `NAT 1 · ${info.koText || 'Fallita'}${against}` }
          : ok
            ? { cls: 'ok', text: `${info.okText || 'Superata'}${against}` }
            : { cls: 'ko', text: `${info.koText || 'Fallita'}${against}` };
    } else if (nat20) verdict = { cls: 'crit', text: 'NAT 20!' };
    else if (nat1) verdict = { cls: 'fumble', text: 'NAT 1' };
    else verdict = { cls: '', text: info.note || '' };
  } else {
    live.forEach(d => steps.push({ t: `d${d.s}: ${d.v}`, k: 'die' }));
    /* un totale numerico chiude la somma; un testo («colpito», «Elaith 15 · Goblin 12») è il verdetto */
    const numeric = /^-?\d+$/.test(String(res || '').trim());
    if (numeric) {
      if (live.length > 1 || Number(res) !== (live[0] && live[0].v)) steps.push({ t: `= ${res}`, k: 'tot' });
      verdict = { cls: '', text: '' };
    }
    if (d20 && live.length === 1) verdict = d20.v === 20 ? { cls: 'crit', text: `NAT 20!${res && !numeric ? ' · ' + res : ''}` } : d20.v === 1 ? { cls: 'fumble', text: `NAT 1${res && !numeric ? ' · ' + res : ''}` } : verdict;
    if (/fallimento|mancato/i.test(verdict.text) && !verdict.cls) verdict.cls = 'ko';
    else if (/successo|colpito|critico/i.test(verdict.text) && !verdict.cls) verdict.cls = 'ok';
  }
  return { steps, verdict };
}
const isAuto = () => navigator.webdriver && !window.__realDice;
function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch (err) {}
}
function sound(name, fallback) {
  const engine = Engine.SoundEngine;
  if (engine && engine.st.sfx) return engine.sfx(name);
  if (fallback) fallback();
  return false;
}
/* opts: { dice:[{s,v,x}], label, res, info, big, physical, speed, hold } → Promise risolta a sequenza finita (o toccando) */
async function play(opts) {
  const dice = (opts.dice || []).slice(0, 6);
  if (!dice.length || !box) return null;
  if (!palette) readPalette();
  plays++;
  const plan = script(dice, opts.info, opts.res);
  last = { sides: dice.map(d => d.s), values: dice.map(d => d.v), steps: plan.steps.map(s => s.t), shown: [], verdict: plan.verdict.text, cls: plan.verdict.cls, big: !!opts.big, physical: !!opts.physical, done: false };
  const record = last;
  box.hidden = false;
  box.className = 'd3d' + (opts.big ? ' big' : '');
  layout();
  box.querySelector('.d3l').textContent = opts.label || '';
  const stepsBox = box.querySelector('.d3s'),
    verdictBox = box.querySelector('.d3v');
  stepsBox.innerHTML = '';
  verdictBox.textContent = '';
  verdictBox.className = 'd3v';
  box.querySelector('.d3h').hidden = !opts.hold;
  const speed = (opts.speed || (isAuto() ? 0.45 : Math.max(0.5, (Core.uiPrefs.dz || 1.6) / 1.6))) * (opts.fast ? 0.65 : 1);
  /* ogni dado: faccia d'arrivo = valore estratto; per il d100 si mostra il d10 delle decine */
  const models = dice.map((d, i) => {
    const sides = d.s === 100 ? 10 : d.s,
      shape = shapeFor(sides),
      count = shape.faces.length,
      value = d.s === 100 ? Math.max(1, Math.ceil(d.v / 10)) : Math.max(1, Math.min(count, d.v)),
      labels = Array.from({ length: count }, (_, k) => k + 1);
    if (d.s === 100) labels.forEach((_, k) => (labels[k] = k * 10 || '00'));
    const face = value - 1;
    return {
      sides,
      shape,
      labels,
      face,
      dim: !!d.x,
      q: faceToViewer(shape.normals[face]),
      axis: randomAxis(),
      spin: (opts.physical ? 0 : 5 + Math.random() * 4) * Math.PI,
      delay: i * 0.08
    };
  });
  let skip = false,
    raf = 0,
    prev = performance.now();
  const onSkip = event => {
    if (event.type === 'keydown' && !['Enter', ' ', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    skip = true;
  };
  box.addEventListener('pointerdown', onSkip);
  document.addEventListener('keydown', onSkip, true);
  const n = models.length,
    R = Math.max(28, Math.min(cw / (n * 2.5), ch * (opts.big ? 0.36 : 0.3), opts.big ? 220 : 120)),
    slot = i => cw / 2 + (i - (n - 1) / 2) * R * 2.4;
  let tRoll = opts.physical ? 1 : 0,
    landed = !!opts.physical;
  const frame = now => {
    const dt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    g.clearRect(0, 0, cw, ch);
    models.forEach((m, i) => {
      const t = Math.max(0, Math.min(1, (tRoll - m.delay) / (1 - m.delay * 0.5))),
        ease = 1 - Math.pow(1 - t, 3),
        x = slot(i) - (1 - ease) * cw * 0.55,
        y = ch * 0.52 - Math.abs(Math.cos(Math.PI * 2.5 * t)) * Math.pow(1 - t, 2.2) * ch * 0.42,
        q = qMul(m.q, qAxis(m.axis, m.spin * Math.pow(1 - t, 2.4)));
      drawDie(m, q, x, y, R, landed);
    });
    drawSparks(dt);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const beat = async ms => {
    const end = performance.now() + ms;
    while (!skip && performance.now() < end) await wait(16);
  };
  try {
    /* 1 · rotolio e rimbalzo */
    if (!opts.physical) {
      vibrate([18, 25, 12]);
      sound('roll', () => Media.BardoAudio.roll(n, 1100 * speed));
      const dur = 1150 * speed,
        start = performance.now();
      while (!skip && tRoll < 1) {
        await wait(16);
        tRoll = Math.min(1, (performance.now() - start) / dur);
      }
      tRoll = 1;
      landed = true;
      sound('land', () => Media.BardoAudio.land(dice));
    }
    /* 2 · i bonus uno alla volta */
    for (const step of plan.steps) {
      const chip = document.createElement('span');
      chip.className = 'd3k ' + step.k;
      chip.innerHTML = '';
      chip.textContent = step.t;
      if (step.l) {
        const lab = document.createElement('small');
        lab.textContent = step.l;
        chip.appendChild(lab);
      }
      stepsBox.appendChild(chip);
      record.shown.push(step.t);
      await beat(340 * speed);
    }
    /* 3 · verdetto */
    if (plan.verdict.text) {
      verdictBox.textContent = plan.verdict.text;
      verdictBox.className = 'd3v ' + plan.verdict.cls;
      box.classList.add('v-' + (plan.verdict.cls || 'neutral'));
      if (plan.verdict.cls === 'ok' || plan.verdict.cls === 'crit') {
        spawnSparks(cw / 2, ch * 0.5, plan.verdict.cls === 'crit' ? 90 : 46);
        if (plan.verdict.cls === 'crit') sound('nat20');
      } else if (plan.verdict.cls === 'ko' || plan.verdict.cls === 'fumble') {
        vibrate(plan.verdict.cls === 'fumble' ? [70, 40, 70] : [45]);
        if (plan.verdict.cls === 'fumble') sound('nat1');
      }
    }
    if (opts.hold && !isAuto()) {
      skip = false;
      await wait(250);
      const until = performance.now() + 30000;
      while (!skip && performance.now() < until) await wait(30);
    } else await beat((plan.verdict.text ? 950 : 600) * speed);
  } finally {
    cancelAnimationFrame(raf);
    box.removeEventListener('pointerdown', onSkip);
    document.removeEventListener('keydown', onSkip, true);
    sparks = [];
    box.hidden = true;
    box.className = 'd3d';
    record.done = true;
  }
  Events.emit('dice3d', { steps: record.steps, verdict: record.verdict });
  return record;
}

/* ================= interruttore «Animazione 3D» (Menu ≡ → Impostazioni & Esporta) ================= */
const reduced = () => prefersReducedMotion();
const enabled = () => pref && !!box && !reduced();
function setEnabled(on) {
  pref = !!on;
  store.set(PREF_KEY, pref ? '1' : '0');
  renderToggle();
}
function renderToggle() {
  const button = $('#d3dt');
  if (!button) return;
  button.setAttribute('aria-pressed', String(pref));
  button.querySelector('.d3dst').textContent = !pref ? 'Spenta: vassoio rapido' : reduced() ? 'Ridotta: movimento ridotto del sistema' : 'Attiva';
}
$('#d3dt')?.addEventListener('click', () => setEnabled(!pref));
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', renderToggle);
renderToggle();

/* faccia che guarda chi osserva a dado fermo (la prova dell'atterraggio esatto) */
function topFace(sides, value) {
  const shape = shapeFor(sides),
    q = faceToViewer(shape.normals[value - 1]);
  let best = 0,
    bestZ = -2;
  shape.normals.forEach((n, i) => {
    const z = qRot(q, n)[2];
    if (z > bestZ) {
      bestZ = z;
      best = i;
    }
  });
  return best + 1;
}

/* ----- esportazione nel namespace ----- */
UI.Dice3D = {
  topFace,
  play,
  enabled,
  setEnabled,
  script,
  shapeFor,
  get pref() {
    return pref;
  },
  get last() {
    return last;
  },
  get plays() {
    return plays;
  }
};
})(window.Cronache);
