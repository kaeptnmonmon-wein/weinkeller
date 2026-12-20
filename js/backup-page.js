// Die HTML-Sicherung: eine vollständige, eigenständige Seite mit eingebetteten Daten und einer
// schlanken Nur-Lese-Suche. Sie läuft in jedem Browser, auch ohne diese App und in zehn Jahren.
// Die eingebetteten Daten lassen sich in der App wieder einlesen.

import { WINDOW_FIELDS } from './research.js';
import {
  drinkStatus, effectiveWindow, estimatePrice, formatQuantity, formatTimestamp, formatWindow, hasWindow, normalizeText,
  QUALITY_LABELS, STATUS, TYPE_LABELS,
} from './model.js';

export const EMBEDDED_ID = 'weinkeller-daten';

// String.raw: Rückstriche stehen unverändert in der Seite. Kein Backtick und kein Dollar-Klammer-Paar
// hineinschreiben.
const STYLE = String.raw`
:root{color-scheme:light dark;--ground:#F6F2F1;--surface:#fff;--ink:#1F1A1B;--muted:#665C5E;--line:#DED6D5;--accent:#6E2439}
@media(prefers-color-scheme:dark){:root{--ground:#151011;--surface:#201A1B;--ink:#EFE8E8;--muted:#A99C9E;--line:#3A3032;--accent:#E29BAE}}
*{box-sizing:border-box}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow-wrap:anywhere}
main{max-width:820px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 2px}
.stand{color:var(--muted);font-size:14px;margin:0 0 12px}
input{width:100%;min-height:44px;padding:10px 12px;font-size:16px;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:inherit}
h2{font-size:13px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin:22px 2px 6px;padding-bottom:6px;border-bottom:1px solid var(--line)}
.wine{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:6px;display:flex;gap:12px}
.wine img{width:54px;height:72px;object-fit:cover;border-radius:6px;flex:none}
.main{flex:1;min-width:0}
.name{font-weight:600}
.meta{font-size:13px;color:var(--muted)}
.qty{white-space:nowrap;font-weight:600}
summary{cursor:pointer;font-size:13px;color:var(--accent);padding:8px 0}
a{color:var(--accent)}
.note{font-size:13px;color:var(--muted);margin-top:24px}
`;

