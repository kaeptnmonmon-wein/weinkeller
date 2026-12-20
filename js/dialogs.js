// Der Wein-Dialog: anlegen, bearbeiten, löschen.

import { html, raw } from './html.js';
import * as store from './store.js';
import { chooseAction, confirmAction, showForm } from './overlay.js';
import {
  commitChanges, field, findWine, getData, options, readInteger, readPrice, textOf, wineTitle,
} from './changes.js';
import {
  estimatePrice, formatBottles, formatDate, formatQuantity, isAlcoholFree, normalizeText, QUALITY_LABELS, TYPE_LABELS,
} from './model.js';
import { copyPrompt } from './chat.js';
import { photoField, photoIdFor, wirePhoto } from './photos.js';
import { countryField, grapeField, readCountry, wireChoices } from './choices.js';
import { findLocationByName, nextLocationOrder } from './locations.js';
import { isAscendingWindow, WINDOW_FIELDS } from './research.js';

const NEW_LOCATION = 'neu';
const FIRST_YEAR = 1700;
const LAST_DRINK_YEAR = 2200;
export const MAX_BOTTLES = 999;
const BOTTLE_SIZES = [0.375, 0.5, 0.75, 1, 1.5, 3];
const WINDOW_LABELS = {
  drinkFrom: 'Trinkbar ab', peakFrom: 'Höhepunkt von', peakTo: 'Höhepunkt bis', drinkUntil: 'Spätestens bis',
};
const EMPTY_WINDOW = Object.fromEntries(WINDOW_FIELDS.map((name) => [name, null]));

const windowOf = (source) => Object.fromEntries(WINDOW_FIELDS.map((name) => [name, source?.[name] ?? null]));
const isEmptyWindow = (drinkWindow) => WINDOW_FIELDS.every((name) => drinkWindow[name] === null);

/* ---------- Aufbau ---------- */

const textField = (id, name, label, value, placeholder = '') => field(id, label,
  html`<input id="${id}" name="${name}" autocomplete="off" placeholder="${placeholder}" value="${value ?? ''}">`);

const yearField = (id, name, label, value) => field(id, label,
  html`<input id="${id}" name="${name}" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="Jahr" value="${value ?? ''}">`);

export function researchDetails(research) {
  const { priceLow, priceHigh, priceNote, criticScores, sources, confidence, fetchedAt, summary } = research;
  const prices = [...new Set([priceLow, priceHigh].filter((price) => price !== null))].map(formatQuantity);
  return html`<h3>Recherche${fetchedAt ? html` vom ${formatDate(fetchedAt)}` : ''}</h3>
    ${prices.length ? html`<p>Preis: ${prices.join('–')} €${priceNote ? ` (${priceNote})` : ''}</p>` : ''}
    ${criticScores.length ? html`<p>Kritiker: ${criticScores.map(({ source, score, year }) => `${source || 'ohne Quelle'} ${formatQuantity(score)}${year ? ` (${year})` : ''}`).join(', ')}</p>` : ''}
    ${confidence ? html`<p>Sicherheit der Angaben: ${confidence}</p>` : ''}
    ${summary ? html`<p>${summary}</p>` : ''}
    ${sources.map((source) => html`<p><a href="${source}" target="_blank" rel="noopener noreferrer">${source}</a></p>`)}`;
}

const researchSection = (research, isStored) => (research || isStored ? html`<section class="formsection">
  ${research ? researchDetails(research) : html`<h3>Recherche</h3><p class="fieldnote">Noch keine Recherche vorhanden.</p>`}
  ${isStored ? html`<button type="button" class="btn" data-copy-research>Auftrag für ${research ? 'neue ' : ''}Recherche kopieren</button>` : ''}
</section>` : '');

