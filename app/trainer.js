/* =====================================================================
   Quire · Durchgang und Auswertung

   Zwei Entscheidungen, die den Aufbau erklären:

   1. Zurückblättern zeigt, was man geantwortet hat — es lässt die
      Antwort aber nicht ändern. Sonst müsste man entweder mehrfach in
      dieselbe Zeile schreiben (die Datenbank verbietet das über
      unique(durchgang, frage)) oder die Auswertung würde beschönigen,
      was beim ersten Anlauf wirklich passiert ist. Ein Durchgang ist
      eine Momentaufnahme, kein Aufsatz zum Überarbeiten.

   2. Zur Lösung im Browser: sie kommt zusammen mit der Frage an und ist
      im Netzwerk-Werkzeug sichtbar. Serverseitiges Prüfen wäre sauberer,
      würde aber den Betrieb ohne Netz unmöglich machen. Bei einem
      Selbstlernwerkzeug betrügt sich nur, wer sich selbst betrügt.
   ===================================================================== */

import { h, roh, zahl, prozent, mmss } from './text.js';
import { $, $$, bloss, melden, fragen, aufTun, laedt } from './ui.js';
import { saetze, durchgaenge, unterlagen, fehlertext } from './api.js';
import { gehe } from './start.js';

const BUCHSTABE = ['A', 'B', 'C', 'D'];

let LAUF = null;

const sanft = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/* ---------------------------------------------------------------------
   Beginnen
   --------------------------------------------------------------------- */

export async function starteDurchgang(satzId, nurFragen = null) {
  document.body.classList.remove('body--tor');
  bloss(h`<div class="blatt">${laedt('Fragen werden geladen …')}</div>`);

  /* Die Titel der Unterlagen werden nur gebraucht, um bei der Belegstelle
     „Skript Band 3, Seite 88" statt einer Kennung zu zeigen. Sie kommen
     aus der Prüfung, zu der dieser Satz gehört — `unterlagen.liste()`
     gab es einmal und war eine Liste über alle Prüfungen hinweg. */
  const { data: satz } = await saetze.einer(satzId);

  const [{ data: fragenListe, error }, { data: dok }] = await Promise.all([
    saetze.fragen(satzId),
    satz?.pruefung ? unterlagen.zuPruefung(satz.pruefung) : Promise.resolve({ data: [] }),
  ]);

  if (error || !fragenListe?.length) {
    bloss(h`<div class="blatt">
      <div class="hinweis hinweis--fehler abstand-oben">${
        error ? fehlertext(error) : 'Zu diesem Satz gibt es keine Fragen.'}</div>
      <button class="knopf knopf--still knopf--breit abstand-oben" data-tun="t-raus">Zurück</button>
    </div>`);
    return;
  }

  const auswahl = nurFragen
    ? fragenListe.filter((f) => nurFragen.includes(f.id))
    : fragenListe;

  const { data: durchgang } = await durchgaenge.beginnen(satzId);

  LAUF = {
    satz: satzId,
    durchgang: durchgang?.id ?? null,
    fragen: auswahl,
    /* Parallel zu `fragen`, mit Lücken: antworten[i] ist gesetzt, sobald
       Frage i beantwortet wurde. Kein Anhängen — sonst entstünde beim
       Zurückblättern ein zweiter Eintrag zur selben Frage. */
    antworten: new Array(auswahl.length),
    bei: 0,
    begonnen: Date.now(),
    frageBegonnen: Date.now(),
    quellen: Object.fromEntries((dok ?? []).map((d) => [d.id, d.titel])),
  };

  zeichneFrage();
}

/* ---------------------------------------------------------------------
   Eine Frage
   --------------------------------------------------------------------- */

