// Rendering der Reiter. Reine Funktionen: Kontext hinein, Markup heraus.
//
// ctx = { cellar, state, query, searching, searchLimit, hits, grouping, filter }
//   cellar: die abgeleiteten Daten aus model.js
//   hits:   bei aktiver Suche die Treffer über alle Weine, auch ausgetrunkene

import { html, raw } from './html.js';
import {
  countBottles, drinkGroups, estimateValue, formatBottles, formatDate, formatWindow, formatWines, groupStock,
  isFiltering, QUALITY_LABELS, selectWines, STATUS, TYPE_LABELS,
} from './model.js';

const BOTTLE_ICON = raw('<svg width="20" height="44" viewBox="0 0 20 44" fill="currentColor" aria-hidden="true"><path d="M7.5 1h5v12c0 3 4.5 4 4.5 9v18.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 3 40.5V22c0-5 4.5-6 4.5-9z"/></svg>');
const VALUE_STEP = 10;

export function renderMain(ctx) {
  if (ctx.searching) return renderSearch(ctx);
  if (ctx.state.tab === 'trinken') return renderDrinking(ctx);
  if (ctx.state.tab === 'getrunken') return renderHistory(ctx);
  return renderCellar(ctx);
}

/* ---------- Bausteine ---------- */

const emptyState = (title, text) => html`<div class="empty"><strong>${title}</strong>${text}</div>`;

const groupBlock = (title, sub, body) => html`<section class="group">
  <div class="grouphead"><h2>${title}</h2><span class="sub">${sub}</span></div>${body}</section>`;

// Ohne Foto eine Flasche in der Farbe der Weinart, damit die Zeilen trotzdem unterscheidbar sind.
const bottleIcon = (wine) => html`<span class="thumb type-${wine.type || 'andere'}">${BOTTLE_ICON}</span>`;

const photoButton = (wine) => html`<button type="button" class="thumb" data-photo="${wine.id}" aria-label="Foto vergrößern: ${wine.title}"><img src="${wine.photo}" alt="" loading="lazy"></button>`;

// Das Foto ist eine eigene Schaltfläche neben dem Wein; ineinander dürfen Schaltflächen nicht stehen.
const wineHead = (wine, opener) => html`<div class="winehead">${wine?.photo ? photoButton(wine) : ''}${opener}</div>`;

const statusBadge = ({ status }) => html`<span class="badge ${STATUS[status].tone}">${STATUS[status].label}</span>`;

const restockButton = (wine) => html`<button type="button" class="btn" data-restock="${wine.id}">Wieder in den Keller</button>`;

function wineRow(wine) {
  const years = formatWindow(wine.drinkWindow);
  const inStock = wine.quantity > 0;
  const details = [TYPE_LABELS[wine.type], wine.origin, wine.place].filter(Boolean).join(' · ');
  return html`<article class="row winerow">
    ${wineHead(wine, html`<button type="button" class="wineopen" data-edit-wine="${wine.id}">
      ${wine.photo ? '' : bottleIcon(wine)}
      <span class="winemain">
        <span class="rowname">${wine.title}</span>
        ${wine.producer ? html`<span class="producer">${wine.producer}</span>` : ''}
        <span class="rowmeta">
          ${statusBadge(wine)}
          ${wine.isAlcoholFree ? html`<span class="badge ok">alkoholfrei</span>` : ''}
          ${wine.quality ? html`<span class="badge loc">${QUALITY_LABELS[wine.quality]}</span>` : ''}
          ${years ? html`<span><span class="num">${years}</span> (${wine.drinkWindow.origin})</span>` : ''}
        </span>
        ${details ? html`<span class="rowmeta">${details}</span>` : ''}
      </span>
    </button>`)}
    <div class="winecontrols">${inStock ? html`
      <button type="button" class="btn" data-drink="${wine.id}" aria-label="Getrunken: ${wine.title}">Getrunken</button>
      <div class="stepper">
        <button type="button" data-step="-1" data-id="${wine.id}" aria-label="eine Flasche weniger: ${wine.title}">−</button>
        <div class="qty num">${wine.quantity}<small>&nbsp;Fl.</small></div>
        <button type="button" data-step="1" data-id="${wine.id}" aria-label="eine Flasche mehr: ${wine.title}">+</button>
      </div>` : html`<span class="badge">ausgetrunken</span>${restockButton(wine)}`}</div>
  </article>`;
}

const wineList = (wines) => html`<div class="list">${wines.map(wineRow)}</div>`;

const wineBlock = (title, wines) => (wines.length === 0 ? '' : groupBlock(
  title, `${formatWines(wines.length)} · ${formatBottles(countBottles(wines))}`, wineList(wines)));

const noWines = () => emptyState('Noch keine Weine', 'Unten rechts auf „Wein“ tippen und den ersten Wein anlegen.');

/* ---------- Filter ---------- */

const FILTER_TYPES = { rot: 'Rot', weiss: 'Weiß', rose: 'Rosé', schaum: 'Schaumwein' };

const chip = (key, label, pressed) => html`<button type="button" class="chip" data-filter="${key}" aria-pressed="${String(pressed)}">${label}</button>`;

// „Alkoholfrei“ steht neben der Weinart, nicht statt ihr: Auch ein Sekt kann alkoholfrei sein.
const filterBar = (filter) => html`<div class="chips" role="group" aria-label="Filtern">
  ${chip('alle', 'Alle', !isFiltering(filter))}
  ${Object.entries(FILTER_TYPES).map(([type, label]) => chip(type, label, filter.type === type))}
  ${chip('alkoholfrei', 'Alkoholfrei', filter.alcoholFree)}
</div>`;

const filterName = ({ type, alcoholFree }) => [FILTER_TYPES[type], alcoholFree && 'Alkoholfrei'].filter(Boolean).join(' und ');

