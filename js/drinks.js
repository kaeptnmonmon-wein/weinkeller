// Getrunkene Flaschen: eintragen, bewerten, löschen, Wein wieder in den Bestand nehmen.

import { html } from './html.js';
import { chooseAction, confirmAction, showForm } from './overlay.js';
import { commitChanges, field, findWine, getData, readInteger, textOf, wineTitle } from './changes.js';
import { deleteWine, MAX_BOTTLES } from './dialogs.js';
import { formatDate, todayIso } from './model.js';
import { isIsoDate } from './research.js';

const STARS = [1, 2, 3, 4, 5];

const starPicker = html`<div class="field"><span class="fieldlabel" id="d-stars">Bewertung (freiwillig)</span>
  <div class="starpicker" role="group" aria-labelledby="d-stars">${STARS.map((star) => html`<button type="button" data-star="${star}" aria-label="${star} ${star === 1 ? 'Stern' : 'Sterne'}">★</button>`)}</div></div>`;

// Ein zweiter Tipp auf denselben Stern nimmt die Bewertung zurück.
function wireStars(form, initial) {
  let rating = initial;
  const buttons = [...form.querySelectorAll('[data-star]')];
  const sync = () => buttons.forEach((button) => {
    const star = Number(button.dataset.star);
    button.classList.toggle('is-on', rating !== null && star <= rating);
    button.setAttribute('aria-pressed', String(star === rating));
  });
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const star = Number(button.dataset.star);
      rating = star === rating ? null : star;
      sync();
    });
  }
  sync();
  return () => rating;
}

function showDrinkForm({ title, wine, drink, submitLabel, onSave, onDelete = null }) {
  const today = todayIso();
  let readRating = null;
  const { form } = showForm({
    title,
    submitLabel,
    // Der Feldname ist bewusst nichtssagend: Safari hält manche Datumsfelder sonst für ein Kartenfeld.
    body: html`<p class="confirmtext">${wine ? wineTitle(wine) : 'Unbekannter Wein'}</p>
      ${field('d-day', 'Getrunken am', html`<input id="d-day" name="day" type="date" autocomplete="off" required max="${today}" value="${drink?.date ?? today}">`)}
      ${starPicker}
      ${field('d-note', 'Notiz (freiwillig)', html`<textarea id="d-note" name="note" placeholder="Wie hat er geschmeckt, zu welchem Anlass …">${drink?.note ?? ''}</textarea>`)}`,
    onSubmit: async () => {
      const date = form.elements.day.value;
      if (!isIsoDate(date)) throw new Error('Bitte ein Datum wählen.');
      if (date > today) throw new Error('Das Datum liegt in der Zukunft.');
      await onSave({ ...drink, date, rating: readRating(), note: textOf(form, 'note') });
    },
    onDelete,
  });
  readRating = wireStars(form, drink?.rating ?? null);
}

// Erst „Eintragen“ schreibt, beides in einem Zug: eine Flasche weniger, ein Eintrag mehr.
export function drinkBottle(wineId) {
  const wine = findWine(wineId);
  if (!wine || wine.quantity < 1) return;
  showDrinkForm({
    title: 'Flasche getrunken',
    submitLabel: 'Eintragen',
    wine,
    drink: null,
    onSave: (drink) => commitChanges({
      puts: { wines: [{ ...wine, quantity: wine.quantity - 1 }], drinks: [{ ...drink, wineId }] },
    }, wine.quantity === 1 ? 'Eingetragen. Das war die letzte Flasche.' : `Eingetragen. Noch ${wine.quantity - 1} im Bestand.`),
  });
}

export function openDrinkDialog(drinkId) {
  const drink = getData().drinks.find((candidate) => candidate.id === drinkId);
  if (!drink) return;
  const wine = findWine(drink.wineId);
  showDrinkForm({
    title: 'Getrunkene Flasche',
    wine,
    drink,
    onSave: (changed) => commitChanges({ puts: { drinks: [changed] } }, 'Übernommen.'),
    onDelete: () => deleteDrink(drink, wine),
  });
}

async function deleteDrink(drink, wine) {
  const deletes = { drinks: [drink.id] };
  if (!wine) {
    const confirmed = await confirmAction({ title: 'Eintrag löschen?', message: `Der Eintrag vom ${formatDate(drink.date)} wird gelöscht.`, confirmLabel: 'Löschen' });
    if (!confirmed) return false;
    await commitChanges({ deletes }, 'Eintrag gelöscht.');
    return true;
  }
  const answer = await chooseAction({
    title: 'Eintrag löschen?',
    message: `„${wineTitle(wine)}“, getrunken am ${formatDate(drink.date)}.`,
    choices: [
      { key: 'return', label: 'Versehen: Flasche zurück in den Bestand' },
      { key: 'delete', label: 'Nur den Eintrag löschen', danger: true },
    ],
  });
  if (answer === null) return false;
  if (answer === 'return') {
    await commitChanges({ puts: { wines: [{ ...wine, quantity: wine.quantity + 1 }] }, deletes }, 'Flasche wieder im Bestand.');
  } else {
    await commitChanges({ deletes }, 'Eintrag gelöscht.');
  }
  return true;
}

// − bei der letzten Flasche: Ohne Rückfrage verschwände der Wein ohne Spur aus dem Keller.
export async function askAboutLastBottle(wineId) {
  const wine = findWine(wineId);
  if (!wine) return;
  const answer = await chooseAction({
    title: 'Letzte Flasche',
    message: `Was ist mit „${wineTitle(wine)}“?`,
    choices: [
      { key: 'drink', label: 'Getrunken' },
      { key: 'delete', label: 'Wein löschen', danger: true },
    ],
  });
  if (answer === 'drink') drinkBottle(wineId);
  else if (answer === 'delete') await deleteWine(wineId);
}

export function restockWine(wineId) {
  const wine = findWine(wineId);
  if (!wine) return;
  const { form } = showForm({
    title: 'Wieder in den Keller',
    submitLabel: 'Aufnehmen',
    body: html`<p class="confirmtext">${wineTitle(wine)}</p>
      ${field('r-quantity', 'Flaschen', html`<input id="r-quantity" name="quantity" inputmode="numeric" maxlength="3" autocomplete="off" value="1">`)}`,
    onSubmit: async () => {
      const added = readInteger(form, 'quantity', 'Flaschen', { min: 1, max: MAX_BOTTLES });
      await commitChanges({ puts: { wines: [{ ...wine, quantity: wine.quantity + added }] } }, `„${wineTitle(wine)}“ ist wieder im Keller.`);
    },
  });
}