function zeichneFrage() {
  const l = LAUF;
  const f = l.fragen[l.bei];
  const a = l.antworten[l.bei];             // undefined = noch offen
  const optionen = Array.isArray(f.optionen) ? f.optionen : [];
  const letzte = l.bei + 1 === l.fragen.length;
  const alleGetan = l.antworten.every(Boolean);

  const marke = l.fragen.map((_, i) =>
    `<i class="${i === l.bei ? 'hier' : l.antworten[i] ? 'getan' : ''}"></i>`).join('');

  bloss(h`
    <div class="seite seite--durchgang">
      <header class="laufkopf blatt">
        <button class="knopf knopf--text laufkopf-schliessen" data-tun="t-abbrechen"
                aria-label="Durchgang verlassen">
          <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
            <path d="M1.5 1.5 13.5 13.5M13.5 1.5 1.5 13.5" stroke="currentColor"
                  stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </button>
        <div class="laufkopf-mitte">
          <div class="laufmarke" role="img"
               aria-label="Frage ${l.bei + 1} von ${l.fragen.length}">${roh(marke)}</div>
        </div>
        <span class="zahl klein leiser laufkopf-zaehler">${l.bei + 1}/${l.fragen.length}</span>
      </header>

      <div class="blatt laufinhalt">
        ${a ? h`<p class="rubrik">Bereits beantwortet</p>` : roh('')}

        <h2 class="frage">${f.frage}</h2>

        <div class="antworten" id="t-antworten" role="group" aria-label="Antwortmöglichkeiten">
          ${optionen.map((o, i) => h`
            <button class="antwort${a ? antwortklasse(i, a.gewaehlt, f.loesung) : ''}"
                    data-tun="t-waehlen" data-i="${i}"
                    aria-pressed="${a && a.gewaehlt === i ? 'true' : 'false'}"
                    ${roh(a ? 'disabled' : '')}>
              <span class="kennung">${BUCHSTABE[i]}</span>
              <span>${o}</span>
            </button>`)}
        </div>

        <div id="t-erlaeuterung">${a ? erlaeuterungHtml(f, a) : roh('')}</div>
      </div>

      <div class="laufuss blatt">
        <div class="laufuss-reihe">
          <button class="knopf knopf--still laufuss-zurueck" data-tun="t-zurueck"
                  ${roh(l.bei === 0 ? 'disabled' : '')} aria-label="Vorige Frage">
            <svg width="8" height="13" viewBox="0 0 8 13" fill="none" aria-hidden="true">
              <path d="M6.5 1.5 1.5 6.5 6.5 11.5" stroke="currentColor"
                    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          <button class="knopf knopf--tragend laufuss-weiter" id="t-weiter"
                  ${roh(a ? '' : 'disabled')}>
            ${letzte ? 'Auswerten' : alleGetan ? 'Weiter' : 'Weiter'}
          </button>
        </div>
      </div>
    </div>`);

  if (!a) l.frageBegonnen = Date.now();
  $('#t-weiter').addEventListener('click', weiter);
}

const antwortklasse = (i, gewaehlt, loesung) =>
  i === loesung ? ' richtig' : i === gewaehlt ? ' falsch' : '';

function erlaeuterungHtml(f, a) {
  const quelle = f.beleg_dokument ? LAUF.quellen[f.beleg_dokument] : null;
  return h`
    <div class="erlaeuterung">
      <p>${f.erlaeuterung || (a.richtig
        ? 'Richtig.'
        : `Richtig wäre ${BUCHSTABE[f.loesung]} gewesen.`)}</p>
      ${quelle && f.beleg_seite
        ? h`<p class="beleg klein">${quelle}, Seite <span class="zahl">${f.beleg_seite}</span></p>`
        : roh('')}
    </div>`;
}

/* ---------------------------------------------------------------------
   Antworten
   --------------------------------------------------------------------- */

aufTun('t-waehlen', (knopf) => {
  const l = LAUF;
  if (!l || l.antworten[l.bei]) return;      // schon beantwortet: nichts ändern

  const gewaehlt = Number(knopf.dataset.i);
  const f = l.fragen[l.bei];
  const richtig = gewaehlt === f.loesung;

  const a = { frage: f.id, gewaehlt, richtig, dauer: Date.now() - l.frageBegonnen };
  l.antworten[l.bei] = a;

  $$('#t-antworten .antwort').forEach((b, i) => {
    b.setAttribute('aria-pressed', i === gewaehlt ? 'true' : 'false');
    b.className = 'antwort' + antwortklasse(i, gewaehlt, f.loesung);
    b.disabled = true;
  });

  $$('.laufmarke i')[l.bei]?.classList.add('getan');

  const kasten = $('#t-erlaeuterung');
  kasten.innerHTML = erlaeuterungHtml(f, a);

  const w = $('#t-weiter');
  w.disabled = false;

  /* Der Grund für den Sprung: die Erläuterung entsteht unterhalb der
     Antworten und liegt bei längeren Texten außerhalb des Bildes. Ohne
     das hier müsste man nach jeder Antwort von Hand nachscrollen. */
  requestAnimationFrame(() => {
    kasten.scrollIntoView({ behavior: sanft(), block: 'end' });
  });
});

function weiter() {
  const l = LAUF;
  if (!l.antworten[l.bei]) return;
  if (l.bei + 1 < l.fragen.length) { l.bei++; zeichneFrage(); }
  else if (l.antworten.every(Boolean)) auswerten();
  else {
    // Beim Zurückblättern übersprungene Frage: dorthin springen.
    l.bei = l.antworten.findIndex((x) => !x);
    zeichneFrage();
    melden('Diese Frage ist noch offen.');
  }
}

aufTun('t-zurueck', () => {
  const l = LAUF;
  if (!l || l.bei === 0) return;
  l.bei--;
  zeichneFrage();
});

