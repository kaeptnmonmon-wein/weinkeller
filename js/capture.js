// Erfassen per Foto: Auftrag kopieren, Antwort einfügen, jeden erkannten Wein einzeln prüfen.

import { html } from './html.js';
import { showForm, showPanel, showToast } from './overlay.js';
import { commitChanges, findWine, wineTitle } from './changes.js';
import { openWineDialog, researchDetails } from './dialogs.js';
import { copyPrompt, readResult } from './chat.js';
import { getBatch, MAX_BATCH, readPhotos, setBatch } from './batch.js';
import { cropPhoto } from './crop.js';
import { effectiveWindow, formatWindow, formatWines } from './model.js';

// Erkannte Weine, die noch niemand geprüft hat. Bleibt erhalten, wenn das Fenster versehentlich zugeht.
let queue = [];
let total = 0;
let lastLocationId = null;

export function openCapture() {
  const { panel, close } = showPanel({
    title: 'Wein erfassen',
    body: html`
      ${queue.length ? html`<button type="button" class="btn primary wide" data-capture="continue">Weiter prüfen: noch ${formatWines(queue.length)}</button>` : ''}
      <section class="capturesteps">
        <h3>Mit Foto</h3>
        <ol>
          <li><label class="btn wide photobtn"><span data-batch-label></span><input type="file" name="batch" accept="image/*" multiple></label>
            <div class="photostrip" data-batch hidden></div>
            <p class="fieldnote" data-batch-note></p>
            <button type="button" class="btn ghost" data-capture="discard" hidden>Fotos verwerfen</button></li>
          <li><button type="button" class="btn primary wide" data-capture="copy">Auftrag kopieren</button></li>
          <li><span>Im Claude-Chat einfügen, <strong>dieselben Fotos in derselben Reihenfolge</strong> anhängen und senden.</span>
            <a class="btn wide" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude öffnen</a></li>
          <li><span>Die Antwort kopieren, am besten mit dem Kopierknopf am Codeblock, und hierher zurückkommen.</span></li>
          <li><button type="button" class="btn primary wide" data-capture="paste">Ergebnis einfügen</button></li>
        </ol>
      </section>
      <section class="formsection"><h3>Ohne Foto</h3>
        <button type="button" class="btn wide" data-capture="manual">Von Hand eingeben</button></section>`,
  });
  wireBatch(panel);
  panel.addEventListener('click', (event) => {
    const action = event.target.closest('[data-capture]')?.dataset.capture;
    if (!action) return;
    if (action === 'copy') {
      copyPrompt(null, getBatch().length);
      return;
    }
    if (action === 'discard') {
      setBatch([]);
      showBatch(panel);
      return;
    }
    if (action === 'paste') {
      pasteResult(close);
      return;
    }
    close();
    if (action === 'continue') reviewNext();
    else openWineDialog();
  });
}

const DEFAULT_NOTE = 'Am besten vorher mit der Kamera-App aufnehmen, ein Foto je Flasche: Dann findest du sie auch im Chat. Ohne Auswahl hier geht es auch, nur ohne Bild.';

function showBatch(panel, note = '') {
  const photos = getBatch();
  const strip = panel.querySelector('[data-batch]');
  strip.replaceChildren(...photos.map((photo, index) => {
    const figure = document.createElement('span');
    const number = document.createElement('small');
    number.textContent = index + 1;
    if (photo !== null) {
      const thumb = document.createElement('img');
      thumb.src = photo.thumb;
      thumb.alt = `Foto ${index + 1}`;
      figure.append(thumb);
    }
    figure.append(number);
    return figure;
  }));
  strip.hidden = panel.querySelector('[data-capture="discard"]').hidden = photos.length === 0;
  panel.querySelector('[data-batch-label]').textContent = photos.length === 0 ? 'Fotos auswählen' : 'Andere Fotos auswählen';
  panel.querySelector('[data-batch-note]').textContent = note
    || (photos.length === 0 ? DEFAULT_NOTE : 'Die Nummern zeigen die Reihenfolge für den Chat.');
}

function wireBatch(panel) {
  showBatch(panel);
  const input = panel.querySelector('[name="batch"]');
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    if (files.length === 0) return;
    if (files.length > MAX_BATCH) {
      showBatch(panel, `Bitte höchstens ${MAX_BATCH} Fotos auf einmal auswählen.`);
      return;
    }
    input.disabled = true;
    panel.querySelector('[data-batch-label]').textContent = 'Fotos werden verkleinert …';
    const photos = await readPhotos(files);
    input.disabled = false;
    const failed = photos.flatMap((photo, index) => (photo === null ? [index + 1] : []));
    setBatch(failed.length === photos.length ? [] : photos);
    showBatch(panel, failed.length ? `Nicht lesbar: Foto ${failed.join(', ')}.` : '');
  });
}

