// Das Menü (⋮). Sicherung, Einlesen und Kurzanleitung folgen in Schritt 6 und 7.

import { html } from './html.js';
import { showPanel } from './overlay.js';
import { pasteResult } from './capture.js';
import { openLocationManager } from './locations.js';

const ACTIONS = { paste: () => pasteResult(), locations: openLocationManager };

export function openMenu() {
  const { panel, close } = showPanel({
    title: 'Menü',
    body: html`<div class="menubody">
      <button type="button" class="menuitem" data-menu-action="paste">Ergebnis einfügen<small>Antwort von Claude aus der Zwischenablage</small></button>
      <button type="button" class="menuitem" data-menu-action="locations">Standorte verwalten<small>Anlegen, umbenennen, löschen</small></button>
    </div>`,
  });
  panel.addEventListener('click', (event) => {
    const action = event.target.closest('[data-menu-action]')?.dataset.menuAction;
    if (!action) return;
    close();
    ACTIONS[action]();
  });
}
