// Fotos des laufenden Erfassens: je Foto { thumb, full } oder null für ein unlesbares Bild. Dessen Platz bleibt
// frei, damit die Nummern zum Chat passen.
//
// iOS kann die App beenden, während Armin im Chat ist. Deshalb liegen die Fotos bis zum Ende des Prüfens in einer
// eigenen kleinen Datenbank. Sie gehört nicht zum Bestand und nicht in die Sicherung.

import { readPhoto } from './crop.js';

const DATABASE_NAME = 'weinkeller-erfassung';
const STORE = 'fotos';
const KEY = 'aktuell';
export const MAX_BATCH = 20;

let batch = [];
let isTouched = false;

export const getBatch = () => batch;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function access(mode, work) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

// Ohne Zwischenlager gelten die Fotos eben nur, solange die App offen ist.
const ignoreFailure = (error) => console.warn('Fotos des Erfassens nicht zwischengespeichert:', error);

let lastWrite = Promise.resolve();

export function setBatch(photos) {
  batch = photos;
  isTouched = true;
  // Nacheinander, sonst könnte ein früheres großes Schreiben ein späteres Löschen überholen.
  lastWrite = lastWrite
    .then(() => access('readwrite', (store) => (photos.length ? store.put(photos, KEY) : store.delete(KEY))))
    .catch(ignoreFailure);
  return lastWrite;
}

export async function restoreBatch() {
  try {
    localStorage.removeItem(DATABASE_NAME); // Zwischenlager bis Fassung 6
    const stored = await access('readonly', (store) => store.get(KEY));
    if (!isTouched && Array.isArray(stored)) batch = stored;
  } catch (error) {
    ignoreFailure(error);
  }
}

// Nacheinander statt gleichzeitig: Viele große Bilder auf einmal sprengen am iPhone den Speicher.
export async function readPhotos(files) {
  const photos = [];
  for (const file of files) photos.push(await readPhoto(file).catch(() => null));
  return photos;
}
