// Standorte: eine einfache Liste, verwaltet über das Menü.

import { html } from './html.js';
import { confirmAction, showForm, showPanel } from './overlay.js';
import { commitChanges, field, getData, textOf } from './changes.js';
import { formatWines, normalizeText } from './model.js';

const ORDER_STEP = 10;

export const findLocationByName = (name) => getData().locations
  .find((location) => normalizeText(location.name) === normalizeText(name)) ?? null;

export const nextLocationOrder = () => Math.max(0, ...getData().locations.map((location) => location.order)) + ORDER_STEP;

const winesAt = (locationId) => getData().wines.filter((wine) => wine.locationId === locationId);

export function openLocationManager() {
  const locations = [...getData().locations].sort((a, b) => a.order - b.order);
  const { panel, close } = showPanel({
    title: 'Standorte',
    body: html`<div class="menubody">
      ${locations.map((location) => html`<button type="button" class="menuitem" data-location="${location.id}">${location.name}<small>${formatWines(winesAt(location.id).length)}</small></button>`)}
      <button type="button" class="menuitem" data-location="">+ Neuer Standort<small>z. B. Weinschrank oder Keller, Regal 2</small></button>
    </div>`,
  });
  panel.addEventListener('click', (event) => {
    const button = event.target.closest('[data-location]');
    if (!button) return;
    close();
    openLocationDialog(button.dataset.location || null);
  });
}

function openLocationDialog(locationId) {
  const location = locationId ? getData().locations.find((candidate) => candidate.id === locationId) : null;
  if (locationId && !location) return;

  const { form } = showForm({
    title: location ? 'Standort bearbeiten' : 'Neuer Standort',
    body: field('l-name', 'Bezeichnung', html`<input id="l-name" name="place" required autocomplete="off" placeholder="z. B. Weinschrank" value="${location?.name ?? ''}">`),
    onSubmit: async () => {
      const name = textOf(form, 'place');
      if (!name) throw new Error('Bitte eine Bezeichnung eingeben.');
      const existing = findLocationByName(name);
      if (existing && existing.id !== location?.id) throw new Error(`Den Standort „${existing.name}“ gibt es schon.`);
      await commitChanges({
        puts: { locations: [{ ...location, name, order: location?.order ?? nextLocationOrder() }] },
      }, location ? 'Standort übernommen.' : `„${name}“ angelegt.`);
      openLocationManager(); // meist legt man mehrere hintereinander an
    },
    onDelete: location && (async () => {
      const wines = winesAt(location.id);
      const confirmed = await confirmAction({
        title: 'Standort löschen?',
        message: wines.length === 0
          ? `„${location.name}“ wird gelöscht.`
          : `„${location.name}“ wird gelöscht. ${formatWines(wines.length)} ${wines.length === 1 ? 'bleibt' : 'bleiben'} im Bestand und ${wines.length === 1 ? 'steht' : 'stehen'} dann ohne Standort da.`,
        confirmLabel: 'Löschen',
      });
      if (!confirmed) return false;
      await commitChanges({
        puts: { wines: wines.map((wine) => ({ ...wine, locationId: null })) },
        deletes: { locations: [location.id] },
      }, `„${location.name}“ gelöscht.`);
      return true;
    }),
  });
  if (!location) form.elements.place.focus();
}
