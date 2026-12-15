/* =====================================================================================
   CRONACHE — js/ui/tour.js
   Tour Guidato Interattivo in 3 passi: la Cronaca e le Azioni Rapide, la scheda dell'eroe che
   tira con un tocco, il selettore Vista Storia / Tavolo Completo (nel Menu ≡ sotto i 1024px). Parte da solo una volta sola,
   alla prima partita creata su questo dispositivo (Avventura Rapida o nuova campagna; chiave
   localStorage «cronache_tour»), si chiude con «Salta» o Esc e si riapre da «Tour guidato» nel Menu ≡ (#tourb).
   Non è modale: l'anello evidenzia il punto spiegato, il resto della pagina resta utilizzabile.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, UI } = C;
const { $, store } = Core;

const TOUR_KEY = 'cronache_tour';
const narrow = matchMedia('(max-width: 860px)');
const visibleEl = selector => {
  const elem = selector && document.querySelector(selector);
  return elem && elem.getClientRects().length ? elem : null;
};
const STEPS = [
  {
    target: () => '#log',
    title: 'La Cronaca',
    text: 'Qui il Narratore racconta la storia. Scrivi cosa fa il tuo eroe nella casella in basso, oppure tocca una delle Azioni Rapide sotto l’ultimo messaggio: parte subito.'
  },
  {
    target: () => (visibleEl('#mtab [data-mt="eroe"]') ? '#mtab [data-mt="eroe"]' : narrow.matches ? '#sbt' : '#mini'),
    title: 'La tua scheda',
    text: 'Tocca un modificatore, un tiro salvezza, un’abilità o un attacco della scheda per tirare il dado con un solo tocco. Un 20 naturale si accende d’oro, un 1 di cremisi.'
  },
  {
    target: () => (visibleEl('.top .vseg') ? '.top .vseg' : '#cmenu'),
    title: 'Storia o Tavolo Completo',
    text: 'In Vista Storia vedi solo ciò che serve per giocare. Passa a Tavolo Completo per mappa, dadi, quaderno e strumenti del Master. Nel menu ≡ trovi la vista, la musica, la voce, le impostazioni e «Tour guidato» per riaprire questa guida.'
  }
];
let step = -1;
function place() {
  if (step < 0) return;
  const box = $('#tour'),
    ring = box.querySelector('.tring'),
    card = box.querySelector('.tcard'),
    elem = visibleEl(STEPS[step].target()),
    margin = 10;
  const cardW = Math.min(360, innerWidth - 2 * margin),
    cardH = card.offsetHeight || 180;
  card.style.width = cardW + 'px';
  if (!elem) {
    ring.hidden = true;
    card.style.left = (innerWidth - cardW) / 2 + 'px';
    card.style.top = Math.max(margin, (innerHeight - cardH) / 2) + 'px';
    return;
  }
  const rect = elem.getBoundingClientRect(),
    top = Math.max(4, rect.top - 6),
    bottom = Math.min(innerHeight - 4, rect.bottom + 6);
  ring.hidden = false;
  Object.assign(ring.style, {
    left: Math.max(4, rect.left - 6) + 'px',
    top: top + 'px',
    width: Math.min(innerWidth - 8, rect.width + 12) + 'px',
    height: Math.max(24, bottom - top) + 'px'
  });
  /* la scheda va sotto il bersaglio se c'è spazio, altrimenti sopra, altrimenti dentro in basso */
  let y = bottom + margin;
  /* bersaglio grande (la cronaca): la scheda sta dentro, in alto, e lascia libera la barra delle azioni */
  if (rect.height > innerHeight * 0.45) y = top + margin * 3;
  else if (y + cardH > innerHeight - margin) y = top - margin - cardH;
  if (y < margin) y = Math.max(margin, Math.min(innerHeight - cardH - margin, bottom - cardH - margin));
  const x = Math.max(margin, Math.min(innerWidth - cardW - margin, rect.left + rect.width / 2 - cardW / 2));
  card.style.left = x + 'px';
  card.style.top = y + 'px';
}
function show(i) {
  step = Math.max(0, Math.min(STEPS.length - 1, i));
  const item = STEPS[step];
  $('#tours').textContent = `Passo ${step + 1} di ${STEPS.length}`;
  $('#tourt').textContent = item.title;
  $('#tourp').textContent = item.text;
  $('#tourprev').hidden = step === 0;
  $('#tournext').textContent = step === STEPS.length - 1 ? 'Ho capito' : 'Avanti';
  $('#tour').hidden = false;
  $('#tour').dataset.step = String(step + 1);
  place();
  requestAnimationFrame(place);
  $('#tournext').focus({ preventScroll: true });
}
function startTour() {
  if (document.body.dataset.v !== 'play') return false;
  show(0);
  return true;
}
function endTour() {
  if (step < 0) return;
  step = -1;
  $('#tour').hidden = true;
  store.set(TOUR_KEY, '1');
  const back = $('#cmenu'); /* «?» è nel Menu ≡, che si chiude quando parte il tour */
  if (back && back.getClientRects().length) back.focus({ preventScroll: true });
}
const tourSeen = () => store.get(TOUR_KEY) === '1';
/* solo alla prima partita creata qui: le campagne importate o ricevute dal Master non lo fanno partire */
function maybeAutoStart() {
  if (tourSeen() || step >= 0) return;
  setTimeout(() => {
    if (!tourSeen() && step < 0) startTour();
  }, 700);
}

$('#tourb').onclick = () => (step >= 0 ? endTour() : startTour());
$('#tourskip').onclick = endTour;
$('#tourprev').onclick = () => show(step - 1);
$('#tournext').onclick = () => (step >= STEPS.length - 1 ? endTour() : show(step + 1));
document.addEventListener('keydown', event => {
  if (step >= 0 && event.key === 'Escape' && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    endTour();
  }
});
addEventListener('resize', place);
document.addEventListener('scroll', place, true);
new MutationObserver(() => {
  if (step >= 0 && document.body.dataset.v !== 'play') endTour();
}).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
Events.on('quickStart', maybeAutoStart);
Events.on('campaignCreated', maybeAutoStart);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { startTour, endTour, tourSeen });
Object.defineProperty(UI, 'tourStep', { get: () => step, enumerable: true, configurable: true });
})(window.Cronache);
