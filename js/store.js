// IndexedDB-Zugriff, Schema und Migrationen. Kennt keine Oberfläche.

import {
  cleanAmount, cleanChoice, cleanText, cleanWindow, cleanYear, isIsoDate, QUALITIES, sanitizeResearch,
} from './research.js';

const DATABASE_NAME = 'weinkeller';
const DATABASE_VERSION = 1;

export const STORE_NAMES = ['wines', 'drinks', 'locations', 'photos'];
// Löschvermerke: { id, store, deletedAt }. Ohne sie käme ein gelöschter Datensatz beim nächsten
// Import von einem anderen Gerät zurück.
export const DELETIONS = 'deletions';

const ID_PREFIXES = { wines: 'wine', drinks: 'drk', locations: 'loc', photos: 'pho' };

export const WINE_TYPES = ['rot', 'weiss', 'rose', 'schaum', 'suess', 'andere'];
const DEFAULT_BOTTLE_SIZE = 0.75;

const isFilled = (value) => typeof value === 'string' && value.trim() !== '';
const isJpeg = (value) => typeof value === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value);
const reference = (value) => (isFilled(value) ? value : null);

// required: Pflichtfelder mit ihrer Prüfung.
// fields:   je Feld eine Funktion, die einen beliebigen Wert auf einen gültigen abbildet. Für
//           undefined liefert sie den Standardwert, damit jeder Datensatz vollständig ist.
// finish:   Prüfungen, die mehrere Felder zusammen betreffen; nur beim Einlesen fremder Daten.
const SCHEMA = {
  wines: {
    required: { name: isFilled },
    fields: {
      producer: cleanText,
      vintage: cleanYear,
      country: cleanText,
      region: cleanText,
      appellation: cleanText,
      grapes: cleanText,
      type: cleanChoice(WINE_TYPES),
      // null: keine Angabe, dann entscheidet der Text (isAlcoholFree in model.js).
      alcoholFree: (value) => (typeof value === 'boolean' ? value : null),
      bottleSize: (value) => (Number.isFinite(value) && value > 0 ? value : DEFAULT_BOTTLE_SIZE),
      quantity: (value) => (Number.isInteger(value) && value >= 0 ? value : 1),
      locationId: reference,
      placeNote: cleanText,
      purchasePrice: cleanAmount,
      quality: cleanChoice(QUALITIES),
      note: cleanText,
      drinkFrom: cleanYear,
      peakFrom: cleanYear,
      peakTo: cleanYear,
      drinkUntil: cleanYear,
      research: sanitizeResearch,
    },
    finish: (wine) => ({ ...wine, ...cleanWindow(wine) }),
  },
  drinks: {
    required: { wineId: isFilled, date: isIsoDate },
    fields: {
      rating: (value) => (Number.isInteger(value) && value >= 1 && value <= 5 ? value : null),
      note: cleanText,
    },
  },
  locations: {
    required: { name: isFilled },
    fields: { order: (value) => (Number.isFinite(value) ? value : 0) },
  },
  photos: {
    required: { wineId: isFilled, image: isJpeg },
    fields: {},
  },
};

// Jede Migration bringt die Datenbank von Version n-1 auf n. Bestehende Migrationen nie ändern,
// nur neue Versionen anhängen. Jede Migration listet ihre Objektspeicher fest auf, statt sich auf
// STORE_NAMES zu verlassen – sonst würde eine spätere Erweiterung von STORE_NAMES die Vergangenheit
// umschreiben und ein frischer Start legte denselben Speicher zweimal an.
const MIGRATIONS = {
  1(database) {
    for (const name of ['wines', 'drinks', 'locations', 'photos', 'deletions']) {
      database.createObjectStore(name, { keyPath: 'id' });
    }
  },
};

export class StoreError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'StoreError';
    this.cause = cause;
  }
}

let database = null;

