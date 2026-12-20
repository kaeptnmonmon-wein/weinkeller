// Bilder laden, verkleinern und zuschneiden. Ausschnitte stehen überall in Prozent des ganzen Bildes:
// { left, top, right, bottom }, 0 ist links bzw. oben. So gilt derselbe Ausschnitt für jede Bildgröße.

import { html } from './html.js';
import { showForm } from './overlay.js';

const MAX_EDGE = 400;        // was beim Wein gespeichert wird
const SOURCE_EDGE = 1600;    // Vorlage zum Zuschneiden, nur während des Erfassens
const JPEG_QUALITY = 0.8;
const MIN_SIZE = 8;          // kleinster Ausschnitt in Prozent
const MARGIN = 0.05;         // Rand um Claudes Angabe, weil sie nur eine Schätzung ist
const START_BOX = { left: 15, top: 25, right: 85, bottom: 85 };
const FULL_BOX = { left: 0, top: 0, right: 100, bottom: 100 };
const SIDES = Object.keys(FULL_BOX);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/* ---------- Bilder ---------- */

async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function draw(image, maxEdge, box = FULL_BOX) {
  const left = (box.left / 100) * image.naturalWidth;
  const top = (box.top / 100) * image.naturalHeight;
  const width = ((box.right - box.left) / 100) * image.naturalWidth;
  const height = ((box.bottom - box.top) / 100) * image.naturalHeight;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff'; // JPEG kennt keine Transparenz und würde sie schwarz füllen
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

// Liefert { thumb, full }: das kleine Bild für den Wein und die Vorlage zum Zuschneiden.
export async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    return { thumb: draw(image, MAX_EDGE), full: draw(image, SOURCE_EDGE) };
  } catch {
    throw new Error('Dieses Bild lässt sich nicht lesen. Bitte ein anderes Foto wählen.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const cropPhoto = async (source, box) => draw(await loadImage(source), MAX_EDGE, box);

/* ---------- Claudes Angabe ---------- */

// Liefert den geprüften Ausschnitt samt Rand oder null; dann bleibt es beim ganzen Foto.
export function cleanLabelBox(value) {
  if (typeof value !== 'object' || value === null) return null;
  let sides = SIDES.map((side) => (value[side] === null || value[side] === '' ? NaN : Number(value[side])));
  if (!sides.every(Number.isFinite)) return null;
  // Anteile von 0 bis 1 statt Prozent sind eine naheliegende Verwechslung.
  if (sides.every((number) => number >= 0 && number <= 1)) sides = sides.map((number) => number * 100);
  // Größere Zahlen wären Bildpunkte, und deren Maßstab kennt die App nicht.
  if (sides.some((number) => number < 0 || number > 100)) return null;
  const [left, top, right, bottom] = sides;
  if (right - left < MIN_SIZE || bottom - top < MIN_SIZE) return null;
  const marginX = (right - left) * MARGIN;
  const marginY = (bottom - top) * MARGIN;
  return {
    left: Math.max(0, left - marginX), top: Math.max(0, top - marginY),
    right: Math.min(100, right + marginX), bottom: Math.min(100, bottom + marginY),
  };
}

/* ---------- Rahmen von Hand ---------- */

const HANDLES = [['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']];
const HANDLE_LABELS = { left: 'links', right: 'rechts', top: 'oben', bottom: 'unten' };
const KEY_STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function moveBox(box, x, y) {
  const dx = clamp(x, -box.left, 100 - box.right);
  const dy = clamp(y, -box.top, 100 - box.bottom);
  return { left: box.left + dx, top: box.top + dy, right: box.right + dx, bottom: box.bottom + dy };
}

function resizeBox(box, [sideX, sideY], x, y) {
  return {
    ...box,
    [sideX]: sideX === 'left' ? clamp(box.left + x, 0, box.right - MIN_SIZE) : clamp(box.right + x, box.left + MIN_SIZE, 100),
    [sideY]: sideY === 'top' ? clamp(box.top + y, 0, box.bottom - MIN_SIZE) : clamp(box.bottom + y, box.top + MIN_SIZE, 100),
  };
}

// onCropped(image, box) bekommt das zugeschnittene kleine Bild.
export function openCropDialog(source, initialBox, onCropped) {
  let box = initialBox ?? START_BOX;
  const { form } = showForm({
    title: 'Etikett zuschneiden',
    body: html`<p class="fieldnote">Rahmen verschieben oder an den Ecken ziehen.</p>
      <div class="cropstage"><img src="${source}" alt="Ganzes Foto" draggable="false">
        <div class="cropshade"><div></div></div>
        <div class="cropframe" tabindex="0" role="group" aria-label="Ausschnitt, mit den Pfeiltasten verschieben">
          ${HANDLES.map(([x, y], index) => html`<button type="button" class="crophandle ${x} ${y}" data-handle="${index}"
            aria-label="Ecke ${HANDLE_LABELS[y]} ${HANDLE_LABELS[x]}"></button>`)}</div></div>
      <button type="button" class="btn ghost" data-full>Ganzes Foto</button>`,
    onSubmit: async () => onCropped(await cropPhoto(source, box), box),
  });
  const stage = form.querySelector('.cropstage');
  const frame = form.querySelector('.cropframe');
  const shade = form.querySelector('.cropshade div');
  const apply = (next) => {
    box = next;
    for (const element of [frame, shade]) {
      element.style.left = `${box.left}%`;
      element.style.top = `${box.top}%`;
      element.style.width = `${box.right - box.left}%`;
      element.style.height = `${box.bottom - box.top}%`;
    }
  };
  const change = (start, handle, x, y) => apply(handle ? resizeBox(start, handle, x, y) : moveBox(start, x, y));
  const handleOf = (target) => HANDLES[target.closest('[data-handle]')?.dataset.handle] ?? null;

  let drag = null;
  frame.addEventListener('pointerdown', (event) => {
    if (drag || event.button !== 0) return; // ein zweiter Finger soll nicht dazwischenfunken
    const { width, height } = stage.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, width, height, start: box, handle: handleOf(event.target) };
    try {
      frame.setPointerCapture(event.pointerId);
    } catch { /* Ohne Fang endet das Ziehen am Rand des Rahmens. */ }
    event.preventDefault();
  });
  frame.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    change(drag.start, drag.handle, ((event.clientX - drag.x) / drag.width) * 100, ((event.clientY - drag.y) / drag.height) * 100);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    frame.addEventListener(type, (event) => { if (event.pointerId === drag?.id) drag = null; });
  }
  frame.addEventListener('keydown', (event) => {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    change(box, handleOf(event.target), ...step);
  });
  form.querySelector('[data-full]').addEventListener('click', () => apply(FULL_BOX));
  apply(box);
}
