// Etikettenfotos: verkleinern und im Wein-Dialog auswählen. Das Original wird nicht aufbewahrt.

import { html } from './html.js';

const MAX_EDGE = 400;
const JPEG_QUALITY = 0.8;

// Feste ID aus der Wein-ID: Zwei Geräte meinen beim Abgleich damit dasselbe Foto.
export const photoIdFor = (wineId) => `pho_${wineId.replace(/^wine_/, '')}`;

export async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff'; // JPEG kennt keine Transparenz und würde sie schwarz füllen
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  } catch {
    throw new Error('Dieses Bild lässt sich nicht lesen. Bitte ein anderes Foto wählen.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- Fotos des laufenden Erfassens ---------- */

// iOS kann die App beenden, während Armin im Chat ist. Deshalb liegen die kleinen Bilder bis zum Ende des
// Prüfens zusätzlich im localStorage; in die Datenbank kommen sie erst mit dem Wein.
const BATCH_KEY = 'weinkeller-erfassung';
export const MAX_BATCH = 20;

const isJpeg = (value) => typeof value === 'string' && value.startsWith('data:image/jpeg;base64,');

function loadBatch() {
  try {
    const stored = JSON.parse(localStorage.getItem(BATCH_KEY));
    return Array.isArray(stored) ? stored.slice(0, MAX_BATCH).map((image) => (isJpeg(image) ? image : null)) : [];
  } catch {
    return [];
  }
}

let batch = loadBatch();

// null steht für ein unlesbares Bild: Sein Platz bleibt frei, damit die Nummern zum Chat passen.
export const getBatch = () => batch;

export function setBatch(images) {
  batch = images;
  try {
    if (images.length === 0) localStorage.removeItem(BATCH_KEY);
    else localStorage.setItem(BATCH_KEY, JSON.stringify(images));
  } catch { /* Ohne Zwischenlager gelten die Bilder, solange die App offen ist. */ }
}

// Nacheinander statt gleichzeitig: Viele große Bilder auf einmal sprengen am iPhone den Speicher.
export async function shrinkAll(files) {
  const images = [];
  for (const file of files) images.push(await shrinkPhoto(file).catch(() => null));
  return images;
}

/* ---------- Foto im Wein-Dialog ---------- */

// Ohne „capture“: So bietet das iPhone Kamera und Mediathek an.
export const photoField = () => html`<div class="photofield">
  <img data-photo-preview alt="Etikett" hidden>
  <label class="btn photobtn"><span data-photo-label></span><input type="file" name="photo" accept="image/*"></label>
  <button type="button" class="btn ghost" data-photo-remove hidden>Entfernen</button>
</div>
<div class="photostrip" data-photo-choices hidden></div>`;

// choices: Bilder des laufenden Erfassens, um eine falsche Zuordnung mit einem Tipp zu berichtigen.
// Liefert eine Funktion, die das gewählte Bild oder null zurückgibt.
export function wirePhoto(form, initial, choices = []) {
  let image = initial;
  const preview = form.querySelector('[data-photo-preview]');
  const remove = form.querySelector('[data-photo-remove]');
  const label = form.querySelector('[data-photo-label]');
  const errorBox = form.querySelector('.formerror');
  const strip = form.querySelector('[data-photo-choices]');
  const buttons = choices.length < 2 ? [] : choices.map((choice, index) => {
    if (choice === null) return null;
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Foto ${index + 1} verwenden`);
    const thumb = document.createElement('img');
    thumb.src = choice;
    thumb.alt = '';
    button.append(thumb);
    button.addEventListener('click', () => { image = choice; sync(); });
    return { button, choice };
  }).filter(Boolean);
  strip.replaceChildren(...buttons.map(({ button }) => button));
  strip.hidden = buttons.length === 0;
  const sync = () => {
    for (const { button, choice } of buttons) button.setAttribute('aria-pressed', String(choice === image));
    preview.hidden = remove.hidden = image === null;
    if (image === null) preview.removeAttribute('src');
    else preview.src = image;
    label.textContent = image === null ? 'Foto hinzufügen' : 'Anderes Foto';
  };
  form.elements.photo.addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = ''; // dasselbe Bild soll sich erneut wählen lassen
    if (!file) return;
    errorBox.hidden = true;
    label.textContent = 'Wird verkleinert …';
    try {
      image = await shrinkPhoto(file);
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      errorBox.scrollIntoView({ block: 'nearest' });
    }
    sync();
  });
  remove.addEventListener('click', () => { image = null; sync(); });
  sync();
  return () => image;
}