// wine: der gespeicherte Wein oder der Entwurf aus einer Recherche, sonst null.
function buildBody(wine, locations, drinkWindow, intro, isStored) {
  const size = wine?.bottleSize ?? 0.75;
  const sizes = [...new Set([...BOTTLE_SIZES, size])].sort((a, b) => a - b);
  const known = locations.some((location) => location.id === wine?.locationId);
  const suggested = wine?.research?.suggestedQuality;
  const price = wine?.purchasePrice ?? estimatePrice(wine?.research);
  return html`${intro}
    ${photoField()}
    ${field('w-name', 'Name', html`<input id="w-name" name="name" required autocomplete="off" placeholder="z. B. Riesling Kabinett" value="${wine?.name ?? ''}">`)}
    ${textField('w-producer', 'producer', 'Erzeuger', wine?.producer, 'z. B. Weingut Beispiel')}
    <div class="fieldrow">
      ${yearField('w-vintage', 'vintage', 'Jahrgang', wine?.vintage)}
      ${field('w-quantity', 'Flaschen', html`<input id="w-quantity" name="quantity" inputmode="numeric" maxlength="3" autocomplete="off" value="${wine?.quantity ?? 1}">`)}
    </div>
    ${field('w-location', 'Standort', html`<select id="w-location" name="location">
      ${options([['', 'ohne Standort'], ...locations.map(({ id, name }) => [id, name]), [NEW_LOCATION, '+ Neuer Standort …']], known ? wine.locationId : '')}</select>`)}
    <div data-new-location hidden>${textField('w-newlocation', 'newLocation', 'Neuer Standort', '', 'z. B. Weinschrank')}</div>
    ${textField('w-place', 'placeNote', 'Genauer Platz', wine?.placeNote, 'z. B. Regal 2, unten')}
    <div class="fieldrow">
      ${field('w-type', 'Weinart', html`<select id="w-type" name="type">${options([['', '–'], ...Object.entries(TYPE_LABELS)], wine?.type ?? '')}</select>`)}
      ${field('w-quality', 'Qualität', html`<select id="w-quality" name="quality">${options([['', '–'], ...Object.entries(QUALITY_LABELS)], wine?.quality ?? '')}</select>`)}
    </div>
    <label class="menucheck checkfield"><input type="checkbox" name="alcoholFree" ${isAlcoholFree(wine) ? raw('checked') : ''}>Alkoholfrei</label>
    ${suggested ? html`<p class="fieldnote">Vorschlag der Recherche: ${QUALITY_LABELS[suggested]}</p>` : ''}

    <section class="formsection"><h3>Herkunft und Rebsorte</h3>
      ${countryField(wine?.country)}
      ${grapeField(wine?.grapes, wine?.country)}
      <div class="fieldrow">${textField('w-region', 'region', 'Region', wine?.region)}${textField('w-appellation', 'appellation', 'Appellation', wine?.appellation)}</div>
    </section>

    <section class="formsection"><h3>Trinkfenster</h3>
      <p class="fieldnote" data-window-origin></p>
      <div class="fieldrow">${['drinkFrom', 'drinkUntil'].map((name) => yearField(`w-${name}`, name, WINDOW_LABELS[name], drinkWindow[name]))}</div>
      <div class="fieldrow">${['peakFrom', 'peakTo'].map((name) => yearField(`w-${name}`, name, WINDOW_LABELS[name], drinkWindow[name]))}</div>
      <button type="button" class="btn ghost" data-reset-window hidden>Eigenes Trinkfenster entfernen</button>
    </section>

    ${researchSection(wine?.research, isStored)}

    <section class="formsection"><h3>Weitere Angaben</h3>
      <div class="fieldrow">
        ${field('w-size', 'Flaschengröße', html`<select id="w-size" name="bottleSize">${options(sizes.map((liters) => [String(liters), `${String(liters).replace('.', ',')} l`]), String(size))}</select>`)}
        ${field('w-price', 'Preis je Flasche', html`<input id="w-price" name="purchasePrice" inputmode="decimal" autocomplete="off" placeholder="€" value="${price === null ? '' : formatQuantity(price)}">`)}
      </div>
      <p class="fieldnote" data-price-origin hidden></p>
      ${field('w-note', 'Notiz', html`<textarea id="w-note" name="note">${wine?.note ?? ''}</textarea>`)}
    </section>`;
}