aufTun('t-abbrechen', async () => {
  const l = LAUF;
  const getan = l?.antworten.filter(Boolean).length ?? 0;
  if (!await fragen(
    'Durchgang verlassen?',
    getan
      ? `${getan} von ${l.fragen.length} Fragen sind beantwortet. Sie werden nicht gespeichert.`
      : 'Der Durchgang wird nicht gespeichert.',
    'Verlassen', true)) return;
  LAUF = null;
  gehe('saetze');
});

aufTun('t-raus', () => gehe('saetze'));

/* ---------------------------------------------------------------------
   Auswertung
   --------------------------------------------------------------------- */

async function auswerten() {
  const l = LAUF;
  const gegeben = l.antworten.filter(Boolean);
  const richtig = gegeben.filter((a) => a.richtig).length;
  const gesamt  = gegeben.length;
  const dauer   = (Date.now() - l.begonnen) / 1000;

  /* Kein .catch() auf diesen Aufrufen.

     Der Abfragebauer von supabase-js sieht aus wie ein Promise, ist aber
     nur ein PromiseLike: er hat `then`, aber kein `catch`. Ein
     `.catch(...)` daran wirft sofort einen TypeError — mitten in der
     Auswertung. Und es braucht auch keines: die Bibliothek lehnt nicht
     ab, sie liefert `{ data, error }`. Fehler werden gelesen, nicht
     gefangen. */
  if (l.durchgang) {
    const { error: fehlerAntworten } = await durchgaenge.antworten(l.durchgang, gegeben);
    const { error: fehlerEnde } = await durchgaenge.beenden(l.durchgang, richtig, gesamt);
    if (fehlerAntworten || fehlerEnde) {
      console.error('speichern', fehlerAntworten ?? fehlerEnde);
      melden('Das Ergebnis konnte nicht gespeichert werden.');
    }
  }

  const falsche = gegeben.filter((a) => !a.richtig).map((a) => a.frage);

  /* Wo es geklemmt hat: gruppiert nach der Belegstelle, denn die ist
     belegt — nicht nach einem geratenen Thema. */
  const nachQuelle = new Map();
  for (const a of gegeben) {
    const f = l.fragen.find((x) => x.id === a.frage);
    const schluessel = f?.beleg_dokument ?? 'ohne';
    const e = nachQuelle.get(schluessel) ?? { richtig: 0, gesamt: 0 };
    e.gesamt++; if (a.richtig) e.richtig++;
    nachQuelle.set(schluessel, e);
  }
  const schwach = [...nachQuelle.entries()]
    .map(([k, v]) => ({ name: l.quellen[k] ?? 'Ohne Belegstelle', ...v }))
    .filter((x) => x.richtig < x.gesamt)
    .sort((a, b) => a.richtig / a.gesamt - b.richtig / b.gesamt);

  bloss(h`
    <div class="seite">
      <div class="blatt">
        <div class="ergebnis">
          <p class="rubrik">Durchgang beendet</p>
          <p class="quote zahl">${prozent(richtig, gesamt)}<span class="prozent">%</span></p>
          <p class="von neben"><span class="zahl">${richtig}</span> von <span class="zahl">${gesamt}</span> richtig
            · <span class="zahl">${mmss(dauer)}</span> Minuten</p>
        </div>

        ${schwach.length ? h`
          <div class="gruppe">
            <p class="rubrik">Wo es geklemmt hat</p>
            <div class="liste">
              ${schwach.map((s) => h`
                <div class="zeile">
                  <span class="inhalt">
                    <span class="name">${s.name}</span>
                    <span class="unter klein leise"><span class="zahl">${s.gesamt - s.richtig}</span> von <span class="zahl">${s.gesamt}</span> falsch</span>
                  </span>
                  <span class="rechts zahl klein">${prozent(s.richtig, s.gesamt)} %</span>
                </div>`)}
            </div>
            <p class="fussnote klein leiser">
              Gruppiert nach der Belegstelle der Frage — nicht nach einem geratenen Thema.
            </p>
          </div>` : roh('')}

        ${falsche.length
          ? h`<button class="knopf knopf--tragend knopf--breit" data-tun="t-fehler">
                ${falsche.length === 1 ? 'Die Fehlerfrage wiederholen' : `Die ${falsche.length} Fehler wiederholen`}
              </button>`
          : h`<div class="hinweis hinweis--merk">Alles richtig. Weiter so.</div>`}

        <button class="knopf knopf--still knopf--breit abstand-oben" data-tun="t-nochmal">
          Ganzen Satz noch einmal
        </button>
        <button class="knopf knopf--text knopf--breit abstand-oben" data-tun="t-raus">
          Zurück zu den Sätzen
        </button>
      </div>
    </div>`);

  LAUF = { ...l, falsche };
}

aufTun('t-fehler',  () => starteDurchgang(LAUF.satz, LAUF.falsche));
aufTun('t-nochmal', () => starteDurchgang(LAUF.satz));
