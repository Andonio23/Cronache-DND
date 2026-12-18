/* =====================================================================================
   GRIMORIO — js/ui/table-tv.js
   Schermo Tavolo cinematografico (Fase 10) e dadi condivisi.
   - Dado sincronizzato: quando un personaggio tira (sul Master o chiedendolo da un dispositivo), il Master manda a
     tutti un messaggio DICE costruito campo per campo in js/net/sync.js (solo dadi, etichetta, bonus e la CD delle
     prove; mai la CA dei mostri né i tiri del Narratore). Lo Schermo Tavolo lo mostra sempre come d20 3D gigante
     (versione ferma con prefers-reduced-motion); un Giocatore solo se ha l'Animazione 3D accesa. Al massimo 3 in coda.
   - Banner del dialogo: sullo Schermo Tavolo, quando un PNG parla nell'ultimo messaggio del Narratore (UI.npcSpeaker,
     stessa regola della card in cronaca), compare in basso un banner con ritratto, nome, ruolo e la battuta.
   - Il palco della scena (js/ui/scene-stage.js) sullo Schermo Tavolo è sempre aperto e grande (css/components.css).
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, Events, UI } = C;
const { $, escapeHtml, prefersReducedMotion } = Core;

const isDisplay = () => !!(Core.lobby && Core.lobby.role === 'display');
let queue = Promise.resolve(),
  pending = 0,
  received = 0,
  shown = 0,
  last = null;

Events.on('remoteDice', msg => {
  if (!msg || !Core.game.remote) return;
  received++;
  const display = isDisplay();
  if (!UI.Dice3D || (!display && !UI.Dice3D.enabled()) || pending >= 3) return;
  pending++;
  queue = queue.then(async () => {
    try {
      last = msg;
      shown++;
      await UI.Dice3D.play({
        dice: msg.dice,
        label: msg.label,
        res: msg.res,
        info: msg.info,
        big: display,
        physical: prefersReducedMotion() || !UI.Dice3D.pref
      });
    } catch (err) {
    } finally {
      pending--;
    }
  });
});

/* ================= banner del dialogo sullo Schermo Tavolo ================= */
const banner = $('#tvnpc');
let seen = '',
  timer = 0;
function showBanner(speaker) {
  if (!banner) return;
  banner.innerHTML = `${UI.npcPortrait ? UI.npcPortrait(speaker.n, 'tvp') : ''}<div class="tvt"><b>${escapeHtml(speaker.n)}</b>${speaker.r ? `<small>${escapeHtml(speaker.r)}</small>` : ''}<q>${escapeHtml(speaker.line)}</q></div>`;
  banner.hidden = false;
  banner.classList.remove('out');
  clearTimeout(timer);
  timer = setTimeout(() => {
    banner.classList.add('out');
    timer = setTimeout(() => (banner.hidden = true), 600);
  }, 14000);
}
function checkDialogue() {
  if (!isDisplay() || !Core.game.remote || !UI.npcSpeaker) return;
  const entry = [...Core.game.log].reverse().find(item => item && item.r === 'dm' && !item.aside);
  if (!entry) return;
  const key = Core.game.log.length + ':' + entry.t.length;
  if (key === seen) return;
  seen = key;
  const speaker = UI.npcSpeaker(entry.t);
  if (speaker) showBanner(speaker);
}
Events.on('remote', ({ parts }) => {
  if (parts && (parts.log || parts.meta)) checkDialogue();
});
Events.on('remoteLeft', () => {
  if (banner) banner.hidden = true;
  clearTimeout(timer);
});

/* ----- esportazione nel namespace ----- */
UI.TableTv = {
  isDisplay,
  showBanner,
  get received() {
    return received;
  },
  get shown() {
    return shown;
  },
  get last() {
    return last;
  }
};
})(window.Cronache);