/* ---------- Verhalten ---------- */

// Recherchewerte sind nur vorbelegt. Zu eigenen Angaben werden sie erst, wenn Armin sie ändert.
function wireWindow(form, wine, research) {
  const researched = windowOf(research);
  const origin = form.querySelector('[data-window-origin]');
  const reset = form.querySelector('[data-reset-window]');
  let isOwn = wine !== null && !isEmptyWindow(windowOf(wine));

  const sync = () => {
    reset.hidden = !isOwn;
    if (isOwn) origin.textContent = 'Eigene Angabe, hat Vorrang vor der Recherche.';
    else if (!isEmptyWindow(researched)) origin.textContent = 'Aus der Recherche. Eine Änderung macht daraus deine eigene Angabe.';
    else origin.textContent = 'Jahre, alle Angaben freiwillig.';
  };
  for (const name of WINDOW_FIELDS) {
    form.elements[name].addEventListener('input', () => { isOwn = true; sync(); });
  }
  reset.addEventListener('click', () => {
    isOwn = false;
    for (const name of WINDOW_FIELDS) form.elements[name].value = researched[name] ?? '';
    sync();
  });
  sync();

  return () => {
    if (!isOwn) return EMPTY_WINDOW;
    const years = Object.fromEntries(WINDOW_FIELDS.map((name) => [name, readInteger(
      form, name, WINDOW_LABELS[name], { min: FIRST_YEAR, max: LAST_DRINK_YEAR, optional: true })]));
    if (!isAscendingWindow(years)) {
      throw new Error('Trinkfenster: Die Jahre müssen aufsteigen – trinkbar ab, Höhepunkt von, Höhepunkt bis, spätestens bis.');
    }
    return years;
  };
}

function wireLocation(form) {
  const select = form.elements.location;
  const box = form.querySelector('[data-new-location]');
  select.addEventListener('change', () => {
    box.hidden = select.value !== NEW_LOCATION;
    if (!box.hidden) form.elements.newLocation.focus();
  });
}

// Liefert die Standort-ID und, falls nötig, den neu anzulegenden Standort für denselben commit().
function readLocation(form) {
  const value = form.elements.location.value;
  if (value !== NEW_LOCATION) return { locationId: value || null, created: [] };
  const name = textOf(form, 'newLocation');
  if (!name) throw new Error('Bitte den neuen Standort benennen.');
  const existing = findLocationByName(name);
  if (existing) return { locationId: existing.id, created: [] };
  const location = { id: store.newId('locations'), name, order: nextLocationOrder() };
  return { locationId: location.id, created: [location] };
}

function findDuplicate({ producer, name, vintage }) {
  const key = (wine) => [wine.producer, wine.name].map(normalizeText).join('|');
  const wanted = key({ producer, name });
  return getData().wines.find((wine) => wine.vintage === vintage && key(wine) === wanted) ?? null;
}

// Ergänzt die Änderungen um ein neues Foto. Ein alter Löschvermerk für dieselbe ID muss dabei fallen.
function withPhoto(changes, wineId, image) {
  if (image === null) return changes;
  const id = photoIdFor(wineId);
  return { ...changes, puts: { ...changes.puts, photos: [{ id, wineId, image }] }, clearTombstones: [id] };
}

