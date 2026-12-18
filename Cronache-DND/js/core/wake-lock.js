/* =====================================================================================
   GRIMORIO — js/core/wake-lock.js
   Schermo sempre acceso in partita (Fase 11B), con la Screen Wake Lock API (navigator.wakeLock).
   - Preferenza del dispositivo «grimorio_wakelock» ('1' / '0', predefinita attiva), interruttore #wlt nel
     Menu ≡ → Impostazioni & Esporta.
   - Il blocco si chiede solo in partita (body[data-v="play"]) e con la scheda visibile; si rilascia sulla Home, in
     altre viste o con la scheda nascosta, e si richiede da solo quando si torna sull'app (visibilitychange).
   - Senza l'API (browser vecchi, pagina http non sicura) non fa nulla e lo dice nell'interruttore: nessun errore in
     console. Un rifiuto del browser (risparmio energetico, permessi) resta una nota nell'interruttore.
   Pubblica Core.WakeLock { supported, active, enabled, setEnabled, sync } ed emette Events 'wakeLock' { active }.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events } = C;
const { $, store } = Core;
const PREF_KEY = 'grimorio_wakelock';

let pref = store.get(PREF_KEY) !== '0',
  sentinel = null,
  requesting = false,
  refused = false;

const supported = () => {
  try {
    return !!(navigator.wakeLock && typeof navigator.wakeLock.request === 'function');
  } catch (err) {
    return false;
  }
};
const wanted = () => pref && document.body.dataset.v === 'play' && document.visibilityState === 'visible';

function release() {
  const current = sentinel;
  sentinel = null;
  if (current) {
    try {
      Promise.resolve(current.release()).catch(() => {});
    } catch (err) {}
  }
}
async function sync() {
  if (!supported()) {
    render();
    return;
  }
  if (!wanted()) {
    if (sentinel) {
      release();
      Events.emit('wakeLock', { active: false });
    }
    render();
    return;
  }
  if (sentinel || requesting) return;
  requesting = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    refused = false;
    /* la vista può essere cambiata durante la richiesta: senza più bisogno, si rilascia subito */
    if (!wanted()) {
      Promise.resolve(lock.release()).catch(() => {});
    } else {
      sentinel = lock;
      try {
        lock.addEventListener('release', () => {
          if (sentinel === lock) sentinel = null;
          render();
        });
      } catch (err) {}
      Events.emit('wakeLock', { active: true });
    }
  } catch (err) {
    sentinel = null;
    refused = true;
  } finally {
    requesting = false;
    render();
  }
}
function setEnabled(on) {
  pref = !!on;
  store.set(PREF_KEY, pref ? '1' : '0');
  refused = false;
  sync();
  render();
}
function render() {
  const button = $('#wlt');
  if (!button) return;
  button.setAttribute('aria-pressed', String(pref));
  const note = button.querySelector('.wlst');
  if (!note) return;
  note.textContent = !supported()
    ? pref
      ? 'Non disponibile in questo browser'
      : 'Spento'
    : !pref
      ? 'Spento'
      : sentinel
        ? 'Attivo ora'
        : refused && document.body.dataset.v === 'play'
          ? 'Negato dal browser'
          : 'Si attiva in partita';
}

$('#wlt')?.addEventListener('click', () => setEnabled(!pref));
document.addEventListener('visibilitychange', sync);
new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-v'] });
render();

/* ----- esportazione nel namespace ----- */
Object.assign(Core, {
  WakeLock: {
    supported,
    get active() {
      return !!sentinel;
    },
    get enabled() {
      return pref;
    },
    setEnabled,
    sync
  }
});
})(window.Cronache);
