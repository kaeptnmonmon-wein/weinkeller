// Austausch: Sicherung als JSON, CSV und HTML sowie der zusammenführende Import.

import * as store from './store.js';
import { buildBackupPage, EMBEDDED_ID } from './backup-page.js';
import { buildCellar, formatQuantity, QUALITY_LABELS, STATUS, todayIso, TYPE_LABELS } from './model.js';

const FORMAT = 'weinkeller';
const FORMAT_VERSION = 1;
// Ein Vorschaubild hat meist 20 bis 60 KB; das reicht auch für Hunderte ausgetrunkene Weine.
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
const NOT_A_BACKUP = 'Die Datei ist keine Weinkeller-Sicherung.';

// Nach Namen statt nach Position zugeordnet, damit ein weiterer Speicher nichts verschiebt.
export async function collectData() {
  const names = [...store.STORE_NAMES, store.DELETIONS];
  const values = await Promise.all(names.map(store.getAll));
  return Object.fromEntries(names.map((name, index) => [name, values[index]]));
}

/* ---------- CSV ---------- */

// Semikolon-getrennt, mit BOM, damit Numbers und Excel die Umlaute richtig lesen.
export function buildCsv(data) {
  const rows = buildCellar(data).wines.map((wine) => ({
    Erzeuger: wine.producer,
    Name: wine.name,
    Jahrgang: wine.vintage,
    Weinart: TYPE_LABELS[wine.type],
    Alkoholfrei: wine.isAlcoholFree ? 'ja' : '',
    Land: wine.country,
    Region: wine.region,
    Appellation: wine.appellation,
    Rebsorte: wine.grapes,
    Flaschen: wine.quantity,
    'Größe (l)': formatQuantity(wine.bottleSize),
    Standort: wine.location?.name,
    Platz: wine.placeNote,
    Qualität: QUALITY_LABELS[wine.quality],
    Trinkstatus: STATUS[wine.status].label,
    'Trinkbar ab': wine.drinkWindow?.drinkFrom,
    'Höhepunkt von': wine.drinkWindow?.peakFrom,
    'Höhepunkt bis': wine.drinkWindow?.peakTo,
    'Spätestens bis': wine.drinkWindow?.drinkUntil,
    'Trinkfenster aus': wine.drinkWindow?.origin,
    'Preis je Flasche': wine.price === null ? '' : formatQuantity(wine.price),
    'Preis aus': wine.price === null ? '' : wine.purchasePrice === null ? 'Schätzung' : 'eigene Angabe',
    Notiz: wine.note,
  }));
  const columns = ['Erzeuger', 'Name', 'Jahrgang', 'Weinart', 'Alkoholfrei', 'Land', 'Region', 'Appellation', 'Rebsorte', 'Flaschen',
    'Größe (l)', 'Standort', 'Platz', 'Qualität', 'Trinkstatus', 'Trinkbar ab', 'Höhepunkt von', 'Höhepunkt bis',
    'Spätestens bis', 'Trinkfenster aus', 'Preis je Flasche', 'Preis aus', 'Notiz'];
  const cell = (value) => {
    let text = String(value ?? '');
    // Tabellenprogramme führen Zellen, die mit = + - @ beginnen, als Formel aus.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `\uFEFF${[columns.map(cell).join(';'), ...rows.map((row) => columns.map((column) => cell(row[column])).join(';'))].join('\r\n')}`;
}

/* ---------- Ausgabe ---------- */

// Datum und Uhrzeit im Namen: Nach Name sortiert ist auch nach Zeit sortiert.
function fileStamp(now) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${todayIso(now)}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

// Ohne Fotos fehlt nur der Bestand an Bildern. Ihre Löschvermerke bleiben dabei, sonst behielte das andere
// Gerät die Fotos gelöschter Weine für immer.
export function buildExports(data, { withPhotos = true, now = new Date() } = {}) {
  const day = fileStamp(now);
  const suffix = withPhotos ? '' : '-ohne-Fotos';
  const content = withPhotos ? data : { ...data, photos: [] };
  const payload = { format: FORMAT, version: FORMAT_VERSION, exportedAt: now.toISOString(), withPhotos, ...content };
  return {
    json: { name: `Weinkeller-${day}${suffix}.json`, mime: 'application/json', text: JSON.stringify(payload, null, 1) },
    html: { name: `Weinkeller-Sicherung-${day}${suffix}.html`, mime: 'text/html', text: buildBackupPage(payload) },
    csv: { name: `Weinkeller-${day}.csv`, mime: 'text/csv', text: buildCsv(data) },
  };
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 2000);
}

