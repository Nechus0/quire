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
  ueben:      () => import('./ueben.js').then((m) => m.zeigeUeben()),
  pruefungen: () => import('./pruefungen.js').then((m) => m.zeigePruefungen()),
  konto:      () => import('./konto.js').then((m) => m.zeigeKonto()),
};

let angemeldet = null;   // null = noch nicht entschieden

export function gehe(bereich) {
  if (!BEREICHE[bereich]) bereich = 'ueben';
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
  if (angemeldet) gehe(location.hash.slice(1) || 'ueben');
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
  gehe(location.hash.slice(1) || 'ueben');

  /* Nach jedem Start nachsehen, ob noch ein Auftrag läuft. Wer die App
     schließt, während ein Satz entsteht, soll ihn beim Wiederkommen
     vorfinden — und nicht ratlos vor einer leeren Liste stehen. */
  const { beobachten } = await import('./auftrag.js');
  beobachten();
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

    /* Wer auf eine Benachrichtigung tippt, landet in einem Fenster, das
       vielleicht seit Stunden offen liegt und einen alten Stand zeigt.
       Der Service Worker sagt Bescheid, dieses Fenster frischt auf. */
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.art !== 'satz-fertig') return;
      gehe(location.hash.slice(1) || 'ueben');
    });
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
