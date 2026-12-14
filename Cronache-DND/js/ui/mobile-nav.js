/* =====================================================================================
   CRONACHE — js/ui/mobile-nav.js
   Barra a schede inferiore per smartphone (≤ 768px, solo in partita): Storia (la cronaca),
   Eroe (la scheda nel cassetto laterale) e Mappa (la mappa tattica nel cassetto), con badge
   di notifica: Storia quando tocca a te o c'è un tiro da fare mentre guardi altro, Eroe con i
   PF bassi, Mappa come il badge esistente della mappa (#mtbd, js/ui/render-map.js).
   Con la tastiera virtuale aperta (casella di testo a fuoco su un dispositivo touch, o area
   visibile ridotta da visualViewport) la barra si ritira: body.kbd. Il cassetto resta quello
   di js/ui/app.js (UI.Drawer): qui si sceglie solo quale scheda mostrare.
   Caricato prima di js/ui/app.js: UI.Drawer e il resto si leggono solo al momento del tocco.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Engine, Events, UI } = C;
const { $, $$ } = Core;

const phone = matchMedia('(max-width: 768px)'),
  coarse = matchMedia('(pointer: coarse)');
const bar = $('#mtab');

/* sezione attiva: il cassetto chiuso è la Storia; aperto, dipende dalla scheda scelta nella barra laterale */
function current() {
  if (!document.body.classList.contains('sb')) return 'storia';
  return $('.tabs [data-t="m"]')?.getAttribute('aria-selected') === 'true' ? 'mappa' : 'eroe';
}
function openSection(section, from) {
  if (section === 'storia') {
    UI.Drawer.close(false);
    $('#log').scrollTop = $('#log').scrollHeight;
  } else {
    $(`.tabs [data-t="${section === 'mappa' ? 'm' : 'a'}"]`).click();
    if (UI.Drawer.current !== 'sb') UI.Drawer.open('sb', from);
  }
  syncTabs();
}
/* c'è qualcosa da fare nella cronaca per il giocatore di questo dispositivo? */
function storyNeedsYou() {
  const game = Core.game;
  if (!game.started) return false;
  const mine = game.remote ? game.you : game.cur;
  if (game.pend.some(card => card.w === mine || card.w < 0)) return true;
  if (Engine.initiativeOpen()) return Engine.initiativeWaiting().includes(mine);
  if (Engine.combatLive()) {
    const active = Engine.currentCombatant();
    return !!active && active.isPg && active.pgIdx === mine && !Engine.isAutoTurn(active);
  }
  return false;
}
function heroNeedsYou() {
  const pg = Core.game.started && Core.currentPg();
  return !!pg && pg.pfmax > 0 && pg.pf <= pg.pfmax / 4;
}
function syncTabs() {
  if (!bar) return;
  const now = current(),
    badges = {
      storia: now !== 'storia' && storyNeedsYou(),
      eroe: now !== 'eroe' && heroNeedsYou(),
      mappa: now !== 'mappa' && !$('#mtbd')?.hidden
    };
  $$('#mtab [data-mt]').forEach(button => {
    const key = button.dataset.mt,
      on = key === now;
    if (on) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    const badge = button.querySelector('.bd');
    badge.hidden = !badges[key];
    button.setAttribute('aria-label', button.querySelector('.mtl').textContent + (badges[key] ? ': c’è qualcosa per te' : ''));
  });
}
bar.addEventListener('click', event => {
  const button = event.target.closest('[data-mt]');
  if (button) openSection(button.dataset.mt, button);
});

/* tastiera virtuale: la barra non deve coprire la casella di testo */
const isTyping = elem => !!elem && elem.matches('textarea, input:not([type=checkbox]):not([type=range]):not([type=button]), select');
function syncKeyboard() {
  const vv = window.visualViewport,
    squeezed = !!vv && vv.height < innerHeight * 0.75,
    typing = coarse.matches && isTyping(document.activeElement);
  document.body.classList.toggle('kbd', phone.matches && (typing || squeezed));
}
/* uscendo dalla casella la barra torna con un attimo di ritardo: il tocco su «Invia» (che toglie il fuoco al
   campo) deve finire sul pulsante prima che il layout si sposti */
let restore = 0;
document.addEventListener('focusin', event => {
  if (!isTyping(event.target)) return; // il fuoco passato a un pulsante aspetta il timer di focusout
  clearTimeout(restore);
  syncKeyboard();
});
document.addEventListener('focusout', () => {
  clearTimeout(restore);
  restore = setTimeout(syncKeyboard, 350);
});
window.visualViewport?.addEventListener('resize', syncKeyboard);
phone.addEventListener('change', () => {
  syncKeyboard();
  syncTabs();
});

/* il cassetto si apre e si chiude anche da altri pulsanti (Scheda, ✕, velo): la barra li segue */
new MutationObserver(syncTabs).observe(document.body, { attributes: true, attributeFilter: ['class'] });
$$('.tabs [data-t]').forEach(tab => new MutationObserver(syncTabs).observe(tab, { attributes: true, attributeFilter: ['aria-selected'] }));
const mapBadge = $('#mtbd');
if (mapBadge) new MutationObserver(syncTabs).observe(mapBadge, { attributes: true, attributeFilter: ['hidden'] });
Events.on('state', syncTabs);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { mobileSection: current, openMobileSection: openSection, syncMobileTabs: syncTabs });
})(window.Cronache);
