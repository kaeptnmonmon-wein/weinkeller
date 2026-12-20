// Das Menü (⋮): Ergebnis einfügen, Standorte, Sicherung und Einlesen, Kurzanleitung.

import { html } from './html.js';
import { showPanel, showToast } from './overlay.js';
import { flushChanges, getData, refreshData } from './changes.js';
import { pasteResult } from './capture.js';
import { openLocationManager } from './locations.js';
import { buildExports, collectData, deliverFile, importBackup } from './exchange.js';
import { formatTimestamp } from './model.js';
import { APP_VERSION } from './update.js';

const REMINDER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const LAST_BACKUP_KEY = 'weinkeller-letzte-sicherung';
const SKIP_PHOTOS_KEY = 'weinkeller-ohne-fotos';

const FILE_ACTIONS = { 'export-json': 'json', 'export-html': 'html', 'export-csv': 'csv' };
const ACTIONS = { paste: () => pasteResult(), locations: openLocationManager, help: showHelp };
const STORE_LABELS = { wines: 'Weine', drinks: 'Getrunken', locations: 'Standorte', photos: 'Fotos' };

/* ---------- Merkzettel dieses Geräts ---------- */

// Gehört nicht in die Sicherung: Jedes Gerät hat seine eigene letzte Sicherung.
function recall(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Nur ein Komfortwert; ohne ihn erinnert das Menü eben öfter. */ }
}

function backupNote() {
  if (getData().wines.length === 0) return '';
  const last = Date.parse(recall(LAST_BACKUP_KEY) ?? '');
  if (Number.isNaN(last)) return html`<p class="backupnote due">Auf diesem Gerät gibt es noch keine Sicherung. Bitte eine anlegen.</p>`;
  const isDue = Date.now() - last > REMINDER_DAYS * DAY_MS;
  return html`<p class="backupnote${isDue ? ' due' : ''}">Letzte Sicherung: ${formatTimestamp(last)}${isDue ? '. Bitte wieder sichern.' : ''}</p>`;
}

/* ---------- Einlesen ---------- */

function describeStats(stats) {
  const lines = Object.entries(STORE_LABELS).map(([name, label]) => {
    const { added, changed, removed } = stats[name];
    const parts = [[added, 'neu'], [changed, 'geändert'], [removed, 'gelöscht']].filter(([count]) => count > 0)
      .map(([count, word]) => `${count} ${word}`);
    return parts.length ? html`<p><strong>${label}:</strong> ${parts.join(', ')}</p>` : '';
  }).filter(Boolean);
  return lines.length ? lines : html`<p>Nichts geändert: Dieses Gerät war schon auf dem Stand der Sicherung oder neuer.</p>`;
}

async function runImport(file) {
  try {
    await flushChanges();
    const { stats, skipped, exportedAt } = await importBackup(file);
    await refreshData();
    showPanel({
      title: 'Sicherung eingelesen',
      body: html`${exportedAt ? html`<p class="fieldnote">Stand vom ${new Date(exportedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })} Uhr</p>` : ''}
        ${describeStats(stats)}
        ${skipped ? html`<p class="fieldhint">${skipped} ungültige Einträge übersprungen.</p>` : ''}
        <p class="fieldnote">Die Sicherung wurde mit dem Bestand zusammengeführt: Je Eintrag gilt die jüngere Fassung, auch beim Löschen.</p>`,
    });
  } catch (error) {
    showPanel({ title: 'Einlesen nicht möglich', body: html`<p class="confirmtext">${error?.message ?? String(error)}</p>` });
  }
}

export function initMenu() {
  const input = document.getElementById('importfile');
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = ''; // dieselbe Datei soll sich danach erneut wählen lassen
    if (file) await runImport(file);
  });
}

/* ---------- Kurzanleitung ---------- */

function showHelp() {
  showPanel({
    title: 'Kurzanleitung',
    body: html`<div class="help">
      <h3>Weine erfassen</h3>
      <p>Flaschen mit der Kamera-App fotografieren, am besten Vorder- und Rückseite. Dann „+ Wein“ und den fünf Schritten folgen. Jeden Wein vor dem Übernehmen mit dem Etikett vergleichen.</p>
      <p>Ist ein Wein schon erfasst, fragt die App nach: Flaschen hinzufügen oder nur Foto und Recherche erneuern.</p>
      <h3>Flasche finden</h3>
      <p>Ein Tipp auf das Foto zeigt es groß, ein Tipp auf den Namen öffnet den Wein.</p>
      <p>Die Knöpfe über der Liste filtern nach Weinart. „Alkoholfrei“ lässt sich dazu kombinieren, „Alle“ hebt den Filter auf.</p>
      <h3>Wo liegen die Daten?</h3>
      <p>Nur auf diesem Gerät, im Speicher der App. Es gibt kein Konto und keinen Server. Wer die App vom Home-Bildschirm löscht, löscht auch die Weine.</p>
      <h3>Sichern</h3>
      <p>Menü, dann „Sicherung als JSON“. Am iPhone öffnet sich das Teilen-Menü, dort „In Dateien sichern“. Am Mac landet die Datei im Ordner „Downloads“. „Sicherung als HTML“ lässt sich zusätzlich in jedem Browser lesen und durchsuchen.</p>
      <h3>Zurückholen und abgleichen</h3>
      <p>„Sicherung einlesen“ führt zusammen, statt zu ersetzen: Je Wein gilt die jüngere Fassung, auch beim Löschen. So kommen die Weine vom iPhone auf den Mac und umgekehrt.</p>
      <p>Am besten nur auf einem Gerät ändern. Wird derselbe Wein auf beiden geändert, geht die ältere Änderung verloren.</p>
    </div>`,
  });
}

