// Vorauswahl für Land und Rebsorte. Beides bleibt frei ergänzbar: Die Listen sparen nur Tipparbeit.

import { html } from './html.js';
import { normalizeText } from './model.js';
import { field, getData, options, textOf } from './changes.js';

const OTHER_COUNTRY = 'anderes';
export const COUNTRIES = ['Spanien', 'Italien', 'Frankreich', 'Deutschland', 'Österreich'];

const FAVOURITE_GRAPES = ['Riesling', 'Chardonnay', 'Grauburgunder'];
// Je Land zuerst die weißen, dann die roten Sorten, jeweils die wichtigsten vorn.
const GRAPES = {
  Spanien: ['Albariño', 'Verdejo', 'Macabeo (Viura)', 'Godello', 'Xarel·lo', 'Parellada', 'Palomino', 'Pedro Ximénez',
    'Tempranillo', 'Garnacha', 'Monastrell', 'Mencía', 'Cariñena', 'Graciano', 'Bobal'],
  Italien: ['Pinot Grigio', 'Glera', 'Garganega', 'Trebbiano', 'Vermentino', 'Verdicchio', 'Cortese', 'Arneis', 'Fiano',
    'Sangiovese', 'Nebbiolo', 'Barbera', 'Montepulciano', 'Primitivo', 'Nero d’Avola', 'Corvina', 'Aglianico', 'Dolcetto', 'Negroamaro'],
  Frankreich: ['Chardonnay', 'Sauvignon Blanc', 'Chenin Blanc', 'Sémillon', 'Viognier', 'Pinot Gris', 'Gewürztraminer', 'Melon de Bourgogne',
    'Cabernet Sauvignon', 'Merlot', 'Pinot Noir', 'Syrah', 'Grenache', 'Cabernet Franc', 'Gamay', 'Mourvèdre', 'Malbec'],
  Deutschland: ['Riesling', 'Grauburgunder', 'Weißburgunder', 'Müller-Thurgau', 'Silvaner', 'Chardonnay', 'Scheurebe', 'Gutedel', 'Kerner',
    'Spätburgunder', 'Dornfelder', 'Lemberger', 'Trollinger', 'Portugieser'],
  Österreich: ['Grüner Veltliner', 'Riesling', 'Welschriesling', 'Weißburgunder', 'Gelber Muskateller', 'Sauvignon Blanc', 'Rotgipfler', 'Zierfandler',
    'Zweigelt', 'Blaufränkisch', 'St. Laurent', 'Blauburgunder'],
};

/* ---------- Land ---------- */

// Die fünf Kernländer zuerst, danach, was im Bestand sonst schon vorkommt.
function countryList(current) {
  const used = [current, ...getData().wines.map((wine) => wine.country)].filter((country) => country && !COUNTRIES.includes(country));
  return [...COUNTRIES, ...[...new Set(used)].sort(new Intl.Collator('de').compare)];
}

export const countryField = (country = '') => html`
  ${field('w-country', 'Land', html`<select id="w-country" name="country">
    ${options([['', '–'], ...countryList(country).map((name) => [name, name]), [OTHER_COUNTRY, 'Anderes Land …']], country)}</select>`)}
  <div data-other-country hidden>${field('w-othercountry', 'Anderes Land', html`<input id="w-othercountry" name="otherCountry" autocomplete="off" placeholder="z. B. Portugal">`)}</div>`;

export const readCountry = (form) => (form.elements.country.value === OTHER_COUNTRY
  ? textOf(form, 'otherCountry')
  : form.elements.country.value);

/* ---------- Rebsorte ---------- */

// Die Sorten des gewählten Landes stehen direkt unter den häufigen, die übrigen Länder danach.
function grapeOptions(country) {
  const countries = Object.keys(GRAPES).sort((a, b) => (b === country) - (a === country));
  const group = (label, grapes) => html`<optgroup label="${label}">${options(grapes.map((grape) => [grape, grape]))}</optgroup>`;
  return html`<option value="">Aus Liste wählen …</option>
    ${group('Häufig', FAVOURITE_GRAPES)}
    ${countries.map((name) => group(name, GRAPES[name]))}`;
}

// Feld und Auswahl getrennt, weil eine Cuvée mehrere Sorten hat: Jede Wahl wird angehängt.
export const grapeField = (grapes = '', country = '') => html`
  ${field('w-grapelist', 'Rebsorte', html`<select id="w-grapelist" data-grape-list>${grapeOptions(country)}</select>`)}
  ${field('w-grapes', 'Gewählt (mehrere möglich)', html`<input id="w-grapes" name="grapes" autocomplete="off" placeholder="oder selbst eintippen" value="${grapes}">`)}`;

export function wireChoices(form) {
  const country = form.elements.country;
  const otherBox = form.querySelector('[data-other-country]');
  const grapeList = form.querySelector('[data-grape-list]');
  const grapes = form.elements.grapes;

  country.addEventListener('change', () => {
    otherBox.hidden = country.value !== OTHER_COUNTRY;
    if (!otherBox.hidden) form.elements.otherCountry.focus();
    grapeList.innerHTML = String(grapeOptions(country.value));
  });

  grapeList.addEventListener('change', () => {
    const chosen = grapes.value.split(',').map((grape) => grape.trim()).filter(Boolean);
    const isNew = !chosen.some((grape) => normalizeText(grape) === normalizeText(grapeList.value));
    if (grapeList.value && isNew) grapes.value = [...chosen, grapeList.value].join(', ');
    grapeList.value = '';
  });
}