// Liefert 'merged', 'new' oder 'cancelled'. „Erneuern“ ist für ein zweites Einscannen desselben Weins, etwa mit
// einem besseren Foto: Dabei darf die Flaschenzahl nicht steigen.
async function offerMerge(existing, { quantity, research }, image) {
  const addsPhoto = image !== null && !getData().photos.some((photo) => photo.wineId === existing.id);
  const renewal = [image !== null && 'Foto', research && 'Recherche'].filter(Boolean).join(' und ');
  const answer = await chooseAction({
    title: 'Diesen Wein gibt es schon',
    message: `„${wineTitle(existing)}“ ist mit ${formatBottles(existing.quantity)} erfasst. Beim Hinzufügen steigt die Flaschenzahl${research ? ', und die neue Recherche ersetzt die alte' : ''}; die übrigen neuen Angaben werden nicht übernommen.${renewal ? ' Beim Erneuern bleibt die Flaschenzahl gleich.' : ''}`,
    choices: [
      { key: 'merge', label: `${formatBottles(quantity)} dort hinzufügen` },
      ...(renewal ? [{ key: 'renew', label: `Nur ${renewal} erneuern` }] : []),
      { key: 'new', label: 'Trotzdem neu anlegen' },
    ],
  });
  if (answer === null) return 'cancelled';
  if (answer === 'new') return 'new';
  if (answer === 'renew') {
    const renewed = { ...existing, research: research ?? existing.research };
    await commitChanges(withPhoto({ puts: { wines: [renewed] } }, existing.id, image), `${renewal} erneuert.`);
    return 'merged';
  }
  const total = existing.quantity + quantity;
  const merged = { ...existing, quantity: total, research: research ?? existing.research };
  await commitChanges(withPhoto({ puts: { wines: [merged] } }, existing.id, addsPhoto ? image : null), `Jetzt ${formatBottles(total)}.`);
  return 'merged';
}

// Wie beim Trinkfenster: Die Schätzung steht nur im Feld und wird erst durch eine Änderung zum eigenen Preis.
// So zieht sie bei einer neuen Recherche von selbst nach.
function wirePrice(form, wine) {
  const estimate = estimatePrice(wine?.research);
  const origin = form.querySelector('[data-price-origin]');
  const input = form.elements.purchasePrice;
  let isOwn = wine?.purchasePrice != null;
  const sync = () => {
    origin.hidden = estimate === null;
    origin.textContent = isOwn
      ? `Eigener Preis. Schätzung aus der Recherche: ${formatQuantity(estimate ?? 0)} €. Feld leeren, um sie zu verwenden.`
      : 'Geschätzt aus der Recherche. Zum Ändern einfach überschreiben.';
  };
  input.addEventListener('input', () => { isOwn = input.value.trim() !== ''; sync(); });
  sync();
  return () => (isOwn ? readPrice(form, 'purchasePrice', 'Preis') : null);
}

// Das Häkchen zeigt auch, was nur aus dem Text erkannt ist. Zur eigenen Angabe wird es erst durch einen Tipp.
function wireAlcoholFree(form, wine) {
  const box = form.elements.alcoholFree;
  let own = wine?.alcoholFree ?? null;
  box.addEventListener('change', () => { own = box.checked; });
  return () => own;
}

// false, wenn die Rückfrage verneint wird.
export async function deleteWine(wineId) {
  const wine = findWine(wineId);
  if (!wine) return false;
  const { drinks, photos } = getData();
  const drinkIds = drinks.filter((drink) => drink.wineId === wineId).map((drink) => drink.id);
  const photoIds = photos.filter((photo) => photo.wineId === wineId).map((photo) => photo.id);
  const history = drinkIds.length === 0 ? '' : drinkIds.length === 1
    ? ' Auch sein Eintrag unter „Getrunken“ geht verloren.'
    : ` Auch seine ${drinkIds.length} Einträge unter „Getrunken“ gehen verloren.`;
  const confirmed = await confirmAction({
    title: 'Wein löschen?',
    message: `„${wineTitle(wine)}“ mit ${formatBottles(wine.quantity)} wird endgültig gelöscht.${history}`,
    confirmLabel: 'Löschen',
  });
  if (!confirmed) return false;
  await commitChanges({ deletes: { wines: [wineId], drinks: drinkIds, photos: photoIds } }, `„${wineTitle(wine)}“ gelöscht.`);
  return true;
}

