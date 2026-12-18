/* =====================================================================================
   GRIMORIO — js/core/pwa.js (Fase 11D)
   Controller dell'app installabile: registra ./sw.js, propone l'aggiornamento e il pulsante «Installa GRIMORIO».
   - Il Service Worker si registra solo su https: o su localhost / 127.0.0.1 (su file:// non fa nulla, zero errori),
     con { scope: './', updateViaCache: 'none' }: sw.js è sempre letto dalla rete per scoprire una nuova versione.
   - Una nuova versione resta «in attesa» (sw.js non chiama skipWaiting da solo): il banner #pwaup propone «Aggiorna»
     (manda SKIP_WAITING e ricarica SOLO al controllerchange) o «Dopo». Se il Narratore sta scrivendo, un dado sta
     rotolando o un salvataggio è in sospeso, l'aggiornamento aspetta che la partita sia ferma.
   - beforeinstallprompt non apre mai popup da solo: mostra il pulsante #pwai nel Menu ≡ → Impostazioni & Esporta;
     su iPhone/iPad (Safari, che non ha l'evento) solo la nota #pwaios con «Condividi → Aggiungi alla schermata Home».
   Si carica dopo js/ui/app.js: UI.toast, UI.busy, Engine.rolling e Core.storage si leggono solo quando servono.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, UI, Engine } = C;

const SW_URL = './sw.js';
const IDLE_POLL = 800;
const UPDATE_CHECK = 30 * 60 * 1000; // al ritorno sulla scheda, al massimo una verifica ogni 30 minuti

const $ = id => document.getElementById(id);
const supported = () =>
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' ||
    (location.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)));

let registration = null,
  waitingWorker = null,
  installPrompt = null,
  reloading = false,
  wantReload = false,
  idleTimer = null,
  lastCheck = 0;

/* la partita è ferma: nessuna risposta del Narratore, nessun dado in volo, nessun salvataggio in sospeso */
const gameIdle = () => !UI.busy && !Engine.rolling && !Core.storage.pending();

/* ----- banner «Nuova versione disponibile» ----- */
function showUpdate(worker) {
  waitingWorker = worker;
  const box = $('pwaup');
  if (box) box.hidden = false;
}
function hideUpdate() {
  const box = $('pwaup');
  if (box) box.hidden = true;
}
function sendSkip() {
  if (!waitingWorker) return;
  wantReload = true;
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}
function applyUpdate() {
  if (!waitingWorker) return false;
  hideUpdate();
  if (gameIdle()) {
    sendSkip();
    return true;
  }
  UI.toast('Aggiornamento in attesa: parte appena il Narratore e i dadi hanno finito.');
  clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    if (!gameIdle()) return;
    clearInterval(idleTimer);
    idleTimer = null;
    sendSkip();
  }, IDLE_POLL);
  return true;
}
function later() {
  hideUpdate();
}

/* un worker appena installato mentre un altro controlla la pagina = aggiornamento in attesa */
function track(worker) {
  if (!worker) return;
  const check = () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
  };
  check();
  worker.addEventListener('statechange', check);
}

async function register() {
  if (!supported() || registration) return registration;
  try {
    registration = await navigator.serviceWorker.register(SW_URL, { scope: './', updateViaCache: 'none' });
  } catch (err) {
    console.warn('GRIMORIO: Service Worker non registrato', err);
    return null;
  }
  if (registration.waiting && navigator.serviceWorker.controller) showUpdate(registration.waiting);
  else track(registration.installing); // pagina aperta a installazione già in corso: updatefound è già passato
  registration.addEventListener('updatefound', () => track(registration.installing));
  lastCheck = Date.now();
  return registration;
}

/* ricarica solo dopo un «Aggiorna» esplicito: la prima installazione (clients.claim) non ricarica nulla */
function onControllerChange() {
  if (!wantReload || reloading) return;
  reloading = true;
  location.reload();
}

function checkForUpdate() {
  if (!registration || document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK) return;
  lastCheck = Date.now();
  registration.update().catch(() => {});
}

/* ----- installazione ----- */
const standalone = () =>
  (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const iosSafari = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function renderInstall() {
  const btn = $('pwai'),
    note = $('pwaios');
  if (btn) btn.hidden = !installPrompt;
  if (note) note.hidden = !(supported() && !installPrompt && iosSafari() && !standalone());
}
async function install() {
  const prompt = installPrompt;
  if (!prompt) return false;
  installPrompt = null;
  renderInstall();
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    return !!choice && choice.outcome === 'accepted';
  } catch (err) {
    return false;
  }
}

function init() {
  const up = $('pwago'),
    no = $('pwalater'),
    btn = $('pwai');
  if (up) up.addEventListener('click', applyUpdate);
  if (no) no.addEventListener('click', later);
  if (btn) btn.addEventListener('click', install);
  renderInstall();
  if (!supported()) return;
  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    renderInstall();
  });
  addEventListener('appinstalled', () => {
    installPrompt = null;
    renderInstall();
    UI.toast('GRIMORIO è installato: lo trovi tra le app del dispositivo.', 'ok');
  });
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
  document.addEventListener('visibilitychange', checkForUpdate);
  if (document.readyState === 'complete') register();
  else addEventListener('load', () => register(), { once: true });
}
init();

/* ----- esportazione nel namespace ----- */
Core.Pwa = {
  SW_URL,
  supported,
  register,
  applyUpdate,
  later,
  install,
  get registration() {
    return registration;
  },
  get updateWaiting() {
    return !!waitingWorker;
  },
  get canInstall() {
    return !!installPrompt;
  }
};
})(window.Cronache);
