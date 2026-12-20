// Prüft Rechercheergebnisse. Kennt weder Oberfläche noch Speicher.
//
// Was hier ankommt, stammt aus einem Chat oder einer Datei und ist nicht vertrauenswürdig:
// Nur bekannte Felder mit passendem Typ bleiben übrig.

export const WINDOW_FIELDS = ['drinkFrom', 'peakFrom', 'peakTo', 'drinkUntil'];
export const QUALITIES = ['alltag', 'gut', 'besonders'];
const CONFIDENCES = ['hoch', 'mittel', 'gering'];

const FIRST_YEAR = 1700;
const LAST_YEAR = 2300;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const asArray = (value) => (Array.isArray(value) ? value : []);

export const cleanText = (value) => (typeof value === 'string' ? value : '');
export const cleanChoice = (choices) => (value) => (choices.includes(value) ? value : '');
export const cleanAmount = (value) => (Number.isFinite(value) && value >= 0 ? value : null);
export const cleanYear = (value) => (
  Number.isInteger(value) && value >= FIRST_YEAR && value <= LAST_YEAR ? value : null);

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // Date rechnet den 31.02. stillschweigend in den März um; der Rückvergleich deckt das auf.
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function isAscendingWindow(source) {
  const years = WINDOW_FIELDS.map((field) => source[field]).filter((year) => year != null);
  return years.every((year, index) => index === 0 || years[index - 1] <= year);
}

// Ein widersprüchliches Trinkfenster wird ganz verworfen: Welcher der Werte falsch ist, lässt
// sich nicht erkennen, und ein halbes Fenster ergäbe einen falschen Trinkstatus.
export function cleanWindow(source) {
  const years = Object.fromEntries(WINDOW_FIELDS.map((field) => [field, cleanYear(source[field])]));
  return isAscendingWindow(years) ? years : Object.fromEntries(WINDOW_FIELDS.map((field) => [field, null]));
}

function cleanScore(entry) {
  if (!isObject(entry) || !Number.isFinite(entry.score)) return null;
  return { source: cleanText(entry.source), score: entry.score, year: cleanYear(entry.year) };
}

// Nur Webadressen: Die Quellen werden später als Links angezeigt, eine Adresse wie
// „javascript:…“ würde dort Code ausführen.
const isWebAddress = (value) => typeof value === 'string' && /^https?:\/\//i.test(value);

// Liefert das geprüfte Rechercheergebnis oder null, wenn keines vorliegt.
export function sanitizeResearch(value) {
  if (!isObject(value)) return null;
  return {
    fetchedAt: isIsoDate(value.fetchedAt) ? value.fetchedAt : '',
    confidence: cleanChoice(CONFIDENCES)(value.confidence),
    priceLow: cleanAmount(value.priceLow),
    priceHigh: cleanAmount(value.priceHigh),
    priceNote: cleanText(value.priceNote),
    suggestedQuality: cleanChoice(QUALITIES)(value.suggestedQuality),
    criticScores: asArray(value.criticScores).map(cleanScore).filter(Boolean),
    sources: asArray(value.sources).filter(isWebAddress),
    summary: cleanText(value.summary),
    ...cleanWindow(value),
  };
}
