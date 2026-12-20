// Abgeleitete Werte: Trinkstatus, Gruppen, Suchindex. Kennt weder DOM noch Datenbank.

import { QUALITIES, WINDOW_FIELDS } from './research.js';

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

// „Grüner“, „gruener“ und „GRÜNER“ sollen dasselbe sein.
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Wer „Müller“ sucht, tippt „mueller“ oder lässt die Punkte weg; der Suchtext enthält beide Formen.
function buildSearchText(parts) {
  const text = parts.filter(Boolean).join(' ');
  return `${normalizeText(text)} ${normalizeText(text.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}`;
}

export function searchTokens(query) {
  const normalized = normalizeText(query);
  return normalized === '' ? [] : normalized.split(' ');
}

// Mehrere Begriffe werden UND-verknüpft.
export function filterWines(wines, tokens) {
  return wines.filter((wine) => tokens.every((token) => wine.searchText.includes(token)));
}

/* ---------- Datum und Zahlen ---------- */

export function todayIso(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function formatDate(iso) {
  const [year, month, day] = String(iso).slice(0, 10).split('-');
  return `${day}.${month}.${year}`;
}

export function formatTimestamp(iso) {
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatQuantity(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '';
  return String(Math.round(number * 100) / 100).replace('.', ',');
}

export const formatBottles = (count) => `${count} ${count === 1 ? 'Flasche' : 'Flaschen'}`;
export const formatWines = (count) => `${count} ${count === 1 ? 'Wein' : 'Weine'}`;

/* ---------- Trinkfenster und Trinkstatus ---------- */

export const STATUS = {
  tooEarly: { label: 'zu früh', tone: '' },
  drinkable: { label: 'trinkbar', tone: 'ok' },
  peak: { label: 'Höhepunkt', tone: 'peak' },
  soon: { label: 'bald trinken', tone: 'warn' },
  past: { label: 'überschritten – prüfen', tone: 'crit' },
  unknown: { label: 'Trinkfenster unbekannt', tone: 'unknown' },
};

export function hasWindow(source) {
  return Boolean(source) && WINDOW_FIELDS.some((field) => source[field] != null);
}

// Das eigene Fenster gilt ganz oder gar nicht. Feldweise gemischt könnten sich die Jahre widersprechen.
export function effectiveWindow(wine) {
  const pick = (source, origin) => ({
    ...Object.fromEntries(WINDOW_FIELDS.map((field) => [field, source[field] ?? null])),
    origin,
  });
  if (hasWindow(wine)) return pick(wine, 'eigene Angabe');
  if (hasWindow(wine.research)) return pick(wine.research, 'Recherche');
  return null;
}

// Die Reihenfolge der Zeilen ist die der Tabelle in WEIN-SPEC.md §6; die erste zutreffende gilt.
export function drinkStatus(drinkWindow, year) {
  if (!drinkWindow) return 'unknown';
  const { drinkFrom, peakFrom, peakTo, drinkUntil } = drinkWindow;
  if (drinkUntil !== null && year > drinkUntil) return 'past';
  if (drinkFrom !== null && year < drinkFrom) return 'tooEarly';
  // Ohne jedes Ende wäre „trinkbar“ auch bei einem 50 Jahre alten Wein noch grün.
  if (peakTo === null && drinkUntil === null) return 'unknown';
  if (peakTo !== null && year > peakTo) return 'soon';
  if (peakTo === null && year === drinkUntil) return 'soon';
  if (peakFrom !== null && peakTo !== null && year >= peakFrom) return 'peak';
  if (drinkFrom === null && peakFrom !== null && year < peakFrom) return 'unknown';
  return 'drinkable';
}

export function formatWindow(drinkWindow) {
  if (!drinkWindow) return '';
  const from = drinkWindow.drinkFrom ?? drinkWindow.peakFrom;
  const until = drinkWindow.drinkUntil ?? drinkWindow.peakTo;
  if (from !== null && until !== null) return from === until ? String(from) : `${from}–${until}`;
  return from !== null ? `ab ${from}` : `bis ${until}`;
}

/* ---------- Weine ---------- */

export const QUALITY_LABELS = { besonders: 'Besonders', gut: 'Gut', alltag: 'Alltag' };
export const TYPE_LABELS = {
  rot: 'Rotwein', weiss: 'Weißwein', rose: 'Rosé', schaum: 'Schaumwein', suess: 'Süßwein', andere: 'Andere',
};

const ALCOHOL_FREE = /\b(alkoholfrei\w*|entalkoholisiert\w*|ohne alkohol|dealcoholi[sz]ed|alcohol free|non alcoholic|sans alcool|sin alcohol|senza alcol|analcolico)\b/;
const NOT_ALCOHOL_FREE = /\b(nicht|kein\w*) (alkoholfrei\w*|entalkoholisiert\w*)/g;

// Die eigene Angabe gilt. Fehlt sie, zählt der Text: Früher erfasste Weine tragen das Merkmal nur dort.
export function isAlcoholFree(wine) {
  if (typeof wine?.alcoholFree === 'boolean') return wine.alcoholFree;
  const text = [wine?.name, wine?.producer, wine?.appellation, wine?.grapes, wine?.note, wine?.research?.summary, wine?.research?.priceNote]
    .filter(Boolean).join(' | ');
  return ALCOHOL_FREE.test(normalizeText(text).replace(NOT_ALCOHOL_FREE, '')) || /\b0[.,]0\s*%/.test(text);
}

export const NO_FILTER = { type: '', alcoholFree: false };
export const isFiltering = (filter) => filter.type !== '' || filter.alcoholFree;

export const selectWines = (wines, filter) => wines.filter((wine) => (filter.type === '' || wine.type === filter.type)
  && (!filter.alcoholFree || wine.isAlcoholFree));

const byWine = (a, b) => collator.compare(a.producer, b.producer)
  || collator.compare(a.name, b.name)
  || (a.vintage ?? Infinity) - (b.vintage ?? Infinity);

// Mitte der Handelsspanne, auf halbe Euro gerundet: Mehr Genauigkeit gäbe die Schätzung nicht her.
export function estimatePrice(research) {
  const prices = [research?.priceLow, research?.priceHigh].filter((price) => price != null);
  if (prices.length === 0) return null;
  return Math.round((prices.reduce((sum, price) => sum + price, 0) / prices.length) * 2) / 2;
}

// Der eigene Preis hat Vorrang vor der Schätzung.
const bottlePrice = ({ research, purchasePrice }) => purchasePrice ?? estimatePrice(research);

function decorateWine(wine, locationById, photoByWine, year) {
  // Verweist locationId ins Leere, gilt der Wein als „ohne Standort“, statt zu verschwinden.
  const location = locationById.get(wine.locationId) ?? null;
  const place = [location?.name, wine.placeNote].filter(Boolean).join(' · ');
  const drinkWindow = effectiveWindow(wine);
  const alcoholFree = isAlcoholFree(wine);
  return {
    ...wine,
    location,
    place,
    drinkWindow,
    isAlcoholFree: alcoholFree,
    status: drinkStatus(drinkWindow, year),
    price: bottlePrice(wine),
    photo: photoByWine.get(wine.id)?.image ?? null,
    title: [wine.name, wine.vintage].filter(Boolean).join(' '),
    origin: [wine.region, wine.country].filter(Boolean).join(', '),
    searchText: buildSearchText([
      wine.producer, wine.name, wine.vintage, wine.country, wine.region, wine.appellation, wine.grapes, place, wine.note,
      alcoholFree && 'alkoholfrei',
    ]),
  };
}

// Baut aus den Rohdaten der Objektspeicher alles, was die Ansichten brauchen.
export function buildCellar({ wines, drinks, locations, photos }, year = new Date().getFullYear()) {
  const locationList = [...locations].sort((a, b) => a.order - b.order || collator.compare(a.name, b.name));
  const locationById = new Map(locationList.map((location) => [location.id, location]));
  const photoByWine = new Map(photos.map((photo) => [photo.wineId, photo]));

  const wineList = wines.map((wine) => decorateWine(wine, locationById, photoByWine, year)).sort(byWine);
  const wineById = new Map(wineList.map((wine) => [wine.id, wine]));
  const drinkList = drinks
    .map((drink) => ({ ...drink, wine: wineById.get(drink.wineId) ?? null }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  // „Wieder in den Keller“ gehört zum Wein, nicht zur Flasche; nur der neueste Eintrag bietet es an.
  const offered = new Set();
  for (const drink of drinkList) {
    drink.canRestock = drink.wine?.quantity === 0 && !offered.has(drink.wineId);
    offered.add(drink.wineId);
  }

  return {
    year,
    wines: wineList,
    stock: wineList.filter((wine) => wine.quantity > 0),
    drinks: drinkList,
    locations: locationList,
  };
}

export const countBottles = (wines) => wines.reduce((sum, wine) => sum + wine.quantity, 0);

// Grobe Orientierung, kein Schätzwert: nennt deshalb immer, für wie viele Flaschen ein Preis vorliegt.
export function estimateValue(wines) {
  const priced = wines.filter((wine) => wine.price !== null);
  return {
    total: priced.reduce((sum, wine) => sum + wine.price * wine.quantity, 0),
    bottles: countBottles(priced),
  };
}

/* ---------- Gruppen ---------- */

// Gruppen für den Reiter „Keller“; leere entfallen, das Unbestimmte steht am Ende.
export function groupStock({ stock, locations }, grouping) {
  const groups = grouping === 'quality'
    ? [...QUALITIES].reverse().map((quality) => ({
      title: QUALITY_LABELS[quality], wines: stock.filter((wine) => wine.quality === quality),
    })).concat({ title: 'Ohne Qualitätsstufe', wines: stock.filter((wine) => !wine.quality) })
    : locations.map((location) => ({
      title: location.name, wines: stock.filter((wine) => wine.location?.id === location.id),
    })).concat({ title: 'Ohne Standort', wines: stock.filter((wine) => !wine.location) });
  return groups.filter((group) => group.wines.length > 0);
}

// Die drei Blöcke des Reiters „Trinken“: zuerst, was am frühesten endet.
export function drinkGroups({ stock }) {
  const end = ({ drinkWindow }) => drinkWindow.drinkUntil ?? drinkWindow.peakTo;
  const pick = (status) => stock.filter((wine) => wine.status === status)
    .sort((a, b) => end(a) - end(b) || byWine(a, b));
  return {
    past: pick('past'),
    soon: pick('soon'),
    peak: pick('peak'),
    unknown: stock.filter((wine) => wine.status === 'unknown').length,
  };
}