/* ---------- Menü ---------- */

// Ist der Speicher voll, scheitert das Schreiben, aber gerade dann wird die Sicherung gebraucht.
// Dann gelten die angezeigten Weine; gemeldet hat den Fehler schon der Schreibvorgang selbst.
async function collectCurrentData() {
  try {
    await flushChanges();
    return await collectData();
  } catch {
    return { ...await collectData(), wines: getData().wines };
  }
}

// Die Dateien liegen fertig vor, bevor das Menü aufgeht: iOS öffnet das Teilen-Menü nur, wenn es direkt
// im Tipp-Ereignis angefordert wird. Deshalb entstehen sie auch beim Umschalten der Fotos sofort neu.
export async function openMenu() {
  const data = await collectCurrentData();
  let withPhotos = recall(SKIP_PHOTOS_KEY) === null;
  let files = buildExports(data, { withPhotos });
  const isEmpty = data.wines.length === 0;
  const disabled = isEmpty ? html`disabled` : '';

  const { panel, close } = showPanel({
    title: 'Menü',
    body: html`<div class="menubody">
      <button type="button" class="menuitem" data-menu-action="paste">Ergebnis einfügen<small>Antwort von Claude aus der Zwischenablage</small></button>
      <button type="button" class="menuitem" data-menu-action="locations">Standorte verwalten<small>Anlegen, umbenennen, löschen</small></button>
      ${backupNote()}
      <button type="button" class="menuitem" data-menu-action="export-json" ${disabled}>Sicherung als JSON<small>Zum Zurückholen und für den Abgleich mit dem Mac</small></button>
      <button type="button" class="menuitem" data-menu-action="export-html" ${disabled}>Sicherung als HTML<small>Dasselbe, zusätzlich in jedem Browser lesbar</small></button>
      <label class="menuitem menucheck"><input type="checkbox" name="withPhotos" ${withPhotos ? html`checked` : ''}><span>Fotos mitsichern<small data-size></small></span></label>
      <button type="button" class="menuitem" data-menu-action="export-csv" ${disabled}>Liste als CSV<small>Für Numbers oder Excel, keine Sicherung</small></button>
      <button type="button" class="menuitem" data-menu-action="import">Sicherung einlesen<small>JSON oder HTML, führt mit dem Bestand zusammen</small></button>
      <button type="button" class="menuitem" data-menu-action="help">Kurzanleitung<small>Erfassen, sichern, zurückholen, abgleichen</small></button>
      <p class="backupnote">Fassung ${APP_VERSION}</p>
    </div>`,
  });

  const showSize = () => {
    const megabytes = files.json.text.length / 1024 / 1024;
    panel.querySelector('[data-size]').textContent = `Größe der Sicherung: ${megabytes < 0.1 ? 'unter 0,1' : megabytes.toFixed(1).replace('.', ',')} MB`;
  };
  showSize();
  panel.querySelector('[name="withPhotos"]').addEventListener('change', (event) => {
    withPhotos = event.target.checked;
    remember(SKIP_PHOTOS_KEY, withPhotos ? null : '1');
    files = buildExports(data, { withPhotos });
    showSize();
  });

  panel.addEventListener('click', (event) => {
    const action = event.target.closest('[data-menu-action]')?.dataset.menuAction;
    if (!action) return;
    if (action in FILE_ACTIONS) {
      const delivery = deliverFile(files[FILE_ACTIONS[action]]); // zuerst und ohne await, siehe oben
      close();
      delivery.then((how) => {
        if (how === 'cancelled') return;
        if (action !== 'export-csv') remember(LAST_BACKUP_KEY, new Date().toISOString());
        showToast(how === 'shared' ? 'Datei übergeben.' : 'Datei geladen, siehe Ordner „Downloads“.');
      }).catch((error) => showToast(error?.message ?? 'Die Datei konnte nicht ausgegeben werden.'));
      return;
    }
    if (action === 'import') {
      document.getElementById('importfile').click(); // ebenfalls direkt im Tipp-Ereignis
      close();
      return;
    }
    close();
    ACTIONS[action]();
  });
}
