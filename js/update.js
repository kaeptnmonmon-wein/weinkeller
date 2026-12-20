// Fassung der App und der Hinweis auf eine neue. APP_VERSION muss zur Nummer in sw.js passen;
// bereitstellen.sh prüft das.

import { html } from './html.js';

export const APP_VERSION = 10;

// Der Service Worker lädt eine neue Fassung im Hintergrund, während noch die alte läuft. Ohne Hinweis sähe man
// sie erst nach einem Neustart, den niemand von sich aus macht.
//   container: navigator.serviceWorker
//   flush:     schreibt offene Änderungen, bevor neu geladen wird
export function watchForUpdate(container, flush, reload = () => location.reload()) {
  // Beim allerersten Besuch übernimmt der Service Worker ebenfalls; das ist keine neue Fassung.
  if (!container?.controller) return;
  container.addEventListener('controllerchange', () => {
    if (document.querySelector('.updatebar')) return;
    const bar = document.createElement('div');
    bar.className = 'updatebar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = String(html`<span>Eine neue Fassung der App ist bereit.</span><button type="button" class="btn">Neu starten</button>`);
    // Nie von selbst: Es könnte gerade ein Formular offen sein.
    bar.querySelector('button').addEventListener('click', async () => {
      await flush();
      reload();
    });
    document.querySelector('main').prepend(bar);
  });
}
