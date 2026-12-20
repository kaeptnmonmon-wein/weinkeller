// Gemeinsame Bausteine der Dialoge: Schreiben mit anschließendem Neuzeichnen, Formularfelder,
// Auswertung von Eingaben.

import { html } from './html.js';
import * as store from './store.js';
import { showToast } from './overlay.js';

// hooks: { getData(), flush(), refresh() }
let hooks = null;
export function initChanges(options) {
  hooks = options;
}

export const getData = () => hooks.getData();
export const flushChanges = () => hooks.flush();
export const refreshData = () => hooks.refresh();
export const findWine = (wineId) => getData().wines.find((wine) => wine.id === wineId) ?? null;

// Was zusammengehört, läuft in einem einzigen commit() – entweder alles oder nichts.
export async function commitChanges(changes, message) {
  await hooks.flush();
  await store.commit(changes);
  await hooks.refresh();
  showToast(message);
}

export const wineTitle = (wine) => [wine.name, wine.vintage].filter(Boolean).join(' ');

/* ---------- Formulare ---------- */

export const field = (id, label, control) => html`<div class="field"><label for="${id}">${label}</label>${control}</div>`;

export const options = (choices, selected) => choices.map(([value, label]) => html`<option value="${value}" ${value === selected ? html`selected` : ''}>${label}</option>`);

export const textOf = (form, name) => form.elements[name].value.trim();

// Zahlen kommen aus Textfeldern: In type="number" verwirft der Browser eine Eingabe wie „14,50 €“
// stillschweigend, und der Wert wäre ohne Meldung weg.
export function readInteger(form, name, label, { min, max, optional = false }) {
  const text = textOf(form, name);
  if (text === '' && optional) return null;
  const value = /^\d+$/.test(text) ? Number(text) : NaN;
  if (!(value >= min && value <= max)) throw new Error(`${label}: Bitte eine ganze Zahl von ${min} bis ${max} eingeben.`);
  return value;
}

export function readPrice(form, name, label) {
  const text = textOf(form, name).replace(/[\s€]/g, '');
  if (text === '') return null;
  // „1.200“ und „1.200,50“ sind deutsche Tausenderpunkte, „14.50“ ist ein Dezimalpunkt.
  const plain = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(text) ? text.replaceAll('.', '') : text;
  if (!/^\d+([.,]\d+)?$/.test(plain)) throw new Error(`${label}: Bitte einen Betrag wie 14,50 eingeben.`);
  return Number(plain.replace(',', '.'));
}
