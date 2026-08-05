/* =====================================================================
   Quire · Zwischenspeicher

   Nur das Gerüst wird abgelegt: HTML, CSS, Skripte, Bibliotheken.
   Antworten der Datenbank kommen hier bewusst NICHT hinein. Fremde
   Inhalte in einem Cache, den man leicht vergisst zu leeren, sind ein
   Weg, auf dem Daten ein Gerät überdauern, das den Besitzer wechselt.
   ===================================================================== */

const LAGER = 'quire-geruest-v1';

const GERUEST = [
  './',
  './index.html',
  './manifest.webmanifest',
  './stil/marken.css',
  './stil/basis.css',
  './stil/bausteine.css',
  './app/start.js',
  './app/api.js',
  './app/ui.js',
  './app/text.js',
  './app/konto.js',
  './app/dokumente.js',
  './app/ueben.js',
  './app/pruefungen.js',
  './app/trainer.js',
  './app/auftrag.js',
  './app/push.js',
  './vendor/supabase.js',
  './symbole/icon-192.png',
  './symbole/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(LAGER)
      .then((c) => c.addAll(GERUEST))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((namen) => Promise.all(namen.filter((n) => n !== LAGER).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

/* Genaue Pfade, nicht endsWith.
   `'./'` ergibt nach dem Entfernen von './' den leeren String, und
   `pathname.endsWith('')` ist für JEDEN Pfad wahr — die Zusage im
   Dateikopf wäre damit nicht eingehalten worden. Eine Menge exakter
   Pfade kann das nicht passieren. */
const GERUEST_PFADE = new Set(
  GERUEST.map((p) => new URL(p, self.location).pathname),
);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // Nichts Fremdes und nichts außer GET anfassen — und schon gar nicht
  // die Aufrufe an Supabase.
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  // Netz zuerst, Lager als Rückfall: so sieht man nach einem Deploy
  // sofort den neuen Stand und bleibt trotzdem ohne Netz benutzbar.
  e.respondWith(
    fetch(e.request)
      .then((antwort) => {
        // `!url.search` schließt aus, dass die Rückkehr aus dem
        // Anmeldefluss — `/?code=…` — als Treffer auf `/` durchgeht und
        // den Einmalcode im Cache hinterlässt.
        if (antwort.ok && !url.search && GERUEST_PFADE.has(url.pathname)) {
          const kopie = antwort.clone();
          caches.open(LAGER).then((c) => c.put(e.request, kopie));
        }
        return antwort;
      })
      .catch(() => caches.match(e.request).then((t) => t ?? caches.match('./index.html'))),
  );
});

/* =====================================================================
   Benachrichtigungen

   Der Server schickt einen kleinen JSON-Text. Was hier daraus wird, ist
   eine Meldung mit Titel und einem Satz — und der Satz nennt bewusst
   kein Thema und keinen Dateinamen. Eine Push-Meldung erscheint auf dem
   gesperrten Bildschirm; wer daneben steht, muss nicht mitlesen können,
   wofür jemand lernt.

   `userVisibleOnly` beim Anmelden verpflichtet uns ohnehin dazu, jede
   ankommende Nachricht auch anzuzeigen. Ein stiller Kanal, über den
   sich unbemerkt etwas anstoßen ließe, existiert damit gar nicht.
   ===================================================================== */

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data?.json() ?? {}; } catch { n = {}; }

  const titel = String(n.titel ?? 'Quire');
  const text  = String(n.text ?? 'Es gibt Neues.');

  e.waitUntil(self.registration.showNotification(titel, {
    body: text,
    icon: './symbole/icon-192.png',
    badge: './symbole/icon-192.png',
    tag: 'quire-satz',            // eine Meldung ersetzt die vorige
    renotify: true,
    data: { satz: n.satz ?? null },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const ziel = new URL('./#ueben', self.location).href;

  e.waitUntil((async () => {
    const fenster = await self.clients.matchAll({
      type: 'window', includeUncontrolled: true,
    });
    // Ein bereits offenes Fenster nach vorn holen, statt ein zweites zu
    // öffnen — sonst hat man nach drei Meldungen drei Quires.
    for (const f of fenster) {
      if (new URL(f.url).origin === self.location.origin) {
        await f.focus();
        f.postMessage({ art: 'satz-fertig', satz: e.notification.data?.satz ?? null });
        return;
      }
    }
    await self.clients.openWindow(ziel);
  })());
});