/* ---------- Reiter „Keller“ ---------- */

const GROUPINGS = { location: 'Standort', quality: 'Qualität' };

function cellarSummary(stock) {
  const bottles = countBottles(stock);
  const value = estimateValue(stock);
  const rounded = Math.round(value.total / VALUE_STEP) * VALUE_STEP;
  return html`<p class="summary"><strong>${formatBottles(bottles)}</strong> · ${formatWines(stock.length)}
    ${value.bottles > 0 ? html`<br><small>Grobe Orientierung: rund ${rounded.toLocaleString('de-DE')} €
      (Preis bekannt für ${value.bottles} von ${bottles} Flaschen)</small>` : ''}</p>`;
}

function renderCellar({ cellar, grouping, filter }) {
  if (cellar.stock.length === 0) return noWines();
  const stock = selectWines(cellar.stock, filter);
  if (stock.length === 0) {
    return html`${filterBar(filter)}${emptyState('Kein passender Wein', `Im Bestand gibt es nichts für „${filterName(filter)}“. „Alle“ hebt den Filter auf.`)}`;
  }
  return html`${filterBar(filter)}<div class="cellarhead">
      ${cellarSummary(stock)}
      <div class="segmented" role="group" aria-label="Gruppieren nach">
        ${Object.entries(GROUPINGS).map(([key, label]) => html`<button type="button" data-grouping="${key}"
          aria-pressed="${String(key === grouping)}">${label}</button>`)}
      </div>
    </div>
    ${groupStock({ ...cellar, stock }, grouping).map((group) => wineBlock(group.title, group.wines))}`;
}

/* ---------- Reiter „Trinken“ ---------- */

const ESTIMATE_NOTE = 'Trinkfenster sind Schätzungen und kennen die Lagerung nicht. '
  + '„Überschritten“ heißt prüfen, nicht wegschütten.';

function renderDrinking({ cellar }) {
  if (cellar.stock.length === 0) return noWines();
  const { past, soon, peak, unknown } = drinkGroups(cellar);
  const nothingKnown = unknown === cellar.stock.length;
  const blocks = past.length + soon.length + peak.length > 0
    ? html`${wineBlock('Überschritten – prüfen', past)}
      ${wineBlock('Bald trinken', soon)}
      ${wineBlock('Am Höhepunkt', peak)}`
    : nothingKnown
      // Eine Entwarnung wäre hier falsch: Ohne Trinkfenster weiß die App nichts.
      ? emptyState('Noch keine Aussage möglich', 'Für keinen Wein im Bestand ist ein Trinkfenster bekannt.')
      : emptyState('Nichts drängt', 'Kein Wein mit bekanntem Trinkfenster ist überschritten, bald fällig oder am Höhepunkt.');
  return html`${blocks}
    ${unknown > 0 && !nothingKnown ? html`<p class="footnote">${unknown === 1
      ? 'Ein Wein hat kein aussagekräftiges Trinkfenster'
      : `${unknown} Weine haben kein aussagekräftiges Trinkfenster`} und ${unknown === 1 ? 'fehlt' : 'fehlen'} hier.</p>` : ''}
    <p class="footnote">${ESTIMATE_NOTE}</p>`;
}

/* ---------- Reiter „Getrunken“ ---------- */

const stars = (rating) => html`<span class="stars" role="img" aria-label="${rating} von 5 Sternen">${'★'.repeat(rating)}<span>${'★'.repeat(5 - rating)}</span></span>`;

const drinkRow = ({ id, wine, date, rating, note, canRestock }) => html`<article class="row winerow">
  ${wineHead(wine, html`<button type="button" class="wineopen" data-edit-drink="${id}">
    ${wine && !wine.photo ? bottleIcon(wine) : ''}
    <span class="winemain">
      <span class="rowname">${wine ? wine.title : 'Unbekannter Wein'}</span>
      ${wine?.producer ? html`<span class="producer">${wine.producer}</span>` : ''}
      <span class="rowmeta"><span class="num">${formatDate(date)}</span>${rating ? stars(rating) : html`<span>ohne Bewertung</span>`}</span>
      ${note ? html`<span class="drinknote">${note}</span>` : ''}
    </span>
  </button>`)}
  ${canRestock ? html`<div class="winecontrols">${restockButton(wine)}</div>` : ''}
</article>`;

function renderHistory({ cellar: { drinks } }) {
  if (drinks.length === 0) {
    return emptyState('Noch nichts getrunken', 'Mit „Getrunken“ an einem Wein entsteht hier ein Eintrag mit Datum, Sternen und Notiz.');
  }
  return groupBlock('Getrunken', formatBottles(drinks.length), html`<div class="list">${drinks.map(drinkRow)}</div>`);
}

/* ---------- Suche ---------- */

function renderSearch({ cellar, hits, query, searchLimit, filter }) {
  if (hits.length === 0) {
    return html`${filterBar(filter)}${emptyState('Nichts gefunden', isFiltering(filter)
      ? `Kein Wein unter „${filterName(filter)}“ enthält „${query}“. „Alle“ hebt den Filter auf.`
      : `Kein Wein enthält „${query}“. Andere Schreibweise oder ein Teilwort probieren.`)}`;
  }
  // Bei sehr vielen Treffern zuerst nur die ersten zeigen, damit das Tippen flüssig bleibt.
  const shown = hits.slice(0, searchLimit);
  const hidden = hits.length - shown.length;
  return html`${filterBar(filter)}${groupBlock('Treffer', `${hits.length} von ${cellar.wines.length}`, html`${wineList(shown)}
    ${hidden > 0 ? html`<button type="button" class="btn morebtn" data-more-hits>Weitere anzeigen (${hidden})</button>` : ''}`)}`;
}
