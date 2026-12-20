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

// Ohne „capture“: So bietet das iPhone Kamera und Mediathek an.
export const photoField = () => html`<div class="photofield">
  <img data-photo-preview alt="Etikett" hidden>
  <label class="btn photobtn"><span data-photo-label></span><input type="file" name="photo" accept="image/*"></label>
  <button type="button" class="btn ghost" data-photo-remove hidden>Entfernen</button>
</div>`;

// Liefert eine Funktion, die das gewählte Bild oder null zurückgibt.
export function wirePhoto(form, initial) {
  let image = initial;
  const preview = form.querySelector('[data-photo-preview]');
  const remove = form.querySelector('[data-photo-remove]');
  const label = form.querySelector('[data-photo-label]');
  const errorBox = form.querySelector('.formerror');
  const sync = () => {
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
