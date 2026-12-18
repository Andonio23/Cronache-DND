/* =====================================================================================
   GRIMORIO — js/ui/backup-panel.js
   Menu ≡ → Impostazioni & Esporta (Fase 11B): «⤓ Esporta backup completo» (#bkexp), «⤒ Ripristina backup» (#bkimp →
   #bkfile), spazio occupato e protezione dalla pulizia automatica (#stqt, #stpers). La logica dei dati sta in
   js/core/backup.js e js/core/storage-adapter.js; qui solo i comandi e i messaggi.
   Il #bak delle Impostazioni e «Importa file» (UI.importFile, per un file «grimorio-backup») usano le stesse funzioni.
   Fase 11E: «🐞 Segnala problema» (#rpb → dialogo #rpd): anteprima integrale (#rpp) del report di Core.Diagnostics
   (js/core/diagnostics.js), «Copia report» (#rpcopy) e «Scarica .txt» (#rpdl) copiano o scaricano ESATTAMENTE il testo
   mostrato. Nessun invio automatico: il report non lascia mai il dispositivo da solo.
   ===================================================================================== */
(function (C) {
'use strict';
const { Core, UI, Engine, Events } = C;
const { $ } = Core;

const toast = (msg, kind) => UI.Toast.show(msg, { kind });
const sizeText = bytes =>
  bytes >= 1073741824
    ? (bytes / 1073741824).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' GB'
    : (bytes / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB';
const dateText = iso => {
  try {
    return new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (err) {
    return iso;
  }
};

/* ---------- esportazione ---------- */
let exporting = false;
async function exportFullBackup() {
  if (exporting) return;
  exporting = true;
  try {
    const { text, counts } = await Core.Backup.build();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = Core.Backup.fileName() + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    toast(`Backup completo esportato: ${counts.camps} campagne e ${counts.pgs} personaggi, senza chiavi API.`, 'ok');
  } catch (err) {
    toast('Esportazione del backup non riuscita: ' + ((err && err.message) || 'errore') + '.', 'err');
  } finally {
    exporting = false;
    renderStorageInfo();
  }
}

/* ---------- ripristino ---------- */
let restoring = false;
async function restoreBackup(input) {
  if (restoring) return false;
  if (UI.busy || Engine.rolling) {
    toast('Attendi che il Narratore o i dadi abbiano finito, poi riprova.', 'err');
    return false;
  }
  if (Core.lobby && Core.lobby.role && Core.lobby.role !== 'solo') {
    toast('Esci dalla stanza multigiocatore prima di ripristinare un backup.', 'err');
    return false;
  }
  const check = Core.Backup.validate(input);
  if (!check.ok) {
    toast('Backup non valido: ' + check.error + ' I dati di questo dispositivo non sono stati toccati.', 'err');
    return false;
  }
  const sum = check.summary;
  const confirmed = await UI.Toast.ask(
    `Ripristinare il backup del ${dateText(sum.exportedAt)}${sum.appVersion ? ` (v${sum.appVersion})` : ''}? ` +
      `Contiene ${sum.camps} campagne e ${sum.pgs} personaggi e SOSTITUISCE quelli di questo dispositivo ` +
      `(ora ${Core.campaignIndex.length} campagne e ${Core.roster.length} personaggi), con le preferenze. ` +
      'Le chiavi API già salvate qui restano. Al termine GRIMORIO si ricarica.',
    'Ripristina',
    'Annulla'
  );
  if (!confirmed) return false;
  restoring = true;
  try {
    await Core.Backup.restore(check.data);
  } catch (err) {
    restoring = false;
    toast(
      'Ripristino non riuscito (' +
        ((err && err.message) || 'errore') +
        '). ' +
        (err && err.rolledBack === false
          ? 'Non è stato possibile tornare del tutto ai dati di prima: non chiudere la pagina ed esporta subito un backup.'
          : 'I dati di prima sono stati conservati.'),
      'err'
    );
    return false;
  }
  toast('Backup ripristinato: ricarico GRIMORIO…', 'ok');
  Events.emit('backupRestored', sum);
  setTimeout(() => location.reload(), 900);
  return true;
}
async function restoreFromFile(file) {
  let text;
  try {
    text = await file.text();
  } catch (err) {
    toast('Impossibile leggere il file scelto. I dati di questo dispositivo non sono stati toccati.', 'err');
    return false;
  }
  return restoreBackup(text);
}

/* ---------- spazio e persistenza ---------- */
async function renderStorageInfo() {
  const textEl = $('#stqt'),
    button = $('#stpers');
  if (!textEl) return;
  const kind = Core.storage.kind;
  const parts = [kind === 'idb' ? 'Archivio: IndexedDB' : kind === 'ls' ? 'Archivio di riserva: localStorage (~5 MB)' : 'Archivio solo in memoria'];
  const est = await Core.storage.estimate();
  if (est && est.usage >= 0) parts.push(`spazio usato ${sizeText(est.usage)}` + (est.quota ? ` su ~${sizeText(est.quota)}` : ''));
  if (est && est.persisted === true) parts.push('protetto dalla pulizia automatica');
  textEl.textContent = parts.join(' · ') + '.';
  const canPersist = !!(navigator.storage && typeof navigator.storage.persist === 'function');
  if (button) button.hidden = !canPersist || !est || est.persisted === true;
}
async function askPersist() {
  const granted = await Core.storage.persist();
  if (granted === true) toast('Dati protetti: il browser non li cancellerà per fare spazio.', 'ok');
  else if (granted === false)
    toast('Il browser per ora non concede la protezione: di solito la dà ai siti usati spesso o installati come app.');
  renderStorageInfo();
}

/* ---------- «Segnala problema» (Fase 11E) ---------- */
let reportText = '',
  reportSeq = 0;
const reportStatus = text => {
  const elem = $('#rpst');
  if (elem) elem.textContent = text;
};
const reportButtons = enabled =>
  ['#rpcopy', '#rpdl'].forEach(sel => {
    const button = $(sel);
    if (button) button.disabled = !enabled;
  });
async function openReport() {
  const dialog = $('#rpd'),
    area = $('#rpp');
  if (!dialog || !area) return '';
  const seq = ++reportSeq;
  reportText = '';
  area.value = 'Preparo il report…';
  reportButtons(false);
  reportStatus('');
  if (!dialog.open) dialog.showModal();
  let text;
  try {
    text = await Core.Diagnostics.report();
  } catch (err) {
    text = 'GRIMORIO — Segnala problema\nVersione app: v' + Core.APP_VERSION + '\nReport non disponibile su questo browser.';
  }
  if (seq !== reportSeq) return reportText;
  reportText = text;
  area.value = text;
  area.scrollTop = 0;
  reportButtons(true);
  return text;
}
async function copyReport() {
  if (!reportText) return false;
  let copied = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(reportText);
      copied = true;
    }
  } catch (err) {}
  if (!copied) {
    const area = $('#rpp');
    try {
      area.focus();
      area.select();
      copied = document.execCommand('copy');
    } catch (err) {}
  }
  reportStatus(copied ? 'Report copiato negli appunti: incollalo dove ti serve.' : 'Copia non riuscita: seleziona il testo qui sopra e copialo a mano.');
  return copied;
}
function downloadReport() {
  if (!reportText) return false;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([reportText], { type: 'text/plain;charset=utf-8' }));
  link.download = Core.Backup.fileName().replace('grimorio-backup-', 'grimorio-report-') + '.txt'; // stessa data locale del backup
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
  reportStatus('Report scaricato come file .txt.');
  return true;
}

$('#rpb')?.addEventListener('click', openReport);
$('#rpx')?.addEventListener('click', () => $('#rpd').close());
$('#rpcopy')?.addEventListener('click', copyReport);
$('#rpdl')?.addEventListener('click', downloadReport);
$('#bkexp')?.addEventListener('click', exportFullBackup);
$('#bkimp')?.addEventListener('click', () => $('#bkfile').click());
$('#bkfile')?.addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) restoreFromFile(file);
});
$('#stpers')?.addEventListener('click', askPersist);
$('#cmenu')?.addEventListener('click', () => setTimeout(renderStorageInfo, 0));
Events.on('booted', renderStorageInfo);

/* ----- esportazione nel namespace ----- */
Object.assign(UI, { exportFullBackup, restoreBackup, restoreFromFile, renderStorageInfo, openReport });
})(window.Cronache);