// Muss direkt im Tipp-Ereignis aufgerufen werden, ohne vorheriges await: iOS öffnet das
// Teilen-Menü nur dann. Deshalb liegen die Dateien schon fertig vor, wenn das Menü aufgeht.
// Liefert 'shared', 'downloaded' oder 'cancelled'.
export async function deliverFile({ name, mime, text }) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const shareData = { files: [new File([blob], name, { type: blob.type })], title: name };
  // Am Telefon ist das Teilen-Menü („In Dateien sichern“) der natürliche Weg, am Mac der Download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.(shareData)) {
    try {
      await navigator.share(shareData);
      return 'shared';
    } catch (error) {
      if (error?.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, name);
  return 'downloaded';
}

/* ---------- Import ---------- */

function extractEmbedded(page) {
  const marker = page.indexOf(`id="${EMBEDDED_ID}"`);
  if (marker < 0) throw new Error(NOT_A_BACKUP);
  const start = page.indexOf('>', marker) + 1;
  const end = page.indexOf('</script>', start);
  if (start === 0 || end < 0) throw new Error(NOT_A_BACKUP);
  return page.slice(start, end);
}

// Nimmt die JSON-Sicherung oder die HTML-Sicherung (daraus werden die eingebetteten Daten gelesen).
export function parseBackup(text) {
  const source = text.trimStart().startsWith('<') ? extractEmbedded(text) : text;
  let payload;
  try {
    payload = JSON.parse(source);
  } catch {
    throw new Error(NOT_A_BACKUP);
  }
  if (payload?.format === 'bordinventar') {
    throw new Error('Das ist eine Sicherung des Bordinventars. Sie gehört in die andere App.');
  }
  if (payload?.format !== FORMAT) throw new Error(NOT_A_BACKUP);
  if (!(payload.version <= FORMAT_VERSION)) {
    throw new Error('Die Sicherung stammt aus einer neueren Fassung der App. Bitte zuerst die App aktualisieren.');
  }
  return payload;
}

const asArray = (value) => (Array.isArray(value) ? value : []);
// Zeitstempel werden als Text verglichen; etwas anderes als toISOString() würde jeden Vergleich gewinnen.
const cleanStamp = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ? value : '');

