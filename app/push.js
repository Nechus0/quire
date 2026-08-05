/* =====================================================================
   Quire · Benachrichtigungen

   Push heißt: der Server kann das Gerät ansprechen, auch wenn die App zu
   ist. Der Weg dorthin ist festgelegt (RFC 8291/8292) und läuft über
   einen Vermittler des Browserherstellers — Apple, Google, Mozilla.

   Was der Vermittler sieht: dass eine Meldung kommt, und wie lang sie
   ist. Was er nicht sieht: ihren Inhalt. Der ist mit einem Schlüssel
   verschlüsselt, den nur dieses Gerät und Quire kennen. Trotzdem steht
   in unseren Meldungen nichts über den Stoff — nur, dass etwas fertig
   ist. Eine Meldung erscheint auf einem gesperrten Bildschirm, und wer
   dort steht, muss nicht erfahren, wofür jemand lernt.

   Zwei Grenzen, die keine Fehler sind:

   · iPhone und iPad: Apple lässt Push nur zu, wenn die Seite über
     „Teilen → Zum Home-Bildschirm" installiert wurde. In Safari als
     Reiter gibt es keine Benachrichtigungen. Punkt.
   · Die Frage nach der Erlaubnis darf nur auf eine Handlung hin kommen.
     Ein Fenster, das ungefragt aufgeht, wird weggeklickt — und dann ist
     die Tür für immer zu.
   ===================================================================== */

import { geraete } from './api.js';

/* Der öffentliche VAPID-Schlüssel. Er gehört in den Client, er ist der
   öffentliche Teil eines Schlüsselpaars — mit ihm allein lässt sich
   keine Meldung verschicken. */
const VAPID_OEFFENTLICH =
  'BKfD2ZUbkkVXMaFPsfJ4sxDLx8mRuno4yQMrgzD_dbq_eHWHdreWOZb2QYQUglv4i8TIvBRBBcnS9bgzmDKP_-c';

const b64zuBytes = (s) => {
  const roh = atob(s.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(s.length + (4 - s.length % 4) % 4, '='));
  return Uint8Array.from(roh, (c) => c.charCodeAt(0));
};

const bytesZuB64 = (puffer) =>
  btoa(String.fromCharCode(...new Uint8Array(puffer)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------------------------------------------------------------------
   Lage feststellen

   Drei Dinge müssen zusammenkommen, und die App soll sagen können,
   welches davon fehlt — „geht nicht" ist keine Auskunft.
   --------------------------------------------------------------------- */

export function lage() {
  const installiert = window.matchMedia?.('(display-mode: standalone)').matches
    || window.navigator.standalone === true;

  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    // Auf iOS ist PushManager im Safari-Reiter schlicht nicht vorhanden.
    return {
      moeglich: false,
      grund: /iPhone|iPad|iPod/.test(navigator.userAgent) && !installiert
        ? 'Auf dem iPhone gibt es Benachrichtigungen nur, wenn du Quire über „Teilen → Zum Home-Bildschirm" installierst.'
        : 'Dieser Browser kennt keine Benachrichtigungen.',
      installiert,
    };
  }
  return { moeglich: true, erlaubnis: Notification.permission, installiert };
}

/* ---------------------------------------------------------------------
   An- und abmelden
   --------------------------------------------------------------------- */

async function registrierung() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ?? navigator.serviceWorker.register('sw.js');
}

export async function angemeldet() {
  if (!lage().moeglich) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

export async function anmelden() {
  const l = lage();
  if (!l.moeglich) throw new Error(l.grund);

  const erlaubnis = await Notification.requestPermission();
  if (erlaubnis !== 'granted') {
    throw new Error('Ohne Erlaubnis geht es nicht. Du kannst sie in den Einstellungen deines Browsers wieder erteilen.');
  }

  const reg = await registrierung();
  await navigator.serviceWorker.ready;

  const abo = await reg.pushManager.getSubscription()
    ?? await reg.pushManager.subscribe({
      userVisibleOnly: true,              // Pflicht: keine stillen Meldungen
      applicationServerKey: b64zuBytes(VAPID_OEFFENTLICH),
    });

  const roh = abo.toJSON?.() ?? {};
  const schluessel = roh.keys ?? {
    p256dh: bytesZuB64(abo.getKey('p256dh')),
    auth:   bytesZuB64(abo.getKey('auth')),
  };

  const { error } = await geraete.anmelden(
    { endpoint: abo.endpoint, keys: schluessel },
    geraetename(),
  );
  if (error) throw error;
  return true;
}

export async function abmelden() {
  const reg = await navigator.serviceWorker.getRegistration();
  const abo = await reg?.pushManager.getSubscription();
  if (!abo) return;
  await geraete.abmelden(abo.endpoint);
  await abo.unsubscribe();
}

/* Ein Name, an dem man das Gerät in der Liste wiedererkennt. Nur so
   grob, wie es dafür nötig ist — keine Kennung, die über die Liste
   hinaus etwas taugt. */
function geraetename() {
  const u = navigator.userAgent;
  const geraet = /iPhone/.test(u) ? 'iPhone'
    : /iPad/.test(u) ? 'iPad'
    : /Android/.test(u) ? 'Android'
    : /Macintosh/.test(u) ? 'Mac'
    : /Windows/.test(u) ? 'Windows' : 'Gerät';
  const browser = /CriOS|Chrome/.test(u) ? 'Chrome'
    : /Firefox/.test(u) ? 'Firefox'
    : /Safari/.test(u) ? 'Safari' : '';
  return browser ? `${geraet} · ${browser}` : geraet;
}
