/* =====================================================================
   Quire · Einstieg und Wegweiser

   Die Anmeldung entscheidet, was zu sehen ist. Sobald Supabase meldet,
   dass eine Sitzung besteht oder endet, zeichnet die App neu — es gibt
   keinen zweiten Ort, an dem der Zustand gepflegt wird.
   ===================================================================== */

import { sb, konto } from './api.js';
import { h } from './text.js';
import { $, melden } from './ui.js';

const BEREICHE = {
  unterlagen: () => import('./dokumente.js').then((m) => m.zeigeUnterlagen()),
  saetze:     () => import('./saetze.js').then((m) => m.zeigeSaetze()),
  konto:      () => import('./konto.js').then((m) => m.zeigeKonto()),
};

let angemeldet = null;   // null = noch nicht entschieden

export function gehe(bereich) {
  if (!BEREICHE[bereich]) bereich = 'unterlagen';
  location.hash = bereich;
  BEREICHE[bereich]();
}

/* Die Tab-Leiste wird bei jedem Seitenwechsel neu gebaut; ein Zuhörer am
   Dokument überlebt das, einer am Knopf nicht. */
document.addEventListener('click', (e) => {
  const knopf = e.target.closest('[data-gehe]');
  if (knopf) { e.preventDefault(); gehe(knopf.dataset.gehe); }
});

window.addEventListener('hashchange', () => {
  if (angemeldet) gehe(location.hash.slice(1) || 'unterlagen');
});

/* ---------------------------------------------------------------------
   Zustandswächter
   --------------------------------------------------------------------- */

async function zeichne(ereignis) {
  const tor = await import('./konto.js');

  // Ein Wiederherstellungslink hat Vorrang vor allem anderen.
  if (ereignis === 'PASSWORD_RECOVERY') {
    document.querySelector('.tableiste')?.remove();
    return tor.zeigeNeuesPasswort();
  }

  const nutzer = await konto.jetzt();

  if (!nutzer) {
    angemeldet = false;
    document.querySelector('.tableiste')?.remove();
    return tor.zeigeTor('anmelden');
  }

  angemeldet = true;
  document.body.classList.remove('body--tor');
  gehe(location.hash.slice(1) || 'unterlagen');
}

/* ---------------------------------------------------------------------
   Los
   --------------------------------------------------------------------- */

/* Auch hier `h`, obwohl der einzige Aufrufer heute ein Literal übergibt:
   die Ausnahme wäre genau die Stelle, an der später jemand einen
   Fehlertext einsetzt. */
function fehlerseite(text) {
  $('#bühne').innerHTML = h`
    <div class="tor blatt">
      <h1 class="tor-titel">Quire</h1>
      <p class="hinweis hinweis--fehler abstand-oben">${text}</p>
    </div>`;
}

async function starten() {
  if (!window.supabase) {
    return fehlerseite('Quire konnte nicht vollständig laden. Lade die Seite neu.');
  }

  sb.auth.onAuthStateChange((ereignis) => { zeichne(ereignis); });

  await zeichne();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

/* vendor/supabase.js lädt mit `defer`, dieses Modul ebenfalls verzögert —
   die Reihenfolge ist damit gesichert, aber wir prüfen sie trotzdem. */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', starten, { once: true });
} else {
  starten();
}

window.addEventListener('unhandledrejection', (e) => {
  console.error('unbehandelt', e.reason);
  melden('Etwas ist schiefgelaufen. Versuch es noch einmal.');
});
