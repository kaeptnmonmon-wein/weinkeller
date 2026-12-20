// Erfassen per Foto: Auftrag kopieren, Antwort einfügen, jeden erkannten Wein einzeln prüfen.

import { html } from './html.js';
import { showForm, showPanel, showToast } from './overlay.js';
import { commitChanges, findWine, wineTitle } from './changes.js';
import { openWineDialog, researchDetails } from './dialogs.js';
import { copyPrompt, readResult } from './chat.js';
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
          <li><button type="button" class="btn primary wide" data-capture="copy">Auftrag kopieren</button></li>
          <li><span>Im Claude-Chat einfügen, <strong>ein oder mehrere Etikettenfotos</strong> anhängen und senden.</span>
            <a class="btn wide" href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude öffnen</a></li>
          <li><span>Die Antwort kopieren, am besten mit dem Kopierknopf am Codeblock, und hierher zurückkommen.</span></li>
          <li><button type="button" class="btn primary wide" data-capture="paste">Ergebnis einfügen</button></li>
        </ol>
      </section>
      <section class="formsection"><h3>Ohne Foto</h3>
        <button type="button" class="btn wide" data-capture="manual">Von Hand eingeben</button></section>`,
  });
  panel.addEventListener('click', (event) => {
    const action = event.target.closest('[data-capture]')?.dataset.capture;
    if (!action) return;
    if (action === 'copy') {
      copyPrompt();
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

function accept(results) {
  queue = [...queue, ...results];
  total = queue.length;
  reviewNext();
}

function finishCurrent() {
  queue.shift();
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

function reviewWine({ wine, research, issues }, position) {
  openWineDialog(null, {
    title: `Erkannten Wein prüfen${position}`,
    draft: { ...wine, bottleSize: wine.bottleSize ?? undefined, research, quality: research.suggestedQuality, locationId: lastLocationId },
    intro: html`<p class="fieldnote">Bitte mit dem Etikett vergleichen. Zu ergänzen sind meist nur Flaschen, Standort und Foto.</p>${issueList(issues)}`,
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
