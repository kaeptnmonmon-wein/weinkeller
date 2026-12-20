// Das Etikettenfoto im Wein-Dialog: auswählen, tauschen, zuschneiden, entfernen.
// Gespeichert wird nur das kleine Bild, nie das Original.

import { html } from './html.js';
import { showPanel } from './overlay.js';
import { openCropDialog, readPhoto } from './crop.js';

// Feste ID aus der Wein-ID: Zwei Geräte meinen beim Abgleich damit dasselbe Foto.
export const photoIdFor = (wineId) => `pho_${wineId.replace(/^wine_/, '')}`;

// Groß genug, um die Flasche im Regal wiederzuerkennen. Ein Tipp auf das Bild schließt es wieder.
export function showPhoto(image, title, details = []) {
  const { panel, close } = showPanel({
    title,
    body: html`${details.filter(Boolean).map((line) => html`<p class="fieldnote">${line}</p>`)}
      <img class="photolarge" src="${image}" alt="Foto: ${title}">`,
  });
  panel.querySelector('.photolarge').addEventListener('click', close);
}

// Ohne „capture“: So bietet das iPhone Kamera und Mediathek an.
export const photoField = () => html`<div class="photofield">
  <button type="button" class="photozoom" data-photo-zoom aria-label="Foto vergrößern" hidden><img data-photo-preview alt=""></button>
  <label class="btn photobtn"><span data-photo-label></span><input type="file" name="photo" accept="image/*"></label>
  <button type="button" class="btn" data-photo-crop hidden>Zuschneiden</button>
  <button type="button" class="btn ghost" data-photo-remove hidden>Entfernen</button>
</div>
<div class="photostrip" data-photo-choices hidden></div>`;

const NO_PHOTO = { image: null, source: null, box: null };

// photo:   { image, source, box } – das kleine Bild, die Vorlage zum Zuschneiden und der Ausschnitt daraus
// choices: Fotos des laufenden Erfassens, um eine falsche Zuordnung mit einem Tipp zu berichtigen
// Liefert eine Funktion, die das gewählte kleine Bild oder null zurückgibt.
export function wirePhoto(form, initial, choices = []) {
  let photo = initial ?? NO_PHOTO;
  const find = (name) => form.querySelector(`[data-photo-${name}]`);
  const preview = find('preview');
  const zoom = find('zoom');
  const remove = find('remove');
  const crop = find('crop');
  const label = find('label');
  const strip = find('choices');
  const errorBox = form.querySelector('.formerror');

  const select = (next) => {
    photo = next;
    const isEmpty = photo.image === null;
    for (const { button, full } of buttons) button.setAttribute('aria-pressed', String(full === photo.source));
    zoom.hidden = remove.hidden = crop.hidden = isEmpty;
    if (isEmpty) preview.removeAttribute('src');
    else preview.src = photo.image;
    label.textContent = isEmpty ? 'Foto hinzufügen' : 'Anderes Foto';
  };
  const whole = ({ thumb, full }) => ({ image: thumb, source: full, box: null });

  const buttons = choices.length < 2 ? [] : choices.map((choice, index) => {
    if (choice === null) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Foto ${index + 1} verwenden`);
    const thumb = document.createElement('img');
    thumb.src = choice.thumb;
    thumb.alt = '';
    button.append(thumb);
    // Das gewählte Foto noch einmal anzutippen, soll den Zuschnitt nicht verwerfen.
    button.addEventListener('click', () => { if (photo.source !== choice.full) select(whole(choice)); });
    return { button, full: choice.full };
  }).filter(Boolean);
  strip.replaceChildren(...buttons.map(({ button }) => button));
  strip.hidden = buttons.length === 0;

  form.elements.photo.addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = ''; // dasselbe Bild soll sich erneut wählen lassen
    if (!file) return;
    errorBox.hidden = true;
    label.textContent = 'Wird verkleinert …';
    try {
      select(whole(await readPhoto(file)));
    } catch (error) {
      select(photo);
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      errorBox.scrollIntoView({ block: 'nearest' });
    }
  });
  crop.addEventListener('click', () => {
    const { source, box } = photo;
    openCropDialog(source, box, (image, newBox) => select({ image, source, box: newBox }));
  });
  zoom.addEventListener('click', () => showPhoto(photo.box ? photo.image : photo.source, 'Foto'));
  remove.addEventListener('click', () => select(NO_PHOTO));
  select(photo);
  return () => photo.image;
}
