/* =====================================================================
   Quire · Der laufende Auftrag

   Ein Fragensatz entsteht auf dem Server, nicht im Browser. Also darf
   der Browser in der Zwischenzeit alles andere tun — und muss nur eines
   können: merken, wann es so weit ist.

   Warum Abfragen im Takt und nicht Realtime:

   Realtime wäre eine dauerhafte Verbindung, ein zweiter Weg an die
   Daten und eine zweite Stelle, an der der Zeilenschutz greifen muss.
   Ein Satz braucht eine halbe Minute. Zwölf schmale Abfragen sind
   billiger als eine offene Verbindung, die den Akku wachhält, und sie
   laufen durch dieselbe geprüfte Tür wie alles andere.

   Die Pille schwebt über der Tab-Leiste und ist bewusst klein: sie
   meldet, sie fordert nichts.
   ===================================================================== */

import { h, roh } from './text.js';
import { $, melden } from './ui.js';
import { saetze } from './api.js';

const TAKT_MS     = 2500;
const GEDULD_MS   = 4 * 60 * 1000;   // danach ist etwas faul, nicht langsam

let uhr      = null;
let beginn   = 0;
let bekannt  = new Map();            // satz-id -> zuletzt gesehener Stand

/* ---------------------------------------------------------------------
   Die Pille
   --------------------------------------------------------------------- */

function pille(text, anteil) {
  let p = $('#auftrag');
  if (!p) {
    p = document.createElement('div');
    p.id = 'auftrag';
    p.className = 'auftragspille';
    p.setAttribute('role', 'status');
    p.setAttribute('aria-live', 'polite');
    document.body.append(p);
  }
  p.innerHTML = h`
    <span class="auftragskreis" aria-hidden="true"></span>
    <span class="auftragstext">${text}</span>
    ${Number.isFinite(anteil) ? h`<span class="auftragszahl"><span class="zahl">${anteil}</span> %</span>` : roh('')}`;
  p.classList.add('sichtbar');
}

function pilleWeg() {
  const p = $('#auftrag');
  if (!p) return;
  p.classList.remove('sichtbar');
  setTimeout(() => p.remove(), 320);
}

/* ---------------------------------------------------------------------
   Die Meldung auf dem Gerät

   Nicht dasselbe wie Push: das hier funktioniert nur, solange die App
   läuft. Push kommt aus push.js und trägt auch, wenn sie zu ist. Beides
   nebeneinander, weil die eine Hälfte ohne die andere lückenhaft wäre.
   --------------------------------------------------------------------- */

async function geraetemeldung(titel, text) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.ready;
    // Über die Registrierung, nicht `new Notification(...)`: auf
    // Mobilgeräten ist der Konstruktor nicht zugelassen.
    await reg?.showNotification(titel, {
      body: text, icon: './symbole/icon-192.png', badge: './symbole/icon-192.png',
      tag: 'quire-satz', renotify: true,
    });
  } catch { /* Meldungen sind Zubehör, kein Zustand. */ }
}

/* ---------------------------------------------------------------------
   Der Takt
   --------------------------------------------------------------------- */

async function schauen() {
  const { data, error } = await saetze.offene();
  if (error) return;                       // beim nächsten Takt wieder

  const offen = data ?? [];

  // Was vorhin lief und jetzt nicht mehr in der Liste steht, ist fertig
  // oder gescheitert. Nachschlagen, was von beidem.
  for (const id of [...bekannt.keys()]) {
    if (offen.some((s) => s.id === id)) continue;
    bekannt.delete(id);
    const { data: s } = await saetze.einer(id);
    abschliessen(s);
  }

  for (const s of offen) bekannt.set(s.id, s.stand);

  if (!offen.length) return anhalten();

  const s = offen[0];
  /* Kurz halten. Die Pille steht neben einer Prozentzahl auf einem
     Telefon — jedes Wort mehr wird abgeschnitten, und ein abgeschnittener
     Satz sieht aus wie ein Fehler. */
  pille(
    offen.length > 1 ? `${offen.length} Fragensätze entstehen` : 'Fragensatz entsteht',
    s.stand === 'laeuft' ? (s.fortschritt ?? 0) : undefined,
  );

  /* Geduldsgrenze. Bricht der Worker weg, bleibt der Satz auf „läuft"
     stehen und die Pille liefe bis zum Sankt-Nimmerleins-Tag. */
  if (Date.now() - beginn > GEDULD_MS) {
    anhalten();
    melden('Der Fragensatz braucht ungewöhnlich lange. Schau später in der Prüfung nach.');
  }
}

function abschliessen(s) {
  if (!s) return;

  if (s.stand === 'fertig') {
    const text = `${s.titel ?? 'Fragensatz'} ist fertig.`;
    melden(text);
    geraetemeldung('Fragensatz fertig', text);
  } else if (s.stand === 'gescheitert') {
    melden(s.fehlertext ?? 'Der Fragensatz ist nicht zustande gekommen.');
    geraetemeldung('Fragensatz nicht zustande gekommen',
                   s.fehlertext ?? 'Versuch es noch einmal.');
  }

  /* Die Ansichten hängen sich hier ein, statt dass diese Datei sie
     kennt. So weiß der Beobachter nichts über Bildschirme und die
     Bildschirme nichts über den Takt. */
  document.dispatchEvent(new CustomEvent('quire:satz', { detail: s }));
}

export function anhalten() {
  clearInterval(uhr);
  uhr = null;
  pilleWeg();
}

/* Mehrfaches Starten ist ausdrücklich erlaubt: die Prüfungsansicht ruft
   nach dem Bestellen, der Anmeldevorgang beim Laden. Zwei Uhren wären
   ein Fehler, ein zweiter Aufruf ist keiner. */
export function beobachten() {
  if (uhr) return;
  beginn = Date.now();
  uhr = setInterval(schauen, TAKT_MS);
  schauen();
}

/* Direkt nach dem Bestellen bekannt machen. Ohne das könnte ein Satz,
   der schneller fertig ist als der erste Takt, unbemerkt durchrutschen:
   `schauen` sähe ihn nie als offen und meldete deshalb auch nie sein
   Ende. */
export function verfolgen(id) {
  if (id) bekannt.set(id, 'wartet');
  beginn = Date.now();
  pille('Fragensatz entsteht');
  beobachten();
}

/* Im Hintergrund braucht niemand einen 2,5-Sekunden-Takt. Kommt die App
   zurück, wird sofort einmal nachgesehen — das ist der Moment, in dem
   der Nutzer die Antwort erwartet. */
document.addEventListener('visibilitychange', () => {
  if (!uhr) return;
  if (document.hidden) { clearInterval(uhr); uhr = setInterval(schauen, 15_000); }
  else { clearInterval(uhr); uhr = setInterval(schauen, TAKT_MS); schauen(); }
});