// Zusammenführen statt ersetzen. Je Datensatz entscheidet das jüngste Ereignis – Änderung oder
// Löschung, lokal oder aus der Sicherung –, bei Gleichstand bleibt der lokale Stand. Schreibt nichts.
export function planMerge(local, payload) {
  const stats = Object.fromEntries(store.STORE_NAMES.map((name) => [name, { added: 0, changed: 0, removed: 0 }]));
  const plan = { puts: {}, deletes: {}, tombstones: [], clearTombstones: [], stats, skipped: 0 };
  const fallbackStamp = cleanStamp(payload.exportedAt);

  const events = new Map();
  const add = (id, event) => {
    if (!events.has(id)) events.set(id, []);
    events.get(id).push(event);
  };

  for (const name of store.STORE_NAMES) {
    for (const record of local[name]) add(record.id, { side: 'local', kind: 'record', store: name, at: record.updatedAt ?? '', record });
  }
  for (const mark of local.deletions) add(mark.id, { side: 'local', kind: 'deleted', store: mark.store, at: mark.deletedAt ?? '', mark });

  for (const name of store.STORE_NAMES) {
    for (const raw of asArray(payload[name])) {
      const record = store.sanitizeRecord(name, raw);
      if (!record) {
        plan.skipped++;
        continue;
      }
      record.updatedAt = cleanStamp(record.updatedAt) || fallbackStamp;
      add(record.id, { side: 'incoming', kind: 'record', store: name, at: record.updatedAt, record });
    }
  }
  for (const raw of asArray(payload.deletions)) {
    const deletedAt = cleanStamp(raw?.deletedAt);
    if (typeof raw?.id !== 'string' || !store.STORE_NAMES.includes(raw.store) || deletedAt === '') {
      plan.skipped++;
      continue;
    }
    add(raw.id, { side: 'incoming', kind: 'deleted', store: raw.store, at: deletedAt, mark: { id: raw.id, store: raw.store, deletedAt } });
  }

  for (const [id, list] of events) {
    const winner = list.reduce((best, event) => (
      event.at > best.at || (event.at === best.at && event.side === 'local' && best.side !== 'local') ? event : best));
    if (winner.side === 'local') continue;
    const localRecord = list.find((event) => event.side === 'local' && event.kind === 'record');

    if (winner.kind === 'record') {
      (plan.puts[winner.store] ??= []).push(winner.record);
      stats[winner.store][localRecord ? 'changed' : 'added']++;
      if (list.some((event) => event.side === 'local' && event.kind === 'deleted')) plan.clearTombstones.push(id);
    } else {
      plan.tombstones.push(winner.mark);
      if (localRecord) {
        (plan.deletes[localRecord.store] ??= []).push(id);
        stats[localRecord.store].removed++;
      }
    }
  }
  dropOrphanPhotos(local, plan);
  return plan;
}

// Löscht ein Gerät einen Wein, während das andere ihm ein Foto gibt, bliebe das Foto unsichtbar und für immer liegen.
function dropOrphanPhotos(local, plan) {
  const removedWines = new Set(plan.deletes.wines);
  const wineIds = new Set([...local.wines, ...(plan.puts.wines ?? [])].map((wine) => wine.id).filter((id) => !removedWines.has(id)));
  const isOrphan = (photo) => !wineIds.has(photo.wineId);

  const incoming = plan.puts.photos ?? [];
  const incomingIds = new Set(incoming.map((photo) => photo.id));
  const handled = new Set([...incomingIds, ...(plan.deletes.photos ?? [])]);
  const localIds = new Set(local.photos.map((photo) => photo.id));
  const orphans = [
    ...local.photos.filter((photo) => !handled.has(photo.id) && isOrphan(photo)),
    ...incoming.filter((photo) => isOrphan(photo) && localIds.has(photo.id)),
  ].map((photo) => photo.id);

  if (incoming.some(isOrphan)) {
    const kept = incoming.filter((photo) => !isOrphan(photo));
    const dropped = incoming.filter(isOrphan);
    plan.puts.photos = kept;
    for (const photo of dropped) plan.stats.photos[localIds.has(photo.id) ? 'changed' : 'added']--;
    const droppedIds = new Set(dropped.map((photo) => photo.id));
    plan.clearTombstones = plan.clearTombstones.filter((id) => !droppedIds.has(id));
  }
  if (orphans.length > 0) {
    plan.deletes.photos = [...(plan.deletes.photos ?? []), ...orphans];
    plan.stats.photos.removed += orphans.length;
  }
}

// Liest eine Sicherungsdatei ein und führt sie mit dem lokalen Bestand zusammen.
export async function importBackup(file) {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Die Datei ist zu groß für eine Sicherung.');
  const payload = parseBackup(await file.text());
  const { puts, deletes, tombstones, clearTombstones, stats, skipped } = planMerge(await collectData(), payload);
  await store.commit({ puts, deletes, tombstones, clearTombstones, keepTimestamps: true });
  return { stats, skipped, exportedAt: cleanStamp(payload.exportedAt) || null };
}