// review (nur beim Prüfen einer Recherche): { title, draft, photo, photos, intro, cancelLabel, onCancel, onSaved(locationId) }
export function openWineDialog(wineId = null, review = null) {
  const wine = wineId ? findWine(wineId) : null;
  if (wineId && !wine) return;
  const locations = [...getData().locations].sort((a, b) => a.order - b.order);
  const base = wine ?? review?.draft ?? null;
  const own = windowOf(wine);
  const storedPhoto = wine ? getData().photos.find((photo) => photo.wineId === wine.id) ?? null : null;
  let readWindow = null;
  let readPhoto = null;
  let readOwnPrice = null;
  let readAlcoholFree = null;
  let savedLocationId = null;

  const { form } = showForm({
    title: review?.title ?? (wine ? 'Wein bearbeiten' : 'Neuer Wein'),
    cancelLabel: review?.cancelLabel,
    onCancel: review?.onCancel,
    afterSubmit: () => review?.onSaved(savedLocationId),
    body: buildBody(base, locations, isEmptyWindow(own) ? windowOf(base?.research) : own, review?.intro ?? '', wine !== null),
    onSubmit: async () => {
      const name = textOf(form, 'name');
      if (!name) throw new Error('Bitte einen Namen eingeben.');
      const { locationId, created } = readLocation(form);
      const record = {
        ...base,
        id: wine?.id ?? store.newId('wines'),
        name,
        ...Object.fromEntries(['producer', 'grapes', 'region', 'appellation', 'placeNote', 'note']
          .map((key) => [key, textOf(form, key)])),
        country: readCountry(form),
        vintage: readInteger(form, 'vintage', 'Jahrgang', { min: FIRST_YEAR, max: new Date().getFullYear(), optional: true }),
        // Auf null geht der Bestand nur über „Getrunken“ oder Löschen, sonst verschwände der Wein spurlos.
        quantity: readInteger(form, 'quantity', 'Flaschen', { min: wine?.quantity === 0 ? 0 : 1, max: MAX_BOTTLES }),
        type: form.elements.type.value,
        alcoholFree: readAlcoholFree(),
        quality: form.elements.quality.value,
        bottleSize: Number(form.elements.bottleSize.value),
        purchasePrice: readOwnPrice(),
        locationId,
        ...readWindow(),
      };
      const image = readPhoto();
      savedLocationId = locationId;
      if (!wine) {
        const duplicate = findDuplicate(record);
        const answer = duplicate ? await offerMerge(duplicate, record, image) : 'new';
        if (answer === 'cancelled') return false;
        if (answer === 'merged') return true;
      }
      const puts = created.length ? { wines: [record], locations: created } : { wines: [record] };
      const changes = withPhoto({ puts }, record.id, image === (storedPhoto?.image ?? null) ? null : image);
      if (storedPhoto && image === null) changes.deletes = { photos: [storedPhoto.id] };
      await commitChanges(changes, wine ? 'Übernommen.' : `„${wineTitle(record)}“ angelegt.`);
      return true;
    },
    onDelete: wine && (() => deleteWine(wine.id)),
  });
  readWindow = wireWindow(form, wine, base?.research);
  readOwnPrice = wirePrice(form, base);
  readAlcoholFree = wireAlcoholFree(form, base);
  readPhoto = wirePhoto(form, storedPhoto
    ? { image: storedPhoto.image, source: storedPhoto.image, box: null } : review?.photo, review?.photos);
  form.querySelector('[data-copy-research]')?.addEventListener('click', () => copyPrompt(wine));
  wireLocation(form);
  wireChoices(form);
  if (!base) form.elements.name.focus();
}
