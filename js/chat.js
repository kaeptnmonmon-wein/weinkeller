// Übergabe an den Claude-Chat und zurück: erzeugt den Auftrag und liest die Antwort.
// readResult() ist die einzige Eingangsstelle für Rechercheergebnisse, gleich woher der Text kommt.

import { html } from './html.js';
import { showPanel, showToast } from './overlay.js';
import { todayIso } from './model.js';
import { WINE_TYPES } from './store.js';
import { COUNTRIES } from './choices.js';
import { isAscendingWindow, sanitizeResearch, WINDOW_FIELDS } from './research.js';

const FORMAT = 'weinkeller-recherche';
const VERSION = 1;
const MAX_TEXT = 2000;

const TEXT_FIELDS = ['producer', 'name', 'country', 'region', 'appellation', 'grapes'];
const FIELD_LABELS = {
  vintage: 'Jahrgang', type: 'Weinart', alcoholFree: 'Alkoholfrei', bottleSize: 'Flaschengröße', priceLow: 'Preis von', priceHigh: 'Preis bis',
  confidence: 'Sicherheit der Angaben', suggestedQuality: 'Qualitätsvorschlag', fetchedAt: 'Abrufdatum',
  drinkFrom: 'trinkbar ab', peakFrom: 'Höhepunkt von', peakTo: 'Höhepunkt bis', drinkUntil: 'spätestens bis',
};

/* ---------- Auftrag ---------- */

const emptyWine = (wine) => ({
  ref: wine?.id ?? '',
  ...(wine ? {} : { photo: null }),
  producer: '', name: '', vintage: null, country: '', region: '', appellation: '', grapes: '', type: '',
  ...(wine ? {} : { alcoholFree: null }),
  bottleSize: null,
  research: {
    fetchedAt: todayIso(), confidence: '', priceLow: null, priceHigh: null, priceNote: '', suggestedQuality: '',
    criticScores: [{ source: '', score: null, year: null }], sources: [], summary: '',
    drinkFrom: null, peakFrom: null, peakTo: null, drinkUntil: null,
  },
});

function describeWine(wine) {
  const known = {
    Erzeuger: wine.producer, Name: wine.name, Jahrgang: wine.vintage ?? 'ohne', Land: wine.country, Region: wine.region,
    Appellation: wine.appellation, Rebsorte: wine.grapes,
  };
  return Object.entries(known).filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join('; ');
}

// Muss für sich allein verständlich sein: Der Chat kennt die App nicht.
export function buildPrompt(wine = null, photoCount = 0) {
  const task = wine
    ? `Recherchiere diesen Wein neu: ${describeWine(wine)}. Übernimm "ref" unverändert aus dem Format unten.`
    : 'Erkenne jeden Wein auf den angehängten Fotos: Erzeuger, Name, Jahrgang, Herkunft, Rebsorte. Mehrere Fotos können dieselbe Flasche zeigen, etwa Vorder- und Rückseite; nutze sie gemeinsam. Jeder Wein bekommt einen eigenen Eintrag in "wines", derselbe Wein nur einmal. "name" ist Cuvée, Lage oder Bezeichnung ohne Erzeuger und ohne Jahrgang.';
  const photoRule = wine ? '' : `\n- photo: Nummer des Fotos, das die Vorderseite dieser Flasche am besten zeigt, auch wenn du den Wein an der Rückseite erkannt hast; eine Rückseite nur, wenn es keine Vorderseite gibt. Gezählt wird in der Reihenfolge der angehängten Fotos ab 1${photoCount > 1 ? ` (es sollten ${photoCount} Fotos sein)` : ''}.`;
  return `${task}

Suche dazu im Internet: den typischen Handelspreis in EUR als Spanne je Flasche, Kritikerbewertungen mit Quelle und das Trinkfenster in Jahren (trinkbar ab, Höhepunkt von–bis, spätestens bis) mit Quelle. Schlage eine Qualitätsstufe vor.

Wenn etwas nicht lesbar oder nicht auffindbar ist, lass das Feld leer und nenne den Grund in "summary"; rate nicht. Nenne in "sources" nur Seiten, die du wirklich gelesen hast.

Gib alles in genau einem JSON-Codeblock in diesem Format aus, sonst nichts:

${JSON.stringify({ format: FORMAT, version: VERSION, wines: [emptyWine(wine)] }, null, 1)}

Regeln für die Werte:${photoRule}
- Jahre und Preise als Zahl ohne Anführungszeichen, Unbekanntes null oder "".
- drinkFrom (trinkbar ab) <= peakFrom <= peakTo <= drinkUntil (spätestens bis), jeweils eine einzelne Jahreszahl wie 2028.
- Das Trinkfenster gehört immer in diese vier Felder, nie nur in "summary": Die App liest keine Jahre aus dem Text.
- type: ${WINE_TYPES.join(', ')}. "schaum" gilt für alles mit Kohlensäure, auch Sekt, Crémant, Champagner, Cava, Prosecco, Perlwein, Secco und Frizzante.${wine ? '' : '\n- alcoholFree: true bei alkoholfreiem oder entalkoholisiertem Wein, sonst false.'}
- bottleSize: Liter, z. B. 0.75.
- confidence (Sicherheit der Angaben): hoch, mittel, gering.
- suggestedQuality: alltag, gut, besonders.
- summary: kurze Begründung auf Deutsch, höchstens drei Sätze.
- Ländernamen auf Deutsch, z. B. ${COUNTRIES.join(', ')}. Mehrere Rebsorten mit Komma trennen, deutsche Namen wie Grauburgunder oder Spätburgunder nur bei Weinen aus Deutschland und Österreich.`;
}