function describeFailure(cause) {
  if (cause?.name === 'QuotaExceededError') {
    return 'Der Speicher des Geräts ist voll. Bitte Platz schaffen und es erneut versuchen.';
  }
  const detail = cause ? ` (${cause.name}: ${cause.message})` : '';
  return `Der Zugriff auf den lokalen Speicher ist fehlgeschlagen${detail}.`;
}

export function newId(storeName) {
  const prefix = ID_PREFIXES[storeName];
  if (!prefix) throw new StoreError(`Unbekannter Objektspeicher „${storeName}“.`);
  // randomUUID gibt es nur in sicheren Kontexten; beim Test über http im LAN fehlt es.
  const uuid = crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${uuid.replaceAll('-', '').slice(0, 12)}`;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new StoreError('Dieser Browser bietet keinen lokalen Speicher (IndexedDB).'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (cause) {
      reject(new StoreError(describeFailure(cause), cause));
      return;
    }
    let created = false;
    request.onupgradeneeded = (event) => {
      created = event.oldVersion === 0;
      for (let version = event.oldVersion + 1; version <= event.newVersion; version++) {
        MIGRATIONS[version](request.result, request.transaction);
      }
    };
    request.onsuccess = () => resolve({ opened: request.result, created });
    request.onerror = () => reject(new StoreError(
      'Der lokale Speicher konnte nicht geöffnet werden. Im privaten Modus von Safari ist das nicht möglich.',
      request.error,
    ));
    request.onblocked = () => reject(new StoreError(
      'Der Speicher wird von einem anderen Fenster der App blockiert. Bitte andere Fenster schließen.',
    ));
  });
}

// Führt work(transaction) aus und liefert, was work zurückgibt, sobald die Transaktion
// wirklich abgeschlossen ist. work gibt eine Funktion zurück, die das Ergebnis liest.
function run(storeNames, mode, work) {
  return new Promise((resolve, reject) => {
    if (!database) {
      reject(new StoreError('Der lokale Speicher ist nicht geöffnet.'));
      return;
    }
    let transaction;
    try {
      transaction = database.transaction(storeNames, mode);
    } catch (cause) {
      reject(new StoreError(describeFailure(cause), cause));
      return;
    }
    let readResult;
    transaction.oncomplete = () => resolve(readResult());
    transaction.onerror = () => reject(new StoreError(describeFailure(transaction.error), transaction.error));
    transaction.onabort = () => reject(new StoreError(describeFailure(transaction.error), transaction.error));
    try {
      readResult = work(transaction);
    } catch (cause) {
      transaction.abort();
      reject(cause instanceof StoreError ? cause : new StoreError(describeFailure(cause), cause));
    }
  });
}

const defaultsOf = (schema) => Object.fromEntries(
  Object.entries(schema.fields).map(([field, clean]) => [field, clean(undefined)]));

function prepareRecord(storeName, record, timestamp) {
  const schema = SCHEMA[storeName];
  if (!schema) throw new StoreError(`Unbekannter Objektspeicher „${storeName}“.`);
  for (const [field, isValid] of Object.entries(schema.required)) {
    if (!isValid(record[field])) {
      throw new StoreError(`Ein Datensatz in „${storeName}“ braucht ein gültiges Feld „${field}“.`);
    }
  }
  return {
    ...defaultsOf(schema),
    ...record,
    id: record.id || newId(storeName),
    updatedAt: timestamp,
  };
}

// Schreibt und löscht über mehrere Objektspeicher in einer Transaktion: entweder alles
// oder nichts. Nötig für Kaskaden wie „Wein samt Foto löschen“. Jedes Löschen hinterlässt einen
// Löschvermerk, in derselben Transaktion.
//   puts:    { wines: [record, …], drinks: […] }
//   deletes: { wines: [id, …] }
// Nur für den Import:
//   tombstones:      Löschvermerke aus einer Sicherung, mit deren eigenem Zeitpunkt
//   clearTombstones: IDs, deren Vermerk fällt, weil eine neuere Fassung den Datensatz zurückbringt
//   keepTimestamps:  updatedAt der Datensätze unverändert übernehmen
// Liefert die geschriebenen Datensätze, in derselben Form wie puts.
export async function commit({ puts = {}, deletes = {}, tombstones = [], clearTombstones = [], keepTimestamps = false }) {
  const timestamp = new Date().toISOString();
  const prepared = {};
  for (const [storeName, records] of Object.entries(puts)) {
    prepared[storeName] = records.map((record) => prepareRecord(
      storeName, record, keepTimestamps && record.updatedAt ? record.updatedAt : timestamp,
    ));
  }
  for (const storeName of Object.keys(deletes)) {
    if (!SCHEMA[storeName]) throw new StoreError(`Unbekannter Objektspeicher „${storeName}“.`);
  }

  const marks = new Map(tombstones.map((mark) => [mark.id, mark]));
  for (const [storeName, ids] of Object.entries(deletes)) {
    for (const id of ids) if (!marks.has(id)) marks.set(id, { id, store: storeName, deletedAt: timestamp });
  }

  const touched = new Set([...Object.keys(prepared), ...Object.keys(deletes)]);
  if (marks.size > 0 || clearTombstones.length > 0) touched.add(DELETIONS);
  if (touched.size === 0) return {};

  return run([...touched], 'readwrite', (transaction) => {
    for (const [storeName, records] of Object.entries(prepared)) {
      for (const record of records) transaction.objectStore(storeName).put(record);
    }
    for (const [storeName, ids] of Object.entries(deletes)) {
      for (const id of ids) transaction.objectStore(storeName).delete(id);
    }
    for (const mark of marks.values()) {
      transaction.objectStore(DELETIONS).put({ ...mark, updatedAt: mark.deletedAt });
    }
    for (const id of clearTombstones) transaction.objectStore(DELETIONS).delete(id);
    return () => prepared;
  });
}

// Übernimmt aus einem fremden Datensatz nur bekannte Felder mit passendem Typ. Liefert null,
// wenn Pflichtfelder fehlen. Für den Import: Was in einer Datei steht, ist nicht vertrauenswürdig.
export function sanitizeRecord(storeName, record) {
  const schema = SCHEMA[storeName];
  if (!schema || typeof record !== 'object' || record === null) return null;
  if (typeof record.id !== 'string' || record.id === '') return null;
  const clean = { id: record.id };
  for (const [field, isValid] of Object.entries(schema.required)) {
    if (!isValid(record[field])) return null;
    clean[field] = record[field];
  }
  for (const [field, cleanValue] of Object.entries(schema.fields)) clean[field] = cleanValue(record[field]);
  clean.updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : '';
  return schema.finish ? schema.finish(clean) : clean;
}

export async function putRecord(storeName, record) {
  const written = await commit({ puts: { [storeName]: [record] } });
  return written[storeName][0];
}

export function deleteRecord(storeName, id) {
  return commit({ deletes: { [storeName]: [id] } });
}

export function getRecord(storeName, id) {
  return run([storeName], 'readonly', (transaction) => {
    const request = transaction.objectStore(storeName).get(id);
    return () => request.result ?? null;
  });
}

export function getAll(storeName) {
  return run([storeName], 'readonly', (transaction) => {
    const request = transaction.objectStore(storeName).getAll();
    return () => request.result;
  });
}

// Öffnet die Datenbank. Liefert { created } – true beim allerersten Start auf diesem Gerät.
export async function initStore() {
  if (database) return { created: false };
  const { opened, created } = await openDatabase();
  database = opened;
  database.onversionchange = () => { database.close(); database = null; };
  database.onclose = () => { database = null; };

  // iOS räumt Website-Daten sonst nach längerer Nichtnutzung ab. Best effort.
  navigator.storage?.persist?.().catch(() => {});
  return { created };
}
