// Einstiegspunkt: verdrahtet Speicher, Ansichten, Suche und Navigation.

import * as store from './store.js';
import { buildCellar, drinkGroups, filterWines, NO_FILTER, searchTokens, selectWines } from './model.js';
import { renderMain } from './views.js';
import { closeAllOverlays, hasOverlay } from './overlay.js';
import { initChanges } from './changes.js';
import { MAX_BOTTLES, openWineDialog } from './dialogs.js';
import { restoreBatch } from './batch.js';
import { showPhoto } from './photos.js';
import { openCapture } from './capture.js';
import { askAboutLastBottle, drinkBottle, openDrinkDialog, restockWine } from './drinks.js';
import { initMenu, openMenu } from './menu.js';
import { watchForUpdate } from './update.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const alertBox = $('alert');
const searchInput = $('q');
const clearButton = $('clearq');
const tabButtons = [...document.querySelectorAll('[data-tab]')];

const ROOT_STATE = { tab: 'keller' };
const SEARCH_PAGE_SIZE = 100;
const QUANTITY_WRITE_DELAY_MS = 500;

let state = { ...ROOT_STATE };
let query = '';
let searchLimit = SEARCH_PAGE_SIZE;
let grouping = 'location';
let filter = NO_FILTER;
let data = Object.fromEntries(store.STORE_NAMES.map((name) => [name, []])); // Rohdaten aus IndexedDB
let cellar = null;                                                          // daraus abgeleitet, siehe model.js

function showError(error) {
  console.error(error);
  alertBox.textContent = error instanceof store.StoreError
    ? error.message
    : `Unerwarteter Fehler: ${error?.message ?? error}`;
  alertBox.hidden = false;
}

window.addEventListener('unhandledrejection', (event) => showError(event.reason));
window.addEventListener('error', (event) => showError(event.error ?? event.message));

/* ---------- Daten ---------- */

// Nach Namen statt nach Position zugeordnet, damit ein weiterer Speicher nichts verschiebt.
async function loadData() {
  const values = await Promise.all(store.STORE_NAMES.map(store.getAll));
  data = Object.fromEntries(store.STORE_NAMES.map((name, index) => [name, values[index]]));
  cellar = buildCellar(data);
}

// Mengenänderungen sofort anzeigen, aber gebündelt schreiben: ein Schreibvorgang je Ruhepause.
const pendingQuantities = new Set();
let quantityTimer = null;

async function flush() {
  clearTimeout(quantityTimer);
  quantityTimer = null;
  if (pendingQuantities.size === 0) return;
  const ids = [...pendingQuantities];
  pendingQuantities.clear();
  try {
    await store.commit({ puts: { wines: data.wines.filter((wine) => ids.includes(wine.id)) } });
    alertBox.hidden = true; // eine frühere Meldung über genau diesen Schreibvorgang ist erledigt
  } catch (error) {
    for (const id of ids) pendingQuantities.add(id); // beim nächsten Versuch erneut schreiben
    throw error;
  }
}

async function refresh() {
  await flush();
  await loadData();
  render();
}

function stepQuantity(wineId, delta) {
  const wine = data.wines.find((candidate) => candidate.id === wineId);
  if (!wine) return;
  if (wine.quantity + delta < 1) {
    askAboutLastBottle(wineId).catch(showError);
    return;
  }
  wine.quantity = Math.min(MAX_BOTTLES, wine.quantity + delta);
  pendingQuantities.add(wineId);
  cellar = buildCellar(data);
  render();
  // Neu gezeichnet ist der Knopf ein anderes Element; ohne Fokus ginge er der Tastatur verloren.
  view.querySelector(`[data-step="${delta}"][data-id="${CSS.escape(wineId)}"]`)?.focus({ preventScroll: true });
  clearTimeout(quantityTimer);
  quantityTimer = setTimeout(() => flush().catch(showError), QUANTITY_WRITE_DELAY_MS);
}

// iOS beendet die App ohne Vorwarnung; sobald sie in den Hintergrund geht, sofort schreiben.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush().catch(showError);
});
window.addEventListener('pagehide', () => flush().catch(showError));

/* ---------- Darstellung ---------- */

function render() {
  const tokens = searchTokens(query);
  const searching = tokens.length > 0;
  view.innerHTML = String(renderMain({
    cellar,
    state,
    query: query.trim(),
    searching,
    searchLimit,
    hits: searching ? filterWines(selectWines(cellar.wines, filter), tokens) : [],
    grouping,
    filter,
  }));

  for (const button of tabButtons) {
    button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
  }
  const { past, soon, peak } = drinkGroups(cellar);
  $('cnt-keller').textContent = cellar.stock.length || '';
  $('cnt-trinken').textContent = past.length + soon.length + peak.length || '';
  $('cnt-getrunken').textContent = cellar.drinks.length || '';
  clearButton.hidden = query === '';
}