// Muss direkt im Tipp-Ereignis laufen, sonst verweigert iOS den Zugriff auf die Zwischenablage.
export async function copyPrompt(wine = null, photoCount = 0) {
  const prompt = buildPrompt(wine, photoCount);
  try {
    await navigator.clipboard.writeText(prompt);
    showToast('Auftrag kopiert. Jetzt im Claude-Chat einfügen.');
  } catch {
    const { panel } = showPanel({
      title: 'Auftrag von Hand kopieren',
      body: html`<p class="fieldnote">Das Gerät erlaubt kein automatisches Kopieren. Bitte den Text markieren und kopieren.</p>
        <div class="field"><textarea class="longtext" readonly aria-label="Auftrag">${prompt}</textarea></div>`,
    });
    panel.querySelector('textarea').select();
  }
}

/* ---------- Antwort ---------- */

// Liefert das Ende des Blocks, der bei start mit { beginnt, oder -1, wenn er nicht abgeschlossen ist.
function blockEnd(text, start) {
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index++) {
    const character = text[index];
    if (inString) {
      if (character === '\\') index++;
      else if (character === '"') inString = false;
    } else if (character === '"') inString = true;
    else if (character === '{') depth++;
    else if (character === '}' && --depth === 0) return index + 1;
  }
  return -1;
}

// Rund um den Block darf beliebiger Text stehen; mehrere Blöcke zählen zusammen.
function findPayloads(text) {
  const payloads = [];
  let start = text.indexOf('{');
  while (start >= 0) {
    const end = blockEnd(text, start);
    let next = start + 1;
    if (end > 0) {
      try {
        const value = JSON.parse(text.slice(start, end));
        if (value?.format === FORMAT) payloads.push(value);
        next = end;
      } catch { /* kein JSON, beim nächsten { weitersuchen */ }
    }
    start = text.indexOf('{', next);
  }
  return payloads;
}

const isBlank = (value) => value === null || value === undefined || value === '';
// „2016“ statt 2016 ist ein Formfehler, kein falscher Wert.
const toNumber = (value) => (typeof value === 'string' && /^\s*\d+([.,]\d+)?\s*$/.test(value) ? Number(value.replace(',', '.')) : value);
const toWord = (value) => (typeof value === 'string' ? value.trim().toLowerCase().replaceAll('ß', 'ss').replaceAll('é', 'e').replaceAll('ü', 'ue') : value);
const SPARKLING = ['sekt', 'cremant', 'champagner', 'champagne', 'cava', 'prosecco', 'secco', 'perl', 'frizzante', 'spumante'];
const toBoolean = (value) => ({ true: true, false: false, ja: true, nein: false }[toWord(String(value ?? ''))] ?? null);
const toText = (value) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

