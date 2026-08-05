/* =====================================================================
   Quire · Durchgang und Auswertung

   Zur Lösung im Browser: sie kommt zusammen mit der Frage an und ist im
   Netzwerk-Werkzeug sichtbar. Serverseitiges Prüfen wäre sauberer, würde
   aber den Betrieb ohne Netz unmöglich machen. Bei einem Selbstlern-
   werkzeug betrügt sich nur, wer sich selbst betrügt — deshalb bewusst
   so, und hier vermerkt, damit es eine Entscheidung bleibt und kein
   Versehen wird.
   ===================================================================== */

import { h, roh, zahl, prozent, mmss, fokusname } from './text.js';
import { $, $$, bloss, seite, melden, fragen, aufTun, PFEIL, laedt } from './ui.js';
import { saetze, durchgaenge, unterlagen, fehlertext } from './api.js';
import { gehe } from './start.js';

const BUCHSTABE = ['A', 'B', 'C', 'D'];

let LAUF = null;

/* ---------------------------------------------------------------------
   Beginnen
   --------------------------------------------------------------------- */

export async function starteDurchgang(satzId, nurFragen = null) {
  document.body.classList.remove('body--tor');
  bloss(h`<div class="blatt">${roh(laedt('Fragen werden geladen …'))}</div>`);

  const [{ data: fragenListe, error }, { data: dok }] = await Promise.all([
    saetze.fragen(satzId), unterlagen.liste(),
  ]);

  if (error || !fragenListe?.length) {
    bloss(h`<div class="blatt"><div class="hinweis hinweis--fehler abstand-oben">${
      error ? fehlertext(error) : 'Zu diesem Satz gibt es keine Fragen.'}</div>
      <button class="knopf knopf--still knopf--breit abstand-oben" data-tun="t-raus">Zurück</button></div>`);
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
    titel: dok?.length ? dok : [],
    bei: 0,
    antworten: [],
    begonnen: Date.now(),
    frageBegonnen: Date.now(),
    gewaehlt: null,
    aufgedeckt: false,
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
  const optionen = Array.isArray(f.optionen) ? f.optionen : [];

  const marke = l.fragen.map((_, i) => {
    const klasse = i < l.bei ? 'getan' : i === l.bei ? 'hier' : '';
    return `<i class="${klasse}"></i>`;
  }).join('');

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
        <h2 class="frage">${f.frage}</h2>

        <div class="antworten" id="t-antworten" role="group"
             aria-label="Antwortmöglichkeiten">
          ${optionen.map((o, i) => h`
            <button class="antwort" data-tun="t-waehlen" data-i="${i}" aria-pressed="false">
              <span class="kennung">${BUCHSTABE[i]}</span>
              <span>${o}</span>
            </button>`)}
        </div>

        <div id="t-erlaeuterung"></div>
      </div>

      <div class="laufuss blatt">
        <button class="knopf knopf--tragend knopf--breit" id="t-weiter" disabled>
          ${l.bei + 1 === l.fragen.length ? 'Auswerten' : 'Weiter'}
        </button>
      </div>
    </div>`);

  l.gewaehlt = null;
  l.aufgedeckt = false;
  l.frageBegonnen = Date.now();

  $('#t-weiter').addEventListener('click', weiter);
}

aufTun('t-waehlen', (knopf) => {
  const l = LAUF;
  if (!l || l.aufgedeckt) return;

  const gewaehlt = Number(knopf.dataset.i);
  const f = l.fragen[l.bei];
  const richtig = gewaehlt === f.loesung;

  l.gewaehlt = gewaehlt;
  l.aufgedeckt = true;
  l.antworten.push({
    frage: f.id, gewaehlt, richtig,
    dauer: Date.now() - l.frageBegonnen,
  });

  $$('#t-antworten .antwort').forEach((b, i) => {
    b.setAttribute('aria-pressed', i === gewaehlt ? 'true' : 'false');
    if (i === f.loesung) b.classList.add('richtig');
    else if (i === gewaehlt) b.classList.add('falsch');
    b.disabled = true;
  });

  const quelle = f.beleg_dokument ? l.quellen[f.beleg_dokument] : null;
  $('#t-erlaeuterung').innerHTML = h`
    <div class="erlaeuterung">
      <p>${f.erlaeuterung || (richtig ? 'Richtig.' : `Richtig wäre ${BUCHSTABE[f.loesung]} gewesen.`)}</p>
      ${quelle && f.beleg_seite
        ? h`<p class="beleg klein">${quelle}, Seite <span class="zahl">${f.beleg_seite}</span></p>`
        : roh('')}
    </div>`;

  const w = $('#t-weiter');
  w.disabled = false;
  w.focus();
});

function weiter() {
  const l = LAUF;
  if (!l.aufgedeckt) return;
  if (l.bei + 1 < l.fragen.length) { l.bei++; zeichneFrage(); }
  else auswerten();
}

aufTun('t-abbrechen', async () => {
  if (!await fragen('Durchgang verlassen?',
      'Die bisherigen Antworten gehen verloren.', 'Verlassen', true)) return;
  LAUF = null;
  gehe('saetze');
});

aufTun('t-raus', () => gehe('saetze'));

/* ---------------------------------------------------------------------
   Auswertung
   --------------------------------------------------------------------- */

async function auswerten() {
  const l = LAUF;
  const richtig = l.antworten.filter((a) => a.richtig).length;
  const gesamt  = l.antworten.length;
  const dauer   = (Date.now() - l.begonnen) / 1000;

  if (l.durchgang) {
    await durchgaenge.antworten(l.durchgang, l.antworten).catch(console.error);
    await durchgaenge.beenden(l.durchgang, richtig, gesamt).catch(console.error);
  }

  const falsche = l.antworten.filter((a) => !a.richtig).map((a) => a.frage);

  // Wo es geklemmt hat: gruppiert nach der Belegstelle, denn die ist
  // belegt — nicht nach einem geratenen Thema.
  const nachQuelle = new Map();
  for (const a of l.antworten) {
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
                Die ${falsche.length} ${falsche.length === 1 ? 'Fehlerfrage' : 'Fehler'} wiederholen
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