// Bleibt die App über den Jahreswechsel offen, stimmt der Trinkstatus sonst nicht mehr.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !cellar || cellar.year === new Date().getFullYear()) return;
  cellar = buildCellar(data);
  render();
});

/* ---------- Navigation ---------- */
// Jeder Reiterwechsel ist ein Verlaufseintrag, damit die Zurück-Geste des Telefons innerhalb der App bleibt.

function initHistory() {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (installed) {
    // Ein Eintrag vor der Startansicht fängt die Zurück-Geste ab, die sonst die App verließe.
    history.replaceState({ sentinel: true }, '');
    history.pushState(state, '');
  } else {
    history.replaceState(state, '');
  }
}

window.addEventListener('popstate', (event) => {
  if (!cellar) return;
  if (hasOverlay()) {
    // Die Zurück-Geste schließt nur das offene Fenster; die Navigation bleibt, wo sie war.
    closeAllOverlays();
    history.pushState(state, '');
    return;
  }
  if (event.state?.sentinel) {
    history.pushState(state, '');
    return;
  }
  state = { ...ROOT_STATE, ...event.state };
  render();
});

/* ---------- Bedienung ---------- */

function setQuery(value) {
  query = value;
  searchLimit = SEARCH_PAGE_SIZE;
  render();
}

// Jedes data-…-Attribut im Markup entspricht einer Aktion. Der Wert kommt als erstes Argument.
const ACTIONS = {
  tab: (tab) => {
    // Die Suche verdeckt jeden Reiter; ein Tipp auf einen Reiter soll ihn aber zeigen.
    searchInput.value = '';
    if (tab !== state.tab) {
      state = { tab };
      history.pushState(state, '');
      window.scrollTo(0, 0);
    }
    setQuery('');
  },
  grouping: (key) => {
    grouping = key;
    render();
    view.querySelector(`[data-grouping="${key}"]`)?.focus();
  },
  // Ein zweiter Tipp auf denselben Filter hebt ihn auf.
  filter: (key) => {
    if (key === 'alle') filter = NO_FILTER;
    else if (key === 'alkoholfrei') filter = { ...filter, alcoholFree: !filter.alcoholFree };
    else filter = { ...filter, type: filter.type === key ? '' : key };
    searchLimit = SEARCH_PAGE_SIZE;
    render();
    view.querySelector(`[data-filter="${key}"]`)?.focus({ preventScroll: true });
  },
  step: (delta, { id }) => stepQuantity(id, Number(delta)),
  drink: drinkBottle,
  restock: restockWine,
  editWine: (id) => openWineDialog(id),
  photo: (id) => {
    const wine = cellar.wines.find((candidate) => candidate.id === id);
    if (wine?.photo) showPhoto(wine.photo, wine.title, [wine.producer, wine.place]);
  },
  editDrink: openDrinkDialog,
  newWine: openCapture,
  menu: openMenu,
  moreHits: () => {
    searchLimit += SEARCH_PAGE_SIZE;
    render();
  },
};

const toAttribute = (key) => `data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
const ACTION_SELECTOR = Object.keys(ACTIONS).map((key) => `[${toAttribute(key)}]`).join(',');

document.addEventListener('click', (event) => {
  const target = event.target.closest(ACTION_SELECTOR);
  if (!target || !cellar) return;
  const key = Object.keys(ACTIONS).find((candidate) => candidate in target.dataset);
  ACTIONS[key](target.dataset[key], target.dataset);
});

searchInput.addEventListener('input', () => { if (cellar) setQuery(searchInput.value); });
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') searchInput.blur();
});
clearButton.addEventListener('click', () => {
  searchInput.value = '';
  setQuery('');
  searchInput.focus();
});

// Erst nach dem Laden, damit das Zwischenspeichern der App nicht mit dem Start konkurriert.
// Ohne Service Worker läuft die App weiter, nur nicht offline. Auf dem eigenen Rechner bleibt er aus:
// Dort würde er beim Entwickeln die alte Fassung festhalten und andere Seiten auf demselben Port abfangen.
const isLocalTest = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && !isLocalTest) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' })
      .catch((error) => console.warn('Offline-Betrieb nicht verfügbar:', error));
  });
}

async function start() {
  await store.initStore();
  await loadData();
  initChanges({ getData: () => data, flush, refresh });
  initMenu();
  restoreBatch();
  watchForUpdate(navigator.serviceWorker, flush);
  query = searchInput.value; // schon während des Ladens getippt
  initHistory();
  render();
}

start().catch(showError);