// Liefert den geprüften Wein und im Klartext, was nicht übernommen wurde.
function readWine(raw) {
  const source = raw.research && typeof raw.research === 'object' && !Array.isArray(raw.research) ? raw.research : {};
  const prepared = { ...source };
  for (const field of [...WINDOW_FIELDS, 'priceLow', 'priceHigh']) prepared[field] = toNumber(source[field]);
  for (const field of ['confidence', 'suggestedQuality']) prepared[field] = toWord(source[field]);
  for (const field of ['priceNote', 'summary']) prepared[field] = toText(source[field]);
  if (Array.isArray(source.criticScores)) {
    prepared.criticScores = source.criticScores.map((entry) => ({ ...entry, score: toNumber(entry?.score), year: toNumber(entry?.year) }));
  }
  const research = sanitizeResearch(prepared);
  if (research.priceLow !== null && research.priceHigh !== null && research.priceLow > research.priceHigh) {
    [research.priceLow, research.priceHigh] = [research.priceHigh, research.priceLow];
  }

  const vintage = toNumber(raw.vintage);
  const size = toNumber(raw.bottleSize);
  const word = toWord(raw.type)?.toString().replace(/wein$/, '') ?? '';
  const type = SPARKLING.includes(word) ? 'schaum' : word;
  const wine = {
    ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, toText(raw[field])])),
    vintage: Number.isInteger(vintage) && vintage >= 1700 && vintage <= new Date().getFullYear() ? vintage : null,
    type: WINE_TYPES.includes(type) ? type : '',
    alcoholFree: toBoolean(raw.alcoholFree),
    bottleSize: Number.isFinite(size) && size > 0 && size <= 30 ? size : null,
  };

  const issues = [];
  const years = Object.fromEntries(WINDOW_FIELDS.map((field) => [field, Number.isInteger(prepared[field]) ? prepared[field] : null]));
  const isContradictory = !isAscendingWindow(years);
  if (isContradictory) issues.push('Trinkfenster nicht übernommen: Die Jahre steigen nicht an.');
  const check = (field, given, kept) => {
    if (isBlank(given) || !isBlank(kept) || (isContradictory && WINDOW_FIELDS.includes(field))) return;
    issues.push(`${FIELD_LABELS[field]} „${String(given).slice(0, 40)}“ nicht übernommen.`);
  };
  for (const field of ['vintage', 'type', 'alcoholFree', 'bottleSize']) check(field, raw[field], wine[field]);
  for (const field of Object.keys(FIELD_LABELS)) if (field in research) check(field, source[field], research[field]);
  if (!isContradictory && WINDOW_FIELDS.every((field) => research[field] === null)) {
    issues.push('Claude hat kein Trinkfenster in die Felder eingetragen. Stehen Jahre in der Begründung, bitte von Hand übernehmen.');
  }
  if (!wine.name) issues.push('Kein Name erkannt. Bitte ergänzen.');

  research.fetchedAt ||= todayIso();
  const photo = toNumber(raw.photo);
  return {
    ref: typeof raw.ref === 'string' ? raw.ref : '', photo: Number.isInteger(photo) && photo > 0 ? photo : null, wine, research, issues,
  };
}

// Wirft mit einer verständlichen Meldung, wenn der Text kein brauchbares Ergebnis enthält.
export function readResult(text) {
  const source = String(text ?? '').replaceAll('\u00a0', ' ');
  if (source.trim() === '') throw new Error('Es ist kein Text da. Bitte zuerst die Antwort von Claude kopieren.');
  let payloads = findPayloads(source);
  // Manche Wege ersetzen gerade Anführungszeichen durch typografische. Nur als zweiter Versuch, weil
  // sie innerhalb von Texten völlig richtig sein können.
  if (payloads.length === 0) payloads = findPayloads(source.replace(/[\u201c\u201d\u201e]/g, '"'));
  if (payloads.length === 0) {
    throw new Error(source.includes(FORMAT)
      ? 'Das Ergebnis ist unvollständig oder beschädigt. Bitte die ganze Antwort kopieren, am besten mit dem Kopierknopf am Codeblock.'
      : 'Der Text enthält kein Rechercheergebnis. Bitte die Antwort von Claude kopieren, nicht den Auftrag oder etwas anderes.');
  }
  if (payloads.some((payload) => !(payload.version <= VERSION))) {
    throw new Error('Das Ergebnis hat ein neueres Format. Bitte zuerst die App aktualisieren und den Auftrag neu kopieren.');
  }
  const wines = payloads.flatMap((payload) => (Array.isArray(payload.wines) ? payload.wines : []))
    .filter((wine) => typeof wine === 'object' && wine !== null && !Array.isArray(wine))
    .map(readWine)
    // Der Auftrag selbst enthält das leere Format; ohne jede Angabe gibt es nichts zu prüfen.
    .filter(({ ref, wine, research }) => TEXT_FIELDS.some((field) => wine[field]) || (ref && research.summary));
  if (wines.length === 0) throw new Error('In diesem Text steht kein ausgefüllter Wein. Wurde der Auftrag statt der Antwort kopiert?');
  return wines;
}
