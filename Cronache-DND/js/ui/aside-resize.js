/* =====================================================================================
   CRONACHE — js/ui/aside-resize.js
   Barra laterale destra ridimensionabile (solo con il layout a due colonne, sopra gli 860 px)
   Maniglia sul bordo sinistro (trascinamento, tastiera, doppio clic per la larghezza
   predefinita) e pulsante compatta/espansa accanto alle schede. La larghezza scelta sta in
   --aside-w ed è salvata in localStorage; i limiti (minimo 300 px, massimo 75vw lasciando
   almeno 320 px alla chat) li applica il CSS, così restringendo la finestra la preferenza non
   si perde. Ogni scelta manuale emette "asideResize": la vista espansa della mappa le cede.
   Caricato subito dopo js/core/utils.js: la larghezza salvata è applicata prima che la
   partita sia mostrata (niente sfarfallio).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events } = C;
const { $, store } = Core;

const KEY = 'cronache_aside_width';
/* stessi valori di css/layout.css (--aside-w e --aside-fit) */
const DEFAULT_W = 340,
  MIN_W = 300,
  MAX_VW = 0.75,
  CHAT_MIN_W = 320,
  WIDE_VW = 0.64,
  WIDE_MAX_W = 1100,
  STEP = 16;
const narrow = matchMedia('(max-width: 860px)');
const aside = $('aside'),
  handle = $('#asplit'),
  wideButton = $('#aswide');

const maxWidth = () => Math.max(MIN_W, Math.min(innerWidth * MAX_VW, innerWidth - CHAT_MIN_W));
const clampWidth = value => Math.round(Math.max(MIN_W, Math.min(maxWidth(), value)));
const currentWidth = () => aside.getBoundingClientRect().width;
const apply = value => document.documentElement.style.setProperty('--aside-w', value + 'px');

function setWidth(value) {
  const width = clampWidth(value);
  Events.emit('asideResize');
  apply(width);
  return width;
}
const choose = value => store.set(KEY, String(setWidth(value)));
function reset() {
  Events.emit('asideResize');
  document.documentElement.style.removeProperty('--aside-w');
  store.del(KEY);
}

/* stato accessibile della maniglia e del pulsante, a ogni cambio di larghezza */
function sync() {
  const width = Math.round(currentWidth());
  if (!width || narrow.matches) return;
  handle.setAttribute('aria-valuemin', String(MIN_W));
  handle.setAttribute('aria-valuemax', String(Math.round(maxWidth())));
  handle.setAttribute('aria-valuenow', String(width));
  const wide = width > DEFAULT_W + STEP,
    label = wide ? 'Riduci la barra laterale' : 'Allarga la barra laterale';
  wideButton.setAttribute('aria-pressed', String(wide));
  wideButton.setAttribute('aria-label', label);
  wideButton.title = label;
}

/* ----- trascinamento ----- */
let drag = null;
function endDrag() {
  if (!drag) return;
  if (drag.width) store.set(KEY, String(drag.width));
  drag = null;
  document.body.classList.remove('asdrag');
}
handle.addEventListener('pointerdown', event => {
  if (narrow.matches || event.button !== 0) return;
  event.preventDefault();
  handle.focus({ preventScroll: true });
  try {
    handle.setPointerCapture(event.pointerId);
  } catch (err) {}
  drag = { x: event.clientX, from: currentWidth(), width: 0 };
  document.body.classList.add('asdrag');
});
handle.addEventListener('pointermove', event => {
  if (!drag) return;
  const delta = drag.x - event.clientX;
  /* un clic o il tremolio di un doppio clic non sono un trascinamento */
  if (!drag.width && Math.abs(delta) < 3) return;
  drag.width = setWidth(drag.from + delta);
});
handle.addEventListener('pointerup', endDrag);
handle.addEventListener('pointercancel', endDrag);
handle.addEventListener('lostpointercapture', endDrag);
handle.addEventListener('dblclick', reset);
handle.addEventListener('keydown', event => {
  const target = {
    ArrowLeft: () => currentWidth() + STEP,
    ArrowRight: () => currentWidth() - STEP,
    Home: () => MIN_W,
    End: maxWidth
  }[event.key];
  if (!target) return;
  event.preventDefault();
  choose(target());
});
wideButton.addEventListener('click', () => {
  if (currentWidth() > DEFAULT_W + STEP) reset();
  else choose(Math.min(WIDE_MAX_W, innerWidth * WIDE_VW));
});

/* ----- larghezza salvata ----- */
const saved = parseInt(store.get(KEY), 10);
if (saved >= MIN_W) apply(saved);
if (typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(aside);
addEventListener('resize', sync);
})(window.Cronache);