// Zugriff auf die Zwischenablage direkt im Tipp-Ereignis; iOS fragt dabei mit „Einsetzen“ nach.
export async function pasteResult(onAccepted = () => {}) {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    onAccepted();
    openPasteDialog('', 'Die App durfte die Zwischenablage nicht lesen. Bitte den Text hier selbst einfügen.');
    return;
  }
  onAccepted();
  try {
    accept(readResult(text));
  } catch (error) {
    openPasteDialog(text, error.message);
  }
}

function openPasteDialog(text, message) {
  let found = null;
  const { form } = showForm({
    title: 'Ergebnis einfügen',
    submitLabel: 'Weiter',
    body: html`<p class="fieldnote">${message}</p>
      <div class="field"><textarea class="longtext" name="result" aria-label="Antwort von Claude">${text}</textarea></div>`,
    onSubmit: async () => { found = readResult(form.elements.result.value); },
    afterSubmit: () => accept(found),
  });
}

// Ohne brauchbare Nummer wird nur zugeordnet, was eindeutig ist; lieber kein Bild als ein falsches.
function pickPhoto(photos, result, index, count) {
  if (photos.length === 1) return photos[0];
  if (result.photo !== null) return photos[result.photo - 1] ?? null;
  return photos.length === count ? photos[index] : null;
}

function accept(results) {
  const photos = getBatch();
  const entries = results.map((result, index) => ({ ...result, photos, shot: pickPhoto(photos, result, index, results.length) }));
  queue = [...queue, ...entries];
  total = queue.length;
  reviewNext();
}

function finishCurrent() {
  const { photos } = queue.shift();
  // Inzwischen neu gewählte Fotos gehören schon zum nächsten Durchgang.
  if (photos === getBatch() && !queue.some((entry) => entry.photos === photos)) setBatch([]);
  if (queue.length > 0) reviewNext();
  else showToast('Alle Weine geprüft.');
}

function reviewNext() {
  const [current] = queue;
  if (!current) return;
  const position = total > 1 ? ` (${total - queue.length + 1} von ${total})` : '';
  const known = current.ref ? findWine(current.ref) : null;
  if (known) reviewResearch(current, known, position);
  else reviewWine(current, position);
}

const issueList = (issues) => (issues.length
  ? html`<div class="fieldhint">${issues.map((issue) => html`<p>${issue}</p>`)}</div>` : '');

// Schneidet auf das Etikett zu, wenn Claude seine Lage genannt hat; sonst gilt das ganze Foto.
async function preparePhoto(shot, box) {
  if (!shot) return null;
  const whole = { image: shot.thumb, source: shot.full, box: null };
  if (!box) return whole;
  return cropPhoto(shot.full, box).then((image) => ({ ...whole, image, box })).catch(() => whole);
}

async function reviewWine({ wine, research, issues, shot, labelBox, photos }, position) {
  const photo = await preparePhoto(shot, labelBox);
  openWineDialog(null, {
    title: `Erkannten Wein prüfen${position}`,
    draft: { ...wine, bottleSize: wine.bottleSize ?? undefined, research, quality: research.suggestedQuality, locationId: lastLocationId },
    photo,
    photos,
    intro: html`<p class="fieldnote">Bitte mit dem Etikett vergleichen. ${photo ? 'Passt das Foto? Zu ergänzen sind meist nur Flaschen und Standort.' : 'Zu ergänzen sind meist nur Flaschen, Standort und Foto.'}</p>${issueList(issues)}`,
    cancelLabel: 'Überspringen',
    onCancel: finishCurrent,
    onSaved: (locationId) => {
      lastLocationId = locationId;
      finishCurrent();
    },
  });
}

function reviewResearch({ wine: found, research, issues }, wine, position) {
  const before = formatWindow(effectiveWindow({ research: wine.research })) || 'unbekannt';
  const after = formatWindow(effectiveWindow({ research })) || 'unbekannt';
  const isOwn = effectiveWindow(wine)?.origin === 'eigene Angabe';
  showForm({
    title: `Neue Recherche${position}`,
    cancelLabel: 'Überspringen',
    onCancel: finishCurrent,
    body: html`<p class="confirmtext"><strong>${wineTitle(wine)}</strong>${wine.producer ? html`<br>${wine.producer}` : ''}</p>
      ${found.name ? html`<p class="fieldnote">Recherchiert wurde: ${[found.producer, wineTitle(found)].filter(Boolean).join(', ')}</p>` : ''}
      ${issueList(issues.filter((issue) => !issue.startsWith('Kein Name')))}
      <p>Trinkfenster bisher ${before}, neu ${after}.</p>
      ${isOwn ? html`<p class="fieldnote">Dein eigenes Trinkfenster behält Vorrang.</p>` : ''}
      ${researchDetails(research)}`,
    onSubmit: () => commitChanges({ puts: { wines: [{ ...wine, research }] } }, 'Recherche übernommen.'),
    afterSubmit: finishCurrent,
  });
}