const SCRIPT = String.raw`
(function () {
  const data = JSON.parse(document.getElementById('weinkeller-daten').textContent);
  const year = new Date().getFullYear();
  const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
  const byId = (list) => new Map(list.map((entry) => [entry.id, entry]));
  const locations = byId(data.locations), wines = byId(data.wines);
  const photos = new Map(data.photos.map((photo) => [photo.wineId, photo.image]));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const join = (parts) => parts.filter(Boolean).map(esc).join(' · ');
  const meta = (text) => (text ? '<div class="meta">' + text + '</div>' : '');
  const title = (wine) => [wine.name, wine.vintage].filter(Boolean).join(' ');
  const day = (iso) => iso.split('-').reverse().join('.');

  const entries = data.wines.map((wine) => {
    const place = locations.get(wine.locationId);
    const where = wine.quantity > 0 ? (place ? place.name : 'Ohne Standort') : 'Ausgetrunken';
    const text = [wine.producer, title(wine), wine.country, wine.region, wine.appellation, wine.grapes, where, wine.placeNote, wine.note].join(' ');
    return { wine, where, rank: wine.quantity > 0 ? (place ? place.order : 1e9) : 2e9,
      hay: normalizeText(text) + ' ' + normalizeText(text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) };
  }).sort((a, b) => a.rank - b.rank || collator.compare(a.where, b.where)
    || collator.compare(a.wine.producer, b.wine.producer) || collator.compare(a.wine.name, b.wine.name) || a.wine.vintage - b.wine.vintage);

  function details(research) {
    if (!research) return '';
    const prices = [...new Set([research.priceLow, research.priceHigh].filter((p) => p != null))].map(formatQuantity);
    const lines = [
      prices.length ? 'Preis: ' + prices.join('–') + ' €' + (research.priceNote ? ' (' + research.priceNote + ')' : '') : '',
      research.criticScores.map((s) => (s.source || 'ohne Quelle') + ' ' + formatQuantity(s.score) + (s.year ? ' (' + s.year + ')' : '')).join(', '),
      research.confidence ? 'Sicherheit der Angaben: ' + research.confidence : '',
      research.summary,
    ].filter(Boolean).map((line) => meta(esc(line))).join('');
    const links = research.sources.filter((s) => /^https?:\/\//i.test(s))
      .map((s) => meta('<a href="' + esc(s) + '" rel="noopener noreferrer" target="_blank">' + esc(s) + '</a>')).join('');
    return '<details><summary>Recherche' + (research.fetchedAt ? ' vom ' + day(research.fetchedAt) : '') + '</summary>' + lines + links + '</details>';
  }

  function row(wine) {
    const span = effectiveWindow(wine), price = wine.purchasePrice != null ? wine.purchasePrice : estimatePrice(wine.research);
    const image = photos.get(wine.id);
    return '<div class="wine">' + (image ? '<img alt="" src="' + esc(image) + '">' : '') + '<div class="main"><div class="name">' + esc(title(wine)) + '</div>'
      + meta(esc(wine.producer))
      + meta(join([STATUS[drinkStatus(span, year)].label, span ? formatWindow(span) : '', QUALITY_LABELS[wine.quality]]))
      + meta(join([TYPE_LABELS[wine.type], wine.grapes, wine.appellation, wine.region, wine.country]))
      + meta(join([wine.placeNote, formatQuantity(wine.bottleSize) + ' l',
        price == null ? '' : (wine.purchasePrice == null ? 'geschätzt ' : '') + formatQuantity(price) + ' € je Flasche']))
      + meta(esc(wine.note)) + details(wine.research) + '</div><div class="qty">' + wine.quantity + ' Fl.</div></div>';
  }

  function render(query) {
    const tokens = normalizeText(query).split(' ').filter(Boolean);
    const hits = entries.filter((e) => tokens.every((t) => e.hay.includes(t)));
    const shown = new Set(hits.map((e) => e.wine.id));
    let out = '', last = null;
    for (const e of hits) {
      if (e.where !== last) { out += '<h2>' + esc(e.where) + '</h2>'; last = e.where; }
      out += row(e.wine);
    }
    const drinks = data.drinks.filter((d) => tokens.length === 0 || shown.has(d.wineId)).sort((a, b) => b.date.localeCompare(a.date));
    if (drinks.length) {
      out += '<h2>Getrunken</h2>' + drinks.map((d) => {
        const wine = wines.get(d.wineId);
        return '<div class="wine"><div class="main"><div class="name">' + esc(wine ? title(wine) : 'Unbekannter Wein') + '</div>'
          + meta(join([day(d.date), wine && wine.producer, d.rating ? d.rating + ' von 5 Sternen' : ''])) + meta(esc(d.note)) + '</div></div>';
      }).join('');
    }
    document.getElementById('list').innerHTML = out || '<p class="meta">Nichts gefunden.</p>';
    const bottles = hits.reduce((sum, e) => sum + e.wine.quantity, 0);
    document.getElementById('count').textContent = hits.length + ' von ' + entries.length + ' Weinen, ' + bottles + ' Flaschen';
  }

  const box = document.getElementById('q');
  box.addEventListener('input', () => render(box.value));
  render('');
})();
`;

// Die Regeln für Trinkstatus, Preis und Suche kommen wörtlich aus der App, statt hier ein zweites Mal zu stehen.
const SHARED = [
  ...Object.entries({ WINDOW_FIELDS, STATUS, QUALITY_LABELS, TYPE_LABELS }).map(([name, value]) => `const ${name} = ${JSON.stringify(value)};`),
  ...[normalizeText, hasWindow, effectiveWindow, drinkStatus, formatWindow, estimatePrice, formatQuantity].map(String),
].join('\n');

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (character) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function buildBackupPage(payload) {
  // „<“ maskieren, damit ein Weinname wie „</script>“ die Seite nicht zerreißt.
  const data = JSON.stringify(payload).replace(/</g, '\\u003c');
  const clock = new Date(payload.exportedAt).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const day = escapeHtml(`${formatTimestamp(payload.exportedAt)}, ${clock} Uhr`);
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Weinkeller – Sicherung vom ${day}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Weinkeller</h1>
<p class="stand">Sicherung vom ${day} · <span id="count"></span></p>
<input id="q" type="search" placeholder="Erzeuger, Name, Jahrgang …" autocomplete="off" aria-label="Suche">
<div id="list"></div>
<p class="note">Nur-Lese-Ansicht. Bearbeiten geht in der Weinkeller-App; diese Datei lässt sich dort über „Sicherung einlesen“ wieder einlesen. Trinkfenster und Preise sind Schätzungen.</p>
</main>
<script type="application/json" id="${EMBEDDED_ID}">${data}</script>
<script>${SHARED}
${SCRIPT}</script>
</body>
</html>
`;
}
